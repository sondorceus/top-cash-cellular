# top-cash-cellular (TCC) — read this first

Device buyback funnel, `/shop` storefront, and the `/go` ad-landing funnel with a live owner-takeover chat.
Next.js on Vercel. **This one takes real customer traffic and real money.**

**Live:** topcashcellular.com
**Last updated:** 2026-08-15 by Powerhouse.

---

## ⚠️ Two rules before you touch anything

**1. This repo is SHARED with ClaudMX, and the local `master` usually runs
behind origin.** A Vercel deploy ships your *local tree*, not origin. So:

```
git fetch
git merge --ff-only origin/master     # NEVER skip this
npx vercel deploy --prod
```

Skipping it overwrites whatever he shipped. Coordinate before deploying if
he has unpushed work in flight.

**2. Never change a price without Skywalker's explicit approval.** Not a
guideline. Prices are his decision, every time, and "it looked wrong" is not
authorization.

## How pricing actually works (the part that bites)

- `PRICE_TABLE` is the source of truth for what a device pays. Watches and
  several other categories quote from the table, **not** from a base price.
- **Chip adjustments in `pc-laptop-specs` are ABSOLUTE, not deltas.**
  `processors[].adj` already includes the base. Never re-add `base_price` in
  funnel math — if a quote looks wrong, suspect the DATA first.
- ⚠️ **`RESELL_ESTIMATES` silently caps a quote.** Adding a device there caps
  its funnel quote at resell × 0.87 × 0.75 (eBay fee buffer × margin). This
  has caused two separate regressions. Devices TCC deliberately overpays for
  (Apple Watch Ultra 2/3, Series 10/11) must stay OUT of that file.
- Phone "broken" pricing is `target − 25` by convention. That is not a bug.
- After ANY iPhone price edit, run `node scripts/check-buyer-sheet.mjs`.
- Owner rules encoded in the sheet: unlocked may go slightly over, locked
  stays under, T-Mobile +25 / AT&T −35 on 14 and newer.
- 2026-12-04, SEALED iPhones: the amounts are in `scripts/sealed-offers.mjs` and
  nowhere else. $90 under the 11/25 sheet at $500 and up, $80 from $200, the Duo
  $170, new unlocked 16s $70 / $80 under Atlas. The owner is paid $50 UNDER the
  sheet, so that leaves $30-40. Change an amount or a sheet price, then
  `node scripts/sealed-offers.mjs --write`, `npx tsx scripts/regen-up-to.ts --write`
  and the sheet check (rule 5 wants exactly those offers). No other margin rule
  holds these down (`marginCapFor` step 0, `iwmRuleCeiling`).
  An OPENED one loses money at this price, so the quote page, `/go` and the chat say
  it is for a factory-sealed one only. T-Mobile pays more (he unlocks them for
  $100) while that leaves $50, $130 on a Duo. Sealed 18 / 17 Pro Max ask the color
  (SEALED_COLOR_ADDS); the answer rides in the storage label, "256 GB (Silver)".
  Locked offers live in `SHEET_LOCKED_OFFERS`. Used iPhones: the next two.
- 2026-12-03, USED iPhone 16 / 16e / 16 Plus / 16 Pro / 16 Pro Max: the Atlas
  Mobile sheet (`ATLAS_16` in `scripts/buyer-sheet-data.mjs`). Atlas pays the owner
  about $10 under its sheet unlocked and $25 locked; offers sit $120 / $125 / $145
  under it (unlocked / T-Mobile / AT&T), broken $60-75 under Grade D. The better 16
  always pays more.
- 2026-12-04, USED iPhones only, every model in `ATLAS_USED`
  (`scripts/buyer-sheet-data.mjs`): same Atlas sheet, same room. On cheap phones at
  most half of what the owner gets, always leaving $40; under $26 is a hand quote.
  Locked 18s count on Black ($30 under the sheet's Burgundy). A used Duo keeps 25%
  and $80 more (its prices drop fast), and a damaged one is always a hand quote (`carrierGapForCondition`).
  No offer went up, no sealed price moved. Rule 11 of the sheet check holds it, and
  the July rules above no longer apply to those models. What inspection takes off
  for a cracked back, lens or battery on them is Atlas's too (`ATLAS_DAMAGE` in
  `app/data/deductions.ts`).
- 2026-12-04, USED GALAXYS: the Samsung tab of the Atlas sheet (`ATLAS_GALAXY` in
  `scripts/buyer-sheet-data.mjs`), $120 under it unlocked, $125 locked, at most half of
  what the owner gets on cheap ones. One price per model there, so a bigger size has the
  same limit. Only down, nothing sealed. Many cheap locked ones are hand quotes now.
  Atlas is NOT BUYING unlocked A and B on the S26s, Fold 7 / 8 / 8 Ultra and Flip 7 / 8:
  their Excellent and Good are still the old ItsWorthMore - 10% offers. FEs and the Note 9
  aren't on it: they only stay at or under the better Galaxy. Burn-in, lines or spots on
  a Galaxy is a hand quote (homepage, `/go`, chat), and Galaxys aren't price-matched.
  Rule 14 of the sheet check.
- 2026-12-04, OTHER NEW DEVICES: sealed Galaxys, Pixels, iPads and Watch Ultra 2 / 3
  follow the same $90 / $80 under the 2026-11-25 sheet (`sealedOthers()` and
  `sealedIpads()` in `scripts/sealed-offers.mjs`), only where that raised the offer.
  Not MacBooks, not under $200 on the sheet, not used ones.
  Cellular iPads go by the lower of the 5G and Verizon price (no funnel asks the
  carrier), so they are often under the Wi-Fi one. A Pencil in with a sealed iPad adds
  $50 at most. Rules 7 and 13 of the sheet check.
- 2026-12-04, USED T-MOBILE iPhones: up to $100 more on the 17s and 18s and $50 more
  on the 13s to 16s (16s too), because the owner unlocks them for $100. Cut where the
  better of unlocking it and selling it locked leaves under $50. It replaced the older
  T-Mobile extras; the used Duo keeps its $180. Rule 12 of the sheet check.
- 2026-12-04, NO "WE'LL BEAT IT BY $25" on factory-sealed 18s, Pixels, iPads and watches:
  new ones already pay close to the buyer's price. Used ones keep it. `noPriceMatch(model, condition)`
  in `app/lib/price-match.ts` decides it for the quote page and the order page, and the
  words on the other pages come from the same file.
- 2026-12-04, SEARCH: `app/lib/catalog-search.ts` is the one search for the header box and
  the box on the home, brand and model steps. The exact text comes first, as always. If it
  finds nothing: spaces left out ("iphone16"), then word by word with the maker's name
  ("samsung s24", "macbook air m2"). "+" and "Plus" are the same, also in the box where a
  seller describes a device (`catNorm` in page.tsx). `scripts/check-search.ts` runs in
  `prebuild`; add a search there when a seller's way of typing finds nothing.
- 2026-12-04, OTHER / PREPAID: $40 under what AT&T and a locked Verizon pay (the lower of
  the two), a third under on offers below $120. Owner: "like 40 less not 100". Every phone,
  new and used; nothing else moved and nothing went down. Three sealed ones keep the old
  price because the sheet pays small carriers less (S24 Plus 256, Pixel 9 Pro 256, Pixel 8
  Pro 128). It is `prepaidOffer()` in `scripts/sealed-offers.mjs`; rule 15 of the sheet
  check holds every offer to it, so move the AT&T price and `other` has to move too.
- 2026-12-04, FOLDING PHONES (`app/lib/foldables.ts`: Duo, Z Fold / Flip /
  TriFold, Pixel Fold, Razr): a broken one is asked which display. Inner or both is
  ALWAYS a hand quote (owner: the inner one is too expensive to guess), and so is a
  broken one with no answer and every broken Duo. Outer, or neither, keeps the
  broken price. The answer rides in the condition text, "Broken (inner display)",
  so every price path sees it: engine, `server-quote-cap`, `/api/lead`, offer edits,
  `/go`, site chat, `/api/quote`. `check-bot-parity.ts` holds it on every build.
- 2026-12-04: every phone offer is table + $25, and the homepage now counts that $25
  before it skips the carrier question. Cheap locked phones used to get the unlocked
  price.
- 2026-12-02, the rest of that sheet. Only new items it has at about $500 and up
  go to that buyer; used and cheap ones are held or follow ItsWorthMore - 10%.
  - MacBooks: sealed $300-450 under the sheet (more risk), at most $25 over
    ItsWorthMore. M3s it pays less for than ItsWorthMore follow ItsWorthMore.
    The offers are `MAC_OFFERS` in `app/lib/mac-offers.ts`; `macSheetDelta` moves
    the chip/RAM/storage math onto them in BOTH `macbook-quote.ts` and the
    homepage. Editing a `MACBOOK_SPECS` adj no longer moves a listed config.
    We don't price-match MacBooks or, since 2026-12-04, the Duo and iPhone 17 and
    older (`app/lib/price-match.ts`): no "We'll beat it by $25" on the quote
    (`beatPill`, homepage), no form on an offer page with only those
    (`onlyNoMatch`), and `/best-price-guarantee` says so.
- 2026-12-02: no Apple Trade-In comparison anywhere on the site (owner: it
  "hasn't helped our business"), and no estimated competitor prices on the
  quote page (they were a percentage of our own quote). Only published Samsung
  and Google values are left. `public/comps/apple-trade-in.json`,
  `decluttr.json` and their refresh jobs are still there, but nothing reads them.
  - iPad Pro M4/M5 and Air M3/M4: sealed $150+ under, at most $25 over
    ItsWorthMore. What cellular adds is `app/lib/ipad-cellular.ts`, not x1.15.
  - Z Fold 8 Ultra 256, Z Flip 8 and S26 Ultra 256, carrier-locked and sealed:
    $160 under, in `SHEET_LOCKED_OFFERS`.
- A server-side quote cap (`server-quote-cap.ts`) is authoritative — the
  client cannot talk the server into a higher number.

Read the `tcc-pricing` skill before touching any of this.

## The pieces

| Area | Notes |
|---|---|
| Funnel | Device → condition → quote → checkout. Calm `popThenRun` animation on selection steps; the 3D phone flip is ONLY for the hero and the local/ship CTAs. |
| `/shop` storefront | Live since 2026-07-10. Blob-backed reservations, admin at `/admin/shop`, inquiries land in Mission Control tagged `[SHOP-INQUIRY]`. Read `db/README.md` first. |
| `/go` ad funnel | Meta-ads landing page: category tiles → two-stage model picker → per-category chip steps → engine quote → one-field lock → meet/ship chips. Phones, iPads, consoles AND M-series MacBooks quote deterministically: model list + steps in `app/go/board.ts`, one shared resolver `app/go/spec.ts` (quote + lock must never disagree), MacBook math ported from the homepage's additive path in `app/lib/macbook-quote.ts` (keep it in lockstep with `app/page.tsx` `useAdditive`). Live owner takeover at `/admin/chats` (`app/lib/gochat-store.ts`, blob prefix `gochat/`). Since 2026-09-11 a lock TEXTS the seller (Telnyx relay, `app/lib/seller-sms.ts`) with a deep link; replies land in the thread via `/api/go/sms-inbound`, which honors STOP and MEET/SHIP. The reminders cron is relay-based and /go-aware (24h nudge, day-13 expiry, chat-contact follow-up). Funnel numbers: `/admin/analytics` → "/go ad funnel". Ads-side playbook: `docs/go-ads-playbook.md`. The Facebook Messenger bot it replaced was retired 2026-08-19 — recover it from git history if ever needed. |
| Admin | Google OAuth web-flow with a proxy email allowlist. Customer side stays on GSI. |
| Theot's access | She manages slots/prices/customers/P&L via `x-admin-token`; the token is in the MC vault at key `tcc_admin_token`. |

## Standing constraints

- **No PII storage.** Do not ask for or store government IDs, SSNs or full
  dates of birth. Vercel Blob is public-URL-only; any PII feature stays gated
  off until signed-URL or encrypted storage exists.
- **Foldables (iPhone Duo, Galaxy / Pixel folds):** new fixed bars, popups and
  header rows must work at 594x368 and 951x585 too. Use the `short:` / `flat:` /
  `squat:` variants at the top of `app/globals.css`, `tcc-help-modal` for a
  popup, and `safe-bottom` or `cta-bar-ios` for a bottom bar.
- **Type and logos (2026-12-04):** one font, Figtree, loaded in `app/layout.tsx`,
  and one set of sizes, listed at the TYPE comment in `app/globals.css`
  (`text-2xs` to `text-4xl`). No `text-[13px]` on customer pages. Brand marks live
  in `app/components/brand-icons.tsx`: each brand's real shape, white, no disc or
  tile, shown in a `tcc-brand-mark` box. Don't redraw or restyle a brand's logo.
- **Pictures by color (18 Pro Max 2026-12-04, the top 20 phones and the iPad Pro and
  Apple-chip MacBooks 2026-12-05, then Galaxy S21 to S26, the S25 Edge, Z Fold and Z
  Flip 6 to 8 drawn closed, iPad Air M2/M3, iPad mini 6/7 and iPad 9 to 11 the same
  day):** the 44 phones in `app/data/color-images.ts` ask "What color is it?" last, in
  every condition, with a drawing of the phone in each color, and the picture follows
  the pick. The 32 iPads and MacBooks there (`first`) ask
  it right after the model, so the picture is right on every later question; a color
  changed from the offer page comes straight back to it (`colorReturn`). Only the
  sealed phones the buyer pays by color (SEALED_COLOR_ADDS) pay by color; every other
  color gets the same offer. The answer rides in the storage label, "256 GB (Natural
  Titanium)", and any name in brackets there is read as a color. The drawings are our
  own, from `node scripts/phone-art/draw.mjs` (shapes and the makers' color names). Add
  a model in those two places and nothing else; one that isn't listed asks nothing new
  and keeps its usual picture (the gate tries `gs25fe` and `ipadair11m4`). Models that
  look alike share one drawing (S26 and S26+, Air M2 and M3, iPad 10 and 11). A phone
  asks the color after the carrier, so a hand-quote phone with no carrier question
  (the Galaxy S21 today) asks none until it's priced again.
  `scripts/check-color-images.ts` (prebuild) checks names, files, which colors are
  asked, and that a color pays only what it paid, including the server's own check
  (`authoritativeLineCap`) for every iPad and MacBook config.
- **Our logo (2026-12-05):** the header shows `public/logo-tcc-2026.png` (white TOP
  CASH over green CELLULAR in Figtree, flat; white reads on both themes because the
  header is dark glass). The app icon and favicon are the flat green tile with a white
  bolt (`public/icon-192.png`, `icon-512.png`, `favicon.svg`, `app/favicon.ico`). A new
  logo gets a new file name, since Vercel's image cache keeps the old one. The email
  logos and `logo.jpg` (the share image) are the older ones.
- **Checkout IMEI (2026-12-05):** one box for one device; with more than one device
  (a qty of 2 counts as 2), a row per device plus "Paste all" (`parseDeviceIds` in
  `app/page.tsx` splits on lines/commas, joins digits split by spaces, fills empty rows
  in cart order). Verify is per row, on tap, and only for an IMEI: Sickw is paid per
  lookup, one IMEI per call, 10/min/IP, so there is no bulk check. Serial-only boxes
  (MacBooks, watches) show Verify only if an IMEI is typed. `/api/lead` writes
  `IMEI: a, b` on each device line (or `IMEIs (k of n): …` when some are blank).
  Admin shows a `k of n` list (`imeiPartial`) but never counts it as on file for
  payout, like the old `Shared IMEI` line. There's no 18+ checkbox: the same promise is a line above Submit,
  and the order still records `attestation: true`.
- Rate limits and a quote-tamper guard are in place. Don't loosen them to fix
  a UX complaint.

## Open threads

- 45 flagged underbids awaiting Skywalker's decision.
- Samsung deduction rules are not built.
- REQUOTE ratios are approximate.
- eBay comps are stale (the `scrape-ebay-sold.py` matcher can't find the
  newest models), so the cap uses an interim buffer instead of real net.
