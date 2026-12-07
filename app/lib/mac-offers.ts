// MacBook offers set by hand from the buyer's sheet (owner 2026-12-02: "on
// macbooks we need bigger buffer like 300-450 because of the risk").
//
// MAC_OFFERS is what we pay for the configs the sheet lists: standard glass,
// good battery, charger included. The chip/RAM/storage math still prices the
// rest, and macSheetDelta() moves it onto these numbers, so the battery,
// charger, nano and promo adjustments keep working on top. Broken isn't here:
// it stays priced by hand.
//
// Used by app/lib/macbook-quote.ts AND the homepage's additive branch
// (app/page.tsx); both must call macSheetDelta. Only final offers belong in
// this file, because it ships to the browser. The sheet's own prices are in
// scripts/buyer-sheet-data.mjs, and scripts/check-buyer-sheet.mjs checks the
// two against each other.
import { MACBOOK_SPECS, type MacSpecOption } from "../data/prices";

const CONDS = ["sealed", "mint", "good", "fair"];
const PLAIN: Record<string, number> = { sealed: 50, mint: 0, good: -110, fair: -220 };

// "chip|memory|storage": [sealed, mint, good, fair]
export const MAC_OFFERS: Record<string, Record<string, [number, number, number, number]>> = {
  mba_m5_2026: {
    "m5_13|16|512": [745, 630, 515, 425],
    "m5_13|24|512": [885, 743, 630, 525],
    "m5_13|16|1tb": [875, 720, 605, 515],
    "m5_13|24|1tb": [1005, 810, 711, 612],
    "m5_15|16|512": [885, 720, 620, 515],
    "m5_15|24|512": [930, 810, 711, 612],
    "m5_15|16|1tb": [1010, 810, 711, 612],
    "m5_15|24|1tb": [1185, 878, 779, 680],
  },
  mbp14_m5_2025: {
    "m5_10_10|16|512": [1065, 945, 845, 740],
    "m5_10_10|16|1tb": [1200, 1035, 935, 830],
    "m5_10_10|24|1tb": [1335, 1170, 1070, 965],
    "m5_10_10|32|1tb": [1470, 1305, 1205, 1100],
  },
  mbp14_m5pmax_2026: {
    "m5pro_15_16|24|1tb": [1525, 1260, 1105, 945],
    "m5pro_15_16|24|2tb": [1675, 1395, 1240, 1080],
    "m5pro_15_16|48|1tb": [1885, 1440, 1341, 1242],
    "m5pro_15_16|48|2tb": [2070, 1575, 1476, 1377],
    "m5pro_18_20|24|1tb": [1625, 1350, 1190, 1035],
    "m5pro_18_20|24|2tb": [1775, 1485, 1325, 1170],
    "m5pro_18_20|48|1tb": [2025, 1620, 1521, 1395],
    "m5pro_18_20|64|1tb": [2310, 1665, 1566, 1467],
    "m5max_18_32|36|2tb": [2425, 2070, 1850, 1665],
    "m5max_18_40|48|2tb": [2725, 2340, 2075, 1845],
    "m5max_18_40|64|2tb": [3010, 2880, 2615, 2385],
  },
  mbp16_m5pmax_2026: {
    "m5pro_18_20|24|1tb": [1775, 1485, 1350, 1215],
    "m5pro_18_20|24|2tb": [2025, 1710, 1575, 1440],
    "m5pro_18_20|48|1tb": [2175, 1845, 1710, 1575],
    "m5pro_18_20|64|1tb": [2575, 2205, 2070, 1935],
    "m5max_18_32|36|2tb": [2575, 2205, 2070, 1935],
    "m5max_18_32|36|4tb": [3070, 2655, 2520, 2385],
    "m5max_18_40|48|2tb": [2975, 2520, 2385, 2250],
    "m5max_18_40|48|4tb": [3475, 2970, 2835, 2700],
    "m5max_18_40|64|2tb": [3575, 3060, 2925, 2790],
  },
  mba_m4_2025: {
    "m4_13|16|256": [460, 415, 340, 265],
    "m4_13|16|512": [590, 545, 464, 365],
    "m4_13|24|512": [690, 630, 531, 432],
    "m4_13|16|1tb": [690, 630, 531, 432],
    "m4_15|16|256": [550, 505, 430, 342],
    "m4_15|16|512": [650, 585, 486, 387],
    "m4_15|24|512": [745, 653, 554, 455],
    "m4_15|16|1tb": [745, 653, 554, 455],
  },
  mbp14m4: {
    "m4_10_10|16|512": [825, 780, 705, 630],
    "m4_10_10|16|1tb": [930, 885, 810, 735],
    "m4_10_10|24|512": [915, 870, 795, 675],
    "m4_10_10|24|1tb": [995, 950, 875, 800],
    "m4pro_12_16|24|512": [1165, 1055, 900, 740],
    "m4pro_12_16|48|512": [1395, 1325, 1170, 1010],
    "m4pro_14_20|24|1tb": [1345, 1235, 1080, 920],
    "m4max_14_32|36|1tb": [1560, 1515, 1440, 1260],
  },
  mbp16m4: {
    "m4pro_14_20|24|512": [1350, 1125, 990, 855],
    "m4pro_14_20|48|512": [1750, 1485, 1350, 1215],
    "m4max_14_32|36|1tb": [1740, 1695, 1575, 1440],
    "m4max_16_40|48|1tb": [1905, 1860, 1755, 1620],
  },
  mba13m3: {
    "m3_8_8|8|256": [380, 340, 306, 207],
    "m3_8_10|8|512": [470, 430, 383, 284],
    "m3_8_8|16|256": [455, 410, 335, 252],
    "m3_8_10|16|512": [572, 527, 428, 329],
    "m3_8_10|24|512": [639, 594, 495, 396],
  },
  mba15m3: {
    "m3_8_10|8|256": [518, 473, 374, 275],
    "m3_8_10|8|512": [540, 495, 396, 297],
    "m3_8_10|16|256": [545, 500, 419, 320],
    "m3_8_10|16|512": [585, 540, 441, 342],
    "m3_8_10|24|512": [640, 600, 509, 410],
  },
  mbp16m3: {
    "m3pro_12_18|18|512": [970, 900, 801, 702],
    "m3pro_12_18|36|512": [1150, 1080, 965, 855],
    "m3max_14_30|36|1tb": [1330, 1285, 1210, 1080],
    "m3max_16_40|48|1tb": [1620, 1575, 1500, 1425],
  },
  mbp14m3: {
    "m3_8_10|8|512": [585, 540, 441, 342],
    "m3_8_10|8|1tb": [630, 585, 486, 387],
    "m3pro_11_14|18|512": [720, 675, 600, 525],
    "m3pro_12_18|18|1tb": [840, 795, 720, 645],
    "m3max_14_30|36|1tb": [1195, 1150, 1075, 965],
  },
};

// What an option adds to the additive offer.
const adj = (list: MacSpecOption[], id: string) => (list.find((o) => o.id === id)?.adj ?? 0) * 0.9;

/**
 * Dollars to add to the additive offer so a config lands on MAC_OFFERS.
 *
 * A config the sheet doesn't list is priced from the listed ones: the lowest of
 * "listed offer + what our own math adds for the better parts", never above our
 * own math, and never below a listed Mac it matches or beats. Every step of that
 * rises with the parts, so a better Mac never pays less than a lesser one.
 * 0 for models and conditions without offers.
 */
export function macSheetDelta(modelId: string, chip: string, memory: string, storage: string, condition: string): number {
  const offers = MAC_OFFERS[modelId];
  const spec = MACBOOK_SPECS[modelId];
  const c = CONDS.indexOf(condition);
  if (!offers || !spec || c < 0) return 0;
  const lists = [spec.processors, spec.memory, spec.storage];
  const mine = [chip, memory, storage].map((id, i) => adj(lists[i], id));
  const plain = Math.round(mine[0] + mine[1] + mine[2] + (spec.condition_adj?.[condition] ?? PLAIN[condition]) * 0.9);
  let floor = 0, offer = plain;
  for (const [key, row] of Object.entries(offers)) {
    const steps = key.split("|").map((id, i) => mine[i] - adj(lists[i], id));
    if (steps.every((d) => d >= 0)) floor = Math.max(floor, row[c]);
    offer = Math.min(offer, row[c] + Math.round(steps.reduce((sum, d) => sum + Math.max(0, d), 0)));
  }
  return Math.max(floor, offer) - plain;
}
