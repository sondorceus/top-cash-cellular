// Phones with a folding screen. Replacing the inner display costs so much that
// the owner prices those by hand every time (2026-12-04), so a broken foldable
// gets an automatic offer only when the seller says the damage is on the outer
// display, or on neither display. No answer counts as a hand quote.
//
// The answer travels inside the condition text — "Broken (inner display)" — the
// way a sealed phone's color travels in the storage text, so the cart, the lead,
// the emails, the offer page and every server price check see it.

export type BrokenDisplay = "outer" | "inner" | "both" | "none";

const DISPLAY_TEXT: Record<BrokenDisplay, string> = {
  outer: "outer display",
  inner: "inner display",
  both: "both displays",
  none: "displays OK",
};

// A model id ("gzfold7") or a name ("Galaxy Z Fold 7"). Names too, because some
// foldables have no price row (Pixel 10 Pro Fold). Phones only: not the
// ThinkPad X1 Fold, a JBL Flip or a ROG Zephyrus Duo.
const FOLDABLE = /^gz(?:flip|fold|trifold)|^px\w*fold$|^ipduo$|\b(?:z|galaxy|samsung) ?(?:flip|fold|trifold)(?![a-z])|\bpixel (?:\w+ )*fold(?![a-z])|\biphone duo\b|\b(?:razr|oneplus open)\b/i;
export const isFoldable = (model: unknown): boolean => typeof model === "string" && FOLDABLE.test(model.trim().replace(/\s+/g, " "));
// Opens like a flip phone: its outer screen is the small cover display.
export const isFlip = (model: unknown): boolean => isFoldable(model) && /flip|razr/i.test(String(model));

/** Is this condition id or label the broken tier? */
const isBroken = (condition: unknown): boolean => /brok|crack|damag|dead|not working|parts/i.test(String(condition ?? ""));

/** The choices every funnel shows, worded for a flip phone or a fold. */
export const displayChoices = (model: unknown): { id: BrokenDisplay; title: string; sub: string }[] => {
  const flip = isFlip(model);
  return [
    { id: "outer", title: flip ? "Outer (cover) display" : "Outer display", sub: flip ? "The small screen on the outside, when the phone is closed." : "The screen on the outside, when the phone is closed." },
    { id: "inner", title: flip ? "Inner (folding) display" : "Inner display", sub: "The big folding screen, when the phone is open." },
    { id: "both", title: "Both displays", sub: "Both screens are cracked or not working." },
    { id: "none", title: "Neither display", sub: "Both screens are fine. The damage is on the back, the frame or inside." },
  ];
};

/** "Broken" + "inner" → "Broken (inner display)". */
export const withBrokenDisplay = (condition: string, display: BrokenDisplay | null | undefined): string =>
  display ? `${condition} (${DISPLAY_TEXT[display]})` : condition;

/**
 * The answer inside a condition text, ours or typed ("cracked inner screen").
 * Typed text that names both screens reads as both, even "outer cracked, inner
 * fine": better a hand quote than a price on a broken inner display.
 */
export function brokenDisplayFromText(condition: unknown): BrokenDisplay | null {
  const t = String(condition ?? "").toLowerCase();
  if (t.includes(`(${DISPLAY_TEXT.none.toLowerCase()})`)) return "none";
  const inner = /\b(?:inner|inside|internal|folding|main)\b/.test(t);
  const outer = /\b(?:outer|outside|external|cover)\b/.test(t);
  if (/\bboth\b/.test(t) || (inner && outer)) return "both";
  if (inner) return "inner";
  if (outer) return "outer";
  return /\bback (?:glass )?only\b|\bonly (?:the )?back\b/.test(t) ? "none" : null;
}

/** A broken foldable, whichever display it is. */
export const isBrokenFoldable = (model: unknown, condition: unknown): boolean => isFoldable(model) && isBroken(condition);

/**
 * True when a foldable may not get an automatic price: an inner or both-displays
 * break whatever grade was picked, a broken one without an answer, and every
 * broken iPhone Duo (no buyer price for those yet).
 */
export function foldableHandQuote(model: unknown, condition: unknown, display: BrokenDisplay | null = brokenDisplayFromText(condition)): boolean {
  if (!isFoldable(model)) return false;
  if (display === "inner" || display === "both") return true;
  return isBroken(condition) && (!display || /duo/i.test(String(model)));
}
