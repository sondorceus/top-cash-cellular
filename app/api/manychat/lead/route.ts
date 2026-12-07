// =========================================================================
// /api/manychat/lead — capture a ManyChat Messenger lead into Mission Control.
// =========================================================================
// The ManyChat "External Request" path: when a flow has the seller's phone it
// POSTs here, and we re-quote server-side, post a [NEW BUYBACK LEAD] to Mission
// Control (same format as /go/lock), and text the owner. The actual work lives
// in app/lib/manychat-lead.ts (recordManychatLead), shared with the in-code
// wizard capture in /api/manychat/flow.
//
// AUTH: Bearer <MANYCHAT_TOKEN> (or ?token=), same token as the quote route.
//
// REQUEST (JSON):
//   { name?, phone, email?, model, storage, condition, carrier?, opt?,
//     processor?, memory?, extras?, psid? }  — or `spec` packed, phone OR email.
//
// RESPONSE: { ok, recorded, lead_id, lock_until, offer }
// =========================================================================
import { NextRequest, NextResponse } from "next/server";
import { safeEqual } from "../../../lib/admin-auth";
import { recordManychatLead } from "../../../lib/manychat-lead";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function authed(req: NextRequest): boolean {
  const expected = process.env.MANYCHAT_TOKEN || "";
  if (!expected) return false;
  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  const qp = req.nextUrl.searchParams.get("token");
  return safeEqual(bearer || qp, expected);
}

export async function POST(req: NextRequest) {
  if (!authed(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

  let body: Record<string, unknown>;
  try { body = (await req.json()) as Record<string, unknown>; }
  catch { return NextResponse.json({ ok: false, error: "bad json" }, { status: 400 }); }

  const r = await recordManychatLead(body);
  if (!r.ok && r.error === "need a phone or email") {
    return NextResponse.json({ ok: false, error: r.error }, { status: 400 });
  }
  return NextResponse.json({ ok: r.ok, recorded: r.recorded, lead_id: r.lead_id, lock_until: r.lock_until, offer: r.offer });
}
