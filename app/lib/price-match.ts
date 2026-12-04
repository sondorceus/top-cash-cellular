// What the Best Price Guarantee leaves out, by device name. Both sit so far
// under their buyer's price that another shop often pays more than we can sell
// them for: MacBooks (owner 2026-12-02), iPhone 16 series (owner 2026-12-03).
// /best-price-guarantee and the homepage comparison say so in words.
export const NO_PRICE_MATCH = "MacBooks and iPhone 16 models";
export const noPriceMatch = (model: string | null | undefined) => /macbook|iphone 16/i.test(model ?? "");
