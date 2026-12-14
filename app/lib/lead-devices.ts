// Shared lead-body parsing for the offer routes (GET / items / append).
//
// Leads live as plaintext MC messages. Several routes re-derive the same
// things from a lead body: a "Field: value" line, the per-device line
// shape, the latest [STATUS:] marker, and the order's CURRENT device list
// (latest [ITEM-UPDATE] JSON → multi-device block → single-device fields).
// These used to be copy-pasted per route and DRIFTED — the device-line
// regex was fixed in three places at three different times, and the
// status parse applied a whitelist in GET but not in the write routes,
// so a typo'd marker could open an edit/cancel gate GET would ignore.
// This module is the single source of truth. Skywalker 2026-06-12.

import { parseTotalPayoutLine, parseDollarAmount } from "./lead-money";

export type LeadMessage = { id: string; body?: string; timestamp: string };

export type ParsedDevice = {
  model: string;
  storage?: string;
  condition?: string;
  quote: number; // line total (price × qty), always ≥ 0
  quantity: number;
  needsReview?: boolean;
};

// The full set of valid pipeline statuses. Anything outside this set is a
// typo / future value and must be IGNORED so a stray marker can't override
// the real status (GET has always whitelisted; the write routes did not).
export const OFFER_STATUSES = [
  "quote_requested", "shipped", "received", "tested", "paid", "met", "rejected",
] as const;

// Statuses that lock an offer from customer edits / additions.
export const LOCKED_STATUSES = new Set(["shipped", "received", "tested", "paid", "met"]);

// Canonical per-device line written by /api/lead:
//   "  1. Model · Storage · Condition · $Quote[ total][ (×N)][ · 🤝 LOCAL]"
// Tolerates the optional " total" suffix, the (×N) qty tag, and any
// trailing " · …" segment (the 🤝 LOCAL / 📦 SHIP handoff tag).
//
// The Storage/Condition groups exclude `$` so the price segment can't be
// swallowed into them on a sparse line (e.g. "  1. iPhone 14 · $500" with
// no storage/condition) — that previously left the $Quote group undefined
// and the device parsed to $0, undercounting the rebuilt order total. The
// money group also accepts cents (e.g. $1,250.50).
export const DEVICE_LINE_RE = /^\s{2,4}(\d+)\.\s+([^·\n]+?)(?:\s·\s+([^·\n$]+?))?(?:\s·\s+([^·\n$]+?))?(?:\s·\s+\$([0-9,]+(?:\.\d+)?)(?:\s+total)?)?(?:\s+\(×(\d+)\))?(?:\s·\s+.*)?$/;

// "Field: value" line lookup (case-insensitive).
export function field(body: string, key: string): string | undefined {
  const m = body.match(new RegExp(`(?:^|\\n)${reEscape(key)}:[ \\t]*([^\\n]*)`, "i"));
  return m?.[1]?.trim() || undefined;
}

// Sanitize a customer-controlled value before it enters an MC body / JSON
// marker: strip the [ ] marker delimiters and control chars (U+2028/U+2029
// included — JS regexes treat them as line breaks).
export function cleanField(s: unknown, max: number): string {
  return String(s ?? "").replace(/[\[\]\n\r\t\u2028\u2029]/g, " ").trim().slice(0, max);
}

// A customer-submitted post: a funnel lead ([NEW BUYBACK LEAD …]), a saved
// quote, or a chat lead. Everything after its header is customer text, and
// every staff/system action marker ([STATUS]/[LEAD], [COUNTER-OFFER],
// [ITEM-UPDATE], [DELETED-LEAD], Payout-confirmation, [REFERRAL-*] …) is
// always its OWN post — so marker readers skip these bodies outright instead
// of trusting that every field was scrubbed. (A lead's own [OFFER-BONUS] is
// still read from the lead body itself.)
export function isCustomerLeadPost(body: string | undefined): boolean {
  return !!body && /^\s*(?:\[HUMAN HANDOFF\]\s*)?\[(?:NEW BUYBACK LEAD|QUOTE SAVED|CHAT LEAD)/i.test(body);
}

// A funnel lead the way the Leads page counts one (2026-12-14, shared so
// /admin, /admin/analytics, Home and Customers agree): a customer post whose
// header is [NEW BUYBACK LEAD] or [NEW BUYBACK LEAD — N DEVICES], minus the
// legacy preview-saves. Before the previewSave fix (2026-05-28) the funnel
// posted a full lead the moment the customer typed their email — a dollar
// Quote, Payout: TBD (or blank) and NO handoff block. Those stragglers are
// junk: a completed lead always carries "--- Handoff:", a custom / inquiry
// quote reads "Quote: TBD (custom)" (no dollar figure) and a recycle lead
// reads "Payout: Free recycling", so every real lead passes.
export function isRealBuybackLead(body: string | undefined): body is string {
  if (!body || !isCustomerLeadPost(body) || !/\[NEW BUYBACK LEAD(\b| — \d+ DEVICES\])/i.test(body)) return false;
  const field = (key: string) => body.match(new RegExp(`(?:^|\\n)${key}:[ \\t]*([^\\n]*)`, "i"))?.[1]?.trim() || "";
  const payout = field("Payout").toLowerCase();
  const hasDollarQuote = /\$\s*\d/.test(field("Quote"));
  const hasHandoff = /---\s*Handoff:/i.test(body);
  return hasHandoff || !hasDollarQuote || !(payout === "" || payout === "tbd");
}

// Escape a string for safe interpolation into a RegExp. leadId is
// validated to [\w-]+ at every route boundary so nothing is special
// today, but escaping keeps these matchers safe if that ever loosens.
export function reEscape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Latest VALID [STATUS: x][LEAD: id] for a lead. Unknown statuses are
// ignored (see OFFER_STATUSES). Returns "quote_requested" when none.
export function latestStatus(messages: LeadMessage[], leadId: string): string {
  const re = new RegExp(`\\[STATUS:\\s*(\\w+)\\]\\s*\\[LEAD:\\s*${reEscape(leadId)}\\]`, "i");
  let status = "quote_requested";
  let at = "";
  for (const m of messages) {
    if (!m.body || isCustomerLeadPost(m.body)) continue;
    const sm = m.body.match(re);
    if (!sm) continue;
    const s = sm[1].toLowerCase();
    if (!(OFFER_STATUSES as readonly string[]).includes(s)) continue;
    if (!at || m.timestamp > at) { status = s; at = m.timestamp; }
  }
  return status;
}

// Latest [DELETED-LEAD: id] vs [RESTORED-LEAD: id] — the newer wins. The
// admin trash is undoable, but the customer surface read ANY delete marker
// as "cancelled" for good: a lead staff trashed by mistake and restored
// showed "Offer Cancelled" forever and every edit / add / phone save 409'd.
// Same pairing /api/counter-offer/respond uses. 2026-09-25.
export function isDeleted(messages: LeadMessage[], leadId: string): boolean {
  const id = reEscape(leadId);
  const delRe = new RegExp(`\\[DELETED-LEAD:\\s*${id}\\]`, "i");
  const resRe = new RegExp(`\\[RESTORED-LEAD:\\s*${id}\\]`, "i");
  let deletedAt = "";
  let restoredAt = "";
  for (const m of messages) {
    if (!m.body || !m.body.includes(leadId) || isCustomerLeadPost(m.body)) continue;
    if (delRe.test(m.body) && m.timestamp > deletedAt) deletedAt = m.timestamp;
    if (resRe.test(m.body) && m.timestamp > restoredAt) restoredAt = m.timestamp;
  }
  return !!deletedAt && (!restoredAt || restoredAt < deletedAt);
}

// Customer phone edits from the offer page — "[CONTACT-UPDATE: id] … phone=…"
// (app/api/offer/[leadId]/contact). Only the offer GET read the marker;
// admin, the FedEx crons and the reminders kept texting the number in the
// immutable lead body. Latest marker per lead wins. The lead body is never
// rewritten: callers overlay `.get(id)?.phone` on the body's Phone: line.
// Phone only — the contact route carries no email. 2026-09-25.
export type ContactUpdate = { phone?: string; at: string };

const CONTACT_UPDATE_RE = /\[CONTACT-UPDATE:\s*([\w-]+)\][^\n]*?phone=([^\n]+)/i;

// Takes any comm shape with a body + timestamp: the crons type their feed
// with an optional id, and this reader keys on the marker's own lead id.
export function latestContactUpdates(messages: Array<{ body?: string; timestamp: string }>): Map<string, ContactUpdate> {
  const out = new Map<string, ContactUpdate>();
  for (const m of messages) {
    if (!m.body || !m.body.includes("[CONTACT-UPDATE:") || isCustomerLeadPost(m.body)) continue;
    const cu = m.body.match(CONTACT_UPDATE_RE);
    if (!cu) continue;
    const phone = cu[2].trim();
    if (!phone) continue;
    const prev = out.get(cu[1]);
    if (!prev || m.timestamp > prev.at) out.set(cu[1], { phone, at: m.timestamp });
  }
  return out;
}

// Latest FedEx label tracking number for a lead ("[LABEL: id] tracking=…
// url=…") — the same last-wins read the offer GET does. The customer-cancel
// alert names it so staff void a label the cancelled trade no longer needs;
// the cancel route itself does not void anything. 2026-09-25.
export function latestLabelTracking(messages: LeadMessage[], leadId: string): string | undefined {
  const tag = `[LABEL: ${leadId}]`;
  let tracking: string | undefined;
  for (const m of messages) {
    if (!m.body || !m.body.includes(tag) || isCustomerLeadPost(m.body)) continue;
    const t = m.body.match(/tracking=([^\s]+)/i)?.[1];
    if (t) tracking = t;
  }
  return tracking;
}

function normDevice(d: Record<string, unknown>): ParsedDevice {
  const quote = Math.round(Number(d.quote));
  const quantity = Math.round(Number(d.quantity));
  return {
    model: cleanField(d.model, 80) || "Device",
    storage: d.storage ? cleanField(d.storage, 30) : undefined,
    condition: d.condition ? cleanField(d.condition, 30) : undefined,
    quote: Number.isFinite(quote) ? Math.max(0, quote) : 0,
    quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : 1,
    needsReview: !!d.needsReview,
  };
}

// The order's CURRENT authoritative device list, rebuilt server-side.
// Resolution order (mirrors the offer GET route exactly):
//   1. latest [ITEM-UPDATE] JSON marker wins
//   2. the multi-device "Devices: N" block
//   3. the single-device lead fields
// Returned quotes are line totals and authoritative — never client data.
export function resolveCurrentDevices(
  body: string,
  messages: LeadMessage[],
  leadId: string,
): ParsedDevice[] {
  // 1. Latest [ITEM-UPDATE] marker — its JSON is the source of truth.
  const iuRe = new RegExp(`\\[ITEM-UPDATE:\\s*${reEscape(leadId)}\\][^\\n]*?(\\{.*\\})`, "i");
  let itemDevices: Record<string, unknown>[] | null = null;
  let itemUpdateAt = "";
  for (const m of messages) {
    if (!m.body || isCustomerLeadPost(m.body)) continue;
    const iu = m.body.match(iuRe);
    if (iu && (!itemUpdateAt || m.timestamp > itemUpdateAt)) {
      try {
        const parsed = JSON.parse(iu[1]);
        if (parsed && Array.isArray(parsed.devices)) {
          itemDevices = parsed.devices as Record<string, unknown>[];
          itemUpdateAt = m.timestamp;
        }
      } catch { /* ignore malformed marker */ }
    }
  }
  if (itemDevices) return itemDevices.map(normDevice);

  // 2. Multi-device "Devices: N" block. A real \n (or \r\n) bounds the
  //    header: under /m, JS also starts lines at U+2028/U+2029.
  if (/(?:^|\n)Devices:[ \t]*(\d+)[ \t]*(?=\r?\n|$)/.test(body)) {
    const out: ParsedDevice[] = [];
    for (const line of body.split("\n")) {
      const dm = line.match(DEVICE_LINE_RE);
      if (!dm) continue;
      const [, , dLabel, dStorage, dCondition, dQuote, dQty] = dm;
      out.push(normDevice({
        model: dLabel.trim(),
        storage: dStorage?.trim(),
        condition: dCondition?.trim(),
        quote: dQuote ? parseInt(dQuote.replace(/,/g, ""), 10) : 0,
        quantity: dQty ? parseInt(dQty, 10) : 1,
      }));
    }
    if (out.length) return out;
  }

  // 3. Single-device lead. Its Quote line folds in the coupon/referral
  //    bonus, but this is the DEVICE line — the offer GET re-adds the
  //    [OFFER-BONUS] on top of any [ITEM-UPDATE] total, so keeping it here
  //    counted the bonus twice after an edit/add.
  const q = Math.max(0, (parseTotalPayoutLine(body) || parseDollarAmount(field(body, "Quote"))) - parseOfferBonus(body));
  return [normDevice({
    model: field(body, "Model") || field(body, "Device")?.split(" — ")[1] || field(body, "Device") || "Device",
    storage: field(body, "Storage"),
    condition: field(body, "Condition"),
    quote: q,
    quantity: field(body, "Quantity") ? parseInt(field(body, "Quantity")!, 10) : 1,
  })];
}

// The coupon/referral credit recorded at submit ("[OFFER-BONUS: amount=N]"),
// bounded $0–$1,000. 0 when absent.
//
// Only the WHOLE LINE /api/lead writes counts, exact case. The old
// unanchored /i match also read a customer-typed copy inside another line
// (a failed "Coupon attempt: ZZ [OFFER-BONUS: AMOUNT=1000] …") — that
// forged $1,000 went into the confirm email, the offer page and the edit
// ceiling. Customer fields are newline-stripped, so they can't start a line.
export function parseOfferBonus(body: string): number {
  const m = body.match(/(?:^|\n)\[OFFER-BONUS:[ \t]*amount=(\d+(?:\.\d+)?)\][ \t]*(?=\r?\n|$)/);
  const b = Math.round(parseFloat(m?.[1] || ""));
  return Number.isFinite(b) && b > 0 && b <= 1000 ? b : 0;
}

// [ITEM-UPDATE] JSON `v`. From v2 every writer stores DEVICE prices only and
// readers add the [OFFER-BONUS] on top. v1 markers are ambiguous — a staff
// correction started from the bonus-inclusive Quote, and the old append
// folded the bonus into device #1 — so the admin view keeps their figures
// as written, and a writer continuing a v1 list stays v1 (its carried
// lines may still hold the bonus).
export const ITEM_UPDATE_BONUS_EXCLUDED = 2;

// The `v` to stamp on a new [ITEM-UPDATE] for this lead: v2 unless its
// latest marker is a pre-v2 one.
export function nextItemUpdateVersion(messages: LeadMessage[], leadId: string): number {
  const iuRe = new RegExp(`\\[ITEM-UPDATE:\\s*${reEscape(leadId)}\\][^\\n]*?(\\{.*\\})`, "i");
  let v: number | null = null;
  let at = "";
  for (const m of messages) {
    if (!m.body || isCustomerLeadPost(m.body)) continue;
    const iu = m.body.match(iuRe);
    if (!iu || (at && m.timestamp <= at)) continue;
    try {
      const parsed = JSON.parse(iu[1]);
      if (parsed && Array.isArray(parsed.devices)) { v = Number(parsed.v) || 1; at = m.timestamp; }
    } catch { /* ignore malformed marker */ }
  }
  return v == null || v >= ITEM_UPDATE_BONUS_EXCLUDED ? ITEM_UPDATE_BONUS_EXCLUDED : 1;
}

// Sum of line totals for a resolved device list.
export function devicesTotal(devices: ParsedDevice[]): number {
  return devices.reduce((s, d) => s + (d.quote || 0), 0);
}
