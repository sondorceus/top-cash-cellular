// BOT/FUNNEL PARITY GATE — asserts the marketplace-bot quote engine
// (app/lib/quote.ts, used by the site chat and lead tooling) produces EXACTLY the
// number the customer funnel would show for the same device spec.
//
// Why this exists: the two engines implement "the same" math independently,
// and they drifted — after the 2026-07-14 sealed recabs the bot quoted a
// sealed 17 Pro Max 1TB $220 under the funnel (it still derived sealed =
// mint + premium while the funnel reads the sealed cell). This sweep makes
// that class of drift a build failure instead of a discovery.
//
// Runs in `prebuild` via tsx (quote.ts uses Next-style extensionless
// imports plain node can't load): npm run build fails → deploy fails.
//
// Scope: every phone in PRICE_TABLE × storage × condition × carrier config,
// funnel core math (cell − gap + bonus − penalties, margin cap, galaxy
// drop, MIN_OFFER manual-review) vs quoteDevice() with empty overrides.
// Skipped combos (intentional divergence): rows without a sealed cell
// (bot's mint+premium fallback serves watches/tablets the funnel prices
// via multipliers).
//
// Two more gates ride along (both fail the build):
//  - LABELS: every PRICE_TABLE model a funnel can submit (app/page.tsx model
//    lists, app/go/board.ts) has an app/data/sku-labels.json entry and its
//    funnel label resolves back to that id in the server's anti-tamper cap
//    (server-quote-cap.ts). The 2026-09-14 lineup shipped without labels,
//    which silently removed the ceiling on the priciest phones on the site.
//    Fix: `python scripts/extract-sku-labels.py`.
//  - CHAT: the site chat's get_quote text → row mapping (sell-tools.ts)
//    gives every priced phone row a display name that maps back to itself,
//    and never maps a funnel label to a DIFFERENT device (Galaxy S25 Edge
//    once quoted as an S25, Note 20 as an S20, a Duo laptop as the iPhone
//    Duo). No match (a team quote) is allowed for a funnel label.
//  - FOLDABLES: a folding phone with a broken inner display, both displays or
//    no answer never gets an automatic price, from the engine, the chat or the
//    server's cap on a posted lead (app/lib/foldables.ts). The sweep above
//    prices broken foldables as outer-display damage, the one kind that has one.

import { readFileSync } from "fs";
import { PRICE_TABLE, MIN_OFFER, carrierGapForCondition, CARRIER_DEDUCTIONS, MANUAL_REVIEW_DEVICES } from "../app/data/prices";
import { marginCapFor, applyGalaxyDrop, iwmRuleCeiling } from "../app/lib/resell-estimates";
import { quoteDevice, type PriceOverrides } from "../app/lib/quote";
import { authoritativeLineCap, resolveModelIdFromLabel } from "../app/lib/server-quote-cap";
import { nameToSlug, runQuote, slugToDisplay } from "../app/lib/sell-tools";
import { isFoldable, withBrokenDisplay } from "../app/lib/foldables";
import { BOARD_MODELS } from "../app/go/board";
import skuLabelsJson from "../app/data/sku-labels.json";

const EMPTY: PriceOverrides = { priceTable: {}, carrierDeductions: {}, baseOverrides: {}, conditionAdj: {} };

// Funnel labels straight from page.tsx model definitions — resell-cap
// matching must behave exactly like the live site.
const pageSrc = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
const LABELS: Record<string, string> = {};
for (const m of pageSrc.matchAll(/id:\s*"([^"]+)",\s*label:\s*"([^"]+)"/g)) {
  if (!(m[1] in LABELS)) LABELS[m[1]] = m[2];
}

// Every model label a funnel can submit: page.tsx `{ id, label }` model
// entries (escaped quotes kept — MacBook/iPad labels carry `\"`) plus the
// /go board. Only PRICE_TABLE ids are gated.
const SKU_LABELS = skuLabelsJson as Record<string, string>;
const FUNNEL: { id: string; label: string; src: string }[] = [];
for (const m of pageSrc.matchAll(/\{\s*id:\s*"([^"]+)",\s*label:\s*"((?:[^"\\]|\\.)*)"/g)) {
  FUNNEL.push({ id: m[1], label: m[2].replace(/\\(.)/g, "$1"), src: "app/page.tsx" });
}
for (const m of BOARD_MODELS) FUNNEL.push({ id: m.id, label: m.label, src: "app/go/board.ts" });

function labelGate(): string[] {
  const out: string[] = [];
  for (const { id, label, src } of FUNNEL) {
    if (!PRICE_TABLE[id]) continue;
    if (!SKU_LABELS[id]) out.push(`${id}: no app/data/sku-labels.json entry (${src} "${label}")`);
    const got = resolveModelIdFromLabel(label);
    if (got !== id) out.push(`${src} "${label}" (${id}) resolves to ${got ?? "nothing"}`);
  }
  const owner = new Map<string, string>();
  for (const [id, label] of Object.entries(SKU_LABELS)) {
    const k = label.toLowerCase().replace(/\s+/g, " ").trim();
    if (owner.has(k)) out.push(`sku-labels.json: "${label}" is on both ${owner.get(k)} and ${id}`);
    owner.set(k, id);
  }
  return [...new Set(out)];
}

function chatGate(): string[] {
  const out: string[] = [];
  for (const id of Object.keys(PRICE_TABLE)) {
    if (!isPhone(id)) continue;
    const display = slugToDisplay(id);
    // A raw-id "name" drops the row from the chat's INSTANT_CATALOG (the Note
    // rows, S25 Edge and Pixel Fold did). Manual-review rows (gztrifold) are
    // team quotes anyway.
    if (display === id) {
      if (!MANUAL_REVIEW_DEVICES.has(id)) out.push(`${id}: no chat display name (app/lib/sell-tools.ts slugToDisplay)`);
      continue;
    }
    const got = nameToSlug(display)?.slug ?? null;
    if (got !== id) out.push(`"${display}" (${id}) maps to ${got ?? "nothing"}`);
  }
  // Every funnel label, not just phones: "Surface Duo 2" and "ROG Zephyrus
  // Duo 16" once priced off the iPhone Duo row. A series picker named after
  // its base model ({ id: "15", label: "iPhone 15" }) is that row's name.
  for (const { id, label, src } of FUNNEL) {
    const got = nameToSlug(label)?.slug ?? null;
    if (got != null && got !== id && label !== slugToDisplay(got)) out.push(`${src} "${label}" (${id}) maps to ${got}`);
  }
  // Names sellers type that are not our label: Apple calls the 17 Air "iPhone Air" (no number),
  // which found no phone until 2026-12-08. A later, numbered Air is not ours.
  const TYPED: [string, string | null][] = [
    ["iPhone Air 256GB AT&T", "ip17air"], ["iphone air", "ip17air"], ["Apple iPhone Air 1TB unlocked", "ip17air"],
    ["iPhone Air 2", null], ["MacBook Air M3", null], ["iPad Air 11", null],
  ];
  for (const [name, want] of TYPED) {
    const got = nameToSlug(name)?.slug ?? null;
    if (got !== want) out.push(`"${name}" maps to ${got ?? "nothing"}, not ${want ?? "nothing"}`);
  }
  return [...new Set(out)];
}

async function foldGate(): Promise<{ fails: string[]; n: number }> {
  const fails: string[] = [];
  let n = 0;
  const must = (ok: boolean, what: string) => { n++; if (!ok) fails.push(what); };
  const price = (modelId: string, storage: string, condition: string, brokenDisplay?: "outer" | "inner" | "both" | "none") =>
    quoteDevice({ modelId, modelLabel: SKU_LABELS[modelId], storage, condition, carrier: "unlocked", isPhone: true, brokenDisplay }, EMPTY).then((r) => (r.manualReview ? null : r.offer));
  const folds = Object.keys(PRICE_TABLE).filter(isFoldable);
  must(folds.length >= 18, `only ${folds.length} foldable rows recognized`);
  for (const { id, label } of FUNNEL) if (/^(gz|ipduo|px\w*fold)/.test(id)) must(isFoldable(id) && isFoldable(label), `"${label}" (${id}) is not recognized as a foldable`);
  for (const id of folds) {
    for (const st of Object.keys(PRICE_TABLE[id])) {
      for (const condition of ["Broken", withBrokenDisplay("Broken", "inner"), withBrokenDisplay("Broken", "both"), withBrokenDisplay("Good", "inner")]) {
        const cap = await authoritativeLineCap({ model: SKU_LABELS[id], storage: st, condition, carrier: "Unlocked" }, EMPTY);
        must(cap === 0, `${id} ${st} ${condition}: the server would accept $${cap}`);
      }
      for (const d of ["inner", "both", undefined] as const) must((await price(id, st, "broken", d)) == null, `${id} ${st} broken, display ${d}: the engine gives a price`);
      for (const d of ["outer", "none"] as const) {
        const [offer, cap] = [await price(id, st, "broken", d), await authoritativeLineCap({ model: SKU_LABELS[id], storage: st, condition: withBrokenDisplay("Broken", d), carrier: "Unlocked" }, EMPTY)];
        must(id === "ipduo" ? offer == null && cap === 0 : offer == null || (cap != null && cap >= offer), `${id} ${st} broken, ${d}: offer $${offer}, server ceiling $${cap}`);
      }
    }
  }
  // A tier the row lacks, a model with no row, and the chat's own wording.
  for (const [model, storage, condition] of [["Galaxy Z Fold 7", "2 TB", "Broken"], ["Galaxy Z Flip 6", "", "Broken (inner display)"], ["Pixel 10 Pro Fold", "256 GB", "Broken (outer display)"], ["Galaxy Z TriFold", "512 GB", "Broken (both displays)"]])
    must((await authoritativeLineCap({ model, storage, condition }, EMPTY)) === 0, `${model} ${storage} ${condition}: the server has no refusal`);
  for (const condition of ["broken", "cracked inner screen", "outer cracked, inner fine"]) must(!(await runQuote({ model: "Galaxy Z Fold 7", storage: "256", condition, carrier: "unlocked" })).ok, `chat prices a Fold 7 "${condition}"`);
  // Phones that don't fold ignore all of it.
  for (const id of ["ip15pm", "gs25u", "px9p"]) {
    const plain = await price(id, "256", "broken");
    must(plain != null && plain === (await price(id, "256", "broken", "inner")) && ((await authoritativeLineCap({ model: SKU_LABELS[id], storage: "256 GB", condition: "Broken", carrier: "Unlocked" }, EMPTY)) ?? 0) >= plain, `${id}: a normal phone's broken price changed`);
  }
  return { fails, n };
}

const CONDS = ["sealed", "mint", "good", "fair", "broken"] as const;
const CARRIERS = [
  { id: "unlocked", locked: false },
  { id: "tmobile", locked: false },
  { id: "att", locked: false },
  { id: "verizon", locked: true },
  { id: "other", locked: false },
];
const isPhone = (id: string) => /^(ip(?!ad)|gs|gz|px|gnote)/.test(id);

// Funnel-core replica (bot scope: no promos/coupons/accessories).
function funnelOffer(id: string, st: string, cond: string, carrier: string, vzLocked: boolean):
  { offer: number | null; manual: boolean } | null {
  const cell = PRICE_TABLE[id]?.[st]?.[cond];
  if (cell == null) return null; // skip — bot fallback paths are intentional
  const condGap = carrierGapForCondition(id, carrier, cond, vzLocked, st);
  if (condGap?.manual) return { offer: null, manual: true };
  let gap = 0;
  if (condGap != null) gap = condGap.gap;
  else if (carrier === "verizon") gap = vzLocked ? (CARRIER_DEDUCTIONS[id]?.verizon ?? CARRIER_DEDUCTIONS[id]?.att ?? 0) : 0;
  else if (carrier !== "unlocked") gap = CARRIER_DEDUCTIONS[id]?.[carrier] ?? 0;
  const base = Math.max(0, Math.round(cell - gap));
  const bonus = base > 0 ? 25 : 0;
  const raw = Math.max(0, base + bonus);
  // The margin cap is no longer duplicated per surface — page.tsx and
  // quote.ts both call marginCapFor (carrier-aware, and NET_PAYOUTS models
  // skip the eBay haircut), so the funnel model here calls it too. The
  // independently-implemented parts this gate actually guards — cells,
  // carrier gaps, bonuses, galaxy drop, MIN_OFFER — stay duplicated above.
  const cap = marginCapFor({ modelId: id, label: LABELS[id], condition: cond, carrier, carrierLocked: vzLocked, storage: st, carrierDeduction: gap });
  const capped = cap != null && raw > cap ? cap : raw;
  const dropped = applyGalaxyDrop(capped, id);
  const rule = iwmRuleCeiling({ modelId: id, storage: st, condition: cond });
  const final = rule != null ? Math.min(dropped, rule) : dropped;
  const manual = final < MIN_OFFER || (cap != null && cap < MIN_OFFER);
  return { offer: manual ? null : final, manual };
}

async function main() {
  let checked = 0;
  const mismatches: string[] = [];
  for (const id of Object.keys(PRICE_TABLE)) {
    if (!isPhone(id)) continue;
    // MANUAL_REVIEW_DEVICES: bot hands these to a human by design while
    // the funnel shows a flagged quote — intentional divergence.
    if (MANUAL_REVIEW_DEVICES.has(id)) continue;
    const label = LABELS[id];
    if (!label) continue;
    for (const st of Object.keys(PRICE_TABLE[id])) {
      for (const cond of CONDS) {
        const expected = funnelOffer(id, st, cond, "unlocked", false);
        if (expected == null) continue; // no cell — intentional divergence
        for (const c of CARRIERS) {
          const exp = funnelOffer(id, st, cond, c.id, c.locked);
          if (exp == null) continue;
          const bot = await quoteDevice({
            modelId: id, modelLabel: label, storage: st, condition: cond,
            carrier: c.id, carrierLocked: c.locked, isPhone: true, brokenDisplay: "outer",
          }, EMPTY);
          checked++;
          const botOffer = bot.manualReview ? null : bot.offer;
          if (botOffer !== exp.offer) {
            mismatches.push(`${id} ${st} ${cond} ${c.id}${c.locked ? "(locked)" : ""}: bot $${botOffer ?? "manual"} vs funnel $${exp.offer ?? "manual"}`);
          }
        }
      }
    }
  }
  for (const m of mismatches.slice(0, 20)) console.log("  MISMATCH " + m);
  if (mismatches.length > 20) console.log(`  …and ${mismatches.length - 20} more`);
  console.log(`\nbot/funnel parity: ${mismatches.length === 0 ? "CLEAN" : mismatches.length + " MISMATCHES"} (${checked} specs compared)`);

  const labelFails = labelGate();
  for (const f of labelFails) console.log("  LABEL " + f);
  console.log(`funnel label → server cap id: ${labelFails.length === 0 ? "CLEAN" : labelFails.length + " FAILURES"} (${FUNNEL.filter((f) => PRICE_TABLE[f.id]).length} labels)`);
  const chatFails = chatGate();
  for (const f of chatFails) console.log("  CHAT " + f);
  console.log(`chat get_quote name → row: ${chatFails.length === 0 ? "CLEAN" : chatFails.length + " FAILURES"}`);

  const fold = await foldGate();
  for (const f of fold.fails.slice(0, 20)) console.log("  FOLD " + f);
  console.log(`broken foldables: ${fold.fails.length === 0 ? "CLEAN" : fold.fails.length + " FAILURES"} (${fold.n} checks)`);

  process.exit(mismatches.length + labelFails.length + chatFails.length + fold.fails.length > 0 ? 1 : 0);
}

main();
