// =========================================================================
// /api/manychat/quote — live price for the ManyChat Messenger wizard.
// =========================================================================
// ManyChat renders the "what are you selling?" button flow inside Messenger;
// at the price step its External Request action POSTs the seller's chip
// answers here, and we return the EXACT number the /go site would show. Same
// resolver + engine as /api/go/quote (resolveGoSpec → goQuote), so the
// Messenger wizard and the site never drift.
//
// AUTH: Bearer <MANYCHAT_TOKEN> (or ?token=) — set the same token in the
// ManyChat External Request's header. Without it the endpoint is closed.
//
// REQUEST (JSON, the GoSpecInput shape ManyChat maps from its fields):
//   { model, storage, condition, carrier?, opt?, processor?, memory?, extras? }
//   model = engine id (ip17pm, gs25u, ipadpro13m5, ps5, mbp16m4 …) — the
//   button "values" in ManyChat. condition = sealed|mint|good|fair|broken.
//   carrier = unlocked|att|tmobile|verizon|other|unknown (phones).
//
// RESPONSE (flat, for ManyChat field mapping):
//   { found: true, offer: 735, price_text: "$735", spec: "iPhone 17 Pro 256 good unlocked" }
//   { found: false, manual_review: true, spec?, message } — no auto price;
//     the flow should ask for the number and hand off.
// =========================================================================
import { NextRequest, NextResponse } from "next/server";
import { safeEqual } from "../../../lib/admin-auth";
import { clientIp, rateLimit } from "../../../lib/rate-limit";
import { resolveGoSpec, goQuote } from "../../../go/spec";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function authed(req: NextRequest): boolean {
  const expected = process.env.MANYCHAT_TOKEN || "";
  if (!expected) return false; // closed until a token is configured
  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  const qp = req.nextUrl.searchParams.get("token");
  return safeEqual(bearer || qp, expected);
}

export async function POST(req: NextRequest) {
  if (!authed(req)) return NextResponse.json({ found: false, error: "unauthorized" }, { status: 401 });
  // One trusted caller (ManyChat's servers), so a generous ceiling is just
  // abuse protection if the token ever leaks.
  if (!rateLimit(`mcq:${clientIp(req)}`, 300, 5 * 60_000).ok) {
    return NextResponse.json({ found: false, error: "rate" }, { status: 429 });
  }

  let body: Record<string, unknown>;
  try { body = (await req.json()) as Record<string, unknown>; }
  catch { return NextResponse.json({ found: false, error: "bad json" }, { status: 400 }); }

  const res = resolveGoSpec(body);
  if (!res.ok) {
    return NextResponse.json({
      found: false, manual_review: true,
      message: "Tell us a bit more about it and we'll price it by hand.",
    });
  }
  const offer = await goQuote(res.spec);
  if (offer == null) {
    return NextResponse.json({
      found: false, manual_review: true, spec: res.spec.specLine,
      message: "That one we price by hand — drop your number and we'll text your exact offer.",
    });
  }
  return NextResponse.json({ found: true, offer, price_text: `$${offer}`, spec: res.spec.specLine });
}
