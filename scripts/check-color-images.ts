// COLOR PICTURES GATE: a phone's picture follows the color the seller picks, and the
// color pays only what it paid before. Runs in `prebuild`.
//
//  1. Every model in app/data/color-images.ts goes by the site's own name for it, and
//     the site asks exactly its drawn colors, in every storage, carrier and condition.
//  2. Each picture is there, small, see-through, and all of a model's are one size (the
//     page fades from one to the next, so a different size would jump).
//  3. "256 GB (Blue Titanium)" pays what "256 GB" pays, plus what the color adds on a
//     sealed phone the buyer pays by color (SEALED_COLOR_ADDS), for every cell.
//  4. The order page finds the same picture by name as the quote page by id, and a
//     model or color without a picture gives null (the usual picture stays).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { COLOR_IMAGES, colorChoices, colorImage, colorImageByLabel } from "../app/data/color-images";
import { PRICE_TABLE, sealedColorAdd } from "../app/data/prices";
import { quoteDeviceSync } from "../app/lib/quote-engine";
import type { PriceOverrides } from "../app/lib/quote";

const EMPTY: PriceOverrides = { priceTable: {}, carrierDeductions: {}, baseOverrides: {}, conditionAdj: {} };
const bad: string[] = [];
const ok = (c: unknown, msg: string) => { if (!c) bad.push(msg); };
const LABEL: Record<string, string> = { "1tb": "1 TB", "2tb": "2 TB" };
const CARRIERS = [["unlocked", false], ["att", false], ["tmobile", false], ["verizon", true], ["verizon", false], ["other", false]] as const;
const PAGE = readFileSync(join(process.cwd(), "app/page.tsx"), "utf8");
let pictures = 0, offers = 0;

for (const [id, m] of Object.entries(COLOR_IMAGES)) {
  const named = [...PAGE.matchAll(new RegExp(`\\{ id: "${id}", label: "([^"]+)"`, "g"))].map((x) => x[1]);
  ok(named.length && named.every((n) => n === m.label), `${id}: the site calls it ${named.join(" / ") || "nothing"}, color-images says ${m.label}`);
  const drawn = m.colors.map((c) => c.id).sort().join();
  ok(new Set(m.colors.map((c) => c.label.toLowerCase())).size === m.colors.length, `${id}: two colors share a name`);
  for (const storage of Object.keys(PRICE_TABLE[id] ?? {}))
    for (const condition of Object.keys(PRICE_TABLE[id][storage]))
      for (const [carrier, carrierLocked] of CARRIERS) {
        const spec = { modelId: id, storage, condition, carrier, carrierLocked }, label = LABEL[storage] ?? `${storage} GB`;
        const asked = colorChoices(spec);
        ok(asked.map((c) => c.id).sort().join() === drawn, `${id} ${label} ${condition} ${carrier}: asks ${asked.map((c) => c.id)}, drawn ${drawn}`);
        const plain = quoteDeviceSync({ ...spec, storage: label }, EMPTY);
        for (const c of asked) {
          const q = quoteDeviceSync({ ...spec, storage: `${label} (${c.label})` }, EMPTY);
          const want = plain.offer === null ? null : plain.offer + sealedColorAdd({ ...spec, color: c.id });
          ok(q.ok === plain.ok && q.offer === want && !!q.manualReview === !!plain.manualReview, `${id} ${label} ${condition} ${carrier} ${c.label}: ${JSON.stringify(q)} against ${JSON.stringify(plain)}`);
          ok(colorImageByLabel(m.label, `${label} (${c.label})`) === colorImage(id, c.id) && colorImage(id, c.id), `${id} ${c.label}: the order page shows another picture than the quote page`);
          offers++;
        }
      }
  ok(Object.keys(PRICE_TABLE[id] ?? {}).length, `${id}: no prices, so the site never asks its color`);
  const sizes = new Set<string>();
  for (const { id: color, src } of m.colors) {
    const file = join(process.cwd(), "public", src);
    if (!existsSync(file)) { bad.push(`${id} ${color}: no file ${src}`); continue; }
    const b = readFileSync(file); pictures++;
    ok(b.toString("latin1", 8, 16) === "WEBPVP8X", `${src} is not a see-through webp`);
    sizes.add(`${b.readUIntLE(24, 3) + 1}x${b.readUIntLE(27, 3) + 1}`);
    ok(b.length < 40 * 1024, `${src} is over 40 KB`);
  }
  ok(sizes.size === 1, `${id}: pictures of different sizes, ${[...sizes]}`);
}
// A model we didn't draw asks nothing new (its sealed colors, where they pay, aside).
ok(colorChoices({ modelId: "ip18p", storage: "256", condition: "good", carrier: "unlocked" }).length === 0 && colorChoices({ modelId: "gs24u", storage: "256", condition: "sealed", carrier: "att" }).length === 0, "a model that isn't drawn must not ask its color");
ok(colorImage("ip17pm", "green") === null && colorImage("ip18p", "black") === null && colorImage("ip18pm", null) === null && colorImage(undefined, "black") === null, "a missing picture must give null");
ok(colorImageByLabel("iPhone 18 Pro Max", "256 GB") === null && colorImageByLabel("iPhone 18 Pro", "256 GB (Silver)") === null && colorImageByLabel("iPhone 15 Pro", "256 GB (Ultramarine)") === null && colorImageByLabel() === null, "a missing picture must give null by name");
if (bad.length) { console.error(`COLOR PICTURES: ${bad.length} problem(s)\n  ` + bad.slice(0, 20).join("\n  ")); process.exit(1); }
console.log(`Color pictures: ${Object.keys(COLOR_IMAGES).length} phones, ${pictures} pictures and ${offers} color offers checked, all fine.`);
