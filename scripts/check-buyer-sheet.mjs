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
//   3. 17 Pro Max (and future higher-tier devices) bid HIGH: used/sealed
//      unlocked offers should land ~$75-85 under the sheet.
//   4. Open-box: Excellent (mint) unlocked offers must stay under the
//      sheet's open-activated prices (sealed − open deduction).
//   5. (2026-12-02) The owner is paid $50 UNDER the sheet, so every price the
//      2026-11-25 sheet lists needs our offer $150-170 under it. Excellent
//      must also clear the B grade and sealed the opened price (after that
//      $50), so a phone one step worse than claimed never loses money.
//      T-Mobile Duo / 18 Pro Max / 17 Pro Max may run 180 / 100 / 80 higher:
//      he unlocks those.
//   6. (2026-12-02) Sealed 18 / 17 Pro Max pay by color: the color's own sheet
//      price, with the same room under it as the cheapest color. Asked only
//      where the colors really differ, and only on sealed.
//   7. (2026-12-02) Sealed iPad Pro M4/M5 and Air M3/M4: $150 or more under the
//      sheet on Wi-Fi ($125 on the cheapest 11" Air M3). Cellular still clears
//      $45, even a Verizon one, at the better of this buyer (after his $50) and
//      ItsWorthMore.
//   8. (2026-12-02) MacBooks: sealed $300 or more under the sheet, or under
//      ItsWorthMore where that pays more. The M3 Airs and 14" M3s the sheet has
//      under $1000 only follow ItsWorthMore ($100 or more under it). Excellent
//      stays under sealed, and a better Mac never pays less than a lesser one.
//   9. (2026-12-03) 16 series in order: Pro and Plus $10 or more under the same
//      Pro Max, Plus under the Pro, 16 under the Plus, 16e under the 16.
//  10. (2026-12-03) Used and sealed unlocked 16s off the Atlas sheet: $110 or
//      more under it unlocked, $125 T-Mobile, $145 AT&T; broken $60 / $70 / $75
//      under Grade D. Offers of $60 or less only need $90.
//  11. (2026-12-04) Used iPhones in ATLAS_USED go by the Atlas A/B/C/D columns,
//      with the same room as the 16s. Cheap ones: at most half of what the owner
//      gets (AT&T 42%, small carriers 25%), always leaving $40. A better condition,
//      bigger size or better model never pays less, locked never more than
//      unlocked, and an older model not more than the same newer one unless Atlas
//      pays more for it. Sealed is not part of this.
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

const { PRICE_TABLE, CARRIER_DEDUCTIONS, carrierGapForCondition, sealedColorOptions } = await import("../app/data/prices.ts");
const { RESELL_ESTIMATES, MARGIN_FLOOR_MULT, EBAY_FEE_MULT } = await import("../app/lib/resell-estimates.ts");
const { quoteDeviceSync, EMPTY_OVERRIDES } = await import("../app/lib/quote-engine.ts");
const { quoteMacBook } = await import("../app/lib/macbook-quote.ts");
const { MAC_OFFERS } = await import("../app/lib/mac-offers.ts");
const { cellularTerms } = await import("../app/lib/ipad-cellular.ts");
const { MACBOOK_SPECS } = await import("../app/data/prices.ts");
const { SHEET, USED_1125, SEALED_UN_1125, SEALED_BY_COLOR, MAC_SEALED_1125, IPAD_SEALED_1125, ATLAS_16, ATLAS_USED, PAID_16PLUS_128_SEALED } = await import("./buyer-sheet-data.mjs");

// T-Mobile he can unlock, so it's worth this much more to him (2026-12-02).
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
  // Sonny's live locked calibration 2026-07-11 ("170 unlocked / 120 locked")
  // outranks the sheet on the 13 — he moves these at those numbers.
  "ip13 LOCKED",
  // Sealed locked legacy: the sheet pays $35-65 for sealed 11/12-era locked
  // units — cutting quotes that far kills the lead for near-zero volume.
  "ip11 LOCKED sealed", "ip12 LOCKED sealed",
  // 17 Air anchors to ItsWorthMore − $100 (owner 2026-07-14: "we are paying
  // way too low for 17 air — do 100 below itsworth"); the buyer sheet
  // craters on Airs and they exit elsewhere. 1TB used-locked runs over the
  // sheet's locked column by design.
  "ip17air LOCKED",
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

// Rule 5: the 2026-11-25 sheet minus $150-170, through the real quote engine.
const NET = 50; // the owner is paid this much under the sheet
// Lower on purpose, as `${id} ${st} ${cond} ${carrier}`:
const UNDER_BAND = new Set([
  // Locked can't beat the owner's $600 unlocked 16 Pro Max pin.
  "ip16pm 1tb sealed att", "ip16pm 1tb sealed tmobile",
  // Off the owner's own $350 payout, not the sheet's $410 - 50.
  "ip16plus 128 sealed att",
]);
// A 17 Air 1TB can't quote under the 512, so an opened one loses $20.
const OPEN_OK = new Set(["ip17air 1tb"]);
let band = 0;
function checkBand(id, st, cond, carrier, sheet, nextGrade) {
  const r = quoteDeviceSync({ modelId: id, modelLabel: LABELS[id], storage: st, condition: cond, carrier, isPhone: true }, EMPTY_OVERRIDES);
  if (r.offer == null) return; // manual review
  const extra = carrier === "tmobile" && cond !== "broken" ? TMO_UNLOCK[id] ?? 0 : 0;
  sheet += extra;
  if (nextGrade != null) nextGrade += extra;
  if (extra) {
    const un = quoteDeviceSync({ modelId: id, modelLabel: LABELS[id], storage: st, condition: cond, carrier: "unlocked", isPhone: true }, EMPTY_OVERRIDES);
    if (un.offer != null && r.offer > un.offer) fail(`${id} ${st} ${cond} T-Mobile $${r.offer} beats unlocked $${un.offer}`);
  }
  const under = sheet - r.offer;
  const open = cond === "sealed" && carrier === "unlocked" ? SHEET[id].openDeduct?.[st] ?? 0 : 0;
  // Lowest the buffers can push it; broken and the $1100 Duo cap go lower.
  const floor = Math.min(sheet - 170, sheet - open - 60, cond === "mint" ? nextGrade - 80 : Infinity);
  const low = cond === "broken" || (id === "ipduo" && carrier !== "unlocked") || UNDER_BAND.has(`${id} ${st} ${cond} ${carrier}`);
  const at = `${id} ${st} ${cond} ${carrier}: $${r.offer}`;
  if (under < 150) fail(`${at} is only $${under} under sheet $${sheet} (need 150)`);
  else if (cond === "mint" && r.offer > nextGrade - NET) fail(`${at} loses money if it comes in as B ($${nextGrade} - ${NET})`);
  else if (open && r.offer > sheet - open - NET && !OPEN_OK.has(`${id} ${st}`)) fail(`${at} loses money if it was opened ($${sheet - open} - ${NET})`);
  else if (r.offer < floor && !low) fail(`${at} is $${under} under sheet $${sheet}, lower than the rules ask ($${floor})`);
  else band++;
}
for (const [id, sh] of Object.entries(SHEET)) {
  if (USED_1125.has(id)) {
    for (const [st, g] of Object.entries(sh.un)) CONDS.forEach((cond, i) => checkBand(id, st, cond, "unlocked", g[i], g[i + 1]));
    for (const [st, g] of Object.entries(sh.lk)) CONDS.forEach((cond, i) => ["att", "tmobile"].forEach((k) => checkBand(id, st, cond, k, g[i], g[i + 1])));
  }
  if (SEALED_UN_1125.has(id)) for (const [st, p] of Object.entries(sh.sealedUn)) checkBand(id, st, "sealed", "unlocked", p);
  for (const [st, p] of Object.entries(sh.sealedLk ?? {})) ["att", "tmobile"].forEach((k) => checkBand(id, st, "sealed", k, p));
}
console.log(`2026-11-25 sheet band: ${band} offers $150-170 under (or lower on purpose)`);

// Rule 6: color, through the real engine (the color rides in the storage label).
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
      if (offer !== plain + price - low) fail(`${id} ${label} sealed ${carrier}: $${offer}, expected $${plain + price - low}`);
      else if (price + (carrier === "tmobile" ? TMO_UNLOCK[id] : 0) - offer < 150) fail(`${id} ${label} sealed ${carrier}: only $${price - offer} under sheet $${price} (need 150)`);
      else colors++;
      for (const c of CONDS) if (quoteAt(id, label, c, carrier) !== quoteAt(id, st, c, carrier)) fail(`${id} ${label} ${c} ${carrier}: color changes a used price`);
    }
  }
}
console.log(`sealed by color: ${colors} offers match the color's own sheet price`);

// Rule 3: 17PM higher-bid window (sheet − 75..85) on used unlocked
for (const [st, grades] of Object.entries(SHEET.ip17pm.un)) {
  CONDS.forEach((cond, i) => {
    const o = offer("ip17pm", st, cond, 0);
    if (o == null) return;
    const under = grades[i] - o;
    if (under < 75 || under > 85) warn(`ip17pm ${st} ${cond}: $${o} is $${under} under sheet $${grades[i]} (target 75-85)`);
  });
}

// Rule 7: sealed iPads
let ipads = 0;
for (const [id, sizes] of Object.entries(IPAD_SEALED_1125)) {
  for (const [st, [wifi, fiveG, verizon, iwmWifi, iwmCell]] of Object.entries(sizes)) {
    const cell = PRICE_TABLE[id][st].sealed;
    const at = (condition) => { const t = cellularTerms(id, condition); return Math.round(PRICE_TABLE[id][st][condition] * t.mult) + t.bonus; };
    const offer = at("sealed"), used = at("mint");
    const bad = [];
    if (cell > wifi - (id === "ipadair11m3" && st === "128" ? 125 : 150) || cell > iwmWifi + 25) bad.push(`Wi-Fi $${cell} vs sheet $${wifi}, ItsWorthMore $${iwmWifi}`);
    const cheapest = Math.min(fiveG, verizon); // no funnel asks the carrier
    if (offer > Math.max(cheapest - 50, iwmCell) - 45) bad.push(`cellular $${offer} vs sheet $${cheapest}, ItsWorthMore $${iwmCell}`);
    if (offer <= used) bad.push(`cellular $${offer} is no better than Excellent $${used}`);
    bad.forEach((b) => fail(`${id} ${st} sealed ${b}`));
    if (!bad.length) ipads++;
  }
}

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
    const limit = MAC_FOLLOWS_IWM.has(id) && sheet < 1000 ? iwm - 100 : Math.max(sheet, iwm) - 300;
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
console.log(`\nsealed iPads: ${ipads} sizes ok; MacBooks on the sheet: ${macs} ok`);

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
const ROOM_16 = { unlocked: [110, 60], tmobile: [125, 70], att: [145, 75], verizon: [145, 75], other: [145, 75] }; // [used, broken]
for (const [id, sides] of Object.entries(ATLAS_16)) for (const [side, sizes] of Object.entries(sides)) for (const [st, [sealed, open, , a, b, , c, d]] of Object.entries(sizes)) {
  for (const carrier of side === "unlocked" ? ["unlocked"] : ["tmobile", "att", "verizon", "other"]) {
    for (const [condition, price] of [["mint", a], ["good", b], ["fair", c], ["broken", d]]) {
      const o = q16(id, st, condition, carrier);
      if (o == null || price == null) continue;
      const need = condition === "broken" ? ROOM_16[carrier][1] : o <= 60 ? 90 : ROOM_16[carrier][0];
      if (price - o < need) fail(`${id} ${st} ${condition} ${carrier}: $${o} is only $${price - o} under Atlas $${price} (need ${need})`);
      else atlas++;
    }
    if (side !== "unlocked") continue;
    const o = q16(id, st, "sealed", carrier);
    if (sealed - o < 110) fail(`${id} ${st} sealed: $${o} is only $${sealed - o} under Atlas $${sealed} (need 110)`);
    else if (open - 10 - o < 70) fail(`${id} ${st} sealed: $${o} leaves under $70 if it was opened (Atlas $${open} - 10)`);
    else atlas++;
  }
}
for (const [carrier, paid] of [["unlocked", PAID_16PLUS_128_SEALED.unlocked], ["tmobile", PAID_16PLUS_128_SEALED.locked], ["att", PAID_16PLUS_128_SEALED.locked]]) {
  const o = q16("ip16plus", "128", "sealed", carrier);
  if (paid - o < 100) fail(`ip16plus 128 sealed ${carrier}: $${o} leaves under $100 of the $${paid} the owner is paid`);
  else atlas++;
}
console.log(`16 series: ${under16} offers in order, ${atlas} with their room under Atlas`);

// Rule 11: used phones off Atlas. Columns A, B, C, D = mint, good, fair, broken.
const USED_ROOM = { unlocked: [120, 60, 0.5], tmobile: [125, 70, 0.5], att: [145, 75, 0.42], verizon: [145, 75, 0.42], other: [245, 175, 0.25] };
const CARRIERS = Object.keys(USED_ROOM), floor5 = (x) => Math.floor(x / 5) * 5;
const listed = (id, st, i, carrier) => ATLAS_16[id] ? ATLAS_16[id][carrier === "unlocked" ? "unlocked" : "locked"][st]?.[[3, 4, 6, 7][i]] : SHEET[id]?.[carrier === "unlocked" ? "un" : "lk"][st]?.[i];
function mostUsed(id, st, i, carrier) {
  const p = listed(id, st, i, carrier), [room, broken, share] = USED_ROOM[carrier], pays = p - (carrier === "unlocked" ? 10 : 25);
  return Math.max(p + (carrier === "tmobile" && i < 3 ? TMO_UNLOCK[id] ?? 0 : 0) - (i === 3 ? broken : room), Math.min(floor5(pays * share), pays - 40));
}
let used = 0;
const under = (what, o, limit, why) => { if (o != null && limit != null && o > limit) fail(`${what} $${o} is over $${limit} (${why})`); else used++; };
for (const id of ATLAS_USED) for (const carrier of CARRIERS) Object.keys(PRICE_TABLE[id]).forEach((st) => {
  const sizes = Object.keys(SHEET[id].un), bigger = sizes[sizes.indexOf(st) + 1];
  const offers = ["sealed", ...CONDS].map((c) => q16(id, st, c, carrier));
  CONDS.forEach((c, i) => {
    const o = offers[i + 1], at = `${id} ${st} ${c} ${carrier}`;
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
    if (b == null || (gap == null && theirs != null && theirs < listed(small, st, i, carrier))) return;
    under(`${small} ${st} ${c} ${carrier}`, q16(small, st, c, carrier), b - (gap ?? 0), `${big} pays $${b}`);
  });
}
console.log(`used iPhones off Atlas: ${used} checks ok`);

console.log(`\nbuyer-sheet check: ${ok} ok, ${accepted} accepted exceptions, ${warns} warnings, ${fails} FAILURES`);
process.exit(fails > 0 ? 1 : 0);
