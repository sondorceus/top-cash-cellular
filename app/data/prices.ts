// =========================================================================
// PRICE DATA
// =========================================================================
// Extracted from app/page.tsx 2026-05-18 so the admin UI (/admin/prices)
// and API routes can read/write the price grid without parsing the React
// component. The customer funnel imports these constants directly; an
// admin can override individual cells via /api/admin/prices, which writes
// to Vercel Blob — the funnel merges those overrides at request time.
// =========================================================================

export const CARRIER_DEDUCTIONS: Record<string, Record<string, number>> = {
  // 2026-07-14 buyer-sheet recab (Skywalker-approved): gaps on 16e, 15/14/13
  // (except ip13), 12 and 11 families raised so every LOCKED offer lands at
  // least $15 under the wholesale buyer sheet's locked A/B/C/D prices —
  // locked phones exit through that sheet, and the old $15-60 gaps had us
  // quoting up to $146 OVER it (worst: locked mint 16e 512, $321 vs $175).
  // The gap absorbs the unlocked-over-sheet allowance too, so low storage
  // tiers land deeper under the sheet than $15 — a flat per-model gap can't
  // fit every tier; hand-tune per-cell via /admin/prices where volume
  // justifies it. Many locked legacy broken/fair cells now fall under
  // MIN_OFFER → manual review, matching the sheet's $5-30 reality there.
  // Checker: scripts/check-buyer-sheet.mjs. ip13 intentionally untouched
  // (Sonny's live locked calibration 2026-07-11).
  //
  // T-MOBILE/ATT SPLIT (Skywalker 2026-07-14, "for tmobile we can pay extra
  // 25 on each phone, -35 on att, all newer ones"): every 14-family-and-newer
  // model quotes T-Mobile locked $25 ABOVE its sheet-derived baseline
  // (T-Mobile units unlock easily; the buyer sheet itself pays a T-Mobile
  // premium on new stock) and AT&T locked $35 BELOW it — implemented as
  // tmobile = base−25, att = base+35. The checker allows T-Mobile up to $25
  // over the sheet's locked column on these models.
  // iPhone 17 family — Atlas Mobile wholesale carrier-gap (NIB Sealed
  // Unlocked − Locked). "Other" = the AT&T gap + $40
  // (owner 2026-12-04, "like 40 less not 100"; it was + $100).
  // Verizon and Unlocked: no entry → defaults to $0 deduction.
  // ip17pm/ip17p stay zeroed here — their gaps are CONDITION-DEPENDENT and
  // live in CARRIER_GAPS_BY_COND below (Skywalker 2026-07-12: zeroed flat
  // gaps meant a T-Mobile broken 17PM paid the full unlocked $342 while
  // IWM pays $300 locked).
  ipduo:  { att: 0, tmobile: 0, other: 0 }, // condition-dependent (below), TEMPORARY
  gzfold8u: { att: 80, tmobile: 100, other: 120 }, // TEMPORARY: Z Fold 7 gaps
  gzfold8:  { att: 80, tmobile: 100, other: 120 },
  gzflip8:  { att: 50, tmobile: 70, other: 90 },  // TEMPORARY: Z Flip 7 gaps
  gzflip7fe: { att: 50, tmobile: 70, other: 90 },
  ip18pm: { att: 0, tmobile: 0, other: 0 }, // gaps are condition-dependent (below)
  ip18p:  { att: 0, tmobile: 0, other: 0 },
  ip17pm: { att: 0, tmobile: 0, other: 0 },
  ip17p:  { att: 0, tmobile: 0, other: 0 },
  // ip17air zeroed 2026-07-14 (owner: "we are paying way too low for 17
  // air — do 100 below itsworth for the air"). The old flat 355 gap was
  // sized on the SEALED Atlas gap and crushed used-locked Airs to $170-330
  // while IWM pays $380-540 locked. Condition-dependent gaps mirroring
  // IWM's own carrier deltas live in CARRIER_GAPS_BY_COND below.
  ip17air: { att: 0, tmobile: 0, other: 0 },
  ip17:   { att: 230, tmobile: 170, other: 270 },
  ip17e:  { att: 235, tmobile: 175, other: 275 },
  // iPhone 16 series
  ip16pm: { att: 155, tmobile: 80, other: 195 },
  ip16p:  { att: 135, tmobile: 65, other: 175 },
  ip16plus: { att: 115, tmobile: 55, other: 155 },
  ip16:   { att: 115, tmobile: 55, other: 155 },
  ip16e:  { att: 246, tmobile: 186, other: 286 },
  // iPhone 15 series
  ip15pm: { att: 135, tmobile: 75, other: 175 },
  ip15p:  { att: 178, tmobile: 118, other: 218 },
  ip15plus: { att: 168, tmobile: 108, other: 208 },
  ip15:   { att: 176, tmobile: 116, other: 216 },
  // iPhone 14 series
  ip14pm: { att: 171, tmobile: 111, other: 211 },
  ip14p:  { att: 124, tmobile: 64, other: 164 },
  ip14plus: { att: 165, tmobile: 105, other: 205 },
  ip14:   { att: 193, tmobile: 133, other: 233 },
  // iPhone 13 series
  ip13pm: { att: 112, tmobile: 112, other: 152 },
  ip13p:  { att: 116, tmobile: 116, other: 156 },
  // ip13 att raised over tmobile 2026-07-11 — Sonny: "ATT and Verizon are a
  // bit lower right now because of locking issues" (verizon-locked falls back
  // to the att gap). T-Mobile 50 lands his exact $120 locked number.
  ip13:   { att: 55, tmobile: 50, other: 70 },
  // Older iPhones — buyer-sheet locked prices crater on these (a locked
  // 12 Pro Max B-grade is $80 there), hence the big gaps.
  ip12pm: { att: 166, tmobile: 166, other: 206 },
  ip12p:  { att: 151, tmobile: 151, other: 191 },
  ip12:   { att: 124, tmobile: 124, other: 164 },
  ip11pm: { att: 151, tmobile: 151, other: 191 },
  ip11p:  { att: 135, tmobile: 135, other: 175 },
  ip11:   { att: 106, tmobile: 106, other: 146 },
  // Samsung S series
  gs26u:  { att: 90, tmobile: 125, other: 130 },
  gs25u:  { att: 90, tmobile: 125, other: 130 },
  gs24u:  { att: 80, tmobile: 100, other: 120 },
  gs23u:  { att: 50, tmobile: 70, other: 90 },
  gs26p:  { att: 80, tmobile: 100, other: 120 },
  gs25p:  { att: 70, tmobile: 100, other: 110 },
  gs26:   { att: 60, tmobile: 80, other: 100 },
  gs25:   { att: 50, tmobile: 70, other: 90 },
  gs24:   { att: 40, tmobile: 50, other: 80 },
  // Samsung Z series
  gzfold7: { att: 80, tmobile: 100, other: 120 },
  gzfold6: { att: 60, tmobile: 80, other: 100 },
  gzflip7: { att: 50, tmobile: 70, other: 90 },
  gzflip6: { att: 40, tmobile: 50, other: 80 },
  // Galaxy Note series
  gnote10:    { att: 40, tmobile: 60, other: 80 },
  gnote10p:   { att: 40, tmobile: 60, other: 80 },
  gnote10p5g: { att: 40, tmobile: 60, other: 80 },
  gnote20:    { att: 20, tmobile: 30, other: 50 },
  gnote9:     { att: 20, tmobile: 30, other: 50 },
  // Galaxy S20 series
  gs20:   { att: 20, tmobile: 30, other: 50 },
  gs20fe: { att: 20, tmobile: 30, other: 50 },
  gs20p:  { att: 20, tmobile: 30, other: 50 },
  gs20u:  { att: 40, tmobile: 60, other: 80 },
  // Galaxy S21 series
  gs21:   { att: 20, tmobile: 30, other: 50 },
  gs21fe: { att: 20, tmobile: 30, other: 50 },
  gs21p:  { att: 20, tmobile: 30, other: 50 },
  gs21u:  { att: 20, tmobile: 30, other: 50 },
  // Galaxy S22 series
  gs22:   { att: 20, tmobile: 30, other: 50 },
  gs22p:  { att: 20, tmobile: 30, other: 50 },
  gs22u:  { att: 40, tmobile: 60, other: 80 },
  // Galaxy S23 series
  gs23:   { att: 40, tmobile: 60, other: 80 },
  gs23fe: { att: 20, tmobile: 30, other: 50 },
  gs23p:  { att: 40, tmobile: 60, other: 80 },
  // Galaxy S24/S25 additions
  gs24fe: { att: 40, tmobile: 60, other: 80 },
  gs24p:  { att: 40, tmobile: 60, other: 80 },
  gs25edge: { att: 60, tmobile: 80, other: 100 },
  gs25fe: { att: 40, tmobile: 60, other: 80 },
  // Galaxy Z Flip older
  gzflip3: { att: 20, tmobile: 30, other: 50 },
  gzflip4: { att: 20, tmobile: 30, other: 50 },
  gzflip5: { att: 40, tmobile: 60, other: 80 },
  // Galaxy Z Fold older
  gzfold3: { att: 40, tmobile: 60, other: 80 },
  gzfold4: { att: 40, tmobile: 60, other: 80 },
  gzfold5: { att: 40, tmobile: 60, other: 80 },
  gztrifold: { att: 100, tmobile: 120, other: 140 },
  // iPhone mini models
  ip12mini: { att: 99, tmobile: 99, other: 139 },
  ip13mini: { att: 165, tmobile: 165, other: 205 },
  // Pixel 10 series
  px10:    { att: 40, tmobile: 60, other: 80 },
  px10a:   { att: 40, tmobile: 60, other: 80 },
  px10p:   { att: 60, tmobile: 80, other: 100 },
  px10pxl: { att: 60, tmobile: 80, other: 100 },
  // Pixel older models
  px5:  { att: 20, tmobile: 30, other: 50 },
  px5a: { att: 20, tmobile: 30, other: 50 },
  px6:  { att: 20, tmobile: 30, other: 50 },
  px6p: { att: 20, tmobile: 30, other: 50 },
  px7:  { att: 20, tmobile: 30, other: 50 },
  px7a: { att: 20, tmobile: 30, other: 50 },
  px7p: { att: 40, tmobile: 60, other: 80 },
  px8:  { att: 40, tmobile: 60, other: 80 },
  px8a: { att: 40, tmobile: 60, other: 80 },
  px8p: { att: 40, tmobile: 60, other: 80 },
  px9:  { att: 40, tmobile: 60, other: 80 },
  px9a: { att: 40, tmobile: 60, other: 80 },
  px9p: { att: 40, tmobile: 60, other: 80 },
  px9pfold: { att: 60, tmobile: 80, other: 100 },
  px9pxl: { att: 40, tmobile: 60, other: 80 },
  pxfold: { att: 40, tmobile: 60, other: 80 } };

// Condition-dependent carrier gaps for models where one flat number can't
// work (Skywalker 2026-07-12). The 17 Pro/Pro Max flat gaps were zeroed for
// the sealed unlocked-Atlas play, which silently paid FULL unlocked price
// for locked units in every condition — a T-Mobile broken 17PM quoted $342
// vs IWM's $300, and a locked 2TB sealed quoted $1250 against Atlas's $1090
// locked exit (a guaranteed loss). Gaps below mirror IWM's live per-section
// carrier deltas (scraped 2026-07-12):
//   used  = flawless/good/fair sections; broken = broken section.
// Sealed + locked uses PER-STORAGE gaps (sealedLocked): the Atlas NIB locked
// sheet doesn't scale with storage the way unlocked does, so the gap runs
// $190 (256GB) to $410 (2TB) on the 17PM. Each gap is sized so the locked
// sealed OFFER = Atlas NIB locked − $250 — the same flat-profit play the
// unlocked sealed ladder runs against the unlocked sheet (owner 2026-07-12:
// "we can get a price for it" — was briefly manual-review). A storage tier
// missing from sealedLocked still falls back to manual review. "Other"
// carrier docks the sealed gap + $40 (owner 2026-12-04; it was + $100).
// Verizon: unlocked pays full; locked falls back to the att gap (same rule
// as CARRIER_DEDUCTIONS).
export type CondCarrierGaps = {
  used: Record<string, number>;
  broken: Record<string, number>;
  // storage id -> $ gap for att/tmobile/verizon-locked on SEALED units.
  sealedLocked: Record<string, number>;
};
export const CARRIER_GAPS_BY_COND: Record<string, CondCarrierGaps> = {
  // 18 Pro Max / 18 Pro — TEMPORARY clones of the 17 Pro Max / 17 Pro gaps
  // (Sonny 2026-09-14: temporary numbers so nothing is missing; he updates).
  ipduo: {
    used: { att: 155, tmobile: 80, other: 195 },
    broken: { att: 135, tmobile: 50, other: 175 },
    sealedLocked: { "256": 160, "512": 182, "1tb": 160, "2tb": 160 },
  },
  ip18pm: {
    used: { att: 155, tmobile: 80, other: 195 },
    broken: { att: 135, tmobile: 50, other: 175 },
    sealedLocked: { "256": 110, "512": 160, "1tb": 160, "2tb": 110 },
  },
  ip18p: {
    used: { att: 185, tmobile: 50, other: 225 },
    broken: { att: 85, tmobile: 50, other: 125 },
    sealedLocked: { "256": 90, "512": 140, "1tb": 190, "2tb": 190 },
  },
  ip17pm: {
    used: { att: 155, tmobile: 80, other: 195 },
    broken: { att: 135, tmobile: 50, other: 175 },
    // With the 2026-07-14 sheet−80 sealed cells (865/1070/1250/1400) these
    // gaps land locked-sealed offers under the buyer sheet's locked sealed
    // (780/920/1030/1115 min-color). 256 trimmed 190→185 and 2TB 410→390
    // so sealed-locked stays ABOVE Excellent T-Mobile (monotonic sweep
    // 2026-07-14: 2TB sealed $1015 sat below Excellent tmo $1030).
    sealedLocked: { "256": 180, "512": 195, "1tb": 320, "2tb": 385 },
  },
  // ip17air (owner 2026-07-14: Air anchors to ItsWorthMore − $100, NOT the
  // buyer sheet — the sheet craters on Airs and they exit elsewhere). Gaps
  // mirror IWM's live carrier deltas (scraped 2026-07-14: used AT&T −100
  // −100 unlock-question, T-Mobile −125 −100; broken −50/−75 + −50; sealed
  // −50/−75 + −300) with the standing tmo +25 / att −35 split applied.
  // Unlocked cells already sit within $100 of IWM (mint −45/−5/+20 by
  // tier) so they stay put; these gaps land locked offers inside the
  // owner's IWM−100 floor. 1TB used-locked runs slightly over the buyer
  // sheet's locked column: accepted (see checker). AT&T (and Verizon-
  // locked, which rides the att gap) + Other docked a further $25 on
  // owner's follow-up ("bit too high with att verizon and others −25");
  // T-Mobile untouched.
  ip17air: {
    used: { att: 260, tmobile: 200, other: 300 },
    // broken.other matches used.other — a smaller broken gap let a BROKEN
    // other-carrier Air quote above a FAIR one once fair floored to $0
    // (2026-07-14 monotonic sweep). Both now floor to manual review.
    broken: { att: 160, tmobile: 100, other: 200 },
    // Per-storage, sized so sealed-locked stays ABOVE Excellent-locked —
    // the flat 390 had a sealed AT&T Air at $261 vs Excellent $300
    // (owner: "we are paying more on excellent than sealed").
    sealedLocked: { "256": 280, "512": 275, "1tb": 240 },
  },
  ip17p: {
    used: { att: 185, tmobile: 50, other: 225 },
    // broken.other raised 200→250: broken-other quoted above fair-other on
    // 512/1TB (2026-07-14 monotonic sweep).
    broken: { att: 85, tmobile: 50, other: 125 },
    // 256 gap cut 160→90: sealed-locked ($450) sat below Excellent
    // T-Mobile ($515). Sealed must top the ladder (monotonic sweep).
    sealedLocked: { "256": 85, "512": 85, "1tb": 50 },
  },
};

// LOCKED OFFERS OFF THE BUYER SHEET (H 11.25). These are the OFFERS themselves
// (bonus included), per storage and condition, because the sheet's locked column
// doesn't track its unlocked one by a flat gap. 0 = manual review. Always the
// sheet's CHEAPEST color. carrierGapForCondition turns them into gaps, so every
// surface agrees. Only listed cells are ruled here; the rest use the gap tables above.
// SEALED phones, here and in PRICE_TABLE (cell = offer - $25): written by
// scripts/sealed-offers.mjs, which holds the amounts ($90 / $80 under the sheet,
// Duo $170) and why. Change them there, not by hand. So are the sealed iPads.
// No `verizon` = a Verizon-locked one pays what an AT&T one does.
// T-Mobile only, owner 2026-12-02: "we can pay extra ... because i can unlock".
// `other` = Other / Prepaid, owner 2026-12-04: "like 40 less not 100". $40 under AT&T and
// locked Verizon, a third under on offers below $120. Rule 15 of check-buyer-sheet.mjs.
// USED IPHONES OFF ATLAS, 2026-12-04 (owner: Atlas for used). Every used row here
// and every used PRICE_TABLE cell of the models in ATLAS_USED
// (scripts/buyer-sheet-data.mjs) follows the 16s' room below. On cheap phones it is
// at most half of what the owner gets, AT&T 42%, and always leaves $40. Under $26 = a hand quote. Better condition, size or model pays more;
// an older model not more than the newer one unless Atlas pays more for it. No
// offer went up and no sealed one moved. Rule 11 of scripts/check-buyer-sheet.mjs.
// 2026-12-08: the used 17 Pro, 17 Pro Max, 18 Pro and 18 Pro Max cells left well under
// that rule (here and in PRICE_TABLE) were raised to it, every carrier; sealed unchanged.
// Also 2026-12-08: locked cells the old flat carrier gap had left near $30 raised to the
// rule, as far as the order checks allow (broken 15 Pro Max, 15 Pro 1TB, 14 Pro Max 1TB,
// 17 512GB, and the 17e 512GB Excellent).
// Atlas read 2026-12-16 evening (AtlasPrices/2026-12-16b): the sheet moved again after the
// morning read. Atlas cut the S25 Ultra / Plus / S25 / FE, S24s, Flip 5 and S23 Ultra / Plus
// (mostly locked, B/C and cracked) and the 18 Pro Max locked Good ($5 on 256GB, $20 on 2TB).
// Every used offer it left over the owner's room came down to the rule, then down the order
// checks. 194 cells came down, none went up, no sealed price moved.
// Atlas read 2026-12-16: Atlas cut the Duo's Fair column, the 18 Pro Max locked and
// Fair / Broken rows, the Fold 7 and S26 locked rows, and the top grades of eight older
// unlocked Galaxys. Every used offer left over the owner's room (or over Atlas itself —
// ten T-Mobile 18 Pro Max cells were) comes down to the rule, every carrier, then down
// the order checks. Nothing went up and no sealed price moved.
// Atlas read 2026-12-08: where its new prices left a
// used offer over that rule (or over Atlas itself), the offer came down to the rule, every
// carrier, then down the order checks (better condition, bigger size, easier carrier).
// Nothing went up. Used Galaxys the same way under rule 14.
// Used T-Mobile, 2026-12-04: up to $100 more on the 17s and 18s and $50 more on the
// 13s to 16s, because he unlocks them for $100 (rule 12; already added below).
// Locked 18s count on Black, $30 under the sheet's Burgundy. The Duo keeps $120 or
// 25%, whichever is more; a broken one is always a hand quote
// (carrierGapForCondition), so its broken cells are 0.
export const SHEET_LOCKED_OFFERS: Record<string, Record<string, Record<string, { tmobile: number; att: number; other: number; verizon?: number }>>> = {
  ipduo: {
    "256": { sealed: { tmobile: 1290, att: 1110, other: 1070 }, mint: { tmobile: 780, att: 580, other: 540 }, good: { tmobile: 755, att: 555, other: 515 }, fair: { tmobile: 605, att: 410, other: 370 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 1350, att: 1170, other: 1130 }, mint: { tmobile: 855, att: 655, other: 615 }, good: { tmobile: 830, att: 630, other: 590 }, fair: { tmobile: 640, att: 455, other: 415 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "1tb": { sealed: { tmobile: 1440, att: 1260, other: 1220 }, mint: { tmobile: 930, att: 730, other: 690 }, good: { tmobile: 905, att: 705, other: 665 }, fair: { tmobile: 675, att: 500, other: 460 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "2tb": { sealed: { tmobile: 1490, att: 1310, other: 1270 }, mint: { tmobile: 1005, att: 805, other: 765 }, good: { tmobile: 980, att: 780, other: 740 }, fair: { tmobile: 710, att: 540, other: 500 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  ip18pm: {
    // Owner, 2026-12-23: 256GB Like New on AT&T / a locked Verizon is his own price, not the Atlas room (OWNER_USED in check-buyer-sheet.mjs).
    // The Atlas refresh leaves it; it only changes on his word.
    "256": { sealed: { tmobile: 820, att: 700, other: 660 }, mint: { tmobile: 705, att: 630, other: 545 }, good: { tmobile: 675, att: 555, other: 515 }, fair: { tmobile: 465, att: 345, other: 305 }, broken: { tmobile: 270, att: 265, other: 225 } },
    "512": { sealed: { tmobile: 905, att: 785, other: 745 }, mint: { tmobile: 755, att: 635, other: 595 }, good: { tmobile: 735, att: 615, other: 575 }, fair: { tmobile: 495, att: 375, other: 335 }, broken: { tmobile: 270, att: 265, other: 225 } },
    "1tb": { sealed: { tmobile: 990, att: 870, other: 830 }, mint: { tmobile: 810, att: 690, other: 650 }, good: { tmobile: 790, att: 670, other: 630 }, fair: { tmobile: 515, att: 395, other: 355 }, broken: { tmobile: 270, att: 265, other: 225 } },
    "2tb": { sealed: { tmobile: 1070, att: 950, other: 910 }, mint: { tmobile: 810, att: 690, other: 650 }, good: { tmobile: 790, att: 670, other: 630 }, fair: { tmobile: 545, att: 425, other: 385 }, broken: { tmobile: 270, att: 265, other: 225 } },
  },
  ip18p: {
    "256": { sealed: { tmobile: 635, att: 615, other: 575 }, mint: { tmobile: 625, att: 515, other: 475 }, good: { tmobile: 605, att: 485, other: 445 }, fair: { tmobile: 440, att: 320, other: 280 }, broken: { tmobile: 260, att: 255, other: 215 } },
    "512": { sealed: { tmobile: 735, att: 715, other: 675 }, mint: { tmobile: 705, att: 585, other: 545 }, good: { tmobile: 675, att: 555, other: 515 }, fair: { tmobile: 470, att: 350, other: 310 }, broken: { tmobile: 260, att: 255, other: 215 } },
    "1tb": { sealed: { tmobile: 800, att: 780, other: 740 }, mint: { tmobile: 775, att: 655, other: 615 }, good: { tmobile: 735, att: 615, other: 575 }, fair: { tmobile: 500, att: 380, other: 340 }, broken: { tmobile: 260, att: 255, other: 215 } },
    "2tb": { sealed: { tmobile: 890, att: 870, other: 830 }, mint: { tmobile: 800, att: 680, other: 640 }, good: { tmobile: 765, att: 645, other: 605 }, fair: { tmobile: 530, att: 410, other: 370 }, broken: { tmobile: 260, att: 255, other: 215 } },
  },
  ip17pm: {
    // Owner, 2026-12-23: 256GB Like New and Good on AT&T / a locked Verizon are his own price, not the Atlas room (OWNER_USED in check-buyer-sheet.mjs).
    // The Atlas refresh leaves it; it only changes on his word.
    "256": { sealed: { tmobile: 730, att: 710, other: 670 }, mint: { tmobile: 625, att: 600, other: 515 }, good: { tmobile: 605, att: 600, other: 475 }, fair: { tmobile: 420, att: 385, other: 345 }, broken: { tmobile: 270, att: 265, other: 225 } },
    // Lifted to the 256GB's price (owner, 2026-12-23) so a bigger size never pays less (price-invariants.ts): Good on AT&T / a locked Verizon.
    "512": { sealed: { tmobile: 940, att: 920, other: 880 }, mint: { tmobile: 680, att: 610, other: 570 }, good: { tmobile: 645, att: 600, other: 510 }, fair: { tmobile: 445, att: 415, other: 375 }, broken: { tmobile: 270, att: 265, other: 225 } },
    "1tb": { sealed: { tmobile: 995, att: 975, other: 935 }, mint: { tmobile: 745, att: 675, other: 635 }, good: { tmobile: 685, att: 605, other: 565 }, fair: { tmobile: 475, att: 465, other: 425 }, broken: { tmobile: 270, att: 265, other: 225 } },
    "2tb": { sealed: { tmobile: 1095, att: 1075, other: 1035 }, mint: { tmobile: 765, att: 730, other: 690 }, good: { tmobile: 730, att: 660, other: 620 }, fair: { tmobile: 525, att: 525, other: 485 }, broken: { tmobile: 430, att: 425, other: 385 } },
  },
  ip17p: {
    // Owner, 2026-12-23: 256GB Like New on AT&T / a locked Verizon is his own price, not the Atlas room (OWNER_USED in check-buyer-sheet.mjs).
    // The Atlas refresh leaves it; it only changes on his word.
    "256": { sealed: { tmobile: 645, att: 630, other: 590 }, mint: { tmobile: 525, att: 480, other: 395 }, good: { tmobile: 505, att: 430, other: 390 }, fair: { tmobile: 340, att: 270, other: 230 }, broken: { tmobile: 250, att: 245, other: 205 } },
    "512": { sealed: { tmobile: 770, att: 770, other: 730 }, mint: { tmobile: 565, att: 495, other: 455 }, good: { tmobile: 545, att: 470, other: 430 }, fair: { tmobile: 360, att: 290, other: 250 }, broken: { tmobile: 260, att: 255, other: 215 } },
    "1tb": { sealed: { tmobile: 870, att: 870, other: 830 }, mint: { tmobile: 625, att: 555, other: 515 }, good: { tmobile: 580, att: 495, other: 455 }, fair: { tmobile: 395, att: 330, other: 290 }, broken: { tmobile: 260, att: 255, other: 215 } },
  },
  ip17air: {
    "256": { sealed: { tmobile: 400, att: 380, other: 340 }, mint: { tmobile: 325, att: 205, other: 165 }, good: { tmobile: 310, att: 190, other: 150 }, fair: { tmobile: 135, att: 70, other: 46 }, broken: { tmobile: 45, att: 40, other: 26 } },
    "512": { sealed: { tmobile: 455, att: 435, other: 395 }, mint: { tmobile: 375, att: 255, other: 215 }, good: { tmobile: 340, att: 220, other: 180 }, fair: { tmobile: 175, att: 75, other: 50 }, broken: { tmobile: 50, att: 45, other: 30 } },
    "1tb": { sealed: { tmobile: 515, att: 515, other: 475 }, mint: { tmobile: 425, att: 305, other: 265 }, good: { tmobile: 380, att: 260, other: 220 }, fair: { tmobile: 195, att: 135, other: 95 }, broken: { tmobile: 120, att: 115, other: 76 } },
  },
  ip17: {
    "256": { sealed: { tmobile: 430, att: 410, other: 370 }, mint: { tmobile: 380, att: 260, other: 220 }, good: { tmobile: 365, att: 250, other: 210 }, fair: { tmobile: 225, att: 175, other: 135 }, broken: { tmobile: 64, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 570, att: 570, other: 530 }, mint: { tmobile: 425, att: 315, other: 275 }, good: { tmobile: 405, att: 300, other: 260 }, fair: { tmobile: 245, att: 215, other: 175 }, broken: { tmobile: 160, att: 155, other: 115 } },
  },
  ip17e: {
    "256": { sealed: { tmobile: 230, att: 210, other: 170 }, mint: { tmobile: 165, att: 0, other: 0 }, good: { tmobile: 145, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 295, att: 275, other: 235 }, mint: { tmobile: 210, att: 105, other: 70 }, good: { tmobile: 175, att: 0, other: 0 }, fair: { tmobile: 65, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  // THE 16 SERIES, every carrier and condition (and their PRICE_TABLE rows).
  // Owner 2026-12-03: new locked ones go to the 2026-11-25 sheet, "use them for
  // new and use atlas for used", "blank use atlas for blank ones" (new unlocked).
  // Sealed: scripts/sealed-offers.mjs. Atlas pays the owner about $10 under its
  // sheet unlocked and $25 locked, so:
  //  - used unlocked: $120 under Atlas; T-Mobile $125, AT&T and locked
  //    Verizon $145; Other / Prepaid $40 under AT&T;
  //  - broken: $60 / $70 / $75 under Grade D, where Atlas lists one;
  //  - an offer that would fall under $50 keeps its old price while that still
  //    clears the buyer's;
  //  - a better condition pays $10 more, Pro and Plus stay $10 under the same
  //    Pro Max, the 16 under the Plus, the 16e under the 16.
  // Prices and checks: scripts/buyer-sheet-data.mjs (ATLAS_16),
  // scripts/check-buyer-sheet.mjs rules 9 and 10.
  ip16pm: {
    // Owner's prices (2026-12-27): Like New, Good and Fair on AT&T / a locked Verizon. Named in OWNER_USED (check-buyer-sheet.mjs rule 17).
    "256": { sealed: { tmobile: 585, att: 565, other: 525 }, mint: { tmobile: 370, att: 345, other: 265 }, good: { tmobile: 350, att: 325, other: 250 }, fair: { tmobile: 250, att: 225, other: 140 }, broken: { tmobile: 130, att: 95, other: 63 } },
    // Lifted to the 256GB's price (owner, 2026-12-27) so a bigger size never pays less (price-invariants.ts): Like New, Good and Fair on AT&T / a locked Verizon.
    "512": { sealed: { tmobile: 655, att: 635, other: 595 }, mint: { tmobile: 385, att: 345, other: 275 }, good: { tmobile: 350, att: 325, other: 255 }, fair: { tmobile: 260, att: 225, other: 150 }, broken: { tmobile: 160, att: 125, other: 85 } },
    // Lifted to the 256GB's price (owner, 2026-12-27) so a bigger size never pays less (price-invariants.ts): Good and Fair on AT&T / a locked Verizon.
    "1tb": { sealed: { tmobile: 735, att: 715, other: 675 }, mint: { tmobile: 425, att: 355, other: 315 }, good: { tmobile: 353, att: 325, other: 275 }, fair: { tmobile: 275, att: 225, other: 165 }, broken: { tmobile: 170, att: 165, other: 125 } },
  },
  ip16p: {
    "128": { sealed: { tmobile: 415, att: 395, other: 355 }, mint: { tmobile: 265, att: 195, other: 155 }, good: { tmobile: 245, att: 175, other: 135 }, fair: { tmobile: 175, att: 105, other: 70 }, broken: { tmobile: 105, att: 85, other: 53 } },
    "256": { sealed: { tmobile: 505, att: 485, other: 445 }, mint: { tmobile: 305, att: 235, other: 195 }, good: { tmobile: 275, att: 205, other: 165 }, fair: { tmobile: 195, att: 125, other: 85 }, broken: { tmobile: 120, att: 85, other: 53 } },
    "512": { sealed: { tmobile: 575, att: 555, other: 515 }, mint: { tmobile: 330, att: 260, other: 220 }, good: { tmobile: 290, att: 220, other: 180 }, fair: { tmobile: 205, att: 135, other: 95 }, broken: { tmobile: 135, att: 115, other: 75 } },
    "1tb": { sealed: { tmobile: 635, att: 615, other: 575 }, mint: { tmobile: 375, att: 310, other: 270 }, good: { tmobile: 340, att: 270, other: 230 }, fair: { tmobile: 255, att: 185, other: 145 }, broken: { tmobile: 150, att: 145, other: 105 } },
  },
  ip16plus: {
    "128": { sealed: { tmobile: 320, att: 320, other: 280 }, mint: { tmobile: 235, att: 165, other: 125 }, good: { tmobile: 210, att: 140, other: 100 }, fair: { tmobile: 130, att: 60, other: 40 }, broken: { tmobile: 70, att: 50, other: 33 } },
    "256": { sealed: { tmobile: 410, att: 410, other: 370 }, mint: { tmobile: 255, att: 185, other: 145 }, good: { tmobile: 235, att: 165, other: 125 }, fair: { tmobile: 150, att: 80, other: 53 }, broken: { tmobile: 90, att: 70, other: 46 } },
    "512": { sealed: { tmobile: 500, att: 500, other: 460 }, mint: { tmobile: 265, att: 195, other: 155 }, good: { tmobile: 240, att: 170, other: 130 }, fair: { tmobile: 160, att: 90, other: 60 }, broken: { tmobile: 100, att: 85, other: 56 } },
  },
  ip16: {
    "128": { sealed: { tmobile: 270, att: 270, other: 230 }, mint: { tmobile: 215, att: 145, other: 105 }, good: { tmobile: 205, att: 135, other: 95 }, fair: { tmobile: 125, att: 55, other: 35 }, broken: { tmobile: 55, att: 40, other: 26 } },
    "256": { sealed: { tmobile: 360, att: 340, other: 300 }, mint: { tmobile: 240, att: 170, other: 130 }, good: { tmobile: 220, att: 150, other: 110 }, fair: { tmobile: 145, att: 75, other: 48 }, broken: { tmobile: 85, att: 65, other: 41 } },
    "512": { sealed: { tmobile: 420, att: 400, other: 360 }, mint: { tmobile: 260, att: 190, other: 150 }, good: { tmobile: 235, att: 165, other: 125 }, fair: { tmobile: 155, att: 85, other: 55 }, broken: { tmobile: 90, att: 80, other: 51 } },
  },
  ip16e: {
    "128": { sealed: { tmobile: 140, att: 120, other: 80 }, mint: { tmobile: 80, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 205, att: 185, other: 145 }, mint: { tmobile: 100, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 270, att: 255, other: 215 }, mint: { tmobile: 105, att: 0, other: 0 }, good: { tmobile: 95, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  ip15pm: {
    "256": { sealed: { tmobile: 425, att: 425, other: 385 }, mint: { tmobile: 275, att: 205, other: 165 }, good: { tmobile: 250, att: 180, other: 140 }, fair: { tmobile: 165, att: 95, other: 63 }, broken: { tmobile: 110, att: 90, other: 58 } },
    "512": { sealed: { tmobile: 475, att: 475, other: 435 }, mint: { tmobile: 295, att: 225, other: 185 }, good: { tmobile: 265, att: 195, other: 155 }, fair: { tmobile: 195, att: 125, other: 85 }, broken: { tmobile: 140, att: 120, other: 80 } },
    "1tb": { sealed: { tmobile: 525, att: 525, other: 485 }, mint: { tmobile: 315, att: 245, other: 205 }, good: { tmobile: 270, att: 200, other: 160 }, fair: { tmobile: 215, att: 145, other: 105 }, broken: { tmobile: 170, att: 140, other: 100 } },
  },
  ip15p: {
    "128": { sealed: { tmobile: 265, att: 265, other: 225 }, mint: { tmobile: 220, att: 150, other: 110 }, good: { tmobile: 175, att: 105, other: 70 }, fair: { tmobile: 130, att: 75, other: 50 }, broken: { tmobile: 47, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 315, att: 315, other: 275 }, mint: { tmobile: 240, att: 170, other: 130 }, good: { tmobile: 220, att: 150, other: 110 }, fair: { tmobile: 150, att: 80, other: 53 }, broken: { tmobile: 67, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 365, att: 365, other: 325 }, mint: { tmobile: 260, att: 190, other: 150 }, good: { tmobile: 240, att: 170, other: 130 }, fair: { tmobile: 165, att: 95, other: 63 }, broken: { tmobile: 80, att: 0, other: 0 } },
    "1tb": { sealed: { tmobile: 410, att: 410, other: 370 }, mint: { tmobile: 280, att: 220, other: 180 }, good: { tmobile: 260, att: 190, other: 150 }, fair: { tmobile: 180, att: 110, other: 73 }, broken: { tmobile: 120, att: 105, other: 65 } },
  },
  ip15plus: {
    "128": { sealed: { tmobile: 245, att: 245, other: 205 }, mint: { tmobile: 140, att: 75, other: 50 }, good: { tmobile: 135, att: 70, other: 45 }, fair: { tmobile: 70, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 295, att: 295, other: 255 }, mint: { tmobile: 155, att: 85, other: 56 }, good: { tmobile: 140, att: 75, other: 50 }, fair: { tmobile: 85, att: 0, other: 0 }, broken: { tmobile: 32, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 375, att: 375, other: 335 }, mint: { tmobile: 155, att: 85, other: 56 }, good: { tmobile: 140, att: 75, other: 50 }, fair: { tmobile: 85, att: 53, other: 35 }, broken: { tmobile: 40, att: 0, other: 0 } },
  },
  ip15: {
    "128": { sealed: { tmobile: 195, att: 195, other: 155 }, mint: { tmobile: 130, att: 65, other: 43 }, good: { tmobile: 120, att: 60, other: 38 }, fair: { tmobile: 40, att: 30, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 260, att: 260, other: 220 }, mint: { tmobile: 135, att: 70, other: 46 }, good: { tmobile: 125, att: 65, other: 41 }, fair: { tmobile: 45, att: 35, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 310, att: 310, other: 270 }, mint: { tmobile: 135, att: 70, other: 46 }, good: { tmobile: 125, att: 65, other: 41 }, fair: { tmobile: 45, att: 35, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  ip14pm: {
    "128": { sealed: { tmobile: 265, att: 232, other: 192 }, mint: { tmobile: 210, att: 140, other: 100 }, good: { tmobile: 190, att: 120, other: 80 }, fair: { tmobile: 115, att: 70, other: 46 }, broken: { tmobile: 33, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 280, att: 259, other: 219 }, mint: { tmobile: 230, att: 160, other: 120 }, good: { tmobile: 210, att: 140, other: 100 }, fair: { tmobile: 120, att: 80, other: 53 }, broken: { tmobile: 51, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 300, att: 268, other: 228 }, mint: { tmobile: 240, att: 170, other: 130 }, good: { tmobile: 220, att: 150, other: 110 }, fair: { tmobile: 135, att: 80, other: 53 }, broken: { tmobile: 69, att: 0, other: 0 } },
    "1tb": { sealed: { tmobile: 310, att: 275, other: 235 }, mint: { tmobile: 240, att: 170, other: 130 }, good: { tmobile: 220, att: 150, other: 110 }, fair: { tmobile: 145, att: 80, other: 53 }, broken: { tmobile: 75, att: 70, other: 46 } },
  },
  ip14p: {
    "128": { sealed: { tmobile: 220, att: 200, other: 160 }, mint: { tmobile: 165, att: 95, other: 63 }, good: { tmobile: 150, att: 80, other: 53 }, fair: { tmobile: 95, att: 60, other: 36 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 235, att: 215, other: 175 }, mint: { tmobile: 180, att: 110, other: 73 }, good: { tmobile: 160, att: 90, other: 60 }, fair: { tmobile: 100, att: 60, other: 40 }, broken: { tmobile: 41, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 250, att: 230, other: 190 }, mint: { tmobile: 195, att: 125, other: 85 }, good: { tmobile: 175, att: 105, other: 70 }, fair: { tmobile: 100, att: 60, other: 40 }, broken: { tmobile: 59, att: 0, other: 0 } },
    "1tb": { sealed: { tmobile: 250, att: 230, other: 190 }, mint: { tmobile: 195, att: 125, other: 85 }, good: { tmobile: 175, att: 105, other: 70 }, fair: { tmobile: 100, att: 60, other: 40 }, broken: { tmobile: 60, att: 0, other: 0 } },
  },
  ip14plus: {
    "128": { sealed: { tmobile: 144, att: 94, other: 62 }, mint: { tmobile: 70, att: 26, other: 0 }, good: { tmobile: 60, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 165, att: 115, other: 76 }, mint: { tmobile: 80, att: 26, other: 0 }, good: { tmobile: 75, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 170, att: 120, other: 80 }, mint: { tmobile: 95, att: 55, other: 36 }, good: { tmobile: 80, att: 0, other: 0 }, fair: { tmobile: 30, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  ip14: {
    "128": { sealed: { tmobile: 40, att: 0, other: 0 }, mint: { tmobile: 30, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 116, att: 66, other: 44 }, mint: { tmobile: 70, att: 0, other: 0 }, good: { tmobile: 60, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 178, att: 128, other: 88 }, mint: { tmobile: 80, att: 50, other: 31 }, good: { tmobile: 60, att: 45, other: 26 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  ip13pm: {
    "128": { sealed: { tmobile: 168, att: 168, other: 128 }, mint: { tmobile: 145, att: 75, other: 50 }, good: { tmobile: 130, att: 65, other: 43 }, fair: { tmobile: 60, att: 45, other: 30 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 186, att: 186, other: 146 }, mint: { tmobile: 155, att: 85, other: 56 }, good: { tmobile: 140, att: 75, other: 50 }, fair: { tmobile: 70, att: 50, other: 33 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 202, att: 200, other: 160 }, mint: { tmobile: 165, att: 95, other: 63 }, good: { tmobile: 140, att: 75, other: 50 }, fair: { tmobile: 70, att: 50, other: 33 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "1tb": { sealed: { tmobile: 218, att: 200, other: 160 }, mint: { tmobile: 165, att: 95, other: 63 }, good: { tmobile: 140, att: 75, other: 50 }, fair: { tmobile: 80, att: 50, other: 33 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  ip13p: {
    "128": { sealed: { tmobile: 126, att: 126, other: 86 }, mint: { tmobile: 115, att: 65, other: 40 }, good: { tmobile: 95, att: 55, other: 33 }, fair: { tmobile: 45, att: 35, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 143, att: 143, other: 103 }, mint: { tmobile: 130, att: 70, other: 46 }, good: { tmobile: 115, att: 65, other: 40 }, fair: { tmobile: 55, att: 40, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 156, att: 156, other: 116 }, mint: { tmobile: 140, att: 75, other: 50 }, good: { tmobile: 125, att: 65, other: 40 }, fair: { tmobile: 55, att: 40, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "1tb": { sealed: { tmobile: 164, att: 164, other: 124 }, mint: { tmobile: 140, att: 75, other: 50 }, good: { tmobile: 125, att: 65, other: 40 }, fair: { tmobile: 65, att: 40, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  ip13: {
    "128": { sealed: { tmobile: 0, att: 0, other: 0 }, mint: { tmobile: 60, att: 40, other: 26 }, good: { tmobile: 50, att: 35, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 160, att: 110, other: 73 }, mint: { tmobile: 70, att: 50, other: 31 }, good: { tmobile: 60, att: 35, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 180, att: 130, other: 90 }, mint: { tmobile: 70, att: 50, other: 31 }, good: { tmobile: 65, att: 45, other: 26 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  ip13mini: {
    "128": { sealed: { tmobile: 35, att: 35, other: 0 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 50, att: 50, other: 33 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 75, att: 75, other: 50 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  ip12pm: {
    "128": { sealed: { tmobile: 111, att: 100, other: 66 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 145, att: 145, other: 105 }, mint: { tmobile: 55, att: 45, other: 30 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 174, att: 174, other: 134 }, mint: { tmobile: 55, att: 45, other: 30 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  ip12p: {
    "128": { sealed: { tmobile: 75, att: 75, other: 50 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 94, att: 94, other: 62 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 104, att: 104, other: 69 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  ip12: {
    "64": { sealed: { tmobile: 0, att: 0, other: 0 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "128": { sealed: { tmobile: 54, att: 54, other: 36 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 59, att: 59, other: 39 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  ip12mini: {
    "64": { sealed: { tmobile: 30, att: 30, other: 0 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "128": { sealed: { tmobile: 38, att: 38, other: 0 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 43, att: 43, other: 28 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  ip11pm: {
    "64": { sealed: { tmobile: 75, att: 75, other: 50 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 94, att: 94, other: 62 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 99, att: 99, other: 66 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  ip11p: {
    "64": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 52, att: 52, other: 34 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 70, att: 70, other: 46 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  ip11: {
    "64": { sealed: { tmobile: 0, att: 0, other: 0 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "128": { sealed: { tmobile: 0, att: 0, other: 0 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 50, att: 40, other: 26 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  // New Galaxys and Pixels: sealed off the same sheet, which pays less for
  // T-Mobile and Verizon than for AT&T on some.
  // USED GALAXYS OFF ATLAS, 2026-12-04, with the room of the used iPhones and only
  // down: every used Galaxy row here and in PRICE_TABLE. Rule 14 of the sheet check.
  // 2026-12-08: unlocked Excellent / Good / Fair on the S24 Ultra, S25 Ultra, S26 Ultra,
  // Z Fold 6 and Z Flip 6 raised to that rule where they sat well under it (see
  // SHEET_UNLOCKED_CONDS); their locked offers here did not move.
  // Also 2026-12-08: broken on the S26 Ultra / S26+ / S26, Z Fold 7, Fold 8, Fold 8 Ultra,
  // Flip 8 and S25 Ultra, every carrier, off Atlas's cracked-glass price (rule 14), $10 under
  // Fair. The broken tier is a clean picture: burn-in, lines and spots are hand quotes.
  // Atlas has one price per model, so every size has the same limit. It is NOT BUYING
  // unlocked A and B on the 2026 models, so Excellent and Good there are the old
  // ItsWorthMore - 10% offers. 0 = a hand quote.
  // S23 to S26 and Fold / Flip 5 to 7 rows are 75 high on purpose: applyGalaxyDrop
  // takes 75 off after this.
  gzfold8u: {
    "256": { sealed: { tmobile: 890, att: 890, verizon: 890, other: 850 }, mint: { tmobile: 710, att: 710, other: 670 }, good: { tmobile: 643, att: 663, other: 623 }, fair: { tmobile: 500, att: 500, other: 460 }, broken: { tmobile: 490, att: 490, other: 450 } },
    "512": { sealed: { tmobile: 960, att: 960, verizon: 960, other: 920 }, mint: { tmobile: 710, att: 710, other: 670 }, good: { tmobile: 670, att: 670, other: 630 }, fair: { tmobile: 500, att: 500, other: 460 }, broken: { tmobile: 490, att: 490, other: 450 } },
    "1tb": { sealed: { tmobile: 999, att: 999, verizon: 999, other: 959 }, mint: { tmobile: 710, att: 710, other: 670 }, good: { tmobile: 670, att: 670, other: 630 }, fair: { tmobile: 500, att: 500, other: 460 }, broken: { tmobile: 490, att: 490, other: 450 } },
  },
  gzfold8: {
    "256": { sealed: { tmobile: 910, att: 910, verizon: 910, other: 870 }, mint: { tmobile: 700, att: 700, other: 660 }, good: { tmobile: 620, att: 640, other: 600 }, fair: { tmobile: 490, att: 490, other: 450 }, broken: { tmobile: 480, att: 480, other: 440 } },
    "512": { sealed: { tmobile: 950, att: 950, verizon: 950, other: 910 }, mint: { tmobile: 700, att: 700, other: 660 }, good: { tmobile: 656, att: 660, other: 620 }, fair: { tmobile: 490, att: 490, other: 450 }, broken: { tmobile: 480, att: 480, other: 440 } },
    "1tb": { sealed: { tmobile: 977, att: 977, verizon: 977, other: 937 }, mint: { tmobile: 700, att: 700, other: 660 }, good: { tmobile: 660, att: 660, other: 620 }, fair: { tmobile: 490, att: 490, other: 450 }, broken: { tmobile: 480, att: 480, other: 440 } },
  },
  gzflip8: {
    "256": { sealed: { tmobile: 430, att: 430, verizon: 430, other: 390 }, mint: { tmobile: 235, att: 235, other: 195 }, good: { tmobile: 200, att: 200, other: 160 }, fair: { tmobile: 135, att: 135, other: 95 }, broken: { tmobile: 125, att: 125, other: 85 } },
    "512": { sealed: { tmobile: 470, att: 470, verizon: 470, other: 430 }, mint: { tmobile: 235, att: 235, other: 195 }, good: { tmobile: 200, att: 200, other: 160 }, fair: { tmobile: 135, att: 135, other: 95 }, broken: { tmobile: 125, att: 125, other: 85 } },
  },
  gs26u: {
    "128": { sealed: { tmobile: 565, att: 565, verizon: 565, other: 525 }, mint: { tmobile: 390, att: 390, other: 350 }, good: { tmobile: 350, att: 350, other: 235 }, fair: { tmobile: 225, att: 225, other: 185 }, broken: { tmobile: 224, att: 224, other: 184 } },
    // Owner, 2026-12-23: 256GB Like New on AT&T / a locked Verizon is his own price: 420 here,
    // less the Galaxy $75, is the $345 he set, not the Atlas room (OWNER_USED in check-buyer-sheet.mjs).
    // The Atlas refresh leaves it; it only changes on his word.
    "256": { sealed: { tmobile: 565, att: 565, verizon: 565, other: 525 }, mint: { tmobile: 390, att: 420, other: 350 }, good: { tmobile: 350, att: 350, other: 235 }, fair: { tmobile: 225, att: 225, other: 185 }, broken: { tmobile: 224, att: 224, other: 184 } },
    // Lifted to the 256GB's price (owner, 2026-12-23) so a bigger size never pays less (price-invariants.ts): Like New on AT&T / a locked Verizon.
    "512": { sealed: { tmobile: 665, att: 665, verizon: 665, other: 625 }, mint: { tmobile: 390, att: 420, other: 350 }, good: { tmobile: 350, att: 350, other: 235 }, fair: { tmobile: 225, att: 225, other: 185 }, broken: { tmobile: 224, att: 224, other: 184 } },
    // Lifted to the 256GB's price (owner, 2026-12-23) so a bigger size never pays less (price-invariants.ts): Like New on AT&T / a locked Verizon.
    "1tb": { sealed: { tmobile: 665, att: 665, verizon: 665, other: 625 }, mint: { tmobile: 390, att: 420, other: 350 }, good: { tmobile: 350, att: 350, other: 235 }, fair: { tmobile: 225, att: 225, other: 185 }, broken: { tmobile: 224, att: 224, other: 184 } },
  },
  gs26: {
    "128": { sealed: { tmobile: 345, att: 345, verizon: 345, other: 230 }, mint: { tmobile: 120, att: 120, other: 80 }, good: { tmobile: 90, att: 90, other: 60 }, fair: { tmobile: 75, att: 75, other: 50 }, broken: { tmobile: 65, att: 65, other: 40 } },
    "256": { sealed: { tmobile: 345, att: 345, verizon: 345, other: 230 }, mint: { tmobile: 120, att: 120, other: 80 }, good: { tmobile: 90, att: 90, other: 60 }, fair: { tmobile: 75, att: 75, other: 50 }, broken: { tmobile: 65, att: 65, other: 40 } },
    "512": { sealed: { tmobile: 385, att: 385, verizon: 385, other: 345 }, mint: { tmobile: 120, att: 120, other: 80 }, good: { tmobile: 90, att: 90, other: 60 }, fair: { tmobile: 75, att: 75, other: 50 }, broken: { tmobile: 65, att: 65, other: 40 } },
  },
  gzfold7: {
    "256": { sealed: { tmobile: 675, att: 695, verizon: 675, other: 635 }, mint: { tmobile: 490, att: 490, other: 450 }, good: { tmobile: 435, att: 435, other: 395 }, fair: { tmobile: 390, att: 390, other: 350 }, broken: { tmobile: 389, att: 389, other: 349 } },
    "512": { sealed: { tmobile: 715, att: 735, verizon: 715, other: 675 }, mint: { tmobile: 490, att: 490, other: 450 }, good: { tmobile: 435, att: 435, other: 395 }, fair: { tmobile: 390, att: 390, other: 350 }, broken: { tmobile: 389, att: 389, other: 349 } },
    "1tb": { sealed: { tmobile: 715, att: 735, verizon: 715, other: 675 }, mint: { tmobile: 490, att: 490, other: 450 }, good: { tmobile: 435, att: 435, other: 395 }, fair: { tmobile: 390, att: 390, other: 350 }, broken: { tmobile: 389, att: 389, other: 349 } },
  },
  gs25u: {
    "256": { sealed: { tmobile: 475, att: 475, verizon: 475, other: 435 }, mint: { tmobile: 170, att: 170, other: 130 }, good: { tmobile: 150, att: 150, other: 110 }, fair: { tmobile: 120, att: 120, other: 80 }, broken: { tmobile: 115, att: 115, other: 79 } },
    "512": { sealed: { tmobile: 505, att: 505, verizon: 505, other: 465 }, mint: { tmobile: 170, att: 170, other: 130 }, good: { tmobile: 150, att: 150, other: 110 }, fair: { tmobile: 120, att: 120, other: 80 }, broken: { tmobile: 115, att: 115, other: 79 } },
    "1tb": { sealed: { tmobile: 505, att: 505, verizon: 505, other: 465 }, mint: { tmobile: 170, att: 170, other: 130 }, good: { tmobile: 150, att: 150, other: 110 }, fair: { tmobile: 120, att: 120, other: 80 }, broken: { tmobile: 115, att: 115, other: 79 } },
  },
  gs25p: {
    "256": { sealed: { tmobile: 325, att: 365, verizon: 325, other: 210 }, mint: { tmobile: 70, att: 70, other: 46 }, good: { tmobile: 60, att: 60, other: 40 }, fair: { tmobile: 45, att: 45, other: 30 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 365, att: 395, verizon: 365, other: 325 }, mint: { tmobile: 70, att: 70, other: 46 }, good: { tmobile: 60, att: 60, other: 40 }, fair: { tmobile: 45, att: 45, other: 30 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gs25edge: {
    "256": { sealed: { tmobile: 230, att: 335, verizon: 230, other: 190 }, mint: { tmobile: 65, att: 65, other: 43 }, good: { tmobile: 45, att: 45, other: 30 }, fair: { tmobile: 40, att: 40, other: 26 }, broken: { tmobile: 0, att: 30, other: 0 } },
    "512": { sealed: { tmobile: 335, att: 365, verizon: 335, other: 220 }, mint: { tmobile: 65, att: 65, other: 43 }, good: { tmobile: 45, att: 45, other: 30 }, fair: { tmobile: 40, att: 40, other: 26 }, broken: { tmobile: 0, att: 35, other: 0 } },
  },
  gs25: {
    "128": { sealed: { tmobile: 160, att: 200, verizon: 160, other: 120 }, mint: { tmobile: 45, att: 45, other: 30 }, good: { tmobile: 40, att: 40, other: 26 }, fair: { tmobile: 25, att: 25, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 190, att: 200, verizon: 190, other: 150 }, mint: { tmobile: 45, att: 45, other: 30 }, good: { tmobile: 40, att: 40, other: 26 }, fair: { tmobile: 25, att: 25, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 190, att: 230, verizon: 190, other: 150 }, mint: { tmobile: 45, att: 45, other: 30 }, good: { tmobile: 40, att: 40, other: 26 }, fair: { tmobile: 25, att: 25, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gzfold6: {
    "256": { sealed: { tmobile: 475, att: 485, verizon: 475, other: 435 }, mint: { tmobile: 165, att: 165, other: 125 }, good: { tmobile: 130, att: 130, other: 90 }, fair: { tmobile: 95, att: 95, other: 63 }, broken: { tmobile: 0, att: 30, other: 0 } },
    "512": { sealed: { tmobile: 505, att: 525, verizon: 505, other: 465 }, mint: { tmobile: 165, att: 165, other: 125 }, good: { tmobile: 130, att: 130, other: 90 }, fair: { tmobile: 95, att: 95, other: 63 }, broken: { tmobile: 0, att: 34, other: 0 } },
    "1tb": { sealed: { tmobile: 505, att: 525, verizon: 505, other: 465 }, mint: { tmobile: 165, att: 165, other: 125 }, good: { tmobile: 130, att: 130, other: 90 }, fair: { tmobile: 95, att: 95, other: 63 }, broken: { tmobile: 0, att: 39, other: 26 } },
  },
  gzflip6: {
    "256": { sealed: { tmobile: 110, att: 160, verizon: 110, other: 73 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 140, att: 190, verizon: 140, other: 100 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gs24u: {
    "256": { sealed: { tmobile: 345, att: 395, verizon: 345, other: 249 }, mint: { tmobile: 125, att: 125, other: 85 }, good: { tmobile: 100, att: 100, other: 66 }, fair: { tmobile: 80, att: 80, other: 53 }, broken: { tmobile: 75, att: 75, other: 50 } },
    "512": { sealed: { tmobile: 375, att: 425, verizon: 375, other: 340 }, mint: { tmobile: 125, att: 125, other: 85 }, good: { tmobile: 100, att: 100, other: 66 }, fair: { tmobile: 80, att: 80, other: 53 }, broken: { tmobile: 75, att: 75, other: 50 } },
    "1tb": { sealed: { tmobile: 375, att: 425, verizon: 375, other: 340 }, mint: { tmobile: 125, att: 125, other: 85 }, good: { tmobile: 100, att: 100, other: 66 }, fair: { tmobile: 80, att: 80, other: 53 }, broken: { tmobile: 75, att: 75, other: 50 } },
  },
  gs24p: {
    "256": { sealed: { tmobile: 130, att: 180, verizon: 130, other: 90 }, mint: { tmobile: 40, att: 40, other: 26 }, good: { tmobile: 35, att: 35, other: 23 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 160, att: 210, verizon: 160, other: 120 }, mint: { tmobile: 40, att: 40, other: 26 }, good: { tmobile: 35, att: 35, other: 23 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  // Owner, 2026-12-06: "lower the other pixels too". The Pixels' carrier-locked sealed
  // ones come down to the sheet less $90 / $80 (scripts/sealed-offers.mjs), and their used
  // locked ones under them: Excellent $10 under sealed, then Good, Fair in steps of $10 or
  // the old step if smaller.
  px10: {
    "128": { sealed: { tmobile: 140, att: 140, verizon: 140, other: 100 }, mint: { tmobile: 130, att: 130, other: 90 }, good: { tmobile: 120, att: 120, other: 80 }, fair: { tmobile: 103, att: 110, other: 73 } },
    "256": { sealed: { tmobile: 170, att: 170, verizon: 170, other: 130 }, mint: { tmobile: 160, att: 160, other: 120 }, good: { tmobile: 150, att: 150, other: 110 }, fair: { tmobile: 121, att: 134, other: 94 } },
  },
  px10a: {
    "128": { sealed: { tmobile: 140, att: 140, verizon: 140, other: 100 }, mint: { tmobile: 130, att: 130, other: 90 }, good: { tmobile: 108, att: 120, other: 80 }, fair: { tmobile: 54, att: 74, other: 49 } },
    "256": { sealed: { tmobile: 170, att: 170, verizon: 170, other: 130 }, mint: { tmobile: 160, att: 160, other: 120 }, good: { tmobile: 126, att: 138, other: 98 }, fair: { tmobile: 72, att: 92, other: 61 } },
  },
  px9pxl: {
    "128": { sealed: { tmobile: 220, att: 220, verizon: 220, other: 180 }, mint: { tmobile: 210, att: 210, other: 170 }, good: { tmobile: 198, att: 200, other: 160 }, fair: { tmobile: 144, att: 164, other: 124 } },
    "256": { sealed: { tmobile: 220, att: 220, verizon: 220, other: 180 }, mint: { tmobile: 210, att: 210, other: 170 }, good: { tmobile: 200, att: 200, other: 160 }, fair: { tmobile: 162, att: 166, other: 126 } },
    "512": { sealed: { tmobile: 240, att: 240, verizon: 240, other: 200 }, mint: { tmobile: 230, att: 230, other: 190 }, good: { tmobile: 205, att: 205, other: 180 }, fair: { tmobile: 166, att: 166, other: 140 } },
    "1tb": { sealed: { tmobile: 240, att: 240, verizon: 240, other: 200 }, mint: { tmobile: 230, att: 230, other: 190 }, good: { tmobile: 205, att: 205, other: 180 }, fair: { tmobile: 166, att: 166, other: 158 } },
  },
  // The 10 Pro XL went by the gap table before 2026-12-06.
  px10pxl: {
    "256": { sealed: { tmobile: 300, att: 300, verizon: 300, other: 260 }, mint: { tmobile: 290, att: 290, other: 250 }, good: { tmobile: 280, att: 280, other: 240 }, fair: { tmobile: 250, att: 270, other: 230 } },
    "512": { sealed: { tmobile: 330, att: 330, verizon: 330, other: 290 }, mint: { tmobile: 320, att: 320, other: 280 }, good: { tmobile: 310, att: 310, other: 270 }, fair: { tmobile: 279, att: 279, other: 260 } },
    "1tb": { sealed: { tmobile: 330, att: 330, verizon: 330, other: 290 }, mint: { tmobile: 320, att: 320, other: 280 }, good: { tmobile: 310, att: 310, other: 270 }, fair: { tmobile: 279, att: 279, other: 260 } },
  },
  // Sealed only; used locked ones go by the gap table (CARRIER_DEDUCTIONS).
  px10p: {
    "128": { sealed: { tmobile: 190, att: 190, verizon: 190, other: 150 } },
    "256": { sealed: { tmobile: 220, att: 220, verizon: 220, other: 180 } },
    "512": { sealed: { tmobile: 220, att: 220, verizon: 220, other: 180 } },
    "1tb": { sealed: { tmobile: 220, att: 220, verizon: 220, other: 180 } },
  },
  px9pfold: {
    "256": { sealed: { tmobile: 250, att: 250, verizon: 250, other: 210 } },
    "512": { sealed: { tmobile: 270, att: 270, verizon: 270, other: 230 } },
  },
  px9p: {
    "128": { sealed: { tmobile: 140, att: 140, verizon: 140, other: 100 }, mint: { tmobile: 130, att: 130, other: 90 }, good: { tmobile: 120, att: 120, other: 80 }, fair: { tmobile: 81, att: 101, other: 67 } },
    "256": { sealed: { tmobile: 140, att: 140, verizon: 140, other: 100 }, mint: { tmobile: 130, att: 130, other: 90 }, good: { tmobile: 120, att: 120, other: 80 }, fair: { tmobile: 108, att: 110, other: 73 } },
    "512": { sealed: { tmobile: 160, att: 160, verizon: 160, other: 120 }, mint: { tmobile: 150, att: 150, other: 110 }, good: { tmobile: 140, att: 140, other: 100 }, fair: { tmobile: 126, att: 130, other: 90 } },
    "1tb": { sealed: { tmobile: 160, att: 160, verizon: 160, other: 120 }, mint: { tmobile: 150, att: 150, other: 110 }, good: { tmobile: 140, att: 140, other: 100 }, fair: { tmobile: 130, att: 130, other: 90 } },
  },
  px9: {
    "128": { sealed: { tmobile: 90, att: 90, verizon: 90, other: 60 }, mint: { tmobile: 80, att: 80, other: 53 }, good: { tmobile: 70, att: 70, other: 46 }, fair: { tmobile: 60, att: 60, other: 40 } },
    "256": { sealed: { tmobile: 110, att: 110, verizon: 110, other: 73 }, mint: { tmobile: 100, att: 100, other: 66 }, good: { tmobile: 90, att: 90, other: 60 }, fair: { tmobile: 80, att: 80, other: 53 } },
  },
  px8p: {
    "128": { sealed: { tmobile: 70, att: 70, verizon: 70, other: 46 }, mint: { tmobile: 60, att: 60, other: 40 }, good: { tmobile: 50, att: 50, other: 33 }, fair: { tmobile: 40, att: 40, other: 26 } },
    "256": { sealed: { tmobile: 90, att: 90, verizon: 90, other: 60 }, mint: { tmobile: 80, att: 80, other: 53 }, good: { tmobile: 70, att: 70, other: 46 }, fair: { tmobile: 60, att: 60, other: 40 } },
    "512": { sealed: { tmobile: 90, att: 90, verizon: 90, other: 60 }, mint: { tmobile: 80, att: 80, other: 53 }, good: { tmobile: 70, att: 70, other: 46 }, fair: { tmobile: 60, att: 60, other: 40 } },
    "1tb": { sealed: { tmobile: 90, att: 90, verizon: 90, other: 60 }, mint: { tmobile: 80, att: 80, other: 53 }, good: { tmobile: 70, att: 70, other: 46 }, fair: { tmobile: 60, att: 60, other: 40 } },
  },
  // No sealed row on these (the S26+, Flip 7, S25 FE and S24 have one since 2026-12-06):
  // a sealed one is the unlocked price less the gap table.
  gs26p: {
    "128": { sealed: { tmobile: 395, att: 395, verizon: 395, other: 355 }, mint: { tmobile: 150, att: 150, other: 110 }, good: { tmobile: 125, att: 125, other: 85 }, fair: { tmobile: 95, att: 95, other: 63 }, broken: { tmobile: 85, att: 85, other: 53 } },
    "256": { sealed: { tmobile: 395, att: 395, verizon: 395, other: 355 }, mint: { tmobile: 150, att: 150, other: 110 }, good: { tmobile: 125, att: 125, other: 85 }, fair: { tmobile: 95, att: 95, other: 63 }, broken: { tmobile: 85, att: 85, other: 53 } },
    "512": { sealed: { tmobile: 435, att: 435, verizon: 435, other: 395 }, mint: { tmobile: 150, att: 150, other: 110 }, good: { tmobile: 125, att: 125, other: 85 }, fair: { tmobile: 95, att: 95, other: 63 }, broken: { tmobile: 85, att: 85, other: 53 } },
  },
  gzflip7: {
    "256": { sealed: { tmobile: 220, att: 220, verizon: 220, other: 180 }, mint: { tmobile: 60, att: 60, other: 40 }, good: { tmobile: 55, att: 55, other: 36 }, fair: { tmobile: 45, att: 45, other: 30 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 325, att: 325, verizon: 325, other: 210 }, mint: { tmobile: 60, att: 60, other: 40 }, good: { tmobile: 55, att: 55, other: 36 }, fair: { tmobile: 45, att: 45, other: 30 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gs25fe: {
    "128": { sealed: { tmobile: 80, att: 80, verizon: 80, other: 53 }, mint: { tmobile: 40, att: 40, other: 28 }, good: { tmobile: 25, att: 25, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 80, att: 80, verizon: 80, other: 53 }, mint: { tmobile: 40, att: 40, other: 28 }, good: { tmobile: 25, att: 25, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 80, att: 80, verizon: 80, other: 53 }, mint: { tmobile: 40, att: 40, other: 28 }, good: { tmobile: 25, att: 25, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gs24: {
    "128": { sealed: { tmobile: 70, att: 90, verizon: 70, other: 46 }, mint: { tmobile: 25, att: 25, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 100, att: 120, verizon: 100, other: 66 }, mint: { tmobile: 25, att: 25, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { sealed: { tmobile: 100, att: 120, verizon: 100, other: 66 }, mint: { tmobile: 25, att: 25, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gzfold5: {
    "256": { mint: { tmobile: 75, att: 75, other: 50 }, good: { tmobile: 70, att: 70, other: 46 }, fair: { tmobile: 60, att: 60, other: 40 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { mint: { tmobile: 75, att: 75, other: 50 }, good: { tmobile: 70, att: 70, other: 46 }, fair: { tmobile: 60, att: 60, other: 40 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "1tb": { mint: { tmobile: 75, att: 75, other: 50 }, good: { tmobile: 70, att: 70, other: 46 }, fair: { tmobile: 60, att: 60, other: 40 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gzflip5: {
    "256": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gs23u: {
    "256": { mint: { tmobile: 80, att: 80, other: 53 }, good: { tmobile: 70, att: 70, other: 46 }, fair: { tmobile: 50, att: 50, other: 33 }, broken: { tmobile: 45, att: 45, other: 10 } },
    "512": { mint: { tmobile: 80, att: 80, other: 53 }, good: { tmobile: 70, att: 70, other: 46 }, fair: { tmobile: 50, att: 50, other: 33 }, broken: { tmobile: 45, att: 45, other: 10 } },
    "1tb": { mint: { tmobile: 80, att: 80, other: 53 }, good: { tmobile: 70, att: 70, other: 46 }, fair: { tmobile: 50, att: 50, other: 33 }, broken: { tmobile: 45, att: 45, other: 10 } },
  },
  gs23p: {
    "128": { mint: { tmobile: 45, att: 45, other: 30 }, good: { tmobile: 40, att: 40, other: 26 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { mint: { tmobile: 45, att: 45, other: 30 }, good: { tmobile: 40, att: 40, other: 26 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { mint: { tmobile: 45, att: 45, other: 30 }, good: { tmobile: 40, att: 40, other: 26 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gs23: {
    "128": { mint: { tmobile: 30, att: 30, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { mint: { tmobile: 30, att: 30, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { mint: { tmobile: 30, att: 30, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gzfold4: {
    "256": { mint: { tmobile: 65, att: 65, other: 43 }, good: { tmobile: 50, att: 50, other: 33 }, fair: { tmobile: 45, att: 45, other: 30 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { mint: { tmobile: 65, att: 65, other: 43 }, good: { tmobile: 50, att: 50, other: 33 }, fair: { tmobile: 45, att: 45, other: 30 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "1tb": { mint: { tmobile: 65, att: 65, other: 43 }, good: { tmobile: 50, att: 50, other: 33 }, fair: { tmobile: 45, att: 45, other: 30 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gzflip4: {
    "128": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gs22u: {
    "128": { mint: { tmobile: 55, att: 55, other: 36 }, good: { tmobile: 45, att: 45, other: 30 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { mint: { tmobile: 55, att: 55, other: 36 }, good: { tmobile: 45, att: 45, other: 30 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { mint: { tmobile: 55, att: 55, other: 36 }, good: { tmobile: 45, att: 45, other: 30 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "1tb": { mint: { tmobile: 55, att: 55, other: 36 }, good: { tmobile: 45, att: 45, other: 30 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gs22p: {
    "128": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gs22: {
    "128": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gs21u: {
    "128": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gs21p: {
    "128": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gs21: {
    "128": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gnote20: {
    "128": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gs20u: {
    "128": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gs20p: {
    "128": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gs20: {
    "base": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gzflip3: {
    "128": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gzfold3: {
    "256": { mint: { tmobile: 45, att: 45, other: 30 }, good: { tmobile: 35, att: 35, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { mint: { tmobile: 45, att: 45, other: 30 }, good: { tmobile: 35, att: 35, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gnote10p: {
    "256": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gnote10: {
    "256": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gnote10p5g: {
    "256": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gzflip7fe: {
    "128": { sealed: { tmobile: 110, att: 110, verizon: 110, other: 73 }, mint: { tmobile: 55, att: 55, other: 35 }, good: { tmobile: 50, att: 50, other: 31 }, fair: { tmobile: 40, att: 40, other: 26 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 110, att: 110, verizon: 110, other: 73 }, mint: { tmobile: 55, att: 55, other: 35 }, good: { tmobile: 50, att: 50, other: 31 }, fair: { tmobile: 40, att: 40, other: 26 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gnote9: {
    "128": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "512": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gs20fe: {
    "128": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gs21fe: {
    "128": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gs23fe: {
    "128": { mint: { tmobile: 30, att: 30, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { mint: { tmobile: 30, att: 30, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  gs24fe: {
    "128": { sealed: { tmobile: 0, att: 0, other: 0 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 0, att: 0, other: 0 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  // 2026-12-06: their sealed locked ones, written by scripts/sealed-offers.mjs (used locked ones go by CARRIER_DEDUCTIONS).
  px9a: {
    "128": { sealed: { tmobile: 55, att: 55, verizon: 55, other: 36 }, mint: { tmobile: 35, att: 35, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 75, att: 75, verizon: 75, other: 50 }, mint: { tmobile: 55, att: 55, other: 36 }, good: { tmobile: 45, att: 45, other: 30 }, fair: { tmobile: 35, att: 35, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  px8: {
    "128": { sealed: { tmobile: 0, att: 0, other: 0 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 0, att: 0, other: 0 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
  px8a: {
    "128": { sealed: { tmobile: 0, att: 0, other: 0 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
    "256": { sealed: { tmobile: 0, att: 0, other: 0 }, mint: { tmobile: 0, att: 0, other: 0 }, good: { tmobile: 0, att: 0, other: 0 }, fair: { tmobile: 0, att: 0, other: 0 }, broken: { tmobile: 0, att: 0, other: 0 } },
  },
};

// Conditions whose UNLOCKED cell is priced off a buyer's sheet (used: Atlas since
// 2026-12-04), and so may run above the ItsWorthMore rule: the approved cell is the
// ceiling instead (iwmRuleCeiling). Sealed 17 Pro Max has its own standing exemption there.
export const SHEET_UNLOCKED_CONDS: Record<string, readonly string[]> = {
  ipduo: ["sealed", "mint", "good", "fair"],
  ip18pm: ["sealed", "mint", "good", "fair"],
  ip18p: ["sealed", "mint", "good", "fair"],
  ip17p: ["sealed"], ip17air: ["sealed"], ip17: ["sealed"], ip17e: ["sealed"],
  // Off the Atlas sheet.
  ip16pm: ["sealed"], ip16p: ["sealed"], ip16plus: ["sealed"], ip16: ["sealed"], ip16e: ["sealed"],
  // Galaxys and Pixels whose sealed price went up on 2026-12-04 (sealed-offers.mjs).
  // Used Galaxys whose unlocked Excellent / Good / Fair were raised to the Atlas rule (rule 14)
  // on 2026-12-08: the old used eBay comp and the ItsWorthMore rule held them under it.
  // Broken on the newest ones (2026-12-08): Atlas's "Cracked / Good LCD" price less the rule-14
  // room, every carrier (their SHEET_LOCKED_OFFERS broken rows too), held $10 under Fair. Every
  // funnel already sends burn-in, lines, spots and a phone that won't turn on to a hand quote.
  gs26u: ["sealed", "fair", "broken"], gs26p: ["broken"], gs26: ["sealed", "broken"], gzfold7: ["sealed", "broken"],
  gzfold8u: ["broken"], gzfold8: ["broken"], gzflip8: ["broken"],
  gs25u: ["sealed", "mint", "good", "broken"], gs25p: ["sealed"], gs25edge: ["sealed"], gs25: ["sealed"],
  gzfold6: ["sealed"], gzflip6: ["sealed", "mint"], gs24u: ["sealed", "mint", "good"], gs24p: ["sealed"],
  px10: ["sealed"], px10a: ["sealed"], px9pxl: ["sealed"], px9p: ["sealed"], px9: ["sealed"], px8p: ["sealed"],
  // PS5s set by the owner (2026-12-08), see the console rows.
  ps5pro: ["sealed", "mint", "good", "fair"], ps5slim: ["sealed", "mint", "good", "fair"], ps5: ["sealed", "mint", "good", "fair"],
  // Xboxes (2026-12-08): the owner's own rows below, no longer held by the July eBay comp.
  xsx: ["sealed", "mint", "good", "fair"], xss: ["sealed", "mint", "good", "fair"],
};

// COLOR, SEALED ONLY. Owner 2026-12-02: "some iphones get more by color we need
// to ask for color on some seal models of 18pm and 17pm on sealed only and do
// the price according to the color". Every sealed price above is the sheet's
// CHEAPEST color; this is what each other color adds (its sheet price minus the
// cheapest one's, H 11.25), so every color keeps the same room under the sheet.
// T-Mobile has its own row where the locked amount would leave under $50 once he
// unlocks it (an unlocked one pays the same in every color).
// No color given (chat, /go, the "up to" headline) = the cheapest one.
// Owner 2026-12-09, on the buyer's new sheet of that day: "Ya lower them". Every color
// now pays its own sheet price less the usual room (the gaps below are that sheet's), and
// his 256GB Burgundy cuts (below) stay the same dollars under it. The old Burgundy offers
// sat over what the buyer now pays ($865 for a locked 256GB Burgundy, against our $870).
// Before that, owner 2026-12-09, sealed 256GB Burgundy 18 Pro Max: "All locked burgundy same price
// except T-Mobile and prepaid 20-30 less". AT&T and a locked Verizon $870 (was $900),
// Other / Prepaid $850 (was $860), T-Mobile its own row: $950 (was $975; "Maybe
// T-Mobile should be 950 to be fair"; T-Mobile Glacier stays $975). Color prices are market
// demand, not the sheet's gap ("math can't fix this"), so these rows need not match it.
// The answer travels inside the storage label, "256 GB (Silver)", so the cart,
// lead, e-mails, offer page and staff view all show it and every server cap
// prices it (quoteDeviceSync reads it back off that label).
export type SealedColor = { id: string; label: string; hex: string };
const SEALED_COLORS: Record<string, SealedColor[]> = {
  ip18pm: [
    { id: "black", label: "Black", hex: "#2b2b2d" },
    { id: "silver", label: "Silver", hex: "#e4e4e2" },
    { id: "glacier", label: "Glacier", hex: "#b9d3e3" },
    { id: "burgundy", label: "Burgundy", hex: "#5e1f2d" },
  ],
  ip17pm: [
    { id: "blue", label: "Blue", hex: "#32374a" },
    { id: "orange", label: "Orange", hex: "#f77e2d" },
    { id: "silver", label: "Silver", hex: "#e4e4e2" },
  ],
};
type ColorAdds = Record<string, Record<string, number>>;
export const SEALED_COLOR_ADDS: Record<string, { locked: ColorAdds; unlocked: ColorAdds; tmobile?: ColorAdds; other?: ColorAdds }> = {
  ip18pm: {
    locked: {
      "256": { silver: 45, glacier: 55, burgundy: 75 },
      "512": { silver: 35, glacier: 35, burgundy: 75 },
      "1tb": { silver: 30, glacier: 30, burgundy: 30 },
      "2tb": { silver: 30, glacier: 30, burgundy: 30 },
    },
    // his Burgundy rule still holds, under the new gap: AT&T and a locked Verizon $30 under it,
    // Prepaid $10 more under its own, T-Mobile $25 under (OWNER_COLOR_CUTS in check-buyer-sheet.mjs)
    tmobile: { "256": { silver: 45, glacier: 55, burgundy: 80 } },
    other: { "256": { silver: 45, glacier: 55, burgundy: 95 } },
    unlocked: { "256": { burgundy: 10 }, "512": { burgundy: 10 }, "1tb": { burgundy: 30 }, "2tb": { burgundy: 30 } },
  },
  ip17pm: {
    locked: {
      "256": { orange: 0, silver: 60 },
      "512": { orange: 10, silver: 20 },
      "1tb": { orange: 10, silver: 20 },
      "2tb": { orange: 10, silver: 20 },
    },
    unlocked: { "256": { silver: 10 }, "512": { silver: 10 }, "1tb": { silver: 30 }, "2tb": { silver: 30 } },
  },
};
type ColorSpec = { modelId: string; storage?: string; condition?: string; carrier?: string; carrierLocked?: boolean };
function sealedColorRow(o: ColorSpec): Record<string, number> | undefined {
  if (o.condition !== "sealed" || !o.storage) return undefined;
  const locked = o.carrier === "verizon" ? !!o.carrierLocked : o.carrier !== "unlocked";
  const adds = SEALED_COLOR_ADDS[o.modelId];
  const own = o.carrier === "tmobile" ? adds?.tmobile : o.carrier === "other" ? adds?.other : undefined;
  return own?.[o.storage] ?? adds?.[locked ? "locked" : "unlocked"][o.storage];
}
/** The colors to ask about — empty unless this exact sealed phone pays by color. */
export function sealedColorOptions(o: ColorSpec): SealedColor[] {
  return sealedColorRow(o) ? SEALED_COLORS[o.modelId] : [];
}
/** Dollars this color adds to the sealed offer. */
export function sealedColorAdd(o: ColorSpec & { color?: string | null }): number {
  return (o.color && sealedColorRow(o)?.[o.color]) || 0;
}
// Any color name in brackets at the end: the sealed colors above and the ones asked only
// for the picture (app/data/color-images.ts), "256 GB (Black Titanium)". Only the ones in
// SEALED_COLOR_ADDS change an offer; any other gives sealedColorAdd 0.
const COLOR_TAG = /\s*\(([a-z][a-z .'-]*)\)\s*$/i;
/** "256 GB (Silver)" → "silver"; null when the label names no color. */
export function sealedColorFromText(s: unknown): string | null {
  return (typeof s === "string" && s.match(COLOR_TAG)?.[1].toLowerCase()) || null;
}
/** "256 GB (Silver)" → " (Silver)" ("" without one) — to keep it on an edit. */
export function sealedColorTag(s: unknown): string {
  return (typeof s === "string" && s.match(COLOR_TAG)?.[0]) || "";
}

const HAND_QUOTE_UNLOCKED_USED = new Set(["gs26", "gs26p", "gs26u", "gzfold7", "gzfold8", "gzfold8u", "gzflip7", "gzflip8"]);

// Resolve the carrier gap for a (model, carrier, condition, storage).
// Returns null when the model has no condition-dependent entry (callers
// fall back to the flat CARRIER_DEDUCTIONS). `manual: true` means don't
// auto-quote this combo (sealed+locked on a storage tier with no gap).
export function carrierGapForCondition(
  modelId: string,
  carrier: string | undefined,
  conditionId: string | undefined,
  verizonLocked: boolean,
  storageId?: string | undefined,
): { gap: number; manual: boolean } | null {
  const c = carrier === "verizon" ? (verizonLocked ? "att" : "unlocked") : (carrier || "unlocked");
  // Damaged Duos are quoted by hand (owner 2026-12-04).
  if (modelId === "ipduo" && conditionId === "broken") return { gap: 0, manual: true };
  // The buyer sheet says "ASK" for a sealed unlocked Duo 2TB.
  if (modelId === "ipduo" && storageId === "2tb" && conditionId === "sealed" && c === "unlocked") return { gap: 0, manual: true };
  // Atlas is not buying these unlocked in Excellent or Good, so their cells
  // still carried older offers above what Atlas pays for the locked phone.
  // The owner prices them by hand (2026-12-10).
  if (c === "unlocked" && (conditionId === "mint" || conditionId === "good") && HAND_QUOTE_UNLOCKED_USED.has(modelId)) return { gap: 0, manual: true };
  const sheet = storageId != null && conditionId != null ? SHEET_LOCKED_OFFERS[modelId]?.[storageId]?.[conditionId] : undefined;
  if (sheet && c !== "unlocked") {
    const offer = (carrier === "verizon" ? sheet.verizon : sheet[c as keyof typeof sheet]) ?? sheet.att;
    const cell = PRICE_TABLE[modelId]?.[storageId!]?.[conditionId!];
    return offer > 0 && cell != null ? { gap: cell + 25 - offer, manual: false } : { gap: 0, manual: true };
  }
  const m = CARRIER_GAPS_BY_COND[modelId];
  if (!m) return null;
  if (c === "unlocked") return { gap: 0, manual: false };
  if (conditionId === "sealed") {
    const g = storageId != null ? m.sealedLocked[storageId] : undefined;
    if (g === undefined) return { gap: 0, manual: true };
    return { gap: c === "other" ? g + 40 : g, manual: false };
  }
  const tier = conditionId === "broken" ? m.broken : m.used;
  return { gap: tier[c] ?? tier.att ?? 0, manual: false };
}

// Minimum offer threshold — below this we lose money on shipping + processing.
// Devices below this get "Manual review & custom quote" instead of a dollar amount.
export const MIN_OFFER = 25;

// Sealed (brand-new, unopened) devices resell as new and TCC always pays a flat
// premium over a like-new (mint) unit for them (owner rule 2026-07-06: "always
// an extra 40-50 for sealed"). The per-cell `sealed` column in PRICE_TABLE is
// inconsistent (deltas over mint ranged −7 to +465), so the engine ignores it
// and derives sealed = mint price + SEALED_PREMIUM, guaranteed past the resell
// margin cap. Midpoint of the owner's 40-50 range.
export const SEALED_PREMIUM = 45;

// High-value devices that require manual review before payout.
// Quote is shown to customer but backend flags the lead for owner approval.
export const MANUAL_REVIEW_DEVICES = new Set([
  "macstudiom4m", "macprom2u", "macstudiom4u",
  "mbp14m3", "mbp16m3", "mbp16_m5pmax_2026",
  "macstudiom2m", "mbp16m4", "mba_m5_2026",
  "macstudiom2u", "macminim4", "gztrifold",
]);

export const PRICE_TABLE: Record<string, Record<string, Record<string, number>>> = {
  ip11: {
    "128": { broken: 0, fair: 0, good: 25, mint: 35, sealed: 95 },
    "256": { broken: 0, fair: 0, good: 25, mint: 35, sealed: 105 },
    "64": { broken: 0, fair: 0, good: 20, mint: 25, sealed: 80 } },
  ip11p: {
    "256": { broken: 0, fair: 0, good: 30, mint: 40, sealed: 70 },
    "512": { broken: 0, fair: 5, good: 40, mint: 45, sealed: 85 },
    "64": { broken: 0, fair: 0, good: 25, mint: 30, sealed: 55 } },
  ip11pm: {
    "256": { broken: 0, fair: 25, good: 45, mint: 55, sealed: 100 },
    "512": { broken: 0, fair: 35, good: 55, mint: 60, sealed: 115 },
    "64": { broken: 0, fair: 15, good: 40, mint: 45, sealed: 85 } },
  ip12: {
    "128": { broken: 0, fair: 0, good: 44, mint: 50, sealed: 101 },
    "256": { broken: 0, fair: 0, good: 44, mint: 55, sealed: 115 },
    "64": { broken: 0, fair: 0, good: 35, mint: 40, sealed: 90 } },
  ip12mini: {
    "128": { broken: 0, fair: 0, good: 25, mint: 30, sealed: 60 },
    "256": { broken: 0, fair: 0, good: 30, mint: 35, sealed: 70 },
    "64": { broken: 0, fair: 0, good: 7, mint: 25, sealed: 45 } },
  ip12p: {
    "128": { broken: 0, fair: 5, good: 55, mint: 60, sealed: 130 },
    "256": { broken: 0, fair: 15, good: 60, mint: 70, sealed: 145 },
    "512": { broken: 0, fair: 15, good: 65, mint: 75, sealed: 160 } },
  ip12pm: {
    "128": { broken: 0, fair: 30, good: 70, mint: 80, sealed: 170 },
    "256": { broken: 10, fair: 35, good: 85, mint: 100, sealed: 190 },
    "512": { broken: 15, fair: 35, good: 100, mint: 115, sealed: 205 } },
  ip13: {
    "128": { broken: 5, fair: 25, good: 60, mint: 65, sealed: 164 },
    "256": { broken: 15, fair: 30, good: 65, mint: 75, sealed: 191 },
    "512": { broken: 15, fair: 30, good: 70, mint: 80, sealed: 209 } },
  ip13mini: {
    "128": { broken: 0, fair: 0, good: 35, mint: 45, sealed: 85 },
    "256": { broken: 0, fair: 5, good: 45, mint: 50, sealed: 100 },
    "512": { broken: 0, fair: 5, good: 50, mint: 55, sealed: 110 } },
  ip13p: {
    "128": { broken: 25, fair: 45, good: 110, mint: 130, sealed: 217 },
    "1tb": { broken: 43, fair: 55, good: 155, mint: 175, sealed: 255 },
    "256": { broken: 38, fair: 50, good: 130, mint: 150, sealed: 234 },
    "512": { broken: 40, fair: 55, good: 145, mint: 165, sealed: 247 } },
  ip13pm: {
    "128": { broken: 51, fair: 70, good: 155, mint: 175, sealed: 255 },
    "1tb": { broken: 65, fair: 80, good: 205, mint: 235, sealed: 305 },
    "256": { broken: 56, fair: 75, good: 175, mint: 195, sealed: 273 },
    "512": { broken: 61, fair: 80, good: 195, mint: 215, sealed: 289 } },
  ip14: {
    "128": { broken: 10, fair: 30, good: 65, mint: 70, sealed: 187 },
    "256": { broken: 15, fair: 40, good: 75, mint: 80, sealed: 209 },
    // 512 sealed (256) sat below mint (266). 2026-07-14 monotonic sweep.
    "512": { broken: 15, fair: 40, good: 80, mint: 90, sealed: 241 } },
  ip14p: {
    "128": { broken: 65, fair: 70, good: 140, mint: 155, sealed: 275 },
    "1tb": { broken: 90, fair: 100, good: 190, mint: 205, sealed: 305 },
    "256": { broken: 65, fair: 75, good: 160, mint: 175, sealed: 290 },
    "512": { broken: 80, fair: 90, good: 175, mint: 190, sealed: 305 } },
  ip14plus: {
    "128": { broken: 15, fair: 35, good: 75, mint: 80, sealed: 209 },
    "256": { broken: 20, fair: 45, good: 80, mint: 95, sealed: 254 },
    "512": { broken: 20, fair: 45, good: 95, mint: 110, sealed: 277 } },
  ip14pm: {
    "128": { broken: 80, fair: 90, good: 185, mint: 205, sealed: 320 },
    "1tb": { broken: 110, fair: 120, good: 240, mint: 260, sealed: 365 },
    "256": { broken: 85, fair: 95, good: 205, mint: 225, sealed: 335 },
    "512": { broken: 100, fair: 110, good: 225, mint: 245, sealed: 355 } },
  ip15: {
    "128": { broken: 55, fair: 60, good: 140, mint: 160, sealed: 255 },
    "256": { broken: 60, fair: 70, good: 160, mint: 180, sealed: 305 },
    "512": { broken: 60, fair: 70, good: 180, mint: 200, sealed: 345 } },
  ip15p: {
    "128": { broken: 95, fair: 105, good: 185, mint: 205, sealed: 385 },
    "1tb": { broken: 125, fair: 165, good: 235, mint: 255, sealed: 497 },
    "256": { broken: 120, fair: 130, good: 205, mint: 225, sealed: 430 },
    "512": { broken: 125, fair: 140, good: 225, mint: 245, sealed: 452 } },
  ip15plus: {
    "128": { broken: 60, fair: 65, good: 165, mint: 185, sealed: 295 },
    "256": { broken: 65, fair: 75, good: 185, mint: 205, sealed: 315 },
    "512": { broken: 65, fair: 75, good: 200, mint: 220, sealed: 350 } },
  ip15pm: {
    "1tb": { broken: 155, fair: 190, good: 330, mint: 350, sealed: 544 },
    "256": { broken: 137, fair: 170, good: 280, mint: 300, sealed: 460 },
    "512": { broken: 146, fair: 180, good: 310, mint: 330, sealed: 522 } },
  ip16: {
    // Atlas sheet, 2026-12-03: see the note above SHEET_LOCKED_OFFERS.ip16pm.
    // Stays under the same 16 Plus, also where Atlas pays more for the 16.
    "128": { broken: 115, fair: 140, good: 225, mint: 240, sealed: 365 },
    "256": { broken: 130, fair: 165, good: 245, mint: 260, sealed: 455 },
    "512": { broken: 130, fair: 165, good: 260, mint: 280, sealed: 495 } },
  ip16e: {
    // Atlas sheet, 2026-12-03: see the note above SHEET_LOCKED_OFFERS.ip16pm.
    // Cheap: Fair and broken keep their order first, the full room second.
    "128": { broken: 25, fair: 35, good: 85, mint: 105, sealed: 255 },
    "256": { broken: 25, fair: 35, good: 105, mint: 125, sealed: 305 },
    "512": { broken: 35, fair: 45, good: 125, mint: 145, sealed: 345 } },
  ip16p: {
    // Atlas sheet, 2026-12-03: see the note above SHEET_LOCKED_OFFERS.ip16pm.
    // 128 broken has no Grade D price, so it sits $10 under Fair.
    "128": { broken: 145, fair: 155, good: 265, mint: 285, sealed: 595 },
    "256": { broken: 165, fair: 185, good: 290, mint: 310, sealed: 670 },
    "512": { broken: 165, fair: 195, good: 310, mint: 330, sealed: 740 },
    "1tb": { broken: 175, fair: 235, good: 330, mint: 350, sealed: 810 } },
  ip16plus: {
    // Atlas sheet, 2026-12-03: see the note above SHEET_LOCKED_OFFERS.ip16pm.
    "128": { broken: 120, fair: 150, good: 250, mint: 265, sealed: 415 },
    "256": { broken: 135, fair: 170, good: 275, mint: 290, sealed: 475 },
    "512": { broken: 135, fair: 180, good: 295, mint: 315, sealed: 525 } },
  ip16pm: {
    // Atlas sheet, 2026-12-03: see the note above SHEET_LOCKED_OFFERS.ip16pm.
    // Grade D: the 2026-12-08 sheet lists it for the Max, and broken follows it like the rest.
    "256": { broken: 215, fair: 250, good: 365, mint: 380, sealed: 735 },
    "512": { broken: 225, fair: 270, good: 390, mint: 410, sealed: 845 },
    "1tb": { broken: 230, fair: 285, good: 410, mint: 430, sealed: 905 } },
  ip17: {
    "256": { broken: 155, fair: 200, good: 380, mint: 400, sealed: 560 },
    "512": { broken: 170, fair: 220, good: 420, mint: 440, sealed: 650 } },
  ip17air: {
    "1tb": { broken: 130, fair: 170, good: 465, mint: 485, sealed: 725 },
    "256": { broken: 115, fair: 150, good: 375, mint: 395, sealed: 575 },
    "512": { broken: 120, fair: 170, good: 425, mint: 445, sealed: 655 } },
  ip17e: {
    "256": { broken: 65, fair: 75, good: 175, mint: 195, sealed: 330 },
    "512": { broken: 70, fair: 80, good: 205, mint: 225, sealed: 430 } },
  ip17p: {
    "1tb": { broken: 320, fair: 370, good: 595, mint: 615, sealed: 990 },
    "256": { broken: 280, fair: 325, good: 520, mint: 540, sealed: 780 },
    "512": { broken: 295, fair: 350, good: 560, mint: 580, sealed: 890 } },
  ip17pm: {
    "1tb": { broken: 405, fair: 450, good: 700, mint: 720, sealed: 1120 },
    "256": { broken: 345, fair: 395, good: 620, mint: 640, sealed: 845 },
    "2tb": { broken: 450, fair: 500, good: 720, mint: 740, sealed: 1240 },
    "512": { broken: 390, fair: 420, good: 660, mint: 680, sealed: 1040 } },
  // The 17 Pro Max, 18s and Duo stay OUT of RESELL_ESTIMATES: its margin cap would
  // pull these sheet prices down.
  ipduo: {
    // Sealed: scripts/sealed-offers.mjs. Used: Atlas, see the note above
    // SHEET_LOCKED_OFFERS, less $80 (owner 2026-12-04: "leave maybe extra 80
    // dollar room on duo prices drop fast"). cell = offer - $25 bonus.
    "256": { broken: 0, fair: 580, good: 890, mint: 940, sealed: 1695 },
    "512": { broken: 0, fair: 615, good: 960, mint: 1010, sealed: 1915 },
    "1tb": { broken: 0, fair: 650, good: 1030, mint: 1080, sealed: 2345 },
    "2tb": { broken: 0, fair: 685, good: 1100, mint: 1150, sealed: 0 } },
  gzfold8u: {
    // TEMPORARY (Sonny 2026-09-14): IWM × 0.90 − 25 — replace with Sonny's numbers.
    "256": { broken: 540, fair: 580, good: 718, mint: 853, sealed: 920 },
    "512": { broken: 540, fair: 580, good: 754, mint: 889, sealed: 947 },
    "1tb": { broken: 540, fair: 580, good: 781, mint: 916, sealed: 974 } },
  gzfold8: {
    // TEMPORARY (Sonny 2026-09-14): IWM × 0.90 − 25 — replace with Sonny's numbers.
    "256": { broken: 530, fair: 550, good: 695, mint: 830, sealed: 898 },
    "512": { broken: 530, fair: 550, good: 731, mint: 866, sealed: 925 },
    "1tb": { broken: 530, fair: 550, good: 758, mint: 893, sealed: 952 } },
  gzflip8: {
    // TEMPORARY (Sonny 2026-09-14): IWM × 0.90 − 25 — replace with Sonny's numbers.
    "256": { broken: 115, fair: 125, good: 371, mint: 425, sealed: 466 },
    "512": { broken: 115, fair: 125, good: 385, mint: 439, sealed: 511 } },
  gzflip7fe: {
    // Owner 2026-12-06, "lower the flip 7 fe" and "Lower used too": sealed from
    // scripts/sealed-offers.mjs, Excellent and Good $10 steps under it. Fair and
    // broken as they were (IWM × 0.90 − 25, Sonny 2026-09-14).
    "128": { broken: 10, fair: 30, good: 65, mint: 75, sealed: 85 },
    "256": { broken: 10, fair: 30, good: 65, mint: 75, sealed: 85 } },
  ip18pm: {
    // Sealed: scripts/sealed-offers.mjs. Used: Atlas, see the note above
    // SHEET_LOCKED_OFFERS. cell = offer - $25 bonus.
    "256": { broken: 405, fair: 575, good: 870, mint: 895, sealed: 1045 },
    "512": { broken: 415, fair: 615, good: 1020, mint: 1045, sealed: 1240 },
    "1tb": { broken: 415, fair: 625, good: 1220, mint: 1245, sealed: 1560 },
    "2tb": { broken: 425, fair: 665, good: 1570, mint: 1595, sealed: 1860 } },
  ip18p: {
    // Sealed: scripts/sealed-offers.mjs. Used: Atlas, see the note above
    // SHEET_LOCKED_OFFERS. cell = offer - $25 bonus.
    "256": { broken: 345, fair: 475, good: 725, mint: 745, sealed: 920 },
    "512": { broken: 345, fair: 515, good: 870, mint: 895, sealed: 1080 },
    "1tb": { broken: 345, fair: 535, good: 1065, mint: 1090, sealed: 1380 },
    "2tb": { broken: 355, fair: 575, good: 1165, mint: 1190, sealed: 1570 } },
  // === SAMSUNG S SERIES (10% below IWM) ===
  gs24: {
    "128": { broken: 0, fair: 0, good: 45, mint: 55, sealed: 65 },
    "256": { broken: 0, fair: 0, good: 50, mint: 60, sealed: 95 },
    // 512 was a copy of the 128 row (no broken cell) — a 512 quoted UNDER
    // a 256. Extended above the 256 row (~+12%/tier). 2026-07-14 monotonic sweep.
    "512": { broken: 0, fair: 0, good: 50, mint: 60, sealed: 95 } },
  gs24u: {
    "1tb": { broken: 55, fair: 60, good: 180, mint: 205, sealed: 450 },
    "256": { broken: 55, fair: 60, good: 180, mint: 205, sealed: 420 },
    "512": { broken: 55, fair: 60, good: 180, mint: 205, sealed: 450 } },
  gs25: {
    "128": { broken: 20, fair: 25, good: 30, mint: 45, sealed: 175 },
    "256": { broken: 20, fair: 25, good: 30, mint: 45, sealed: 175 },
    // 512 was a copy of the 128 row — quoted under the 256. Extended above
    // the 256 row. 2026-07-14 monotonic sweep.
    "512": { broken: 20, fair: 25, good: 30, mint: 45, sealed: 205 } },
  gs25p: {
    "256": { broken: 45, fair: 50, good: 80, mint: 105, sealed: 340 },
    "512": { broken: 45, fair: 50, good: 80, mint: 105, sealed: 370 } },
  gs25u: {
    "1tb": { broken: 105, fair: 110, good: 330, mint: 350, sealed: 490 },
    "256": { broken: 105, fair: 110, good: 330, mint: 350, sealed: 450 },
    "512": { broken: 105, fair: 110, good: 330, mint: 350, sealed: 490 } },
  gs26: {
    // S26 has no real 128GB tier — mirror 256 so mislabeled "128gb" listings still price right.
    "128": { broken: 115, fair: 125, good: 342, mint: 405, sealed: 430 },
    "256": { broken: 115, fair: 125, good: 342, mint: 405, sealed: 430 },
    "512": { broken: 115, fair: 125, good: 342, mint: 428, sealed: 460 } },
  gs26p: {
    "128": { broken: 135, fair: 145, good: 387, mint: 450, sealed: 470 },
    "256": { broken: 135, fair: 145, good: 387, mint: 450, sealed: 470 },
    "512": { broken: 135, fair: 145, good: 423, mint: 486, sealed: 510 } },
  gs26u: {
    "1tb": { broken: 360, fair: 370, good: 439, mint: 560, sealed: 710 },
    "128": { broken: 360, fair: 370, good: 439, mint: 560, sealed: 610 },
    "256": { broken: 360, fair: 370, good: 439, mint: 560, sealed: 610 },
    "512": { broken: 360, fair: 370, good: 439, mint: 560, sealed: 710 } },
  // === SAMSUNG Z SERIES ===
  gzflip5: {
    "256": { broken: 0, fair: 0, good: 75, mint: 80, sealed: 202 },
    "512": { broken: 0, fair: 0, good: 75, mint: 80, sealed: 248 } },
  gzflip6: {
    "256": { broken: 0, fair: 0, good: 55, mint: 70, sealed: 330 },
    "512": { broken: 0, fair: 0, good: 55, mint: 70, sealed: 360 } },
  gzflip7: {
    // 2026-12-06: Excellent and Good $10 steps under the sealed one (see the Flip 7 FE).
    "256": { broken: 10, fair: 35, good: 310, mint: 320, sealed: 330 },
    "512": { broken: 10, fair: 35, good: 340, mint: 350, sealed: 360 } },
  gzfold5: {
    "1tb": { broken: 0, fair: 35, good: 165, mint: 175, sealed: 364 },
    "256": { broken: 0, fair: 35, good: 165, mint: 175, sealed: 310 },
    "512": { broken: 0, fair: 35, good: 165, mint: 175, sealed: 338 } },
  gzfold6: {
    "1tb": { broken: 74, fair: 105, good: 305, mint: 330, sealed: 550 },
    "256": { broken: 65, fair: 105, good: 305, mint: 330, sealed: 510 },
    "512": { broken: 69, fair: 105, good: 305, mint: 330, sealed: 550 } },
  gzfold7: {
    "1tb": { broken: 375, fair: 400, good: 693, mint: 738, sealed: 760 },
    "256": { broken: 375, fair: 400, good: 630, mint: 675, sealed: 720 },
    "512": { broken: 375, fair: 400, good: 666, mint: 711, sealed: 760 } },
  gztrifold: {
    "1tb": { broken: 164, fair: 945, good: 1395, mint: 1845, sealed: 2138 },
    "512": { broken: 155, fair: 900, good: 1350, mint: 1800, sealed: 2070 } },
  // === PIXEL (10% below IWM) ===
  px10pxl: {
    "1tb": { broken: 87, fair: 350, good: 375, mint: 385, sealed: 395 },
    "256": { broken: 65, fair: 305, good: 359, mint: 365, sealed: 375 },
    "512": { broken: 74, fair: 336, good: 375, mint: 385, sealed: 395 } },
  px10p: {
    // 2026-12-06: they paid more than the sheet. Sealed from scripts/sealed-offers.mjs;
    // Excellent, Good and Fair in steps under it, locked ones too (see the Flip 7 FE).
    "128": { broken: 43, fair: 190, good: 200, mint: 210, sealed: 215 },
    "1tb": { broken: 56, fair: 205, good: 215, mint: 225, sealed: 235 },
    "256": { broken: 47, fair: 205, good: 215, mint: 225, sealed: 235 },
    "512": { broken: 51, fair: 205, good: 215, mint: 225, sealed: 235 } },
  px10: {
    "128": { broken: 20, fair: 109, good: 139, mint: 155, sealed: 165 },
    "256": { broken: 29, fair: 109, good: 139, mint: 181, sealed: 195 } },
  px9pxl: {
    "128": { broken: 43, fair: 141, good: 180, mint: 231, sealed: 231 },
    "1tb": { broken: 49, fair: 141, good: 180, mint: 231, sealed: 255 },
    "256": { broken: 47, fair: 141, good: 180, mint: 231, sealed: 235 },
    "512": { broken: 47, fair: 141, good: 180, mint: 231, sealed: 255 } },
  px9p: {
    "128": { broken: 20, fair: 116, good: 170, mint: 205, sealed: 215 },
    "1tb": { broken: 25, fair: 134, good: 171, mint: 220, sealed: 235 },
    "256": { broken: 22, fair: 134, good: 171, mint: 205, sealed: 215 },
    "512": { broken: 24, fair: 134, good: 171, mint: 220, sealed: 235 } },
  px9: {
    "128": { broken: 15, fair: 64, good: 85, mint: 112, sealed: 115 },
    "256": { broken: 20, fair: 64, good: 85, mint: 112, sealed: 135 } },
  px8p: {
    "128": { broken: 7, fair: 70, good: 92, mint: 122, sealed: 145 },
    "1tb": { broken: 11, fair: 70, good: 92, mint: 122, sealed: 165 },
    "256": { broken: 8, fair: 70, good: 92, mint: 122, sealed: 165 },
    "512": { broken: 9, fair: 70, good: 92, mint: 122, sealed: 165 } },
  // === CONSOLES (10% below IWM) ===
  // PS5s set by the owner (2026-12-08): sealed for the Pro, the regular disc PS5 (the
  // Slim is the one sold today) and the older 2020 PS5 just under it; the used grades
  // stepped down from sealed in each row's own steps (its old IWM shape: Pro good
  // 0.826 / fair 0.696 of sealed, Slim 0.770 / 0.634, 2020 0.773 / 0.591), to $5.
  // Listed in SHEET_UNLOCKED_CONDS so the resale cap (built on used eBay sales)
  // doesn't hold them down. Digital = x0.92 at the extras step; broken stays a hand
  // quote (the $8 cell is under MIN_OFFER).
  ps5pro: {
    "base": { broken: 8, fair: 590, good: 700, mint: 800, sealed: 850 } },
  ps5slim: {
    "base": { broken: 8, fair: 285, good: 345, mint: 410, sealed: 450 } },
  ps5: {
    "base": { broken: 8, fair: 250, good: 330, mint: 385, sealed: 425 } },
  nsw2: {
    "base": { broken: 45, fair: 162, good: 207, mint: 252, sealed: 288 } },
  nswoled: {
    "base": { broken: 21, fair: 45, good: 90, mint: 126, sealed: 148 } },
  // === AUDIT FIXES — devices that were >15% off with multiplier fallback ===
  gs23u: {
    "1tb": { broken: 35, fair: 40, good: 150, mint: 160, sealed: 310 },
    "256": { broken: 35, fair: 40, good: 150, mint: 160, sealed: 266 },
    "512": { broken: 35, fair: 40, good: 150, mint: 160, sealed: 288 } },
  gs22: {
    "128": { broken: 0, fair: 0, good: 5, mint: 20, sealed: 117 },
    "256": { broken: 0, fair: 0, good: 5, mint: 20, sealed: 135 } },
  gzflip4: {
    "128": { broken: 0, fair: 0, good: 2, mint: 11, sealed: 50 },
    "256": { broken: 0, fair: 0, good: 7, mint: 16, sealed: 54 },
    "512": { broken: 0, fair: 0, good: 7, mint: 16, sealed: 58 } },
  px8: {
    "128": { broken: 0, fair: 0, good: 0, mint: 10, sealed: 30 },
    "256": { broken: 0, fair: 10, good: 20, mint: 30, sealed: 50 } },
  // === AUDIT ROUND 2 — 5 more devices with >15% multiplier error ===
  gs24p: {
    "256": { broken: 0, fair: 40, good: 65, mint: 80, sealed: 310 },
    "512": { broken: 0, fair: 40, good: 65, mint: 80, sealed: 340 } },
  gs21: {
    "128": { broken: 0, fair: 0, good: 0, mint: 10, sealed: 94 },
    "256": { broken: 0, fair: 0, good: 0, mint: 10, sealed: 112 } },
  px7p: {
    "128": { broken: 1, fair: 35, good: 62, mint: 98, sealed: 123 },
    "256": { broken: 2, fair: 48, good: 76, mint: 112, sealed: 132 },
    "512": { broken: 4, fair: 53, good: 80, mint: 116, sealed: 136 } },
  gs20: {
    "base": { broken: 0, fair: 0, good: 0, mint: 0, sealed: 99 } },
  // === FULL IWM SCRAPE — all remaining devices ===
  gnote10: {
    // Note 10 is 256GB-only. Prices = live IWM payout × 0.90 (house rule),
    // scraped 2026-06-19: Broken $10 / Fair $45 / Good $70 / Flawless $80 /
    // Brand New $110. mint=Flawless, sealed=Brand New. (Replaces a malformed
    // entry whose inner keys were condition grades, not storage tiers, so
    // every Note 10 quote was silently falling back to the multiplier path.)
    "256": { broken: 0, fair: 0, good: 0, mint: 5, sealed: 112 } },
  gnote10p: {
    "256": { broken: 0, fair: 0, good: 5, mint: 20, sealed: 148 },
    "512": { broken: 0, fair: 0, good: 5, mint: 20, sealed: 172 } },
  gnote10p5g: {
    "256": { broken: 0, fair: 0, good: 5, mint: 20, sealed: 153 },
    "512": { broken: 0, fair: 0, good: 5, mint: 20, sealed: 176 } },
  gnote20: {
    "128": { broken: 0, fair: 0, good: 5, mint: 15, sealed: 117 },
    "256": { broken: 0, fair: 0, good: 5, mint: 15, sealed: 130 } },
  gnote9: {
    "128": { broken: 0, fair: 0, good: 20, mint: 30, sealed: 113 },
    "512": { broken: 0, fair: 0, good: 20, mint: 30, sealed: 132 } },
  gs20fe: {
    "128": { broken: 0, fair: 0, good: 0, mint: 11, sealed: 90 },
    "256": { broken: 0, fair: 0, good: 0, mint: 20, sealed: 108 } },
  gs20p: {
    "128": { broken: 0, fair: 0, good: 10, mint: 20, sealed: 104 },
    "512": { broken: 0, fair: 0, good: 10, mint: 20, sealed: 130 } },
  gs20u: {
    "128": { broken: 0, fair: 0, good: 25, mint: 35, sealed: 184 },
    "256": { broken: 0, fair: 0, good: 25, mint: 35, sealed: 194 },
    "512": { broken: 0, fair: 0, good: 25, mint: 35, sealed: 202 } },
  gs21fe: {
    "128": { broken: 0, fair: 0, good: 0, mint: 10, sealed: 54 },
    "256": { broken: 0, fair: 0, good: 0, mint: 10, sealed: 72 } },
  gs21p: {
    "128": { broken: 0, fair: 0, good: 5, mint: 15, sealed: 117 },
    "256": { broken: 0, fair: 0, good: 5, mint: 15, sealed: 145 } },
  gs21u: {
    "128": { broken: 0, fair: 0, good: 40, mint: 50, sealed: 126 },
    "256": { broken: 0, fair: 0, good: 40, mint: 50, sealed: 135 },
    "512": { broken: 0, fair: 0, good: 40, mint: 50, sealed: 140 } },
  gs22p: {
    "128": { broken: 0, fair: 0, good: 20, mint: 30, sealed: 171 },
    "256": { broken: 0, fair: 0, good: 20, mint: 30, sealed: 194 } },
  gs22u: {
    "128": { broken: 2, fair: 25, good: 50, mint: 60, sealed: 162 },
    "1tb": { broken: 2, fair: 25, good: 50, mint: 60, sealed: 280 },
    "256": { broken: 2, fair: 25, good: 50, mint: 60, sealed: 204 },
    "512": { broken: 2, fair: 25, good: 50, mint: 60, sealed: 242 } },
  gs23: {
    "128": { broken: 0, fair: 0, good: 34, mint: 35, sealed: 162 },
    "256": { broken: 0, fair: 0, good: 34, mint: 35, sealed: 194 },
    "512": { broken: 0, fair: 0, good: 34, mint: 35, sealed: 207 } },
  gs23fe: {
    "128": { broken: 0, fair: 0, good: 29, mint: 30, sealed: 108 },
    "256": { broken: 0, fair: 0, good: 29, mint: 30, sealed: 126 } },
  gs23p: {
    // 128 had only broken+sealed — the missing conditions silently fell
    // back to the base-multiplier engine. Filled below the 256 row
    // (2026-07-14 completeness invariant).
    "128": { broken: 0, fair: 5, good: 55, mint: 60, sealed: 198 },
    "256": { broken: 0, fair: 5, good: 55, mint: 60, sealed: 225 },
    "512": { broken: 0, fair: 5, good: 55, mint: 60, sealed: 243 } },
  gs24fe: {
    "128": { broken: 0, fair: 0, good: 0, mint: 0, sealed: 20 },
    "256": { broken: 0, fair: 0, good: 0, mint: 0, sealed: 20 } },
  gs25edge: {
    "256": { broken: 25, fair: 30, good: 60, mint: 70, sealed: 310 },
    "512": { broken: 25, fair: 30, good: 60, mint: 70, sealed: 340 } },
  gs25fe: {
    "128": { broken: 0, fair: -5, good: 20, mint: 30, sealed: 105 },
    "256": { broken: 0, fair: -5, good: 20, mint: 30, sealed: 105 },
    // 512GB filled in 2026-05-24 — previously only had broken/sealed which
    // returned undefined for fair/good/mint and crashed quote generation.
    // Interpolated from the 256GB row + a ~10% storage uplift.
    // fair was a "9" typo (99 intended) and broken/sealed sat BELOW the 256
    // row. Re-interpolated 2026-07-14 monotonic sweep.
    "512": { broken: 0, fair: -5, good: 20, mint: 30, sealed: 105 } },
  gzflip3: {
    "128": { broken: 0, fair: 0, good: 2, mint: 11, sealed: 58 },
    "256": { broken: 0, fair: 0, good: 5, mint: 15, sealed: 72 } },
  gzfold3: {
    "256": { broken: 0, fair: 0, good: 55, mint: 70, sealed: 153 },
    "512": { broken: 0, fair: 0, good: 55, mint: 70, sealed: 180 } },
  gzfold4: {
    "1tb": { broken: 0, fair: 25, good: 55, mint: 70, sealed: 270 },
    "256": { broken: 0, fair: 25, good: 55, mint: 70, sealed: 216 },
    "512": { broken: 0, fair: 25, good: 55, mint: 70, sealed: 243 } },
  ipad11: {
    "128": { broken: 32, fair: 81, good: 112, mint: 135, sealed: 285 },
    "256": { broken: 45, fair: 95, good: 121, mint: 140, sealed: 375 },
    "512": { broken: 58, fair: 106, good: 125, mint: 140, sealed: 425 } },
  ipad10: {
    "256": { broken: 32, fair: 79, good: 108, mint: 130, sealed: 140 },
    "64": { broken: 22, fair: 63, good: 99, mint: 126, sealed: 140 } },
  ipad9: {
    "256": { broken: 13, fair: 40, good: 72, mint: 81, sealed: 94 },
    "64": { broken: 9, fair: 27, good: 58, mint: 68, sealed: 86 } },
  ipadair11m2: {
    "128": { broken: 72, fair: 166, good: 212, mint: 243, sealed: 270 },
    "1tb": { broken: 108, fair: 234, good: 269, mint: 294, sealed: 304 },
    "256": { broken: 81, fair: 194, good: 238, mint: 270, sealed: 304 },
    "512": { broken: 94, fair: 225, good: 264, mint: 294, sealed: 304 } },
  ipadair11m3: {
    "128": { broken: 76, fair: 158, good: 216, mint: 261, sealed: 335 },
    "1tb": { broken: 90, fair: 265, good: 322, mint: 366, sealed: 555 },
    "256": { broken: 81, fair: 166, good: 225, mint: 270, sealed: 410 },
    "512": { broken: 86, fair: 212, good: 270, mint: 315, sealed: 505 } },
  ipadair13m2: {
    "128": { broken: 94, fair: 211, good: 251, mint: 294, sealed: 304 },
    // 1tb sealed (446) sat below mint (454). 2026-07-14 monotonic sweep.
    "1tb": { broken: 135, fair: 235, good: 265, mint: 294, sealed: 304 },
    "256": { broken: 117, fair: 221, good: 258, mint: 294, sealed: 304 },
    "512": { broken: 126, fair: 229, good: 261, mint: 294, sealed: 304 } },
  ipadair13m3: {
    "128": { broken: 135, fair: 249, good: 303, mint: 357, sealed: 435 },
    "1tb": { broken: 158, fair: 275, good: 316, mint: 357, sealed: 655 },
    "256": { broken: 144, fair: 255, good: 306, mint: 357, sealed: 535 },
    "512": { broken: 148, fair: 262, good: 309, mint: 357, sealed: 605 } },
  ipadair11m4: {
    "128": { broken: 112, fair: 184, good: 252, mint: 297, sealed: 485 },
    "1tb": { broken: 180, fair: 262, good: 316, mint: 353, sealed: 695 },
    "256": { broken: 135, fair: 220, good: 288, mint: 333, sealed: 565 },
    "512": { broken: 158, fair: 244, good: 309, mint: 353, sealed: 635 } },
  ipadair13m4: {
    "128": { broken: 135, fair: 238, good: 298, mint: 330, sealed: 635 },
    "1tb": { broken: 189, fair: 261, good: 306, mint: 330, sealed: 895 },
    "256": { broken: 153, fair: 245, good: 300, mint: 330, sealed: 765 },
    "512": { broken: 171, fair: 252, good: 302, mint: 330, sealed: 835 } },
  ipadmini6: {
    "256": { broken: 38, fair: 106, good: 136, mint: 152, sealed: 162 },
    "64": { broken: 36, fair: 90, good: 126, mint: 144, sealed: 162 } },
  ipadmini7: {
    "128": { broken: 54, fair: 116, good: 149, mint: 162, sealed: 325 },
    "256": { broken: 63, fair: 122, good: 150, mint: 162, sealed: 405 },
    "512": { broken: 72, fair: 129, good: 152, mint: 162, sealed: 475 } },
  ipadpro11g4: {
    "128": { broken: 90, fair: 238, good: 279, mint: 315, sealed: 342 },
    "1tb": { broken: 104, fair: 374, good: 414, mint: 450, sealed: 567 },
    "256": { broken: 94, fair: 284, good: 324, mint: 360, sealed: 387 },
    "2tb": { broken: 108, fair: 418, good: 459, mint: 495, sealed: 600 },
    "512": { broken: 99, fair: 306, good: 346, mint: 382, sealed: 432 } },
  ipadpro11m4: {
    "1tb": { broken: 148, fair: 486, good: 536, mint: 572, sealed: 825 },
    "256": { broken: 135, fair: 351, good: 400, mint: 436, sealed: 645 },
    "2tb": { broken: 158, fair: 554, good: 603, mint: 639, sealed: 925 },
    "512": { broken: 144, fair: 418, good: 468, mint: 504, sealed: 745 } },
  ipadpro11m5: {
    "1tb": { broken: 248, fair: 549, good: 603, mint: 657, sealed: 1275 },
    "256": { broken: 158, fair: 414, good: 468, mint: 522, sealed: 900 },
    "2tb": { broken: 292, fair: 588, good: 638, mint: 688, sealed: 1335 },
    "512": { broken: 202, fair: 459, good: 513, mint: 567, sealed: 1065 } },
  ipadpro129g6: {
    "128": { broken: 112, fair: 220, good: 270, mint: 351, sealed: 414 },
    "1tb": { broken: 144, fair: 324, good: 374, mint: 454, sealed: 549 },
    "256": { broken: 122, fair: 256, good: 306, mint: 387, sealed: 482 },
    "2tb": { broken: 158, fair: 364, good: 414, mint: 495, sealed: 594 },
    "512": { broken: 126, fair: 274, good: 324, mint: 405, sealed: 504 } },
  ipadpro13m4: {
    "1tb": { broken: 225, fair: 490, good: 540, mint: 585, sealed: 975 },
    "256": { broken: 180, fair: 382, good: 432, mint: 477, sealed: 755 },
    "2tb": { broken: 248, fair: 590, good: 639, mint: 684, sealed: 1075 },
    "512": { broken: 202, fair: 436, good: 486, mint: 531, sealed: 855 } },
  ipadpro13m5: {
    "1tb": { broken: 315, fair: 586, good: 630, mint: 688, sealed: 1350 },
    "256": { broken: 248, fair: 513, good: 567, mint: 639, sealed: 1010 },
    "2tb": { broken: 338, fair: 592, good: 633, mint: 688, sealed: 1435 },
    "512": { broken: 270, fair: 558, good: 612, mint: 684, sealed: 1235 } },
  px10a: {
    "128": { broken: 2, fair: 87, good: 113, mint: 148, sealed: 165 },
    "256": { broken: 11, fair: 87, good: 113, mint: 148, sealed: 195 } },
  px5: {
    "base": { broken: 1, fair: 8, good: 22, mint: 30, sealed: 31 } },
  px5a: {
    // broken was 27 — ABOVE fair (22), so claiming worse condition paid more.
    // Lowered to 6 to restore the ladder, derived from the Pixel-family
    // broken/fair ratio (px5 4/18, px6 9/32 ≈ 0.22-0.28 × fair 22). Confirm. (bug fix)
    "base": { broken: 2, fair: 12, good: 35, mint: 44, sealed: 45 } },
  px6: {
    "128": { broken: 1, fair: 22, good: 35, mint: 48, sealed: 69 },
    "256": { broken: 1, fair: 30, good: 44, mint: 58, sealed: 82 } },
  px6p: {
    "128": { broken: 1, fair: 30, good: 58, mint: 71, sealed: 78 },
    "256": { broken: 1, fair: 40, good: 66, mint: 80, sealed: 82 },
    "512": { broken: 1, fair: 44, good: 71, mint: 84, sealed: 87 } },
  px7: {
    "128": { broken: 1, fair: 26, good: 35, mint: 53, sealed: 82 },
    "256": { broken: 1, fair: 35, good: 44, mint: 62, sealed: 92 } },
  px7a: {
    "base": { broken: 1, fair: 35, good: 53, mint: 62, sealed: 82 } },
  px8a: {
    "128": { broken: 0, fair: 0, good: 0, mint: 10, sealed: 30 },
    "256": { broken: 0, fair: 10, good: 20, mint: 30, sealed: 50 } },
  px9a: {
    "128": { broken: 20, fair: 40, good: 50, mint: 60, sealed: 80 },
    "256": { broken: 25, fair: 60, good: 70, mint: 80, sealed: 100 } },
  px9pfold: {
    // 2026-12-06: as the Pixel 10 Pro.
    "256": { broken: 74, fair: 235, good: 245, mint: 255, sealed: 265 },
    "512": { broken: 83, fair: 255, good: 265, mint: 275, sealed: 285 } },
  pxfold: {
    "256": { broken: 7, fair: 80, good: 125, mint: 148, sealed: 172 },
    "512": { broken: 7, fair: 116, good: 161, mint: 184, sealed: 218 } },
  switch: {
    // The "switch" variant card IS the OLED (label "Nintendo Switch OLED",
    // switch-oled.webp, base from IWM switch-oled) — but this row held plain
    // Switch money, underpaying OLED sellers ~30% vs IWM. Mirrors the
    // (card-less) nswoled row = fresh IWM switch-oled x 0.90. 2026-07-13.
    "base": { broken: 21, fair: 45, good: 90, mint: 126, sealed: 148 } },
  switchlite: {
    // fair (9) sat below broken (21) — condition ladder inversion. 2026-07-14.
    "base": { broken: 21, fair: 24, good: 27, mint: 36, sealed: 58 } },
  xone: {
    "base": { broken: 9, fair: 18, good: 31, mint: 49, sealed: 67 } },

  // === MACBOOKS + WATCHES + REMAINING ===
  // Apple Watch — IWM Flawless × 0.85 (watches run at 85%, tighter margin
  // than the 90% used elsewhere — Skywalker 2026-07-05). Base = aluminum /
  // GPS / smallest-case config; titanium / cellular / 46mm / band adds live
  // in APPLE_WATCH_SPECS (also × 0.85). Series 11 / SE 3 added 2026-07-05.
  awu1: {
    "base": { fair: 30, good: 73, mint: 108, sealed: 118 } },
  // Sealed Ultra 2 / 3: $80 / $90 under the 2026-11-25 sheet (owner 2026-12-04).
  awu2: {
    "base": { fair: 82, good: 123, mint: 165, sealed: 300 } },
  awu3: {
    "base": { broken: 43, fair: 158, good: 233, mint: 280, sealed: 410 } }, // sheet $490 on 2026-12-09, less $80
  aws11: {
    "base": { fair: 67, good: 93, mint: 115, sealed: 125 } },
  awse3: {
    "base": { fair: 30, good: 47, mint: 61, sealed: 71 } },
  mba13m3: {
    "1tb": { fair: 320, good: 418, mint: 518, sealed: 562 },
    "2tb": { fair: 432, good: 531, mint: 630, sealed: 675 } },
  mba15m3: {
    "1tb": { fair: 342, good: 441, mint: 540, sealed: 585 },
    "2tb": { fair: 410, good: 508, mint: 608, sealed: 652 } },
  mba_m4_2025: {
    "1tb": { fair: 432, good: 531, mint: 630, sealed: 675 },
    "2tb": { fair: 544, good: 644, mint: 742, sealed: 788 } },
  mba_m5_2026: {
    "1tb": { fair: 544, good: 644, mint: 742, sealed: 788 },
    "2tb": { fair: 634, good: 734, mint: 832, sealed: 878 },
    "4tb": { fair: 837, good: 936, mint: 1035, sealed: 1080 } },
  mbp13m1: {
    "2tb": { fair: 468, good: 558, mint: 626, sealed: 675 } },
  mbp14m2: {
    "2tb": { fair: 544, good: 644, mint: 742, sealed: 788 },
    "4tb": { fair: 680, good: 778, mint: 878, sealed: 922 },
    "8tb": { fair: 860, good: 958, mint: 1058, sealed: 1102 } },
  mbp14m3: {
    "1tb": { fair: 387, good: 486, mint: 585, sealed: 630 },
    "2tb": { fair: 477, good: 576, mint: 675, sealed: 720 },
    "4tb": { fair: 747, good: 846, mint: 945, sealed: 990 },
    "512": { fair: 342, good: 441, mint: 540, sealed: 585 },
    "8tb": { fair: 1242, good: 1341, mint: 1440, sealed: 1485 } },
  mbp16_m5pmax_2026: {
    "2tb": { fair: 1782, good: 1881, mint: 1980, sealed: 2025 } },
  mbp16m2: {
    "2tb": { fair: 702, good: 801, mint: 900, sealed: 945 },
    "4tb": { fair: 927, good: 1026, mint: 1125, sealed: 1170 },
    "8tb": { fair: 1107, good: 1206, mint: 1305, sealed: 1350 } },
  mbp16m3: {
    "2tb": { fair: 927, good: 1026, mint: 1125, sealed: 1170 },
    "4tb": { fair: 1152, good: 1251, mint: 1350, sealed: 1395 },
    "8tb": { fair: 1692, good: 1791, mint: 1890, sealed: 1935 } },
  mbp16m4: {
    "2tb": { fair: 1490, good: 1588, mint: 1688, sealed: 1732 } },
  // Xboxes: listed in SHEET_UNLOCKED_CONDS (2026-12-08), so these rows are the offers;
  // the July used eBay comp no longer caps them. base = 512GB, carbonblack = 1TB.
  xss: {
    "base": { broken: 22, fair: 82, good: 136, mint: 181, sealed: 208 },
    "carbonblack": { broken: 22, fair: 100, good: 163, mint: 208, sealed: 239 } },
  // Apple Watch Series 7-10 / SE 2 — IWM Flawless × 0.85 (see Ultra note above).
  aws10: {
    "base": { fair: 37, good: 63, mint: 86, sealed: 96 } },
  // fair ≈ 0.6 × good (the ratio the priced sibling rows carry) — a missing
  // fair cell fell through to base × 0.852, quoting fair ABOVE good.
  aws7: {
    "base": { fair: 0, good: 0, mint: 30, sealed: 40 } },
  aws8: {
    "base": { fair: 0, good: 28, mint: 46, sealed: 56 } },
  aws9: {
    "base": { fair: 26, good: 44, mint: 61, sealed: 71 } },
  awse2: {
    "base": { fair: 0, good: 0, mint: 27, sealed: 37 } },
  mba13m2: {
    "1tb": { fair: 194, good: 292, mint: 392, sealed: 436 },
    "256": { fair: 126, good: 225, mint: 324, sealed: 369 },
    "2tb": { fair: 261, good: 360, mint: 459, sealed: 504 },
    "512": { fair: 148, good: 248, mint: 346, sealed: 392 } },
  mba15m2: {
    "1tb": { fair: 320, good: 418, mint: 518, sealed: 562 },
    "256": { fair: 252, good: 351, mint: 450, sealed: 495 },
    "2tb": { fair: 410, good: 508, mint: 608, sealed: 652 },
    "512": { fair: 274, good: 374, mint: 472, sealed: 518 } },
  mbp14_m5_2025: {
    "1tb": { fair: 882, good: 981, mint: 1080, sealed: 1125 },
    "2tb": { fair: 1017, good: 1116, mint: 1215, sealed: 1260 },
    "4tb": { fair: 1242, good: 1341, mint: 1440, sealed: 1485 },
    "512": { fair: 792, good: 891, mint: 990, sealed: 1035 } },
  mbp14_m5pmax_2026: {
    "1tb": { fair: 1062, good: 1161, mint: 1260, sealed: 1305 },
    "2tb": { fair: 1197, good: 1296, mint: 1395, sealed: 1440 },
    "4tb": { fair: 1422, good: 1521, mint: 1620, sealed: 1665 } },
  mbp14m4: {
    "1tb": { fair: 770, good: 868, mint: 968, sealed: 1012 },
    "2tb": { fair: 882, good: 981, mint: 1080, sealed: 1125 },
    "512": { fair: 657, good: 756, mint: 855, sealed: 900 } },
  ps4: {
    "base": { broken: 8, fair: 31, good: 63, mint: 81, sealed: 108 } },
  ps4pro: {
    "base": { broken: 21, fair: 40, good: 72, mint: 90, sealed: 108 } },
  // === WATCHES + DESKTOPS + CONSOLES (IWM scrape) ===
  macminim4p: {
    "1tb": { fair: 626, good: 680, mint: 742, sealed: 788 },
    "256": { fair: 356, good: 410, mint: 472, sealed: 518 },
    "2tb": { fair: 896, good: 950, mint: 1012, sealed: 1058 },
    "512": { fair: 490, good: 544, mint: 608, sealed: 652 } },
  macprom2u: {
    "1tb": { fair: 2340, good: 2745, mint: 3150, sealed: 3420 },
    "2tb": { fair: 2475, good: 2880, mint: 3285, sealed: 3555 },
    "4tb": { fair: 2610, good: 3015, mint: 3420, sealed: 3690 },
    "8tb": { fair: 2880, good: 3285, mint: 3690, sealed: 3960 } },
  macstudiom2u: {
    "1tb": { fair: 675, good: 796, mint: 945, sealed: 1012 },
    "2tb": { fair: 810, good: 932, mint: 1080, sealed: 1148 },
    "4tb": { fair: 1080, good: 1202, mint: 1350, sealed: 1418 },
    "512": { fair: 540, good: 662, mint: 810, sealed: 878 },
    "8tb": { fair: 1260, good: 1382, mint: 1530, sealed: 1598 } },
  macstudiom4u: {
    "1tb": { fair: 1665, good: 1822, mint: 1980, sealed: 2115 },
    "2tb": { fair: 1890, good: 2048, mint: 2205, sealed: 2340 },
    "4tb": { fair: 2160, good: 2318, mint: 2475, sealed: 2610 },
    "512": { fair: 1440, good: 1598, mint: 1755, sealed: 1890 },
    "8tb": { fair: 2520, good: 2678, mint: 2835, sealed: 2970 } },
  pw1: {
    "base": { fair: 4, good: 9, mint: 18, sealed: 32 } },
  imac24m1: {
    "16gbunifiedmemory": { fair: 279, good: 324, mint: 360, sealed: 387 },
    "1tb": { fair: 306, good: 351, mint: 387, sealed: 414 },
    "256": { fair: 234, good: 279, mint: 315, sealed: 342 },
    "512": { fair: 270, good: 315, mint: 351, sealed: 378 },
    "8gbunifiedmemory": { fair: 234, good: 279, mint: 315, sealed: 342 } },
  imac24m3: {
    "16gbunifiedmemory": { fair: 261, good: 333, mint: 405, sealed: 450 },
    "1tb": { fair: 306, good: 378, mint: 450, sealed: 495 },
    "24gbunifiedmemory": { fair: 306, good: 378, mint: 450, sealed: 495 },
    "256": { fair: 216, good: 288, mint: 360, sealed: 405 },
    "512": { fair: 261, good: 333, mint: 405, sealed: 450 },
    "8gbunifiedmemory": { fair: 216, good: 288, mint: 360, sealed: 405 } },
  imac24m4: {
    "16gbunifiedmemory": { fair: 315, good: 428, mint: 518, sealed: 585 },
    "1tb": { fair: 540, good: 652, mint: 742, sealed: 810 },
    "24gbunifiedmemory": { fair: 495, good: 608, mint: 698, sealed: 765 },
    "256": { fair: 315, good: 428, mint: 518, sealed: 585 },
    "512": { fair: 428, good: 540, mint: 630, sealed: 698 } },
  macminim1: {
    "1tb": { fair: 315, good: 342, mint: 360, sealed: 382 },
    "256": { fair: 248, good: 274, mint: 292, sealed: 315 },
    "2tb": { fair: 360, good: 387, mint: 405, sealed: 428 },
    "512": { fair: 270, good: 297, mint: 315, sealed: 338 } },
  macminim2: {
    "16gbunifiedmemory": { fair: 243, good: 297, mint: 360, sealed: 396 },
    "1tb": { fair: 266, good: 320, mint: 382, sealed: 418 },
    "24gbunifiedmemory": { fair: 288, good: 342, mint: 405, sealed: 441 },
    "256": { fair: 198, good: 252, mint: 315, sealed: 351 },
    "2tb": { fair: 333, good: 387, mint: 450, sealed: 486 },
    "512": { fair: 230, good: 284, mint: 346, sealed: 382 },
    "8gbunifiedmemory": { fair: 198, good: 252, mint: 315, sealed: 351 } },
  macminim4: {
    "16gbunifiedmemory": { fair: 356, good: 410, mint: 472, sealed: 518 },
    "1tb": { fair: 626, good: 680, mint: 742, sealed: 788 },
    "24gbunifiedmemory": { fair: 536, good: 590, mint: 652, sealed: 698 },
    "256": { fair: 356, good: 410, mint: 472, sealed: 518 },
    "2tb": { fair: 896, good: 950, mint: 1012, sealed: 1058 },
    "32gbunifiedmemory": { fair: 716, good: 770, mint: 832, sealed: 878 },
    "512": { fair: 490, good: 544, mint: 608, sealed: 652 } },
  macstudiom2m: {
    "1tb": { fair: 675, good: 796, mint: 945, sealed: 1012 },
    "2tb": { fair: 810, good: 932, mint: 1080, sealed: 1148 },
    "32gbunifiedmemory": { fair: 540, good: 662, mint: 810, sealed: 878 },
    "4tb": { fair: 1080, good: 1202, mint: 1350, sealed: 1418 },
    "512": { fair: 540, good: 662, mint: 810, sealed: 878 },
    "64gbunifiedmemory": { fair: 855, good: 976, mint: 1125, sealed: 1192 },
    "8tb": { fair: 1260, good: 1382, mint: 1530, sealed: 1598 } },
  macstudiom4m: {
    "1tb": { fair: 1665, good: 1822, mint: 1980, sealed: 2115 },
    "2tb": { fair: 1890, good: 2048, mint: 2205, sealed: 2340 },
    "36gbunifiedmemory": { fair: 1440, good: 1598, mint: 1755, sealed: 1890 },
    "4tb": { fair: 2160, good: 2318, mint: 2475, sealed: 2610 },
    "512": { fair: 1440, good: 1598, mint: 1755, sealed: 1890 },
    "8tb": { fair: 2520, good: 2678, mint: 2835, sealed: 2970 } },
  pw2: {
    "base": { fair: 4, good: 9, mint: 18, sealed: 32 } },
  // Watch rows are keyed "base" — the funnel skips the storage step for
  // watches, so a row keyed by connectivity slug is unreachable and the
  // quote silently falls to base × universal multipliers (overpaying every
  // non-mint tier). LTE premium comes from the funnel connectivity extra
  // (+$5 Samsung / ×1.10 Pixel), so only the BT/WiFi ladder lives here.
  pw3: {
    "base": { fair: 9, good: 24, mint: 32, sealed: 60 } },
  pw4: {
    "base": { fair: 37, good: 82, mint: 118, sealed: 154 } },
  sgw7: {
    "base": { fair: 5, good: 14, mint: 24, sealed: 37 } },
  sgw8: {
    "base": { fair: 23, good: 50, mint: 68, sealed: 92 } },
  sgw8c: {
    "base": { fair: 54, good: 76, mint: 99, sealed: 122 } },
  sgwu: {
    "base": { fair: 22, good: 58, mint: 90, sealed: 112 } },
  sgwu25: {
    "base": { fair: 72, good: 112, mint: 144, sealed: 176 } },
  switchv2: {
    "base": { broken: 21, fair: 32, good: 50, mint: 76, sealed: 104 } },
  // Listed in SHEET_UNLOCKED_CONDS (2026-12-08): these rows are the offers.
  xsx: {
    "1tb": { broken: 13, fair: 266, good: 342, mint: 410, sealed: 454 },
    "2tb": { broken: 13, fair: 346, good: 400, mint: 477, sealed: 522 } },
  // === SAMSUNG TABLETS (10% below IWM) ===
  stabs11u: {
    "1tb": { broken: 104, fair: 450, good: 549, mint: 594, sealed: 680 },
    "256": { broken: 90, fair: 369, good: 468, mint: 513, sealed: 567 },
    "512": { broken: 99, fair: 414, good: 513, mint: 558, sealed: 621 } },
  stabs11: {
    "128": { broken: 58, fair: 225, good: 288, mint: 324, sealed: 342 },
    "256": { broken: 63, fair: 243, good: 306, mint: 342, sealed: 364 },
    "512": { broken: 68, fair: 261, good: 324, mint: 360, sealed: 387 } },
  stabs10u: {
    "1tb": { broken: 86, fair: 405, good: 454, mint: 490, sealed: 522 },
    "256": { broken: 76, fair: 333, good: 382, mint: 418, sealed: 454 },
    "512": { broken: 81, fair: 378, good: 428, mint: 464, sealed: 490 } },
  stabs9: {
    "128": { broken: 22, fair: 140, good: 189, mint: 216, sealed: 243 },
    "256": { broken: 27, fair: 162, good: 212, mint: 238, sealed: 256 } },
  // === Baked absolute per-condition tables (VR / Drones / Garmin) ===
  // Auto-generated from BASE_PRICED_MODELS base x universal condition
  // multipliers (sealed 1.03 / mint 1.0 / good .969 / fair .852 / broken .5)
  // to retire the runtime multiplier path for these niche devices — same
  // numbers, now sourced from the absolute table like the rest of the funnel.
  // Skywalker 2026-05-28 (option C). Real per-condition IWM data = follow-up.
  avp_m5: { base: { sealed: 1845, mint: 1755, good: 1485, fair: 1080, broken: 0 } },
  avp_m2: { base: { sealed: 1395, mint: 1305, good: 1080, fair: 675, broken: 0 } },
  mq3s256: { base: { sealed: 99, mint: 81, good: 58, fair: 36, broken: 0 } },
  mq3128: { base: { sealed: 72, mint: 54, good: 32, fair: 9, broken: 0 } },
  mq3: { base: { sealed: 202, mint: 180, good: 153, fair: 126, broken: 0 } },
  mq3b: { base: { sealed: 140, mint: 117, good: 90, fair: 63, broken: 0 } },
  mq2256: { base: { sealed: 99, mint: 81, good: 68, fair: 50, broken: 0 } },
  mq2128: { base: { sealed: 63, mint: 45, good: 32, fair: 14, broken: 0 } },
  mqpro: { base: { sealed: 324, mint: 297, good: 270, fair: 198, broken: 0 } },
  dji_mavic_4_pro: { base: { sealed: 1440, mint: 1350, good: 1238, fair: 1012, broken: 0 } },
  dji_mavic_3_pro_cine: { base: { sealed: 1305, mint: 1148, good: 945, fair: 810, broken: 0 } },
  dji_mavic_3_cine: { base: { sealed: 1125, mint: 1035, good: 900, fair: 630, broken: 0 } },
  dji_mavic_3_pro: { base: { sealed: 1125, mint: 968, good: 855, fair: 630, broken: 0 } },
  dji_mavic_3: { base: { sealed: 585, mint: 540, good: 450, fair: 360, broken: 0 } },
  dji_mavic_3_classic: { base: { sealed: 585, mint: 518, good: 450, fair: 369, broken: 0 } },
  dji_mavic_2_pro: { base: { sealed: 252, mint: 207, good: 162, fair: 99, broken: 0 } },
  dji_mavic_2_zoom: { base: { sealed: 248, mint: 202, good: 158, fair: 90, broken: 0 } },
  dji_mavic_pro_platinum: { base: { sealed: 198, mint: 158, good: 122, fair: 76, broken: 0 } },
  dji_mavic_pro: { base: { sealed: 108, mint: 72, good: 50, fair: 22, broken: 0 } },
  dji_mini_4_pro: { base: { sealed: 405, mint: 315, good: 270, fair: 202, broken: 0 } },
  dji_mini_3_pro: { base: { sealed: 243, mint: 198, good: 166, fair: 90, broken: 0 } },
  dji_mini_3: { base: { sealed: 189, mint: 158, good: 117, fair: 72, broken: 0 } },
  dji_mini_2: { base: { sealed: 104, mint: 81, good: 36, fair: 27, broken: 0 } },
  dji_mini_2_se: { base: { sealed: 108, mint: 68, good: 40, fair: 18, broken: 0 } },
  dji_mini_se: { base: { sealed: 68, mint: 54, good: 36, fair: 14, broken: 0 } },
  dji_mavic_mini: { base: { sealed: 63, mint: 40, good: 22, fair: 9, broken: 0 } },
  dji_air_3s: { base: { sealed: 608, mint: 544, good: 490, fair: 382, broken: 0 } },
  dji_air_3: { base: { sealed: 522, mint: 459, good: 414, fair: 333, broken: 0 } },
  dji_air_2s: { base: { sealed: 315, mint: 270, good: 225, fair: 135, broken: 0 } },
  dji_mavic_air_2: { base: { sealed: 180, mint: 144, good: 99, fair: 45, broken: 0 } },
  dji_avata_2: { base: { sealed: 400, mint: 338, good: 288, fair: 216, broken: 0 } },
  dji_avata: { base: { sealed: 238, mint: 194, good: 148, fair: 90, broken: 0 } },
  dji_fpv: { base: { sealed: 315, mint: 248, good: 202, fair: 130, broken: 0 } },
  dji_inspire_2: { base: { sealed: 1058, mint: 990, good: 900, fair: 742, broken: 0 } },
  dji_inspire_1: { base: { sealed: 292, mint: 248, good: 225, fair: 158, broken: 0 } },
  dji_phantom_4_pro_v2: { base: { sealed: 338, mint: 292, good: 256, fair: 202, broken: 0 } },
  dji_phantom_4_pro: { base: { sealed: 216, mint: 189, good: 148, fair: 104, broken: 0 } },
  dji_phantom_4_advanced: { base: { sealed: 140, mint: 104, good: 63, fair: 18, broken: 0 } },
  dji_phantom_4: { base: { sealed: 135, mint: 94, good: 54, fair: 22, broken: 0 } },
  dji_flip: { base: { sealed: 180, mint: 144, good: 104, fair: 32, broken: 0 } },
  dji_spark: { base: { sealed: 68, mint: 45, good: 22, fair: 14, broken: 0 } },
  gfenix8pro: { base: { sealed: 500, mint: 472, good: 428, fair: 387, broken: 0 } },
  gfenix8solar: { base: { sealed: 432, mint: 405, good: 364, fair: 320, broken: 0 } },
  gfenix8amoled: { base: { sealed: 369, mint: 342, good: 284, fair: 198, broken: 0 } },
  gfenixe: { base: { sealed: 230, mint: 202, good: 180, fair: 144, broken: 0 } },
  gfenix7s: { base: { sealed: 171, mint: 144, good: 108, fair: 72, broken: 0 } },
  gfenix7x: { base: { sealed: 153, mint: 126, good: 90, fair: 40, broken: 0 } },
  gfenix7: { base: { sealed: 135, mint: 117, good: 81, fair: 36, broken: 0 } },
  gepixgen2: { base: { sealed: 14, mint: 14, good: 14, fair: 12, broken: 7 } },
  gepixprogen2: { base: { sealed: 14, mint: 14, good: 14, fair: 12, broken: 7 } },
  gforerunner970: { base: { sealed: 328, mint: 306, good: 279, fair: 207, broken: 0 } },
  gforerunner965: { base: { sealed: 212, mint: 189, good: 166, fair: 99, broken: 0 } },
  gforerunner570: { base: { sealed: 202, mint: 180, good: 158, fair: 94, broken: 0 } },
  gforerunner955: { base: { sealed: 158, mint: 135, good: 117, fair: 68, broken: 0 } },
  gforerunner955solar: { base: { sealed: 158, mint: 135, good: 117, fair: 68, broken: 0 } },
  gforerunner265: { base: { sealed: 135, mint: 117, good: 99, fair: 63, broken: 0 } },
  gforerunner265s: { base: { sealed: 135, mint: 117, good: 99, fair: 63, broken: 0 } },
  gforerunner255: { base: { sealed: 90, mint: 76, good: 63, fair: 32, broken: 0 } },
  gforerunner255music: { base: { sealed: 90, mint: 76, good: 63, fair: 32, broken: 0 } },
  gforerunner255s: { base: { sealed: 90, mint: 76, good: 63, fair: 32, broken: 0 } },
  gforerunner255smusic: { base: { sealed: 90, mint: 76, good: 63, fair: 32, broken: 0 } },
  gforerunner165: { base: { sealed: 76, mint: 63, good: 50, fair: 22, broken: 0 } },
  gforerunner165music: { base: { sealed: 76, mint: 63, good: 50, fair: 22, broken: 0 } },
  gforerunner945: { base: { sealed: 72, mint: 54, good: 40, fair: 18, broken: 0 } },
  gforerunner945lte: { base: { sealed: 72, mint: 54, good: 40, fair: 18, broken: 0 } },
  gforerunner245: { base: { sealed: 54, mint: 40, good: 27, fair: 9, broken: 0 } },
  gforerunner245music: { base: { sealed: 54, mint: 40, good: 27, fair: 9, broken: 0 } },
  gforerunner745: { base: { sealed: 36, mint: 22, good: 14, fair: 4, broken: 0 } },
  gvenu2: { base: { sealed: 315, mint: 270, good: 243, fair: 189, broken: 0 } },
  gvenux1: { base: { sealed: 315, mint: 270, good: 243, fair: 189, broken: 0 } },
  gvenu4: { base: { sealed: 225, mint: 198, good: 171, fair: 135, broken: 0 } },
  gvivoactive6: { base: { sealed: 112, mint: 90, good: 72, fair: 40, broken: 0 } },
  gvivoactive5: { base: { sealed: 50, mint: 36, good: 22, fair: 9, broken: 0 } },
  gvivoactive4: { base: { sealed: 27, mint: 18, good: 9, fair: 0, broken: 0 } },
  gvivoactive4s: { base: { sealed: 27, mint: 18, good: 9, fair: 0, broken: 0 } },
  ginstincte: { base: { sealed: 28, mint: 27, good: 26, fair: 23, broken: 14 } },
  ginstinct2: { base: { sealed: 9, mint: 9, good: 9, fair: 8, broken: 4 } },
  ginstinct2s: { base: { sealed: 9, mint: 9, good: 9, fair: 8, broken: 4 } },
  ginstinct2x: { base: { sealed: 9, mint: 9, good: 9, fair: 8, broken: 4 } },
  ginstinct3: { base: { sealed: 9, mint: 9, good: 9, fair: 8, broken: 4 } },
  ginstinctcrossover: { base: { sealed: 9, mint: 9, good: 9, fair: 8, broken: 4 } },
  gapproachs70: { base: { sealed: 198, mint: 180, good: 162, fair: 99, broken: 0 } },
  gapproachs50: { base: { sealed: 135, mint: 117, good: 99, fair: 63, broken: 0 } },
  gapproachs62: { base: { sealed: 108, mint: 90, good: 72, fair: 40, broken: 0 } },
  gapproachs44: { base: { sealed: 94, mint: 81, good: 68, fair: 22, broken: 0 } },
  gapproachs42: { base: { sealed: 68, mint: 54, good: 36, fair: 14, broken: 0 } },
  gdescentg2: { base: { sealed: 230, mint: 207, good: 189, fair: 135, broken: 0 } },
  gdescentmk1: { base: { sealed: 153, mint: 135, good: 117, fair: 63, broken: 0 } },
  gdescentg1: { base: { sealed: 9, mint: 9, good: 9, fair: 8, broken: 4 } },
  gdescentmk2: { base: { sealed: 9, mint: 9, good: 9, fair: 8, broken: 4 } },
  gdescentmk3: { base: { sealed: 9, mint: 9, good: 9, fair: 8, broken: 4 } },
  genduro3: { base: { sealed: 369, mint: 333, good: 306, fair: 252, broken: 0 } },
  genduro2: { base: { sealed: 180, mint: 162, good: 144, fair: 90, broken: 0 } },
  genduroorig: { base: { sealed: 81, mint: 63, good: 45, fair: 22, broken: 0 } },
  gmarqadventurer: { base: { sealed: 171, mint: 135, good: 81, fair: 9, broken: 0 } },
  gmarqathlete: { base: { sealed: 171, mint: 135, good: 81, fair: 9, broken: 0 } },
  gmarqaviator: { base: { sealed: 171, mint: 135, good: 81, fair: 9, broken: 0 } },
  gmarqcaptain: { base: { sealed: 171, mint: 135, good: 81, fair: 9, broken: 0 } },
  gmarqcommander: { base: { sealed: 171, mint: 135, good: 81, fair: 9, broken: 0 } },
  gmarqgolfer: { base: { sealed: 171, mint: 135, good: 81, fair: 9, broken: 0 } },
  gquatix6: { base: { sealed: 19, mint: 18, good: 17, fair: 15, broken: 9 } },
  gquatix7: { base: { sealed: 19, mint: 18, good: 17, fair: 15, broken: 9 } },
  gquatix8: { base: { sealed: 19, mint: 18, good: 17, fair: 15, broken: 9 } },
  glily2: { base: { sealed: 23, mint: 22, good: 21, fair: 19, broken: 11 } },
  glily2active: { base: { sealed: 23, mint: 22, good: 21, fair: 19, broken: 11 } },
  glily2classic: { base: { sealed: 23, mint: 22, good: 21, fair: 19, broken: 11 } },
};

// =========================================================================
// BASE-PRICED MODELS — VR / Drones / Garmin / etc.
// =========================================================================
// Models that use a single `base` price (no storage × condition matrix).
// The customer funnel pulls model.base from its hardcoded variant arrays;
// runtime overrides from /api/admin/prices (baseOverrides field) can swap
// the displayed price without a redeploy. Editor groups these by category.

export type BasePricedModel = {
  category: string;
  label: string;
  base: number;
  inquiryOnly?: boolean;
  image?: string;
};

export const BASE_PRICED_MODELS: Record<string, BasePricedModel> = {
  avp_m5: { category: "VR — Apple", label: "Apple Vision Pro (M5, 2025)", base: 1755, image: "/devices/apple-vision-pro.png" },
  avp_m2: { category: "VR — Apple", label: "Apple Vision Pro (M2, 2024)", base: 1305, image: "/devices/apple-vision-pro.png" },
  mq3s256: { category: "VR — Meta", label: "Meta Quest 3S (256GB)", base: 81, image: "/devices/meta-quest-3s.png" },
  mq3128: { category: "VR — Meta", label: "Meta Quest 3S (128GB)", base: 54, image: "/devices/meta-quest-3s.png" },
  mq3: { category: "VR — Meta", label: "Meta Quest 3 (512GB)", base: 180, image: "/devices/meta-quest-3.png" },
  mq3b: { category: "VR — Meta", label: "Meta Quest 3 (128GB)", base: 117, image: "/devices/meta-quest-3.png" },
  mq2256: { category: "VR — Meta", label: "Meta Quest 2 (256GB)", base: 81, image: "/devices/meta-quest-2.png" },
  mq2128: { category: "VR — Meta", label: "Meta Quest 2 (128GB)", base: 45, image: "/devices/meta-quest-2.png" },
  mqpro: { category: "VR — Meta", label: "Meta Quest Pro", base: 297, image: "/devices/meta-quest-pro.png" },
  // VR headsets without firm auto-pricing — route to inquiry instead of
  // quoting "$0" to the customer. Matches the DJI Phantom 3 pattern
  // below. 2026-05-24.
  valveidx: { category: "VR — Valve", label: "Valve Index Full Kit", base: 0, inquiryOnly: true },
  valveidxhmd: { category: "VR — Valve", label: "Valve Index Headset Only", base: 0, inquiryOnly: true },
  psvr2: { category: "VR — PlayStation", label: "PlayStation VR2", base: 0, inquiryOnly: true },
  psvr2h: { category: "VR — PlayStation", label: "PlayStation VR2 Horizon Bundle", base: 0, inquiryOnly: true },
  psvr1: { category: "VR — PlayStation", label: "PlayStation VR (Original)", base: 0, inquiryOnly: true },
  dji_mavic_4_pro: { category: "Drones — DJI", label: "DJI Mavic 4 Pro", base: 1350, image: "/devices/dji_mavic_4_pro.png" },
  dji_mavic_3_pro_cine: { category: "Drones — DJI", label: "DJI Mavic 3 Pro Cine", base: 1148, image: "/devices/dji_mavic_3_pro.png" },
  dji_mavic_3_cine: { category: "Drones — DJI", label: "DJI Mavic 3 Cine", base: 1035, image: "/devices/dji_mavic_3_cine.png" },
  dji_mavic_3_pro: { category: "Drones — DJI", label: "DJI Mavic 3 Pro", base: 968, image: "/devices/dji_mavic_3_pro.png" },
  dji_mavic_3: { category: "Drones — DJI", label: "DJI Mavic 3", base: 540, image: "/devices/dji_mavic_3.png" },
  dji_mavic_3_classic: { category: "Drones — DJI", label: "DJI Mavic 3 Classic", base: 518, image: "/devices/dji_mavic_3_classic.png" },
  dji_mavic_2_pro: { category: "Drones — DJI", label: "DJI Mavic 2 Pro", base: 207, image: "/devices/dji_mavic_2_pro.png" },
  dji_mavic_2_zoom: { category: "Drones — DJI", label: "DJI Mavic 2 Zoom", base: 202, image: "/devices/dji_mavic_2_zoom.png" },
  dji_mavic_pro_platinum: { category: "Drones — DJI", label: "DJI Mavic Pro Platinum", base: 158, image: "/devices/dji_mavic_pro_platinum.png" },
  dji_mavic_pro: { category: "Drones — DJI", label: "DJI Mavic Pro", base: 72, image: "/devices/dji_mavic_pro.png" },
  dji_mini_4_pro: { category: "Drones — DJI", label: "DJI Mini 4 Pro", base: 315, image: "/devices/dji_mini_4_pro.png" },
  dji_mini_3_pro: { category: "Drones — DJI", label: "DJI Mini 3 Pro", base: 198, image: "/devices/dji_mini_3_pro.png" },
  dji_mini_3: { category: "Drones — DJI", label: "DJI Mini 3", base: 158, image: "/devices/dji_mini_3.png" },
  dji_mini_2: { category: "Drones — DJI", label: "DJI Mini 2", base: 81, image: "/devices/dji_mini_2_se.png" },
  dji_mini_2_se: { category: "Drones — DJI", label: "DJI Mini 2 SE", base: 68, image: "/devices/dji_mini_2_se.png" },
  dji_mini_se: { category: "Drones — DJI", label: "DJI Mini SE", base: 54, image: "/devices/dji_mini_se.png" },
  dji_mavic_mini: { category: "Drones — DJI", label: "DJI Mavic Mini", base: 40, image: "/devices/dji_mavic_mini.png" },
  dji_air_3s: { category: "Drones — DJI", label: "DJI Air 3S", base: 544, image: "/devices/dji_air_3s.png" },
  dji_air_3: { category: "Drones — DJI", label: "DJI Air 3", base: 459, image: "/devices/dji_air_3.png" },
  dji_air_2s: { category: "Drones — DJI", label: "DJI Air 2S", base: 270, image: "/devices/dji_air_2s.png" },
  dji_mavic_air_2: { category: "Drones — DJI", label: "DJI Mavic Air 2", base: 144, image: "/devices/dji_mavic_air_2.png" },
  dji_avata_2: { category: "Drones — DJI", label: "DJI Avata 2", base: 338, image: "/devices/dji_avata_2.png" },
  dji_avata: { category: "Drones — DJI", label: "DJI Avata", base: 194, image: "/devices/dji_avata.png" },
  dji_fpv: { category: "Drones — DJI", label: "DJI FPV", base: 248, image: "/devices/dji_fpv.png" },
  dji_inspire_2: { category: "Drones — DJI", label: "DJI Inspire 2", base: 990, image: "/devices/dji_inspire_2.png" },
  dji_inspire_1: { category: "Drones — DJI", label: "DJI Inspire 1", base: 248, image: "/devices/dji_inspire_2.png" },
  dji_phantom_4_pro_v2: { category: "Drones — DJI", label: "DJI Phantom 4 Pro v2", base: 292, image: "/devices/dji_phantom_4_pro.png" },
  dji_phantom_4_pro: { category: "Drones — DJI", label: "DJI Phantom 4 Pro", base: 189, image: "/devices/dji_phantom_4_pro.png" },
  dji_phantom_4_advanced: { category: "Drones — DJI", label: "DJI Phantom 4 Advanced", base: 104, image: "/devices/dji_phantom_4.png" },
  dji_phantom_4: { category: "Drones — DJI", label: "DJI Phantom 4", base: 94, image: "/devices/dji_phantom_4.png" },
  dji_phantom_3_pro: { category: "Drones — DJI", label: "DJI Phantom 3 Pro", base: 0, inquiryOnly: true, image: "/devices/dji_phantom_3.png" },
  dji_phantom_3_advanced: { category: "Drones — DJI", label: "DJI Phantom 3 Advanced", base: 0, inquiryOnly: true, image: "/devices/dji_phantom_3.png" },
  dji_phantom_3_standard: { category: "Drones — DJI", label: "DJI Phantom 3 Standard", base: 0, inquiryOnly: true, image: "/devices/dji_phantom_3.png" },
  dji_flip: { category: "Drones — DJI", label: "DJI Flip", base: 144, image: "/devices/dji_flip.png" },
  dji_spark: { category: "Drones — DJI", label: "DJI Spark", base: 45, image: "/devices/dji_spark.png" },
  gfenix8pro: { category: "Garmin watches", label: "Fenix 8 Pro", base: 472, image: "/devices/garmin-watch.png" },
  gfenix8solar: { category: "Garmin watches", label: "Fenix 8 Solar", base: 405, image: "/devices/garmin-watch.png" },
  gfenix8amoled: { category: "Garmin watches", label: "Fenix 8 AMOLED", base: 342, image: "/devices/garmin-watch.png" },
  gfenixe: { category: "Garmin watches", label: "Fenix E", base: 202, image: "/devices/garmin-watch.png" },
  gfenix7s: { category: "Garmin watches", label: "Fenix 7S", base: 144, image: "/devices/gfenix7s.png" },
  gfenix7x: { category: "Garmin watches", label: "Fenix 7X", base: 126, image: "/devices/gfenix7.png" },
  gfenix7: { category: "Garmin watches", label: "Fenix 7", base: 117, image: "/devices/gfenix7.png" },
  gepixgen2: { category: "Garmin watches", label: "Epix Gen 2", base: 14, image: "/devices/garmin-watch.png" },
  gepixprogen2: { category: "Garmin watches", label: "Epix Pro Gen 2", base: 14, image: "/devices/garmin-watch.png" },
  gforerunner970: { category: "Garmin watches", label: "Forerunner 970", base: 328, image: "/devices/garmin-watch.png" },
  gforerunner965: { category: "Garmin watches", label: "Forerunner 965", base: 212, image: "/devices/garmin-watch.png" },
  gforerunner570: { category: "Garmin watches", label: "Forerunner 570", base: 202, image: "/devices/garmin-watch.png" },
  gforerunner955: { category: "Garmin watches", label: "Forerunner 955", base: 158, image: "/devices/garmin-watch.png" },
  gforerunner955solar: { category: "Garmin watches", label: "Forerunner 955 Solar", base: 158, image: "/devices/garmin-watch.png" },
  gforerunner265: { category: "Garmin watches", label: "Forerunner 265", base: 135, image: "/devices/garmin-watch.png" },
  gforerunner265s: { category: "Garmin watches", label: "Forerunner 265S", base: 135, image: "/devices/garmin-watch.png" },
  gforerunner255: { category: "Garmin watches", label: "Forerunner 255", base: 90, image: "/devices/garmin-watch.png" },
  gforerunner255music: { category: "Garmin watches", label: "Forerunner 255 Music", base: 90, image: "/devices/garmin-watch.png" },
  gforerunner255s: { category: "Garmin watches", label: "Forerunner 255S", base: 90, image: "/devices/garmin-watch.png" },
  gforerunner255smusic: { category: "Garmin watches", label: "Forerunner 255S Music", base: 90, image: "/devices/garmin-watch.png" },
  gforerunner165: { category: "Garmin watches", label: "Forerunner 165", base: 76, image: "/devices/garmin-watch.png" },
  gforerunner165music: { category: "Garmin watches", label: "Forerunner 165 Music", base: 76, image: "/devices/garmin-watch.png" },
  gforerunner945: { category: "Garmin watches", label: "Forerunner 945", base: 72, image: "/devices/garmin-watch.png" },
  gforerunner945lte: { category: "Garmin watches", label: "Forerunner 945 LTE", base: 72, image: "/devices/garmin-watch.png" },
  gforerunner245: { category: "Garmin watches", label: "Forerunner 245", base: 54, image: "/devices/garmin-watch.png" },
  gforerunner245music: { category: "Garmin watches", label: "Forerunner 245 Music", base: 54, image: "/devices/garmin-watch.png" },
  gforerunner745: { category: "Garmin watches", label: "Forerunner 745", base: 36, image: "/devices/garmin-watch.png" },
  gvenu2: { category: "Garmin watches", label: "Venu 2", base: 315, image: "/devices/gvenu2.png" },
  gvenux1: { category: "Garmin watches", label: "Venu X1", base: 315, image: "/devices/gvenu3.png" },
  gvenu4: { category: "Garmin watches", label: "Venu 4", base: 198, image: "/devices/gvenu3.png" },
  gvivoactive6: { category: "Garmin watches", label: "Vivoactive 6", base: 112, image: "/devices/garmin-watch.png" },
  gvivoactive5: { category: "Garmin watches", label: "Vivoactive 5", base: 50, image: "/devices/garmin-watch.png" },
  gvivoactive4: { category: "Garmin watches", label: "Vivoactive 4", base: 27, image: "/devices/garmin-watch.png" },
  gvivoactive4s: { category: "Garmin watches", label: "Vivoactive 4S", base: 27, image: "/devices/garmin-watch.png" },
  ginstincte: { category: "Garmin watches", label: "Instinct E", base: 27, image: "/devices/garmin-watch.png" },
  ginstinct2: { category: "Garmin watches", label: "Instinct 2", base: 9, image: "/devices/garmin-watch.png" },
  ginstinct2s: { category: "Garmin watches", label: "Instinct 2S", base: 9, image: "/devices/garmin-watch.png" },
  ginstinct2x: { category: "Garmin watches", label: "Instinct 2X", base: 9, image: "/devices/garmin-watch.png" },
  ginstinct3: { category: "Garmin watches", label: "Instinct 3", base: 9, image: "/devices/garmin-watch.png" },
  ginstinctcrossover: { category: "Garmin watches", label: "Instinct Crossover", base: 9, image: "/devices/garmin-watch.png" },
  gapproachs70: { category: "Garmin watches", label: "Approach S70", base: 198, image: "/devices/garmin-watch.png" },
  gapproachs50: { category: "Garmin watches", label: "Approach S50", base: 135, image: "/devices/garmin-watch.png" },
  gapproachs62: { category: "Garmin watches", label: "Approach S62", base: 108, image: "/devices/garmin-watch.png" },
  gapproachs44: { category: "Garmin watches", label: "Approach S44", base: 94, image: "/devices/garmin-watch.png" },
  gapproachs42: { category: "Garmin watches", label: "Approach S42", base: 68, image: "/devices/garmin-watch.png" },
  gdescentg2: { category: "Garmin watches", label: "Descent G2", base: 230, image: "/devices/garmin-watch.png" },
  gdescentmk1: { category: "Garmin watches", label: "Descent Mk1", base: 153, image: "/devices/garmin-watch.png" },
  gdescentg1: { category: "Garmin watches", label: "Descent G1", base: 9, image: "/devices/garmin-watch.png" },
  gdescentmk2: { category: "Garmin watches", label: "Descent Mk2", base: 9, image: "/devices/garmin-watch.png" },
  gdescentmk3: { category: "Garmin watches", label: "Descent Mk3", base: 9, image: "/devices/garmin-watch.png" },
  genduro3: { category: "Garmin watches", label: "Enduro 3", base: 369, image: "/devices/garmin-watch.png" },
  genduro2: { category: "Garmin watches", label: "Enduro 2", base: 180, image: "/devices/garmin-watch.png" },
  genduroorig: { category: "Garmin watches", label: "Enduro", base: 81, image: "/devices/garmin-watch.png" },
  gmarqadventurer: { category: "Garmin watches", label: "MARQ Adventurer", base: 135, image: "/devices/garmin-watch.png" },
  gmarqathlete: { category: "Garmin watches", label: "MARQ Athlete", base: 135, image: "/devices/garmin-watch.png" },
  gmarqaviator: { category: "Garmin watches", label: "MARQ Aviator", base: 135, image: "/devices/garmin-watch.png" },
  gmarqcaptain: { category: "Garmin watches", label: "MARQ Captain", base: 135, image: "/devices/garmin-watch.png" },
  gmarqcommander: { category: "Garmin watches", label: "MARQ Commander", base: 135, image: "/devices/garmin-watch.png" },
  gmarqgolfer: { category: "Garmin watches", label: "MARQ Golfer", base: 135, image: "/devices/garmin-watch.png" },
  gquatix6: { category: "Garmin watches", label: "Quatix 6", base: 18, image: "/devices/garmin-watch.png" },
  gquatix7: { category: "Garmin watches", label: "Quatix 7", base: 18, image: "/devices/garmin-watch.png" },
  gquatix8: { category: "Garmin watches", label: "Quatix 8", base: 18, image: "/devices/garmin-watch.png" },
  glily2: { category: "Garmin watches", label: "Lily 2", base: 22, image: "/devices/garmin-watch.png" },
  glily2active: { category: "Garmin watches", label: "Lily 2 Active", base: 22, image: "/devices/garmin-watch.png" },
  glily2classic: { category: "Garmin watches", label: "Lily 2 Classic", base: 22, image: "/devices/garmin-watch.png" } };


// =========================================================================
// MACBOOK SPECS (additive: chip × RAM × storage × display × condition adj)
// =========================================================================
// Extracted from app/page.tsx 2026-05-18. Customer funnel imports these
// types + the MACBOOK_SPECS map. Admin /admin/prices reads them to power
// the per-MacBook spec editor.

// `review: true` marks a spec row whose scraped adj is known-contaminated
// (e.g. $0 chip on a flagship) — the funnel routes that selection to
// manual review instead of auto-quoting the poisoned value.
export type MacSpecOption = { id: string; label: string; multiplier: number; adj?: number; sub?: string; review?: boolean };
export type MacSpec = {
  processors: MacSpecOption[];
  memory: MacSpecOption[];
  storage: MacSpecOption[];
  // Optional graphics step (gaming laptops, workstations). PC laptops
  // surface this between storage and condition when populated; MacBooks
  // never have it.
  graphics?: MacSpecOption[];
  // Optional display-resolution step (FHD / QHD / OLED on flagships).
  // Sits between graphics and displayglass.
  display?: MacSpecOption[];
  hasNanoGlass?: boolean;
  // Per-model IWM condition adjustments. Keys: sealed / mint / good /
  // fair / broken. (Skywalker 2026-05-19 collapsed verygood into the
  // mint→good gap — see CONDITIONS in app/page.tsx.) When present, the
  // additive math uses these instead of the MacBook-calibrated MCOND.
  condition_adj?: Record<string, number>;
  battery_adj?: Record<string, number>;
  charger_adj?: Record<string, number>;
};
// M3, M4 and M5 MacBooks: MAC_OFFERS in app/lib/mac-offers.ts has the last word,
// so changing an adj here does not change what a listed config pays.
export const MACBOOK_SPECS: Record<string, MacSpec> = {
  // 2026 16-inch MacBook Pro M5 Pro/Max (Skywalker's example reference).
  mbp16_m5pmax_2026: {
    processors: [
      { id: "m5pro_18_20", label: "M5 Pro", sub: "18-Core CPU / 20-Core GPU", multiplier: 1.00, adj: 1900 },
      { id: "m5max_18_32", label: "M5 Max", sub: "18-Core CPU / 32-Core GPU", multiplier: 1.35, adj: 2900 },
      { id: "m5max_18_40", label: "M5 Max", sub: "18-Core CPU / 40-Core GPU", multiplier: 1.50, adj: 3200 },
    ],
    memory: [
      { id: "24",  label: "24 GB",  sub: "Unified Memory", multiplier: 1.00, adj: 0 },
      { id: "36",  label: "36 GB",  sub: "Unified Memory", multiplier: 1.08, adj: 200 },
      { id: "48",  label: "48 GB",  sub: "Unified Memory", multiplier: 1.15, adj: 350 },
      { id: "64",  label: "64 GB",  sub: "Unified Memory", multiplier: 1.25, adj: 600 },
      { id: "128", label: "128 GB", sub: "Unified Memory", multiplier: 1.45, adj: 800 },
    ],
    storage: [
      { id: "1tb", label: "1 TB",  sub: "SSD", multiplier: 1.00, adj: 0 },
      { id: "2tb", label: "2 TB",  sub: "SSD", multiplier: 1.15, adj: 300 },
      { id: "4tb", label: "4 TB",  sub: "SSD", multiplier: 1.40, adj: 600 },
      { id: "8tb", label: "8 TB",  sub: "SSD", multiplier: 1.75, adj: 1500 },
    ],
    hasNanoGlass: true },
  // 2026 14-inch MacBook Pro M5 Pro/Max — same chip tiers as the 16,
  // with the 15-16C base Pro chip configurable too. 8TB SSD available
  // on M5 Max only (not M5 Pro).
  mbp14_m5pmax_2026: {
    processors: [
      { id: "m5pro_15_16", label: "M5 Pro", sub: "15-Core CPU / 16-Core GPU", multiplier: 1.00, adj: 1400 },
      { id: "m5pro_18_20", label: "M5 Pro", sub: "18-Core CPU / 20-Core GPU", multiplier: 1.20, adj: 1600 },
      { id: "m5max_18_32", label: "M5 Max", sub: "18-Core CPU / 32-Core GPU", multiplier: 1.50, adj: 2300 },
      { id: "m5max_18_40", label: "M5 Max", sub: "18-Core CPU / 40-Core GPU", multiplier: 1.70, adj: 3000 },
    ],
    memory: [
      { id: "24",  label: "24 GB",  sub: "Unified Memory", multiplier: 1.00, adj: 0 },
      { id: "36",  label: "36 GB",  sub: "Unified Memory", multiplier: 1.10, adj: 200 },
      { id: "48",  label: "48 GB",  sub: "Unified Memory", multiplier: 1.18, adj: 200 },
      { id: "64",  label: "64 GB",  sub: "Unified Memory", multiplier: 1.30, adj: 250 },
      { id: "128", label: "128 GB", sub: "Unified Memory", multiplier: 1.50, adj: 750 },
    ],
    storage: [
      { id: "1tb", label: "1 TB", sub: "SSD", multiplier: 1.00, adj: 0 },
      { id: "2tb", label: "2 TB", sub: "SSD", multiplier: 1.15, adj: 150 },
      { id: "4tb", label: "4 TB", sub: "SSD", multiplier: 1.40, adj: 400 },
      { id: "8tb", label: "8 TB", sub: "SSD", multiplier: 1.75, adj: 1100 },
    ],
    hasNanoGlass: true },
  // 2024 16-inch MacBook Pro M4 Pro/Max
  mbp16m4: {
    processors: [
      { id: "m4pro_14_20", label: "M4 Pro", sub: "14-Core CPU / 20-Core GPU", multiplier: 1.00, adj: 1475 },
      { id: "m4max_14_32", label: "M4 Max", sub: "14-Core CPU / 32-Core GPU", multiplier: 1.46, adj: 1950 },
      { id: "m4max_16_40", label: "M4 Max", sub: "16-Core CPU / 40-Core GPU", multiplier: 1.69, adj: 2200 },
    ],
    memory: [
      { id: "24",  label: "24 GB",  sub: "Unified Memory", multiplier: 1.00, adj: 0 },
      { id: "36",  label: "36 GB",  sub: "Unified Memory", multiplier: 1.06, adj: 200 },
      { id: "48",  label: "48 GB",  sub: "Unified Memory", multiplier: 1.12, adj: 400 },
      { id: "64",  label: "64 GB",  sub: "Unified Memory", multiplier: 1.22, adj: 600 },
      { id: "128", label: "128 GB", sub: "Unified Memory", multiplier: 1.42, adj: 1000 },
    ],
    storage: [
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 0.85, adj: 0 },
      { id: "1tb", label: "1 TB",   sub: "SSD", multiplier: 1.00, adj: 200 },
      { id: "2tb", label: "2 TB",   sub: "SSD", multiplier: 1.18, adj: 400 },
      { id: "4tb", label: "4 TB",   sub: "SSD", multiplier: 1.40, adj: 600 },
      { id: "8tb", label: "8 TB",   sub: "SSD", multiplier: 1.70, adj: 1000 },
    ],
    hasNanoGlass: true },
  // 2024 14-inch MacBook Pro M4
  mbp14m4: {
    processors: [
      { id: "m4_10_10",    label: "M4",     sub: "10-Core CPU / 10-Core GPU", multiplier: 1.00, adj: 950 },
      { id: "m4pro_12_16", label: "M4 Pro", sub: "12-Core CPU / 16-Core GPU", multiplier: 1.37, adj: 1200 },
      { id: "m4pro_14_20", label: "M4 Pro", sub: "14-Core CPU / 20-Core GPU", multiplier: 1.42, adj: 1250 },
      { id: "m4max_14_32", label: "M4 Max", sub: "14-Core CPU / 32-Core GPU", multiplier: 2.26, adj: 1775 },
      { id: "m4max_16_40", label: "M4 Max", sub: "16-Core CPU / 40-Core GPU", multiplier: 2.47, adj: 2150 },
    ],
    memory: [
      { id: "16",  label: "16 GB",  sub: "Unified Memory", multiplier: 1.00, adj: 0 },
      { id: "24",  label: "24 GB",  sub: "Unified Memory", multiplier: 1.06, adj: 125 },
      { id: "32",  label: "32 GB",  sub: "Unified Memory", multiplier: 1.12, adj: 250 },
      { id: "36",  label: "36 GB",  sub: "Unified Memory", multiplier: 1.14, adj: 250 },
      { id: "48",  label: "48 GB",  sub: "Unified Memory", multiplier: 1.20, adj: 300 },
      { id: "64",  label: "64 GB",  sub: "Unified Memory", multiplier: 1.30, adj: 400 },
      { id: "128", label: "128 GB", sub: "Unified Memory", multiplier: 1.50, adj: 800 },
    ],
    storage: [
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 0.85, adj: 0 },
      { id: "1tb", label: "1 TB",   sub: "SSD", multiplier: 1.00, adj: 125 },
      { id: "2tb", label: "2 TB",   sub: "SSD", multiplier: 1.18, adj: 250 },
      { id: "4tb", label: "4 TB",   sub: "SSD", multiplier: 1.40, adj: 600 },
      { id: "8tb", label: "8 TB",   sub: "SSD", multiplier: 1.70, adj: 1000 },
    ],
    hasNanoGlass: true },
  // 2023 16-inch MacBook Pro M3 Pro/Max
  mbp16m3: {
    processors: [
      { id: "m3pro_12_18", label: "M3 Pro", sub: "12-Core CPU / 18-Core GPU", multiplier: 1.00, adj: 1000 },
      { id: "m3max_14_30", label: "M3 Max", sub: "14-Core CPU / 30-Core GPU", multiplier: 1.41, adj: 1600 },
      { id: "m3max_16_40", label: "M3 Max", sub: "16-Core CPU / 40-Core GPU", multiplier: 1.54, adj: 1800 },
    ],
    memory: [
      { id: "18",  label: "18 GB",  sub: "Unified Memory", multiplier: 1.00, adj: 0 },
      { id: "36",  label: "36 GB",  sub: "Unified Memory", multiplier: 1.10, adj: 200 },
      { id: "48",  label: "48 GB",  sub: "Unified Memory", multiplier: 1.18, adj: 350 },
      { id: "64",  label: "64 GB",  sub: "Unified Memory", multiplier: 1.28, adj: 500 },
      { id: "96",  label: "96 GB",  sub: "Unified Memory", multiplier: 1.38, adj: 700 },
      { id: "128", label: "128 GB", sub: "Unified Memory", multiplier: 1.50, adj: 1000 },
    ],
    storage: [
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 0.85, adj: 0 },
      { id: "1tb", label: "1 TB",   sub: "SSD", multiplier: 1.00, adj: 125 },
      { id: "2tb", label: "2 TB",   sub: "SSD", multiplier: 1.18, adj: 250 },
      { id: "4tb", label: "4 TB",   sub: "SSD", multiplier: 1.40, adj: 500 },
      { id: "8tb", label: "8 TB",   sub: "SSD", multiplier: 1.70, adj: 1100 },
    ],
    hasNanoGlass: false },
  // 2023 14-inch MacBook Pro M3 / Pro / Max
  mbp14m3: {
    processors: [
      { id: "m3_8_10",     label: "M3",     sub: "8-Core CPU / 10-Core GPU",  multiplier: 1.00, adj: 600 },
      { id: "m3pro_11_14", label: "M3 Pro", sub: "11-Core CPU / 14-Core GPU", multiplier: 1.43, adj: 850 },
      { id: "m3pro_12_18", label: "M3 Pro", sub: "12-Core CPU / 18-Core GPU", multiplier: 1.51, adj: 925 },
      { id: "m3max_14_30", label: "M3 Max", sub: "14-Core CPU / 30-Core GPU", multiplier: 2.30, adj: 1200 },
      { id: "m3max_16_40", label: "M3 Max", sub: "16-Core CPU / 40-Core GPU", multiplier: 2.70, adj: 1500 },
    ],
    memory: [
      { id: "8",   label: "8 GB",   sub: "Unified Memory", multiplier: 0.92, adj: 0 },
      { id: "16",  label: "16 GB",  sub: "Unified Memory", multiplier: 1.00, adj: 150 },
      { id: "18",  label: "18 GB",  sub: "Unified Memory", multiplier: 1.04, adj: 175 },
      { id: "24",  label: "24 GB",  sub: "Unified Memory", multiplier: 1.08, adj: 225 },
      { id: "36",  label: "36 GB",  sub: "Unified Memory", multiplier: 1.16, adj: 350 },
      { id: "48",  label: "48 GB",  sub: "Unified Memory", multiplier: 1.22, adj: 450 },
      { id: "64",  label: "64 GB",  sub: "Unified Memory", multiplier: 1.30, adj: 600 },
      { id: "96",  label: "96 GB",  sub: "Unified Memory", multiplier: 1.42, adj: 800 },
      { id: "128", label: "128 GB", sub: "Unified Memory", multiplier: 1.55, adj: 1000 },
    ],
    storage: [
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 0.85, adj: 0 },
      { id: "1tb", label: "1 TB",   sub: "SSD", multiplier: 1.00, adj: 50 },
      { id: "2tb", label: "2 TB",   sub: "SSD", multiplier: 1.18, adj: 150 },
      { id: "4tb", label: "4 TB",   sub: "SSD", multiplier: 1.40, adj: 450 },
      { id: "8tb", label: "8 TB",   sub: "SSD", multiplier: 1.70, adj: 1000 },
    ],
    hasNanoGlass: false },
  // 2023 16-inch MacBook Pro M2 Pro/Max (no nano-texture this gen)
  mbp16m2: {
    processors: [
      { id: "m2pro_12_19", label: "M2 Pro", sub: "12-Core CPU / 19-Core GPU", multiplier: 1.00, adj: 750 },
      { id: "m2max_12_30", label: "M2 Max", sub: "12-Core CPU / 30-Core GPU", multiplier: 1.25, adj: 1200 },
      { id: "m2max_12_38", label: "M2 Max", sub: "12-Core CPU / 38-Core GPU", multiplier: 1.40, adj: 1300 },
    ],
    memory: [
      { id: "16", label: "16 GB", sub: "Unified Memory", multiplier: 1.00, adj: 0 },
      { id: "32", label: "32 GB", sub: "Unified Memory", multiplier: 1.12, adj: 175 },
      { id: "64", label: "64 GB", sub: "Unified Memory", multiplier: 1.28, adj: 200 },
      { id: "96", label: "96 GB", sub: "Unified Memory", multiplier: 1.40, adj: 400 },
    ],
    storage: [
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 0.85, adj: 0 },
      { id: "1tb", label: "1 TB",   sub: "SSD", multiplier: 1.00, adj: 125 },
      { id: "2tb", label: "2 TB",   sub: "SSD", multiplier: 1.18, adj: 250 },
      { id: "4tb", label: "4 TB",   sub: "SSD", multiplier: 1.40, adj: 500 },
      { id: "8tb", label: "8 TB",   sub: "SSD", multiplier: 1.70, adj: 700 },
    ],
    hasNanoGlass: false },
  // 2023 14-inch MacBook Pro M2 Pro/Max
  mbp14m2: {
    processors: [
      { id: "m2pro_10_16", label: "M2 Pro", sub: "10-Core CPU / 16-Core GPU", multiplier: 1.00, adj: 675 },
      { id: "m2pro_12_19", label: "M2 Pro", sub: "12-Core CPU / 19-Core GPU", multiplier: 1.11, adj: 725 },
      { id: "m2max_12_30", label: "M2 Max", sub: "12-Core CPU / 30-Core GPU", multiplier: 1.44, adj: 950 },
      { id: "m2max_12_38", label: "M2 Max", sub: "12-Core CPU / 38-Core GPU", multiplier: 1.50, adj: 1000 },
    ],
    memory: [
      { id: "16", label: "16 GB", sub: "Unified Memory", multiplier: 1.00, adj: 0 },
      { id: "32", label: "32 GB", sub: "Unified Memory", multiplier: 1.12, adj: 150 },
      { id: "64", label: "64 GB", sub: "Unified Memory", multiplier: 1.28, adj: 250 },
      { id: "96", label: "96 GB", sub: "Unified Memory", multiplier: 1.40, adj: 450 },
    ],
    storage: [
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 0.85, adj: 0 },
      { id: "1tb", label: "1 TB",   sub: "SSD", multiplier: 1.00, adj: 50 },
      { id: "2tb", label: "2 TB",   sub: "SSD", multiplier: 1.18, adj: 150 },
      { id: "4tb", label: "4 TB",   sub: "SSD", multiplier: 1.40, adj: 300 },
      { id: "8tb", label: "8 TB",   sub: "SSD", multiplier: 1.70, adj: 500 },
    ],
    hasNanoGlass: false },
  // 2025 14-inch MacBook Pro M5 (base chip line) — Atlas only lists M5
  // Pro/Max variants for this gen but the base M5 is configurable too.
  // No nano glass on the base M5 model.
  mbp14_m5_2025: {
    processors: [
      { id: "m5_10_10", label: "M5", sub: "10-Core CPU / 10-Core GPU", multiplier: 1.00, adj: 1100 },
    ],
    memory: [
      { id: "16", label: "16 GB", sub: "Unified Memory", multiplier: 1.00, adj: 0 },
      { id: "24", label: "24 GB", sub: "Unified Memory", multiplier: 1.08, adj: 150 },
      { id: "32", label: "32 GB", sub: "Unified Memory", multiplier: 1.18, adj: 300 },
    ],
    storage: [
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 0.85, adj: 0 },
      { id: "1tb", label: "1 TB",   sub: "SSD", multiplier: 1.00, adj: 100 },
      { id: "2tb", label: "2 TB",   sub: "SSD", multiplier: 1.20, adj: 250 },
      { id: "4tb", label: "4 TB",   sub: "SSD", multiplier: 1.45, adj: 500 },
    ],
    hasNanoGlass: true },
  // 2026 MacBook Air M5 — Skywalker has 13 + 15 combined as one catalog
  // entry, so screen size lives on the processor step (M5 chip is the
  // same across sizes; the 15-inch just commands a price premium).
  mba_m5_2026: {
    processors: [
      { id: "m5_13",       label: "M5 (13-inch)", sub: "10-Core CPU / 10-Core GPU", multiplier: 0.85, adj: 750 },
      { id: "m5_15",       label: "M5 (15-inch)", sub: "10-Core CPU / 10-Core GPU", multiplier: 1.12, adj: 825 },
    ],
    memory: [
      { id: "16", label: "16 GB", sub: "Unified Memory", multiplier: 1.00, adj: 0 },
      { id: "24", label: "24 GB", sub: "Unified Memory", multiplier: 1.10, adj: 75 },
      { id: "32", label: "32 GB", sub: "Unified Memory", multiplier: 1.22, adj: 175 },
    ],
    storage: [
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 1.00, adj: 0 },
      { id: "1tb", label: "1 TB",   sub: "SSD", multiplier: 1.15, adj: 75 },
      { id: "2tb", label: "2 TB",   sub: "SSD", multiplier: 1.35, adj: 175 },
      { id: "4tb", label: "4 TB",   sub: "SSD", multiplier: 1.60, adj: 400 },
    ],
    hasNanoGlass: false },
  // 2025 MacBook Air M4 — 13" and 15" combined. M4 chip, 16/24/32 GB RAM,
  // 256/512/1TB/2TB storage. Same approach as M5 Air: screen size on processor step.
  mba_m4_2025: {
    processors: [
      { id: "m4_13", label: "M4 (13-inch)", sub: "10-Core CPU / 8-Core GPU",  multiplier: 0.85, adj: 575 },
      { id: "m4_15", label: "M4 (15-inch)", sub: "10-Core CPU / 10-Core GPU", multiplier: 1.06, adj: 600 },
    ],
    memory: [
      { id: "16", label: "16 GB", sub: "Unified Memory", multiplier: 1.00, adj: 0 },
      { id: "24", label: "24 GB", sub: "Unified Memory", multiplier: 1.10, adj: 75 },
      { id: "32", label: "32 GB", sub: "Unified Memory", multiplier: 1.22, adj: 150 },
    ],
    storage: [
      { id: "256", label: "256 GB", sub: "SSD", multiplier: 0.85, adj: 0 },
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 1.00, adj: 50 },
      { id: "1tb", label: "1 TB",   sub: "SSD", multiplier: 1.15, adj: 125 },
      { id: "2tb", label: "2 TB",   sub: "SSD", multiplier: 1.35, adj: 250 },
    ],
    hasNanoGlass: false },
  // 2024 MacBook Air 15" M3
  mba15m3: {
    processors: [
      { id: "m3_8_10", label: "M3", sub: "8-Core CPU / 10-Core GPU", multiplier: 1.00, adj: 525 },
    ],
    memory: [
      { id: "8",  label: "8 GB",  sub: "Unified Memory", multiplier: 0.92, adj: 0 },
      { id: "16", label: "16 GB", sub: "Unified Memory", multiplier: 1.00, adj: 50 },
      { id: "24", label: "24 GB", sub: "Unified Memory", multiplier: 1.10, adj: 125 },
    ],
    storage: [
      { id: "256", label: "256 GB", sub: "SSD", multiplier: 0.85, adj: 0 },
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 1.00, adj: 25 },
      { id: "1tb", label: "1 TB",   sub: "SSD", multiplier: 1.15, adj: 75 },
      { id: "2tb", label: "2 TB",   sub: "SSD", multiplier: 1.35, adj: 150 },
    ],
    hasNanoGlass: false },
  // 2024 MacBook Air 13" M3
  mba13m3: {
    processors: [
      { id: "m3_8_8",  label: "M3", sub: "8-Core CPU / 8-Core GPU",  multiplier: 1.00, adj: 450 },
      { id: "m3_8_10", label: "M3", sub: "8-Core CPU / 10-Core GPU", multiplier: 1.14, adj: 510 },
    ],
    memory: [
      { id: "8",  label: "8 GB",  sub: "Unified Memory", multiplier: 0.92, adj: 0 },
      { id: "16", label: "16 GB", sub: "Unified Memory", multiplier: 1.00, adj: 50 },
      { id: "24", label: "24 GB", sub: "Unified Memory", multiplier: 1.10, adj: 125 },
    ],
    storage: [
      { id: "256", label: "256 GB", sub: "SSD", multiplier: 0.85, adj: 0 },
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 1.00, adj: 25 },
      { id: "1tb", label: "1 TB",   sub: "SSD", multiplier: 1.15, adj: 125 },
      { id: "2tb", label: "2 TB",   sub: "SSD", multiplier: 1.35, adj: 250 },
    ],
    hasNanoGlass: false },
  // 2023 MacBook Air 15" M2
  mba15m2: {
    processors: [
      { id: "m2_8_10", label: "M2", sub: "8-Core CPU / 10-Core GPU", multiplier: 1.00, adj: 500 },
    ],
    memory: [
      { id: "8",  label: "8 GB",  sub: "Unified Memory", multiplier: 0.92, adj: 0 },
      { id: "16", label: "16 GB", sub: "Unified Memory", multiplier: 1.00, adj: 50 },
      { id: "24", label: "24 GB", sub: "Unified Memory", multiplier: 1.10, adj: 100 },
    ],
    storage: [
      { id: "256", label: "256 GB", sub: "SSD", multiplier: 0.85, adj: 0 },
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 1.00, adj: 25 },
      { id: "1tb", label: "1 TB",   sub: "SSD", multiplier: 1.15, adj: 75 },
      { id: "2tb", label: "2 TB",   sub: "SSD", multiplier: 1.35, adj: 175 },
    ],
    hasNanoGlass: false },
  // 2022 MacBook Air 13" M2
  mba13m2: {
    processors: [
      { id: "m2_8_8",  label: "M2", sub: "8-Core CPU / 8-Core GPU",  multiplier: 1.00, adj: 360 },
      { id: "m2_8_10", label: "M2", sub: "8-Core CPU / 10-Core GPU", multiplier: 1.08, adj: 385 },
    ],
    memory: [
      { id: "8",  label: "8 GB",  sub: "Unified Memory", multiplier: 0.92, adj: 0 },
      { id: "16", label: "16 GB", sub: "Unified Memory", multiplier: 1.00, adj: 50 },
      { id: "24", label: "24 GB", sub: "Unified Memory", multiplier: 1.10, adj: 100 },
    ],
    storage: [
      { id: "256", label: "256 GB", sub: "SSD", multiplier: 0.85, adj: 0 },
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 1.00, adj: 25 },
      { id: "1tb", label: "1 TB",   sub: "SSD", multiplier: 1.15, adj: 75 },
      { id: "2tb", label: "2 TB",   sub: "SSD", multiplier: 1.35, adj: 150 },
    ],
    hasNanoGlass: false },
  // 2020 MacBook Air 13" M1 — first Apple Silicon Mac, simpler config
  mba13m1: {
    processors: [
      { id: "m1_8_7", label: "M1", sub: "8-Core CPU / 7-Core GPU", multiplier: 1.00, adj: 240 },
      { id: "m1_8_8", label: "M1", sub: "8-Core CPU / 8-Core GPU", multiplier: 1.08, adj: 290 },
    ],
    memory: [
      { id: "8",  label: "8 GB",  sub: "Unified Memory", multiplier: 0.92, adj: 0 },
      { id: "16", label: "16 GB", sub: "Unified Memory", multiplier: 1.00, adj: 20 },
    ],
    storage: [
      { id: "256", label: "256 GB", sub: "SSD", multiplier: 0.85, adj: 0 },
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 1.00, adj: 20 },
      { id: "1tb", label: "1 TB",   sub: "SSD", multiplier: 1.15, adj: 40 },
      { id: "2tb", label: "2 TB",   sub: "SSD", multiplier: 1.35, adj: 75 },
    ],
    hasNanoGlass: false },
  // 2020 MacBook Pro 13" M1 — same chip as Air M1 but with active cooling
  mbp13m1: {
    processors: [
      { id: "m1_8_8", label: "M1", sub: "8-Core CPU / 8-Core GPU", multiplier: 1.00 },
    ],
    memory: [
      { id: "8",  label: "8 GB",  sub: "Unified Memory", multiplier: 0.92, adj: 0 },
      { id: "16", label: "16 GB", sub: "Unified Memory", multiplier: 1.00, adj: 50 },
    ],
    storage: [
      { id: "256", label: "256 GB", sub: "SSD", multiplier: 0.85, adj: 0 },
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 1.00, adj: 50 },
      { id: "1tb", label: "1 TB",   sub: "SSD", multiplier: 1.15, adj: 125 },
      { id: "2tb", label: "2 TB",   sub: "SSD", multiplier: 1.35, adj: 175 },
    ],
    hasNanoGlass: false },
  // 2026 MacBook Neo 13" — entry-level A18 Pro chip
  mbneo13: {
    processors: [
      { id: "a18pro", label: "A18 Pro", sub: "iPhone-class chip", multiplier: 1.00 },
    ],
    memory: [
      { id: "8", label: "8 GB", sub: "Unified Memory", multiplier: 1.00 },
    ],
    storage: [
      { id: "256", label: "256 GB", sub: "SSD", multiplier: 0.85 },
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 1.05 },
    ],
    hasNanoGlass: false },
  // ---- Intel / legacy MacBooks (inquiry-only, base 0) ----
  // These carry NO `adj` fields on purpose: base price is 0 so the funnel
  // routes them to the pending/manual-quote screen (isPendingQuote), but
  // having a spec entry makes hasAdditiveSpecs() true so the funnel still
  // collects chip / RAM / storage. Without this the funnel skipped straight
  // to condition and staff got a lead with no config — Skywalker's "all the
  // important meat are missing" again, this time for older MacBooks.
  // Options are real Apple build-to-order configs; multiplier kept 1.00
  // since base 0 makes the math moot (no auto-price is ever shown).
  mbp16_intel_2019: {
    processors: [
      { id: "i7_6c", label: "Intel Core i7", sub: "6-Core 2.6GHz", multiplier: 1.00 },
      { id: "i9_8c", label: "Intel Core i9", sub: "8-Core 2.3GHz", multiplier: 1.00 },
      { id: "i9_8c_24", label: "Intel Core i9", sub: "8-Core 2.4GHz", multiplier: 1.00 },
    ],
    memory: [
      { id: "16", label: "16 GB", sub: "DDR4", multiplier: 1.00 },
      { id: "32", label: "32 GB", sub: "DDR4", multiplier: 1.00 },
      { id: "64", label: "64 GB", sub: "DDR4", multiplier: 1.00 },
    ],
    storage: [
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 1.00 },
      { id: "1tb", label: "1 TB", sub: "SSD", multiplier: 1.00 },
      { id: "2tb", label: "2 TB", sub: "SSD", multiplier: 1.00 },
      { id: "4tb", label: "4 TB", sub: "SSD", multiplier: 1.00 },
      { id: "8tb", label: "8 TB", sub: "SSD", multiplier: 1.00 },
    ],
    hasNanoGlass: false },
  mbp13_intel_2020: {
    processors: [
      { id: "i5_8c", label: "Intel Core i5", sub: "Quad-Core 8th Gen 1.4GHz", multiplier: 1.00 },
      { id: "i7_8c", label: "Intel Core i7", sub: "Quad-Core 8th Gen 1.7GHz", multiplier: 1.00 },
      { id: "i5_10c", label: "Intel Core i5", sub: "Quad-Core 10th Gen 2.0GHz", multiplier: 1.00 },
      { id: "i7_10c", label: "Intel Core i7", sub: "Quad-Core 10th Gen 2.3GHz", multiplier: 1.00 },
    ],
    memory: [
      { id: "8", label: "8 GB", multiplier: 1.00 },
      { id: "16", label: "16 GB", multiplier: 1.00 },
      { id: "32", label: "32 GB", multiplier: 1.00 },
    ],
    storage: [
      { id: "256", label: "256 GB", sub: "SSD", multiplier: 1.00 },
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 1.00 },
      { id: "1tb", label: "1 TB", sub: "SSD", multiplier: 1.00 },
      { id: "2tb", label: "2 TB", sub: "SSD", multiplier: 1.00 },
      { id: "4tb", label: "4 TB", sub: "SSD", multiplier: 1.00 },
    ],
    hasNanoGlass: false },
  mbp_tb_2018_2019: {
    processors: [
      { id: "i5", label: "Intel Core i5", multiplier: 1.00 },
      { id: "i7", label: "Intel Core i7", multiplier: 1.00 },
      { id: "i9", label: "Intel Core i9", sub: "15-inch only", multiplier: 1.00 },
    ],
    memory: [
      { id: "8", label: "8 GB", multiplier: 1.00 },
      { id: "16", label: "16 GB", multiplier: 1.00 },
      { id: "32", label: "32 GB", multiplier: 1.00 },
    ],
    storage: [
      { id: "256", label: "256 GB", sub: "SSD", multiplier: 1.00 },
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 1.00 },
      { id: "1tb", label: "1 TB", sub: "SSD", multiplier: 1.00 },
      { id: "2tb", label: "2 TB", sub: "SSD", multiplier: 1.00 },
      { id: "4tb", label: "4 TB", sub: "SSD", multiplier: 1.00 },
    ],
    hasNanoGlass: false },
  mbp_tb_2016_2017: {
    processors: [
      { id: "i5", label: "Intel Core i5", multiplier: 1.00 },
      { id: "i7", label: "Intel Core i7", multiplier: 1.00 },
    ],
    memory: [
      { id: "8", label: "8 GB", multiplier: 1.00 },
      { id: "16", label: "16 GB", multiplier: 1.00 },
    ],
    storage: [
      { id: "256", label: "256 GB", sub: "SSD", multiplier: 1.00 },
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 1.00 },
      { id: "1tb", label: "1 TB", sub: "SSD", multiplier: 1.00 },
      { id: "2tb", label: "2 TB", sub: "SSD", multiplier: 1.00 },
    ],
    hasNanoGlass: false },
  mbp_retina_2015: {
    processors: [
      { id: "i5", label: "Intel Core i5", multiplier: 1.00 },
      { id: "i7", label: "Intel Core i7", multiplier: 1.00 },
    ],
    memory: [
      { id: "8", label: "8 GB", multiplier: 1.00 },
      { id: "16", label: "16 GB", multiplier: 1.00 },
    ],
    storage: [
      { id: "128", label: "128 GB", sub: "SSD", multiplier: 1.00 },
      { id: "256", label: "256 GB", sub: "SSD", multiplier: 1.00 },
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 1.00 },
      { id: "1tb", label: "1 TB", sub: "SSD", multiplier: 1.00 },
    ],
    hasNanoGlass: false },
  mbp_retina_2014: {
    processors: [
      { id: "i5", label: "Intel Core i5", multiplier: 1.00 },
      { id: "i7", label: "Intel Core i7", multiplier: 1.00 },
    ],
    memory: [
      { id: "8", label: "8 GB", multiplier: 1.00 },
      { id: "16", label: "16 GB", multiplier: 1.00 },
    ],
    storage: [
      { id: "128", label: "128 GB", sub: "SSD", multiplier: 1.00 },
      { id: "256", label: "256 GB", sub: "SSD", multiplier: 1.00 },
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 1.00 },
      { id: "1tb", label: "1 TB", sub: "SSD", multiplier: 1.00 },
    ],
    hasNanoGlass: false },
  mba_intel_2020: {
    processors: [
      { id: "i3", label: "Intel Core i3", sub: "Dual-Core 10th Gen", multiplier: 1.00 },
      { id: "i5", label: "Intel Core i5", sub: "Quad-Core 10th Gen", multiplier: 1.00 },
      { id: "i7", label: "Intel Core i7", sub: "Quad-Core 10th Gen", multiplier: 1.00 },
    ],
    memory: [
      { id: "8", label: "8 GB", multiplier: 1.00 },
      { id: "16", label: "16 GB", multiplier: 1.00 },
    ],
    storage: [
      { id: "256", label: "256 GB", sub: "SSD", multiplier: 1.00 },
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 1.00 },
      { id: "1tb", label: "1 TB", sub: "SSD", multiplier: 1.00 },
      { id: "2tb", label: "2 TB", sub: "SSD", multiplier: 1.00 },
    ],
    hasNanoGlass: false },
  mba_retina_2018_2019: {
    processors: [
      { id: "i5", label: "Intel Core i5", sub: "Dual-Core", multiplier: 1.00 },
    ],
    memory: [
      { id: "8", label: "8 GB", multiplier: 1.00 },
      { id: "16", label: "16 GB", multiplier: 1.00 },
    ],
    storage: [
      { id: "128", label: "128 GB", sub: "SSD", multiplier: 1.00 },
      { id: "256", label: "256 GB", sub: "SSD", multiplier: 1.00 },
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 1.00 },
      { id: "1tb", label: "1 TB", sub: "SSD", multiplier: 1.00 },
      { id: "1_5tb", label: "1.5 TB", sub: "SSD", multiplier: 1.00 },
    ],
    hasNanoGlass: false },
  mba_2017: {
    processors: [
      { id: "i5", label: "Intel Core i5", multiplier: 1.00 },
      { id: "i7", label: "Intel Core i7", multiplier: 1.00 },
    ],
    memory: [
      { id: "8", label: "8 GB", multiplier: 1.00 },
    ],
    storage: [
      { id: "128", label: "128 GB", sub: "SSD", multiplier: 1.00 },
      { id: "256", label: "256 GB", sub: "SSD", multiplier: 1.00 },
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 1.00 },
    ],
    hasNanoGlass: false },
  mba_2014_2015: {
    processors: [
      { id: "i5", label: "Intel Core i5", multiplier: 1.00 },
      { id: "i7", label: "Intel Core i7", multiplier: 1.00 },
    ],
    memory: [
      { id: "4", label: "4 GB", multiplier: 1.00 },
      { id: "8", label: "8 GB", multiplier: 1.00 },
    ],
    storage: [
      { id: "128", label: "128 GB", sub: "SSD", multiplier: 1.00 },
      { id: "256", label: "256 GB", sub: "SSD", multiplier: 1.00 },
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 1.00 },
    ],
    hasNanoGlass: false },
  mb12_2017: {
    processors: [
      { id: "m3", label: "Intel Core m3", multiplier: 1.00 },
      { id: "i5", label: "Intel Core i5", multiplier: 1.00 },
      { id: "i7", label: "Intel Core i7", multiplier: 1.00 },
    ],
    memory: [
      { id: "8", label: "8 GB", multiplier: 1.00 },
      { id: "16", label: "16 GB", multiplier: 1.00 },
    ],
    storage: [
      { id: "256", label: "256 GB", sub: "SSD", multiplier: 1.00 },
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 1.00 },
    ],
    hasNanoGlass: false },
  mb12_2016: {
    processors: [
      { id: "m3", label: "Intel Core m3", multiplier: 1.00 },
      { id: "m5", label: "Intel Core m5", multiplier: 1.00 },
      { id: "m7", label: "Intel Core m7", multiplier: 1.00 },
    ],
    memory: [
      { id: "8", label: "8 GB", multiplier: 1.00 },
    ],
    storage: [
      { id: "256", label: "256 GB", sub: "SSD", multiplier: 1.00 },
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 1.00 },
    ],
    hasNanoGlass: false },
  mb12_2015: {
    processors: [
      { id: "m3", label: "Intel Core m3", multiplier: 1.00 },
      { id: "m5", label: "Intel Core m5", multiplier: 1.00 },
      { id: "m7", label: "Intel Core m7", multiplier: 1.00 },
    ],
    memory: [
      { id: "8", label: "8 GB", multiplier: 1.00 },
    ],
    storage: [
      { id: "256", label: "256 GB", sub: "SSD", multiplier: 1.00 },
      { id: "512", label: "512 GB", sub: "SSD", multiplier: 1.00 },
    ],
    hasNanoGlass: false }, };
