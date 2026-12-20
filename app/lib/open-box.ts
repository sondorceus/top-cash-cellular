// =========================================================================
// New, open box.
// =========================================================================
// A device that is out of its sealed box but was never used or activated: the
// factory film is still on it. It is not a used "Like New" device, and it is
// no longer factory sealed, so the price list has no row for it. A seller
// with one said "it's new" twice and sent pictures of it in its film; it was
// priced as a used Like New phone, far under what the owner then offered
// himself (2026-12-20).
//
// OPEN_BOX_UNDER_SEALED is the owner's rule for these:
//   null      a real person prices them by hand, the bot gives no number
//   a number  a phone is offered its sealed price less that many dollars
// Anything that is not a phone is priced by hand either way.
// =========================================================================
import { resolveGoSpec, goQuote } from "../go/spec";

// The condition key the Messenger wizard carries for it. The price engine
// does not know it: every price for one goes through openBoxQuote.
export const OPEN_BOX = "nob";
export const OPEN_BOX_LABEL = "New, open box";
// How it is written in a spec line and a quote note, so it reads back as itself.
export const OPEN_BOX_WORDS = "new open box";

const OPEN_BOX_UNDER_SEALED: number | null = null;

// Tests set globalThis.__tccOpenBoxUnder to try both rules.
export function openBoxUnder(): number | null {
  const t = (globalThis as { __tccOpenBoxUnder?: number | null }).__tccOpenBoxUnder;
  return t === undefined ? OPEN_BOX_UNDER_SEALED : t;
}

// The offer for a new open-box device, worked from its sealed price.
export function openBoxOffer(sealed: number | null | undefined, isPhone: boolean): number | null {
  const under = openBoxUnder();
  if (sealed == null || under == null || !isPhone) return null;
  const offer = sealed - under;
  return offer > 0 ? offer : null;
}

export type OpenBoxQuote = {
  ok: boolean;            // the device and its options resolve
  label: string;          // "iPhone 15"
  specLine: string;       // "iPhone 15 128 new open box att"
  deviceType: string;
  storage: string;        // display, "128GB"
  secondaryKey: string;   // "Carrier"
  secondaryValue: string; // "AT&T"
  sealed: number | null;  // the sealed price, for the owner
  offer: number | null;   // what the bot may offer (null = priced by hand)
};

export async function openBoxQuote(f: {
  model?: unknown; storage?: unknown; carrier?: unknown; opt?: unknown;
  processor?: unknown; memory?: unknown; extras?: unknown;
}): Promise<OpenBoxQuote> {
  const res = resolveGoSpec({
    model: f.model, storage: f.storage, condition: "sealed", carrier: f.carrier,
    opt: f.opt, processor: f.processor, memory: f.memory, extras: f.extras,
  });
  if (!res.ok) return { ok: false, label: "", specLine: "", deviceType: "", storage: "", secondaryKey: "", secondaryValue: "", sealed: null, offer: null };
  const sealed = await goQuote(res.spec);
  return {
    ok: true,
    label: res.spec.entry.label,
    specLine: res.spec.specLine.replace(/\bsealed\b/, OPEN_BOX_WORDS),
    deviceType: res.spec.deviceType,
    storage: res.spec.display.storage,
    secondaryKey: res.spec.display.secondaryKey || "",
    secondaryValue: res.spec.display.secondaryValue || "",
    sealed,
    offer: openBoxOffer(sealed, res.spec.entry.cat === "phone"),
  };
}
