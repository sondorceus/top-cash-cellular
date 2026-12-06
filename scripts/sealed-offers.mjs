// WHAT WE PAY FOR A FACTORY-SEALED DEVICE: the buyer's price less ROOM. The one
// place the amounts live. check-buyer-sheet.mjs (rules 5, 7, 13) holds the site to them.
//
//   node scripts/sealed-offers.mjs           every sealed offer and what it leaves
//   node scripts/sealed-offers.mjs --write   put them in app/data/prices.ts and app/lib/ipad-cellular.ts
//   then: npx tsx scripts/regen-up-to.ts --write, node scripts/check-buyer-sheet.mjs
//
// Owner, 2026-12-04:
//  - "make sure that logic goes for all the new devices so we can win market
//    share": $90 under the 2026-11-25 sheet at $500 and up, $80 from $200 to $499.
//    The sheet pays the owner about $50 less than it says. Under $200: as it was.
//  - the Duo $170 under, "leave maybe extra 80 dollar room on duo prices drop fast".
//    It replaced the $1100 limit on locked ones.
//  - new unlocked 16s go by Atlas, which pays $10 under its sheet: $70 / $80 under.
//  - opened phones do NOT hold these down any more. They lose money at this price,
//    so the quote page says an opened one gets a new quote.
//  - the same $90 / $80 for new Galaxys, Pixels, iPads and Watch Ultras, and only
//    where it raises the offer ("before" in buyer-sheet-data.mjs is the floor).
//    MacBooks keep their own bigger room.
// T-Mobile iPhones: he unlocks them for $100, so more than AT&T where the better of
// unlocking it and selling it locked still leaves NEED. Small carriers stay as
// they were (the Duo's: $100 under AT&T).

import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { SHEET, SEALED_UN_1125, SEALED_CARRIER_UNLOCK, ATLAS_16, PAID_16PLUS_128_SEALED, SEALED_OTHER_1125, IPAD_SEALED_1125 } from "./buyer-sheet-data.mjs";

export const ROOM = { big: 90, small: 80, duo: 170, atlasBig: 70, atlasSmall: 80 };
// Owner, 2026-12-06, on the sealed 18 Pro Max: "way too high ... we are way over
// paying". It gets this much room under the sheet, every size, color and carrier;
// what the buyer really pays for it was named that day (unlocked and locked 256GB).
export const ROOM_MODEL = { ip18pm: 140 };
export const PAID_UNDER = 50; // the owner is paid this much under the sheet
const ATLAS_UNDER = 10; // and this much under Atlas unlocked
const UNLOCK_COST = 100;
const NEED = { ipduo: 130, ip18pm: 110 }, NEED_REST = 50; // left on a T-Mobile one
const TMO_OVER_ATT = { ipduo: 180, ip18pm: 120, ip17pm: 100 }, TMO_REST = 20;
export const LEAST_LEFT = 30;

/** Dollars under the sheet for a new device the sheet lists at `price`; null = no change. */
export const roomUnder = (price) => (price >= 500 ? ROOM.big : price >= 200 ? ROOM.small : null);
/** The same for one model: its own room where it has one. */
const roomFor = (id, price) => (id === "ipduo" ? ROOM.duo : ROOM_MODEL[id] ?? roomUnder(price));

/** What the owner gets for a T-Mobile one once it is unlocked, before the $100. */
function unlockedFor(id, st) {
  const size = id === "ipduo" && st === "2tb" ? "1tb" : st; // the 2TB is ASK
  const listed = SEALED_CARRIER_UNLOCK[id]?.[size];
  if (listed) return listed - PAID_UNDER;
  if (ATLAS_16[id]) return ATLAS_16[id].unlocked[size][1] - ATLAS_UNDER; // NewOpen
  // No carrier-unlock price for the 17s and the Duo: count on the opened one.
  return SEALED_UN_1125.has(id) ? SHEET[id].sealedUn[size] - SHEET[id].openDeduct[size] - PAID_UNDER : 0;
}
/** The most a sealed T-Mobile one may pay, when `locked` is its locked sheet price. */
export function tmobileLimit(id, st, locked) {
  return Math.max(unlockedFor(id, st) - UNLOCK_COST, locked - PAID_UNDER) - (NEED[id] ?? NEED_REST);
}

/** Other / Prepaid, from what AT&T and a locked Verizon pay (the lower one): $40 less,
 *  a third less on offers under $120 (owner 2026-12-04, "like 40 less not 100"). New and
 *  used, every phone. Under $26 = a hand quote. Rule 15 of check-buyer-sheet.mjs. */
export const prepaidOffer = (locked) => (locked >= 120 ? locked - 40 : Math.floor((locked * 2) / 3));

/** { [model]: { [size]: { unlocked?, att?, tmobile?, other? } } }, cheapest color. */
export function sealedOffers() {
  const out = {};
  for (const [id, sh] of Object.entries(SHEET)) {
    const duo = id === "ipduo";
    const put = (st, o) => Object.assign(((out[id] ??= {})[st] ??= {}), o);
    if (ATLAS_16[id]) for (const [st, [sealed]] of Object.entries(ATLAS_16[id].unlocked)) put(st, { unlocked: sealed - (sealed >= 500 ? ROOM.atlasBig : ROOM.atlasSmall) });
    else if (SEALED_UN_1125.has(id)) for (const [st, p] of Object.entries(sh.sealedUn)) put(st, { unlocked: p - roomFor(id, p) });
    for (const [st, p] of Object.entries(sh.sealedLk ?? {})) {
      const room = roomFor(id, p);
      if (room == null) continue;
      let att = p - room;
      // The owner named what they get for this one; the sheet says more.
      if (id === "ip16plus" && st === "128") att = Math.min(att, PAID_16PLUS_128_SEALED.locked - LEAST_LEFT);
      const un = out[id]?.[st]?.unlocked ?? Infinity;
      att = Math.min(att, un);
      let tmobile = Math.max(att, Math.min(att + (TMO_OVER_ATT[id] ?? TMO_REST), tmobileLimit(id, st, p)));
      // The 17 Pro Max already pays this since 2026-12-02 ("17 pro maxes extra 80").
      if (id === "ip17pm") tmobile = Math.max(tmobile, p + 80 - 150);
      put(st, { att, tmobile: Math.min(tmobile, un), other: prepaidOffer(att) });
    }
  }
  return out;
}

const ruled = (p) => (p == null || roomUnder(p) == null ? 0 : p - roomUnder(p));
/** Galaxys and Pixels: { [model]: { [size]: { unlocked, tmobile, att, verizon, other } } }. */
export function sealedOthers() {
  const out = {};
  for (const [id, sizes] of Object.entries(SEALED_OTHER_1125)) {
    let prev = [];
    for (const [st, [sheet, before]] of Object.entries(sizes)) {
      const [un, att, rest] = sheet ?? [];
      const want = [un, rest, att, rest].map(ruled);
      // A bigger size the sheet doesn't list pays what the smaller one does.
      const o = before.map((b, i) => (i === 4 ? b : Math.max(b, want[i], prev[i] ?? 0)));
      // The sheet pays $10 more for a 10a than for a 10.
      if (id === "px10a") Object.values(out.px10[st]).forEach((x, i) => { o[i] = Math.max(before[i], Math.min(o[i], x)); });
      for (const i of [1, 2, 3]) o[i] = Math.min(o[i], o[0]); // locked never over unlocked
      // Never more than the sheet's small-carrier price leaves room for.
      o[4] = Math.max(o[4], Math.min(prepaidOffer(Math.min(o[2], o[3])), rest == null ? Infinity : rest - PAID_UNDER - LEAST_LEFT));
      prev = o;
      (out[id] ??= {})[st] = { unlocked: o[0], tmobile: o[1], att: o[2], verizon: o[3], other: o[4] };
    }
  }
  return out;
}
/** iPads: { [model]: { [size]: { wifi, cellular } } }. No funnel asks the carrier, and
 *  the sheet pays less for a Verizon one, so cellular goes by the lower of the two. */
export function sealedIpads() {
  return Object.fromEntries(Object.entries(IPAD_SEALED_1125).map(([id, sizes]) => [id, Object.fromEntries(Object.entries(sizes).map(([st, [wifi, fiveG, verizon, before]]) => [st, { wifi: ruled(wifi), cellular: Math.max(before, ruled(Math.min(fiveG, verizon))) }]))]));
}
// S23 to S26 and Fold / Flip 5 to 7 lose $75 after their price is looked up
// (applyGalaxyDrop in app/lib/resell-estimates.ts), so they're written $75 high.
const undrop = (id, offer) => (offer >= 250 && /^gs2[3-6]|^gz(flip|fold)[5-7]$/.test(id) ? offer + 75 : offer);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = new URL("../app/data/prices.ts", import.meta.url);
  const lines = readFileSync(file, "utf8").split("\n");
  // The line of `"256": { <first>: ...` inside a `  ip17pm: {` block; `first` tells
  // the PRICE_TABLE rows (broken first) from the SHEET_LOCKED_OFFERS ones.
  const row = (id, st, first) => {
    const hits = lines.flatMap((l, i) => {
      if (!l.startsWith(`    "${st}": { ${first}: `)) return [];
      let h = i;
      while (lines[h].startsWith("    ")) h--;
      return lines[h].trim() === `${id}: {` ? [i] : [];
    });
    if (hits.length !== 1) throw new Error(`prices.ts: ${id} ${st} (${first}) found ${hits.length} times`);
    return hits[0];
  };
  const cell = (id, st, sealed) => { const i = row(id, st, "broken"); lines[i] = lines[i].replace(/sealed: \d+/, `sealed: ${sealed}`); };
  for (const [id, sizes] of Object.entries({ ...sealedOffers(), ...sealedOthers() })) for (const [st, o] of Object.entries(sizes)) {
    console.log(id, st, JSON.stringify(o));
    const at = (x) => undrop(id, x);
    if (o.unlocked != null) cell(id, st, at(o.unlocked) - 25);
    if (o.att != null) { const i = row(id, st, "sealed"); lines[i] = lines[i].replace(/sealed: \{ tmobile: \d+, att: \d+,(?: verizon: \d+,)? other: (\d+) \}/, (_, other) => `sealed: { tmobile: ${at(o.tmobile)}, att: ${at(o.att)},${o.verizon ? ` verizon: ${at(o.verizon)},` : ""} other: ${o.other ? at(o.other) : other} }`); }
  }
  const ipadFile = new URL("../app/lib/ipad-cellular.ts", import.meta.url);
  let ipad = readFileSync(ipadFile, "utf8");
  for (const [id, sizes] of Object.entries(sealedIpads())) {
    console.log(id, JSON.stringify(sizes));
    for (const [st, o] of Object.entries(sizes)) cell(id, st, o.wifi);
    ipad = ipad.replace(new RegExp(`  ${id}: \\{ "[^}]*\\}`), `  ${id}: { ${Object.entries(sizes).map(([st, o]) => `"${st}": ${o.cellular - o.wifi}`).join(", ")} }`);
  }
  if (process.argv.includes("--write")) { writeFileSync(file, lines.join("\n")); writeFileSync(ipadFile, ipad); console.log("wrote app/data/prices.ts and app/lib/ipad-cellular.ts"); }
}
