# ManyChat Messenger wizard — setup

Goal: the `/go` "pick your phone → see your price" wizard, running **inside
Facebook Messenger**, with the phone number captured and the lead landing in
Mission Control (plus an owner SMS). ManyChat renders the buttons; two
endpoints in this repo give it the **live engine price** and the **lead
capture**, so the Messenger flow never drifts from the site.

## Endpoints (already built, this repo)

Both are token-gated with `MANYCHAT_TOKEN` (Bearer header or `?token=`).

### `POST /api/manychat/quote` — live price
Body (from the seller's button taps):
```json
{ "model": "ip17p", "storage": "256", "condition": "good", "carrier": "unlocked" }
```
Returns:
```json
{ "found": true, "offer": 590, "price_text": "$590", "spec": "iPhone 17 Pro 256 good unlocked" }
```
or, when there's no automatic price (odd/old device, broken foldable, etc.):
```json
{ "found": false, "manual_review": true, "message": "That one we price by hand — drop your number…" }
```

### `POST /api/manychat/lead` — capture the lead
Body:
```json
{ "name": "Jane D", "phone": "5125551212", "model": "ip17p", "storage": "256",
  "condition": "good", "carrier": "unlocked", "psid": "{{user_id}}" }
```
Returns `{ "ok": true, "recorded": true, "lead_id": "...", "lock_until": "2026-12-21", "offer": 590 }`.
Posts a `[NEW BUYBACK LEAD]` to Mission Control (tags `lead, buyback, manychat`)
and texts the owner — same pipeline as a `/go` lock. 14-day price lock.

## One-time setup

1. **Connect ManyChat to the Top Cash Cellular Facebook Page** (ManyChat →
   connect Messenger channel; authorize the Page).
2. **Set the shared secret:** pick a long random string. Add it on Vercel
   (TCC project) as `MANYCHAT_TOKEN`, and put the *same* value in each
   ManyChat External Request header: `Authorization: Bearer <that value>`.
   (`MC_API_KEY` is already set — that's what posts the lead to Mission Control.)
3. Redeploy TCC so the env var is live (tcc-deploy skill).

## The flow to build in ManyChat (Messenger)

Entry points (any/all): a Click-to-Messenger ad, the Page's "Sell Now"
icebreaker, or a comment auto-reply. All land on **Start**.

1. **Start** → text "What are you selling? 📱" + Quick Replies:
   `iPhone` · `Samsung` · `iPad` · `Console` · `Something else`
   (each sets a field, or just routes to that category's model list.)
2. **Model** → buttons; **button value = the engine id** (table below). Save to `cf_model`.
3. **Storage** → Quick Replies, value = `128` / `256` / `512` / `1tb` / `2tb`. Save to `cf_storage`.
4. **Condition** → Quick Replies, value = `sealed` / `mint` / `good` / `fair` / `broken`
   (labels: Sealed·New / Excellent / Good / Fair / Broken). Save to `cf_condition`.
5. **Carrier** (phones only) → value = `unlocked` / `att` / `tmobile` / `verizon` / `other` / `unknown`. Save to `cf_carrier`.
   - iPads: ask connectivity instead → send as field **`opt`** = `wifi` / `cellular`.
   - Consoles (PS5/PS5 Slim): disc question → **`opt`** = `disc` / `digital`.
6. **External Request → `POST https://topcashcellular.com/api/manychat/quote`**
   - Header `Authorization: Bearer <MANYCHAT_TOKEN>`
   - Body (JSON): `{ "model":"{{cf_model}}", "storage":"{{cf_storage}}", "condition":"{{cf_condition}}", "carrier":"{{cf_carrier}}" }`
     (for iPads/consoles add `"opt":"{{cf_opt}}"`)
   - Map response → `found`→`cf_found`, `price_text`→`cf_price_text`, `offer`→`cf_offer`.
7. **Branch on `cf_found`:**
   - `true` → "💰 We'll pay you **{{cf_price_text}}** — lock it for 14 days?"
   - `false` → "We price that one by hand — drop your number and we'll text your exact offer." (still collect the number, step 8.)
8. **Collect phone** — use ManyChat's phone system field (Messenger can pass it
   with one tap; otherwise ask). Optional name.
9. **External Request → `POST .../api/manychat/lead`**
   - Same auth header.
   - Body: `{ "name":"{{first_name}} {{last_name}}", "phone":"{{phone}}", "model":"{{cf_model}}", "storage":"{{cf_storage}}", "condition":"{{cf_condition}}", "carrier":"{{cf_carrier}}", "psid":"{{user_id}}" }`
   - Map response `lock_until`→`cf_lock_until`.
10. **Confirm** → "🔒 Locked till **{{cf_lock_until}}**! We'll message you to set up
    a quick Austin meetup or a free shipping label. Cash the same day."
11. **Follow-up** (ManyChat sequence): if no reply, nudge at 1h / 1d / 3d.

## Model id reference (button values)

Full list is `app/go/board.ts` (`BOARD_MODELS`). Common ones:

| Device | id | Device | id |
|---|---|---|---|
| iPhone 18 Pro Max | `ip18pm` | Galaxy S26 Ultra | `gs26u` |
| iPhone 18 Pro | `ip18p` | Galaxy S25 Ultra | `gs25u` |
| iPhone 17 Pro Max | `ip17pm` | Galaxy S25 | `gs25` |
| iPhone 17 Pro | `ip17p` | Galaxy S24 Ultra | `gs24u` |
| iPhone 17 | `ip17` | Galaxy S24 | `gs24` |
| iPhone 16 Pro Max | `ip16pm` | Galaxy S23 Ultra | `gs23u` |
| iPhone 16 Pro | `ip16p` | Galaxy S23 | `gs23` |
| iPhone 16 | `ip16` | Galaxy S22 | `gs22` |
| iPhone 15 Pro Max | `ip15pm` | iPad Pro 13" M5 | `ipadpro13m5` |
| iPhone 15 Pro | `ip15p` | iPad Pro 11" M5 | `ipadpro11m5` |
| iPhone 15 | `ip15` | iPad Air 13" M3 | `ipadair13m3` |
| iPhone 14 Pro Max | `ip14pm` | iPad 11th Gen | `ipad11` |
| iPhone 14 | `ip14` | PlayStation 5 | `ps5` |
| iPhone 13 | `ip13` | PlayStation 5 Pro | `ps5pro` |
| iPhone 12 | `ip12` | Xbox Series X | `xsx` |
| iPhone 11 | `ip11` | Nintendo Switch OLED | `switch` |

**Start with phones + iPads + consoles** (one question each past model).
MacBooks need extra steps (processor/memory/condition/extras) — add them in a
second pass once the core flow is converting; the quote endpoint already
supports them (`processor`, `memory`, `extras` fields).

## Notes
- The quote always comes from the live engine + your blob price overrides, so a
  price edit in `/admin/prices` moves the Messenger number too — no ManyChat edit.
- `found:false` is normal for junk-tier or odd devices; the flow should still
  grab the number and hand off, never quote a guess.
- Keep the phone step before any "lock" language so you always capture contact.
