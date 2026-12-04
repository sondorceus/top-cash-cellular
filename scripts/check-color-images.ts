// COLOR PICTURES GATE: a phone's picture follows the color the seller picks, and the
// color still pays what it paid. Runs in `prebuild`.
//
//  1. Every model in app/data/color-images.ts has one picture for every color the site
//     asks about, the file is there, it is small, and all of them are the same size
//     (the page fades from one to the next, so a different size would jump).
//  2. A model or color without a picture gives null, which keeps today's picture.
//  3. The offer for "256 GB (Silver)" is the offer for "256 GB" plus what the color adds
//     (app/data/prices.ts), for every storage and carrier.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { COLOR_IMAGES, colorImage, colorImageByLabel } from "../app/data/color-images";
import { PRICE_TABLE, sealedColorAdd, sealedColorOptions } from "../app/data/prices";
import { quoteDeviceSync } from "../app/lib/quote-engine";
import type { PriceOverrides } from "../app/lib/quote";

const EMPTY: PriceOverrides = { priceTable: {}, carrierDeductions: {}, baseOverrides: {}, conditionAdj: {} };
const bad: string[] = [];
const ok = (c: unknown, msg: string) => { if (!c) bad.push(msg); };
const LABEL: Record<string, string> = { "1tb": "1 TB", "2tb": "2 TB" };
let pictures = 0, offers = 0;

for (const [id, m] of Object.entries(COLOR_IMAGES)) {
  const asked = new Set<string>();
  for (const storage of Object.keys(PRICE_TABLE[id] ?? {}))
    for (const [carrier, carrierLocked] of [["unlocked", false], ["att", false], ["tmobile", false], ["verizon", true], ["verizon", false], ["other", false]] as const) {
      const spec = { modelId: id, storage, condition: "sealed", carrier, carrierLocked };
      const label = LABEL[storage] ?? `${storage} GB`, plain = quoteDeviceSync({ ...spec, storage: label }, EMPTY);
      for (const c of sealedColorOptions(spec)) {
        asked.add(c.id);
        const q = quoteDeviceSync({ ...spec, storage: `${label} (${c.label})` }, EMPTY);
        ok(q.ok && plain.ok && q.offer === (plain.offer === null ? null : plain.offer + sealedColorAdd({ ...spec, color: c.id })), `${id} ${label} ${carrier} ${c.label}: ${JSON.stringify(q)} against ${JSON.stringify(plain)}`);
        ok(colorImageByLabel(m.label, `${label} (${c.label})`) === colorImage(id, c.id), `${id} ${c.label}: the order page shows another picture than the quote page`);
        offers++;
      }
    }
  ok(asked.size, `${id}: the site never asks its color`);
  ok([...asked].sort().join() === Object.keys(m.colors).sort().join(), `${id}: asks ${[...asked]}, pictures for ${Object.keys(m.colors)}`);
  const sizes = new Set<string>();
  for (const [color, src] of Object.entries(m.colors)) {
    const file = join(process.cwd(), "public", src);
    if (!existsSync(file)) { bad.push(`${id} ${color}: no file ${src}`); continue; }
    const b = readFileSync(file); pictures++;
    ok(b.toString("latin1", 8, 16) === "WEBPVP8X", `${src} is not a see-through webp`);
    sizes.add(`${b.readUIntLE(24, 3) + 1}x${b.readUIntLE(27, 3) + 1}`);
    ok(b.length < 40 * 1024, `${src} is over 40 KB`);
  }
  ok(sizes.size === 1, `${id}: pictures of different sizes, ${[...sizes]}`);
}
ok(colorImage("ip17pm", "orange") === null && colorImage("ip18pm", "green") === null && colorImage("ip18pm", null) === null && colorImage(undefined, "black") === null, "a missing picture must give null");
ok(colorImageByLabel("iPhone 18 Pro Max", "256 GB") === null && colorImageByLabel("iPhone 17 Pro Max", "256 GB (Silver)") === null && colorImageByLabel() === null, "a missing picture must give null by name");
if (bad.length) { console.error(`COLOR PICTURES: ${bad.length} problem(s)\n  ` + bad.slice(0, 20).join("\n  ")); process.exit(1); }
console.log(`Color pictures: ${pictures} pictures and ${offers} color offers checked, all fine.`);
