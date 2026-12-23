// =========================================================================
// Not sure: a real person prices it (Messenger).
// =========================================================================
// Owner, 2026-12-23: "start having something if the bot is not sure, like on
// cracked phones, it makes it manual instead of spitting out quotes", and
// "make it sound more personal, like I'm not too sure on that one".
//
// The price list has one row for a cracked or broken device, whatever the
// damage is, and the owner had been answering those sellers himself. So in
// Messenger the bot gives no number for one. It says so in his voice, asks
// for the seller's number, and he hears right away, with the list's price
// beside the device as his starting point.
//
// Messenger only: the website's quote pages and its chat price as before.
// =========================================================================
import { resolveGoSpec, goQuote } from "../go/spec";

// Conditions the Messenger bot hands to the owner instead of pricing.
const BY_HAND = new Set(["broken"]);

// Tests set globalThis.__tccNotSureOff to price them the old way.
export function pricedByHand(condition: unknown): boolean {
  if ((globalThis as { __tccNotSureOff?: boolean }).__tccNotSureOff) return false;
  return BY_HAND.has(String(condition ?? "").trim().toLowerCase());
}

// What the seller reads: his voice, no number, one question.
// `damaged` = a cracked or broken device; otherwise the list has no price for
// the device at all.
export function notSureLine(label: string, damaged = false): string {
  return damaged
    ? `I'm not too sure on that one. With damage it depends on what's wrong, so a real person will look at your ${label} and get you a real number. What's the best number to text you?`
    : `I'm not too sure on that one, so a real person will price your ${label} and get you the most for it. What's the best number to text you?`;
}

// What the AI is told, so a question typed next gets no number either.
export function notSureNote(label: string): string {
  return `The seller's ${label} is CRACKED / BROKEN. In Messenger a real person prices those by hand: give no number, range or estimate for it, even if an earlier message showed one. If they ask about the price, say in first person that you're not too sure on that one and a real person will look at it and get them a real number. We are waiting on their phone number.`;
}

// The owner's text. The list's price is his starting point; the seller never sees it.
export function notSureOwnerText(spec: string, list: number | null, where = "The seller is waiting in Messenger."): string {
  return `🔧 Cracked / broken device needs your price: ${spec}${list != null ? ` (list price $${list})` : ""}. ${where}`;
}

export type ListPrice = { ok: boolean; label: string; specLine: string; cat: string; price: number | null };
// The list's own price for a spec, whatever pricedByHand says about it.
export async function listPrice(f: {
  model?: unknown; storage?: unknown; condition?: unknown; carrier?: unknown; opt?: unknown;
  processor?: unknown; memory?: unknown; extras?: unknown;
}): Promise<ListPrice> {
  const res = resolveGoSpec({
    model: f.model, storage: f.storage, condition: f.condition, carrier: f.carrier,
    opt: f.opt, processor: f.processor, memory: f.memory, extras: f.extras,
  });
  if (!res.ok) return { ok: false, label: "", specLine: "", cat: "", price: null };
  return { ok: true, label: res.spec.entry.label, specLine: res.spec.specLine, cat: res.spec.entry.cat, price: await goQuote(res.spec) };
}
