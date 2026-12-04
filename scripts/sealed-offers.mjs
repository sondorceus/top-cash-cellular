// WHAT WE PAY FOR A FACTORY-SEALED PHONE: the buyer's price less ROOM. The one
// place the amounts live. check-buyer-sheet.mjs (rule 5) holds the site to them.
//
//   node scripts/sealed-offers.mjs           every sealed offer and what it leaves
//   node scripts/sealed-offers.mjs --write   put them in app/data/prices.ts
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
// T-Mobile: he unlocks them for $100, so more than AT&T where the better of
// unlocking it and selling it locked still leaves NEED. Small carriers stay as
// they were (the Duo's: $100 under AT&T).

import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { SHEET, SEALED_UN_1125, SEALED_CARRIER_UNLOCK, ATLAS_16, PAID_16PLUS_128_SEALED } from "./buyer-sheet-data.mjs";

export const ROOM = { big: 90, small: 80, duo: 170, atlasBig: 70, atlasSmall: 80 };
export const PAID_UNDER = 50; // the owner is paid this much under the sheet
const ATLAS_UNDER = 10; // and this much under Atlas unlocked
const UNLOCK_COST = 100;
const NEED = { ipduo: 130 }, NEED_REST = 50; // left on a T-Mobile one
const TMO_OVER_ATT = { ipduo: 180, ip18pm: 120, ip17pm: 100 }, TMO_REST = 20;
export const LEAST_LEFT = 30;

/** Dollars under the sheet for a new device the sheet lists at `price`; null = no change. */
export const roomUnder = (price) => (price >= 500 ? ROOM.big : price >= 200 ? ROOM.small : null);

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

/** { [model]: { [size]: { unlocked?, att?, tmobile?, other? } } }, cheapest color. */
export function sealedOffers() {
  const out = {};
  for (const [id, sh] of Object.entries(SHEET)) {
    const duo = id === "ipduo";
    const put = (st, o) => Object.assign(((out[id] ??= {})[st] ??= {}), o);
    if (ATLAS_16[id]) for (const [st, [sealed]] of Object.entries(ATLAS_16[id].unlocked)) put(st, { unlocked: sealed - (sealed >= 500 ? ROOM.atlasBig : ROOM.atlasSmall) });
    else if (SEALED_UN_1125.has(id)) for (const [st, p] of Object.entries(sh.sealedUn)) put(st, { unlocked: p - (duo ? ROOM.duo : roomUnder(p)) });
    for (const [st, p] of Object.entries(sh.sealedLk ?? {})) {
      const room = duo ? ROOM.duo : roomUnder(p);
      if (room == null) continue;
      let att = p - room;
      // The owner named what they get for this one; the sheet says more.
      if (id === "ip16plus" && st === "128") att = Math.min(att, PAID_16PLUS_128_SEALED.locked - LEAST_LEFT);
      const un = out[id]?.[st]?.unlocked ?? Infinity;
      att = Math.min(att, un);
      let tmobile = Math.max(att, Math.min(att + (TMO_OVER_ATT[id] ?? TMO_REST), tmobileLimit(id, st, p)));
      // The 17 Pro Max already pays this since 2026-12-02 ("17 pro maxes extra 80").
      if (id === "ip17pm") tmobile = Math.max(tmobile, p + 80 - 150);
      put(st, { att, tmobile: Math.min(tmobile, un), ...(duo ? { other: att - 100 } : {}) });
    }
  }
  return out;
}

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
  for (const [id, sizes] of Object.entries(sealedOffers())) for (const [st, o] of Object.entries(sizes)) {
    console.log(id, st, JSON.stringify(o));
    if (o.unlocked != null) { const i = row(id, st, "broken"); lines[i] = lines[i].replace(/sealed: \d+/, `sealed: ${o.unlocked - 25}`); }
    if (o.att != null) { const i = row(id, st, "sealed"); lines[i] = lines[i].replace(/sealed: \{ tmobile: \d+, att: \d+, other: (\d+) \}/, (_, other) => `sealed: { tmobile: ${o.tmobile}, att: ${o.att}, other: ${o.other ?? other} }`); }
  }
  if (process.argv.includes("--write")) { writeFileSync(file, lines.join("\n")); console.log("wrote app/data/prices.ts"); }
}
