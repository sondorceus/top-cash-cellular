// Buyer-sheet guardrail — checks TCC iPhone quotes against the wholesale
// buyer's price sheet ("Machine purchase quotation", 2026-07-14). Run after
// any iPhone PRICE_TABLE / CARRIER_DEDUCTIONS edit:
//
//   node scripts/check-buyer-sheet.mjs        (exit 1 on violations)
//
// Owner rules (Skywalker 2026-07-14):
//   1. LOCKED offers must stay UNDER the sheet's locked A/B/C/D price —
//      locked phones exit through this buyer. Exception: on 14-family and
//      newer, T-Mobile locked may pay up to $25 OVER the sheet column
//      ("for tmobile we can pay extra 25 on each phone, -35 on att, all
//      newer ones" — T-Mobile units unlock easily and resell better).
//   2. UNLOCKED may exceed the sheet (eBay exit covers it), but never by
//      $150 or more.
//   3. (gone 2026-12-04: the 17 Pro Max's own window; used ones follow rule 11)
//   4. Open-box: Excellent (mint) unlocked offers must stay under the
//      sheet's open-activated prices (sealed − open deduction).
//   5. (2026-12-04) SEALED: exactly what scripts/sealed-offers.mjs says ($90 / $80
//      under the 2026-11-25 sheet, Duo $170, unlocked 16s $70 / $80 under Atlas),
//      so each leaves $30 or more of what the owner is paid. T-Mobile more only
//      where unlocking it or selling it locked leaves $50 (Duo $130). Under $200
//      on the sheet: $150 or more under it, as before.
//   6. (2026-12-02) Sealed 18 / 17 Pro Max pay by color: the color's own sheet
//      price, with the same room under it as the cheapest color. Asked only
//      where the colors really differ, and only on sealed.
//   7. (2026-12-04) Sealed iPads on the sheet and Watch Ultra 2 / 3: $90 / $80 under
//      it like the phones. No funnel asks an iPad's carrier, so a cellular one goes
//      by the lower of the 5G and the Verizon price.
//   8. (2026-12-02) MacBooks: sealed $300 or more under the sheet, or under
//      ItsWorthMore where that pays more. The M3 Airs and 14" M3s the sheet has
//      under $1000 only follow ItsWorthMore ($100 or more under it). Excellent
//      stays under sealed, and a better Mac never pays less than a lesser one.
//   9. (2026-12-03) 16 series in order: Pro and Plus $10 or more under the same
//      Pro Max, Plus under the Pro, 16 under the Plus, 16e under the 16.
//  10. (2026-12-03) Used 16s off the Atlas sheet: $110 or more under it unlocked,
//      $125 T-Mobile, $145 AT&T, small carriers $40 more; broken $60 / $70 / $75 under Grade D. Offers of $60 or less only need $90.
//  11. (2026-12-04) Used iPhones in ATLAS_USED go by the Atlas A/B/C/D columns,
//      with the same room as the 16s. Cheap ones: at most half of what the owner
//      gets (AT&T 42%), always leaving $40. Small carriers: rule 15. A better condition,
//      bigger size or better model never pays less, locked never more than
//      unlocked, and an older model not more than the same newer one unless Atlas
//      pays more for it. Sealed is not part of this. Duo: 25% of what the owner
//      gets where that is more than $120, and $80 more on top (its prices drop
//      fast). A broken one is a hand quote.
//  12. (2026-12-04) Used T-Mobile iPhones pay up to $100 more on the 17s and 18s and
//      up to $50 more on the 13s to 16s, on top of rules 10 and 11, because he
//      unlocks them for $100, while $50 is left either way he sells it. Never over
//      the unlocked offer, nothing more on a broken one or on any other carrier.
//  13. (2026-12-04) Sealed Galaxys and Pixels: the same $90 / $80 under the sheet
//      where that raised the offer, else what they paid before.
//  14. (2026-12-04) Used Galaxys off Atlas (ATLAS_GALAXY): $120 or more under it
//      unlocked, $125 locked (small carriers: rule 15), or half of what the owner gets
//      leaving $40. Every size has the same limit. Broken is the
//      Cracked / Good LCD column, $60 / $70 under. Same order rules as the iPhones.
//      Where Atlas is NOT BUYING (unlocked A and B) only the order is checked.
//  16. (2026-12-06) No buyer price: Apple Trade In less the room (watches; iPads under their family's top value).
//  17. (2026-12-23) OWNER_USED: used offers the owner set himself, on AT&T and a locked
//      Verizon. They are exact. The Atlas room (the 16 series' own room too), the order checks around them and the
//      prepaid step (rules 11, 14, 15) do not apply to them, and nothing next to them
//      moved. Each still has to leave OWNER_USED_LEAST under Atlas's price for its grade:
//      when Atlas falls that far the check fails and the price goes back to him.
//  15. (2026-12-04) Other / Prepaid, every phone, new and used: $40 under what AT&T and a
//      locked Verizon pay, a third under on most offers below $120 (prepaidOffer in
//      sealed-offers.mjs), so rules 5, 11 and 14 hold it too. A few dollars more where
//      the order between models or conditions needs it. PREPAID_LOW lists the rest.
//
// Grade map: mint→A, good→B(+), fair→C, broken→D. Sheet prices use the
// LOWEST color. Update SHEET when a new quotation lands.
//
// Requires Node ≥23.6 (imports .ts data modules via native type stripping).
// `npx tsx scripts/check-buyer-sheet.mjs` works too.

import { registerHooks } from "node:module";

// resell-estimates.ts uses Next-style extensionless imports
// ("../data/iwm-payouts") that native type stripping can't resolve — since
// 2026-09-11 this gate died with ERR_MODULE_NOT_FOUND before checking
// anything. Retry a failed relative, extensionless specifier as `.ts`.
// The imports below are dynamic so they run after the hook is in place.
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (err) {
      if (err?.code !== "ERR_MODULE_NOT_FOUND" || !/^\.{1,2}\//.test(specifier) || /\.[cm]?[jt]sx?$/.test(specifier)) throw err;
      return nextResolve(`${specifier}.ts`, context);
    }
  },
});

const { PRICE_TABLE, CARRIER_DEDUCTIONS, SHEET_LOCKED_OFFERS, carrierGapForCondition, sealedColorOptions } = await import("../app/data/prices.ts");
const { RESELL_ESTIMATES, MARGIN_FLOOR_MULT, EBAY_FEE_MULT } = await import("../app/lib/resell-estimates.ts");
const { quoteDeviceSync, EMPTY_OVERRIDES } = await import("../app/lib/quote-engine.ts");
const { quoteMacBook } = await import("../app/lib/macbook-quote.ts");
const { MAC_OFFERS } = await import("../app/lib/mac-offers.ts");
const { cellularTerms } = await import("../app/lib/ipad-cellular.ts");
const { MACBOOK_SPECS } = await import("../app/data/prices.ts");
const { SHEET, SEALED_UN_1125, SEALED_BY_COLOR, MAC_SEALED_1125, IPAD_SEALED_1125, SEALED_OTHER_1125, WATCH_SEALED_1125, ATLAS_16, ATLAS_GALAXY, ATLAS_USED, PAID_16PLUS_128_SEALED, ATLAS_SEALED_OLD, OPEN_UNDER200_1125, APPLE_TRADEIN_1206, appleTop } = await import("./buyer-sheet-data.mjs");
const { sealedOffers, sealedOthers, sealedIpads, roomUnder, tmobileLimit, prepaidOffer, PAID_UNDER, LEAST_LEFT, OTHERS_UNLOCKED_LOWER, lowersLocked, leastRoom } = await import("./sealed-offers.mjs");

// A sealed T-Mobile one he can unlock may pay this much over the locked price.
const TMO_UNLOCK = { ipduo: 180, ip18pm: 100, ip17pm: 80 };
const BONUS = 25; // popular-phone bonus
const CONDS = ["mint", "good", "fair", "broken"];
const CMULT = { sealed: 1.0, mint: 1.0, good: 0.8, fair: 0.65, broken: 0.55 };
const LABELS = {
  ipduo: "iPhone Duo", ip18pm: "iPhone 18 Pro Max", ip18p: "iPhone 18 Pro",
  ip17pm: "iPhone 17 Pro Max", ip17p: "iPhone 17 Pro", ip17air: "iPhone 17 Air", ip17: "iPhone 17", ip17e: "iPhone 17e",
  ip16pm: "iPhone 16 Pro Max", ip16p: "iPhone 16 Pro", ip16plus: "iPhone 16 Plus", ip16: "iPhone 16", ip16e: "iPhone 16e",
  ip15pm: "iPhone 15 Pro Max", ip15p: "iPhone 15 Pro", ip15plus: "iPhone 15 Plus", ip15: "iPhone 15",
  ip14pm: "iPhone 14 Pro Max", ip14p: "iPhone 14 Pro", ip14plus: "iPhone 14 Plus", ip14: "iPhone 14",
  ip13pm: "iPhone 13 Pro Max", ip13p: "iPhone 13 Pro", ip13mini: "iPhone 13 mini", ip13: "iPhone 13",
  ip12pm: "iPhone 12 Pro Max", ip12p: "iPhone 12 Pro", ip12mini: "iPhone 12 mini", ip12: "iPhone 12",
  ip11pm: "iPhone 11 Pro Max", ip11p: "iPhone 11 Pro", ip11: "iPhone 11",
};

// Accepted violations — reviewed and left on purpose. key: `${id} ${st} ${lock} ${cond}`
// prefix match on `${id} ` means the whole model is accepted for that lock side.
const ACCEPTED = [
  // Sealed locked legacy: the sheet pays $35-65 for sealed 11/12-era locked
  // units — cutting quotes that far kills the lead for near-zero volume.
  "ip11 LOCKED sealed", "ip12 LOCKED sealed",
];
const isAccepted = (id, st, lock, cond) =>
  ACCEPTED.some((a) => `${id} ${lock} ${cond}`.startsWith(a) || `${id} ${lock}`.startsWith(a) && a.split(" ").length === 2);

// ---- The sheet (used A/B/C/D per storage, unlocked + locked, min color; ----
// ---- sealed new prices; open-activated deduction for 16/17 unlocked). ----
// Sheet data lives in scripts/buyer-sheet-data.mjs (shared with drift-report).

// ---- Quote math mirror (funnel path: cell − gap + bonus, margin cap) ----
function getResell(label) {
  // exact/substring with trailing-token guard — simplified: exact key only,
  // since LABELS are written to match RESELL_ESTIMATES keys exactly.
  return RESELL_ESTIMATES[label] ?? null;
}
function offer(id, st, cond, gap) {
  const cell = PRICE_TABLE[id]?.[st]?.[cond];
  if (cell == null) return null;
  const base = Math.max(0, cell - gap);
  const raw = base > 0 ? base + BONUS : 0;
  const r = getResell(LABELS[id]);
  if (r != null) {
    const cap = Math.round(Math.round(r * CMULT[cond]) * EBAY_FEE_MULT * MARGIN_FLOOR_MULT);
    return Math.min(raw, cap);
  }
  return raw;
}
// Models under the T-Mobile +25 / ATT −35 split (14-family and newer).
const TMO_SPLIT = new Set(["ipduo", "ip18pm", "ip18p", "ip17pm", "ip17p", "ip17air", "ip17", "ip17e",
  "ip16pm", "ip16p", "ip16plus", "ip16", "ip16e",
  "ip15pm", "ip15p", "ip15plus", "ip15",
  "ip14pm", "ip14p", "ip14plus", "ip14"]);
const TMO_SLACK = 25;

// Returns [{ carrier, gap, slack }] — each carrier checked against
// sheet_lock + its slack.
function lockedGaps(id, cond, st) {
  const slackTmo = TMO_SPLIT.has(id) ? TMO_SLACK : 0;
  const att = carrierGapForCondition(id, "att", cond, false, st);
  if (att) {
    if (att.manual) return null; // manual review
    const tmo = carrierGapForCondition(id, "tmobile", cond, false, st);
    return [{ carrier: "att", gap: att.gap, slack: 0 }, { carrier: "tmobile", gap: tmo.gap, slack: slackTmo }];
  }
  const d = CARRIER_DEDUCTIONS[id] || {};
  return [{ carrier: "att", gap: d.att ?? 0, slack: 0 }, { carrier: "tmobile", gap: d.tmobile ?? 0, slack: slackTmo }];
}

let fails = 0, warns = 0, ok = 0, accepted = 0;
const fail = (m) => { fails++; console.log("  FAIL " + m); };
const warn = (m) => { warns++; console.log("  warn " + m); };

for (const [id, sh] of Object.entries(SHEET)) {
  if (!PRICE_TABLE[id]) { warn(`${id}: no PRICE_TABLE entry`); continue; }
  // Rule 1+2: used grades
  for (const [st, grades] of Object.entries(sh.un)) {
    CONDS.forEach((cond, i) => {
      const o = offer(id, st, cond, 0);
      if (o == null) return;
      const over = o - grades[i];
      if (over >= 150) fail(`${id} ${st} UNLOCKED ${cond}: $${o} is $${over} over sheet $${grades[i]} (limit <150)`);
      else ok++;
    });
  }
  for (const [st, grades] of Object.entries(sh.lk)) {
    CONDS.forEach((cond, i) => {
      const gaps = lockedGaps(id, cond, st);
      if (!gaps) return;
      for (const { carrier, gap, slack } of gaps) {
        const o = offer(id, st, cond, gap);
        if (o == null) continue;
        if (o > grades[i] + (carrier === "tmobile" ? TMO_UNLOCK[id] ?? slack : slack)) {
          if (isAccepted(id, st, "LOCKED", cond)) { accepted++; continue; }
          fail(`${id} ${st} LOCKED(${carrier}) ${cond}: $${o} over sheet locked $${grades[i]}${slack ? ` (+$${slack} tmo slack)` : ""}`);
        } else ok++;
      }
    });
  }
  // sealed rows
  if (sh.sealedUn) for (const [st, p] of Object.entries(sh.sealedUn)) {
    const o = offer(id, st, "sealed", 0);
    if (o == null) continue;
    const over = o - p;
    if (o > p) fail(`${id} ${st} UNLOCKED sealed: $${o} over sheet sealed $${p}`);
    else ok++;
    // Rule 4: open-box — mint offer must stay under sealed − openDeduct
    const openPrice = p - (sh.openDeduct?.[st] ?? 0);
    const mintOffer = offer(id, st, "mint", 0);
    if (sh.openDeduct && mintOffer != null && mintOffer > openPrice)
      fail(`${id} ${st} UNLOCKED mint (open-box): $${mintOffer} over sheet open-activated $${openPrice}`);
  }
  if (sh.sealedLk) for (const [st, p] of Object.entries(sh.sealedLk)) {
    const gaps = lockedGaps(id, "sealed", st);
    if (!gaps) continue;
    for (const { carrier, gap, slack } of gaps) {
      const o = offer(id, st, "sealed", gap);
      if (o == null) continue;
      if (o > p + (carrier === "tmobile" ? TMO_UNLOCK[id] ?? slack : slack)) {
        if (isAccepted(id, st, "LOCKED", "sealed")) { accepted++; continue; }
        fail(`${id} ${st} LOCKED(${carrier}) sealed: $${o} over sheet sealed-locked $${p}${slack ? ` (+$${slack} tmo slack)` : ""}`);
      } else ok++;
    }
  }
}

// Rule 5: sealed phones, through the real quote engine.
let band = 0;
const SEALED = sealedOffers();
const sealedAt = (id, st, carrier) => quoteDeviceSync({ modelId: id, modelLabel: LABELS[id], storage: st, condition: "sealed", carrier, carrierLocked: carrier !== "unlocked", isPhone: true }, EMPTY_OVERRIDES).offer;
for (const [id, sizes] of Object.entries(SEALED)) {
  for (const [st, want] of Object.entries(sizes)) {
    const got = Object.fromEntries(["unlocked", "tmobile", "att", "verizon", "other"].map((k) => [k, sealedAt(id, st, k)]));
    // (0 in sealed-offers.mjs = a hand quote, no number on the site)
    const at = `${id} ${st} sealed`, old = ATLAS_SEALED_OLD[id];
    const lkPaid = SHEET[id].sealedLk?.[st] != null ? SHEET[id].sealedLk[st] - PAID_UNDER : old?.lk[st] - 25;
    for (const [k, v] of Object.entries({ ...want, ...(want.att ? { verizon: want.att } : {}) })) {
      if ((got[k] ?? 0) !== v) fail(`${at} ${k}: $${got[k]}, scripts/sealed-offers.mjs says $${v}`);
      else band++;
    }
    const paid = ATLAS_16[id] ? ATLAS_16[id].unlocked[st][0] - 10 : SEALED_UN_1125.has(id) ? SHEET[id].sealedUn?.[st] - PAID_UNDER : old?.un[st] - 10;
    if (want.unlocked && paid - got.unlocked < LEAST_LEFT) fail(`${at} unlocked: $${got.unlocked} leaves $${paid - got.unlocked}`);
    if (want.att && lkPaid - got.att < LEAST_LEFT) fail(`${at} AT&T: $${got.att} leaves $${lkPaid - got.att}`);
    if (got.other != null && got.other > got.att) fail(`${at}: a small carrier pays $${got.other}, AT&T $${got.att}`);
    const locked = Math.max(...["tmobile", "att", "verizon", "other"].map((k) => got[k] ?? 0));
    if (got.unlocked != null && locked > got.unlocked) fail(`${at}: locked pays $${locked}, unlocked $${got.unlocked}`);
    const sts = Object.keys(sizes), up = sts[sts.indexOf(st) + 1];
    if (up) for (const k of Object.keys(got)) { const b = sealedAt(id, up, k); if (b != null && got[k] > b) fail(`${at} ${k}: $${got[k]} beats the ${up} at $${b}`); }
    // Sealed always pays more than Excellent.
    for (const k of Object.keys(got)) { const m = quoteDeviceSync({ modelId: id, modelLabel: LABELS[id], storage: st, condition: "mint", carrier: k, carrierLocked: k !== "unlocked", isPhone: true }, EMPTY_OVERRIDES).offer; if (m != null && got[k] != null && m > got[k] - 10) fail(`${at} ${k}: $${got[k]}, Excellent pays $${m}`); }
  }
}
for (const [id, sh] of Object.entries(SHEET)) for (const [st, p] of Object.entries(sh.sealedLk ?? {})) if (!SEALED[id]?.[st]?.att) for (const k of ["att", "tmobile"]) {
  const o = sealedAt(id, st, k);
  if (o != null && p - o < 150) fail(`${id} ${st} sealed ${k}: $${o} is only $${p - o} under sheet $${p} (need 150)`);
  else band++;
}
// The better (or newer) phone pays more, where the sheet does too.
const SEALED_ORDER = [["ip18pm", "ip18p"], ["ip17pm", "ip17p"], ["ip17p", "ip17air"], ["ip17p", "ip17"], ["ip17", "ip17e"], ["ip17air", "ip17e"], ["ip18pm", "ip17pm"], ["ip18p", "ip17p"], ["ip17pm", "ip16pm"], ["ip17p", "ip16p"], ["ip17", "ip16"], ["ip17e", "ip16e"], ["ip16pm", "ip15pm"], ["ip16p", "ip15p"], ["ip16plus", "ip15plus"], ["ip16", "ip15"], ["ip15pm", "ip15p"], ["ip15pm", "ip15plus"], ["ip15plus", "ip15"]];
for (const [big, small] of SEALED_ORDER) for (const st of Object.keys(SEALED[small])) for (const k of ["unlocked", "att", "tmobile"]) {
  const col = k === "unlocked" ? "sealedUn" : "sealedLk", [bp, sp] = [big, small].map((id) => SHEET[id][col]?.[st]);
  if (bp == null || sp == null || bp < sp) continue; // not on the sheet, or the sheet itself pays more for the lesser one
  const [b, o] = [big, small].map((id) => sealedAt(id, st, k));
  if (b != null && o != null && o > b) fail(`${small} ${st} sealed ${k} $${o} beats ${big} $${b}`);
  else band++;
}
console.log(`sealed phones: ${band} checks ok`);

// Rule 13: sealed Galaxys and Pixels, through the real quote engine.
let others = 0;
const OTHERS = sealedOthers(), KINDS = ["unlocked", "tmobile", "att", "verizon", "other"];
// The unlocked sheet price sealed-offers.mjs goes by: a size the sheet leaves blank takes the one before it.
const sheetUnAt = (id, st) => { let v = Object.values(SEALED_OTHER_1125[id]).find(([s]) => s?.[0] != null)?.[0]?.[0] ?? Infinity; for (const [s, [sh]] of Object.entries(SEALED_OTHER_1125[id])) { if (sh?.[0] != null) v = sh[0]; if (s === st) break; } return v; };
const sheetOf = (id, st, k) => SEALED_OTHER_1125[id][st][0]?.[k === "unlocked" ? 0 : k === "att" ? 1 : 2];
for (const [id, sizes] of Object.entries(OTHERS)) for (const [st, want] of Object.entries(sizes)) KINDS.forEach((k, i) => {
  const got = sealedAt(id, st, k), at = `${id} ${st} sealed ${k}`, before = SEALED_OTHER_1125[id][st][1][i], sheet = sheetOf(id, st, k);
  const sts = Object.keys(sizes), up = sts[sts.indexOf(st) + 1];
  const mint = quoteDeviceSync({ modelId: id, modelLabel: LABELS[id], storage: st, condition: "mint", carrier: k, carrierLocked: k !== "unlocked", isPhone: true }, EMPTY_OVERRIDES).offer;
  if ((got ?? 0) !== want[k]) fail(`${at}: $${got}, scripts/sealed-offers.mjs says $${want[k]}`);
  // Owner, 2026-12-06 ("make sure we aren't over paying"): an unlocked one comes down to the usual room.
  else if (k === "unlocked" && got < before && got <= sheetUnAt(id, st) - leastRoom(sheetUnAt(id, st))) others++;
  // Owner, 2026-12-06: these sealed unlocked ones come down on purpose (sealed-offers.mjs),
  // and a locked one never pays more than its unlocked one. So do the locked ones that
  // paid more than the sheet (lowersLocked).
  else if (got < before && !(OTHERS_UNLOCKED_LOWER.has(id) && (k === "unlocked" || got === want.unlocked)) && !(k !== "unlocked" && lowersLocked(id))) fail(`${at}: $${got} is under the $${before} it paid before`);
  else if (got > before && sheet != null && sheet - PAID_UNDER - got < LEAST_LEFT) fail(`${at}: $${got} leaves $${sheet - PAID_UNDER - got}`);
  else if (got > sealedAt(id, st, "unlocked")) fail(`${at}: $${got} beats the unlocked one`);
  else if (up && got > sealedAt(id, up, k)) fail(`${at}: $${got} beats the ${up}`);
  else if (mint != null && mint > got) fail(`${at}: $${got}, Excellent pays $${mint}`);
  else others++;
});
// None that went up beats the better model.
const OTHER_ORDER = [["gs26u", "gs26p"], ["gs26p", "gs26"], ["gs25u", "gs25p"], ["gs25p", "gs25edge"], ["gs25p", "gs25"], ["gs24u", "gs24p"], ["gs24p", "gs24"], ["gs26u", "gs25u"], ["gs26p", "gs25p"], ["gs26", "gs25"], ["gs25u", "gs24u"], ["gs25p", "gs24p"], ["gs25", "gs24"],
  ["gzfold8", "gzfold7"], ["gzfold7", "gzfold6"], ["gzfold6", "gzfold5"], ["gzflip8", "gzflip7"], ["gzflip7", "gzflip6"], ["gzflip6", "gzflip5"], ["px10pxl", "px10p"], ["px10p", "px10"], ["px10", "px10a"], ["px10pxl", "px9pxl"], ["px10p", "px9p"], ["px10", "px9"], ["px9pxl", "px9p"], ["px9p", "px9"], ["px9p", "px8p"], ["px8p", "px8"]];
for (const [big, small] of OTHER_ORDER) for (const st of Object.keys(OTHERS[small] ?? {})) for (const k of ["unlocked", "att", "tmobile"]) {
  if (OTHERS[small][st][k] === SEALED_OTHER_1125[small][st][1][KINDS.indexOf(k)]) continue;
  const [b, o] = [big, small].map((id) => (PRICE_TABLE[id][st] ? sealedAt(id, st, k) : null));
  if (b != null && o != null && o > b) fail(`${small} ${st} sealed ${k} $${o} beats ${big} $${b}`);
  else others++;
}
console.log(`sealed Galaxys and Pixels: ${others} checks ok`);

// Rule 6: color, through the real engine (the color rides in the storage label).
// OWNER_COLOR_CUTS: a sealed color the owner pays under its sheet gap, by carrier.
// 2026-12-09, 18 Pro Max 256GB Burgundy: "All locked burgundy same price except
// T-Mobile and prepaid 20-30 less" -> AT&T / locked Verizon $870, Prepaid $850; then
// "Maybe T-Mobile should be 950 to be fair" -> T-Mobile $950 (25 under its own limit).
const OWNER_COLOR_CUTS = { ip18pm: { "256": { att: { burgundy: 30 }, other: { burgundy: 10 }, tmobile: { burgundy: 25 } } } };
let colors = 0;
const quoteAt = (id, storage, condition, carrier) => quoteDeviceSync({ modelId: id, modelLabel: LABELS[id], storage, condition, carrier, isPhone: true }, EMPTY_OVERRIDES).offer;
for (const [id, kinds] of Object.entries(SEALED_BY_COLOR)) for (const [kind, sts] of Object.entries(kinds)) {
  for (const carrier of kind === "unlocked" ? ["unlocked"] : ["tmobile", "att", "other"]) for (const [st, row] of Object.entries(sts)) {
    const low = Math.min(...Object.values(row)), plain = quoteAt(id, st, "sealed", carrier);
    const at = `${id} ${st} sealed ${carrier}`;
    const sheetLow = (kind === "unlocked" ? SHEET[id].sealedUn : SHEET[id].sealedLk)[st];
    if (low !== sheetLow) fail(`${at}: cheapest color $${low} is not the sheet price $${sheetLow}`);
    const asked = sealedColorOptions({ modelId: id, storage: st, condition: "sealed", carrier }).map((c) => c.id).sort().join();
    const want = Object.values(row).some((p) => p !== low) ? Object.keys(row).sort().join() : "";
    if (asked !== want) fail(`${at}: asks colors [${asked}], sheet says [${want}]`);
    if (sealedColorOptions({ modelId: id, storage: st, condition: "mint", carrier }).length) fail(`${at}: asks the color of an Excellent one`);
    for (const [color, price] of Object.entries(row)) {
      const label = `${/tb/.test(st) ? st.replace("tb", " TB") : `${st} GB`} (${color[0].toUpperCase()}${color.slice(1)})`;
      const offer = quoteAt(id, label, "sealed", carrier);
      // A T-Mobile one stops where unlocking it leaves too little; unlocked, every color pays the same.
      const cut = kind === "locked" ? (OWNER_COLOR_CUTS[id]?.[st]?.[carrier]?.[color] ?? 0) : 0;
      const want = (carrier === "tmobile" ? Math.min(plain + price - low, Math.max(plain, tmobileLimit(id, st, price), id === "ip17pm" ? price - 70 : 0)) : plain + price - low) - cut;
      if (offer !== want) fail(`${id} ${label} sealed ${carrier}: $${offer}, expected $${want}`);
      else colors++;
      for (const c of CONDS) if (quoteAt(id, label, c, carrier) !== quoteAt(id, st, c, carrier)) fail(`${id} ${label} ${c} ${carrier}: color changes a used price`);
    }
  }
}
console.log(`sealed by color: ${colors} offers match the color's own sheet price`);

// Rule 7: sealed iPads and Watch Ultras
let ipads = 0;
for (const [id, sizes] of Object.entries(sealedIpads())) {
  for (const [st, want] of Object.entries(sizes)) {
    const [wifi, fiveG, verizon, before] = IPAD_SEALED_1125[id][st];
    const cell = PRICE_TABLE[id][st].sealed;
    const at = (condition, size = st) => { const t = cellularTerms(id, condition, size); return Math.round(PRICE_TABLE[id][size][condition] * t.mult) + t.bonus; };
    const offer = at("sealed"), used = at("mint"), bad = [], cheapest = Math.min(fiveG, verizon); // no funnel asks the carrier
    const sts = Object.keys(sizes), up = sts[sts.indexOf(st) + 1];
    if (cell !== want.wifi || offer !== want.cellular) bad.push(`$${cell} / $${offer}, scripts/sealed-offers.mjs says $${want.wifi} / $${want.cellular}`);
    if (wifi - PAID_UNDER - cell < LEAST_LEFT) bad.push(`Wi-Fi $${cell} leaves $${wifi - PAID_UNDER - cell}`);
    if (offer > before && cheapest - PAID_UNDER - offer < LEAST_LEFT) bad.push(`cellular $${offer} leaves $${cheapest - PAID_UNDER - offer}`);
    if (offer <= used || cell <= PRICE_TABLE[id][st].mint) bad.push(`$${cell} / $${offer} is no better than Excellent $${PRICE_TABLE[id][st].mint} / $${used}`);
    if (up && (cell > PRICE_TABLE[id][up].sealed || offer > at("sealed", up))) bad.push(`beats the ${up}`);
    bad.forEach((b) => fail(`${id} ${st} sealed ${b}`));
    if (!bad.length) ipads++;
  }
}
for (const [id, sheet] of Object.entries(WATCH_SEALED_1125)) {
  const cell = PRICE_TABLE[id].base.sealed;
  if (cell !== sheet - roomUnder(sheet)) fail(`${id} sealed $${cell}, the sheet's $${sheet} less $${roomUnder(sheet)} is $${sheet - roomUnder(sheet)}`);
  else ipads++;
}

// Rule 16 (2026-12-06): Apple devices with no buyer price pay at most Apple Trade In less the
// room (APPLE_TRADEIN_1206): every watch condition, and every iPad's cellular offer under its
// family's top value. Sealed ones the buyer's sheet prices (rule 7) are not part of it.
let apple = 0;
for (const [id, value] of Object.entries(APPLE_TRADEIN_1206.watch)) for (const [condition, cell] of Object.entries(PRICE_TABLE[id]?.base ?? {})) {
  if (condition === "sealed" && WATCH_SEALED_1125[id]) continue;
  if (cell > appleTop(value)) fail(`${id} ${condition} $${cell} is over Apple's $${value} less the room ($${appleTop(value)})`);
  else apple++;
}
for (const id of Object.keys(PRICE_TABLE).filter((i) => i.startsWith("ipad"))) {
  const fam = ["ipadpro", "ipadair", "ipadmini", "ipad"].find((f) => id.startsWith(f)), most = appleTop(APPLE_TRADEIN_1206.ipadFamily[fam]);
  for (const [st, row] of Object.entries(PRICE_TABLE[id])) for (const [condition, cell] of Object.entries(row)) {
    if (condition === "broken" || (condition === "sealed" && IPAD_SEALED_1125[id])) continue;
    const t = cellularTerms(id, condition, st), cellular = Math.round(cell * t.mult) + t.bonus;
    if (cellular > most) fail(`${id} ${st} ${condition}: cellular $${cellular} is over Apple's ${fam} top less the room ($${most})`);
    else apple++;
  }
}
console.log(`Apple Trade In less the room: ${apple} offers ok`);

// Rule 8: MacBooks
let macs = 0;
const MAC_FOLLOWS_IWM = new Set(["mba13m3", "mba15m3", "mbp14m3"]);
for (const [id, configs] of Object.entries(MAC_SEALED_1125)) {
  const spec = MACBOOK_SPECS[id];
  const quote = (p, m, s) => ["sealed", "mint", "good", "fair"].map((condition) => {
    const r = quoteMacBook({ modelId: id, processor: p, memory: m, storage: s, condition });
    return r.ok ? r.offer : 0;
  });
  for (const [key, [sheet, iwm]] of Object.entries(configs)) {
    const got = quote(...key.split("|"));
    // ...and since 2026-12-06 ("make sure we aren't over paying") never closer to the sheet than other new devices.
    const limit = Math.min(MAC_FOLLOWS_IWM.has(id) && sheet < 1000 ? iwm - 100 : Math.max(sheet, iwm) - 300, sheet - PAID_UNDER - 40);
    if (String(got) !== String(MAC_OFFERS[id]?.[key])) fail(`${id} ${key} quotes ${got}, MAC_OFFERS says ${MAC_OFFERS[id]?.[key]}`);
    else if (got[0] > limit) fail(`${id} ${key} sealed $${got[0]} is over $${limit} (sheet $${sheet}, ItsWorthMore $${iwm})`);
    else macs++;
  }
  // Every config, listed or not, in order of parts and of condition.
  const all = spec.processors.flatMap((p) => spec.memory.flatMap((m) => spec.storage.map((s) => ({ key: `${p.id} ${m.id} ${s.id}`, parts: [p.adj ?? 0, m.adj ?? 0, s.adj ?? 0], o: quote(p.id, m.id, s.id) }))));
  for (const a of all) {
    if (a.o[1] > a.o[0] - 40 || a.o[2] > a.o[1] || a.o[3] > a.o[2]) fail(`${id} ${a.key} conditions out of order: ${a.o}`);
    for (const b of all) if (a.parts.every((x, i) => x >= b.parts[i]) && a.o.some((x, i) => x < b.o[i])) fail(`${id} ${a.key} (${a.o}) pays less than ${b.key} (${b.o})`);
  }
}
console.log(`\nsealed iPads and Watch Ultras: ${ipads} ok; MacBooks on the sheet: ${macs} ok`);

const listed = (id, st, i, carrier) => ATLAS_16[id] ? ATLAS_16[id][carrier === "unlocked" ? "unlocked" : "locked"][st]?.[[3, 4, 6, 7][i]] : SHEET[id]?.[carrier === "unlocked" ? "un" : "lk"][st]?.[i];
// Rule 12: what a used T-Mobile iPhone pays on top, and the most it may pay so that
// $50 is left: unlocked for $100 and sold to Atlas ($10 under its sheet), or sold
// locked ($25 under), whichever is better. Not on broken ones.
const tmoExtra = (id) => /^ip1[78]/.test(id) ? 100 : /^ip1[3-6]/.test(id) ? 50 : 0;
const tmoMost = (id, st, i, normal) => Math.max(normal, Math.min(normal + tmoExtra(id), Math.max(listed(id, st, i, "unlocked") - 10 - 100, listed(id, st, i, "tmobile") - 25) - 50));

// Rules 9 and 10: the 16 series, through the real engine.
let under16 = 0, atlas = 0;
const q16 = (modelId, storage, condition, carrier, brokenGlass) => quoteDeviceSync({ modelId, modelLabel: LABELS[modelId], storage, condition, brokenGlass, carrier, carrierLocked: carrier !== "unlocked", isPhone: true }, EMPTY_OVERRIDES).offer;
for (const [big, small, gap] of [["ip16pm", "ip16p", 10], ["ip16pm", "ip16plus", 10], ["ip16p", "ip16plus", 5], ["ip16plus", "ip16", 5], ["ip16", "ip16e", 5]]) {
  for (const st of Object.keys(PRICE_TABLE[small])) for (const carrier of ["unlocked", "tmobile", "att", "verizon", "other"]) for (const [condition, glass] of [["sealed"], ...CONDS.map((c) => [c]), ["broken", "both"]]) {
    // The Pro's small-carrier offers were always oddly low; only the Max bounds the Plus there.
    if (big === "ip16p" && carrier === "other") continue;
    const [b, o] = [big, small].map((id) => q16(id, st, condition, carrier, glass));
    if (b == null || o == null) continue; // not made in that size, or a hand quote
    if (o > b - gap) fail(`${LABELS[small]} ${st} ${condition}${glass ? " (both sides)" : ""} ${carrier} $${o} is not $${gap} under the ${LABELS[big]} $${b}`);
    else under16++;
  }
}
// Rule 17. Like New = mint. An odd step next to one of these (a bigger size or a newer model
// paying less, Other / Prepaid further under) is left as it is: he sets these by hand.
// The bigger sizes named here are lifted to the 256GB's price, so the build's own rule
// (a bigger size never pays less, price-invariants.ts) holds next to his prices.
const OWNER_USED = {
  ip17pm: { "256": { mint: 600, good: 600 }, "512": { good: 600 } },
  ip18pm: { "256": { mint: 630 } },
  ip17p: { "256": { mint: 480 } },
  ip16pm: { "256": { mint: 345, good: 325, fair: 225 }, "512": { mint: 345, good: 325, fair: 225 }, "1tb": { good: 325, fair: 225 } },
  gs26u: { "256": { mint: 345 }, "512": { mint: 345 }, "1tb": { mint: 345 } },
};
const OWNER_USED_CARRIERS = new Set(["att", "verizon"]), OWNER_USED_LEAST = 40;
const ownerUsed = (id, st, c, carrier) => (OWNER_USED_CARRIERS.has(carrier) ? OWNER_USED[id]?.[st]?.[c] : undefined);
let owned = 0;
const ownerSet = (at, o, id, st, c, carrier, atlas) => {
  const own = ownerUsed(id, st, c, carrier);
  if (own == null) return false;
  if (o !== own) fail(`${at} $${o} is not the owner's $${own} (OWNER_USED)`);
  else if (atlas != null && own > atlas - OWNER_USED_LEAST) fail(`${at}: the owner's $${own} is within $${OWNER_USED_LEAST} of Atlas's $${atlas}, ask him`);
  else owned++;
  return true;
};
const ROOM_16 = { unlocked: [110, 60], tmobile: [125, 70], att: [145, 75], verizon: [145, 75], other: [145, 75] }; // [used, broken]
for (const [id, sides] of Object.entries(ATLAS_16)) for (const [side, sizes] of Object.entries(sides)) for (const [st, [, , , a, b, , c, d]] of Object.entries(sizes)) {
  for (const carrier of side === "unlocked" ? ["unlocked"] : ["tmobile", "att", "verizon", "other"]) {
    for (const [i, [condition, price]] of [["mint", a], ["good", b], ["fair", c], ["broken", d]].entries()) {
      const o = q16(id, st, condition, carrier);
      if (o == null || price == null) continue;
      if (ownerSet(`${id} ${st} ${condition} ${carrier}`, o, id, st, condition, carrier, price)) continue; // his price (rule 17): exact, and under Atlas by OWNER_USED_LEAST
      if (carrier === "tmobile" && i < 3) {
        const most = tmoMost(id, st, i, Math.max(price - ROOM_16.tmobile[0], Math.min(60, price - 90)));
        if (o > most) fail(`${id} ${st} ${condition} ${carrier}: $${o} is over $${most} (Atlas $${price})`);
        else atlas++;
        continue;
      }
      const need = condition === "broken" ? ROOM_16[carrier][1] : o <= 60 ? 90 : ROOM_16[carrier][0];
      if (price - o < need) fail(`${id} ${st} ${condition} ${carrier}: $${o} is only $${price - o} under Atlas $${price} (need ${need})`);
      else atlas++;
    }
  }
}
for (const [carrier, paid] of [["unlocked", PAID_16PLUS_128_SEALED.unlocked], ["tmobile", PAID_16PLUS_128_SEALED.locked], ["att", PAID_16PLUS_128_SEALED.locked]]) {
  const o = q16("ip16plus", "128", "sealed", carrier);
  if (paid - o < LEAST_LEFT) fail(`ip16plus 128 sealed ${carrier}: $${o} leaves $${paid - o} of the $${paid} the owner is paid`);
  else atlas++;
}
console.log(`16 series: ${under16} offers in order, ${atlas} with their room under Atlas`);

// Rule 11: used phones off Atlas. Columns A, B, C, D = mint, good, fair, broken.
const DUO_EXTRA = 80; // owner 2026-12-04: Duo prices drop fast
const USED_ROOM = { unlocked: [120, 60, 0.5], tmobile: [125, 70, 0.5], att: [145, 75, 0.42], verizon: [145, 75, 0.42] };
const CARRIERS = [...Object.keys(USED_ROOM), "other"], floor5 = (x) => Math.floor(x / 5) * 5;
function mostUsed(id, st, i, carrier) {
  if (carrier === "other") return prepaidOffer(mostUsed(id, st, i, "att"));
  const p = listed(id, st, i, carrier), [room, broken, share] = USED_ROOM[carrier], pays = p - (carrier === "unlocked" ? 10 : 25);
  // Duo: 25% more often than $120, and nothing automatic on a broken one.
  if (id === "ipduo") return i === 3 ? -1 : floor5(Math.min(p - room, pays * 0.75 - (room === 145 ? 20 : 0)) + (carrier === "tmobile" ? TMO_UNLOCK.ipduo : 0)) - DUO_EXTRA;
  const most = Math.max(p - (i === 3 ? broken : room), Math.min(floor5(pays * share), pays - 40));
  return carrier === "tmobile" && i < 3 ? tmoMost(id, st, i, most) : most;
}
let used = 0;
const under = (what, o, limit, why) => { if (o != null && limit != null && o > limit) fail(limit < 0 ? `${what} $${o} must be a hand quote` : `${what} $${o} is over $${limit} (${why})`); else used++; };
for (const id of ATLAS_USED) for (const carrier of CARRIERS) Object.keys(PRICE_TABLE[id]).forEach((st) => {
  const sizes = Object.keys(SHEET[id].un), bigger = sizes[sizes.indexOf(st) + 1];
  const offers = ["sealed", ...CONDS].map((c) => q16(id, st, c, carrier));
  CONDS.forEach((c, i) => {
    const o = offers[i + 1], at = `${id} ${st} ${c} ${carrier}`;
    if (ownerSet(at, o, id, st, c, carrier, listed(id, st, i, carrier))) return;
    under(at, o, mostUsed(id, st, i, carrier), `Atlas lists $${listed(id, st, i, carrier)}`);
    const better = offers.slice(0, i + 1).filter((x) => x != null);
    if (better.length) under(at, o, Math.min(...better) - 5, "a better condition");
    if (bigger) under(at, o, q16(id, bigger, c, carrier), "the bigger size");
    if (carrier !== "unlocked") under(at, o, q16(id, st, c, carrier === "other" || carrier === "verizon" ? "att" : carrier === "att" ? "tmobile" : "unlocked"), "an easier carrier");
  });
});
const GEN = (n, names) => names.map((v) => `ip${n}${v}`);
const BETTER = [ // [better, lesser, least gap]
  ["ip18pm", "ip18p", 10], ["ip17pm", "ip17p", 10], ["ip17p", "ip17", 5], ["ip17p", "ip17air", 5], ["ip17", "ip17e", 5], ["ip17air", "ip17e", 5],
  ...[15, 14].flatMap((n) => { const [pm, p, plus, base] = GEN(n, ["pm", "p", "plus", ""]); return [[pm, p, 10], [pm, plus, 10], [p, plus, 5], [plus, base, 5]]; }),
  ...[13, 12].flatMap((n) => { const [pm, p, base, mini] = GEN(n, ["pm", "p", "", "mini"]); return [[pm, p, 10], [p, base, 5], [base, mini, 5]]; }),
  ["ip11pm", "ip11p", 10], ["ip11p", "ip11", 5],
  // Same model, a year newer: only where Atlas pays at least as much for it.
  ["ip18pm", "ip17pm"], ["ip18p", "ip17p"],
  ...[[16, 15, ["pm", "p", "plus", ""]], [15, 14, ["pm", "p", "plus", ""]], [14, 13, ["pm", "p", ""]], [13, 12, ["pm", "p", "", "mini"]], [12, 11, ["pm", "p", ""]]].flatMap(([a, b, v]) => v.map((x) => [`ip${a}${x}`, `ip${b}${x}`])),
];
for (const [big, small, gap] of BETTER) if (ATLAS_USED.has(small) && (ATLAS_USED.has(big) || ATLAS_16[big])) {
  for (const st of Object.keys(PRICE_TABLE[small])) for (const carrier of CARRIERS) CONDS.forEach((c, i) => {
    const b = q16(big, st, c, carrier), theirs = listed(big, st, i, carrier);
    if (b == null || ownerUsed(small, st, c, carrier) != null || (gap == null && theirs != null && theirs < listed(small, st, i, carrier))) return;
    under(`${small} ${st} ${c} ${carrier}`, q16(small, st, c, carrier), b - (gap ?? 0), `${big} pays $${b}`);
  });
}
console.log(`used iPhones off Atlas: ${used} checks ok`);

// Rule 14: used Galaxys off Atlas. Columns A, B, B/C, Cracked = mint, good, fair, broken.
const GALAXY_ROOM = { unlocked: [120, 60, 0.5], tmobile: [125, 70, 0.5], att: [125, 70, 0.5], verizon: [125, 70, 0.5] };
const SKU = (await import("../app/data/sku-labels.json", { with: { type: "json" } })).default;
const qGalaxy = (modelId, storage, condition, carrier) => quoteDeviceSync({ modelId, modelLabel: SKU[modelId], storage, condition, brokenDisplay: "outer", carrier, carrierLocked: carrier !== "unlocked", isPhone: true }, EMPTY_OVERRIDES).offer;
const phonesSoFar = used;
for (const [id, sides] of Object.entries(ATLAS_GALAXY)) for (const carrier of CARRIERS) Object.keys(PRICE_TABLE[id]).forEach((st) => {
  const prices = sides[carrier === "unlocked" ? 0 : 1], [room, broken, share] = GALAXY_ROOM[carrier] ?? GALAXY_ROOM.att, offers = ["sealed", ...CONDS].map((x) => qGalaxy(id, st, x, carrier));
  CONDS.forEach((cond, i) => {
    const o = offers[i + 1], at = `${id} ${st} ${cond} ${carrier}`, p = i === 1 && prices[1] != null ? Math.min(prices[0], prices[1]) : prices[i];
    if (ownerSet(at, o, id, st, cond, carrier, p)) return;
    if (p != null) {
      const pays = p - (carrier === "unlocked" ? 10 : 25);
      const most = Math.max(p - (i === 3 ? broken : room), Math.min(floor5(pays * share), pays - 40));
      under(at, o, carrier === "other" ? prepaidOffer(most) : most, `Atlas lists $${p}`);
    }
    const better = offers.slice(0, i + 1).filter((x) => x != null);
    if (better.length) under(at, o, Math.min(...better) - 1, "a better condition");
    if (carrier !== "unlocked") under(at, o, qGalaxy(id, st, cond, carrier === "att" ? "unlocked" : "att"), "an easier carrier");
    const sizes = Object.keys(PRICE_TABLE[id]).sort((a, b) => parseInt(a) * (a.endsWith("tb") ? 1024 : 1) - parseInt(b) * (b.endsWith("tb") ? 1024 : 1)), up = sizes[sizes.indexOf(st) + 1];
    if (up) under(at, o, qGalaxy(id, up, cond, carrier), "the bigger size");
  });
});
// The lesser Galaxy never pays more than the better one, listed at Atlas or not.
for (const [big, small, gap] of [["gs26u", "gs26p", 10], ["gs26p", "gs26", 5], ["gs25u", "gs25p", 10], ["gs25u", "gs25edge", 10], ["gs25p", "gs25edge", 0], ["gs25edge", "gs25", 0], ["gs25p", "gs25", 5], ["gs25", "gs25fe", 5], ["gs24u", "gs24p", 10], ["gs24p", "gs24", 5], ["gs24", "gs24fe", 5], ["gs23u", "gs23p", 10], ["gs23p", "gs23", 5], ["gs23", "gs23fe", 5], ["gs22u", "gs22p", 10], ["gs22p", "gs22", 5], ["gs21u", "gs21p", 5], ["gs21p", "gs21", 5], ["gs21", "gs21fe", 0], ["gs20u", "gs20p", 5], ["gs20p", "gs20", 5], ["gs20", "gs20fe", 0], ["gnote10p", "gnote10", 5], ["gnote10p5g", "gnote10p", 0], ["gzfold8u", "gzfold8", 10], ["gzflip7", "gzflip7fe", 5]]) {
  for (const st of Object.keys(PRICE_TABLE[small])) for (const carrier of CARRIERS) CONDS.forEach((cond, i) => {
    const b = qGalaxy(big, PRICE_TABLE[big][st] ? st : Object.keys(PRICE_TABLE[big])[0], cond, carrier);
    if (b != null && (PRICE_TABLE[big][st] || !ATLAS_GALAXY[small])) under(`${small} ${st} ${cond} ${carrier}`, qGalaxy(small, st, cond, carrier), b - (i === 3 || b - gap < 26 ? 0 : gap), `${big} pays $${b}`);
  });
}
console.log(`used Galaxys off Atlas: ${used - phonesSoFar} checks ok`);
console.log(`the owner's own used prices: ${owned} ok`);

// Rule 15: Other / Prepaid against AT&T and locked Verizon, every phone that has a price.
// Sealed ones the sheet pays less for on a small carrier keep what they paid before (and
// the Excellent Pixel 8 Pro with them, so it stays under the sealed one).
const PREPAID_LOW = new Set(["gs24p 256 sealed", "px9p 256 sealed", "px8p 128 sealed", "px8p 128 mint"]);
let prepaid = 0;
for (const id of Object.keys(PRICE_TABLE)) if (CARRIER_DEDUCTIONS[id]) for (const st of Object.keys(PRICE_TABLE[id])) for (const cond of ["sealed", ...CONDS]) {
  const [att, vzw, oth] = ["att", "verizon", "other"].map((k) => qGalaxy(id, st, cond, k)), at = `${id} ${st} ${cond}`;
  if (att == null || vzw == null) { if (oth != null) fail(`${at}: Other / Prepaid $${oth}, AT&T or Verizon is a hand quote`); continue; }
  const locked = Math.min(att, vzw), slack = locked >= 120 ? 1 : 8;
  // Cells priced by one flat gap per model (CARRIER_DEDUCTIONS) take the full $40 on cheap ones too.
  const want = SHEET_LOCKED_OFFERS[id]?.[st]?.[cond] ? prepaidOffer(locked) : locked - 40;
  if (oth != null && oth > locked) fail(`${at}: Other / Prepaid $${oth} is over locked $${locked}`);
  else if (want >= 26 + slack && (oth ?? 0) < want - slack && !PREPAID_LOW.has(at) && ownerUsed(id, st, cond, "att") == null) fail(`${at}: Other / Prepaid $${oth}, should be about $${want} (locked $${locked})`);
  else prepaid++;
}
console.log(`Other / Prepaid: ${prepaid} offers checked against AT&T and Verizon`);

console.log(`\nbuyer-sheet check: ${ok} ok, ${accepted} accepted exceptions, ${warns} warnings, ${fails} FAILURES`);
process.exit(fails > 0 ? 1 : 0);
