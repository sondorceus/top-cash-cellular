import { NextRequest, NextResponse } from "next/server";
import { safeEqual } from "../../../lib/admin-auth";
import { mailShell, esc } from "../../../lib/email-shell";
import { randomBytes } from "crypto";
import { fetchCommsPaged } from "../../../lib/mc-comms";
import { sendSellerSms, optedOutIn, looksLikePhone } from "../../../lib/seller-sms";
import { sidToken } from "../../../lib/go-sid-token";
import { readChat, validGoSession, phoneKey, appendChatMsg, rememberPhoneSession } from "../../../lib/gochat-store";
import { duplicatesFromComms } from "../../../lib/lead-dupes";
import { latestContactUpdates } from "../../../lib/lead-devices";
import { isNewsletterUnsubbed } from "../../../lib/newsletter-unsub";
import { newsletterUnsubUrl } from "../../../lib/newsletter-token";
import { parseDollarQuote, formatDollars } from "../../../lib/sequence-eligibility";
import { readTradeState } from "../../../lib/trade-state";

// Hourly reminder cron — Skywalker 2026-05-18 "remind 24hr after they
// get quote to meet/respond/ship, make custom depending on shipping
// or meeting, and another for review 24hr if marked paid".
//
// Reminder kinds, all idempotent via [REMINDER-SENT: id] kind=… markers
// persisted to MC. The cron is safe to run every hour — it only fires
// inside each kind's aging window AND never double-fires for the same id.
//
// QUOTE REMINDER (once, 24h–7d after submission, still quote_requested):
//   • ship handoff → "Your label is in your inbox, drop at FedEx"
//   • local handoff → "Ready to meet? Reply with time + spot"
//   • no handoff set → "Quote still locked" — for /go leads the CTA is the
//     seller's own chat thread (deep link) + MEET/SHIP keywords
//
// EXPIRY REMINDER (once, inside the last 36h of a /go lead's 14-day lock,
//   still quote_requested): "your lock ends <date> — MEET or SHIP".
//
// CHAT REMINDER (once, 24h–7d after a [CHAT LEAD ✅] with a contact and no
//   lock, no owner engagement in the thread): "still want to sell the X?"
//   These were 6 of the first 10 ad contacts and sat outside every cron.
//
// REVIEW REMINDER (once, 24h–7d after paid/met flip, no review yet).
//
// SMS rides the Telnyx relay (app/lib/seller-sms.ts) — the Twilio account is
// dead ("i dont have twilo", 2026-07-05), which is why phone-only /go locks
// silently received nothing for three weeks. STOP is honored via the
// [SMS-OPT-OUT: <number>] marker the inbound route writes.
//
// ?dry=1 → compute every candidate, send nothing, list what WOULD go.
//
// E-mail compliance (2026-09-27): every reminder mail renders through the
// shared mailShell (postal line in the footer) with an unsubscribe link and
// RFC-8058 List-Unsubscribe headers. The review ask and the chat "still want
// to sell" are marketing-ish, so by e-mail they require the durable newsletter
// opt-out to read "not unsubscribed" — an unreadable store skips too (fail
// closed); both are counted as skippedUnsub / skippedStore, in the dry run as
// well. The quote and expiry notes are about the seller's own pending quote
// and keep going; they carry the same footer.
//
// Auth: CRON_SECRET on the Authorization header. Vercel auto-sends
// this on cron-fired requests. Manual hits get 401.

export const runtime = "nodejs";
// Sends are sequential and each waits on a relay/Resend/MC round trip — the
// plan default cut a busy run off mid-loop.
export const maxDuration = 300;

const MC_API = "https://missioncontrolsdjg-production.up.railway.app";
const MC_KEY = process.env.MC_API_KEY || "";
const RESEND_KEY = process.env.RESEND_API_KEY || "";
const SITE = "https://topcashcellular.com";
// Our own test leads (same list the watchdog/sequences/admin use) — never a
// customer, never a reminder.
const INTERNAL_EMAILS = (process.env.TCC_INTERNAL_EMAILS || "sondorceus@gmail.com,sellurcell@topcashcells.com")
  .split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

// 24-48 hour aging window. Reminders only fire once per lead per kind.
const REMIND_AFTER_MS = 24 * 60 * 60 * 1000;
// Catch-up window widened 48h → 7d. The hourly cron used to only fire inside a
// 24-48h slice, so a single MC outage overlapping that slice meant a lead aged
// past 48h and NEVER got its quote/review reminder (no retry). The not-already-
// reminded flag keeps it idempotent — each lead still gets exactly one. 7d
// bounds it so genuinely stale leads aren't re-engaged forever. (bug fix)
const REMIND_UNTIL_MS = 7 * 24 * 60 * 60 * 1000;
// Expiry note goes out inside the last 36h of the lock.
const EXPIRY_LEAD_MS = 36 * 60 * 60 * 1000;
// Austin hours a seller may hear from us. The job is hourly and each kind opens
// at a fixed age, so a 2pm lock's "ends soon" text (36h before) went out at 2am.
// Every window is longer than the 13 quiet hours, so nothing is lost: the first
// run after 9am picks it up.
const SEND_FROM_HOUR = 9;
const SEND_UNTIL_HOUR = 20;
const austinHour = (d = new Date()) =>
  Number(new Intl.DateTimeFormat("en-US", { hour: "2-digit", hourCycle: "h23", timeZone: "America/Chicago" }).format(d));
// Per-run cap on chat-thread reads (each is a blob list + a few fetches).
const MAX_CHAT_CHECKS = 20;

type Kind = "quote" | "review" | "expiry" | "chat";

async function sendSms(to: string, body: string): Promise<boolean> {
  if (!looksLikePhone(to)) return false;
  return sendSellerSms(to, body);
}

// unsubUrl (2026-09-27): the recipient's signed opt-out link — the one the
// footer shows — as RFC-8058 headers (https only) so Gmail/Outlook offer the
// one-click chip, plus a plain-text line. Empty = no headers (no address).
async function sendEmail(to: string, subject: string, html: string, text: string, unsubUrl?: string): Promise<boolean> {
  if (!RESEND_KEY) return false;
  try {
    const { Resend } = await import("resend");
    const resend = new Resend(RESEND_KEY);
    const r = await resend.emails.send({
      from: "Top Cash Cellular <noreply@topcashcellular.com>",
      replyTo: "support@topcashcellular.com",
      to,
      subject,
      html,
      text: unsubUrl ? `${text}\n\nUnsubscribe from our marketing emails: ${unsubUrl}` : text,
      ...(unsubUrl
        ? { headers: { "List-Unsubscribe": `<${unsubUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } }
        : {}),
    });
    return !!(r?.data?.id);
  } catch {
    return false;
  }
}

function parseField(body: string, key: string): string | undefined {
  // Anchor to line-start; only inline whitespace after the key. Avoids
  // \s* (which includes \n) swallowing the next field when the value
  // is empty. See app/api/admin/leads/route.ts for full bug context.
  const m = body.match(new RegExp(`(?:^|\\n)${key}:[ \\t]*([^\\n]*)`, "i"));
  if (!m) return undefined;
  const v = m[1].trim();
  return v || undefined;
}

// The marker is the only thing that keeps the hourly run from re-texting a
// seller it just texted, so a text without its marker is worse than no text:
// retry with a short backoff (MC is one Railway box that blips), bound each
// try, and report a miss honestly — the caller halts the run on it.
async function logReminderSent(leadId: string, kind: Kind): Promise<boolean> {
  const marker = `[REMINDER-SENT: ${leadId}] kind=${kind} at=${new Date().toISOString()}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 500 * attempt));
    try {
      const r = await fetch(`${MC_API}/api/comms`, {
        method: "POST",
        headers: { "x-api-key": MC_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: "tcc-admin",
          fromName: "TCC Admin",
          role: "system",
          body: marker,
          tags: ["reminder-sent", kind],
          priority: "low",
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (r.ok) return true;
    } catch {}
  }
  return false;
}

// Email template wrapper — the unified mailShell (2026-09-27), so a reminder
// renders like every other TCC mail: Outlook-safe table layout, the text
// lockup header, the footer with the postal line and the support address.
// The hand-rolled card that lived here (Sonny's 2026-05-29 design) was the one
// TCC mail without a postal line or an unsubscribe link; mailShell's
// color-scheme meta keeps the dark card dark in Gmail iOS as that fix did.
// `unsubUrl` adds the opt-out line under the card.
function wrapEmail(opts: { title: string; bodyHtml: string; ctaHref?: string; ctaLabel?: string; accent?: string; unsubUrl?: string }): string {
  const yellow = (opts.accent || "").toLowerCase() === "#ffb400";
  return mailShell({
    title: opts.title,
    contentHtml: opts.bodyHtml,
    buttonHref: opts.ctaHref || null,
    buttonLabel: opts.ctaLabel,
    buttonColor: yellow ? "yellow" : "green",
    footerHtml: opts.unsubUrl
      ? `Not for you? <a href="${opts.unsubUrl}" style="color:#7d8099;text-decoration:underline;">Unsubscribe</a> to stop our marketing emails.`
      : undefined,
  });
}

type LeadShape = {
  id: string;
  body: string;
  timestamp: string;
  name?: string;
  phone?: string;
  email?: string;
  device?: string;
  model?: string;
  quote?: string;
  handoffMethod?: "ship" | "local" | undefined;
  // /go leads only: the chat session (deep-linkable) and the lock deadline.
  session?: string;
  lockUntil?: string;
  isGo?: boolean;
  manual?: boolean; // Quote: TBD (custom) — hand quote, no number to remind about
  smsOptIn?: boolean; // "SMS opt-in: YES" on the lead — express consent to texts
};

// The seller's own thread when we know it (HMAC-signed so the /go client
// adopts it in whatever browser the text opens), else the bare page.
function goLink(session?: string): string {
  if (!session || !validGoSession(session)) return `${SITE}/go`;
  const k = sidToken(session);
  return k ? `${SITE}/go?sid=${session}&k=${k}` : `${SITE}/go`;
}

// A /go seller texted from their thread (quote / expiry reminder): the note
// the inbound matcher reads and the phone→session pointer, written only
// when the text actually went out (2026-09-26). The lock's own confirmation
// writes the same pair; this covers the lock whose text failed and the
// reminder that then reached them.
async function notedGoText(lead: LeadShape, smsOk: boolean, what: string): Promise<void> {
  if (!smsOk || !lead.phone || !lead.isGo || !lead.session || !validGoSession(lead.session)) return;
  await appendChatMsg(lead.session, "note", `SMS sent to ${lead.phone} (${what})`);
  await rememberPhoneSession(lead.phone, lead.session);
}

function dateLabel(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Chicago" });
}

// The recipient's opt-out link for the footer + headers (2026-09-27); "" when
// the mail has no address to go to (text-only), so nothing is minted for it.
function unsubFor(email?: string): string {
  return email ? newsletterUnsubUrl(email) : "";
}

function templateQuoteReminder(lead: LeadShape, handoffKind: "ship" | "local" | "none") {
  const first = (lead.name || "there").split(" ")[0];
  const device = lead.model || lead.device || "your device";
  const quoteStr = lead.quote ? `${lead.quote}` : "your locked-in price";
  // Customer text (name, model) is escaped before it enters the HTML part
  // (2026-09-27); the plain texts are unchanged.
  const firstH = esc(first);
  const deviceH = esc(device);
  const quoteH = esc(quoteStr);
  const unsubUrl = unsubFor(lead.email);
  if (handoffKind === "ship") {
    return {
      // Skywalker 2026-06-04: the ship reminder shouldn't re-front the
      // label — the label was already emailed at handoff time and a
      // second "your label is ready" subject reads as a redundant
      // duplicate in the inbox. Reframe around the quote still being
      // locked in + a calm "drop whenever you're ready" CTA.
      smsBody: `Top Cash: Hi ${first}, just checking in — your quote for ${device} (${quoteStr}) is still locked in. Drop your device at any FedEx location whenever you're ready and we'll text you the moment it lands. Reply STOP to opt out.`,
      emailSubject: `Your quote for ${device} is still locked in`,
      emailHtml: wrapEmail({
        title: "Your quote is still locked in",
        bodyHtml: `<p style="font-size:16px;color:#fff;font-weight:700;margin:0 0 14px">Hi ${firstH},</p><p style="font-size:15px;line-height:1.65;color:#e6e6e6;margin:0 0 14px">Quick reminder — your quote for <span style="color:#00c853;font-weight:600">${deviceH}</span> at <span style="color:#00c853;font-weight:700">${quoteH}</span> is still locked in.</p><p style="font-size:15px;line-height:1.65;color:#e6e6e6;margin:0">Drop your device at any FedEx location whenever you're ready. We'll text you the moment it lands — same business day inspection and payout.</p>`,
        unsubUrl,
      }),
      unsubUrl,
    };
  }
  if (handoffKind === "local") {
    return {
      smsBody: `Top Cash: Hi ${first}, your quote for ${device} (${quoteStr}) is still locked in. Ready to meet? Just reply with a time + part of Austin and we'll come to you. Reply STOP to opt out.`,
      emailSubject: `Reminder: ready to meet for your ${device} trade?`,
      emailHtml: wrapEmail({
        title: "Ready to meet up?",
        bodyHtml: `<p style="font-size:16px;color:#fff;font-weight:700;margin:0 0 14px">Hi ${firstH},</p><p style="font-size:15px;line-height:1.65;color:#e6e6e6;margin:0 0 14px">Just checking in — your quote for <span style="color:#00c853;font-weight:600">${deviceH}</span> at <span style="color:#00c853;font-weight:700">${quoteH}</span> is still locked in.</p><p style="font-size:15px;line-height:1.65;color:#e6e6e6;margin:0">Reply with a time + neighborhood and we'll meet you anywhere in Austin that works — coffee shop, parking lot, your office, even a curbside curb-pull. Usually 15 min total.</p>`,
        unsubUrl,
      }),
      unsubUrl,
    };
  }
  if (lead.isGo) {
    // /go seller who hasn't picked meet/ship yet (the chips after the lock
    // and the MEET/SHIP text reply both land in handoffBySession above, and
    // take the local/ship branches). The reminder IS the handoff ask.
    const link = goLink(lead.session);
    const until = lead.lockUntil ? ` until ${dateLabel(lead.lockUntil)}` : "";
    return {
      smsBody: `Top Cash: Hi ${first}, your ${device} offer (${quoteStr}) is still locked${until}. Reply MEET for a cash meetup in the Austin area or SHIP for a free FedEx label — or pick it back up here: ${link} Reply STOP to opt out.`,
      emailSubject: `Reminder: your ${device} offer is still locked`,
      emailHtml: wrapEmail({
        title: "Your offer is still locked in",
        bodyHtml: `<p style="font-size:16px;color:#fff;font-weight:700;margin:0 0 14px">Hi ${firstH},</p><p style="font-size:15px;line-height:1.65;color:#e6e6e6;margin:0 0 14px">Your offer for <span style="color:#00c853;font-weight:600">${deviceH}</span> at <span style="color:#00c853;font-weight:700">${quoteH}</span> is still locked${until}.</p><p style="font-size:15px;line-height:1.65;color:#e6e6e6;margin:0">Reply <strong style="color:#fff">MEET</strong> for a cash meetup in the Austin area or <strong style="color:#fff">SHIP</strong> for a free FedEx label — or pick it back up in your chat.</p>`,
        ctaHref: link,
        ctaLabel: "Open my chat →",
        unsubUrl,
      }),
      unsubUrl,
    };
  }
  // No handoff picked yet — gentle nudge back to the funnel.
  // 2026-09-30: "free FedEx pickup" was wrong — our labels are drop-off only.
  return {
    smsBody: `Top Cash: Hi ${first}, your quote for ${device} (${quoteStr}) is still locked in. Pick local meetup or a free FedEx drop-off label whenever you're ready: ${SITE}. Reply STOP to opt out.`,
    emailSubject: `Reminder: your ${device} quote is still good`,
    emailHtml: wrapEmail({
      title: "Your quote is still locked in",
      bodyHtml: `<p style="font-size:16px;color:#fff;font-weight:700;margin:0 0 14px">Hi ${firstH},</p><p style="font-size:15px;line-height:1.65;color:#e6e6e6;margin:0 0 14px">Your quote for <span style="color:#00c853;font-weight:600">${deviceH}</span> at <span style="color:#00c853;font-weight:700">${quoteH}</span> is still good.</p><p style="font-size:15px;line-height:1.65;color:#e6e6e6;margin:0">Local meetup (same-day cash) or a free FedEx label you drop off at any FedEx location — pick whichever works.</p>`,
      ctaHref: SITE,
      ctaLabel: "Finish your trade →",
      unsubUrl,
    }),
    unsubUrl,
  };
}

function templateExpiry(lead: LeadShape) {
  const first = (lead.name || "there").split(" ")[0];
  const device = lead.model || lead.device || "your device";
  const quoteStr = lead.quote ? `${lead.quote}` : "your locked-in price";
  const until = lead.lockUntil ? dateLabel(lead.lockUntil) : "soon";
  const link = goLink(lead.session);
  const firstH = esc(first);
  const deviceH = esc(device);
  const quoteH = esc(quoteStr);
  const unsubUrl = unsubFor(lead.email);
  return {
    smsBody: `Top Cash: Hi ${first}, heads up — your ${quoteStr} lock on the ${device} ends ${until}. Reply MEET or SHIP to get paid before it does, or pick it back up here: ${link} Reply STOP to opt out.`,
    emailSubject: `Your ${device} lock ends ${until}`,
    emailHtml: wrapEmail({
      title: `Your lock ends ${until}`,
      accent: "#ffb400",
      bodyHtml: `<p style="font-size:16px;color:#fff;font-weight:700;margin:0 0 14px">Hi ${firstH},</p><p style="font-size:15px;line-height:1.65;color:#e6e6e6;margin:0 0 14px">Your <span style="color:#00c853;font-weight:700">${quoteH}</span> offer on the <span style="color:#00c853;font-weight:600">${deviceH}</span> holds until <strong style="color:#fff">${until}</strong>. After that we re-quote at the current market.</p><p style="font-size:15px;line-height:1.65;color:#e6e6e6;margin:0">Reply <strong style="color:#fff">MEET</strong> for a cash meetup in the Austin area or <strong style="color:#fff">SHIP</strong> for a free FedEx label.</p>`,
      ctaHref: link,
      ctaLabel: "Open my chat →",
      unsubUrl,
    }),
    unsubUrl,
  };
}

// contactEmail (2026-09-27): set when the chat contact is an address, so the
// mail carries its opt-out link; a text has none.
function templateChat(device: string, session: string, contactEmail?: string) {
  const link = goLink(session);
  const dev = device || "your device";
  const devH = esc(dev);
  const unsubUrl = unsubFor(contactEmail);
  return {
    smsBody: `Top Cash: still want to sell the ${dev}? any number we gave you holds 14 days — pick it back up here and we'll get you paid: ${link} Reply STOP to opt out.`,
    emailSubject: `Still want to sell your ${dev}?`,
    emailHtml: wrapEmail({
      title: `Still want to sell your ${devH}?`,
      bodyHtml: `<p style="font-size:15px;line-height:1.65;color:#e6e6e6;margin:0 0 14px">Your chat with us is saved and any number we gave you holds 14 days.</p><p style="font-size:15px;line-height:1.65;color:#e6e6e6;margin:0">Pick it back up whenever you're ready — cash meetup in the Austin area or a free FedEx label, your pick.</p>`,
      ctaHref: link,
      ctaLabel: "Open my chat →",
      unsubUrl,
    }),
    unsubUrl,
  };
}

function templateReviewReminder(lead: LeadShape, reviewUrl: string) {
  const first = (lead.name || "there").split(" ")[0];
  const device = lead.model || lead.device || "your device";
  const firstH = esc(first);
  const deviceH = esc(device);
  const unsubUrl = unsubFor(lead.email);
  return {
    smsBody: `Top Cash: Hi ${first}, hope you enjoyed selling ${device}. Quick favor — mind leaving a 30-sec review? ${reviewUrl} Reply STOP to opt out.`,
    emailSubject: `One quick favor — review your trade?`,
    emailHtml: wrapEmail({
      title: "★ Leave a quick review?",
      accent: "#ffb400",
      bodyHtml: `<p style="font-size:16px;color:#fff;font-weight:700;margin:0 0 14px">Hi ${firstH},</p><p style="font-size:15px;line-height:1.65;color:#e6e6e6;margin:0 0 14px">Yesterday we paid out your ${deviceH} trade — hope it was a good experience.</p><p style="font-size:15px;line-height:1.65;color:#e6e6e6;margin:0 0 14px">If it was, it would mean a ton if you could drop a 30-second review. It helps the next person find us instead of getting lowballed by a faceless website.</p><p style="font-size:13px;color:#888;line-height:1.5;margin:0">Single-use link — only works once.</p>`,
      ctaHref: reviewUrl,
      ctaLabel: "★ Leave a review",
      unsubUrl,
    }),
    unsubUrl,
  };
}

// A [CHAT LEAD ✅] with a contact — the site chat's lead record.
type ChatLead = { id: string; timestamp: string; session: string; device: string; contact: string };
function parseChatLead(id: string, timestamp: string, body: string): ChatLead | null {
  const m = body.match(/^\[CHAT LEAD ✅\]\s+sess:(go-[a-z0-9-]{2,30})\s+·\s+(?:(.+?)\s+·\s+)?reply to:\s*([^\n]+)/i);
  if (!m) return null;
  return { id, timestamp, session: m[1], device: (m[2] || "").trim().slice(0, 80), contact: m[3].trim().slice(0, 120) };
}

export async function GET(req: NextRequest) {
  // Auth — Vercel cron sends `Authorization: Bearer ${CRON_SECRET}`.
  const auth = req.headers.get("authorization") || "";
  const secret = process.env.CRON_SECRET;
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const dryRun = req.nextUrl.searchParams.get("dry") === "1";
  const hour = austinHour();
  if (!dryRun && (hour < SEND_FROM_HOUR || hour >= SEND_UNTIL_HOUR)) {
    return NextResponse.json({ ok: true, quietHours: true, hour });
  }

  // Pull a generous slice of MC comms — needs to cover both the lead
  // submission timestamps AND any [REMINDER-SENT]/[REVIEW-USED] markers
  // that would suppress a re-send.
  // Page a recent window rather than a single limit=1000 slice. Reminders
  // only act on leads aged 1–7 days (REMIND_UNTIL_MS), and the dedup markers
  // ([REMINDER-SENT]/[REVIEW-USED]/[STATUS]) that suppress a re-send are
  // equally recent — but on a busy feed the newest 1000 messages can span
  // less than 7 days, so a still-eligible lead (or its dedup marker) could
  // fall outside the slice → a duplicate or missed reminder. 21 days of
  // history covers the 14-day lock expiry window with margin.
  let messages: { id?: string; body?: string; timestamp: string }[] = [];
  try {
    messages = await fetchCommsPaged({
      apiKey: MC_KEY,
      includeArchive: false,
      sinceMs: 21 * 24 * 60 * 60 * 1000,
      maxPages: 10,
    });
    if (messages.length === 0) {
      return NextResponse.json({ error: "MC unavailable" }, { status: 502 });
    }
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "fetch failed" }, { status: 502 });
  }

  // Index status updates, reminders, review-used markers.
  const statusByLead = new Map<string, { status: string; ts: string }>();
  const remindedByKind: Record<Kind, Set<string>> = { quote: new Set(), review: new Set(), expiry: new Set(), chat: new Set() };
  const reviewUsedLeads = new Set<string>();
  const reviewTokenByLead = new Map<string, { token: string; expires?: string }>();
  // Contacts that DID lock (any [NEW BUYBACK LEAD] in the window) — a chat
  // lead whose number later locked needs no "still want to sell" nudge.
  const lockedContacts = new Set<string>();
  // /go sellers who already picked meet/ship (chips or a MEET/SHIP text) —
  // the [DELIVERY OPTION] comm carries their Session: line. Their reminder
  // uses the local/ship template, never "reply MEET or SHIP" again.
  const handoffBySession = new Map<string, "ship" | "local">();
  // Newest [DELETED-LEAD]/[RESTORED-LEAD] per lead, one pass (a lead restored
  // after deletion is live again — same rule as lib/lead-dupes). Was a regex
  // scan of the whole window per lead.
  const deletedAt = new Map<string, string>();
  const restoredAt = new Map<string, string>();
  // Leads holding a FedEx label, and the newest tracking state fedex-poll
  // recorded for each ([FEDEX-EVENT: id state=…]) — the ship reminder below
  // needs FedEx to confirm the label is still unscanned.
  const labeledLeads = new Set<string>();
  const fedexStateByLead = new Map<string, { state: string; ts: string }>();
  for (const m of messages) {
    if (!m.body) continue;
    const dl = m.body.match(/\[DELETED-LEAD:\s*([\w-]+)\]/i);
    if (dl && m.timestamp > (deletedAt.get(dl[1]) || "")) deletedAt.set(dl[1], m.timestamp);
    const rl = m.body.match(/\[RESTORED-LEAD:\s*([\w-]+)\]/i);
    if (rl && m.timestamp > (restoredAt.get(rl[1]) || "")) restoredAt.set(rl[1], m.timestamp);
    const lb = m.body.match(/\[LABEL:\s*([\w-]+)\]/i);
    if (lb) labeledLeads.add(lb[1]);
    const fx = m.body.match(/\[FEDEX-EVENT:\s*([\w-]+)\s+state=([a-z_]+)/i);
    if (fx && m.timestamp > (fedexStateByLead.get(fx[1])?.ts || "")) fedexStateByLead.set(fx[1], { state: fx[2].toLowerCase(), ts: m.timestamp });
    const dm = m.body.match(/^\[DELIVERY OPTION\]\s*(LOCAL|SHIPPING)/i);
    if (dm) {
      const sess = parseField(m.body, "Session");
      if (sess) handoffBySession.set(sess, /^local$/i.test(dm[1]) ? "local" : "ship");
    }
    const sm = m.body.match(/\[STATUS:\s*(\w+)\]/i);
    const lm = m.body.match(/\[LEAD:\s*([\w-]+)\]/i);
    if (sm && lm) {
      const lid = lm[1];
      const existing = statusByLead.get(lid);
      if (!existing || m.timestamp > existing.ts) {
        statusByLead.set(lid, { status: sm[1].toLowerCase(), ts: m.timestamp });
      }
    }
    const rm = m.body.match(/\[REMINDER-SENT:\s*([\w-]+)\]/i);
    if (rm) {
      const lid = rm[1];
      const kind = m.body.match(/kind=(quote|review|expiry|chat)/i)?.[1]?.toLowerCase() as Kind | undefined;
      if (kind) remindedByKind[kind].add(lid);
    }
    const rtm = m.body.match(/\[REVIEW-TOKEN:\s*([\w-]+)\]/i);
    if (rtm) {
      const lid = rtm[1];
      const tok = m.body.match(/token=([\w]+)/i)?.[1];
      const exp = m.body.match(/expires=([^\s]+)/i)?.[1];
      if (tok) reviewTokenByLead.set(lid, { token: tok, expires: exp });
    }
    const rum = m.body.match(/\[REVIEW-USED:\s*[\w]+\]\s+leadId=([\w-]+)/i);
    if (rum) reviewUsedLeads.add(rum[1]);
    // A chat contact's comm now carries a [NEW BUYBACK LEAD] block too (so it
    // lists as a lead) — that is not a lock; the chat path handles it.
    if (/\[NEW BUYBACK LEAD/i.test(m.body) && !/^\[CHAT LEAD ✅\]/.test(m.body)) {
      const p = phoneKey(parseField(m.body, "Phone") || "");
      const e = (parseField(m.body, "Email") || "").toLowerCase();
      if (p) lockedContacts.add(p);
      if (e) lockedContacts.add(e);
    }
  }

  const now = Date.now();
  const quoteCandidates: LeadShape[] = [];
  const expiryCandidates: LeadShape[] = [];
  const reviewCandidates: { lead: LeadShape; statusTs: string }[] = [];
  const chatCandidates: ChatLead[] = [];

  // A seller's re-submission of a trade that's already open (or finished
  // since) is the same trade — no reminder or lock-expiry text about it
  // (lib/lead-dupes).
  const dupes = duplicatesFromComms(messages);
  // Customer phone edits from the offer page — a reminder must text the
  // number the customer corrected to, not the body's. 2026-09-25.
  const contactUpdates = latestContactUpdates(messages);
  const trades = readTradeState(messages);

  const isDeleted = (id: string) => {
    const del = deletedAt.get(id);
    return !!del && (restoredAt.get(id) || "") <= del;
  };
  // Labeled leads the ship reminder had to hold back (tracking unconfirmed).
  let skippedLabelBlind = 0;

  for (const m of messages) {
    if (!m.body || !m.id) continue;
    // Deleted leads (soft-trashed) → skip, chat leads included — the admin
    // trashes a chat contact under this same message id, and it used to be
    // texted anyway. They re-surface only on restore.
    if (isDeleted(m.id)) continue;
    // Chat-contact leads (site chat) — their own candidate list.
    if (/^\[CHAT LEAD ✅\]/.test(m.body)) {
      const cl = parseChatLead(m.id, m.timestamp, m.body);
      if (!cl) continue;
      const age = now - new Date(m.timestamp).getTime();
      if (age < REMIND_AFTER_MS || age >= REMIND_UNTIL_MS) continue;
      if (remindedByKind.chat.has(m.id)) continue;
      const pk = phoneKey(cl.contact);
      const ek = cl.contact.includes("@") ? cl.contact.toLowerCase() : "";
      if (ek && INTERNAL_EMAILS.includes(ek)) continue; // our own test chat
      if ((pk && lockedContacts.has(pk)) || (ek && lockedContacts.has(ek))) continue; // they locked — the lead cron covers them
      if (pk && optedOutIn(messages, cl.contact)) continue;
      chatCandidates.push(cl);
      continue;
    }
    if (!/\[NEW BUYBACK LEAD(\b| — \d+ DEVICES\])/i.test(m.body)) continue;
    if (dupes.has(m.id)) continue;
    const name = parseField(m.body, "Name");
    const phone = contactUpdates.get(m.id)?.phone || parseField(m.body, "Phone");
    const email = parseField(m.body, "Email");
    if (!phone && !email) continue;
    if (email && INTERNAL_EMAILS.includes(email.toLowerCase())) continue; // our own test lead
    const deviceLine = parseField(m.body, "Device") || "";
    const handoffMethod: "ship" | "local" | undefined = /--- Handoff:\s*SHIPPING/i.test(m.body)
      ? "ship"
      : /--- Handoff:\s*LOCAL MEETUP/i.test(m.body)
        ? "local"
        : undefined;
    const source = parseField(m.body, "Source") || "";
    const session = parseField(m.body, "Session");
    // A real dollar figure or nothing (2026-09-27: the line must START with
    // "$N" — lib/sequence-eligibility.parseDollarQuote, as confirm/route.ts
    // has always read it). The unanchored match passed "TBD (custom) —
    // submitted $900 for a config we don't auto-quote" on its embedded $900
    // and the seller was texted that whole internal line as the quote; the
    // "(clamped from $X)" tamper note trailed the figure the same way. Only
    // the formatted figure ("$1,250") reaches a template now — see `quote`
    // below. "TBD (custom)" is a hand quote (won't-turn-on/parts locks,
    // manual-review MacBooks) and "$0" a recycle-only donor: no number to
    // remind about, no lock to expire — the seller is waiting on the OWNER
    // (the go_unworked watchdog nudges him). Before the TBD/$0 rule the texts
    // read "your iPhone 17 Pro offer (TBD (custom)) is still locked", and a
    // recycle donor got "your quote is still good".
    // The figure itself is the price as it stands now: after an accepted
    // counter-offer or an adjustment the body still names the old one.
    const quoteNum = parseDollarQuote(parseField(m.body, "Quote") || "") > 0
      ? parseDollarQuote(trades.priceOf(m.id || "", m.body))
      : 0;
    const isGo = /source=go\b/i.test(source);
    // TCPA: text only numbers we have consent for. Main-funnel leads carry
    // "SMS opt-in: YES" when the seller ticked the consent box; ship/mixed
    // leads may give a phone for the FedEx label only ("SMS opt-in: no" —
    // /api/lead promises we won't text them), so those get email only.
    // /go leads record "no" for MARKETING, but the seller typed the number
    // into "we text you the quote" — the texts about that quote (this
    // reminder, the expiry note) are what they asked for. STOP ends both.
    const smsOptIn = /^yes\b/i.test(parseField(m.body, "SMS opt-in") || "");
    const textable = !!phone && !optedOutIn(messages, phone) && (smsOptIn || isGo);
    const lead: LeadShape = {
      id: m.id,
      body: m.body,
      timestamp: m.timestamp,
      name,
      phone: textable ? phone : undefined,
      email,
      device: deviceLine.split(" — ")[0],
      model: deviceLine.split(" — ")[1],
      quote: quoteNum > 0 ? formatDollars(quoteNum) : undefined,
      manual: !(quoteNum > 0),
      handoffMethod: handoffMethod ?? (session ? handoffBySession.get(session) : undefined),
      session,
      lockUntil: parseField(m.body, "Lock-Until"),
      isGo,
      smsOptIn,
    };
    if (!lead.phone && !lead.email) continue; // opted out and no email

    const status = statusByLead.get(m.id);
    const statusName = status?.status || "quote_requested";
    const statusTs = status?.ts || m.timestamp;
    const ageMs = now - new Date(statusTs).getTime();

    // Quote reminder — still in quote_requested, aged 24-48h, not yet
    // reminded. We use submission timestamp (m.timestamp) for age
    // since the lead may never have had a [STATUS:] update.
    if (statusName === "quote_requested" && !lead.manual) {
      const subAge = now - new Date(m.timestamp).getTime();
      if (subAge >= REMIND_AFTER_MS && subAge < REMIND_UNTIL_MS && !remindedByKind.quote.has(m.id)) {
        // A lead holding a label is shipping, and "drop your device at
        // FedEx" is only right while FedEx confirms the label unscanned
        // ([FEDEX-EVENT … state=label_created]). Tracking is blind today
        // (Track API 403 — see fedex-poll), so with no confirmation the box
        // may already be in transit: no text beats a wrong one. Held, not
        // re-templated — the generic copy asks them to pick a handoff.
        if (labeledLeads.has(m.id) && fedexStateByLead.get(m.id)?.state !== "label_created") skippedLabelBlind++;
        else quoteCandidates.push(lead);
      }
      // Expiry — /go leads only (they carry Lock-Until), inside the last 36h.
      if (lead.lockUntil && !remindedByKind.expiry.has(m.id)) {
        const untilMs = new Date(lead.lockUntil).getTime();
        if (Number.isFinite(untilMs) && now >= untilMs - EXPIRY_LEAD_MS && now < untilMs) {
          expiryCandidates.push(lead);
        }
      }
    }

    // Review reminder — paid or met, status flipped 24-48h ago, no
    // review submitted yet, no review-reminder sent yet.
    // A review ask is not about the seller's quote, so it texts only sellers
    // with express SMS consent (never a /go "SMS opt-in: no" number); the
    // rest get it by email or not at all.
    const canAskReview = (!!lead.phone && lead.smsOptIn) || !!lead.email;
    if ((statusName === "paid" || statusName === "met") && canAskReview) {
      if (ageMs >= REMIND_AFTER_MS && ageMs < REMIND_UNTIL_MS && !remindedByKind.review.has(m.id) && !reviewUsedLeads.has(m.id)) {
        reviewCandidates.push({ lead, statusTs });
      }
    }
  }

  // /go leads Sonny is already texting with (an owner message in the thread)
  // get no automated nudge from the same number. Bounded blob reads.
  const ownerWorked = new Set<string>();
  {
    const goSessions = [...new Set([...quoteCandidates, ...expiryCandidates].filter((l) => l.isGo && l.session).map((l) => l.session as string))].slice(0, MAX_CHAT_CHECKS);
    for (const sid of goSessions) {
      if (!validGoSession(sid)) continue;
      // lastOwnerTs is pathname-derived — no content fetches needed.
      const state = await readChat(sid, Number.MAX_SAFE_INTEGER);
      if (state.lastOwnerTs > 0) ownerWorked.add(sid);
    }
  }
  const quoteReady = quoteCandidates.filter((l) => !(l.session && ownerWorked.has(l.session)));
  const expiryReady = expiryCandidates.filter((l) => !(l.session && ownerWorked.has(l.session)));

  // Chat candidates: skip threads Sonny already worked (an owner message),
  // threads that locked after the chat lead posted, and threads where the
  // seller already picked a handoff by text. Bounded per run.
  // Marketing-ish mail (chat "still want to sell", review ask) held back by
  // the durable newsletter opt-out (2026-09-27): true = unsubscribed, null =
  // the store could not be read — both skip, both counted.
  let skippedUnsub = 0;
  let skippedStore = 0;
  const chatReady: ChatLead[] = [];
  for (const cl of chatCandidates.slice(0, MAX_CHAT_CHECKS)) {
    // Newest record + the notes only: the milestones live in notes and
    // lastOwnerTs is pathname-derived, so the thread's chat isn't fetched.
    const state = await readChat(cl.session, 0, 1, 40);
    const notes = state.msgs.filter((x) => x.role === "note").map((x) => x.text);
    if (state.lastOwnerTs > 0) continue;
    if (notes.some((t) => t.startsWith("LOCKED:") || t.startsWith("HANDOFF-CHOICE:") || t.startsWith("SMS-STOP"))) continue;
    // By e-mail this is a marketing touch: the address must be known NOT to
    // have opted out (2026-09-27). A text rides its own STOP.
    if (cl.contact.includes("@")) {
      const optOut = await isNewsletterUnsubbed(cl.contact);
      if (optOut !== false) {
        if (optOut === true) skippedUnsub++; else skippedStore++;
        continue;
      }
    }
    chatReady.push(cl);
  }

  // The review ask by e-mail honors the same opt-out (2026-09-27). A seller who
  // left the list keeps only the text channel they consented to; with no such
  // channel the ask is dropped for good (no marker, nothing to retry).
  for (let i = reviewCandidates.length - 1; i >= 0; i--) {
    const l = reviewCandidates[i].lead;
    if (!l.email) continue;
    const optOut = await isNewsletterUnsubbed(l.email);
    if (optOut === false) continue;
    if (optOut === true) skippedUnsub++; else skippedStore++;
    l.email = undefined;
    if (!(l.phone && l.smsOptIn)) reviewCandidates.splice(i, 1);
  }

  if (dryRun) {
    return NextResponse.json({
      ok: true,
      dryRun: true,
      quote: quoteReady.map((l) => ({ id: l.id, go: !!l.isGo, channel: l.phone ? "sms" : "email", session: l.session || null, handoff: l.handoffMethod || null })),
      expiry: expiryReady.map((l) => ({ id: l.id, lockUntil: l.lockUntil, channel: l.phone ? "sms" : "email" })),
      skippedOwnerWorked: ownerWorked.size,
      skippedLabelBlind,
      chat: chatReady.map((c) => ({ id: c.id, session: c.session, device: c.device, channel: c.contact.includes("@") ? "email" : "sms" })),
      review: reviewCandidates.map((r) => ({ id: r.lead.id, sms: !!(r.lead.phone && r.lead.smsOptIn), email: !!r.lead.email })),
      skippedUnsub,
      skippedStore,
      skippedChatChecks: Math.max(0, chatCandidates.length - MAX_CHAT_CHECKS),
    });
  }

  let quoteSent = 0;
  let expirySent = 0;
  let chatSent = 0;
  let reviewSent = 0;
  const errors: string[] = [];
  // A text that went out without its [REMINDER-SENT] marker would go out
  // again next hour, so the first marker miss halts every remaining send
  // loop this run — the leads simply wait for a run that can record them.
  let markerDown = false;
  const recordSent = async (id: string, kind: Kind): Promise<void> => {
    if (await logReminderSent(id, kind)) return;
    markerDown = true;
    errors.push(`${kind} ${id}: sent but the [REMINDER-SENT] marker failed — sends halted this run`);
  };

  // Fire quote reminders.
  for (const lead of quoteReady) {
    if (markerDown) break;
    try {
      const handoffKind: "ship" | "local" | "none" = lead.handoffMethod || "none";
      const tmpl = templateQuoteReminder(lead, handoffKind);
      const tasks: Promise<boolean>[] = [];
      if (lead.phone) tasks.push(sendSms(lead.phone, tmpl.smsBody));
      if (lead.email) tasks.push(sendEmail(lead.email, tmpl.emailSubject, tmpl.emailHtml, tmpl.smsBody, tmpl.unsubUrl));
      const results = await Promise.all(tasks);
      // Only mark reminded if a channel actually delivered. sendSms/sendEmail
      // return false (they don't throw) on a relay/Resend failure, so the old
      // unconditional log would permanently suppress the retry after an outage.
      if (results.some(Boolean)) {
        quoteSent++;
        await notedGoText(lead, !!lead.phone && results[0] === true, "quote reminder");
        await recordSent(lead.id, "quote");
      } else {
        errors.push(`quote ${lead.id}: all channels failed`);
      }
    } catch (e) {
      errors.push(`quote ${lead.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // Fire expiry notes.
  for (const lead of expiryReady) {
    if (markerDown) break;
    try {
      const tmpl = templateExpiry(lead);
      const tasks: Promise<boolean>[] = [];
      if (lead.phone) tasks.push(sendSms(lead.phone, tmpl.smsBody));
      if (lead.email) tasks.push(sendEmail(lead.email, tmpl.emailSubject, tmpl.emailHtml, tmpl.smsBody, tmpl.unsubUrl));
      const results = await Promise.all(tasks);
      if (results.some(Boolean)) {
        expirySent++;
        await notedGoText(lead, !!lead.phone && results[0] === true, "expiry reminder");
        await recordSent(lead.id, "expiry");
      } else {
        errors.push(`expiry ${lead.id}: all channels failed`);
      }
    } catch (e) {
      errors.push(`expiry ${lead.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // Fire chat-contact reminders.
  for (const cl of chatReady) {
    if (markerDown) break;
    try {
      const byEmail = cl.contact.includes("@");
      const tmpl = templateChat(cl.device, cl.session, byEmail ? cl.contact : undefined);
      const ok = byEmail
        ? await sendEmail(cl.contact, tmpl.emailSubject, tmpl.emailHtml, tmpl.smsBody, tmpl.unsubUrl)
        : await sendSms(cl.contact, tmpl.smsBody);
      if (ok) {
        chatSent++;
        // A text from this thread → its reply belongs here: the note the
        // inbound matcher reads plus the phone→session pointer, written
        // only when a text actually went out (2026-09-26).
        if (!byEmail && validGoSession(cl.session)) {
          await appendChatMsg(cl.session, "note", `SMS sent to ${cl.contact} (chat reminder)`);
          await rememberPhoneSession(cl.contact, cl.session);
        }
        await recordSent(cl.id, "chat");
      } else {
        errors.push(`chat ${cl.id}: send failed`);
      }
    } catch (e) {
      errors.push(`chat ${cl.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // Fire review reminders.
  for (const { lead } of reviewCandidates) {
    if (markerDown) break;
    try {
      // Need an active review token to embed in the URL. If MC marker
      // has one and it's not expired/used, use it. Otherwise mint a
      // fresh one inline (defensive — should always exist post-paid/met
      // since the status route mints on every paid/met flip).
      let token = reviewTokenByLead.get(lead.id)?.token;
      const expiry = reviewTokenByLead.get(lead.id)?.expires;
      const expired = expiry ? new Date(expiry).getTime() < now : false;
      if (!token || expired || reviewUsedLeads.has(lead.id)) {
        token = randomBytes(32).toString("hex");
        const expiresAt = new Date(now + 60 * 24 * 60 * 60 * 1000).toISOString();
        await fetch(`${MC_API}/api/comms`, {
          method: "POST",
          headers: { "x-api-key": MC_KEY, "Content-Type": "application/json" },
          body: JSON.stringify({
            from: "tcc-admin",
            fromName: "TCC Admin",
            role: "system",
            // Strip `[` and `]` from lead.name / lead.device too. Pre-
            // /api/lead-fix legacy leads in MC could still have those
            // brackets in their parsed fields; without scrubbing here,
            // the REVIEW-TOKEN marker would carry them forward and the
            // global admin parser would scan them as injectable.
            body: `[REVIEW-TOKEN: ${lead.id}] token=${token} expires=${expiresAt}${lead.name ? ` name=${lead.name.replace(/[\[\]\s·]+/g, "_").slice(0, 60)}` : ""}${lead.device ? ` device=${lead.device.replace(/[\[\]\s·]+/g, "_").slice(0, 60)}` : ""}`,
            tags: ["review-token", "minted", "from-reminder"],
            priority: "low",
          }),
          signal: AbortSignal.timeout(10_000),
        });
      }
      const params = new URLSearchParams();
      params.set("token", token);
      if (lead.name) params.set("name", lead.name);
      const dev = lead.model || lead.device;
      if (dev) params.set("device", dev);
      const reviewUrl = `${SITE}/reviews/new?${params.toString()}`;
      const tmpl = templateReviewReminder(lead, reviewUrl);
      const tasks: Promise<boolean>[] = [];
      if (lead.phone && lead.smsOptIn) tasks.push(sendSms(lead.phone, tmpl.smsBody));
      if (lead.email) tasks.push(sendEmail(lead.email, tmpl.emailSubject, tmpl.emailHtml, tmpl.smsBody, tmpl.unsubUrl));
      const results = await Promise.all(tasks);
      // Only mark reminded if a channel actually delivered (see quote loop).
      if (results.some(Boolean)) {
        reviewSent++;
        await recordSent(lead.id, "review");
      } else {
        errors.push(`review ${lead.id}: all channels failed`);
      }
    } catch (e) {
      errors.push(`review ${lead.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  return NextResponse.json({
    ok: true,
    quoteCandidates: quoteReady.length,
    quoteSent,
    expiryCandidates: expiryReady.length,
    expirySent,
    skippedOwnerWorked: ownerWorked.size,
    skippedLabelBlind,
    haltedOnMarker: markerDown || undefined,
    chatCandidates: chatReady.length,
    chatSent,
    reviewCandidates: reviewCandidates.length,
    reviewSent,
    skippedUnsub,
    skippedStore,
    errors: errors.length > 0 ? errors : undefined,
  });
}
