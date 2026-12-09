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
import { SHEET, SEALED_UN_1125, SEALED_CARRIER_UNLOCK, ATLAS_16, PAID_16PLUS_128_SEALED, SEALED_OTHER_1125, IPAD_SEALED_1125, ATLAS_GALAXY_SEALED_UN, ATLAS_SEALED_OLD } from "./buyer-sheet-data.mjs";

export const ROOM = { big: 90, small: 80, duo: 170, atlasBig: 70, atlasSmall: 80, unlocked: 140, atlasUnlocked: 110 };
// Owner, 2026-12-06: "the unlock seal prices are too high not carrier locked", after
// naming what the buyer really pays for a sealed unlocked 18 Pro Max. The sealed unlocked
// iPhones priced off the sheet (not the Duo, which has more room already) get ROOM.unlocked;
// every locked carrier keeps the rooms above.
// Then, for Galaxys and Pixels, "build those five" and "use atla price then": these sealed
// unlocked ones get the higher of the sheet less ROOM.unlocked and Atlas's Sealed price
// less ROOM.atlasUnlocked, and never more than they paid before. A locked one never pays
// more than the unlocked one, so a locked offer can come down with it.
// Then "lower the flip 7 fe and the ones losing money", and "Lower used too": LOSING held
// the sealed unlocked ones that paid more than the sheet (or Atlas) pays the owner. Same
// rule, but a better phone never pays less than the lesser one (LESSER), so the Flip 7
// stops at the Flip 6, the Pixel 10 Pro at the Pixel 9 Pro, and the S24 and S25 FE at the
// S24 FE. Their carrier-locked ones come down to the sheet less $90 / $80 (lowersLocked),
// and their used ones under the sealed one (app/data/prices.ts, rule 13 of the check).
export const LOSING = new Set(["gzflip7fe", "gzflip7", "gs25fe", "gs24", "px10p", "px9pfold"]);
export const OTHERS_UNLOCKED_LOWER = new Set(["gs26u", "gzfold7", "gs25u", "gzfold6", "px9pxl", "gs25p", "gs25edge", "gs25", ...LOSING]);
const LESSER = { gzflip7: ["gzflip6"], px10p: ["px9p", "px10"], gs24: ["gs24fe"], gs25fe: ["gs24fe"] };
// Owner, 2026-12-06: "check make sure we aren't over paying". No sealed unlocked Galaxy or
// Pixel sits closer to the sheet than leastRoom, the cheapest ones on the sheet too, and an
// offer under $26 is a hand quote (0).
export const leastRoom = (price) => (price >= 500 ? ROOM.big : ROOM.small);
const handUnder = (x) => (x > 0 && x < 26 ? 0 : x);
// So do the carrier-locked ones on every other Galaxy that paid more than that. Their
// used locked offers were already under it. Then "lower the other pixels too": the same
// for every Pixel listed here, and their used locked offers come down under the sealed
// one (app/data/prices.ts, SHEET_LOCKED_OFFERS). The Pixel 10a never pays more than the 10.
export const lowersLocked = (id) => LOSING.has(id) || /^(g[sz]|px)/.test(id);
// Listed only for their locked ones: the unlocked one pays what it did.
export const UNLOCKED_AS_IS = new Set([]); // (the 10 Pro XL was, until leastRoom held it to the sheet)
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
    else if (SEALED_UN_1125.has(id)) for (const [st, p] of Object.entries(sh.sealedUn)) put(st, { unlocked: p - (duo ? ROOM.duo : Math.max(ROOM.unlocked, roomUnder(p) ?? 0)) });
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
      put(st, { att, tmobile: Math.min(tmobile, un), other: prepaidOffer(att) });
    }
  }
  // Sealed 11s to 15s off Atlas's Sealed column (owner 2026-12-06: "keep going at atlas" and
  // "make sure we aren't over paying"): the room the new unlocked 16s have, and a locked one
  // the same under Atlas's locked Sealed price where the 2026-11-25 sheet lists none. Only
  // ever down from what they paid (0 = a hand quote, and stays one).
  const atlasRoom = (p) => p - (p >= 500 ? ROOM.atlasBig : ROOM.atlasSmall);
  for (const [id, { un, lk, before }] of Object.entries(ATLAS_SEALED_OLD)) {
    let last = 0, lastAtt = 0, lastTmo = 0; // a bigger size never pays less than a smaller one (Atlas has a few the other way)
    for (const [st, b] of Object.entries(before)) {
    const o = {}, has = out[id]?.[st] ?? {};
    if (b[0] && un[st] != null) last = o.unlocked = Math.max(Math.min(b[0], atlasRoom(un[st])), Math.min(last, b[0]));
    // ...and never under a locked one the 2026-11-25 sheet prices (it pays more for a locked 15 Plus 512 than Atlas does unlocked).
    if (o.unlocked != null) last = o.unlocked = Math.min(b[0], Math.max(o.unlocked, has.att ?? 0, has.tmobile ?? 0));
    if (has.att == null && b[2] && lk[st] != null) {
      lastAtt = o.att = Math.max(Math.min(b[2], atlasRoom(lk[st]), o.unlocked ?? b[0]), Math.min(lastAtt, b[2]));
      // T-Mobile: like the used ones, $50 more on the 13s to 15s where unlocking it still leaves NEED_REST.
      const tmo = Math.max(o.att, Math.min(o.att + (/^ip1[3-5]/.test(id) ? 50 : TMO_REST), (un[st] ?? 0) - ATLAS_UNDER - UNLOCK_COST - NEED_REST));
      lastTmo = o.tmobile = b[1] ? Math.max(Math.min(b[1], tmo, o.unlocked ?? b[0]), Math.min(lastTmo, b[1])) : 0;
      o.other = handUnder(prepaidOffer(o.att));
    }
    if (Object.keys(o).length) Object.assign(((out[id] ??= {})[st] ??= {}), o);
    }
  }
  return out;
}

const ruled = (p) => (p == null || roomUnder(p) == null ? 0 : p - roomUnder(p));
/** Galaxys and Pixels: { [model]: { [size]: { unlocked, tmobile, att, verizon, other } } }. */
export function sealedOthers() {
  const out = {};
  for (const [id, sizes] of Object.entries(SEALED_OTHER_1125)) {
    // A smaller size the sheet doesn't list goes by the smallest one it does, column by
    // column (the sheet lists a locked 128GB S25 but no unlocked one).
    let prev = [], prevOld = [], prevSheet = [0, 1, 2].map((j) => Object.values(sizes).find(([s]) => s?.[j] != null)?.[0][j]);
    for (const [st, [sheet, before]] of Object.entries(sizes)) {
      const [un, att, rest] = sheet ?? [];
      const want = [un, rest, att, rest].map(ruled);
      // A bigger size the sheet doesn't list pays what the smaller one does.
      const old = before.map((b, i) => (i === 4 ? b : Math.max(b, want[i], prevOld[i] ?? 0)));
      const o = [...old];
      // ...and comes down by the smaller one's sheet price, column by column.
      const [cun, catt, crest] = (prevSheet = [0, 1, 2].map((j) => sheet?.[j] ?? prevSheet[j]));
      if (OTHERS_UNLOCKED_LOWER.has(id)) {
        const atlas = ATLAS_GALAXY_SEALED_UN[id];
        // The lesser phone's offer at this size (its biggest one if it has no such size).
        const lesser = (LESSER[id] ?? []).map((l) => (out[l][st] ?? Object.values(out[l]).at(-1)).unlocked);
        const target = Math.max(cun != null ? cun - ROOM.unlocked : 0, atlas != null ? atlas - ROOM.atlasUnlocked : 0, ...lesser);
        o[0] = target ? Math.max(Math.min(old[0], target), prev[0] ?? 0) : Math.max(before[0], want[0], prev[0] ?? 0);
      }
      if (UNLOCKED_AS_IS.has(id)) o[0] = before[0];
      if (lowersLocked(id)) [crest, catt, crest].forEach((p, j) => { if (p != null) o[j + 1] = Math.max(Math.min(o[j + 1], p - (p >= 500 ? ROOM.big : ROOM.small)), prev[j + 1] ?? 0); });
      prevOld = old;
      // The sheet pays $10 more for a 10a than for a 10.
      if (id === "px10a") Object.values(out.px10[st]).forEach((x, i) => { o[i] = Math.max(i && lowersLocked(id) ? 0 : before[i], Math.min(o[i], x)); });
      if (cun != null) o[0] = Math.max(Math.min(o[0], cun - leastRoom(cun)), prev[0] ?? 0);
      for (const i of [1, 2, 3]) o[i] = Math.min(o[i], o[0]); // locked never over unlocked
      // Never more than the sheet's small-carrier price leaves room for.
      o[4] = Math.max(o[4], Math.min(prepaidOffer(Math.min(o[2], o[3])), rest == null ? Infinity : rest - PAID_UNDER - LEAST_LEFT));
      // Where AT&T or Verizon came down, Other / Prepaid follows.
      if (lowersLocked(id) && Math.min(o[2], o[3]) < Math.min(old[2], old[3])) o[4] = Math.min(o[4], prepaidOffer(Math.min(o[2], o[3])));
      o.forEach((x, i) => { o[i] = handUnder(x); });
      prev = o;
      (out[id] ??= {})[st] = { unlocked: o[0], tmobile: o[1], att: o[2], verizon: o[3], other: o[4] };
    }
  }
  return out;
}
// Owner 2026-12-09, after "I know on iPad m5 512 and 256 we are super tight margin":
// "Lower it by 25 dollars for now". The M5 iPad Pros take that much more room, every
// size, Wi-Fi and cellular.
export const IPAD_EXTRA_ROOM = { ipadpro13m5: 25, ipadpro11m5: 25 };
/** iPads: { [model]: { [size]: { wifi, cellular } } }. No funnel asks the carrier, and
 *  the sheet pays less for a Verizon one, so cellular goes by the lower of the two. */
export function sealedIpads() {
  return Object.fromEntries(Object.entries(IPAD_SEALED_1125).map(([id, sizes]) => { const extra = IPAD_EXTRA_ROOM[id] ?? 0; return [id, Object.fromEntries(Object.entries(sizes).map(([st, [wifi, fiveG, verizon, before]]) => [st, { wifi: ruled(wifi) - extra, cellular: Math.max(before, ruled(Math.min(fiveG, verizon)) - extra) }]))]; }));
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
    if (o.unlocked != null && !UNLOCKED_AS_IS.has(id)) cell(id, st, at(o.unlocked) - 25);
    if (o.att != null) { const i = row(id, st, "sealed"); lines[i] = lines[i].replace(/sealed: \{ tmobile: \d+, att: \d+,(?: verizon: \d+,)? other: (\d+) \}/, (_, other) => `sealed: { tmobile: ${at(o.tmobile)}, att: ${at(o.att)},${o.verizon ? ` verizon: ${at(o.verizon)},` : ""} other: ${o.other != null ? at(o.other) : other} }`); }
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
