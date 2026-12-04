// SEARCH GATE: the ways sellers type a name find the phone. Runs in `prebuild`.
// It uses the real names (app/data/sku-labels.json), so a renamed model shows up here.
//
//  1. Each search below lists the wanted phone first (or finds nothing, where we don't buy it).
//  2. What the exact text finds is still found, in the same order, for every start and
//     every word of every name. The looser steps may only fill an empty list.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { plain, searchCatalog } from "../app/lib/catalog-search";

const SKU: Record<string, string> = JSON.parse(readFileSync(join(__dirname, "../app/data/sku-labels.json"), "utf8"));
const TYPES: [RegExp, string][] = [[/^(ip\d|ipduo)/, "iphone"], [/^(gs\d|gz|gnote)/, "android"], [/^px/, "pixel"], [/^ipad/, "ipad"], [/^mb[ap]/, "macbook"], [/^(imac|mac)/, "apple_desktop"], [/^ps\d/, "sony"], [/^nsw/, "nintendo"], [/^aw/, "applewatch"], [/^pw/, "pixelwatch"], [/^sgw/, "samsungwatch"], [/^mq/, "meta_vr"], [/^avp/, "apple_vr"], [/^dji/, "dji"], [/^g/, "garmin"]];
// The site lists the newest first; the file is by id.
const items = Object.entries(SKU).map(([id, label]) => ({ label, deviceType: TYPES.find(([r]) => r.test(id))?.[1] ?? null }));
items.push({ label: "Galaxy Tab S8+", deviceType: "samsung_tab" }, { label: "Galaxy Tab S9+", deviceType: "samsung_tab" }, { label: "Galaxy Tab S9 FE+", deviceType: "samsung_tab" }, { label: "Surface Pro 7+", deviceType: "surface" });

const bad: string[] = [];
let n = 0;
const WANT: Record<string, string | null> = {
  "Galaxy S24 Plus": "Galaxy S24+", "s24 plus": "Galaxy S24+", "S25 Plus": "Galaxy S25+", "s24plus": "Galaxy S24+", "s24+": "Galaxy S24+", "s24 +": "Galaxy S24+", "Samsung S26 Plus": "Galaxy S26+", "s24 pl": "Galaxy S24+",
  "note 10 plus": "Galaxy Note 10+", "tab s9 plus": "Galaxy Tab S9+", "tab s9 fe plus": "Galaxy Tab S9 FE+", "surface pro 7 plus": "Surface Pro 7+",
  "samsung s24": "Galaxy S24", "samsung galaxy s24 ultra": "Galaxy S24 Ultra", "s24ultra": "Galaxy S24 Ultra", "samsung z flip 6": "Galaxy Z Flip 6", "galaxy fold 7": "Galaxy Z Fold 7", "zfold7": "Galaxy Z Fold 7",
  "google pixel 9 pro": "Pixel 9 Pro", "iphone16": "iPhone 16", "iphone 16+": "iPhone 16 Plus", "iphone 16 promax": "iPhone 16 Pro Max", "i phone 16 pro": "iPhone 16 Pro", "apple iphone 15": "iPhone 15", "iphone 17 pro max 256": "iPhone 17 Pro Max", "iphone 15 pro 128gb unlocked": "iPhone 15 Pro",
  "ps5": "PlayStation 5", "sony ps5 pro": "PlayStation 5 Pro", "macbook air m2": 'MacBook Air 13" M2 (2022)',
  "iphone 8": null, "samsung s8": null, "galaxy s9": null, "zzz": null, "nokia": null,
};
for (const [q, want] of Object.entries(WANT)) {
  const got = searchCatalog(items, q)[0]?.label ?? null; n++;
  if (got !== want) bad.push(`"${q}" shows ${got ?? "nothing"} first, not ${want ?? "nothing"}`);
}

const typed = new Set<string>();
for (const { label } of items) {
  for (let k = 2; k <= label.length; k++) typed.add(label.slice(0, k));
  const w = label.split(" ");
  for (let a = 0; a < w.length; a++) for (let b = a + 1; b <= w.length; b++) if (w.slice(a, b).join(" ").length >= 2) typed.add(w.slice(a, b).join(" "));
}
for (const t of typed) {
  const q = t.toLowerCase().trim(); if (q.length < 2) continue;
  const was = items.filter((i) => i.label.toLowerCase().includes(q)), now = searchCatalog(items, t); n++;
  const exact = (l: string) => plain(l) === plain(q);
  const order = [...was.filter((i) => exact(i.label)), ...was.filter((i) => !exact(i.label))];
  const kept = now.filter((i) => was.includes(i));
  if (kept.length !== order.length || kept.some((i, k) => i !== order[k])) bad.push(`"${t}" lost or moved a result`);
  if (!/\+|plus/i.test(t) && was.length && now.length !== was.length && !/p(l(us?)?)?$/i.test(t)) bad.push(`"${t}" shows ${now.length}, was ${was.length}`);
}

if (bad.length) { console.error(`SEARCH: ${bad.length} problems\n  ${bad.slice(0, 25).join("\n  ")}`); process.exit(1); }
console.log(`Search: ${n} searches checked, all fine.`);
