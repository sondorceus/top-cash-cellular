// =========================================================================
// Shared ManyChat lead recorder.
// =========================================================================
// Posts a [NEW BUYBACK LEAD] to Mission Control and texts the owner, re-quoting
// server-side (never trusting the number ManyChat echoes). Used by BOTH:
//   • /api/manychat/lead — the ManyChat External Request path, and
//   • /api/manychat/flow — the in-code wizard capture (external_message_callback),
//     where the seller's typed number comes straight back to the wizard.
// The spec may arrive as discrete fields, or packed into `spec`
// ("model~storage~condition~carrier~opt~processor~memory~extras").
// =========================================================================
import { after } from "next/server";
import { toE164 } from "./seller-sms";
import { notifyOwnerSms } from "./owner-sms";
import { appendChatMsg } from "./gochat-store";
import { LOCK_DAYS } from "./lock-confirmation";
import { resolveGoSpec, goQuote } from "../go/spec";
import { MANUAL_REVIEW_DEVICES } from "../data/prices";
import { BOARD_BY_ID } from "../go/board";
import { OPEN_BOX, OPEN_BOX_LABEL, openBoxQuote } from "./open-box";
import { pricedByHand } from "./not-sure";

const MC_API = "https://missioncontrolsdjg-production.up.railway.app";
const MC_KEY = process.env.MC_API_KEY || "";
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export type ManychatLeadResult = {
  ok: boolean; recorded: boolean; lead_id: string | null; lock_until: string; offer: number | null; error?: string;
  // What was quoted, in the engine's own spec spelling, and the number we can
  // reach the seller on — the wizard writes these into the chat store so the
  // AI closer knows what's on the table.
  quotes?: { spec: string; offer: number }[]; contact?: string;
};

export async function recordManychatLead(body: Record<string, unknown>): Promise<ManychatLeadResult> {
  // Unpack the packed spec when discrete fields are absent.
  if (typeof body.spec === "string" && body.spec.includes("~") && !body.model) {
    const [model, storage, condition, carrier, opt, processor, memory, extras] = body.spec.split("~");
    Object.assign(body, { model, storage, condition, carrier, opt, processor, memory, extras });
  }

  // Contact — a reachable phone OR an email, same gate as /go/lock.
  const name = str(body.name);
  const rawPhone = str(body.phone);
  const email = str(body.email);
  const phone = rawPhone ? toE164(rawPhone) : null;
  if (!phone && !email) return { ok: false, recorded: false, lead_id: null, lock_until: "", offer: null, error: "need a phone or email" };
  const psid = str(body.psid);

  // Re-quote server-side. A resolvable spec gets a device line + engine number
  // (null = hand quote); an unresolvable one still logs as a custom lead so a
  // real seller is never dropped.
  const res = resolveGoSpec(body);
  // A new open-box device has no engine row (open-box.ts). Its sealed price
  // is noted for the owner, who prices it unless his rule gives a number.
  const openBox = !res.ok && str(body.condition) === OPEN_BOX ? await openBoxQuote(body) : null;
  let deviceLine: string;
  let specLine: string;
  let offer: number | null = null;
  let modelId = "";
  // Not sure (not-sure.ts): a cracked or broken device is priced by the owner. The
  // list's price goes to him as a starting point and is never the seller's offer.
  let listForOwner: number | null = null;
  if (res.ok) {
    modelId = res.spec.entry.id;
    specLine = res.spec.specLine;
    offer = await goQuote(res.spec);
    if (pricedByHand(res.spec.condition)) { listForOwner = offer; offer = null; }
    deviceLine = `${res.spec.deviceType} — ${res.spec.entry.label}`;
  } else if (openBox?.ok) {
    modelId = str(body.model);
    specLine = openBox.specLine;
    offer = openBox.offer;
    deviceLine = `${openBox.deviceType} — ${openBox.label}`;
  } else {
    const m = str(body.model);
    specLine = [m, str(body.storage), str(body.condition), str(body.carrier)].filter(Boolean).join(" ") || "(not specified)";
    deviceLine = m || "(custom — seller to confirm)";
  }

  // Bulk lot from the typed fast path: `items` = "qty*spec|qty*spec…". Each
  // line is re-quoted here; the lot total is the lead's quote only when every
  // line priced (otherwise it's a hand quote with the priced part noted).
  const bulkLines: string[] = [];
  const quotes: { spec: string; offer: number }[] = [];
  const itemsRaw = str(body.items);
  if (itemsRaw) {
    let total = 0, units = 0, unpriced = 0;
    for (const part of itemsRaw.split("|").slice(0, 40)) {
      const star = part.indexOf("*");
      const qty = Math.max(1, parseInt(part.slice(0, star), 10) || 1);
      const [model, storage, condition, carrier, opt, processor, memory, extras] = part.slice(star + 1).split("~");
      const ob = condition === OPEN_BOX ? await openBoxQuote({ model, storage, carrier, opt, processor, memory, extras }) : null;
      const r = resolveGoSpec({ model, storage, condition, carrier, opt, processor, memory, extras });
      const engine = ob?.ok ? ob.offer : r.ok ? await goQuote(r.spec) : null;
      const hand = !ob?.ok && r.ok && pricedByHand(r.spec.condition);
      const o = hand ? null : engine;
      const label = ob?.ok ? ob.specLine : r.ok ? r.spec.specLine : [BOARD_BY_ID.get(model)?.label || model, storage, condition, carrier, opt].filter(Boolean).join(" ");
      units += qty;
      if (MANUAL_REVIEW_DEVICES.has(model)) modelId = model;
      if (o != null && r.ok) quotes.push({ spec: r.spec.specLine, offer: o });
      else if (o != null && ob?.ok) quotes.push({ spec: ob.specLine, offer: o });
      if (o != null) { total += o * qty; bulkLines.push(`Item: ${qty}× ${label} — $${o} each`); }
      else { unpriced += qty; bulkLines.push(`Item: ${qty}× ${label} — needs manual quote${hand && engine != null ? ` (cracked / broken, list price $${engine})` : ""}`); }
    }
    deviceLine = `Bulk lot — ${units} devices`;
    specLine = `bulk lot, ${units} devices`;
    offer = unpriced ? null : total;
    if (unpriced && total) bulkLines.push(`Priced so far: $${total} (${unpriced} still to quote)`);
  }
  if (!itemsRaw && res.ok && offer != null) quotes.push({ spec: res.spec.specLine, offer });
  else if (!itemsRaw && openBox?.ok && offer != null) quotes.push({ spec: openBox.specLine, offer });
  const note = str(body.note).replace(/[\[\]\r\n\u2028\u2029]/g, " ").replace(/\s+/g, " ").slice(0, 300);
  // Other devices quoted in the same chat that this lead does not cover.
  const also = str(body.also).replace(/[\[\]\r\n\u2028\u2029]/g, " ").replace(/\s+/g, " ").slice(0, 300);

  const lockUntil = new Date(Date.now() + LOCK_DAYS * 86_400_000).toISOString().slice(0, 10);

  const mcBody = [
    `[NEW BUYBACK LEAD]`,
    `Name: ${name || "(not given)"}`,
    `Phone: ${phone || ""}`,
    email ? `Email: ${email}` : null,
    `Device: ${deviceLine}`,
    res.ok ? `Storage: ${res.spec.display.storage}` : openBox?.ok ? `Storage: ${openBox.storage}` : null,
    res.ok && res.spec.display.secondaryKey ? `${res.spec.display.secondaryKey}: ${res.spec.display.secondaryValue}`
      : openBox?.ok && openBox.secondaryKey ? `${openBox.secondaryKey}: ${openBox.secondaryValue}` : null,
    res.ok ? `Condition: ${res.spec.display.condition}` : openBox?.ok ? `Condition: ${OPEN_BOX_LABEL} (opened, never used)` : `Spec: ${specLine}`,
    openBox?.ok && openBox.sealed != null ? `Sealed price for it: $${openBox.sealed}${offer == null ? " — new open box, price it by hand" : ""}` : null,
    listForOwner != null ? `List price for it: $${listForOwner} — cracked / broken, price it by hand` : null,
    ...bulkLines,
    note ? `Seller wrote: ${note}` : null,
    also ? `Also quoted in this chat: ${also}` : null,
    offer != null ? `Quote: $${offer}` : `Quote: TBD (custom)`,
    `Payout: TBD`,
    phone ? `SMS opt-in: via ManyChat (Messenger)` : null,
    // Same format as leadSourceLine("go", …) so the admin/MC parser reads it.
    `Source: source=manychat · content=fbmsgr`,
    psid ? `Messenger-PSID: ${psid}` : null,
    `Lock-Until: ${lockUntil}`,
    `[ATTEST: yes] Seller affirmed 18+ & legal ownership in the Messenger flow`,
    `--- Handoff: TBD (seller picks) ---`,
    `Action: ${LOCK_DAYS}-day price lock from the Messenger wizard — reach out to arrange an Austin-area meetup or send a free FedEx label.`,
    ...(modelId && MANUAL_REVIEW_DEVICES.has(modelId)
      ? ["⚠️ MANUAL REVIEW REQUIRED — high-value device", "Verify condition + IMEI/serial before payout"]
      : []),
  ].filter(Boolean).join("\n");

  // Post to Mission Control (skipped with no key — lets it be tested offline).
  let recorded = false;
  let leadId: string | null = null;
  if (MC_KEY) {
    try {
      const r = await fetch(`${MC_API}/api/comms`, {
        method: "POST",
        headers: { "x-api-key": MC_KEY, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(12_000),
        body: JSON.stringify({
          from: "topcash-web",
          fromName: "Top Cash Cellular",
          role: "system",
          body: mcBody,
          tags: ["lead", "buyback", "manychat", ...(psid ? [`psid-${psid}`] : [])],
          priority: "urgent",
        }),
      });
      recorded = r.ok;
      if (r.ok) { try { const j = await r.json(); if (typeof j?.message?.id === "string") leadId = j.message.id; } catch { /* id optional */ } }
      else console.error(`[manychat/lead] MC post failed: ${r.status}`);
    } catch (e) {
      console.error("[manychat/lead] MC post threw:", e);
    }
  }

  // Owner alert — decides the response only when MC refused the lead; with the
  // lead saved it finishes in the background.
  const contact = phone || email;
  const alertP = notifyOwnerSms(
    `💬 Messenger lead: ${specLine}${offer != null ? ` — $${offer}` : ` — needs manual quote${openBox?.ok && openBox.sealed != null ? ` (sealed price $${openBox.sealed})` : listForOwner != null ? ` (cracked / broken, list price $${listForOwner})` : ""}`}\nReply to: ${contact}${name ? ` (${name})` : ""}${recorded ? "" : "\n⚠️ Mission Control did not accept this lead — this alert is the only record."}`,
    leadId ? { leadId } : undefined,
  ).catch((e) => { console.error("[manychat/lead] owner alert threw:", e); return false; });

  let alerted = false;
  if (recorded) after(() => alertP);  // lead is saved; finish the alert in the background
  else alerted = await alertP;        // MC refused — the alert is the only record, so wait on it

  // The deal is the owner's now: the Messenger bot stands down in this chat
  // (48h; what the seller writes is forwarded to him). Every Messenger lead
  // path comes through here — the wizard lock, a typed lot, ManyChat's own
  // lead step — so this is the one place it is set. Owner 2026-12-09.
  if ((recorded || alerted) && contact && /^\d{3,20}$/.test(psid)) {
    await appendChatMsg(`fbm-${psid}`, "ctl", "takeover:handoff").catch(() => {});
  }

  return { ok: recorded || alerted, recorded, lead_id: leadId, lock_until: lockUntil, offer, quotes, contact: contact || "" };
}
