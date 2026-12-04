// What Wi-Fi + Cellular adds to an iPad's Wi-Fi price. Used by the homepage
// funnel (app/page.tsx), /go (app/go/spec.ts) and the "up to" headlines
// (app/lib/advertised-up-to.ts), so the three can't drift apart.
//
// Default: x1.15 and then +$25. On the models below that came to far more than the
// buyer's sheet or ItsWorthMore add, so they get flat dollars instead.

// Sealed, by size: written by scripts/sealed-offers.mjs (sealedIpads). No funnel asks
// the carrier and the sheet pays up to $140 less for a new Verizon one, so a cellular
// iPad goes by the lower of the two. That's why it is mostly under the Wi-Fi price.
const SEALED: Record<string, Record<string, number>> = {
  ipadpro13m5: { "256": -50, "512": -60, "1tb": -35, "2tb": -30 },
  ipadpro11m5: { "256": -30, "512": -30, "1tb": -30, "2tb": -30 },
  ipadpro13m4: { "256": 10, "512": -10, "1tb": -10, "2tb": -10 },
  ipadpro11m4: { "256": 0, "512": 0, "1tb": 0, "2tb": 0 },
  ipadair13m4: { "128": -100, "256": -100, "512": -100, "1tb": -90 },
  ipadair11m4: { "128": -90, "256": -100, "512": -100, "1tb": -100 },
  ipadair13m3: { "128": -40, "256": -50, "512": -50, "1tb": -45 },
  ipadair11m3: { "128": -62, "256": -45, "512": -80, "1tb": -85 },
  ipad11: { "128": -30, "256": -30, "512": -20 },
  ipadmini7: { "128": -10, "256": -30, "512": -5 },
};
// Used: 10% under what ItsWorthMore adds, like the rest of our used prices (2026-12-02).
const USED: Record<string, number> = {
  ipadpro13m5: 27,
  ipadpro11m5: 27,
  ipadpro13m4: 27,
  ipadpro11m4: 18,
  ipadair13m4: 45,
  ipadair11m4: 22,
  ipadair13m3: 18,
  ipadair11m3: 9,
};

/** Multiply the Wi-Fi price by `mult`, round, then add `bonus`. No storage = the best size. */
export function cellularTerms(modelId: string | undefined, condition: string | undefined, storage?: string): { mult: number; bonus: number } {
  const sealed = condition === "sealed" && modelId ? SEALED[modelId] : undefined;
  if (sealed) return { mult: 1, bonus: sealed[storage ?? ""] ?? Math.max(...Object.values(sealed)) };
  const used = modelId ? USED[modelId] : undefined;
  return used != null ? { mult: 1, bonus: used } : { mult: 1.15, bonus: 25 };
}
