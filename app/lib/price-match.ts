import { isGalaxyPhone } from "./galaxy";

// What the Best Price Guarantee leaves out, by device name. They sit so far
// under their buyer's price that another shop often pays more than we can sell
// them for: MacBooks (owner 2026-12-02), iPhone 16s (2026-12-03), and since the
// used offers went to Atlas (2026-12-04) the Duo, every iPhone up to the 17 and
// Galaxy phones.
// The 18s still pay about what ItsWorthMore does, so they stay in.
// /best-price-guarantee and the homepage comparison say so in words.
export const NO_PRICE_MATCH = "iPhone 17 and older, iPhone Duo, Galaxy phones and MacBooks";
export const noPriceMatch = (model: string | null | undefined) =>
  isGalaxyPhone(model) || /macbook|iphone (?:duo|air|se|x|[6-9]\b|1[0-7])/i.test(model ?? "");
