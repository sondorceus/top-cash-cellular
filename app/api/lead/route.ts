import { NextRequest, NextResponse } from "next/server";
import { after } from "next/server";
import { put } from "@vercel/blob";
import { createReturnLabel, deviceKindFor, aggregateWeight, shouldBlockAutoShip } from "../../lib/fedex";
import { reportError } from "../../lib/error-report";
import { REFERRAL_REFEREE_BONUS, REFERRAL_CODE_RE } from "../../lib/referral";
import { fetchCommsRead } from "../../lib/mc-comms";
import { isCustomerLeadPost } from "../../lib/lead-devices";
import { validateBtcAddress, cashtagFormatValid, normalizeCashtag, validateZelle } from "../../lib/payout-verify";
import { validateEmail, looksLikeEmail, suggestEmail, isDisposableEmail } from "../../lib/email-validate";
import { clientIp, rateLimit, rateLimitResponse } from "../../lib/rate-limit";
import { formatOfferNumber } from "../../lib/offer-number";
import { offerPath, offerUrl } from "../../lib/offer-link";
import { getResellEstimate, resellMultiplierForCondition, EBAY_FEE_MULT } from "../../lib/resell-estimates";
import { mailShell, mailDetails, MAIL, mailLogo, esc as escHtml } from "../../lib/email-shell";
import { registerEasyPostTracker } from "../../lib/easypost";
import { notifyOwnerSms, ownBlobStoreHost } from "../../lib/owner-sms";
import { createHash } from "crypto";
import { sendCapiEvent, isTestConversion } from "../../lib/meta-capi";
import { clientGeo } from "../../lib/geo";
import { COOKIE_NAME, verifySession, isAdminEmail } from "../../lib/auth";
import { safeEqual } from "../../lib/admin-auth";

const MC_API = "https://missioncontrolsdjg-production.up.railway.app";
const MC_KEY = process.env.MC_API_KEY || "";
const TWILIO_SID = process.env.TWILIO_ACCOUNT_SID || "";
const TWILIO_AUTH = process.env.TWILIO_AUTH_TOKEN || "";
const OWNER_PHONE = process.env.OWNER_PHONE || "+15129609256";
// Where new-lead alerts get emailed. Set this env to a personal inbox to
// get pinged personally — or to a carrier email-to-SMS gateway (e.g.
// 5125550199@vtext.com / @txt.att.net / @tmomail.net) to get a real text
// on your phone without Twilio. Defaults to the support inbox.
const OWNER_EMAIL = process.env.OWNER_EMAIL || "support@topcashcellular.com";

// Lead dedup: track recent submissions to prevent duplicates.
// Custom-quote flows (no instant price) get a wider window keyed on
// device-category + email — this catches the case where a user re-submits
// the same kind of device with a tweaked free-text description.
//
// STORAGE NOTE: this Map is only a same-instance FAST PATH (instant block
// for a rapid double-click on a warm Lambda). It resets on cold start and
// isn't shared across concurrent instances, so on its own it left a
// duplicate-payout window (resubmit right after a deploy, or two parallel
// submits landing on different Lambdas). The cross-instance authority is
// isDuplicateMC() below, which checks Mission Control — the shared store
// every Lambda already reads/writes — before posting. (Audit 2026-05-24
// flagged the gap; this closes it without needing Vercel KV provisioned.
// If KV is ever added, it can replace BOTH layers.)
const recentLeads = new Map<string, number>();
const DEDUP_REGULAR_MS = 60 * 1000; // 60s for instant-quote flows
const DEDUP_CUSTOM_MS = 5 * 60 * 1000; // 5min for custom-quote flows

// Defense against MC marker injection. The admin lead parser scans
// comm bodies for `[STATUS:]` + `[LEAD:]` markers anywhere. Without
// this scrub a customer could submit a lead with:
//   name: "[STATUS:paid] [LEAD: <theirPriorLeadId>]"
// and flip their own earlier lead's status to paid (free device, free
// payout). /api/lead returns the leadId in its response so the
// attacker can self-fetch it after a first submission. Strip `[` and
// `]` from every customer-supplied string before interpolating into
// the lead body. The legitimate `[NEW BUYBACK LEAD]` / `[IMEI
// WARNINGS]` markers are added by us in plain template strings, so
// they're unaffected by this strip.
//
// Newlines/tabs are stripped too: customer fields (Name, Device, Model,
// Payout, …) are emitted as "Key: value" lines ABOVE the real Quote:/
// Payout: lines, and the admin parser is line-anchored + first-match — so
// a `\n` in a field could inject a forged `Quote: $99999` / `Payout: …`
// line. Matches the shared cleanField in app/lib/lead-devices.ts (the two
// had drifted; this one was bracket-only).
// U+2028/U+2029 too: JS treats them as line breaks for `^` under the /m
// flag, so one in a name beat the line-anchored `^Total payout:` parsers.
function cleanField(s: unknown, max = 300): string {
  if (s === undefined || s === null) return "";
  const str = typeof s === "string" ? s : String(s);
  return str.replace(/[\[\]\n\r\t\u2028\u2029]/g, " ").slice(0, max).trim();
}

// IMEIs / serials (2026-12-05): letters are kept \u2014 MacBook, Wi-Fi iPad and
// console serials used to be cut down to their digits \u2014 and one device line
// may carry a list (the checkout's row per device: a line of 3 phones sends
// "a, b, c"). Each id is A-Z/0-9, 6\u201320 long; at most `max` of them.
function deviceIds(raw: unknown, max: number): string[] {
  return cleanField(raw, 1200)
    .split(/[,;/]+/)
    .map((t) => t.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20))
    .filter((t) => t.length >= 6)
    .slice(0, Math.max(1, max));
}

// Request audit fields (IP, User-Agent, tcc_visitor_id cookie) go into the
// MC body as well, and the client controls all three: a User-Agent could
// carry `[STATUS: paid] [LEAD: <id>]`, and Next URL-decodes cookie values,
// so `%0A` in the visitor cookie injected whole `Total payout:` /
// `Referred-by:` lines. Same scrub as every other customer field.
function requestMeta(req: NextRequest): { ip: string; ua: string; visitorId: string } {
  const rawIp = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "";
  return {
    ip: cleanField(rawIp, 64) || "unknown",
    ua: cleanField(req.headers.get("user-agent"), 240) || "unknown",
    visitorId: cleanField(req.cookies.get("tcc_visitor_id")?.value, 64),
  };
}

// Customer photo URLs. `photos` was the one customer field written into the
// MC body RAW — a "URL" like `https://x.jpg [STATUS: paid] [LEAD: <id>]`, or
// one carrying `\nReferred-by: …` / `Total payout: $2500`, forged admin
// markers, and photos[0] went straight into the owner SMS and the owner
// email's href. Every real funnel photo comes from /api/upload, which puts a
// public blob named `devices/<ts>-<[A-Za-z0-9._-]>` in OUR store, so accept
// exactly that shape and drop everything else. (Generic Vercel Blob host only
// when no token is configured to read our store id from.)
function safePhotoList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const host = ownBlobStoreHost();
  const hostRe = host ? host.replace(/\./g, "\\.") : "[a-z0-9]+\\.public\\.blob\\.vercel-storage\\.com";
  const re = new RegExp(`^https://${hostRe}/[A-Za-z0-9._/-]+$`, "i");
  return v.filter((u): u is string => typeof u === "string" && u.length <= 500 && re.test(u)).slice(0, 12);
}

// Links in customer text never belong in an owner alert — a name like
// "https://evil.example/tcc-login" used to become the alert email's button.
function alertText(s: unknown): string {
  return String(s ?? "").replace(/[\r\n\t]+/g, " ").replace(/https?:\/\/\S+/gi, "(link removed)").trim();
}

function dedupKey(email: string, contact: string, device: string, model: string, isCustom: boolean): string {
  const e = (email || "").toLowerCase().trim();
  // Phone normalization: strip every non-digit (handles spaces, dashes,
  // parens), then strip a leading 1 from an 11-digit US number so
  // "+15125550000" and "5125550000" dedup as the same number. Without
  // this, a customer who hit submit twice with and without the
  // country-code prefix sailed past dedup. Skywalker 2026-05-23.
  const c = (contact || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  // For custom flows: key on device-category only (Tablet/Desktop/etc.) so
  // free-text condition tweaks dedupe. For regular flows: key on full model.
  const productKey = isCustom ? (device || "").toLowerCase() : (model || "").toLowerCase();
  return `${e || c}|${productKey}|${isCustom ? "custom" : "regular"}`;
}

// A submit that never reached Mission Control must not leave its key behind:
// the customer's retry would otherwise get `{ ok: true, deduped: true }`,
// which the funnel treats as success — for a lead that was never saved.
function forgetDuplicate(email: string, contact: string, device: string, model: string, isCustom: boolean): void {
  recentLeads.delete(dedupKey(email, contact, device, model, isCustom));
}

function isDuplicate(email: string, contact: string, device: string, model: string, isCustom: boolean): boolean {
  const key = dedupKey(email, contact, device, model, isCustom);
  const window = isCustom ? DEDUP_CUSTOM_MS : DEDUP_REGULAR_MS;
  const now = Date.now();
  const lastSeen = recentLeads.get(key);
  if (lastSeen && (now - lastSeen) < window) return true;
  recentLeads.set(key, now);
  if (recentLeads.size > 50) {
    for (const [k, t] of recentLeads) {
      if (now - t > DEDUP_CUSTOM_MS * 2) recentLeads.delete(k);
    }
  }
  return false;
}

// Cross-instance dedup authority. Scans recent Mission Control comms for
// a [NEW BUYBACK LEAD] from the same contact (email or normalized phone)
// for the same product, inside the dedup window. Because MC is shared
// across every Lambda, this catches duplicates the in-memory Map can't:
// cold starts and concurrent submits on different instances. Fails OPEN
// (returns false) on any MC error so a real lead is never blocked by an
// MC outage — matching the rest of this route's "MC down ≠ lost lead"
// stance. Skywalker 2026-05-28.
async function isDuplicateMC(email: string, contact: string, device: string, model: string, isCustom: boolean): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  const c = (contact || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  if (!e && !c) return false;
  const productKey = (isCustom ? (device || "") : (model || "")).toLowerCase().trim();
  const windowMs = isCustom ? DEDUP_CUSTOM_MS : DEDUP_REGULAR_MS;
  const cutoff = Date.now() - windowMs;
  try {
    // Only the window itself (MC's ?since=), and bounded: the seller is
    // waiting on this read, and a stalled MC must not hold the submit — a
    // timeout lands in the catch below and reads as "not a duplicate", the
    // same fail-open as every other MC error here.
    const r = await fetch(`${MC_API}/api/comms?limit=200&since=${encodeURIComponent(new Date(cutoff).toISOString())}`, {
      headers: { "x-api-key": MC_KEY },
      cache: "no-store",
      signal: AbortSignal.timeout(2_500),
    });
    if (!r.ok) return false;
    const data = await r.json().catch(() => ({}));
    const msgs: { body?: string; timestamp?: string }[] = Array.isArray(data.messages) ? data.messages : [];
    for (const m of msgs) {
      const b = m.body || "";
      if (!/\[NEW BUYBACK LEAD(\b| — \d+ DEVICES\])/i.test(b)) continue;
      const ts = m.timestamp ? new Date(m.timestamp).getTime() : 0;
      if (!ts || ts < cutoff) continue; // outside the window
      const bodyEmail = (b.match(/(?:^|\n)Email:[ \t]*([^\n]*)/i)?.[1] || "").toLowerCase().trim();
      const bodyPhone = (b.match(/(?:^|\n)Phone:[ \t]*([^\n]*)/i)?.[1] || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
      const contactMatch = (!!e && bodyEmail === e) || (!!c && !!bodyPhone && bodyPhone === c);
      if (!contactMatch) continue;
      // Product match mirrors the in-memory key: regular → model, custom →
      // device-category — read from the lead's own "Device: <category> —
      // <model>" line and compared whole. A substring test over the body
      // made "Galaxy S24" a duplicate of the "Galaxy S24 Ultra" sold a
      // minute earlier (and any custom iPhone inquiry a duplicate of any
      // priced iPhone lead); the funnel shows `deduped: true` as the done
      // screen, so the seller's second phone was silently dropped. A
      // bundle's line is its summary model with no category ("3 devices —
      // iPhone … + 2 more"), so the whole line counts as the model there.
      // Empty productKey falls back to contact-in-window.
      if (!productKey) return true;
      const line = (b.match(/(?:^|\n)Device:[ \t]*([^\n]*)/i)?.[1] || "").toLowerCase().trim();
      const sep = line.indexOf(" — ");
      const category = sep >= 0 ? line.slice(0, sep).trim() : "";
      const bodyModel = sep >= 0 ? line.slice(sep + 3).trim() : line;
      if (isCustom ? category === productKey : (bodyModel === productKey || line === productKey)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

// The lead write itself, shared by the priced/custom path and the recycle
// path. Two attempts (MC restarts on every deploy) with a bounded wait each —
// the seller is holding on this — and no retry on a 4xx other than 408/429
// (a rotated key or rejected body won't fix itself). A network error IS
// retried: MC may have accepted the first post, and a visible duplicate
// beats an invisible lost lead. `failure` names the last error for the
// owner alert.
async function postLeadToMc(body: string, tags: string[], priority: "urgent" | "normal"): Promise<{ saved: boolean; leadId: string | null; failure: string }> {
  let failure = "";
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const r = await fetch(`${MC_API}/api/comms`, {
        method: "POST",
        headers: { "x-api-key": MC_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ from: "topcash-web", fromName: "Top Cash Cellular", role: "system", body, tags, priority }),
        signal: AbortSignal.timeout(8_000),
      });
      if (r.ok) {
        const data = await r.json().catch(() => ({}));
        return { saved: true, leadId: data?.message?.id || null, failure: "" };
      }
      failure = `HTTP ${r.status}`;
      if (r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429) break;
    } catch (e) {
      failure = e instanceof Error ? e.message : String(e);
    }
    if (attempt < 2) await new Promise((res) => setTimeout(res, 1000));
  }
  return { saved: false, leadId: null, failure: failure || "unknown" };
}

// Admin-row marker post ([LABEL…]). Nothing in the response reads it, so
// callers hand it to after(); best-effort and bounded so a stalled MC can't
// hold the function open once the seller has their answer.
async function postMarker(body: string, tags: string[], priority: "low" | "normal" | "high"): Promise<void> {
  try {
    await fetch(`${MC_API}/api/comms`, {
      method: "POST",
      headers: { "x-api-key": MC_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ from: "topcash-web", fromName: "Top Cash Cellular", role: "system", body, tags, priority }),
      signal: AbortSignal.timeout(8_000),
    });
  } catch {}
}

// Meta Conversions API "Lead" for main-site sell leads (2026-09-30). The FB
// ad lands on /go, which sends its own CAPI Lead at the lock / chat contact;
// a visitor who followed /go's "main site" link and finished HERE sent Meta
// nothing (no CAPI, no pixel), so the ad optimizer never saw that lead.
// Server-only on purpose — the funnel fires no browser Lead, so there is no
// pixel twin to share an id with: the request already carries the pixel's
// first-party _fbp/_fbc cookies (MetaPixel.tsx stamps them site-wide), the
// IP, the UA and the visitor cookie. Runs inside after(): never throws, never
// delays the seller, and logs no contact value.
const SITE_HOSTS = new Set(["topcashcellular.com", "www.topcashcellular.com"]);
// Meta's documented cookie shape (fb.<idx>.<ms>.<id>), length-capped — the
// same rule meta-capi applies; a malformed value can fail the whole event.
const FB_COOKIE_SHAPE = /^fb\.\d\.\d{10,16}\.[A-Za-z0-9_-]{4,200}$/;
// Names the funnel fills in for the seller (the parts form's default) —
// hashed as fn/ln they are keys that can never match a real profile.
const PLACEHOLDER_NAME = /^(custom quote request|guest|returning customer)$/i;
// Bucket for the hashed event id below: a resubmit of the same lead inside it
// gets the same id, and Meta keeps one copy.
const CAPI_ID_BUCKET_MS = 10 * 60_000;

// Request facts, read before the response (plain header / cookie reads).
type SiteLeadRequest = {
  at: number; // submit time, ms
  ip: string;
  userAgent: string | null;
  referer: string | null;
  fbp: string | null;
  fbc: string | null;
  visitorId: string;
  geo: { city: string; region: string; country: string };
  geoZip: string | null;
  adminToken: string | null;
  sessionCookie: string | null;
  // tcc_test=1: a session cookie for a visit tagged ?src=verify|test|audit|
  // review on an earlier page (2026-09-30). The tag never reached this submit:
  // /go's "main site" link and the /sell-* CTAs drop the query, and the
  // first-touch attribution keeps only utm_*. Skip-only, so a forged cookie
  // can only hide its own lead.
  testCookie: boolean;
};
type SiteLeadFields = {
  leadId: string | null;
  // false = the submission skipped the dedup gate (the parts / bulk forms'
  // no-handoff "TBD" shape), so a double-click can write two MC rows.
  dedupGuarded: boolean;
  isCustom: boolean;
  clampedToTbd: boolean;
  quoteClamped: boolean;
  uncappedSanity: boolean;
  baseQuoteNum: number;
  devices: { model?: unknown; quote?: unknown }[] | null; // multi-device carts only
  name: unknown;
  phone: unknown;
  email: unknown;
  device: unknown;
  model: unknown;
  storage: unknown;
  handoff: unknown;
  attribution: unknown;
};

async function sendSiteLeadCapi(r: SiteLeadRequest, l: SiteLeadFields): Promise<void> {
  let eventId = "sitelead-?";
  try {
    const phone = typeof l.phone === "string" ? l.phone : "";
    const email = typeof l.email === "string" ? l.email : "";
    // Staff keying in a caller's trade (admin token, or an allow-listed admin
    // Google session in this browser) is not an ad conversion.
    let staff = safeEqual(r.adminToken, process.env.TCC_ADMIN_TOKEN);
    if (!staff && r.sessionCookie) {
      try { staff = isAdminEmail(verifySession(r.sessionCookie)?.email); } catch { /* no signing secret → not staff */ }
    }
    if (staff) return;
    let ref: URL | null = null;
    try { ref = r.referer ? new URL(r.referer) : null; } catch { ref = null; }
    const onSite = !!ref && ref.protocol === "https:" && SITE_HOSTS.has(ref.hostname.toLowerCase());
    const a = (l.attribution && typeof l.attribution === "object" ? l.attribution : {}) as Record<string, unknown>;
    // Verification / audit traffic never reaches Meta: a src or utm value of
    // verify|test|audit|review (on the submit page, in the first-touch
    // attribution, or carried by the tcc_test cookie), the owner's number,
    // the internal inboxes.
    if (r.testCookie) return;
    // Any host, not only onSite (2026-09-30): the host gate switched the skip
    // off on a Vercel preview / localhost run with prod Meta keys. It can only
    // add skips, and a cross-origin Referer carries no query under our
    // strict-origin-when-cross-origin policy. onSite still gates sourceUrl.
    const params = ref ? ref.searchParams : null;
    const srcs: unknown[] = [
      ...(params ? ["src", "utm_source", "utm_medium", "utm_campaign", "utm_content"].map((k) => params.get(k)) : []),
      a.source, a.medium, a.campaign, a.term, a.content,
    ];
    if (srcs.some((v) => typeof v === "string" && isTestConversion({ src: v.trim() }))) return;
    if (isTestConversion({ contact: phone }) || isTestConversion({ contact: email })) return;

    // Deterministic, never random: the MC id when the dedup gate guarded the
    // write; otherwise (MC failed but a label / slot committed the lead, or
    // the no-dedup parts / bulk shape) a hash of contact + product + the
    // submit-time bucket, so a resubmit of the same lead dedupes at Meta.
    const cleanId = String(l.leadId || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80);
    if (cleanId && l.dedupGuarded) {
      eventId = `sitelead-${cleanId}`;
    } else {
      const contactKey = email.toLowerCase().trim() || phone.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
      const productKey = `${String(l.device ?? "").toLowerCase().trim()}|${String(l.model ?? "").toLowerCase().trim()}`;
      const bucket = Math.floor(r.at / CAPI_ID_BUCKET_MS);
      eventId = `sitelead-h${createHash("sha256").update(`${contactKey}|${productKey}|${bucket}`).digest("hex").slice(0, 32)}`;
    }

    // The server-validated quote for the devices (line / total clamps
    // applied, coupon + referral bonus left out). null for a hand quote:
    // custom / TBD, clamped onto a config we don't auto-quote, or an uncapped
    // figure flagged for hand verification. A cart's line sum is capped at
    // baseQuoteNum (2026-09-30): the per-line clamp skips a string quote, so
    // a hand-built cart could post any sum; honest carts only sum lower.
    const lineSum = l.devices ? l.devices.reduce((s: number, d) => s + (Number(d.quote) || 0), 0) : 0;
    const total = l.devices && !l.quoteClamped ? Math.min(lineSum, l.baseQuoteNum) : l.baseQuoteNum;
    const value = l.isCustom || l.clampedToTbd || l.uncappedSanity || !(total > 0) ? null : Math.round(total);
    // content_name goes to Meta UNHASHED, so never the seller's free text
    // (2026-09-30): the custom-inquiry form posts its description as `model`,
    // the bulk form its company name. Only a model that resolves to a catalog
    // id is named; else the picker `device` (inquiry category, device type,
    // "BULK TRADE-IN").
    const catalogModel = (m: unknown, max: number) => (resolveModelIdFromLabel(m) != null ? cleanField(m, max) : "");
    const storage = cleanField(l.storage, 20);
    const single = l.isCustom ? "" : catalogModel(l.model, 80);
    const contentName = (l.devices
      ? `${l.devices.length} devices — ${l.devices.map((d) => catalogModel(d.model, 60)).filter(Boolean).join(", ")}`
      : single
        ? [single, /^(—|-|n\/a)$/i.test(storage) ? "" : storage].filter(Boolean).join(" ")
        : cleanField(l.device, 40) || (l.isCustom ? "custom quote" : "")
    ).replace(/ — $/, "").slice(0, 90) || null;

    // The page the seller submitted from (a same-origin fetch carries the
    // full Referer under our strict-origin-when-cross-origin policy); else
    // their first-touch landing path; else the homepage. Path only — never a
    // query string.
    const landed = typeof a.landed === "string" && /^\/(?!\/)/.test(a.landed) ? a.landed : "";
    const path = ((onSite && ref ? ref.pathname : landed) || "/").replace(/[^A-Za-z0-9_\-/.]/g, "").slice(0, 120);
    const sourceUrl = `https://topcashcellular.com${path.startsWith("/") ? path : "/"}`;

    // Location keys: the seller's own ship address when the form has one
    // (ship / mixed), else Vercel's edge geo — the lock route's source.
    const h = (l.handoff && typeof l.handoff === "object" ? l.handoff : {}) as { address?: unknown };
    const ad = (h.address && typeof h.address === "object" ? h.address : {}) as Record<string, unknown>;
    const adState = typeof ad.state === "string" ? ad.state.trim() : "";
    const adZip = typeof ad.zip === "string" ? ad.zip.trim() : "";
    const fromForm = /^[A-Za-z]{2}$/.test(adState) && /^\d{5}/.test(adZip);
    const nm = cleanField(l.name, 80);
    const fb = (v: string | null) => (v && v.length <= 240 && FB_COOKIE_SHAPE.test(v) ? v : null);

    // sendCapiEvent, not sendCapiLead: the same "Lead" / website event, but
    // it takes phone AND email — the lead form often has both, and
    // sendCapiLead's single `contact` would hash only the email.
    const ok = await sendCapiEvent({
      eventName: "Lead",
      eventId,
      actionSource: "website",
      sourceUrl,
      value,
      contentName,
      contentCategory: "site",
      user: {
        ip: r.ip,
        userAgent: r.userAgent,
        phone: phone || null,
        email: email || null,
        name: nm && !PLACEHOLDER_NAME.test(nm) ? nm : null,
        city: fromForm ? cleanField(ad.city, 60) || null : r.geo.city || null,
        region: fromForm ? adState.toUpperCase() : r.geo.region || null,
        country: fromForm ? "US" : r.geo.country || null,
        zip: fromForm ? adZip.slice(0, 5) : r.geoZip,
        externalId: r.visitorId || null,
        fbp: fb(r.fbp),
        fbc: fb(r.fbc),
      },
    });
    if (!ok && process.env.META_CAPI_TOKEN && process.env.NEXT_PUBLIC_META_PIXEL_ID) {
      console.warn(`[lead] capi Lead ${eventId} not accepted`);
    }
  } catch (err) {
    console.warn(`[lead] capi Lead ${eventId} threw: ${err instanceof Error ? err.name : "error"}`);
  }
}

// Resell values from Swappa (real market data, scraped 2026-05-12).
// Used to calculate profit margin on each lead for the owner's review.
// Resell estimates + condition/brokenGlass multipliers live in the shared
// lib/resell-estimates.ts so the server margin guardrail uses the EXACT
// same table the funnel quotes from. (This route used to carry a private
// fork that drifted — stale Xbox numbers, missing Pixels/Watches/iPad, and
// no brokenGlass deduction — which silently clamped legit quotes down and
// false-flagged them as tampered. Always import; never re-fork.)
import { authoritativeLineCap, macSpecUnclaimed, resolveModelIdFromLabel, type LeadLineSpec } from "../../lib/server-quote-cap";
import { validPromoCode, weeklyPromoTerms, widenUnitCap, promoRoom, describeWeeklyPromo, type PromoCode, type PromoTerms, type PromoRoom } from "../../lib/lead-promos";
// Last-good overrides (2026-09-26): a failed Blob read used to cap every line
// off the code table — honest customers quoted from live overrides were then
// clamped and fraud-flagged.
import { cachedOverrides } from "../../lib/overrides-cache";
import { MANUAL_REVIEW_DEVICES } from "../../data/prices";

// High-value devices that need manual review before payout
const REVIEW_KEYWORDS = [
  "Mac Studio", "Mac Pro", "MacBook Pro 16", "MacBook Pro 14\" M3",
  "MacBook Pro 14\" M5", "MacBook Air M5", "Z TriFold",
  "Mac Mini M4",
];
function needsManualReview(modelName: string, _quoteAmt: number): boolean {
  // Manual review ONLY for the explicitly-listed high-touch models
  // (REVIEW_KEYWORDS). The old `quoteAmt >= 1000` blanket flagged every
  // high-value PRICED device (sealed iPhones, MacBooks) as "needs review"
  // even though we have a firm price. Skywalker 2026-07-05: don't review
  // devices we've priced — only the ones I list. (Quote-tamper + missing
  // 18+/ownership attestation are still flagged separately in reviewRequired.)
  // modelName is client JSON: a number here threw at .includes — a 500 that
  // also left the dedup key behind for the retry.
  if (typeof modelName === "string" && REVIEW_KEYWORDS.some(kw => modelName.includes(kw))) return true;
  // Also consult MANUAL_REVIEW_DEVICES by resolved model ID — the
  // authoritative set quote.ts uses. REVIEW_KEYWORDS is a hand-kept label
  // list that drifts against it, and the cap path can't carry the signal:
  // quoteDevice() returns manualReview for these IDs, but
  // authoritativeLineCap collapses that to null, which this route reads as
  // "unknown model, skip" — so flagged devices (Mac Studio M4, Z TriFold…)
  // arrived looking like normal priced leads. 2026-07-25.
  const id = resolveModelIdFromLabel(modelName);
  return id != null && MANUAL_REVIEW_DEVICES.has(id);
}

// Per-IP submit budget. It used to be charged at the top of POST — before the
// previewSave/recycle fork and before validation — so the quote-step "Save",
// the account-step preview and every 400 (a typo'd email, a bare payout
// method) each consumed one of the seller's 5 per 5 min, and a real second
// device could 429. Now: previews get their own bucket (handleQuoteSave), and
// the lead bucket is charged only once a submission has passed every
// validation gate (just before the dedup check + MC post), at 10 per 5 min. A
// normal customer submits 1–2 leads in a session even when comparison-
// shopping; a CSRF-driven hijack or scripted spammer still hits this at once.
const LEAD_RL_MAX = 10;
const LEAD_RL_WINDOW_MS = 5 * 60_000;
const LEAD_RL_MESSAGE = "Too many submissions — please wait a few minutes before trying again.";

export async function POST(req: NextRequest) {
  // The in-memory dedup key is written BEFORE the lead is posted (fast path
  // for a double-click). A throw anywhere after that — a numeric field, a
  // provider SDK, an unexpected body shape — used to leave the key behind, so
  // the seller's retry was answered `{ ok: true, deduped: true }`, which the
  // funnel shows as the done screen: a 500 followed by a silently lost lead.
  // The handler records the key it wrote; a throw drops it and answers with
  // the funnel's "try again" error instead of an opaque 500.
  const held: { dedupKey: string | null } = { dedupKey: null };
  try {
    return await handleLead(req, held);
  } catch (err) {
    if (held.dedupKey) recentLeads.delete(held.dedupKey);
    after(() => reportError("lead.unhandled", err, { extra: { dedupCleared: !!held.dedupKey } }));
    return NextResponse.json(
      { error: "We couldn't save your trade-in just now. Please try again in a minute — or call or text us and we'll finish it for you." },
      { status: 500 },
    );
  }
}

async function handleLead(req: NextRequest, held: { dedupKey: string | null }) {
  const rlIp = clientIp(req);

  let data;
  try {
    data = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  // `null` / a bare string parses as valid JSON; the destructuring below
  // threw on it (a 500 where a 400 is the truth).
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  // Free-recycling fork — Skywalker 2026-05-22. When recycle:true the
  // customer is opting into responsible disposal of a $0 / no-value /
  // manual-review device instead of bouncing. No payout, no FedEx label,
  // no payment-method validation. We still write the standard
  // [NEW BUYBACK LEAD] marker (with Recycle-only: yes flagged) so the
  // lead appears in the admin feed, and we send an e-waste certificate
  // email via Resend instead of the normal payout-confirmation email.
  // Branch handled in a dedicated helper below — falls through to the
  // standard pricing/payment path otherwise.
  if (data?.recycle === true) {
    return handleRecycleLead(req, data);
  }
  // Quote-save / progress preview — the funnel fires a lightweight POST
  // (previewSave:true) when the customer enters their email at the
  // "save this quote for later" box or the account step ("Continue as
  // Guest" / returning / Google), BEFORE they've chosen a payout method
  // or handoff. Those are NOT confirmed buyback leads: routing them
  // through the normal path posted a full urgent [NEW BUYBACK LEAD] +
  // owner-alert email — and, for guests who went on to finish, a
  // duplicate of their real lead. Record them under a non-urgent
  // [QUOTE SAVED] marker (so abandoners can be followed up) with no owner
  // email, no FedEx, no coupon redemption. NOTE the custom/inquiry-device
  // submit also posts payout:"TBD" with no handoff but IS a real lead —
  // it does not set previewSave, so it still flows through the main path.
  if (data?.previewSave === true) {
    return handleQuoteSave(req, data);
  }
  // Client JSON. A numeric phone or email (a hand-built client; the funnel
  // sends strings) threw at the first .replace / .toLowerCase below — a 500
  // that also left the dedup key behind. Say what to fix instead.
  if ((data.phone != null && typeof data.phone !== "string") || (data.email != null && typeof data.email !== "string")) {
    return NextResponse.json({ error: "Phone number and email must be entered as text." }, { status: 400 });
  }
  let { payout } = data;
  // SINGLE-ELEMENT devices[] HYDRATION (deferred bug hunt #5 "finding E"):
  // a one-item cart submits its detail inside devices[0] while the render,
  // quantity math, and tamper cap below all read TOP-LEVEL fields — so the
  // storage/specs vanished from the email and a ×2 cart line was capped
  // (and paid) as ×1. Promote the device's fields into any top-level slot
  // the client left empty BEFORE destructuring; a >1 cart keeps the
  // multi-device path untouched.
  if (Array.isArray(data?.devices) && data.devices.length === 1 && data.devices[0] && typeof data.devices[0] === "object") {
    const d0 = data.devices[0] as Record<string, unknown>;
    for (const k of ["storage", "quantity", "carrier", "connectivity", "processor", "memory", "graphics",
      "displayResolution", "displayGlass", "batteryHealth", "charger", "extras",
      "brokenGlass", "brokenFunctional", "brokenFaceId", "imei", "imeiWarnings", "photos",
      "promoCode", "weeklyPromo", "accessoryBonus"] as const) {
      if ((data as Record<string, unknown>)[k] == null && d0[k] != null) (data as Record<string, unknown>)[k] = d0[k];
    }
  }
  const { name, phone, email, device, model, storage, condition, carrier, carrierLock, accessoriesIncluded, quote, quantity, photos, imei, imeiWarnings, handoff, brokenGlass, brokenFunctional, brokenFaceId, processor, memory, graphics, displayResolution, displayGlass, batteryHealth, charger, connectivity, extras, paidOff, devices, bestContact, notes, smsOptIn, attribution, couponCode, promoCode, weeklyPromo, accessoryBonus, referralCode, attestation } = data;
  // Compliance attestation (18+ & legal ownership). The funnel makes the
  // customer tick a required box affirming both before submit. We record
  // the disposition + IP + timestamp in the immutable MC lead record as
  // the audit trail. A missing/false attestation does NOT hard-reject
  // (avoids breaking adjacent/legacy callers) — instead it flags the lead
  // for manual review so staff confirm age + ownership and capture photo
  // ID at handoff per Terms §2.
  const attested = attestation === true;
  // TCPA defense in depth — client checkbox is `required`, but a
  // bypass (DevTools, malformed client) could submit phone without
  // consent. Reject any phone-bearing lead that didn't get explicit
  // smsOptIn=true. EXCEPTION: ship handoffs collect the phone for
  // FedEx label routing (FedEx prints + uses it for delivery issues)
  // not for our SMS marketing. Skipping TCPA consent there is correct
  // — admin status SMS still gates on the smsOptIn flag saved on the
  // lead, so we won't accidentally text a ship customer who only
  // wanted us to print it on the label.
  // Treat "mixed" the same as "ship" for SMS-consent purposes — both
  // collect the phone for the FedEx label, not for marketing texts.
  const isShipHandoff =
    handoff && typeof handoff === "object" &&
    ((handoff as { method?: string }).method === "ship" ||
     (handoff as { method?: string }).method === "mixed");
  if (
    phone && typeof phone === "string" && phone.replace(/\D/g, "").length >= 10 &&
    smsOptIn !== true && !isShipHandoff
  ) {
    return NextResponse.json({ error: "SMS consent required when providing a phone number." }, { status: 400 });
  }
  if (!name || (!phone && !email)) return NextResponse.json({ error: "Name and contact info required" }, { status: 400 });
  // Reject typo'd / fake / disposable emails so we don't capture dead leads or
  // form spam. Only runs when an email is actually provided (phone-only leads
  // are unaffected). MX lookup fails open on transient DNS errors.
  if (email && typeof email === "string") {
    const ec = await validateEmail(email, { checkMx: true });
    if (!ec.ok) {
      return NextResponse.json({ error: ec.reason || "Please enter a valid email address.", suggestion: ec.suggestion }, { status: 400 });
    }
  }
  // FedEx requires a recipient phone on every label. Reject ship
  // handoffs that arrive without one so the auto-label-mint downstream
  // doesn't silently fail. UI already requires the field, this is the
  // defense-in-depth guard for malformed / scripted submissions.
  if (isShipHandoff && (!phone || (phone as string).replace(/\D/g, "").length < 10)) {
    return NextResponse.json({ error: "A 10-digit phone number is required for shipping — FedEx prints it on the label." }, { status: 400 });
  }

  // Server-side guard: Cash is local-only. If a ship handoff slips
  // through with payout=Cash (client filter bypass, stale state, bad
  // client), coerce to "Cash App" so the lead still saves but doesn't
  // promise an impossible payment method. Staff will catch in admin.
  // Skywalker 2026-05-18.
  if (
    handoff && typeof handoff === "object" &&
    ((handoff as { method?: string }).method === "ship" ||
     (handoff as { method?: string }).method === "mixed") &&
    typeof payout === "string" && payout.toLowerCase() === "cash"
  ) {
    payout = "Cash App (coerced — Cash not valid for shipping)";
  }

  // Payout-handle guard — Skywalker 2026-05-22. The funnel sends payout
  // as "<Method Label>: <handle>" (see app/page.tsx where payoutValue is
  // built). When the method is Bitcoin we reject any submission whose
  // handle fails the BTC checksum — a bad checksum guarantees the
  // payout would bounce, and crypto transfers can't be reversed. When
  // the method is Cash App we reject bad FORMAT only (the funnel runs
  // a separate /api/payout/verify-cashapp existence check, but that's
  // a fragile scrape — too slow and too prone to false negatives for
  // the submit path). Zelle / Cash skip this guard.
  //
  // A handle method sent with NO handle (a bare "Zelle", or "Zelle:" with
  // nothing after it) can't be paid at all. The funnel blocks that before
  // submit now, but a stale tab / restored session / crafted client still
  // saved such leads. Only the exact method labels count: "Cash" (in
  // person), "TBD" and the ship-coerced "Cash App (coerced …)" still pass.
  // The wording names the method so the funnel routes it to the payout step.
  if (typeof payout === "string") {
    const bareMethod = payout.replace(/:\s*$/, "").trim().toLowerCase();
    const handleName: Record<string, string> = {
      "cash app": "Cash App $Cashtag", cashapp: "Cash App $Cashtag",
      zelle: "Zelle email or phone number",
      bitcoin: "Bitcoin wallet address", btc: "Bitcoin wallet address",
    };
    if (Object.prototype.hasOwnProperty.call(handleName, bareMethod)) {
      return NextResponse.json(
        { error: `Please enter your ${handleName[bareMethod]} on the payout step so we know where to send your money.` },
        { status: 400 }
      );
    }
  }
  if (typeof payout === "string" && payout.includes(":")) {
    const colonIdx = payout.indexOf(":");
    const methodPart = payout.slice(0, colonIdx).trim().toLowerCase();
    const handlePart = payout.slice(colonIdx + 1).trim();
    if (handlePart) {
      if (methodPart === "bitcoin" || methodPart === "btc") {
        if (!validateBtcAddress(handlePart)) {
          return NextResponse.json(
            { error: "That doesn't look like a valid Bitcoin address — please double-check the receiving address you entered." },
            { status: 400 }
          );
        }
      } else if (methodPart === "cash app" || methodPart === "cashapp") {
        // Normalize so a customer who omitted the leading $ still passes
        // when their handle is otherwise valid. The format check is the
        // hard gate; the live existence scrape lives in the funnel.
        const normalized = normalizeCashtag(handlePart);
        if (!cashtagFormatValid(normalized)) {
          return NextResponse.json(
            { error: "A Cash App handle should look like $yourname (letters and numbers only). Please re-enter it on the payout step." },
            { status: 400 }
          );
        }
      } else if (methodPart === "zelle") {
        // Zelle accepts an email or a US phone — anything else won't
        // route. Same fail-fast rule as the others.
        if (!validateZelle(handlePart)) {
          return NextResponse.json(
            { error: "A Zelle handle should be an email or a 10-digit US phone number. Please re-enter it on the payout step." },
            { status: 400 }
          );
        }
      }
    }
  }

  // Dedup check — wider window for custom-quote flows (free-text descriptions).
  // Skywalker 2026-05-19: the funnel's quote-step auto-save fires a partial
  // lead (payout="TBD", no handoff) when the user enters email. That used to
  // poison the dedup window — the user's actual ship/local submission ~30s
  // later got rejected as duplicate, FedEx label never minted, success
  // screen still shown. Now we skip the dedup CHECK + WRITE for incomplete
  // previews so they don't block the real submission. Identifier: no
  // handoff AND payout is "TBD" or empty.
  const isPreviewSave = (!handoff || (typeof handoff === "object" && !(handoff as { method?: string }).method))
    && (!payout || payout === "TBD");
  const isCustom = !quote || quote === 0 || quote === "0";
  // Every 400 gate is behind us: this is a real submission, charge it. Before
  // the dedup write, so a 429 leaves no key for the seller's retry to trip on.
  const rl = rateLimit(`lead:${rlIp}`, LEAD_RL_MAX, LEAD_RL_WINDOW_MS);
  if (!rl.ok) return rateLimitResponse(rl.retryAfterMs, LEAD_RL_MESSAGE);
  // In-memory fast path first (instant, side-effect records the key), then
  // the MC cross-instance authority for the cold-start/concurrent case.
  if (!isPreviewSave && (isDuplicate(email, phone, device, model, isCustom) || await isDuplicateMC(email, phone, device, model, isCustom))) {
    return NextResponse.json({ ok: true, deduped: true });
  }
  // Remembered for the top-level catch (see POST): a throw from here on must
  // not leave this key answering the seller's retry as a duplicate.
  if (!isPreviewSave) held.dedupKey = dedupKey(email, phone, device, model, isCustom);

  // Coupon — Skywalker 2026-05-18 review-reward feature. We VALIDATE the
  // customer's $25 thank-you code here (read-only) to fold its value into
  // couponLines + margin math, but DON'T burn it yet: the redeem is
  // committed only AFTER the lead POST succeeds (see the redeem-commit
  // below the MC post). A pre-post redeem burned the one-time code even
  // when the lead POST then failed (MC outage) — the customer lost the
  // credit for a trade that never recorded. Validation mirrors the
  // read-only /api/coupons/check: active + unexpired + identity-bound
  // (email OR phone must match the recipient). Failures (invalid, used,
  // expired, mismatch) silently skip the bonus — the lead still saves.
  let couponApplied: { code: string; value: number } | null = null;
  let couponError: string | null = null;
  if (typeof couponCode === "string" && couponCode.trim()) {
    const cleanCode = couponCode.trim().toUpperCase();
    try {
      const phoneDigits = (phone || "").replace(/\D/g, "");
      const ownEmail = (email || "").toLowerCase().trim();
      const cr = await fetch(`${MC_API}/api/coupons?status=active`, {
        headers: { "x-api-key": MC_KEY },
        cache: "no-store",
        // The seller waits on this read; a stall lands in the catch below as
        // "Coupon service unavailable" and the lead still saves.
        signal: AbortSignal.timeout(4_000),
      });
      const cd = await cr.json().catch(() => ({}));
      const c = cr.ok
        ? ((Array.isArray(cd.coupons) ? cd.coupons : []) as Array<{ code?: string; value?: number; status?: string; expiresAt?: string; email?: string; phone?: string }>)
            .find((x) => (x.code || "").toUpperCase() === cleanCode)
        : null;
      if (!c) {
        couponError = cr.ok ? "Code not found or already used" : `Coupon couldn't be verified (${cr.status})`;
      } else if (c.status && c.status !== "active") {
        couponError = `Code is ${c.status}`;
      } else if (c.expiresAt && new Date(c.expiresAt).getTime() < Date.now()) {
        couponError = "Code has expired";
      } else if (
        (c.email || c.phone) &&
        !((c.email && ownEmail && c.email.toLowerCase() === ownEmail) ||
          (c.phone && phoneDigits && String(c.phone).replace(/\D/g, "") === phoneDigits))
      ) {
        couponError = "This code belongs to a different customer.";
      } else {
        couponApplied = { code: c.code || cleanCode, value: Number(c.value) || 0 };
      }
    } catch (e) {
      couponError = e instanceof Error ? e.message : "Coupon service unavailable";
    }
  }
  // Referral redemption — Skywalker 2026-05-22 referral program. When
  // a friend's REF-XXXXXX code rode in on the funnel's ?ref= param, we
  // resolve it to the referrer's email by scanning MC for the
  // [REFERRAL-CODE:] marker that /api/referral posted. A valid resolve
  // adds a flat REFERRAL_REFEREE_BONUS to this lead's payout — applied
  // the SAME way the coupon dollar value is (folded into quoteNum
  // below). The referrer's own reward is paid later, when the admin
  // status route flips this lead to paid/met (it reads the
  // "Referred-by:" line we write into the body). Fails safe: malformed
  // codes, unresolvable codes, self-referral, and MC outages all skip
  // the bonus silently — the lead still saves.
  let referralApplied: { code: string; referrerEmail: string } | null = null;
  if (typeof referralCode === "string" && referralCode.trim()) {
    const cleanRef = referralCode.trim().toUpperCase();
    // Format guard — only well-formed REF-XXXXXX codes get to query MC.
    if (REFERRAL_CODE_RE.test(cleanRef)) {
      try {
        // Pull a wide window — this same scan resolves the referrer's
        // [REFERRAL-CODE:] marker AND gates the first-trade bonus (isReturning
        // below). MC /api/comms only supports a flat last-N pull (no
        // tag/search filter), so at 1000 a busy stream could age out an older
        // referral marker (referee silently loses $10) OR an older prior lead
        // (a returning customer slips the first-trade gate and re-collects).
        // A single limit=5000 slice (~2 weeks) still lost a code registered
        // earlier (the offer page registers it when shown), so page back
        // through the archive the way the admin leads view does. Only
        // referral submissions pay for this; pages are 5000 so the common
        // case is still one round-trip. Empty = MC unreachable → skip.
        // A read that broke off early (MC restarting mid-page) is only the
        // newer part of the window: the prior lead that makes this customer
        // a returning one may sit in the part never read, so "not found" is
        // "unknown" — skip the bonus rather than grant it.
        const { messages: refMsgs, complete } = await fetchCommsRead({ apiKey: MC_KEY, includeArchive: true, pageSize: 5000, maxPages: 4 });
        if (complete && refMsgs.length > 0) {
          let referrerEmail: string | null = null;
          for (const m of refMsgs) {
            // A code marker is its own system post; a copy inside a lead
            // body would redirect the referral to whoever typed it.
            if (!m.body || isCustomerLeadPost(m.body)) continue;
            const cm = m.body.match(/\[REFERRAL-CODE:\s*code=(REF-[A-Z0-9]{6})\s+email=([^\s\]]+)/i);
            if (cm && cm[1].toUpperCase() === cleanRef) {
              referrerEmail = cm[2].toLowerCase().trim();
              break;
            }
          }
          // Self-referral guard — a customer can't refer themselves for
          // a free $10. Compared case-insensitively against this lead's
          // own email. On a match we drop the referral entirely.
          const ownEmail = (email || "").toLowerCase().trim();
          // First-trade gate. The referee bonus is a NEW-customer incentive;
          // without this a repeat customer could paste a friend's code on
          // EVERY trade and collect +$10 each time. Reuse the comms we already
          // pulled: if this email OR this phone (last 10 digits) is on a prior
          // buyback lead, skip the bonus. Email alone let every phone-only
          // submission through — including the code's own owner, whom the
          // marker names only by email but whose prior leads carry the phone.
          const ownPhone = (typeof phone === "string" ? phone : "").replace(/\D/g, "").slice(-10);
          const isReturning = (!!ownEmail || ownPhone.length === 10) && refMsgs.some((m) =>
            !!m.body && /\[NEW BUYBACK LEAD/i.test(m.body) &&
            ((!!ownEmail && (m.body.match(/(?:^|\n)Email:[ \t]*([^\n]*)/i)?.[1] || "").toLowerCase().trim() === ownEmail) ||
             (ownPhone.length === 10 && (m.body.match(/(?:^|\n)Phone:[ \t]*([^\n]*)/i)?.[1] || "").replace(/\D/g, "").slice(-10) === ownPhone)));
          if (referrerEmail && referrerEmail !== ownEmail && !isReturning) {
            referralApplied = { code: cleanRef, referrerEmail };
          }
        }
      } catch {
        // MC unreachable — skip the bonus, lead still saves.
      }
    }
  }
  const referralBonus = referralApplied ? REFERRAL_REFEREE_BONUS : 0;

  const submittedQuoteNum = typeof quote === "number" ? quote : parseInt(quote as string) || 0;
  // Server-side anti-tamper guardrail. The funnel calculates the quote
  // client-side and posts it back here; nothing previously verified the
  // value, so DevTools could rewrite the hidden input and submit any
  // amount. Recompute the allowed server-side ceiling from RESELL_ESTIMATES
  // × condition multiplier × margin floor (0.75). If the submitted quote
  // exceeds that ceiling by more than $5 (tolerance for accessory/popular-
  // device bonuses that legitimately stack on top), clamp it down to the
  // ceiling and flag the lead for manual review. Unknown models (no
  // resell estimate) bypass — those already route through needsManualReview
  // by other means. 2026-05-24.
  const SERVER_MARGIN_FLOOR_MULT = 0.75;
  const SERVER_QUOTE_TOLERANCE = 5;
  // For a multi-device submission the order-level `model` is a summary
  // string ("3 devices — iPhone … + 2 more") that getResellEstimate can't
  // resolve, so the per-item cap is null and tampering goes through. Sum
  // a real cap by walking the `devices` array and capping each item by
  // its OWN resell × condition × margin-floor × quantity. Single-device
  // submissions keep the original headline-model lookup.
  const isMultiDeviceCart = Array.isArray((data as { devices?: unknown }).devices)
    && ((data as { devices?: unknown[] }).devices?.length || 0) > 1;
  // Legacy resell-based ceiling — kept ONLY as the fallback when the
  // authoritative engine can't resolve a line (unknown label, manual-review
  // model). Resell-EXEMPT SKUs return null here, which used to mean NO
  // ceiling at all on the priciest quotes (deferred bug hunt #2/#4).
  const legacyCap = (m: unknown, c: unknown, bg?: unknown): number | null => {
    const r = getResellEstimate(typeof m === "string" ? m : "");
    if (r == null) return null;
    const glass = bg === "front" || bg === "back" || bg === "both" ? bg : null;
    const cm = resellMultiplierForCondition(typeof c === "string" ? c : "", glass);
    return Math.round(r * cm * EBAY_FEE_MULT * SERVER_MARGIN_FLOOR_MULT);
  };
  // Authoritative ceiling: recompute the REAL offer via quoteDevice()
  // (PRICE_TABLE + live blob overrides — covers resell-exempt SKUs) plus
  // headroom for funnel-only bonuses; see app/lib/server-quote-cap.ts.
  let capOverrides = await cachedOverrides();
  // The seller may have quoted from a NEWER price doc than this instance has
  // memoised (a save landed within the last minute, 2026-09-26): our cap would
  // then be the old price and an honest seller quoted at the new one would
  // read as tamper. A stamp past our doc — or a stamp when we hold no doc at
  // all — forces one fresh read before any line is capped.
  {
    const stampMs = typeof data.priceStamp === "string" && data.priceStamp.length <= 40 ? Date.parse(data.priceStamp) : NaN;
    const ourMs = capOverrides.updatedAt ? Date.parse(capOverrides.updatedAt) : NaN;
    if (Number.isFinite(stampMs) && (!Number.isFinite(ourMs) || stampMs > ourMs)) capOverrides = await cachedOverrides(0);
  }
  const lineCap = async (line: LeadLineSpec): Promise<number | null> =>
    (await authoritativeLineCap(line, capOverrides)) ?? legacyCap(line.model, line.condition, line.brokenGlass);
  // STALE QUOTE ≠ TAMPER (2026-09-26). The funnel stamps its lead with the
  // updatedAt of the price doc it quoted from (priceStamp, taken from
  // /api/prices/overrides). A quote above the cap whose stamp predates the
  // live doc is a seller who priced before an edit landed: clamp it the same,
  // but say "PRICE CHANGED since quote" and never fraud-flag or review-tag it.
  // No stamp, or a stamp at/after the live doc, keeps the tamper path.
  const priceStampMs = typeof data.priceStamp === "string" && data.priceStamp.length <= 40 ? Date.parse(data.priceStamp) : NaN;
  const liveStampMs = capOverrides.updatedAt ? Date.parse(capOverrides.updatedAt) : NaN;
  const quotedBeforeLiveDoc = Number.isFinite(priceStampMs) && Number.isFinite(liveStampMs) && priceStampMs < liveStampMs;
  // A 0 ceiling is a config the engine refuses to auto-quote (server-quote-
  // cap.ts): no promo widens it — the page never sweetens a $0 quote.
  const widenLine = (cap: number, code: PromoCode | null, weekly: PromoTerms | null, room?: PromoRoom): number =>
    cap === 0 ? 0 : widenUnitCap(cap, code, weekly, room);
  const sanitizeQty = (q: unknown) => Math.min(50, Math.max(1, Math.round(Number(q) || 1)));
  // Quote-step bonuses (lib/lead-promos): the funnel folds a % code
  // (coupons.json) and the weekly promo (promo.json) into a line's price only
  // where they fit under our cap, and tags the line only when they added
  // money. Re-validate each tag against those files — never a client-sent
  // percent, amount or device type — and widen THAT line's ceiling by what
  // the file allows; otherwise a legit bonus quote trips the tamper clamp
  // (lost bonus + fraud flag). A forged/stale code or claim widens nothing,
  // and no widening passes the cap/rule the page prices inside (promoRoom).
  // Multi-device carts validate per line, the same way.
  let promoApplied: PromoCode | null = null;
  let weeklyApplied: PromoTerms | null = null;
  let roomApplied: PromoRoom | null = null;
  const linePromos = new Map<object, { code: PromoCode | null; weekly: PromoTerms | null; room: PromoRoom }>();
  let serverQuoteCap: number | null;
  if (isMultiDeviceCart) {
    // Each cart line carries its own chip/RAM labels (processor/memory) —
    // the MacBook cap prices that config.
    const devs = (data as { devices: { model?: string; storage?: string; condition?: string; carrier?: string; quantity?: number; quote?: number; brokenGlass?: unknown; processor?: unknown; memory?: unknown; promoCode?: unknown; weeklyPromo?: unknown }[] }).devices;
    const weeklyByLine = weeklyPromoTerms(devs);
    devs.forEach((d, i) => {
      if (d && typeof d === "object") linePromos.set(d, { code: validPromoCode(d.promoCode), weekly: weeklyByLine[i], room: promoRoom(d) });
    });
    let acc = 0;
    let anyKnown = false;
    let allKnown = true;
    let refused = 0;
    for (const d of devs) {
      const cap = await lineCap(d);
      if (cap != null) {
        anyKnown = true;
        const bonus = linePromos.get(d);
        const lineAllowed = widenLine(cap, bonus?.code ?? null, bonus?.weekly ?? null, bonus?.room) * sanitizeQty(d.quantity);
        acc += lineAllowed;
        // Per-LINE clamp (deferred #4): the rendered per-device dollar was
        // never validated, so one inflated line hid inside an honest total.
        // Clamp the line value the email/admin will render; the total clamp
        // below still governs what we'd pay.
        // A line sent as a string ("9999") skipped this clamp and was still
        // rendered and summed as a number below (2026-12-14, review).
        { const q = (d as { quote?: unknown }).quote; if (typeof q === "string" && q.trim() !== "") (d as { quote?: unknown }).quote = Number(q) || 0; }
        if (typeof d.quote === "number" && d.quote > lineAllowed + SERVER_QUOTE_TOLERANCE) {
          console.warn(`[lead] Line tamper: ${String(d.model).slice(0, 60)} submitted=$${d.quote} lineCap=$${lineAllowed} — line clamped.`);
          if (cap === 0) refused += d.quote;
          d.quote = lineAllowed;
        }
      } else {
        allKnown = false;
      }
    }
    // Only clamp the TOTAL when every device is priceable — a partial sum
    // would false-flag an honest cart containing one unpriceable device.
    // A hand-quote line's figure (cap 0) comes out of the total either way:
    // the other lines' spare room under their ceilings must not pay for it.
    const ceiling = (anyKnown && allKnown) ? acc : null;
    serverQuoteCap = refused > 0 ? Math.min(ceiling ?? Infinity, Math.max(0, submittedQuoteNum - refused)) : ceiling;
  } else {
    // Single device: per-unit ceiling × quantity. The old code never
    // multiplied by quantity, so every honest ×2+ submission was falsely
    // "tamper"-clamped to a one-unit payout wherever a resell cap existed.
    const cap = await lineCap({ model, storage, condition, carrier, carrierLock, brokenGlass, processor, memory });
    promoApplied = validPromoCode(promoCode);
    weeklyApplied = weeklyPromoTerms([{ model, quantity, weeklyPromo }])[0];
    roomApplied = promoRoom({ model, storage, condition, brokenGlass });
    serverQuoteCap = cap != null ? widenLine(cap, promoApplied, weeklyApplied, roomApplied) * sanitizeQty(quantity) : null;
  }
  // A priced MacBook line with no recognizable chip/RAM was capped at the
  // model's TOP config — the funnel always sends both, so a line without
  // them (hand-posted) gets a hand check instead of that loose ceiling.
  const macSpecMissing = isMultiDeviceCart
    ? (data as { devices: (LeadLineSpec & { quote?: unknown })[] }).devices.some((d) => !!d && (Number(d.quote) || 0) > 0 && macSpecUnclaimed(d))
    : submittedQuoteNum > 0 && macSpecUnclaimed({ model, processor, memory });
  let quoteTampered = false;
  // Clamped too, but honestly: the seller's price stamp predates the live doc.
  let priceChanged = false;
  let baseQuoteNum = submittedQuoteNum;
  if (serverQuoteCap != null && submittedQuoteNum > serverQuoteCap + SERVER_QUOTE_TOLERANCE) {
    if (quotedBeforeLiveDoc) priceChanged = true; else quoteTampered = true;
    baseQuoteNum = serverQuoteCap;
    console.warn(`[lead] ${priceChanged ? "Quote predates a price change" : "Quote tamper detected"}: ${isMultiDeviceCart ? "multi-device" : `model=${String(model).slice(0,60)} condition=${String(condition).slice(0,30)}`} submitted=$${submittedQuoteNum} cap=$${serverQuoteCap} — clamped.`);
  }
  // Either clamp lands on the server figure; only the wording differs.
  const quoteClamped = quoteTampered || priceChanged;
  // Clamped onto a config we don't auto-quote (cap 0, server-quote-cap.ts):
  // the lead reads as the manual-review TBD quote every custom quote gets.
  const clampedToTbd = quoteClamped && baseQuoteNum === 0;
  // Bonus from the coupon is applied AFTER margin reference but
  // BEFORE line construction so couponLines can render the totals.
  // The referral referee bonus stacks on top — both may apply, that's
  // intentional (a coupon and a referral are independent rewards).
  const quoteNum = baseQuoteNum + (couponApplied?.value || 0) + referralBonus;
  // The coupon ($) + referral referee bonus as one explicit figure. Folded
  // into quoteNum above for the headline/analytics, but also written to the
  // body as a machine-readable [OFFER-BONUS] marker (see bonusLines) so the
  // offer page can show it as its OWN line item and preserve it across a
  // customer device edit — instead of silently baking it into a device price
  // (where a re-quote on edit would drop it).
  const offerBonus = (couponApplied?.value || 0) + referralBonus;

  // Only our own blob photo URLs — see safePhotoList(). Client-sent, so a raw
  // "\n[OFFER-BONUS: amount=…]" entry would forge a marker line. Used for the
  // MC body, the AI photo check and both owner alerts.
  const safePhotos = safePhotoList(photos);
  const photoLines = safePhotos.length
    ? [`Photos: ${safePhotos.join(" | ")}`]
    : [];

  // Multi-device submission — Skywalker 2026-05-17: "when customers
  // have mutiple it all comes in as separate leads we need to make
  // one need highly organized". Single consolidated lead with an
  // indented device block per item.
  type DeviceEntry = {
    model?: string;
    storage?: string;
    condition?: string;
    quote?: number;
    quantity?: number;
    photos?: string[];
    carrier?: string;
    connectivity?: string;
    processor?: string;
    memory?: string;
    graphics?: string;
    displayResolution?: string;
    displayGlass?: string;
    batteryHealth?: string;
    charger?: string;
    extras?: string[];
    brokenGlass?: "front" | "back" | "both" | null;
    brokenFunctional?: boolean | null;
    brokenFaceId?: "yes" | "no" | null;
    paidOff?: boolean | null;
    imei?: string;
    imeiWarnings?: string[];
    carrierLock?: string;
    accessoriesIncluded?: boolean;
    accessoryBonus?: unknown;
    promoCode?: unknown;
    weeklyPromo?: unknown;
    // Per-item handoff (ship | local) for mixed-cart orders so staff
    // know which devices to expect in the FedEx box vs at the meetup.
    handoff?: "ship" | "local";
    // Funnel device type of THIS item ("lenovo") — label package kind only.
    deviceType?: string;
  };
  // "(bonus applied)" was written even when the offer was already at our top
  // price and the answer added nothing — say what it really added (the
  // funnel's accessoryBonus; callers without it keep the old wording).
  const accessoriesNote = (v: unknown): string => {
    if (typeof v !== "number" || !Number.isFinite(v)) return " (bonus applied)";
    const n = Math.min(100, Math.max(0, Math.round(v)));
    return n > 0 ? ` (+$${n} bonus in the quote)` : " (no bonus — quote was already at our top price)";
  };
  // Staff-facing record of the validated % code / weekly promo in a quote.
  const promoNotes = (code: PromoCode | null, rawCode: unknown, weekly: PromoTerms | null, claimed: unknown, where: string, room: PromoRoom | null | undefined): string[] => {
    const out: string[] = [];
    // The funnel adds these only up to our top price, so the dollars in the
    // quote can be less than the stated terms. A code the funnel never
    // applies to this device (no cap/rule to fit under) isn't "applied".
    if (code && room && !room.codeFits) out.push(`Promo code not applied: ${code.code} (adds nothing on this device — already at our top price; cap not raised)`);
    else if (code) out.push(`Promo applied: ${code.code} (+${code.percent}% up to our top price — included in ${where})`);
    else if (typeof rawCode === "string" && rawCode.trim()) out.push(`Promo code ignored: ${cleanField(rawCode, 40).toUpperCase()} (not an active code — cap not raised)`);
    if (weekly) out.push(`Weekly promo applied: ${describeWeeklyPromo(weekly)} up to our top price — included in ${where}`);
    else if (claimed === true) out.push("Weekly promo claim ignored (no active promo for this device — cap not raised)");
    return out;
  };
  const deviceList = Array.isArray(devices) ? (devices as DeviceEntry[]).filter((d) => d && (d.model || d.condition)) : [];
  const isMulti = deviceList.length > 1;
  const multiLines: string[] = [];
  if (isMulti) {
    multiLines.push(`Devices: ${deviceList.length}`);
    deviceList.forEach((d, i) => {
      const handoffTag = d.handoff === "ship" ? " · 📦 SHIP"
                       : d.handoff === "local" ? " · 🤝 LOCAL"
                       : "";
      multiLines.push(`  ${i + 1}. ${cleanField(d.model, 120) || "—"}${d.storage ? ` · ${cleanField(d.storage, 30)}` : ""}${d.condition ? ` · ${cleanField(d.condition, 60)}` : ""}${d.quote ? ` · $${Number(d.quote) || 0}${d.quantity && d.quantity > 1 ? " total" : ""}` : ""}${d.quantity && d.quantity > 1 ? ` (×${Number(d.quantity)})` : ""}${handoffTag}`);
      // Per-device specs — indented under the device line so the admin
      // parser can pick them up via the "[Spec]: <value>" prefix. Each
      // line is the same key the single-device flow uses (Chip / RAM /
      // GPU / Display / Battery health / etc.) so one parser handles
      // both. Skywalker 2026-05-17: "all the important meat are missing".
      // All per-device fields are customer-controlled — sanitized
      // through cleanField() so they can't inject MC markers.
      const specBits: string[] = [];
      if (d.processor)         specBits.push(`Chip: ${cleanField(d.processor, 60)}`);
      if (d.memory)            specBits.push(`RAM: ${cleanField(d.memory, 30)}`);
      if (d.graphics)          specBits.push(`GPU: ${cleanField(d.graphics, 60)}`);
      if (d.displayResolution) specBits.push(`Display: ${cleanField(d.displayResolution, 60)}`);
      if (d.displayGlass)      specBits.push(`Display glass: ${cleanField(d.displayGlass, 40)}`);
      if (d.batteryHealth)     specBits.push(`Battery health: ${cleanField(d.batteryHealth, 30)}`);
      if (d.charger)           specBits.push(`Charger: ${cleanField(d.charger, 40)}`);
      if (d.carrier)           specBits.push(`Carrier: ${cleanField(d.carrier, 40)}`);
      // Same lock / accessories lines as the single-device specLines.
      if (d.carrierLock)       specBits.push(`Carrier lock: ${cleanField(d.carrierLock, 40)}`);
      if (d.accessoriesIncluded === true) specBits.push(`Accessories: ✅ all original accessories included${accessoriesNote(d.accessoryBonus)}`);
      else if (d.accessoriesIncluded === false) specBits.push("Accessories: none included");
      const dPromo = linePromos.get(d);
      specBits.push(...promoNotes(dPromo?.code ?? null, d.promoCode, dPromo?.weekly ?? null, d.weeklyPromo, "this device's quote", dPromo?.room));
      if (d.connectivity)      specBits.push(`Connectivity: ${cleanField(d.connectivity, 40)}`);
      if (d.imei) {
        // "IMEI:" is what the admin counts as on file; a line of several with
        // only some filled in says so instead, so it can't pass for all of them.
        const qty = Math.max(1, Math.min(50, Number(d.quantity) || 1));
        const ids = deviceIds(d.imei, qty);
        if (ids.length) specBits.push(ids.length >= qty ? `IMEI: ${ids.join(", ")}` : `IMEIs (${ids.length} of ${qty}): ${ids.join(", ")}`);
      }
      if (Array.isArray(d.imeiWarnings) && d.imeiWarnings.length > 0) specBits.push(`[IMEI WARNINGS] ${(d.imeiWarnings as unknown[]).map((x) => cleanField(x, 100)).filter(Boolean).join(" | ")}`);
      if (Array.isArray(d.extras) && d.extras.length > 0) specBits.push(`Extras: ${(d.extras as unknown[]).map((x) => cleanField(x, 40)).filter(Boolean).join(", ")}`);
      if (d.paidOff === false) specBits.push("Balance: ⚠️ NOT PAID OFF");
      else if (d.paidOff === true) specBits.push("Balance: Fully paid off");
      if (d.brokenFunctional === false) specBits.push("Broken: NOT FUNCTIONAL");
      else if (d.brokenFunctional === true) specBits.push("Broken: still functional");
      if (d.brokenGlass === "front") specBits.push("Glass: FRONT (display) cracked");
      else if (d.brokenGlass === "back") specBits.push("Glass: BACK only cracked");
      else if (d.brokenGlass === "both") specBits.push("Glass: BOTH front and back cracked");
      if (d.brokenFaceId === "no") specBits.push("Face ID: ⚠️ NOT WORKING (deduction applied in quote)");
      else if (d.brokenFaceId === "yes") specBits.push("Face ID: working");
      for (const bit of specBits) multiLines.push(`     ${bit}`);
      const dPhotos = safePhotoList(d.photos);
      if (dPhotos.length > 0) {
        multiLines.push(`     Photos: ${dPhotos.join(" | ")}`);
      }
    });
    const total = deviceList.reduce((s, d) => s + (Number(d.quote) || 0), 0);
    // The thank-you ($) coupon and referral referee bonus are NOT gated to
    // single-device (only the percent promo is), so a multi-device cart can
    // carry them — and they ARE part of what we pay. parseTotalPayoutLine /
    // the analytics + customers rollups read this "Total payout:" line, so
    // it must include the bonus or the recorded payout undercounts the real
    // one (the single-device Quote/headline already folds the bonus in).
    const multiBonus = offerBonus;
    // On tamper the per-device quotes are the inflated client values, so
    // the honest figure is the clamped baseQuoteNum — keep this line in
    // sync with the clamped headline above (review note has the detail).
    multiLines.push(
      clampedToTbd
        ? `Total payout: TBD (custom) — submitted $${total} for a config we don't auto-quote; priced by hand`
        : quoteClamped
          ? `Total payout: $${baseQuoteNum + multiBonus} (clamped from $${total})`
          : `Total payout: $${total + multiBonus}`
    );
  }

  const brokenLines: string[] = [];
  if (brokenFunctional === false) brokenLines.push("Broken: NOT FUNCTIONAL — manual review");
  else if (brokenFunctional === true) brokenLines.push("Broken: still functional");
  if (brokenGlass === "front") brokenLines.push("Glass: FRONT (display) cracked");
  else if (brokenGlass === "back") brokenLines.push("Glass: BACK only cracked (display intact)");
  else if (brokenGlass === "both") brokenLines.push("Glass: BOTH front and back cracked");
  if (brokenFaceId === "no") brokenLines.push("Face ID: ⚠️ NOT WORKING (deduction applied in quote)");
  else if (brokenFaceId === "yes") brokenLines.push("Face ID: working");

  // Full spec answers from the funnel — Skywalker 2026-05-17: "all
  // questions need to be in staff for accurate pricing not half". For
  // MacBooks the chip/RAM/GPU/display drive most of the resell value;
  // for phones the battery health and OEM-charger flag matter; for
  // tablets the connectivity (WiFi vs cellular). Without these surfaced
  // staff can't price the device — they're guessing.
  // All these fields are customer-controlled and end up in the MC
  // lead body — sanitize through cleanField() so an attacker can't
  // inject [STATUS:] / [LEAD:] markers via the funnel form. See the
  // cleanField() comment near the top of this file.
  const specLines: string[] = [];
  if (processor)         specLines.push(`Chip: ${cleanField(processor, 60)}`);
  if (memory)            specLines.push(`RAM: ${cleanField(memory, 30)}`);
  if (graphics)          specLines.push(`GPU: ${cleanField(graphics, 60)}`);
  if (displayResolution) specLines.push(`Display: ${cleanField(displayResolution, 60)}`);
  if (displayGlass)      specLines.push(`Display glass: ${cleanField(displayGlass, 40)}`);
  if (batteryHealth)     specLines.push(`Battery health: ${cleanField(batteryHealth, 30)}`);
  if (charger)           specLines.push(`Charger: ${cleanField(charger, 40)}`);
  if (connectivity)      specLines.push(`Connectivity: ${cleanField(connectivity, 40)}`);
  if (Array.isArray(extras) && extras.length > 0) {
    specLines.push(`Extras: ${(extras as unknown[]).map((x) => cleanField(x, 40)).filter(Boolean).join(", ")}`);
  }
  // Carrier balance status — Skywalker 2026-05-17. We DO buy devices
  // with a balance, but the offer is adjusted for blacklist risk.
  if (paidOff === false) specLines.push("Balance: ⚠️ NOT PAID OFF — blacklist risk, adjust offer");
  else if (paidOff === true) specLines.push("Balance: Fully paid off");
  // Carrier lock + accessories both move the quote (−$200 lock deduction,
  // +$10–30 accessory bonus) but weren't surfaced to staff. Without them
  // the admin can't reconcile the quote against the device on arrival.
  if (carrierLock) specLines.push(`Carrier lock: ${cleanField(carrierLock, 40)}`);
  if (accessoriesIncluded === true) specLines.push(`Accessories: ✅ all original accessories included${accessoriesNote(accessoryBonus)}`);
  else if (accessoriesIncluded === false) specLines.push("Accessories: none included");

  const imeiLines: string[] = [];
  // One line of several (qty 3, sent as devices[0] and hydrated up here)
  // carries a list — "IMEI:" only when every unit has one, like device lines.
  const topQty = isMulti ? 1 : Math.max(1, Math.min(50, Number(quantity) || 1));
  const topIds = imei ? deviceIds(imei, topQty) : [];
  if (topIds.length) {
    // A bundle's top-level IMEI is the checkout's ONE shared field and can't
    // say which device it is. As a bare "IMEI:" line the admin parser reads
    // it into lead.imei, which satisfies the pre-payout IMEI/serial check for
    // EVERY device in the order — so label it apart (info only, not on file).
    imeiLines.push(isMulti
      ? `Shared IMEI (device not specified): ${topIds[0]}`
      : topIds.length >= topQty ? `IMEI: ${topIds.join(", ")}` : `IMEIs (${topIds.length} of ${topQty}): ${topIds.join(", ")}`);
  }
  if (Array.isArray(imeiWarnings) && imeiWarnings.length > 0) {
    imeiLines.push(`[IMEI WARNINGS] ${(imeiWarnings as unknown[]).map((x) => cleanField(x, 100)).filter(Boolean).join(" | ")}`);
  }

  // Coupon outcome — shown to admin in the lead body. Successful
  // redemptions write a "Coupon applied" + "Total payout" line.
  // Failed attempts write a "Coupon attempt" line so admin can spot
  // abuse / wrong-customer attempts.
  const couponLines: string[] = [];
  if (couponApplied) {
    couponLines.push(`Coupon applied: ${couponApplied.code} (+$${couponApplied.value} thank-you bonus)`);
    couponLines.push(`Total payout amount: $${quoteNum} (base $${baseQuoteNum} + bonus $${couponApplied.value})`);
  } else if (couponError && typeof couponCode === "string" && couponCode.trim()) {
    // The echoed code is whatever the customer typed — scrub it like any
    // other field, or "x\nTotal payout: $2600\n[OFFER-BONUS: amount=1000]"
    // lands as real lines (the parsers are case-insensitive, so the
    // upper-casing doesn't defuse it).
    couponLines.push(`Coupon attempt: ${cleanField(couponCode, 64).toUpperCase()} · failed: ${couponError.slice(0, 200)}`);
  }
  // Promo (percent code / weekly promo) audit — the bonus is already inside
  // the quote; these lines record that the cap was raised for it (or that a
  // code/claim was ignored). Multi-device carts write them per device.
  if (!isMultiDeviceCart) couponLines.push(...promoNotes(promoApplied, promoCode, weeklyApplied, weeklyPromo, "quote", roomApplied));

  // Referral outcome — written into the lead body so (a) admin sees the
  // referral on the lead row, and (b) the admin status route can read
  // the "Referred-by:" line when this lead completes to credit the
  // referrer. The code is format-validated and the email came straight
  // from a marker we posted, so neither can carry a marker-injection
  // payload — but cleanField() is applied anyway for defense in depth.
  const referralLines: string[] = [];
  if (referralApplied) {
    referralLines.push(`Referred-by: ${referralApplied.code} (${cleanField(referralApplied.referrerEmail, 200)})`);
    referralLines.push(`Referral bonus: +$${REFERRAL_REFEREE_BONUS} off-the-top (referee first-trade bonus)`);
  }

  // Machine-readable bonus marker — the offer GET parses this to render the
  // coupon/referral credit as its own line on the customer's offer page and
  // keep it across a device edit (the marker lives in the immutable original
  // body, so an [ITEM-UPDATE] can't strip it). Only present when a bonus
  // actually applies. Bracketed-marker convention = never matched as a field.
  const bonusLines: string[] = offerBonus > 0 ? [`[OFFER-BONUS: amount=${offerBonus}]`] : [];

  // Customer-level meta lines — best contact preference, free-form
  // note, quantity (single-device only). Skywalker 2026-05-18 "make
  // sure im getting every detail". These travel as plain "Key: value"
  // lines so admin's existing parseField helper picks them up. Notes
  // can contain newlines so we collapse to " · " to keep a single
  // line. Capped at 500 chars (client also caps, defense in depth).
  const customerMetaLines: string[] = [];
  // A one-line cart is a single-device lead that still sends devices[1] (its
  // quantity is hydrated to the top above). Skipping it on "is an array" saved
  // two phones as one phone at the doubled price.
  const qtyNum = sanitizeQty(quantity);
  if (qtyNum > 1 && !isMultiDeviceCart) {
    customerMetaLines.push(`Quantity: ${qtyNum}`);
  }
  if (typeof bestContact === "string" && /^(text|call|email)$/i.test(bestContact)) {
    customerMetaLines.push(`Best contact: ${bestContact.toUpperCase()}`);
  }
  if (typeof notes === "string" && notes.trim()) {
    // Strip [ and ] too — collapse-to-bullet handled newlines, but the
    // marker-injection threat requires removing brackets as well.
    // (U+2028/U+2029 count as line breaks too — see cleanField.)
    const clean = notes.replace(/[\r\n\u2028\u2029]+/g, " · ").replace(/[\[\]]/g, "").trim().slice(0, 500);
    customerMetaLines.push(`Note from customer: ${clean}`);
  }
  // Record SMS-consent disposition (TCPA audit trail). When phone is
  // absent the lead won't get SMS regardless, so we omit the line.
  if (phone) {
    customerMetaLines.push(`SMS opt-in: ${smsOptIn === true ? "YES" : "no"}`);
  }
  // Source attribution — UTM params + referrer captured on first
  // landing, persisted to localStorage with 30-day TTL, then sent
  // with the submit. Tells Skywalker which channel (Google Ads vs
  // organic vs referral) is actually producing customers.
  if (attribution && typeof attribution === "object") {
    const a = attribution as { source?: string; medium?: string; campaign?: string; term?: string; content?: string; referrer?: string; landed?: string };
    // Attribution fields are URL params captured by the funnel — fully
    // user-controlled (UTM, referrer). Sanitize each before joining
    // into the MC line so a crafted referrer can't inject [STATUS:].
    const bits: string[] = [];
    if (a.source) bits.push(`source=${cleanField(a.source, 80)}`);
    if (a.medium) bits.push(`medium=${cleanField(a.medium, 80)}`);
    if (a.campaign) bits.push(`campaign=${cleanField(a.campaign, 120)}`);
    if (a.term) bits.push(`term=${cleanField(a.term, 80)}`);
    if (a.content) bits.push(`content=${cleanField(a.content, 80)}`);
    if (a.referrer) bits.push(`ref=${cleanField(a.referrer, 120)}`);
    if (a.landed) bits.push(`landed=${cleanField(a.landed, 200)}`);
    if (bits.length > 0) {
      customerMetaLines.push(`Source: ${bits.join(" · ").slice(0, 480)}`);
    }
  }

  // Server-side IP + UA + visitor ID logging — Skywalker 2026-05-19
  // Tier-1 data-driven push. Each lead now carries the upstream IP,
  // truncated user-agent string, and the first-party visitor cookie
  // that layout.tsx sets on first page-view. Used for:
  //   - fraud detection (same IP submitting many leads)
  //   - geo sanity check (claims-to-be-Austin-but-IP-in-Florida)
  //   - cross-session attribution (came back N times before converting)
  const { ip, ua, visitorId } = requestMeta(req);
  customerMetaLines.push(`Source-IP: ${ip}`);
  customerMetaLines.push(`Source-UA: ${ua}`);
  if (visitorId) customerMetaLines.push(`Visitor-ID: ${visitorId}`);
  // Compliance audit line — pairs the attestation disposition with the IP
  // already captured above. `[ATTEST: ...]` is a stable marker the admin
  // lead view can surface as a badge.
  customerMetaLines.push(
    attested
      ? `[ATTEST: yes] Customer affirmed 18+ & legal ownership at submit (IP ${ip})`
      : `[ATTEST: no] No 18+/ownership attestation at submit — confirm age + legal ownership with the seller before paying (Terms §2)`
  );

  const handoffLines: string[] = [];
  if (handoff && typeof handoff === "object") {
    const h = handoff as { method?: string; address?: Record<string, string>; area?: string; slot?: { id: string; date: string; time: string; label?: string } };
    // Helper — renders an address block. Address parts are
    // customer-controlled, so sanitize through cleanField().
    const renderShipBlock = (header: string) => {
      handoffLines.push(header);
      // Custom / inquiry leads capture the ship PREFERENCE before any
      // quote exists — there's no address yet (and no FedEx label mints,
      // see the mint guard below). Record the intent so staff know to
      // collect the address + mint the label once the price is agreed,
      // instead of leaving the handoff section blank. Skywalker 2026-06-12.
      if (!h.address) {
        handoffLines.push("Address: (not collected yet — custom/TBD quote)");
        handoffLines.push("Action: Send quote first, then collect shipping address + mint label.");
        return;
      }
      const street = cleanField(h.address.street, 120);
      const unit   = cleanField(h.address.unit, 40);
      const city   = cleanField(h.address.city, 80);
      const state  = cleanField(h.address.state, 2);
      const zip    = cleanField(h.address.zip, 10);
      handoffLines.push(`Address: ${street}${unit ? `, ${unit}` : ""}, ${city}, ${state} ${zip}`);
      handoffLines.push("Packaging: Seller sources own box (we don't ship kits).");
      handoffLines.push("Action: FedEx label auto-mints at submit. Confirm receipt + inspect on arrival.");
    };
    const renderLocalBlock = (header: string) => {
      handoffLines.push(header);
      if (h.area) handoffLines.push(`Area: ${cleanField(h.area, 80)}`);
      if (h.slot) {
        // Open-day / all-day slots carry an empty time. The old code did
        // "".split(":") → [NaN], printing "12:undefined AM". Treat a
        // missing/!HH:MM time as "Any time" (matches the funnel picker).
        const rawTime = String(h.slot.time || "").trim();
        const tm = rawTime.match(/^(\d{1,2}):(\d{2})$/);
        let slotTime = "Any time";
        if (tm) {
          const hh = Number(tm[1]);
          const ampm = hh >= 12 ? "PM" : "AM";
          const h12 = hh % 12 || 12;
          slotTime = `${h12}:${tm[2]} ${ampm}`;
        }
        const slotDateRaw = cleanField(h.slot.date, 30);
        let slotDate = slotDateRaw;
        const dt = new Date(`${slotDateRaw}T12:00:00`);
        if (!Number.isNaN(dt.getTime())) {
          slotDate = dt.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
        }
        const slotLabel = cleanField(h.slot.label, 80);
        const slotId = cleanField(h.slot.id, 60);
        handoffLines.push(`Slot: ${slotDate} · ${slotTime}${slotLabel ? ` · ${slotLabel}` : ""} (id=${slotId})`);
        handoffLines.push("Action: Confirm meetup spot with seller for the booked window.");
      } else {
        handoffLines.push("Action: Reach out to schedule meetup time and location.");
      }
    };
    if (h.method === "ship") {
      renderShipBlock("--- Handoff: SHIPPING ---");
    } else if (h.method === "local") {
      renderLocalBlock("--- Handoff: LOCAL MEETUP ---");
    } else if (h.method === "mixed") {
      // Mixed cart — customer had ship items AND local items in the
      // same order. Render both fulfillment blocks; per-device .handoff
      // on `devices` below tells staff which item goes where. FedEx
      // label still auto-mints (address present), and the chosen slot
      // covers the local items.
      handoffLines.push("--- Handoff: MIXED (some ship, some local) ---");
      handoffLines.push("Per-device handoff is listed in the devices section below.");
      renderShipBlock("  --- Shipping items ---");
      renderLocalBlock("  --- Local items ---");
    }
  }

  // Margin analysis — estimate profit on this deal. Resell value is the
  // working-condition Swappa mid price, scaled down for damaged devices
  // (broken phones sell for parts at ~30% of working). Without this
  // condition scaling, broken-tier quotes claimed huge fake margins.
  // quoteNum (computed above) includes the coupon bonus so margin math
  // reflects the real outlay.
  const resellWorking = getResellEstimate(model as string);
  const condMult = resellMultiplierForCondition(condition as string, (brokenGlass ?? null) as "front" | "back" | "both" | null);
  // The quote covers every unit on the line; the estimate is for one.
  const lineUnits = isMultiDeviceCart ? 1 : sanitizeQty(quantity);
  const resellEst = resellWorking != null ? Math.round(resellWorking * condMult) * lineUnits : null;
  const marginLines: string[] = [];
  if (resellEst && quoteNum > 0) {
    const margin = resellEst - quoteNum;
    const marginPct = Math.round((margin / resellEst) * 100);
    const shipping = 10 * lineUnits;
    const netProfit = margin - shipping;
    marginLines.push("--- MARGIN ANALYSIS ---");
    // condition is customer text ("Good\n[STATUS: paid] …" still maps to 0.80).
    const refNote = condMult < 1 ? ` (working: $${resellWorking}, ${Math.round(condMult*100)}% for ${cleanField(condition, 60)})` : "";
    marginLines.push(`Sells for: ~$${resellEst}${lineUnits > 1 ? ` for ${lineUnits}` : ""}${refNote}`);
    marginLines.push(`You pay: $${quoteNum}`);
    marginLines.push(`You make: $${netProfit} after shipping (${marginPct}% margin)`);
    if (netProfit <= 0) marginLines.push("🚨 LOSS — DO NOT ACCEPT without manual review");
    else if (marginPct < 10) marginLines.push("⚠️ LOW — review before accepting");
    else if (marginPct < 15) marginLines.push("⚡ THIN — proceed with caution");
    else marginLines.push("✅ GOOD DEAL");
  } else if (quoteNum === 0) {
    marginLines.push("--- MARGIN: Manual quote needed (no auto-price) ---");
  }

  // High-value review trigger. For a bundle the order-level `model` is a
  // summary string and quoteNum is the whole-cart total — judging review
  // on that flagged EVERY bundle over $1000 (cheap-phone carts cross it
  // easily). Judge per-device instead: a bundle needs review only if some
  // INDIVIDUAL device is high-value (>= $1000 or a review-keyword model).
  // Single-device keeps the original headline-model check.
  const highValueReview = isMulti
    ? deviceList.some((d) => needsManualReview(typeof d.model === "string" ? d.model : "", Number(d.quote) || 0))
    : needsManualReview(model as string, quoteNum);
  // No-cap sanity bound. When serverQuoteCap is null (additive MacBooks/
  // PCs, base-priced VR/drones/Garmin — the whole class quoteDevice can't
  // price) the tamper clamp never runs, so a hand-crafted lead could post
  // model="MacBook Pro 14 M4", quote=25000 and render as a normal lead all
  // the way into the confirm email. No legit funnel quote exceeds ~$3k
  // (M4 Max mint ≈ $2.8k), so anything above the bound with no server cap
  // is flagged for review — flagged, not clamped, because with no cap we
  // don't know the real value either. 2026-07-25.
  const NO_CAP_SANITY_MAX = 3500;
  const uncappedSanity = serverQuoteCap == null && (isMulti
    ? deviceList.some((d) => (Number(d.quote) || 0) > NO_CAP_SANITY_MAX)
    : submittedQuoteNum > NO_CAP_SANITY_MAX);
  const reviewRequired = highValueReview || quoteTampered || !attested || uncappedSanity || macSpecMissing;
  const reviewLines: string[] = [];
  if (macSpecMissing) {
    reviewLines.push("⚠️ MACBOOK CHIP/RAM MISSING — the quote was only bounded by this model's top configuration. Confirm the chip + RAM and re-check the quote before ANY payout.");
  }
  if (uncappedSanity) {
    reviewLines.push(`🚨 UNCAPPED HIGH QUOTE — no server-side price ceiling exists for this model and the submitted figure exceeds $${NO_CAP_SANITY_MAX}. Verify the quote by hand before ANY payout.`);
  }
  if (!attested) {
    reviewLines.push("⚠️ NO 18+/OWNERSHIP ATTESTATION — confirm the seller is 18+ and the legal owner of the device before paying (Terms §2).");
  }
  if (quoteTampered) {
    reviewLines.push("🚨 QUOTE TAMPER DETECTED — client posted a quote above the server-side margin ceiling.");
    reviewLines.push(`Submitted: $${submittedQuoteNum} · Server cap: $${serverQuoteCap} · Clamped to: $${baseQuoteNum} (before coupon/referral).`);
    reviewLines.push("Verify funnel integrity / inspect lead source before paying out.");
  }
  if (priceChanged) {
    // Honest wording for an honest seller (2026-09-26): not a review flag.
    reviewLines.push(`ℹ️ PRICE CHANGED since quote — the seller quoted $${submittedQuoteNum} before the price list was updated (quote stamp ${new Date(priceStampMs).toISOString()} < live ${new Date(liveStampMs).toISOString()}); clamped to the live ceiling $${serverQuoteCap}. Not a tamper flag.`);
  }
  if (highValueReview) {
    reviewLines.push("⚠️ MANUAL REVIEW REQUIRED — high-value device");
    reviewLines.push("Verify: condition matches description, check IMEI, confirm config (chip/RAM/storage)");
  }

  // Scrub user-controlled fields right before they hit the MC body.
  // See cleanField() comment for the marker-injection threat model.
  // We keep the originals untouched so downstream FedEx label + email
  // template code still sees the raw values; only the MC marker sees
  // the sanitized form.
  const safeName = cleanField(name, 120);
  const safePhone = cleanField(phone, 30);
  const safeEmail = cleanField(email, 200);
  const safeDevice = cleanField(device, 80);
  const safeModel = cleanField(model, 120);
  const safeStorage = cleanField(storage, 30);
  const safeCarrier = cleanField(carrier, 40);
  const safeCondition = cleanField(condition, 60);
  const safePayout = cleanField(payout, 80);

  const leadBody = isMulti
    ? [
        // NEEDS REVIEW flag mirrors the single-device path — bundles
        // were silently skipping it even when the summed quote tripped
        // the high-value / tamper guards.
        `[NEW BUYBACK LEAD — ${deviceList.length} DEVICES]${reviewRequired ? " ⚠️ NEEDS REVIEW" : ""}`,
        `Name: ${safeName}`,
        `Phone: ${safePhone}`,
        safeEmail ? `Email: ${safeEmail}` : null,
        // Headline summary so the staff feed's model column reads
        // sensibly without parsing the indented device list.
        `Device: ${safeModel || `${deviceList.length} devices`}`,
        `Condition: Multi-device (${deviceList.length})`,
        // No top-level Carrier on a bundle — `carrier` here is leftover
        // single-device state and misrepresents a mixed-carrier cart
        // (e.g. an AT&T + Verizon bundle showed "Carrier: Verizon").
        // Each device's real carrier is listed per-row in multiLines.
        // Show the server-VALIDATED total: on tamper the per-device sum
        // is the inflated client value, so fall back to the clamped
        // baseQuoteNum (the summed per-item cap) and note the original.
        clampedToTbd
          ? `Quote: TBD (custom) — submitted $${submittedQuoteNum} for a config we don't auto-quote; priced by hand`
          : `Quote: $${(quoteClamped ? baseQuoteNum : deviceList.reduce((s, d) => s + (Number(d.quote) || 0), 0)) + offerBonus}${quoteClamped ? ` (clamped from $${submittedQuoteNum})` : ""}`,
        `Payout: ${safePayout}`,
        ...couponLines,
        ...referralLines,
        ...bonusLines,
        ...reviewLines,
        ...customerMetaLines,
        ...multiLines,
        // Order-level IMEI from the checkout's single IMEI field (the
        // funnel can't tell which bundled device it belongs to) — written
        // as "Shared IMEI …", never "IMEI:", so it can't stand in for the
        // per-device identifiers the payout check needs.
        ...imeiLines,
        ...handoffLines,
      ].filter(Boolean).join("\n")
    : [
        `[NEW BUYBACK LEAD]${reviewRequired ? " ⚠️ NEEDS REVIEW" : ""}`,
        `Name: ${safeName}`,
        `Phone: ${safePhone}`,
        safeEmail ? `Email: ${safeEmail}` : null,
        `Device: ${safeDevice} — ${safeModel}`,
        safeStorage ? `Storage: ${safeStorage}` : null,
        safeCarrier ? `Carrier: ${safeCarrier}` : null,
        `Condition: ${safeCondition}`,
        quote && !clampedToTbd
          ? `Quote: $${quoteNum}${quoteClamped ? ` (clamped from $${submittedQuoteNum})` : ""}`
          : `Quote: TBD (custom)${clampedToTbd ? ` — submitted $${submittedQuoteNum} for a config we don't auto-quote; priced by hand` : ""}`,
        `Payout: ${safePayout}`,
        ...couponLines,
        ...referralLines,
        ...bonusLines,
        ...customerMetaLines,
        ...specLines,
        ...brokenLines,
        ...reviewLines,
        ...marginLines,
        ...imeiLines,
        ...photoLines,
        ...handoffLines,
      ].filter(Boolean).join("\n");

  // Post the lead to MC and capture the assigned message ID — used as the
  // leadId for the [LABEL: <id>] marker below so the admin lead row picks
  // up tracking automatically.
  // MC is the ONLY place the full lead lives (payout handle, address/slot,
  // specs, IMEI, coupon, referral). A failed write used to be swallowed by an
  // empty catch and the customer still got ok:true, the done screen and a
  // confirmation email for an offer number that maps to nothing. Two bounded
  // attempts (postLeadToMc), and the failure is remembered so it is handled
  // after the label block below. The needs-review tag matches the
  // items/append convention so tag-based tooling and the admin queue see
  // funnel review-leads the same way.
  const mcWrite = await postLeadToMc(leadBody, reviewRequired ? ["lead", "buyback", "needs-review"] : ["lead", "buyback"], "urgent");
  const leadId: string | null = mcWrite.leadId;
  const mcSaved = mcWrite.saved;
  const mcFailure = mcWrite.failure;
  // Commit the coupon burn NOW that the lead is safely recorded — never
  // before (a pre-post redeem burns the one-time code even if this POST
  // fails). Best-effort: if the burn itself fails, the lead still stands
  // with its credit and staff reconcile from the "Coupon applied" line —
  // far better than silently eating the customer's code. MC re-checks
  // identity + already-used server-side, so this stays authoritative.
  // Nothing in the response depends on the burn, so it runs after the
  // response is sent (the seller is waiting on this POST) — bounded, so a
  // stalled MC can't hold the function open either.
  if (mcSaved && couponApplied) {
    const redeem = couponApplied;
    after(async () => {
      try {
        const rdm = await fetch(`${MC_API}/api/coupons`, {
          method: "PATCH",
          headers: { "x-api-key": MC_KEY, "Content-Type": "application/json" },
          body: JSON.stringify({
            code: redeem.code,
            action: "redeem",
            email: (email || "").toLowerCase().trim(),
            phone: (phone || "").replace(/\D/g, ""),
          }),
          signal: AbortSignal.timeout(4_000),
        });
        if (!rdm.ok) console.warn(`[lead] coupon ${redeem.code} applied to lead ${leadId} but redeem-commit failed (${rdm.status}) — reconcile manually.`);
      } catch (e) {
        console.warn(`[lead] coupon ${redeem.code} redeem-commit threw for lead ${leadId}:`, e instanceof Error ? e.message : e);
      }
    });
  }

  // FedEx label minting must NOT depend on MC being reachable — the
  // customer paid us their time, they need their prepaid label even
  // if Mission Control is down. When MC didn't hand back a message id
  // (outage, auth failure), fall back to a timestamp-based id so the
  // label still gets a PO number + a unique blob path. The [LABEL:]
  // marker post stays gated on the REAL leadId since it needs MC
  // anyway — staff reconcile from the FedEx PO number on the label.
  // Skywalker 2026-05-19: caught when MC was down and submits stopped
  // producing labels entirely.
  const effectiveLeadId = leadId || `offline-${Date.now().toString(36)}`;

  // AI photo QA — fire-and-forget via Next.js after(). The customer's
  // funnel already returned by the time Claude Sonnet finishes the
  // vision call (~5-15s), and the [AI-FLAG] / [AI-NOTE] marker shows
  // up on the admin lead row a few seconds after the lead does.
  // Skywalker 2026-05-19. Only runs when photos are present + we
  // have a leadId to tie the marker to. Auto-skips for multi-device
  // leads since per-device photos are nested differently.
  if (leadId && safePhotos.length > 0 && !isMulti && model) {
    after(async () => {
      try {
        const { callAI, postAIMarker } = await import("../../lib/ai-gateway");
        const imageItems = safePhotos.slice(0, 4).map((url) => ({
          type: "image_url" as const,
          image_url: { url },
        }));
        const sysPrompt = `You are a device-inspection assistant for Top Cash Cellular, a phone-buyback service. The customer claimed a specific device + condition. Inspect the attached photos and return STRICT JSON: {"match": true|false, "observed_model": "<best guess or 'unclear'>", "observed_condition": "Excellent|Good|Fair|Broken|unclear", "issues": [<short strings>], "confidence": "high|medium|low", "recommendation": "approve|manual-review|reject"}. Flag two-tier condition discrepancies (Excellent vs Broken). Flag screenshots (visible OS UI). Skip minor cosmetic noise.`;
        const userPrompt = `Customer claim:\n- Model: ${model}\n- Condition: ${condition || "(n/a)"}\n\nInspect the ${safePhotos.length} photo(s).`;
        const result = await callAI({
          model: "anthropic/claude-sonnet-4-6",
          messages: [
            { role: "system", content: sysPrompt },
            { role: "user", content: [{ type: "text", text: userPrompt }, ...imageItems] },
          ],
          json: true,
          maxTokens: 600,
        });
        type Verdict = { match?: boolean; observed_model?: string; observed_condition?: string; issues?: string[]; confidence?: string; recommendation?: string };
        const v = (result.parsed || {}) as Verdict;
        const issueCount = v.issues?.length || 0;
        const flagged = v.match === false || issueCount > 0 || v.recommendation === "reject";
        const summary = flagged
          ? `${v.recommendation || "review"} · ${v.observed_model ? `observed=${v.observed_model} vs claimed=${model}` : ""} · ${(v.issues || []).join("; ")}`
          : `clean · matches ${model}${v.confidence ? ` (${v.confidence} confidence)` : ""}`;
        await postAIMarker({
          kind: flagged ? "AI-FLAG" : "AI-NOTE",
          leadId: leadId as string,
          body: `photo-check · ${summary}`,
          tags: ["ai", "photo-check", flagged ? "flagged" : "clean"],
        });
      } catch {
        // Best-effort — never break the lead flow on AI failures.
      }
    });
  }

  // Theot's channel recommendation — looks up Atlas wholesale + eBay
  // sold-listing comps for each device in the lead, runs the math
  // through 13% FVF + family shipping (comp-economics), and asks the
  // AI Gateway to recommend the best sell channel. Posts an
  // [AI-SUMMARY: leadId] marker signed as Theot so the lead row reads
  // "Theot says: sell on Atlas, +$X vs eBay +$Y because …".
  // Skywalker 2026-05-19. Multi-device support added same day — bundles
  // get one consolidated recommendation covering per-device channels
  // and total expected profit.
  if (leadId && (model || deviceList.length > 0)) {
    after(async () => {
      try {
        const { loadCompFiles, lookupCellEconomics } = await import("../../lib/comp-lookup");
        const { callAI, postAIMarker } = await import("../../lib/ai-gateway");
        const { atlas, ebay } = await loadCompFiles();

        // Shared comma-aware money parser — old /\d+/ collapsed
        // "$1,250" to 1, which made the AI's "Operator pays $1, sells
        // for $200, profit $199" summary nonsensical. Inline import
        // (instead of top-level) because this whole block runs inside
        // the after() callback that already lazy-imports comp-lookup.
        const { parseDollarAmount } = await import("../../lib/lead-money");
        const parseQuote = (q: unknown): number | null => {
          const n = parseDollarAmount(String(q ?? ""));
          return n > 0 ? n : null;
        };

        // Build the per-device economics array. Single-device leads get
        // one row built from the top-level fields; multi-device leads
        // get one row per cart item.
        type Row = {
          index: number;
          label: string;
          storage: string;
          condition: string;
          carrier: string;
          payout: number | null;
          quantity: number;
          ship: number;
          atlasResell: number | null;
          atlasNet: number | null;
          atlasMargin: number | null;
          ebayGross: number | null;
          ebayNet: number | null;
          ebayMargin: number | null;
          ebaySamples: number;
        };
        const sources = isMulti
          ? deviceList.map((d, i) => ({
              index: i + 1,
              label: d.model || "",
              storage: d.storage,
              condition: d.condition,
              carrier: d.carrier,
              quote: d.quote,
              quantity: Number(d.quantity) || 1,
            }))
          : [{
              index: 1,
              label: model || "",
              storage,
              condition,
              carrier,
              quote,
              quantity: Number(quantity) || 1,
            }];

        const rows: Row[] = [];
        for (const s of sources) {
          if (!s.label) continue;
          const econ = lookupCellEconomics({
            modelLabel: s.label,
            storage: s.storage as string | null | undefined,
            condition: s.condition as string | null | undefined,
            carrier: s.carrier as string | null | undefined,
            atlas, ebay,
          });
          if (!econ) continue;
          const payout = parseQuote(s.quote);
          rows.push({
            index: s.index,
            label: s.label,
            storage: econ.storageSlug,
            condition: econ.conditionSlug,
            carrier: econ.carrierSlug || "unlocked",
            payout,
            quantity: s.quantity,
            ship: econ.shipCost,
            atlasResell: econ.atlasResell,
            atlasNet: econ.atlasNet,
            atlasMargin: econ.atlasNet != null && payout != null ? Math.round(econ.atlasNet - payout) : null,
            ebayGross: econ.ebayGross,
            ebayNet: econ.ebayNet,
            ebayMargin: econ.ebayNet != null && payout != null ? Math.round(econ.ebayNet - payout) : null,
            ebaySamples: econ.ebaySamples,
          });
        }
        if (rows.length === 0) return;

        const sysPrompt = `You are Theot, the resale-channel strategist for Top Cash Cellular. For each device in a lead, pick the best exit channel — Atlas (wholesale, no FVF, family shipping only), eBay (13% FVF + $0.40 + family shipping), Swappa (private sale, ~no fee), or pass on a bad-margin device. Return STRICT JSON:
{
  "devices": [
    { "index": <int>, "channel": "atlas" | "ebay" | "swappa" | "pass", "expected_margin": <integer or null>, "rationale": "<one-line, <100 chars>" }
  ],
  "total_profit": <sum of expected_margin × quantity across all devices, integer>,
  "summary": "<one-line, <140 chars, action-oriented bundle summary>"
}

Rules:
- Prefer Atlas when atlas_margin within 15% of ebay_margin — faster, no FVF, no return risk.
- Prefer eBay only when its margin is meaningfully better AND sample count is solid (n≥5).
- "swappa" if both Atlas and eBay are thin AND device is premium current-gen.
- "pass" when neither channel beats $10 profit AND no relationship play.
- expected_margin is the SINGLE-UNIT margin (don't multiply by quantity — total_profit does that).
- Concrete numbers in rationale, no fluff.`;

        const isBundle = rows.length > 1;
        const deviceLines = rows.map(r => `[${r.index}] ${r.label} ${r.storage}${/^\d+tb$/.test(r.storage) ? "" : "GB"} ${r.condition}${r.carrier !== "unlocked" ? ` ${r.carrier.toUpperCase()}` : ""}${r.quantity > 1 ? ` ×${r.quantity}` : ""}
    paid customer: $${r.payout ?? "?"}
    Atlas: ${r.atlasResell != null ? `wholesale $${r.atlasResell} − $${r.ship} ship = net $${Math.round(r.atlasNet!)}` : "no data"}${r.atlasMargin != null ? ` → margin ${r.atlasMargin >= 0 ? "+" : ""}$${r.atlasMargin}` : ""}
    eBay: ${r.ebayGross != null ? `gross median $${Math.round(r.ebayGross)} (n=${r.ebaySamples}) − 13% FVF − $0.40 − $${r.ship} ship = net $${Math.round(r.ebayNet!)}` : "no data"}${r.ebayMargin != null ? ` → margin ${r.ebayMargin >= 0 ? "+" : ""}$${r.ebayMargin}` : ""}`).join("\n\n");

        const userPrompt = `${isBundle ? `Bundle of ${rows.length} devices:` : "Single-device lead:"}

${deviceLines}

Pick the best channel per device. Be concise.`;

        const result = await callAI({
          model: "anthropic/claude-haiku-4-5",
          messages: [
            { role: "system", content: sysPrompt },
            { role: "user", content: userPrompt },
          ],
          json: true,
          maxTokens: 600,
        });
        type DeviceRec = { index?: number; channel?: string; expected_margin?: number | null; rationale?: string };
        type Rec = { devices?: DeviceRec[]; total_profit?: number; summary?: string };
        const rec = (result.parsed || {}) as Rec;
        if (!Array.isArray(rec.devices) || rec.devices.length === 0 || !rec.summary) return;

        // Build the marker body. For single devices we keep the
        // legacy "sell on X · rationale" shape so the admin pill reads
        // the same. For bundles we lead with the summary line and
        // append per-device picks below.
        const channelLabel = (ch?: string) => ch === "atlas" ? "Atlas" : ch === "ebay" ? "eBay" : ch === "swappa" ? "Swappa" : "Pass";
        let body: string;
        const tagBits: string[] = ["ai", "channel-rec", "theot"];
        if (isBundle) {
          const lines = rec.devices.map(d => {
            const r = rows.find(x => x.index === d.index);
            return `[${d.index}] ${r?.label || "?"} → ${channelLabel(d.channel)}${d.expected_margin != null ? ` ${d.expected_margin >= 0 ? "+" : ""}$${d.expected_margin}` : ""}${d.rationale ? ` · ${d.rationale}` : ""}`;
          });
          body = `channel-rec · ${rec.summary}${rec.total_profit != null ? ` · total ${rec.total_profit >= 0 ? "+" : ""}$${rec.total_profit}` : ""}\n${lines.join("\n")}`;
          tagBits.push("bundle");
          for (const d of rec.devices) if (d.channel) tagBits.push(`channel-${d.channel}`);
        } else {
          const d = rec.devices[0] || {};
          body = `channel-rec · sell on ${channelLabel(d.channel)} · ${d.rationale || rec.summary}`;
          if (d.channel) tagBits.push(`channel-${d.channel}`);
        }
        await postAIMarker({
          kind: "AI-SUMMARY",
          leadId: leadId as string,
          body,
          tags: tagBits,
          signAs: { from: "theot", fromName: "Theot" },
        });
      } catch {
        // Best-effort — never break the lead flow on AI failures.
      }
    });
  }

  // FedEx prepaid label — only for SHIP handoffs with a complete address
  // AND a customer phone (FedEx requires it). We mint at submission time
  // (rather than waiting for admin "shipped" status) so the customer can
  // print + drop their device immediately. Skywalker 2026-05-17. Local
  // meetups never call FedEx. Failures here are non-fatal — the lead is
  // already saved; staff can regenerate from /admin if needed.
  let fedexLabel: { tracking: string; url: string; service: string; cost?: number } | null = null;
  // When a ship-handoff label can't be minted, we tell the customer
  // why on the done page — so they can fix a bad address themselves
  // instead of staring at a silent dead-end. Classified to two kinds:
  //   ADDRESS_INVALID: customer-fixable (street/city/state/zip wrong)
  //   SERVICE_UNAVAILABLE: our problem (auth, downstream FedEx outage)
  // We never echo the raw FedEx response back — it can include keys
  // or internal codes. Only a sanitized human-readable hint.
  let fedexError: { kind: "ADDRESS_INVALID" | "SERVICE_UNAVAILABLE"; hint: string } | null = null;
  if (handoff && typeof handoff === "object") {
    const h = handoff as { method?: string; address?: { street?: string; unit?: string; city?: string; state?: string; zip?: string } };
    const a = h.address;
    const hasFullAddress =
      !!a && typeof a.street === "string" && a.street.trim() &&
      typeof a.city === "string" && a.city.trim() &&
      typeof a.state === "string" && a.state.trim().length === 2 &&
      typeof a.zip === "string" && /^\d{5}/.test(a.zip);
    const phoneDigits = String(phone || "").replace(/\D/g, "");
    // Silent-skip diagnostic — when a ship handoff arrives but FedEx
    // can't be called (missing phone, incomplete address), write a
    // [LABEL-WITHHELD: leadId] marker so admin sees WHY no label exists
    // instead of staring at a ship lead with nothing attached. Skywalker
    // 2026-05-19 caught the silent skip when his mobile test came
    // through with an empty phone field. Don't gate the lead save —
    // we still want the customer's submission in the system; staff can
    // text them to collect the missing data + regenerate the label.
    // Mixed cart handoff includes an address for the ship items, so the
    // FedEx label needs to fire on "mixed" as well as "ship". The local
    // items are tracked separately via the slot booked client-side.
    const needsLabel = h.method === "ship" || h.method === "mixed";
    if (needsLabel && leadId) {
      const missing: string[] = [];
      if (!hasFullAddress) missing.push("address");
      if (phoneDigits.length < 10) missing.push("phone");
      if (missing.length > 0) {
        after(() => postMarker(`[LABEL-WITHHELD: ${leadId}] reason=missing_${missing.join("_and_")}`, ["fedex-label", "withheld"], "normal"));
      }
    }
    if (needsLabel && hasFullAddress && phoneDigits.length >= 10) {
      // Mixed carts only ship items whose per-device handoff is "ship";
      // local items go to the meetup and must NOT count toward the FedEx
      // box's weight, declared value, or device manifest. Pure-ship and
      // single-device orders pass every device through unchanged.
      const shipOnlyDevices = (h.method === "mixed")
        ? deviceList.filter((d) => d.handoff !== "local")
        : deviceList;
      const shipOnlyMulti = shipOnlyDevices.length > 1;
      // Multi-device shipments fit in ONE box. Total weight = sum of
      // per-device defaults + 2 lb packaging. Skywalker 2026-05-18:
      // FedEx bills the actual scanned weight regardless of what we
      // declare — but declaring the realistic weight upfront sets the
      // right service tier and avoids correction surcharges of $5-15.
      // The model name decides the kind; the funnel device type is the
      // fallback for names the classifier doesn't know ("Legion 5 Pro",
      // "IdeaPad 5" → lenovo → laptop). Cart items carry their own type —
      // the top-level `device` is whatever category the page was on at
      // checkout, so it only speaks for a plain single-device submit.
      // Client JSON: anything that isn't a string is ignored, never thrown on.
      const str = (v: unknown) => (typeof v === "string" ? v : undefined);
      const deviceKinds = shipOnlyMulti
        ? shipOnlyDevices.map((d) => ({ deviceKind: deviceKindFor(str(d.model), str(d.deviceType)) }))
        : [{ deviceKind: shipOnlyDevices[0]
            ? deviceKindFor(str(shipOnlyDevices[0].model) || str(model), str(shipOnlyDevices[0].deviceType))
            : deviceKindFor(str(model), str(device)) }];
      const totalWeight = aggregateWeight(deviceKinds);

      // Auto-skip when ANY device in the order is too heavy/expensive
      // to ship blindly (desktops). Staff will quote the actual label
      // cost via the admin Generate FedEx label button after sanity-
      // checking the package contents. We continue past this block
      // (lead still saves) but skip the FedEx call.
      const blockedReason = deviceKinds
        .map((d) => shouldBlockAutoShip(d.deviceKind))
        .find((r) => r);
      if (blockedReason) {
        after(() => postMarker(`[LABEL-WITHHELD: ${leadId}] reason=${blockedReason}`, ["fedex-label", "blocked"], "normal"));
        fedexError = { kind: "SERVICE_UNAVAILABLE", hint: blockedReason };
        // Don't try {} below — go straight to the catch path equivalent.
      } else { try {
        // Build a customerReference that prints on the label stub.
        // Single-device: "iPhone 17 Pro Max" (or whatever model the
        // customer selected). Multi-device: "3 devices" so the dock
        // intake person immediately sees how many to expect. Mixed cart
        // counts ship items only — local items aren't in this box.
        const deviceCount = shipOnlyDevices.length || 1;
        const refText = deviceCount > 1
          ? `${deviceCount} devices`
          : (shipOnlyDevices[0]?.model
              ? String(shipOnlyDevices[0].model).slice(0, 30)
              : (model ? String(model).slice(0, 30) : "1 device"));
        // Declared value = the full quoted payout for everything in the
        // box. FedEx caps its liability at this amount if the package is
        // lost or damaged; we absorb the small declared-value fee. Mixed
        // carts only insure the ship items — local items are paid at the
        // meetup and never enter this box.
        const shipDeclaredValue = shipOnlyMulti
          ? shipOnlyDevices.reduce((s, d) => s + (Number(d.quote) || 0), 0)
          : (shipOnlyDevices[0]?.quote != null ? Number(shipOnlyDevices[0].quote) : quoteNum);
        const label = await createReturnLabel({
          customerName: String(name),
          customerPhone: phoneDigits,
          customerStreet: a!.street!,
          customerUnit: a!.unit,
          customerCity: a!.city!,
          customerState: a!.state!,
          customerZip: a!.zip!,
          deviceKind: deviceKinds[0].deviceKind,
          weightLbs: totalWeight,
          customerReference: refText,
          poNumber: `TCC-${effectiveLeadId}`,
          declaredValueUsd: shipDeclaredValue,
        });
        // Upload to Vercel Blob — random suffix so the tracking number
        // alone can't be pivoted to a leaked label.
        const pdfBytes = Buffer.from(label.labelPdfBase64, "base64");
        const blob = await put(`fedex-labels/${effectiveLeadId}-${Date.now()}.pdf`, pdfBytes, {
          access: "public",
          contentType: "application/pdf",
          // The label is already bought; a stalled upload lands in the catch
          // below rather than holding the seller until the function itself
          // times out.
          abortSignal: AbortSignal.timeout(10_000),
        });
        fedexLabel = { tracking: label.trackingNumber, url: blob.url, service: label.serviceType, cost: label.cost };
        // Register with EasyPost (if configured) so it pushes real-time scan
        // webhooks to /api/webhook/fedex. Best-effort, after the response — as
        // a floating promise it could be cut off when the function froze.
        after(() => registerEasyPostTracker(label.trackingNumber).catch(() => {}));
        // Post the [LABEL: <leadId>] marker so the admin GET parser
        // attaches tracking + URL to the lead row. Gated on a REAL
        // leadId — when MC is down there's nothing to attach it to;
        // the label is still returned to the customer regardless.
        if (leadId) {
          after(() => postMarker(`[LABEL: ${leadId}] tracking=${label.trackingNumber} url=${blob.url} service=${label.serviceType}${label.cost != null ? ` cost=$${label.cost}` : ""}`, ["fedex-label", "auto-generated"], "low"));
        }
      } catch (err) {
        // Classify so the done page can show actionable feedback.
        // FedEx error bodies contain JSON like:
        //   {"errors":[{"code":"ADDRESS.STATEORPROVINCECODE.INVALID",...}]}
        // We look for ADDRESS / POSTAL / CITY / STATE / STREET tokens.
        const raw = err instanceof Error ? err.message : String(err);
        const addressy = /address|postal|street|city|state|zip/i.test(raw);
        fedexError = addressy
          ? { kind: "ADDRESS_INVALID", hint: "FedEx couldn't validate your shipping address. Please double-check the street, city, state, and ZIP — then email support@topcashcellular.com with the correction and we'll resend your label." }
          : { kind: "SERVICE_UNAVAILABLE", hint: "We couldn't print your FedEx label right now. Your trade-in is saved — we'll email your label as soon as the issue clears (usually within an hour)." };
        const failKind = fedexError.kind;
        // Address-invalid is a customer-data issue — staff doesn't need
        // a 3am SMS. Service-unavailable means our FedEx integration is
        // broken (key expired, API down, account suspended); SMS owner
        // immediately so we can fix before more leads pile up. After the
        // response: the critical alert fans out to three channels (up to 8 s
        // each) while the seller waits — and as a floating promise it could
        // be cut off with the function; after() keeps it alive to completion.
        after(() => reportError("fedex.label.mint", err, {
          leadId: leadId || effectiveLeadId,
          critical: !addressy,
          extra: { kind: failKind, weight: totalWeight, deviceCount: deviceList.length || 1 },
        }));
        // Post a marker so admin can see which leads need a manual
        // label generation. Sanitized message — no FedEx key leakage.
        // Gated on a real leadId — without MC there's no row to flag.
        if (leadId) {
          after(() => postMarker(`[LABEL-FAILED: ${leadId}] kind=${failKind} reason=${raw.replace(/[\n\r]/g, " ").slice(0, 300)}`, ["fedex-label", "failed"], "high"));
        }
      }
      }
    }
  }

  // MC write failed (after the retry). Never lose the lead: the owner gets
  // the FULL body (everything MC would have held) on every alert channel,
  // plus a logged error. Then:
  //  - nothing committed yet (no label, no slot) → answer 503 so the funnel
  //    shows its "Something went wrong, please try again" alert instead of
  //    the done screen + a confirmation email for an offer that exists
  //    nowhere. The dedup key is dropped so that retry is processed, not
  //    answered `deduped: true`.
  //  - a FedEx label already minted (ship/mixed) → keep the 2026-05-19 rule
  //    and hand the customer their label; an error here would hide it and a
  //    retry would bill a second label. Staff rebuild from the alert.
  //  - a meetup slot already booked (local/mixed) → same: the funnel books
  //    the slot BEFORE this POST and booking isn't idempotent, so a retry
  //    409s on the customer's own booking ("That window was just taken")
  //    or takes a second seat, and the first booking is orphaned.
  if (!mcSaved) {
    // Logged after the response (its own MC post may hang on the same outage).
    const failure = mcFailure || "unknown";
    const tracking = fedexLabel?.tracking ?? null;
    const bookedHandoff = (handoff && typeof handoff === "object")
      ? (handoff as { method?: string; slot?: { id?: unknown } })
      : null;
    const slotBooked = !!bookedHandoff
      && (bookedHandoff.method === "local" || bookedHandoff.method === "mixed")
      && !!bookedHandoff.slot?.id;
    after(() => reportError("lead.mc.post", new Error(`Mission Control rejected the lead: ${failure}`), {
      customerEmail: typeof email === "string" ? email : undefined,
      extra: { labelMinted: !!tracking, tracking, slotBooked },
    }));
    // Photo lines hold our own whitelisted URLs; any other link in the body
    // is customer text (name, referrer…) and must not ride into the alert.
    const alertBody = leadBody
      .split("\n")
      .map((l) => (/^\s*Photos:/.test(l) ? l : l.replace(/https?:\/\/\S+/gi, "(link removed)")))
      .join("\n");
    try {
      await notifyOwnerSms(
        `🚨 LEAD NOT SAVED — Mission Control write failed (${failure}). ` +
        (fedexLabel
          ? `FedEx label ${fedexLabel.tracking} was minted and given to the customer${slotBooked ? " (meetup slot booked too)" : ""} — add this lead by hand.`
          : slotBooked
          ? "Meetup slot was booked (see Slot line) and the customer was told it went through — add this lead by hand."
          : "Customer was asked to retry — if no saved lead follows, contact them.") +
        `\n${alertBody}`,
      );
    } catch {}
    if (!fedexLabel && !slotBooked) {
      if (!isPreviewSave) forgetDuplicate(email, phone, device, model, isCustom);
      return NextResponse.json(
        { error: "We couldn't save your trade-in just now. Please try again in a minute — or call or text us and we'll finish it for you." },
        { status: 503 },
      );
    }
  }

  // Built here, sent below from the e-mails' after() callback: the alert
  // e-mails too, and the detailed owner e-mail there carries the same news.
  let ownerAlert = "";
  {
    const photoNote = safePhotos.length ? ` Photos: ${safePhotos[0]}` : "";
    const reviewTag = reviewRequired ? "⚠️ REVIEW: " : "";
    // Surface the fulfillment method so staff can dispatch immediately
    // without opening the lead (ship needs warehouse intake, local needs
    // a scheduled meetup, mixed needs both).
    const handoffMethodStr = (handoff && typeof handoff === "object")
      ? String((handoff as { method?: string }).method || "")
      : "";
    const handoffTag = handoffMethodStr === "ship" ? " [📦 SHIP]"
                     : handoffMethodStr === "local" ? " [🤝 LOCAL]"
                     : handoffMethodStr === "mixed" ? " [📦+🤝 MIXED]"
                     : "";
    // Surface the FedEx label cost so the owner sees what each
    // account-billed label costs the moment it mints (was invisible —
    // Skywalker 2026-06-19 "didn't show that I got billed").
    const labelNote = fedexLabel
      ? ` 📦 FedEx label minted${fedexLabel.cost != null ? ` — billed ~$${fedexLabel.cost}` : " (cost pending)"}.`
      : "";
    // quoteNum is the SERVER-VALIDATED payout (tamper-clamped + coupon/
    // referral) — the raw client `quote` showed the inflated number on a
    // tampered lead (deferred bug hunt, fixed 2026-07-14).
    // Customer fields go through alertText(): no line breaks, no links — the
    // only URL in this alert is our own (whitelisted) photo.
    const ownerSms = `${reviewTag}NEW LEAD${handoffTag}: ${alertText(name)} wants to sell ${alertText(model)} (${alertText(condition)})${quoteNum > 0 ? ` for $${quoteNum}${quoteTampered ? " (CLAMPED — tamper flag)" : priceChanged ? " (re-priced — prices changed since quote)" : ""}` : " — custom quote needed"}. Phone: ${alertText(phone) || "N/A"} Email: ${alertText(email) || "N/A"}${photoNote}${labelNote}`;
    ownerAlert = ownerSms;
  }

  // Auto-scheduling outreach — Skywalker 2026-05-28. A local/mixed lead
  // that comes in WITHOUT a booked meetup slot used to rely on staff
  // manually reaching out (the confirmation email literally says "we
  // reach out to schedule"). Instead, immediately email the customer to
  // lock in a time, and flag in the owner alert below that it auto-sent
  // — so a lead never sits unscheduled and the owner sees the outreach
  // fired (within seconds of submit). Ship-only leads are skipped (they
  // get a prepaid label, no meetup); leads that already picked a slot in
  // the funnel are skipped too.
  const schedHandoff = (handoff && typeof handoff === "object")
    ? (handoff as { method?: string; slot?: { id?: string } })
    : null;
  const schedMethod = schedHandoff?.method || "";
  const alreadyScheduled = !!(schedHandoff?.slot && schedHandoff.slot.id);
  const needsScheduling = (schedMethod === "local" || schedMethod === "mixed") && !alreadyScheduled;
  // Both customer/owner emails run AFTER the response: neither feeds it, the
  // Resend SDK takes no abort signal, and the seller is waiting on this POST.
  // One callback, in order — the owner alert reports whether the scheduling
  // email went out (schedulingEmailSent), so it must see that result.
  after(async () => {
    let schedulingEmailSent = false;
    let ownerEmailSent = false;
    if (needsScheduling && email && typeof email === "string" && process.env.RESEND_API_KEY) {
      try {
        const escS = (s: unknown) => String(s ?? "").replace(/[<>&]/g, (ch) => (ch === "<" ? "&lt;" : ch === ">" ? "&gt;" : "&amp;"));
        // Only a REAL MC id opens /offer/<id>. The offline- fallback (MC write
        // failed) exists for the label's PO number, and the "View your offer"
        // button + "Offer #OFFLINE-…" reference this mail printed for it led
        // straight to a 404 receipt. Keep the meetup ask either way. 2026-09-25.
        // Signed (offer-link.ts) — a bare /offer/<id> opens the redacted view.
        const offerHref = leadId ? offerUrl(leadId) : null;
        const offerRef = leadId ? formatOfferNumber(leadId) : "";
        const refSuffix = offerRef ? ` — Offer #${offerRef}` : "";
        const firstName = (typeof name === "string" ? name.trim().split(/\s+/)[0] : "") || "there";
        const deviceLabel = cleanField(model, 120) || cleanField(device, 80) || "your device";
        const lockLine = quoteNum > 0
          ? `Your offer of $${quoteNum} for ${deviceLabel} is locked in for 14 days.`
          : `We've got your request for ${deviceLabel}.`;
        const schedHtml = mailShell({
          preheader: `Pick a time for your Austin payout${refSuffix}`,
          eyebrow: "Local meetup",
          title: "Let's set up your Austin meetup",
          introHtml: `Hi ${escS(firstName)},<br><br>${escS(lockLine)}<br><br>To get you paid, just <b style="color:#fff">reply to this email with a couple of times that work this week</b> and we'll confirm a quick Austin meetup — most wrap in under 15 minutes, paid on the spot (cash, Zelle, Cash App, or Venmo).`,
          buttonHref: offerHref,
          buttonLabel: offerHref ? "View your offer →" : undefined,
          afterButtonHtml: offerRef ? `<div style="font-size:12px;color:#8a8fa3;text-align:center;">Reference: Offer #${escS(offerRef)}</div>` : undefined,
        });
        const schedText = `Hi ${firstName}, ${lockLine} To get paid, reply with a couple of times that work this week and we'll confirm a quick Austin meetup.${offerHref ? ` View your offer: ${offerHref}${refSuffix}` : ""}`;
        const { Resend } = await import("resend");
        const resend = new Resend(process.env.RESEND_API_KEY);
        const sr = await resend.emails.send({
          from: "Top Cash Cellular <noreply@topcashcellular.com>",
          replyTo: "support@topcashcellular.com",
          to: email,
          subject: `Pick a time for your Top Cash payout${refSuffix}`,
          html: schedHtml,
          text: schedText,
        });
        schedulingEmailSent = !!(sr?.data?.id);
      } catch {}
    }

    // Owner alert via EMAIL — the Twilio SMS above is dead until 10DLC
    // lands, so email is the working channel. Goes to OWNER_EMAIL; point
    // that env at a personal inbox (or a carrier SMS gateway) to be pinged
    // personally on every new lead. Customer-supplied values are HTML-
    // escaped before they enter the template.
    if (process.env.RESEND_API_KEY) {
      try {
        // Shared esc() also escapes `"` — this value lands inside href="…".
        const esc = escHtml;
        const oneLine = (s: unknown) => String(s ?? "").replace(/[\r\n]+/g, " ").trim();
        const handoffMethodStr = (handoff && typeof handoff === "object") ? String((handoff as { method?: string }).method || "") : "";
        const handoffTag = handoffMethodStr === "ship" ? "📦 SHIP" : handoffMethodStr === "local" ? "🤝 LOCAL" : handoffMethodStr === "mixed" ? "📦+🤝 MIXED" : "";
        const firstPhoto = safePhotos[0] || "";
        const rows: [string, string][] = [
          ["Customer", oneLine(name) || "—"],
          ["Device", `${oneLine(model)} · ${oneLine(condition)}`],
          // quoteNum = the server-validated payout (tamper-clamped + coupon/
          // referral), as the SMS alert above already uses; the raw client
          // `quote` showed the inflated figure on a tampered lead.
          ["Quote", quoteNum > 0 ? `$${quoteNum}${quoteTampered ? " (clamped — tamper flag)" : priceChanged ? " (re-priced — prices changed since quote)" : ""}` : "Custom / manual quote"],
          ["Phone", oneLine(phone) || "N/A"],
          ["Email", oneLine(email) || "N/A"],
        ];
        if (handoffTag) rows.push(["Handoff", handoffTag]);
        // Confirm the auto-scheduling outreach fired (or flag that it
        // couldn't) so the owner knows a no-slot lead is already being
        // chased — no manual "did we reach out yet?" guessing.
        if (needsScheduling) rows.push(["Auto-scheduling", schedulingEmailSent ? "✅ emailed customer to pick a time" : (email ? "⚠️ email failed — reach out manually" : "⚠️ no email on file — text/call to schedule")]);
        if (firstPhoto) rows.push(["Photo", firstPhoto]);
        const subject = oneLine(`${reviewRequired ? "⚠️ REVIEW · " : ""}New lead: ${oneLine(name)} — ${oneLine(model)}${quoteNum > 0 ? ` ($${quoteNum})` : " (custom)"}`).slice(0, 180);
        const html = mailShell({
          preheader: subject,
          eyebrow: reviewRequired ? "⚠️ Needs review" : "New lead",
          eyebrowColor: reviewRequired ? MAIL.yellow : MAIL.green,
          title: "New buyback lead",
          contentHtml: mailDetails(rows.map(([k, v]) => [k, k === "Photo" ? `<a href="${esc(v)}" style="color:${MAIL.green};text-decoration:none;">View photo →</a>` : esc(v)] as [string, string])),
          buttonHref: "https://topcashcellular.com/admin",
          buttonLabel: "Open admin",
        });
        const text = rows.map(([k, v]) => `${k}: ${v}`).join("\n") + "\n\nhttps://topcashcellular.com/admin";
        const { Resend } = await import("resend");
        const resend = new Resend(process.env.RESEND_API_KEY);
        const sent = await resend.emails.send({
          from: "Top Cash Cellular <noreply@topcashcellular.com>",
          replyTo: "support@topcashcellular.com",
          to: OWNER_EMAIL,
          subject,
          html,
          text,
        });
        ownerEmailSent = !!sent?.data?.id;
      } catch {}
    }
    // Owner alert — the text channels (Twilio + the Telnyx relay), up to 8 s
    // each, still after the response. notifyOwnerSms e-mails as well; with
    // the detailed e-mail above in the inbox that channel is skipped, so a
    // lead is ONE owner e-mail (it used to be two: this alert's short form
    // and the card). When the detailed send failed, the e-mail channel stays
    // on as the fallback.
    if (ownerAlert) await notifyOwnerSms(ownerAlert, { skipEmail: ownerEmailSent }).catch(() => {});
  });

  // Meta CAPI Lead — one per accepted new lead (2026-09-30; see
  // sendSiteLeadCapi). Only reached on the ok:true answer: every 400 / 429,
  // a dedup hit and the MC-failed 503 have returned above, and recycle /
  // quote-save submissions never enter this handler. Only plain header and
  // cookie reads happen here — a throw now would 500 a saved lead.
  const capiReq: SiteLeadRequest = {
    at: Date.now(),
    ip: rlIp,
    userAgent: req.headers.get("user-agent"),
    referer: req.headers.get("referer"),
    fbp: req.cookies.get("_fbp")?.value ?? null,
    fbc: req.cookies.get("_fbc")?.value ?? null,
    visitorId,
    geo: clientGeo(req),
    geoZip: req.headers.get("x-vercel-ip-postal-code"),
    adminToken: req.headers.get("x-admin-token"),
    sessionCookie: req.cookies.get(COOKIE_NAME)?.value ?? null,
    testCookie: req.cookies.get("tcc_test")?.value === "1",
  };
  after(() => sendSiteLeadCapi(capiReq, {
    leadId, dedupGuarded: !isPreviewSave, isCustom, clampedToTbd, quoteClamped, uncappedSanity, baseQuoteNum,
    devices: isMulti ? deviceList : null,
    name, phone, email, device, model, storage, handoff, attribution,
  }));

  return NextResponse.json({
    ok: true, leadId,
    // The signed offer link for the done screen (offer-link.ts): a bare
    // /offer/<id> now opens the redacted view. 2026-09-26.
    offerPath: leadId ? offerPath(leadId) : null,
    fedexLabel, fedexError, couponApplied, couponError,
    // Surface the referral outcome so the funnel can confirm the bonus
    // landed. Only the code is echoed — not the referrer's email.
    referralApplied: referralApplied ? { code: referralApplied.code, bonus: REFERRAL_REFEREE_BONUS } : null,
  });
}

// ---------------------------------------------------------------------------
// Recycle-only lead handler — Skywalker 2026-05-22.
//
// Customers landing at a $0 / manual-review / pending-quote state can opt
// into free responsible recycling instead of bouncing. We:
//   1. Skip ALL payout/payment-method validation (no money is moving).
//   2. Skip the FedEx label auto-mint (the seller can drop in any plain
//      box at our address or visit Austin local — no insured label
//      needed for a no-value device).
//   3. Write the standard [NEW BUYBACK LEAD] marker with a
//      "Recycle-only: yes" line so the admin parser flags the row.
//   4. Fire a branded e-waste certificate email via Resend (separate
//      template — Certificate of Responsible Recycling, dark theme,
//      green accent, NIST 800-88 wording).
//
// Required body fields: name, email, model. device/storage/condition/
// carrier are optional (whatever the funnel collected before bouncing).
// Phone is NOT required for recycle-only — we only need email to
// deliver the certificate.
async function handleRecycleLead(req: NextRequest, data: Record<string, unknown>) {
  const name = typeof data.name === "string" ? data.name : "";
  const email = typeof data.email === "string" ? data.email : "";
  const device = typeof data.device === "string" ? data.device : "";
  const model = typeof data.model === "string" ? data.model : "";
  const storage = typeof data.storage === "string" ? data.storage : "";
  const condition = typeof data.condition === "string" ? data.condition : "";
  const carrier = typeof data.carrier === "string" ? data.carrier : "";

  if (!name.trim() || !email.trim() || !/.+@.+\..+/.test(email.trim())) {
    return NextResponse.json(
      { error: "Name and a valid email are required to send your e-waste certificate." },
      { status: 400 }
    );
  }
  if (!model.trim()) {
    return NextResponse.json(
      { error: "Device model is required so we know what we're receiving." },
      { status: 400 }
    );
  }
  // This path emails a TCC-branded certificate to whatever address it is
  // given — hold it to the same email check as the main path (typos,
  // disposable inboxes, dead domains; DNS errors fail open). The funnel
  // shows the returned reason.
  {
    const ec = await validateEmail(email, { checkMx: true });
    if (!ec.ok) {
      return NextResponse.json({ error: ec.reason || "Please enter a valid email address.", suggestion: ec.suggestion }, { status: 400 });
    }
  }

  // Sanitize every customer-supplied field before interpolating into MC
  // — same marker-injection defense the main path uses.
  const safeName = cleanField(name, 120);
  const safeEmail = cleanField(email, 200);
  const safeDevice = cleanField(device, 80);
  const safeModel = cleanField(model, 120);
  const safeStorage = cleanField(storage, 30);
  const safeCondition = cleanField(condition, 60);
  const safeCarrier = cleanField(carrier, 40);

  // Server-side IP + UA + visitor cookie — same audit trail the main
  // path captures, so recycle leads also support fraud + attribution.
  const { ip, ua, visitorId } = requestMeta(req);

  const leadBody = [
    `[NEW BUYBACK LEAD] ♻ RECYCLE-ONLY`,
    `Name: ${safeName}`,
    `Phone: `,
    `Email: ${safeEmail}`,
    `Device: ${safeDevice || "—"} — ${safeModel}`,
    safeStorage ? `Storage: ${safeStorage}` : null,
    safeCarrier ? `Carrier: ${safeCarrier}` : null,
    safeCondition ? `Condition: ${safeCondition}` : null,
    `Quote: $0`,
    `Payout: Free recycling`,
    `Recycle-only: yes`,
    `Source-IP: ${ip}`,
    `Source-UA: ${ua}`,
    visitorId ? `Visitor-ID: ${visitorId}` : null,
    "--- Handoff: RECYCLE ---",
    "Action: Customer is shipping or dropping off for free responsible recycling. No payout, no FedEx label auto-mint. E-waste certificate emailed at submit.",
  ].filter(Boolean).join("\n");

  // A recycle submission is a real lead (a device is on its way), so it is
  // charged to the same submit budget as a priced one — here, past the
  // validation gates, like the main path.
  const rl = rateLimit(`lead:${clientIp(req)}`, LEAD_RL_MAX, LEAD_RL_WINDOW_MS);
  if (!rl.ok) return rateLimitResponse(rl.retryAfterMs, LEAD_RL_MESSAGE);

  // Post the lead to MC — the same two-attempt write as the main path. When
  // both attempts fail we still send the certificate (the device is coming
  // regardless, and the customer must not be left in limbo), but the owner
  // has to know: a single swallowed attempt used to answer ok:true and mail
  // a certificate with a synthetic number for a lead that existed nowhere.
  const mcWrite = await postLeadToMc(leadBody, ["lead", "buyback", "recycle"], "normal");
  const leadId = mcWrite.leadId;
  if (!mcWrite.saved) {
    // Links in customer text (name, model) never ride into an owner alert.
    const alertBody = leadBody.replace(/https?:\/\/\S+/gi, "(link removed)");
    after(() => notifyOwnerSms(
      `🚨 RECYCLE LEAD NOT SAVED — Mission Control write failed (${mcWrite.failure}). ` +
      "The customer was emailed an e-waste certificate (synthetic number) and told it went through — add this lead by hand.\n" +
      alertBody,
    ).catch(() => {}));
  }

  // E-waste certificate email — branded HTML matching the existing
  // /api/confirm aesthetic (dark theme, green accent, gradient header).
  // Customer name + device label + lead id + date go on a "certificate"
  // panel inside the email body. NIST 800-88 wording is intentional
  // since that IS our wipe standard — but we don't claim third-party
  // certification we don't have.
  let emailSent = false;
  if (process.env.RESEND_API_KEY) {
    // Format the leadId as #XXXX-XXXX for display (offer page convention).
    const idSource = (leadId || `R${Date.now().toString(36).toUpperCase()}`).replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
    const padded = (idSource + "00000000").slice(0, 8);
    const certNumber = `${padded.slice(0, 4)}-${padded.slice(4, 8)}`;
    const certDate = new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
    // Anyone can aim this email at any inbox, so customer text must not carry
    // links into it (a "name" of "Claim your $500 payout: https://…" would be
    // a phishing relay from noreply@topcashcellular.com). HTML is escaped in
    // the template; links are stripped here for the HTML, text and PDF alike.
    // Bare domains too ("… at tcc-payouts.com", "x.com?id=1") — mail clients
    // auto-link them. A TLD needs 2+ letters, so "12.9-inch" / "J.R." stay.
    const noLinks = (s: string) => s
      .replace(/(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)+\/\S*/gi, "")
      .replace(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b\S*/gi, "")
      .replace(/\s{2,}/g, " ").trim();
    const certName = noLinks(safeName);
    const deviceLabel = noLinks([safeModel, safeStorage, safeCondition].filter(Boolean).join(" · ")) || "Device";
    const html = renderRecycleCertificateEmail({
      customerName: certName,
      deviceLabel,
      certNumber,
      certDate,
    });
    const text = `Hi ${certName || "there"}, your Certificate of Responsible Recycling from Top Cash Cellular is attached as a PDF. Device: ${deviceLabel}. Certificate #${certNumber}. Issued ${certDate}. Your device will be securely wiped to NIST 800-88 and either refurbished for reuse or broken down for component recovery — never landfilled. Questions? Reply to this email or write to support@topcashcellular.com.`;
    // Generate the actual certificate PDF to attach. Graceful: if PDF gen
    // ever fails, we still send the email (which has the certificate panel
    // in-body) rather than leaving the customer with nothing.
    let certAttachments: { filename: string; content: Buffer }[] | undefined;
    try {
      const { generateRecycleCertificatePdf } = await import("../../lib/recycle-certificate-pdf");
      const pdfBytes = await generateRecycleCertificatePdf({ customerName: certName, deviceLabel, certNumber, certDate });
      certAttachments = [{ filename: `Recycling-Certificate-${certNumber}.pdf`, content: Buffer.from(pdfBytes) }];
    } catch (err) {
      reportError("recycle.cert.pdf", err, { customerEmail: email, critical: false, extra: { model: safeModel } });
    }
    try {
      const { Resend } = await import("resend");
      const resend = new Resend(process.env.RESEND_API_KEY);
      const result = await resend.emails.send({
        from: "Top Cash Cellular <noreply@topcashcellular.com>",
        replyTo: "support@topcashcellular.com",
        to: email.trim(),
        subject: "Your e-waste certificate — Top Cash Cellular",
        html,
        text,
        ...(certAttachments ? { attachments: certAttachments } : {}),
      });
      emailSent = !!(result?.data?.id);
      if (!emailSent) {
        reportError("recycle.email.no-id", new Error("Resend returned no message id"), {
          customerEmail: email,
          critical: false,
          extra: { model: safeModel },
        });
      }
    } catch (err) {
      reportError("recycle.email.send", err, {
        customerEmail: email,
        critical: false,
        extra: { model: safeModel },
      });
    }
  }

  // offerPath: the signed offer link (offer-link.ts) — a recycle lead is a
  // real [NEW BUYBACK LEAD] the offer page serves. 2026-09-26.
  return NextResponse.json({ ok: true, recycle: true, leadId, offerPath: leadId ? offerPath(leadId) : null, emailSent });
}

// ---------------------------------------------------------------------------
// Quote-save handler — see the previewSave branch in POST for the why.
//
// A preview-save is fired by the funnel when the customer enters their
// email but hasn't picked a payout method or handoff yet. We capture it
// under a [QUOTE SAVED] marker (NOT [NEW BUYBACK LEAD], so the admin
// buyback feed — which keys on that marker — ignores it) at NORMAL
// priority and with no "lead"/"buyback" tags, so it doesn't fire the
// urgent new-lead alert. We deliberately skip the owner-alert email,
// FedEx label mint, and coupon/referral redemption: none of those should
// happen for a half-finished funnel. Best-effort — never blocks the UI
// (the funnel calls this fire-and-forget).
async function handleQuoteSave(req: NextRequest, data: Record<string, unknown>) {
  // Own bucket: the funnel fires this on every email entry, and it used to
  // eat the seller's lead allowance. Generous — one MC post per call, no
  // email, no label — but a floor against a scripted [QUOTE SAVED] flood.
  const rl = rateLimit(`lead-preview:${clientIp(req)}`, 20, 5 * 60_000);
  if (!rl.ok) return rateLimitResponse(rl.retryAfterMs, "Too many saves — please wait a few minutes before trying again.");
  const email = typeof data.email === "string" ? data.email : "";
  // Nothing to capture without a GOOD email — the whole point is to be able to
  // follow up later. Skip saving when it's malformed, an obvious typo, or a
  // disposable inbox so the abandoned-quote drip never nudges a dead address.
  if (!email.trim() || !looksLikeEmail(email) || !!suggestEmail(email) || isDisposableEmail(email)) {
    return NextResponse.json({ ok: true, quoteSaved: false });
  }

  const name = typeof data.name === "string" ? data.name : "";
  const device = typeof data.device === "string" ? data.device : "";
  const model = typeof data.model === "string" ? data.model : "";
  const storage = typeof data.storage === "string" ? data.storage : "";
  const condition = typeof data.condition === "string" ? data.condition : "";
  const carrier = typeof data.carrier === "string" ? data.carrier : "";
  const quoteNum = Number(data.quote) || 0;

  // Same marker-injection scrub the main + recycle paths use.
  const safeName = cleanField(name, 120);
  const safeEmail = cleanField(email, 200);
  const safeDevice = cleanField(device, 80);
  const safeModel = cleanField(model, 120);
  const safeStorage = cleanField(storage, 30);
  const safeCondition = cleanField(condition, 60);
  const safeCarrier = cleanField(carrier, 40);

  const { ip, ua, visitorId } = requestMeta(req);

  const leadBody = [
    `[QUOTE SAVED]`,
    `Name: ${safeName || "(not provided yet)"}`,
    `Email: ${safeEmail}`,
    (safeDevice || safeModel) ? `Device: ${safeDevice || "—"} — ${safeModel}` : null,
    safeStorage ? `Storage: ${safeStorage}` : null,
    safeCarrier ? `Carrier: ${safeCarrier}` : null,
    safeCondition ? `Condition: ${safeCondition}` : null,
    quoteNum > 0 ? `Quote: $${quoteNum}` : `Quote: TBD`,
    `Status: Incomplete — customer entered email but has not chosen a payout method or handoff. Not a confirmed buyback lead; follow up if it never completes.`,
    `Source-IP: ${ip}`,
    `Source-UA: ${ua}`,
    visitorId ? `Visitor-ID: ${visitorId}` : null,
  ].filter(Boolean).join("\n");

  let leadId: string | null = null;
  try {
    const r = await fetch(`${MC_API}/api/comms`, {
      method: "POST",
      headers: { "x-api-key": MC_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "topcash-web",
        fromName: "Top Cash Cellular",
        role: "system",
        body: leadBody,
        tags: ["quote-saved"],
        priority: "normal",
      }),
      // The funnel fires this fire-and-forget, but the function still runs
      // until it settles.
      signal: AbortSignal.timeout(8_000),
    });
    if (r.ok) {
      const d = await r.json().catch(() => ({}));
      leadId = d?.message?.id || null;
    }
  } catch {}

  return NextResponse.json({ ok: true, quoteSaved: true, leadId });
}

// Branded e-waste certificate email template. Dark theme, green accent,
// gradient header — matches the look of /api/confirm so the customer
// recognizes it as the same brand. Honest wording: we describe what we
// actually do (wipe to NIST 800-88, refurbish or component-recover);
// we do NOT claim third-party certification ("Certificate of Responsible
// Recycling" is a transactional acknowledgement, not a legal/audit doc).
function renderRecycleCertificateEmail(opts: {
  customerName: string;
  deviceLabel: string;
  certNumber: string;
  certDate: string;
}): string {
  // Name and device are customer-typed: escape them (the recycle path was
  // the one TCC email still interpolating them raw — /api/confirm already
  // escapes). certNumber is [A-Z0-9-] and certDate is server-made.
  const { certNumber, certDate } = opts;
  const customerName = escHtml(opts.customerName);
  const deviceLabel = escHtml(opts.deviceLabel);
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#13142b;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Display','SF Pro Text','Helvetica Neue',Helvetica,Arial,sans-serif;color:#e6e6e6;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#13142b;background-image:radial-gradient(ellipse 80% 50% at 50% -10%, rgba(99,102,241,0.22) 0%, transparent 62%)">
<tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="640" cellpadding="0" cellspacing="0" border="0" style="max-width:640px;width:100%;margin:0 auto;border-collapse:separate;background:#171936;border:1px solid rgba(255,255,255,0.07);border-radius:16px;overflow:hidden;box-shadow:0 20px 50px rgba(0,0,0,0.4)">

<!-- Header — clean: brand wordmark + thin green accent rule, no green block -->
<tr><td style="padding:30px 32px 22px;border-bottom:1px solid rgba(255,255,255,0.08)">
<div style="margin:0 0 16px">${mailLogo()}</div>
<div style="font-size:22px;font-weight:700;color:#ffffff;line-height:1.3;margin-top:11px">Certificate of Responsible Recycling</div>
</td></tr>

<!-- Greeting -->
<tr><td style="padding:28px 28px 6px 28px">
<div style="font-size:18px;font-weight:700;color:#fff;margin-bottom:8px">Hi ${customerName || "there"},</div>
<div style="font-size:14px;color:#bdbdbd;line-height:1.6">Thank you for choosing to recycle responsibly. Your certificate is <strong style="color:#fff">attached as a PDF</strong> — and shown below for your records.</div>
</td></tr>

<!-- Certificate panel -->
<tr><td style="padding:18px 28px 6px 28px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.09);border-radius:14px">
<tr><td style="padding:22px 24px;text-align:center;border-bottom:1px solid rgba(255,255,255,0.08)">
<div style="font-size:10px;color:#00c853;text-transform:uppercase;letter-spacing:0.2em;margin-bottom:8px;font-weight:800">Certificate</div>
<div style="font-size:34px;font-weight:800;color:#fff;line-height:1;letter-spacing:-0.01em;font-family:ui-monospace,SFMono-Regular,'SF Mono',Menlo,monospace">#${certNumber}</div>
<div style="font-size:11px;color:#888;margin-top:10px;letter-spacing:0.08em;text-transform:uppercase">Issued ${certDate}</div>
</td></tr>
<tr><td style="padding:18px 24px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td style="padding:8px 0;color:#888;font-size:13px;border-bottom:1px solid rgba(255,255,255,0.06)">Issued to</td><td style="padding:8px 0;color:#fff;font-size:13px;text-align:right;border-bottom:1px solid rgba(255,255,255,0.06);font-weight:700">${customerName || "—"}</td></tr>
<tr><td style="padding:8px 0;color:#888;font-size:13px;border-bottom:1px solid rgba(255,255,255,0.06)">Device</td><td style="padding:8px 0;color:#fff;font-size:13px;text-align:right;border-bottom:1px solid rgba(255,255,255,0.06)">${deviceLabel}</td></tr>
<tr><td style="padding:8px 0;color:#888;font-size:13px;border-bottom:1px solid rgba(255,255,255,0.06)">Recycler</td><td style="padding:8px 0;color:#fff;font-size:13px;text-align:right;border-bottom:1px solid rgba(255,255,255,0.06)">Top Cash Cellular · Austin, TX</td></tr>
<tr><td style="padding:8px 0;color:#888;font-size:13px">Date issued</td><td style="padding:8px 0;color:#fff;font-size:13px;text-align:right">${certDate}</td></tr>
</table>
</td></tr>
</table>
</td></tr>

<!-- What happens to the device -->
<tr><td style="padding:24px 28px 8px 28px">
<div style="font-size:13px;color:#fff;font-weight:800;margin-bottom:10px;letter-spacing:-0.01em">What happens to your device</div>
<div style="font-size:13px;color:#dcdcdc;line-height:1.7">
Your device will be securely wiped to <strong style="color:#fff">NIST 800-88</strong> media-sanitization standard, then either <strong style="color:#fff">refurbished for reuse</strong> by a new owner or <strong style="color:#fff">broken down for component recovery</strong> (precious metals, plastics, glass). It will never be dumped in a landfill or shipped overseas as e-waste.
</div>
</td></tr>

<!-- Next step — short, no follow-up promise -->
<tr><td style="padding:16px 28px 4px 28px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:12px">
<tr><td style="padding:14px 18px;font-size:13px;color:#e6e6e6;line-height:1.55">
<strong style="color:#00c853">Heads up:</strong> we&#39;ll be in touch within one business day to arrange the handoff — drop-off in Austin or a prepaid recycle label by mail if you&#39;re out of town. No payout, no follow-up — this is on us.
</td></tr>
</table>
</td></tr>

<!-- Footer — customer service pill (same look as the site footer) -->
<tr><td style="padding:28px 28px 28px 28px">
<div style="height:1px;background:rgba(255,255,255,0.08);margin-bottom:18px"></div>
<div style="text-align:center">
<div style="font-size:10px;color:#00c853;text-transform:uppercase;letter-spacing:0.18em;font-weight:800;margin-bottom:8px">Customer Service</div>
<div style="margin-bottom:8px"><a href="mailto:support@topcashcellular.com" style="display:inline-block;padding:8px 16px;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.10);border-radius:999px;color:#fff;text-decoration:none;font-size:13px;font-weight:700">support@topcashcellular.com</a></div>
<div style="font-size:12px;color:#888;line-height:1.6">Top Cash Cellular · Austin, TX</div>
<div style="font-size:12px;color:#888;line-height:1.6"><a href="https://topcashcellular.com" style="color:#00c853;text-decoration:none">topcashcellular.com</a> · Mon–Sat 8 AM–8 PM CT</div>
<div style="font-size:11px;color:#555;margin-top:10px">© ${new Date().getFullYear()} Top Cash Cellular. All rights reserved.</div>
<div style="font-size:11px;color:#555;margin-top:4px">This is a transactional acknowledgement of free responsible recycling — not a legal/audit certification.</div>
</div>
</td></tr>

</table>
</td></tr>
</table>
</body>
</html>`;
}

