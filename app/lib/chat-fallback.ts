// The bot's backup replies, used when the AI is unavailable (a dead key,
// no credit: 2026-12-26 the credit ran out and Messenger sellers got these).
// Moved out of app/api/chat/route.ts so they can be tested on their own.
import { saysFarFromAustin } from "./far-area";

// Canned replies for when the model is unavailable, split into the answer,
// the spec question and the number ask so the fallback can respect what the
// thread already has (below). Area-aware where it matters: an out-of-area
// visitor is never offered an Austin meetup.
// `generic`: the greeting or the catch-all, which ask what they have.
export type Canned = { a: string; s: string; n: string; generic?: boolean };
export function smartReply(message: string, area = "unknown"): Canned {
  const m = message.toLowerCase();
  const far = area === "tx" || area === "us";
  const ASK = "drop your number and we'll text you a real offer.";
  const ASK_TOO = "drop your number too and we'll text you the offer.";
  // Whole words only: "thing" read as "hi" and "you" as "yo", so a seller
  // mid-chat got "welcome to top cash. what have you got to sell?" three
  // times (2026-12-26).
  if (saysFarFromAustin(message)) return { a: "no problem, we buy by mail too: we send a free prepaid FedEx label and pay you the day it lands. you can get your quote and the label at topcashcellular.com/go.", s: "", n: "drop your number and we'll text you the label." };
  if (m.match(/\b(?:\d+|few|couple|several|multiple|bunch)\s+(?:iphones?|phones?|devices?|galaxys?|samsungs?|pixels?)\b/)) return { a: "nice.", s: "list what you've got (model, storage, condition for each).", n: "drop your number and we'll text you a real offer for the lot." };
  // "Can't erase the content." with the AI down (2026-12-27): they don't have to.
  if (m.match(/\b(?:erase|wipe|reset|factory reset|borrar|restablecer|formatear)\b/) && !m.match(/\balready\b|\bya\s+(?:lo|la)\b/)) return { a: "you don't have to erase it first — we wipe it together when we meet, or when it lands if you ship it. just have the password of the Apple ID or Google account on it handy so the lock can come off.", s: "", n: "" };
  if (m.match(/financ|payment plan|still owe|owe money|carrier lock|locked to|need cash/)) return { a: "we buy financed and carrier-locked phones all the time — the offer just prices that in, and you get paid the same day.", s: "list what you've got (model, storage, condition).", n: ASK };
  if (m.match(/price|worth|how much|value|quote|sell.*for/)) return { a: "", s: "tell us the model, storage and condition.", n: "drop your number and we'll text you the real offer." };
  if (m.match(/\b(?:iphone|apple)/)) return { a: "we buy iPhones — 11 and newer price instantly, older ones we quote by hand.", s: "which one have you got?", n: ASK_TOO };
  if (m.match(/\b(?:samsung|galaxy|android)/)) return { a: "we buy Galaxy S20 and newer, plus the Z Fold and Z Flip.", s: "which one have you got?", n: ASK_TOO };
  if (m.match(/\b(?:macbook|mac|laptop)s?\b/)) return { a: "we buy MacBooks — Air and Pro, M1 and newer.", s: "which one have you got?", n: ASK_TOO };
  if (m.match(/\b(?:ps[45]|playstation|xbox|switch|console|game)/)) return { a: "we buy PS4, PS5, Xbox One, Xbox Series S/X and Switch.", s: "which one have you got?", n: ASK_TOO };
  if (m.match(/\b(?:pay|paid|cashapp|cash app|zelle|btc|bitcoin|cash|money)\b/)) return { a: `we pay cash, Cash App, Zelle or BTC — your pick. ${far ? "shipped devices get paid the day we inspect them." : "local austin handoffs get paid on the spot."}`, s: "tell us what you've got.", n: ASK };
  if (m.match(/\b(?:broken|crack|damage|screen)/)) return { a: "we buy cracked and water-damaged too — the number is lower than a clean one, but we still buy it.", s: "tell us what's wrong with it.", n: ASK };
  // "one box, one label" (2026-09-30): a two-phone seller was promised a
  // second label that never needed to exist.
  if (m.match(/\b(?:how|works?|process|steps?)\b/)) return { a: far ? "three steps: you get a real number, we send you a free prepaid FedEx label, then we check it and pay you the day it lands. selling a few? they all go in one box on that one label." : "three steps: you get a real number, we meet in the austin area or send you a free shipping label, then we check it and pay you. local handoffs run about 15 minutes, and several devices can ship in one box on one label.", s: "tell us what you've got.", n: "drop your number to start." };
  if (m.match(/\b(?:where|location|store|address|visit|come in|walk.?in|austin|meet|pickup)\b/)) {
    if (area === "intl") return { a: "we're online-first and only buy inside the US — our free prepaid label ships within the US.", s: "", n: "" };
    return { a: far ? "we're online-first — no walk-in store. from where you are, the easy way is a free prepaid FedEx label, and we pay the day it lands." : "we're online-first — no walk-in store. we meet at a public spot in the austin area and pay on the spot, or we send a free prepaid label, whichever is easier.", s: "", n: "drop your number and we'll set it up by text." };
  }
  if (m.match(/\b(?:ship|shipping|mail|send)\b/)) return { a: "yes — we send a free prepaid FedEx label, and several devices can go in one box on that one label. pack it, drop it off, and we pay the same day we inspect it.", s: "tell us what you've got.", n: "drop your number to get started." };
  if (m.match(/\b(?:human|person|talk|call.?back|text.*back|representative|agent|someone)\b/)) return { a: "sure.", s: "", n: "drop your name and the best number or email and our team will text you back." };
  if (m.match(/\b(?:hi|hey|hello|sup|yo|what'?s up)\b/)) return { a: "welcome to top cash.", s: "what have you got to sell?", n: "", generic: true };
  if (m.match(/\b(?:thank|thanks|thx|appreciate)/)) return { a: "anytime.", s: "whenever you're ready, just tell us what you've got.", n: "" };
  if (m.match(/\b(?:bye|later|done|gtg)\b/)) return { a: "anytime.", s: "when you're ready, tell us what you've got or email support@topcashcellular.com.", n: "" };
  return { a: "we can help with pricing, how the buyback works, payment, or what we buy.", s: "tell us what you've got — model, storage, condition.", n: ASK, generic: true };
}

// What the thread already has, so a canned reply doesn't ignore it.
export type FallbackCtx = { contactOnFile: boolean; numberCooldown: boolean; quotes: string[]; lot: boolean; area: string };

// Picks the right canned reply when Anthropic is unavailable. On the first
// turn of a human handoff we open with the warm concierge greeting; after
// that we defer to the keyword matcher — but never re-ask specs that are
// already priced (the quotes on the table are recapped instead), never ask
// for a number that is on file or was asked for last turn (the owner's
// never-twice rule), and never offer a meetup out of area. A dead API key
// used to loop "tell us model, storage, condition — drop your number" on
// every turn of a seller who had already done both.
export function fallbackReply(message: string, isHumanHandoff: boolean, historyLen: number, ctx?: FallbackCtx, photo = false): string {
  if (photo) {
    // AI unavailable on a photo turn — the photo is stored and surfaced to
    // the team either way, so say that plainly and keep the thread moving.
    return ctx?.quotes.length
      ? "got the photo — our team will take a look."
      : "got the photo — our team will take a look. what model is it, and how much storage?";
  }
  if (isHumanHandoff && historyLen <= 1) {
    return "This is Theot from the Top Cash team. I'll get this to a real person for you. To start — what device are you selling, and what condition is it in?";
  }
  const c = smartReply(message, ctx?.area);
  // Well into a chat, the greeting or the catch-all would ask again what
  // they have, after they've said it (2026-12-26: "Why do y'all keep
  // asking me the same thing"). A real person picks it up instead.
  if (c.generic && historyLen >= 4) {
    const ask = ctx?.contactOnFile || ctx?.numberCooldown ? "" : "drop your number if you'd rather get a text.";
    return ["sorry about the wait — a real person on our team will read this and get back to you here soon.", ask].filter(Boolean).join(" ");
  }
  // Only fresh quotes reach here. On a single-phone thread a second quote is
  // a correction of the first, so only the newest is repeated.
  const quotes = ctx?.quotes || [];
  const spec = !quotes.length ? c.s
    : ctx?.lot ? `so far: ${quotes.join(" + ")} — each holds 14 days from when we quoted it.`
      : `your latest quote: ${quotes[quotes.length - 1]} — it holds 14 days from when we quoted it.`;
  const ask = !c.n ? "" : ctx?.contactOnFile ? "our team has your details and will text you." : ctx?.numberCooldown ? "" : c.n;
  return [c.a, spec, ask].filter(Boolean).join(" ") || "tell us what you've got.";
}
