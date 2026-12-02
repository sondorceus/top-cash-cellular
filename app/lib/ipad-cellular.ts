// What Wi-Fi + Cellular adds to an iPad's Wi-Fi price. Used by the homepage
// funnel (app/page.tsx), /go (app/go/spec.ts) and the "up to" headlines
// (app/lib/advertised-up-to.ts), so the three can't drift apart.
//
// Default: x1.15 and then +$25. On the models below that came to $70-200 while
// the buyer's sheet adds $0-40 and ItsWorthMore $10-75, so they get flat
// dollars instead (owner 2026-12-02):
//   sealed   No funnel asks the carrier, and the sheet pays up to $100 less for a
//            new Verizon one, so this has to make money on a Verizon iPad too.
//            That's why the Airs go below their Wi-Fi price.
//   used     10% under what ItsWorthMore adds, like the rest of our used prices.
const FLAT: Record<string, { sealed: number; used: number }> = {
  ipadpro13m5: { sealed: 20, used: 27 },
  ipadpro11m5: { sealed: 20, used: 27 },
  ipadpro13m4: { sealed: 20, used: 27 },
  ipadpro11m4: { sealed: 20, used: 18 },
  ipadair13m4: { sealed: -30, used: 45 },
  ipadair11m4: { sealed: -30, used: 22 },
  ipadair13m3: { sealed: 20, used: 18 },
  ipadair11m3: { sealed: -15, used: 9 },
};

/** Multiply the Wi-Fi price by `mult`, round, then add `bonus`. */
export function cellularTerms(modelId: string | undefined, condition: string | undefined): { mult: number; bonus: number } {
  const flat = modelId ? FLAT[modelId] : undefined;
  return flat ? { mult: 1, bonus: condition === "sealed" ? flat.sealed : flat.used } : { mult: 1.15, bonus: 25 };
}
