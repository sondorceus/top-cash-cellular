// What a trade stands at NOW, read from the markers posted after the lead:
// the agreed price and whether it was cancelled. The lead body never changes,
// so a page that printed its Quote: line kept showing the price from before
// the negotiation, and a cancelled trade as still open. 2026-12-02.

import { isCustomerLeadPost, parseOfferBonus, field } from "./lead-devices";
import { parseTotalPayoutLine } from "./lead-money";
import { parseDollarQuote, formatDollars } from "./sequence-eligibility";

type Msg = { body?: string; timestamp: string };

export type Negotiation = {
  counter?: { offer: number; at: string };
  response?: { accepted: boolean; at: string };
  adjusted?: { amount: number; at: string };
};

// The number both sides last settled on, or undefined when nothing changed it.
// An accept only counts for the LATEST counter-offer (posted at or after that
// mint), and a staff adjustment replaces it when it is the newer of the two.
export function agreement(n: Negotiation | undefined): { amount: number; at: string; kind: "counter" | "adjusted" } | undefined {
  if (!n) return undefined;
  const accepted = n.counter && n.response?.accepted && n.response.at >= n.counter.at
    ? { amount: n.counter.offer, at: n.response.at, kind: "counter" as const }
    : undefined;
  if (n.adjusted && (!accepted || n.adjusted.at > accepted.at)) return { ...n.adjusted, kind: "adjusted" };
  return accepted;
}

// One [ITEM-UPDATE]: the order's device list was changed. `total` is the
// device prices alone; the coupon / referral bonus sits on top.
export type ItemEdit = { total: number; at: string; staff: boolean };

export function parseItemEdit(json: string, at: string): ItemEdit | null {
  try {
    const j = JSON.parse(json) as { devices?: Array<{ quote?: unknown }>; total?: unknown; source?: unknown };
    if (!Array.isArray(j.devices)) return null;
    const total = Number.isFinite(Number(j.total)) ? Number(j.total) : j.devices.reduce((s, d) => s + (Number(d?.quote) || 0), 0);
    return { total, at, staff: j.source === "admin" };
  } catch { return null; }
}

// The price in the lead body itself, bonus included. 0 = none was given.
export const submittedPrice = (body: string): number =>
  parseTotalPayoutLine(body) || parseDollarQuote(field(body, "Quote") || "") || parseDollarQuote(field(body, "Offer") || "");

// What the trade is worth now. undefined = waiting for a hand quote.
// The admin feed, GET /api/offer/[leadId], /track, /account and the customer
// messages all use this, so they can't disagree.
//
// With no agreement: the newest edit's total, else the submitted price.
// With one, an edit made AFTER it moves the agreed price:
//   - staff changed the device total: that is the new price. The same total
//     (an IMEI or a storage fix) leaves the agreed price alone.
//   - the seller added to the order: agreed price + what was added.
//   - the seller took something out or down: the list price of what is left,
//     never more than was agreed.
export function currentPrice({ submitted, bonus, edits, deal }: { submitted: number; bonus: number; edits: ItemEdit[]; deal?: Negotiation }): number | undefined {
  const listed = (total: number) => (total > 0 ? total + bonus : undefined);
  const sorted = [...edits].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const agreed = agreement(deal);
  if (!agreed) return sorted.length ? listed(sorted[sorted.length - 1].total) : submitted || undefined;

  const before = sorted.filter((e) => e.at <= agreed.at);
  let list = before.length ? before[before.length - 1].total : Math.max(0, submitted - bonus);
  let base: { price: number | undefined; list: number } = { price: agreed.amount, list };
  let price = base.price;
  for (const e of sorted.slice(before.length)) {
    if (e.total === list) continue;
    list = e.total;
    const now = listed(list);
    if (e.staff) { price = now; base = { price, list }; }
    else if (now == null || base.price == null) price = now;
    else price = list >= base.list ? base.price + (list - base.list) : Math.min(base.price, now);
  }
  return price;
}

const dollars = (s: string) => Math.round(parseFloat(s.replace(/,/g, "")));

export type TradeState = {
  // The customer's price (currentPrice) as one clean figure. "Custom quote"
  // while there is none, "$0" for free recycling. Never the raw Quote: line, which can
  // carry staff notes ("(clamped from $900)", "TBD (custom) — submitted $0").
  priceOf: (leadId: string, body: string) => string;
  isCancelled: (leadId: string) => boolean;
};

// One pass over the feed; callers then ask per lead.
export function readTradeState(messages: Msg[]): TradeState {
  const deals = new Map<string, Negotiation>();
  const edits = new Map<string, ItemEdit[]>();
  const deletedAt = new Map<string, string>();
  const restoredAt = new Map<string, string>();
  const deal = (id: string) => { const d = deals.get(id) ?? {}; deals.set(id, d); return d; };
  const newest = (map: Map<string, string>, id: string, at: string) => { if (at > (map.get(id) ?? "")) map.set(id, at); };

  for (const m of messages) {
    if (!m.body || isCustomerLeadPost(m.body)) continue;
    const b = m.body, at = m.timestamp;
    const co = b.match(/\[COUNTER-OFFER:\s*([\w-]+)\][^\n]*?offer=\$?([\d,]+(?:\.\d+)?)/i);
    if (co) { const d = deal(co[1]); if (at > (d.counter?.at ?? "")) d.counter = { offer: dollars(co[2]), at }; }
    const cr = b.match(/\[COUNTER-RESPONSE:\s*([\w-]+)\][^\n]*?response=(accept|decline)/i);
    if (cr) { const d = deal(cr[1]); if (at > (d.response?.at ?? "")) d.response = { accepted: cr[2].toLowerCase() === "accept", at }; }
    const qa = b.match(/\[QUOTE ADJUSTED:\s*\$?([\d,]+(?:\.\d+)?)\]\s*\[LEAD:\s*([\w-]+)\]/i);
    if (qa) { const d = deal(qa[2]); if (at > (d.adjusted?.at ?? "")) d.adjusted = { amount: dollars(qa[1]), at }; }
    const iu = b.match(/\[ITEM-UPDATE:\s*([\w-]+)\][^\n]*?(\{.*\})/i);
    const edit = iu && parseItemEdit(iu[2], at);
    if (iu && edit) edits.set(iu[1], [...(edits.get(iu[1]) ?? []), edit]);
    const del = b.match(/\[DELETED-LEAD:\s*([\w-]+)\]/i);
    if (del) newest(deletedAt, del[1], at);
    const res = b.match(/\[RESTORED-LEAD:\s*([\w-]+)\]/i);
    if (res) newest(restoredAt, res[1], at);
  }

  return {
    priceOf: (leadId, body) => {
      const n = currentPrice({ submitted: submittedPrice(body), bonus: parseOfferBonus(body), edits: edits.get(leadId) ?? [], deal: deals.get(leadId) });
      if (n != null) return formatDollars(n);
      return /^yes/i.test(field(body, "Recycle-only") || "") ? "$0" : "Custom quote";
    },
    isCancelled: (leadId) => {
      const d = deletedAt.get(leadId);
      return !!d && d > (restoredAt.get(leadId) ?? "");
    },
  };
}
