import { isGalaxyPhone } from "./galaxy";

// What the Best Price Guarantee leaves out, by device name. They sit so far
// under their buyer's price that another shop often pays more than we can sell
// them for: MacBooks (owner 2026-12-02), iPhone 16s (2026-12-03), and since the
// used offers went to Atlas (2026-12-04) the Duo, every iPhone up to the 17 and
// Galaxy phones.
// Factory-sealed 18s, Pixels, iPads and watches are out too (owner 2026-12-04): new
// ones pay so close to the buyer's price that beating another offer by $25 could take
// most of what is left. Used 18s, Pixels, iPads and watches stay in.
// /best-price-guarantee and the homepage comparison say so in words.
export const NO_MATCH_ANY = "iPhone 17 and older, iPhone Duo, Galaxy phones and MacBooks";
export const NO_MATCH_SEALED = "factory-sealed iPhone 18s, Pixels, iPads and watches";
export const NO_PRICE_MATCH = `iPhone 17 and older, iPhone Duo, Galaxy phones, MacBooks, and ${NO_MATCH_SEALED}`;
// Garmins go by their own names, without "watch".
const SEALED_OUT = /iphone|pixel|ipad|watch|garmin|approach|descent|enduro|epix|fenix|forerunner|instinct|lily|marq|quatix|venu|vivoactive/i;
/** `condition` is the id or the words on the order: "sealed", "Sealed / Unopened". */
export const noPriceMatch = (model: string | null | undefined, condition: string | null | undefined) =>
  isGalaxyPhone(model) || /macbook|iphone (?:duo|air|se|x|[6-9]\b|1[0-7])/i.test(model ?? "") ||
  (/sealed/i.test(condition ?? "") && SEALED_OUT.test(model ?? ""));
