import { NextRequest, NextResponse } from "next/server";
import { rateLimit, clientIp } from "../../lib/rate-limit";
import { verifyTrackToken } from "../../lib/track-token";
import { fetchCommsPaged } from "../../lib/mc-comms";
import { isCustomerLeadPost } from "../../lib/lead-devices";
import { readTradeState } from "../../lib/trade-state";

const MC_KEY = process.env.MC_API_KEY || "";

// Customer-facing order-tracking endpoint. Given a phone or email, scan
// recent MC comms for that customer's [NEW BUYBACK LEAD] entries, join
// each with its most recent [STATUS: <status>] [LEAD: <id>] reply, and
// return enriched leads. Public — no auth — identity is the contact itself.

interface TrackedLead {
  id: string;
  timestamp: string;
  device?: string;
  model?: string;
  storage?: string;
  condition?: string;
  quote?: string;
  payout?: string;
  status: string;
  statusUpdatedAt?: string;
  // Payout receipt — present once paid/met (customer-safe; no staff note).
  payoutProof?: { method?: string; reference?: string; amount?: number; at?: string };
  // FedEx label info — only ship-handoff leads. Parsed from the
  // [LABEL: leadId] marker that /api/lead writes to MC when a label
  // is minted at submission time. Skywalker 2026-05-17 #2 "lost-
  // label recovery" — customers who lose the email need a way to
  // self-serve.
  fedexTracking?: string;
  fedexLabelUrl?: string;
  fedexService?: string;
  // True for ship-handoff leads that should have a label but the
  // marker is missing — surfaces a "label is on the way / contact
  // staff" message so the customer doesn't see silence.
  shipExpectingLabel?: boolean;
  // Lets the /track UI pick the right funnel — 5-step for ship,
  // 3-step for local meetups (matches the offer page).
  handoffMethod?: "ship" | "local";
  // Live FedEx delivery sub-state for the in-transit leg, parsed from the
  // hourly fedex-poll cron's [FEDEX-EVENT: leadId state=X code=Y] markers.
  // One of: label_created | picked_up | out_for_delivery | delivered |
  // exception. Lets /track show "where's my package" detail between the
  // coarse Shipped and Received pipeline stages.
  fedexState?: string;
  fedexEventDesc?: string;
  fedexStateAt?: string;
}

// "met" terminates a local meetup (the local twin of "paid") — it
// MUST be in this list or the route silently drops the most recent
// status update for every completed local lead and /track shows it
// stuck on "quote_requested". Every sibling route already has it.
const STATUSES = ["quote_requested", "shipped", "received", "tested", "paid", "met", "rejected"];

function normalizePhone(p: string): string {
  return p.replace(/\D/g, "").replace(/^1/, "");
}

function parseField(body: string, key: string): string | undefined {
  // Anchor to line-start; only inline whitespace after the key. Avoids
  // \s* (which includes \n) swallowing the next field when the value
  // is empty. See app/api/admin/leads/route.ts for full bug context.
  const m = body.match(new RegExp(`(?:^|\\n)${key}:[ \\t]*([^\\n]*)`, "i"));
  if (!m) return undefined;
  const v = m[1].trim();
  return v || undefined;
}

export async function POST(req: NextRequest) {
  // Throttle enumeration — returns trade status from just email/phone.
  const rl = rateLimit(`track:${clientIp(req)}`, 15, 60_000);
  if (!rl.ok) {
    return NextResponse.json({ error: "Too many requests — please wait a moment and try again." }, { status: 429 });
  }
  let payload: { phone?: unknown; email?: unknown; token?: unknown };
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  // Identity must be proven by a signed magic-link token (sent to the
  // customer's own phone/email via /api/track/request). Raw phone/email
  // lookups are no longer served directly — that let anyone enumerate other
  // people's trades. The token carries the already-normalized contact.
  const token = typeof payload.token === "string" ? payload.token : "";
  let normPhone = "";
  let normEmail = "";
  if (token) {
    const contact = verifyTrackToken(token);
    if (!contact) {
      return NextResponse.json({ error: "This tracking link is invalid or expired. Request a new one.", expired: true }, { status: 401 });
    }
    if (contact.includes("@")) normEmail = contact; else normPhone = contact;
  } else if ((typeof payload.phone === "string" && payload.phone) || (typeof payload.email === "string" && payload.email)) {
    // Legacy raw lookup (incl. old ?phone=/?email= deep-links): don't serve;
    // signal the UI to send a verification link instead.
    return NextResponse.json({ needVerify: true }, { status: 403 });
  } else {
    return NextResponse.json({ error: "Phone or email required" }, { status: 400 });
  }

  // Paged read through the archive (was a single limit=500 slice ≈ 1–2 days
  // of the shared feed, so anyone who traded last week got "no trades
  // found" — exactly the shipped/paid customers who come here). Up to 30k
  // messages (~3 months of the feed), floored at a year. The helper returns
  // [] on an MC failure; the feed is never empty, so treat that as
  // unavailable. /api/track/request uses the same window.
  const messages: { id: string; body?: string; timestamp: string }[] = MC_KEY
    // memoMs: a magic-link open is a six-page read; back-to-back opens (the
    // seller re-tapping, /api/track/request's own read) share it.
    ? await fetchCommsPaged({ apiKey: MC_KEY, includeArchive: true, sinceMs: 365 * 24 * 60 * 60 * 1000, pageSize: 5000, maxPages: 6, memoMs: 30_000 })
    : [];
  if (messages.length === 0) {
    return NextResponse.json({ error: "Tracking service unavailable" }, { status: 502 });
  }

  // Pass 1: collect status updates by lead id.
  type PayoutProof = { method?: string; reference?: string; amount?: number; at?: string };
  const statusByLead = new Map<string, { status: string; timestamp: string; payoutProof?: PayoutProof }>();
  // Pass 1.5: collect FedEx label info by lead id (most recent wins).
  const labelByLead = new Map<string, { tracking: string; url: string; service?: string; timestamp: string }>();
  // Pass 1.6: collect the latest FedEx delivery sub-state per lead from the
  // cron's [FEDEX-EVENT: leadId state=X code=Y] description markers.
  const fedexEventByLead = new Map<string, { state: string; desc?: string; timestamp: string }>();
  for (const m of messages) {
    // Status/label/FedEx markers are their own posts — never read them out
    // of a customer's lead body (see isCustomerLeadPost).
    if (!m.body || isCustomerLeadPost(m.body)) continue;
    const fm = m.body.match(/\[FEDEX-EVENT:\s*([\w-]+)\s+state=([a-z_]+)(?:\s+code=\S+)?\]\s*([^\n\r]*)/i);
    if (fm) {
      const leadId = fm[1];
      const existing = fedexEventByLead.get(leadId);
      if (!existing || m.timestamp > existing.timestamp) {
        fedexEventByLead.set(leadId, { state: fm[2].toLowerCase(), desc: fm[3]?.trim() || undefined, timestamp: m.timestamp });
      }
    }
    const sm = m.body.match(/\[STATUS:\s*(\w+)\]/i);
    const lm = m.body.match(/\[LEAD:\s*([\w-]+)\]/i);
    if (sm && lm && STATUSES.includes(sm[1].toLowerCase())) {
      const leadId = lm[1];
      const existing = statusByLead.get(leadId);
      if (!existing || m.timestamp > existing.timestamp) {
        const st = sm[1].toLowerCase();
        let payoutProof: PayoutProof | undefined;
        if (st === "paid" || st === "met") {
          const pc = m.body.match(/Payout-confirmation:\s*([^\n]+)/i)?.[1] || "";
          const method = pc.match(/method=([^·\n]+?)(?:\s*·|$)/i)?.[1]?.trim();
          const reference = pc.match(/ref=([^·\n]+?)(?:\s*·|$)/i)?.[1]?.trim();
          const am = pc.match(/amount=([\d.]+)/i)?.[1];
          const amount = am && Number.isFinite(Number(am)) ? Number(am) : undefined;
          if (method || reference || amount != null) payoutProof = { method, reference, amount, at: m.timestamp };
        }
        statusByLead.set(leadId, { status: st, timestamp: m.timestamp, payoutProof });
      }
    }
    // [LABEL: leadId] tracking=... url=... service=...
    const labelHead = m.body.match(/\[LABEL:\s*([\w-]+)\]/i);
    if (labelHead) {
      const leadId = labelHead[1];
      const tracking = m.body.match(/tracking=([^\s\n]+)/i)?.[1];
      const url = m.body.match(/url=([^\s\n]+)/i)?.[1];
      const service = m.body.match(/service=([^\s\n]+)/i)?.[1];
      if (tracking && url) {
        const existing = labelByLead.get(leadId);
        if (!existing || m.timestamp > existing.timestamp) {
          labelByLead.set(leadId, { tracking, url, service, timestamp: m.timestamp });
        }
      }
    }
  }

  const trade = readTradeState(messages);

  // Pass 2: collect leads matching this contact.
  const leads: TrackedLead[] = [];
  for (const m of messages) {
    if (!m.body) continue;
    const body = m.body;
    // Match single-device "[NEW BUYBACK LEAD]" AND multi-device
    // "[NEW BUYBACK LEAD — N DEVICES]" (Skywalker 2026-05-17 fix —
    // same literal-substring bug that hid multi-device leads from
    // the admin feed; cddb81e was the parallel admin fix).
    const isBuyback = /\[NEW BUYBACK LEAD(\b| — \d+ DEVICES\])/i.test(body);
    const isChat = body.includes("[CHAT LEAD]");
    if (!isBuyback && !isChat) continue;
    // Match the contact against the lead's OWN Phone:/Email: fields only.
    // The old code digit-stripped the WHOLE body and substring-matched, so
    // a 10-digit phone could coincidentally hit another lead's IMEI, ZIP,
    // Source-IP, or visitor-id and return a STRANGER's trade status. Parse
    // the actual contact fields and compare exactly.
    const leadPhoneDigits = normalizePhone(parseField(body, "Phone") || "");
    const leadEmail = (parseField(body, "Email") || "").toLowerCase().trim();
    const phoneMatch = !!normPhone && leadPhoneDigits.length >= 10 && leadPhoneDigits === normPhone;
    const emailMatch = !!normEmail && leadEmail.length > 0 && leadEmail === normEmail;
    if (!phoneMatch && !emailMatch) continue;

    const deviceLine = parseField(body, "Device");
    const status = statusByLead.get(m.id);
    const label = labelByLead.get(m.id);
    const fedexEvent = fedexEventByLead.get(m.id);
    // Detect handoff from the lead body's "--- Handoff: SHIPPING ---"
    // / "--- Handoff: LOCAL MEETUP ---" header marker (same regex the
    // offer route uses, so /track and /offer agree on the funnel).
    const handoffMethod: "ship" | "local" | undefined =
      /---\s*Handoff:\s*SHIPPING/i.test(body) ? "ship" :
      /---\s*Handoff:\s*LOCAL MEETUP/i.test(body) ? "local" : undefined;
    const isShipHandoff = handoffMethod === "ship";
    const cancelled = trade.isCancelled(m.id) && !["paid", "met", "rejected"].includes(status?.status || "");
    leads.push({
      id: m.id,
      timestamp: m.timestamp,
      device: deviceLine?.split(" — ")[0],
      model: deviceLine?.split(" — ")[1],
      storage: parseField(body, "Storage"),
      condition: parseField(body, "Condition"),
      // The agreed price once there is one (see lib/trade-state).
      quote: trade.priceOf(m.id, body),
      payout: parseField(body, "Payout"),
      // A cancelled trade kept its place in the pipeline here. Finished ones
      // stay finished: staff tidy those away without undoing the sale.
      status: cancelled ? "cancelled" : status?.status || "quote_requested",
      statusUpdatedAt: status?.timestamp,
      payoutProof: status?.payoutProof,
      fedexTracking: cancelled ? undefined : label?.tracking,
      fedexLabelUrl: cancelled ? undefined : label?.url,
      fedexService: label?.service,
      shipExpectingLabel: isShipHandoff && !label && !cancelled,
      handoffMethod,
      fedexState: fedexEvent?.state,
      fedexEventDesc: fedexEvent?.desc,
      fedexStateAt: fedexEvent?.timestamp,
    });
  }

  if (leads.length === 0) {
    return NextResponse.json({ found: false });
  }

  leads.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  return NextResponse.json({ found: true, leads });
}
