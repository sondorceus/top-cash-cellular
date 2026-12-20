// Shared sell-side AI tools — the REAL quote engine + IMEI identification,
// exposed as Anthropic tool definitions.
//
// The single implementation, consumed by the site chat (/api/chat). It
// prices from app/data/prices.ts through quoteDevice() — the same path the
// funnel uses — so a device can never be worth one number in the chat and a
// different number in the cart. (These began as a copy inside the Messenger
// brain; that surface was retired 2026-08-19, so there is no longer a twin
// to keep in sync.)
//
// What is deliberately NOT here: the channel POLICY — the site chat quotes
// single catalog devices and escalates multi-device lots to the owner. That
// lives in the route's system prompt, not in the tools.

import { after } from "next/server";
import { quoteDevice, normalizeStorage, canonicalCarrier, canonicalCondition, type QuoteSpec, type QuoteResult } from "./quote";
import { cachedOverrides } from "./overrides-cache";
import { PRICE_TABLE } from "../data/prices";
import { deductionAmount } from "../data/deductions";
import { notifyOwnerSms } from "./owner-sms";
import { lookupImei } from "./imei-lookup";
import { rateLimit } from "./rate-limit";
import { brokenDisplayFromText, foldableHandQuote, isFlip, isFoldable, type BrokenDisplay } from "./foldables";

const have = (slug: string): boolean => !!PRICE_TABLE[slug];

/** Slug → clean display name for quote text (we control this, so it's accurate). */
export function slugToDisplay(slug: string): string {
  let m;
  if (slug === "ipduo") return "iPhone Duo";
  if ((m = slug.match(/^ip(\d+)(pm|p|plus|mini|e|air)?$/))) {
    const v: Record<string, string> = { pm: " Pro Max", p: " Pro", plus: " Plus", mini: " mini", air: " Air" };
    return m[2] === "e" ? `iPhone ${m[1]}e` : `iPhone ${m[1]}${v[m[2] || ""] || ""}`;
  }
  if ((m = slug.match(/^gs(\d+)(u|p|fe|edge)?$/))) {
    const v: Record<string, string> = { u: " Ultra", p: "+", fe: " FE", edge: " Edge" };
    return `Galaxy S${m[1]}${v[m[2] || ""] || ""}`;
  }
  if ((m = slug.match(/^gnote(\d+)(u|p5g|p)?$/))) {
    const v: Record<string, string> = { u: " Ultra", p5g: "+ 5G", p: "+" };
    return `Galaxy Note ${m[1]}${v[m[2] || ""] || ""}`;
  }
  if (slug === "pxfold") return "Pixel Fold";
  if ((m = slug.match(/^gzflip(\d+)(fe)?$/))) return `Galaxy Z Flip ${m[1]}${m[2] ? " FE" : ""}`;
  if ((m = slug.match(/^gzfold(\d+)(u)?$/))) return `Galaxy Z Fold ${m[1]}${m[2] ? " Ultra" : ""}`;
  if ((m = slug.match(/^px(\d+)(pxl|pfold|p|a)?$/))) {
    const v: Record<string, string> = { pxl: " Pro XL", pfold: " Pro Fold", p: " Pro" };
    return m[2] === "a" ? `Pixel ${m[1]}a` : `Pixel ${m[1]}${v[m[2] || ""] || ""}`;
  }
  return slug;
}

/**
 * Free-text model name → catalog slug. Forgiving on word order and spacing
 * because real sellers type "samsung ultra 26" and "i phone 14 promax".
 * Every branch is gated by have() so it can only ever return a real row.
 */
export function nameToSlug(raw: string): { slug: string; label: string } | null {
  const n = " " + raw.toLowerCase().replace(/[^a-z0-9+ ]/g, " ").replace(/\s+/g, " ") + " ";
  const pro = /\bpro\b/.test(n);
  const max = /pro\s*max|\bmax\b/.test(n);
  // "+" means Plus only right after the model number ("15+", "s24+") —
  // "iphone 15 + charger" read as a 15 Plus until 2026-09-26.
  const plus = /\bplus\b|\d\+/.test(n);
  const ultra = /\bultra\b/.test(n);
  const fe = /\bfe\b/.test(n);
  const mini = /\bmini\b/.test(n);
  const air = /\bair\b/.test(n);
  const xl = /\bxl\b/.test(n);
  const fold = /\bfold\b/.test(n);
  const aser = /\d+\s*a\b|\b\d+a\b/.test(n);

  // iPhone Duo (2026 foldable) has no number in its name. The iPhone word is
  // required (a bare "duo" priced a Microsoft "Surface Duo 2" off this row)
  // and a numbered iPhone never is one.
  if (/i\s*phone/.test(n) && !/i\s*phone\s*\d/.test(n) && /\bduo\b/.test(n) && have("ipduo")) return { slug: "ipduo", label: "iPhone Duo" };
  // Apple's name for the Air has no number either ("iPhone Air", 2025): it is our "iPhone 17 Air".
  // "iPhone Air 256GB AT&T" found no phone until 2026-12-08. A numbered one ("iPhone Air 2")
  // is a later model we don't list: no match.
  if (/i\s*phone/.test(n) && !/i\s*phone\s*\d/.test(n) && air && !/\bair\s*\d\b/.test(n) && have("ip17air")) return { slug: "ip17air", label: slugToDisplay("ip17air") };
  // iPhone
  let m = n.match(/i\s*phone\s*(\d{1,2})/) || (/iphone/.test(n) ? n.match(/\b(\d{1,2})\b/) : null);
  if (m) {
    const g = m[1];
    const v = max ? "pm" : pro ? "p" : plus ? "plus" : mini ? "mini" : air ? "air" : /\b\d+\s*e\b|\be\b/.test(n) ? "e" : "";
    if (have("ip" + g + v)) return { slug: "ip" + g + v, label: slugToDisplay("ip" + g + v) };
  }
  // (2026-10-14) A brand-less "13 pro max" / "16 pro" / "15 plus" -- the way a
  // buy list or a seller types an iPhone -- is an iPhone, but ONLY when that
  // is the whole model text (a trailing storage is allowed): a laptop label
  // like "Dell Pro 13 Plus PB13255" also contains "13 plus", and an unanchored
  // match sent twelve Dell rows to iPhone slugs in the parity gate. A bare
  // number on its own stays unmatched (a team quote): "13" could be anything.
  if (!/galaxy|samsung|pixel|note|ipad|tab\b|watch|buds|book|surface|moto|oneplus|nokia|huawei|xiaomi|\blg\b/.test(n)) {
    const bare = n.match(/^\s*(\d{1,2})\s*(?:pro\s*max|pro|plus|mini|air)(?:\s+\d{2,4}\s*gb|\s+[12]\s*tb)?\s*$/);
    if (bare) {
      const g = bare[1];
      const v = max ? "pm" : pro ? "p" : plus ? "plus" : mini ? "mini" : air ? "air" : "";
      if (have("ip" + g + v)) return { slug: "ip" + g + v, label: slugToDisplay("ip" + g + v) };
    }
  }
  // Samsung Galaxy
  if (/galaxy|samsung/.test(n)) {
    let g2 = n.match(/z\s*flip\s*(\d+)/);
    if (g2 && fe && have("gzflip" + g2[1] + "fe")) return { slug: "gzflip" + g2[1] + "fe", label: slugToDisplay("gzflip" + g2[1] + "fe") };
    if (g2 && have("gzflip" + g2[1])) return { slug: "gzflip" + g2[1], label: slugToDisplay("gzflip" + g2[1]) };
    g2 = n.match(/z\s*fold\s*(\d+)/);
    if (g2 && ultra && have("gzfold" + g2[1] + "u")) return { slug: "gzfold" + g2[1] + "u", label: slugToDisplay("gzfold" + g2[1] + "u") };
    if (g2 && have("gzfold" + g2[1])) return { slug: "gzfold" + g2[1], label: slugToDisplay("gzfold" + g2[1]) };
    // Galaxy Note has its own rows (gnote9 / 10 / 10+ / 10+ 5G / 20). It
    // must never reach the S matches below: "Note 20 Ultra" fell through to
    // the bare-number fallback and quoted an S20 Ultra. A Note we don't
    // price (Note 20 Ultra, Note 8) is a team quote.
    if (/\bnote\b/.test(n)) {
      const g = n.match(/note\s*(\d+)/);
      const id = g ? "gnote" + g[1] + (ultra ? "u" : plus ? (/\b5g\b/.test(n) ? "p5g" : "p") : "") : "";
      return id && have(id) ? { slug: id, label: slugToDisplay(id) } : null;
    }
    // Other Galaxy lines share digits with S models ("Galaxy A 25" → S25,
    // "Tab S10") — a team quote, never an S row.
    if (/\b(?:tab|watch|buds|book)\b|\b[am]\s*\d{1,2}\b/.test(n)) return null;
    // S Edge has its own row (gs25edge); the S match ignored "edge" and
    // quoted a base S25, $65 under. An Edge we don't price is a team quote.
    if (/\bedge\b/.test(n)) {
      const g = n.match(/s\s*(\d{2})/) || n.match(/\b(2\d)\b/);
      const id = g ? "gs" + g[1] + "edge" : "";
      return id && have(id) ? { slug: id, label: slugToDisplay(id) } : null;
    }
    g2 = n.match(/s\s*(\d{2})/);
    if (g2) {
      const v = ultra ? "u" : plus ? "p" : fe ? "fe" : "";
      if (have("gs" + g2[1] + v)) return { slug: "gs" + g2[1] + v, label: slugToDisplay("gs" + g2[1] + v) };
    }
    // Word-order tolerance: "Samsung Ultra 26" / "galaxy 26 ultra" — people put
    // the variant before the number and skip the S. A real lead typed exactly
    // this on 2026-07-05 and got no quote. Two-digit bound keeps it in the
    // S20-S26 range; have() gates it to real catalog rows either way.
    g2 = n.match(/\b(2\d)\b/);
    if (g2) {
      const v = ultra ? "u" : plus ? "p" : fe ? "fe" : "";
      if (have("gs" + g2[1] + v)) return { slug: "gs" + g2[1] + v, label: slugToDisplay("gs" + g2[1] + v) };
    }
  }
  // Google Pixel
  m = n.match(/pixel\s*(\d+)/);
  if (m) {
    const g = m[1];
    const v = pro && xl ? "pxl" : pro && fold ? "pfold" : pro ? "p" : aser ? "a" : "";
    if (have("px" + g + v)) return { slug: "px" + g + v, label: slugToDisplay("px" + g + v) };
  }
  // The original Pixel Fold has no number. "Pixel Fold 2" isn't a real name
  // (sellers mean the 9 Pro Fold) — team quote, not the cheaper row.
  if (/pixel\s*fold\b/.test(n) && !/\bfold\s*\d{1,2}\b/.test(n) && have("pxfold")) {
    return { slug: "pxfold", label: slugToDisplay("pxfold") };
  }
  return null;
}

/**
 * Multi-device / bulk-lot detector. Server-side backstop for the site chat's
 * routing rule — a multi-device seller goes to the owner to close, so this
 * must not depend on the model choosing to behave.
 */
const BULK_DEVICE_WORDS = "iphones?|samsungs?|galaxys?|pixels?|phones?|devices?|macbooks?|laptops?|ipads?|tablets?|consoles?|celulares|tel[eé]fonos";
export function looksBulk(text: string): boolean {
  return (
    // "3 iphones", "15 phones", "two galaxys" — numeric quantifier must be 2+
    // (a bare "1 phone"/"one phone" is a single and must NOT arm lot handling).
    new RegExp(`\\b(?:[2-9]|[1-9]\\d|two|three|four|five|six|seven|eight|nine|ten|dozen)\\s*x?\\s+(?:${BULK_DEVICE_WORDS})\\b`, "i").test(text) ||
    // Informal quantifiers — including the /go page's own starter chip
    // "i got a few phones" and Spanish "varios telefonos".
    new RegExp(`\\b(?:a\\s+)?(?:few|couple|bunch|handful|lot|lots|several|multiple|pair|varios|unos)\\s+(?:of\\s+)?(?:${BULK_DEVICE_WORDS})\\b`, "i").test(text) ||
    // Mixed-device lots with no numeral: "an iphone and a macbook",
    // "my phone and my wife's phone". The second device REQUIRES an
    // article/possessive ("a"/"an"/"another"/"my"/"her"...) so ordinary
    // condition clauses — "cracked and phone still works", "and phone
    // case" — never read as a second device.
    /\b(?:iphones?|galaxys?|samsungs?|pixels?|macbooks?|ipads?|phones?)[^.!?\n]{0,24}\b(?:and|&|\+|y)\s+(?:an?|another|my|his|her|our|wife'?s|husband'?s|una?|otro|mi)\s+(?:[a-z']+\s+){0,2}(?:iphones?|galaxys?|samsungs?|pixels?|macbooks?|ipads?|xbox|ps[45]|switch|phones?|tablets?|consoles?)\b/i.test(text) ||
    /\b(?:bulk|wholesale|whole\s+lot|both\s+(?:phones|iphones|devices)|all\s+(?:of\s+)?them)\b/i.test(text)
  );
}

export type QuoteToolInput = {
  model?: string;
  storage?: string;
  condition?: string;
  carrier?: string;
  mdm_locked?: boolean;
  faceid_broken?: boolean;
  // A bad or replaced camera on a phone that otherwise works: "one" or "two".
  camera_issue?: string;
  // Foldables: which display is broken. Read from `condition` when absent.
  broken_display?: string;
  // Other phones, condition 'broken': which glass is cracked (front | back | both | none).
  broken_glass?: string;
  // New, out of its sealed box, never used (app/lib/open-box.ts).
  new_open_box?: boolean;
};

export type QuoteToolResult = {
  ok: boolean;
  offer?: number;
  device?: string;
  slug?: string;
  reason?: string;
  // (2026-10-14) The engine's own arithmetic for the people-facing lookups
  // (Theot's tcc_price): cell price, carrier deduction, margin cap. The chat
  // route reads ok / offer / device / slug and ignores this.
  breakdown?: QuoteResult["breakdown"];
};

/** Run get_quote through the real engine — identical to the funnel's path. */
export async function runQuote(input: QuoteToolInput, opts: { askGlass?: boolean; askCarrier?: boolean } = {}): Promise<QuoteToolResult> {
  const hit = nameToSlug(input.model || "");
  if (!hit) return { ok: false, reason: "not in the instant catalog (or newer than it) — a TEAM QUOTE: we still buy it, the team texts a number. Never say it doesn't exist or that we don't buy it; ask for the IMEI (*#06#) + their number and call notify_team." };
  // Broken foldables: only outer-display damage has a price (foldables.ts).
  // Say which of the two cases it is, so the model asks instead of giving up.
  const asked = ["outer", "inner", "both", "none"].find((d) => d === input.broken_display) as BrokenDisplay | undefined;
  const brokenDisplay = asked ?? brokenDisplayFromText(input.condition);
  if (foldableHandQuote(hit.slug, input.condition, brokenDisplay)) {
    return {
      ok: false,
      device: hit.label,
      slug: hit.slug,
      reason: brokenDisplay
        ? `a broken ${hit.label} with ${brokenDisplay === "both" ? "both displays" : brokenDisplay === "inner" ? "the inner (folding) display" : "this damage"} is always a TEAM QUOTE: we still buy it, the team texts a real number. No instant number for it in any storage or carrier — put which display is broken in the notify_team summary.`
        : `the ${hit.label} folds, so it depends on WHICH display is broken: ask 'is it the outer ${isFlip(hit.slug) ? "cover screen" : "screen"}, the inner folding one, or both?' (or neither, if both screens are fine), then call get_quote again with broken_display. Give no number before that.`,
    };
  }
  // Off-tier storage guard: a storage we don't carry a price row for must
  // never be silently routed to "team will quote it" as if the config were
  // real — the live bot accepted "17 Pro Max 128gb" (2026-08-19). But
  // PRICE_TABLE keys are the tiers we PRICE, not proof of what shipped
  // (e.g. gs24fe has no 512 row yet a 512 S24 FE exists), so the reason
  // nudges a re-check without denying the device — and escalates instead
  // of dead-ending if the seller insists.
  if (input.storage) {
    const row = PRICE_TABLE[hit.slug];
    const keys = row ? Object.keys(row) : [];
    const norm = normalizeStorage(input.storage);
    if (keys.length && !keys.includes("base") && (!norm || !keys.includes(norm))) {
      return {
        ok: false,
        device: hit.label,
        slug: hit.slug,
        reason: `no instant price for a ${hit.label} in ${input.storage} — the tiers we price instantly are ${keys.join("/")}. Most sellers misremember storage: have them check ${/galaxy|samsung/i.test(hit.label) ? "Settings > Device care > Storage" : /pixel/i.test(hit.label) ? "Settings > Storage" : "Settings > General > About"} (or the box) and confirm which of ${keys.join("/")} it is. If they're sure it really is ${input.storage}, hand it to the team as a manual quote — do NOT tell them the device doesn't exist, and do NOT invent a number.`,
      };
    }
  }
  // Canonical id only (2026-09-26): the tool schema's enum is advice to the
  // model, not enforcement — "AT&T", "at t" and "cricket" reached the engine
  // as typed, found no deduction row for that spelling, and priced as
  // UNLOCKED. canonicalCarrier maps the known spellings and anything else
  // to "other" (the prepaid tier), never to the unlocked price.
  // Camera (owner 2026-12-08: a replaced camera took a 13 Pro Max from $220 to
  // $80 through the broken tier; it should cost the schedule's camera line).
  // No line for this model on the schedule = no guess: the owner prices it.
  const cameraIssue = input.camera_issue === "two" ? "two" : input.camera_issue === "one" ? "one" : undefined;
  if (cameraIssue && !(deductionAmount(hit.slug, cameraIssue === "two" ? "two_cameras" : "camera") > 0)) {
    return { ok: false, device: hit.label, slug: hit.slug, reason: `no set price for a camera problem on the ${hit.label} — ASK THE OWNER: give no number and do not price it as 'broken'. Take their phone number, call notify_team with the model, storage, carrier, condition and exactly what is wrong with the camera (bad, or replaced with a non-original part), and say our team will text the number.` };
  }
  // Cracked glass (owner 2026-12-08: the chat gave a broken price without
  // asking whether the screen or the back was cracked). A phone priced as
  // 'broken' needs to know which glass: both cracked is a lower offer, and the
  // owner wants it on the lead. Only the chat asks (askGlass); the price
  // lookups that send no answer keep the plain broken price.
  const glass = ["front", "back", "both", "none"].find((g) => g === input.broken_glass) as "front" | "back" | "both" | "none" | undefined;
  const isSlab = /^(ip(?!ad)|gs\d|ga\d|px\d)/.test(hit.slug) && !isFoldable(hit.slug);
  if (opts.askGlass && isSlab && canonicalCondition(input.condition) === "broken" && !glass) {
    return { ok: false, device: hit.label, slug: hit.slug, reason: `before any number on a broken ${hit.label}, ASK which glass is cracked: 'is the screen cracked, the back, or both?' Then call get_quote again with broken_glass (front = screen only, back = back only, both, or none when nothing is cracked and it is broken for another reason, like the battery). If they already said, do not ask again: call it now with their answer. Give no number before that.` };
  }
  // Carrier (owner 2026-12-18): the chat priced a seller's iPhone Air with
  // no carrier question. A call with no carrier reads as unlocked, the top
  // price, so the chat (askCarrier) asks first; the price lookups that
  // send no answer keep the unlocked default.
  const isPhone = /^(ip(?!ad)|gs\d|gz|gnote|ga\d|px)/.test(hit.slug);
  if (opts.askCarrier && isPhone && !String(input.carrier ?? "").trim()) {
    return { ok: false, device: hit.label, slug: hit.slug, reason: `before any number on the ${hit.label}, ASK one short question: 'Is it locked to a carrier?' Paid off and unlocked: call get_quote again with carrier 'unlocked'. Locked to AT&T, Verizon or T-Mobile: that carrier. Not sure: ask for the IMEI (dial *#06#). An IMEI lookup in this thread that shows Unlocked or Locked already answers it.` };
  }
  const carrier = canonicalCarrier(input.carrier);
  const spec: QuoteSpec = {
    modelId: hit.slug,
    modelLabel: hit.label,
    storage: input.storage,
    condition: (input.condition || "good").toLowerCase(),
    carrier,
    // Mirror the /go board's assumption: answering "verizon" = a
    // Verizon-LOCKED phone. Without this flag quote.ts:190-197 charges NO
    // deduction for verizon and the chat overquoted the same phone the
    // board prices lower ($55-$246/device depending on model).
    carrierLocked: carrier === "verizon",
    isPhone: true,
    // Volunteered issues → buyer-sheet schedule deductions (deductions.ts),
    // so the reference number is already honest for a known-MDM / dead-Face-ID
    // unit instead of surprising the owner at inspection.
    mdmLocked: !!input.mdm_locked,
    faceIdBroken: !!input.faceid_broken,
    cameraIssue,
    brokenDisplay,
    brokenGlass: glass && glass !== "none" ? glass : null,
  };
  // The same 60 s overrides memo the /go board and chip flow use — without
  // it every chat quote paid its own Blob list + fetch mid-reply.
  const r = await cachedOverrides().then((ov) => quoteDevice(spec, ov)).catch(() => null);
  if (!r || r.offer == null || r.manualReview) {
    // A below-minimum / manual-review result is NOT "no offer" — the owner
    // prices these by hand (locked or older cracked units, high-value SKUs).
    // The wording here is what the model paraphrases, so it must steer away
    // from the dead end a real seller hit ("comes back too low for us to
    // offer anything", 2026-09-12 test).
    return { ok: false, device: hit.label, slug: hit.slug, reason: `no instant number for this exact config${r?.reason ? ` (${r.reason})` : ""} — a TEAM QUOTE: we still buy it and the team texts a real number. Keep it in the recap as 'team quote'; never say 'no offer', 'too low' or 'below what we pay'.` };
  }
  // A camera problem never pays less than the same phone would as 'broken'.
  if (cameraIssue && spec.condition !== "broken") {
    const asBroken = await cachedOverrides().then((ov) => quoteDevice({ ...spec, condition: "broken", cameraIssue: undefined }, ov)).catch(() => null);
    if (asBroken && asBroken.offer != null && !asBroken.manualReview && asBroken.offer > r.offer) {
      return { ok: true, offer: asBroken.offer, device: hit.label, slug: hit.slug, breakdown: asBroken.breakdown };
    }
  }
  return { ok: true, offer: r.offer, device: hit.label, slug: hit.slug, breakdown: r.breakdown };
}

export function luhnValid(num: string): boolean {
  const digits = num.replace(/\D/g, "");
  if (digits.length !== 15) return false;
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    let d = parseInt(digits[i], 10);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

/**
 * IMEI → model identification (Sickw, same plumbing as /api/imei/check).
 * Luhn runs first so typos never reach the paid API.
 *
 * Blacklist / Find-My flags go to the OWNER only. The bot makes no buy/pass
 * decision and never mentions a lock to the customer — Sonny decides.
 */
export async function runImeiCheck(input: { imei?: string }): Promise<Record<string, unknown>> {
  const clean = String(input.imei || "").replace(/\D/g, "");
  if (clean.length !== 15 || !luhnValid(clean)) {
    return { ok: false, reason: "that doesn't check out as an IMEI (likely a typo) — ask them ONCE to re-read it from *#06#; if it still fails, take it down for the team and keep going", ownerNote: clean.length >= 14 ? `IMEI: ${clean} → failed checksum (typo?) — check by hand` : undefined };
  }
  const r = await lookupImei(clean);
  if (!r.ok) {
    // Keep the IMEI for the owner even when Sickw fails (low balance, outage)
    // — and give the model neutral wording: a customer read "isn't pulling up
    // clean" as a blacklist hint (2026-09-12 test).
    return { ok: false, reason: "the lookup couldn't run right now — keep going; say only that the team will confirm the model on their end (never 'not clean', 'flagged' or anything that sounds like a lock or blacklist), and don't ask for the IMEI again; you have NO result, so never say what the IMEI 'comes back as' or name a model or brand from it — not even the one the seller mentioned", ownerNote: r.ownerNote };
  }
  if (r.blacklisted || r.fmiOn) {
    const flags = [r.blacklisted ? "BLACKLISTED" : "", r.fmiOn ? "Find My ON" : ""].filter(Boolean).join(" + ");
    // Same global SMS backstop as every other owner-text path — a spray of
    // flagged IMEIs must not be able to bomb the owner's phone.
    if (rateLimit("chat-sms:global", 20, 10 * 60_000).ok) {
      after(() => notifyOwnerSms(`⚠️ TCC IMEI flag: ${r.model || "unknown model"} (${clean}) — ${flags}. Bot is quoting normally; your call.`));
    }
  }
  // The model only learns WHAT the device is. Everything else — the accurate
  // identification whatever the customer claimed, plus the lock flags — is
  // for the owner (Sonny 2026-09-12: "if the customer's info is wrong we
  // have the accurate one anyway for our use"): the route stores ownerNote as
  // a session note and strips it before the model sees this.
  return { ok: true, model: r.model, ownerNote: r.ownerNote };
}

/**
 * Anthropic tool definitions shared by both sell surfaces.
 *
 * NOTE on notify_team: the summary field is the ONLY thing the owner prices
 * from, so its description demands a full itemized intake. Do not trim it.
 */
export const SELL_TOOLS = [
  {
    name: "get_quote",
    description:
      "Get the REAL cash offer for a phone from Top Cash Cellular's pricing engine. Call this for any price question — never guess a price yourself.",
    input_schema: {
      type: "object" as const,
      properties: {
        model: { type: "string", description: "Model as the customer said it, e.g. 'iPhone 14 Pro Max', 'Galaxy S24 Ultra', 'Pixel 9'." },
        storage: { type: "string", description: "Storage: 64, 128, 256, 512, or 1TB." },
        condition: {
          type: "string",
          enum: ["sealed", "mint", "good", "fair", "broken"],
          description: "sealed=new in plastic; mint=like new; good=normal use; fair=visible wear (scuffs, scratches, dents) but NO cracks; broken=cracked screen or back, bad battery, or other damage but it still powers on (this IS the cracked tier — a cracked phone is 'broken', never 'fair'). A device that won't turn on, has liquid damage, or is 'for parts' is not quotable — don't call this for it. Same for a Samsung Galaxy phone with burn-in, a shadow, lines or spots on the screen.",
        },
        carrier: { type: "string", enum: ["unlocked", "att", "tmobile", "verizon", "other"], description: "The carrier the phone is LOCKED to. 'verizon' means locked to Verizon — if they say it's a Verizon phone but unlocked/paid off, use 'unlocked'. A seller who only names the carrier they use ('it's AT&T', 'Verizon') has not said it is locked: before quoting, ask whether it is paid off and unlocked or still locked to that carrier." },
        lock_seen_in_photo: { type: "boolean", description: "true ONLY when a photo in this chat shows the phone's own lock line (Settings > General > About > Carrier Lock: 'No SIM restrictions' = unlocked, 'SIM locked' = locked) and `carrier` is set from it. Never set it from the seller's words alone." },
        new_open_box: { type: "boolean", description: "true when the device is NEW but out of its sealed box: opened and never used or activated (the seller says so, or a photo shows the factory film or wrap still on it). It is not 'sealed' and it is never 'mint'. Leave it out for a used device, however good its shape." },
        mdm_locked: { type: "boolean", description: "true ONLY if the customer said the phone has an MDM / company / school management lock. Never ask about it unprompted." },
        broken_glass: { type: "string", enum: ["front", "back", "both", "none"], description: "Phones that do not fold, and required for them when condition is 'broken': which glass is cracked. front = the screen only, back = the back glass only, both = screen and back, none = nothing is cracked (broken for another reason, such as the battery). Ask the seller if they have not said." },
        broken_display: { type: "string", enum: ["outer", "inner", "both", "none"], description: "Folding phones only (Galaxy Z Fold / Z Flip, Pixel Fold, iPhone Duo), and required for them when condition is 'broken': which display is cracked or not working. outer = the cover screen on the outside; inner = the big folding screen; none = both displays are fine and the damage is somewhere else. Ask the seller, never assume." },
        faceid_broken: { type: "boolean", description: "true ONLY if the customer said Face ID / Touch ID doesn't work. Never ask about it unprompted." },
        camera_issue: { type: "string", enum: ["one", "two"], description: "Set ONLY when the customer said a camera is bad (blurry, black, shaking, won't focus) or was replaced / is not the original part, on a phone that otherwise works. one = one camera; two = two or more. Keep `condition` as the phone's real cosmetic shape (mint / good / fair) — a camera problem alone is NOT 'broken'. Never ask about it unprompted." },
      },
      required: ["model", "condition"],
    },
  },
  {
    name: "notify_team",
    // No label requests (2026-09-30): the bot told staff to issue a second
    // label for a phone already on the first one (go-fb1-a91elato). Two
    // exceptions (review): a device that was on a label's original print but
    // missed the box that shipped (2026-09-30, review: narrowed — a joined
    // or not-yet-locked device prints its own label on the page), and a
    // homepage seller adding to an e-mailed label — no label prints there.
    // "Either button" (2026-09-30, review): the page shows "my box already
    // shipped" only when the new lock could join; otherwise "ship it".
    description:
      "Alert a real Top Cash Cellular teammate to follow up. Call when the customer wants to proceed/lock in, asks for a human, gives contact info, pushes back on a quote and names the price they want (their price goes in the summary — the owner decides), has a device/bulk lot that needs a manual quote, or is a wholesale buyer/vendor pitching to buy FROM us (include their price sheet details). Don't call it just to get a shipping label printed — on the /go page labels print right in the chat, instantly (the address form or the label card), and one label covers a box of several devices. A box that already shipped is NOT a reason either: a device added to it later has a 'my box already shipped — new label' button under its label card, and a device not locked yet gets priced and locked first, then the page offers a new label (the 'my box already shipped — new label' or 'ship it' button), which prints right here. Do call it only when a device that was on a label when it printed missed the box that shipped ('NEW LABEL NEEDED — box <tracking> already shipped, device <device>' — tell the seller only 'our team will text you', no time), or when a homepage-chat seller wants a device added to a label they already got by e-mail.",
    input_schema: {
      type: "object" as const,
      properties: {
        summary: {
          type: "string",
          description:
            "Complete itemized intake — EVERY device with storage/condition/carrier per unit + their asking number, e.g. '2x iPhone 15 Pro Max sealed 256: one unlocked, one AT&T — wants 700/ea'. The owner prices from this line alone, so missing details cost money. FACTS ONLY: list devices, specs, and what the seller SAID (attributed, e.g. 'seller claims mint'). NEVER state a price as agreed, promised, or confirmed — no agreement exists until the owner makes one.",
        },
        contact: { type: "string", description: "Phone or email if given, else empty." },
      },
      required: ["summary"],
    },
  },
  {
    name: "check_imei",
    description:
      "Confirm what a device is from its 15-digit IMEI (Settings → General → About, or dial *#06#). Returns basic identification only (model). ONLY call when the customer's message actually contains a 15-digit number — never preemptively. Anything about locks, blacklist or Find My reaches the team automatically — never tell the customer any of that, and never make a buy/pass call on it.",
    input_schema: {
      type: "object" as const,
      properties: {
        imei: { type: "string", description: "The 15-digit IMEI exactly as the customer sent it." },
      },
      required: ["imei"],
    },
  },
];
