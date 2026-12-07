// =========================================================================
// /api/manychat/lead — capture a ManyChat Messenger lead into Mission Control.
// =========================================================================
// When the Messenger wizard reaches "lock it / we'll reach out", ManyChat
// (which already has the seller's phone) fires an External Request here. We
// re-quote server-side (never trust the number ManyChat echoes), post a
// [NEW BUYBACK LEAD] to Mission Control in the same format as /go/lock, and
// text the owner. ManyChat still runs its own follow-up sequence; this is
// what puts the lead in the owner's pipeline + alert.
//
// AUTH: Bearer <MANYCHAT_TOKEN> (or ?token=), same token as the quote route.
//
// REQUEST (JSON):
//   { name?, phone, email?, model, storage, condition, carrier?, opt?,
//     processor?, memory?, extras?, psid? }
//   phone OR email required. psid = the ManyChat/Messenger subscriber id, kept
//   on the lead for provenance.
//
// RESPONSE:
//   { ok, recorded, lead_id, lock_until, offer }  — ok = the lead reached MC
//   or the owner alert went out; recorded = MC accepted it.
// =========================================================================
import { NextRequest, NextResponse } from "next/server";
import { after } from "next/server";
import { safeEqual } from "../../../lib/admin-auth";
import { toE164 } from "../../../lib/seller-sms";
import { notifyOwnerSms } from "../../../lib/owner-sms";
import { LOCK_DAYS } from "../../../lib/lock-confirmation";
import { resolveGoSpec, goQuote } from "../../../go/spec";
import { MANUAL_REVIEW_DEVICES } from "../../../data/prices";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MC_API = "https://missioncontrolsdjg-production.up.railway.app";
const MC_KEY = process.env.MC_API_KEY || "";

function authed(req: NextRequest): boolean {
  const expected = process.env.MANYCHAT_TOKEN || "";
  if (!expected) return false;
  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  const qp = req.nextUrl.searchParams.get("token");
  return safeEqual(bearer || qp, expected);
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export async function POST(req: NextRequest) {
  if (!authed(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

  let body: Record<string, unknown>;
  try { body = (await req.json()) as Record<string, unknown>; }
  catch { return NextResponse.json({ ok: false, error: "bad json" }, { status: 400 }); }

  // The Messenger wizard (/api/manychat/flow) packs the whole spec into one
  // ManyChat custom field `cf_spec` ("model~storage~condition~carrier~opt~
  // processor~memory~extras"), so the capture flow can send it as a single
  // field. Unpack it into the GoSpecInput shape when discrete fields are absent.
  if (typeof body.spec === "string" && body.spec.includes("~") && !body.model) {
    const [model, storage, condition, carrier, opt, processor, memory, extras] = body.spec.split("~");
    Object.assign(body, { model, storage, condition, carrier, opt, processor, memory, extras });
  }

  // Contact — a reachable phone OR an email, same gate as /go/lock.
  const name = str(body.name);
  const rawPhone = str(body.phone);
  const email = str(body.email);
  const phone = rawPhone ? toE164(rawPhone) : null;
  if (!phone && !email) {
    return NextResponse.json({ ok: false, error: "need a phone or email" }, { status: 400 });
  }
  const psid = str(body.psid);

  // Re-quote server-side. A resolvable spec gets a device line + engine number
  // (null = hand quote); an unresolvable one still logs as a custom lead so a
  // real seller is never dropped.
  const res = resolveGoSpec(body);
  let deviceLine: string;
  let specLine: string;
  let offer: number | null = null;
  let modelId = "";
  if (res.ok) {
    modelId = res.spec.entry.id;
    specLine = res.spec.specLine;
    offer = await goQuote(res.spec);
    deviceLine = `${res.spec.deviceType} — ${res.spec.entry.label}`;
  } else {
    const m = str(body.model);
    specLine = [m, str(body.storage), str(body.condition), str(body.carrier)].filter(Boolean).join(" ") || "(not specified)";
    deviceLine = m || "(custom — seller to confirm)";
  }

  const lockUntil = new Date(Date.now() + LOCK_DAYS * 86_400_000).toISOString().slice(0, 10);

  const mcBody = [
    `[NEW BUYBACK LEAD]`,
    `Name: ${name || "(not given)"}`,
    `Phone: ${phone || ""}`,
    email ? `Email: ${email}` : null,
    `Device: ${deviceLine}`,
    res.ok ? `Storage: ${res.spec.display.storage}` : null,
    res.ok && res.spec.display.secondaryKey ? `${res.spec.display.secondaryKey}: ${res.spec.display.secondaryValue}` : null,
    res.ok ? `Condition: ${res.spec.display.condition}` : `Spec: ${specLine}`,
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

  // Post to Mission Control (skipped with no key — lets the route be tested
  // offline). AWAITED so `recorded` is truthful.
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
    `💬 Messenger lead: ${specLine}${offer != null ? ` — $${offer}` : " — needs manual quote"}\nReply to: ${contact}${name ? ` (${name})` : ""}${recorded ? "" : "\n⚠️ Mission Control did not accept this lead — this alert is the only record."}`,
    leadId ? { leadId } : undefined,
  ).catch((e) => { console.error("[manychat/lead] owner alert threw:", e); return false; });

  let alerted = false;
  if (recorded) after(() => alertP);  // lead is saved; finish the alert in the background
  else alerted = await alertP;        // MC refused — the alert is the only record, so wait on it

  return NextResponse.json({
    ok: recorded || alerted,
    recorded,
    lead_id: leadId,
    lock_until: lockUntil,
    offer,
  });
}
