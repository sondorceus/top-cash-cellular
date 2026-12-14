import { NextRequest, NextResponse } from "next/server";
import { safeEqual } from "../../../lib/admin-auth";
import { fetchCommsRead, invalidateCommsMemo } from "../../../lib/mc-comms";

// Profit / sales ledger. Mirrors the [NOTE: …] [LEAD: …] pattern other
// admin endpoints use — every sale is one comms message on Mission
// Control, tagged `[SALE: <sale-id>]` with the deal fields below the
// tag. Deletes are tombstones (`[DELETED-SALE: <id>]`) so we never
// destroy MC history.
//
// Why MC instead of a fresh KV / Blob: the entire admin already round-
// trips through MC comms (leads, statuses, notes, customers, analytics)
// — adding a second store just for sales would double the ops surface
// for a feature that lives on the same auth + retention rules.

const MC_API = "https://missioncontrolsdjg-production.up.railway.app";
const MC_KEY = process.env.MC_API_KEY || "";
const ADMIN_TOKEN = process.env.TCC_ADMIN_TOKEN;

function checkAuth(req: NextRequest): boolean {
  // Header only (2026-09-26): a ?token= in the URL put the admin secret in
  // request logs and browser history. proxy.ts sets this header for a Google
  // admin session; server-side callers already send it.
  return safeEqual(req.headers.get("x-admin-token"), ADMIN_TOKEN);
}

function genId(): string {
  // Short, URL-safe, sortable-ish — same flavor as the rest of the app.
  return "sale-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
}

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

// Sanitize anything the operator might type. We need to keep newlines
// for the multi-line body, but kill `[` and `]` so a stray bracket
// can't fake a downstream tag like `[STATUS: ...]`.
function clean(v: unknown, maxLen = 240): string {
  // Collapse interior newlines too. The SALE body is line-anchored
  // (parseSaleBody reads each "Key: value" line), so a newline in a value
  // like note/device could inject fake fields ("x\nSold-Price: 99999\nCost: 0")
  // and corrupt the parsed profit. Brackets are killed for the same reason.
  return String(v ?? "").replace(/[\[\]]/g, "").replace(/[\r\n]+/g, " ").replace(/\s+$/g, "").slice(0, maxLen);
}

export interface SaleRecord {
  id: string;
  device: string;
  platform: string;
  soldPrice: number;
  cost: number;
  fees: number;
  shipping: number;
  saleDate: string;          // ISO date (YYYY-MM-DD)
  leadId?: string;
  note?: string;
  profit: number;            // soldPrice - cost - fees - shipping
  createdAt: string;         // MC message timestamp
}

interface SalesTotals {
  count: number;
  revenue: number;
  cost: number;
  fees: number;
  shipping: number;
  profit: number;
  marginPct: number;         // profit / revenue (0..1), 0 when revenue is 0
  // Rows logged by Mark Paid / Met with no sale yet (Sold-Price 0): bought
  // and paid for, still in hand. They are NOT sales (2026-12-14): count /
  // revenue / cost / profit above cover sold rows only, these two show what
  // is tied up in stock.
  unsold: number;
  unsoldCost: number;
}

const isUnsold = (s: { soldPrice: number }) => s.soldPrice <= 0;

function parseSaleBody(body: string): Omit<SaleRecord, "id" | "createdAt" | "profit"> | null {
  const get = (key: string) => {
    const re = new RegExp(`(?:^|\\n)${key}:[ \\t]*([^\\n]*)`, "i");
    const m = body.match(re);
    return m?.[1]?.trim();
  };
  const device = get("Device");
  if (!device) return null;
  return {
    device,
    platform: get("Platform") || "Other",
    soldPrice: num(get("Sold-Price")),
    cost: num(get("Cost")),
    fees: num(get("Fees")),
    shipping: num(get("Shipping")),
    saleDate: get("Sale-Date") || new Date().toISOString().slice(0, 10),
    leadId: get("Lead-Id") || undefined,
    note: get("Note") || undefined,
  };
}

// Every live row, newest sale first.
function ledgerRows(messages: { body?: string; timestamp: string }[]): SaleRecord[] {
  // First pass: tombstones — the newest [DELETED-SALE] per id. Time-aware
  // (2026-09-26): a tombstone hides only [SALE] rows written before it, so
  // the payout panel's deterministic `sale-lead-<leadId>` row can be deleted
  // and later re-created instead of staying hidden forever.
  const deletedAt = new Map<string, string>();
  for (const m of messages) {
    if (!m.body) continue;
    const dm = m.body.match(/\[DELETED-SALE:\s*([\w-]+)\]/i);
    if (dm && m.timestamp > (deletedAt.get(dm[1]) || "")) deletedAt.set(dm[1], m.timestamp);
  }

  // Second pass: keep the LATEST [SALE: id] message per id (so an edit
  // — same id, fresher body — supersedes the original). Sales without
  // an id field are skipped, same as orphan leads in the other endpoints.
  const byId = new Map<string, { sale: SaleRecord; timestamp: string }>();
  for (const m of messages) {
    if (!m.body) continue;
    const sm = m.body.match(/\[SALE:\s*([\w-]+)\]/i);
    if (!sm) continue;
    const id = sm[1];
    const tomb = deletedAt.get(id);
    if (tomb && m.timestamp <= tomb) continue;
    const parsed = parseSaleBody(m.body);
    if (!parsed) continue;
    const profit = +(parsed.soldPrice - parsed.cost - parsed.fees - parsed.shipping).toFixed(2);
    const sale: SaleRecord = { id, ...parsed, profit, createdAt: m.timestamp };
    const prev = byId.get(id);
    if (!prev || m.timestamp > prev.timestamp) byId.set(id, { sale, timestamp: m.timestamp });
  }

  return Array.from(byId.values())
    .map((v) => v.sale)
    // Newest sale-date first; ties broken by createdAt so the most
    // recently logged entry sits on top.
    .sort((a, b) => (b.saleDate.localeCompare(a.saleDate)) || (b.createdAt.localeCompare(a.createdAt)));
}

const readLedger = (memoMs: number) =>
  fetchCommsRead({ apiKey: MC_KEY, pageSize: 5000, maxPages: 6, includeArchive: true, memoMs });

function rollup(sales: SaleRecord[]): SalesTotals {
  const t = { count: 0, revenue: 0, cost: 0, fees: 0, shipping: 0, profit: 0, marginPct: 0, unsold: 0, unsoldCost: 0 };
  for (const s of sales) {
    if (isUnsold(s)) { t.unsold++; t.unsoldCost += s.cost; continue; }
    t.count++;
    t.revenue += s.soldPrice;
    t.cost += s.cost;
    t.fees += s.fees;
    t.shipping += s.shipping;
    t.profit += s.profit;
  }
  t.marginPct = t.revenue > 0 ? t.profit / t.revenue : 0;
  // Round to 2dp so the wire payload doesn't drag floating-point noise.
  for (const k of ["revenue", "cost", "fees", "shipping", "profit", "unsoldCost"] as const) {
    t[k] = Math.round(t[k] * 100) / 100;
  }
  t.marginPct = Math.round(t.marginPct * 10000) / 10000;
  return t;
}

export async function GET(req: NextRequest) {
  if (!checkAuth(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // Full history, archive included (2026-09-26): the ledger used to be one
  // newest-5000 slice, so older [SALE] rows silently left the all-time
  // totals as the feed grew. Incomplete read → 502, never a partial total.
  const read = await readLedger(30_000);
  if (!read.complete || read.messages.length === 0) {
    return NextResponse.json({ error: "MC unavailable — ledger not loaded (a partial read would show wrong totals)." }, { status: 502 });
  }
  const sales = ledgerRows(read.messages);
  return NextResponse.json({ sales, totals: rollup(sales) });
}

export async function POST(req: NextRequest) {
  if (!checkAuth(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  let payload: Record<string, unknown>;
  try {
    payload = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  let device = clean(payload.device, 80);
  if (!device) {
    return NextResponse.json({ error: "device required" }, { status: 400 });
  }
  // Allow caller to supply an id (for edits — same id = same row);
  // otherwise mint one.
  // {4,96}: the payout panel's `sale-lead-<MC message id>` must fit, or it
  // would silently fall back to a random id and re-saves would duplicate.
  const id = typeof payload.id === "string" && /^[\w-]{4,96}$/.test(payload.id) ? payload.id : genId();
  let platform = clean(payload.platform, 40) || "Other";
  // Money fields must be finite and ≥ 0 (2026-09-26): a stray "-" or "abc"
  // used to land as a negative or as 0 and flip the ledger totals.
  const money = (v: unknown, label: string): number | string => {
    if (v === undefined || v === null || v === "") return 0;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : `${label} must be a number ≥ 0`;
  };
  const amounts = {
    soldPrice: money(payload.soldPrice, "soldPrice"),
    cost: money(payload.cost, "cost"),
    fees: money(payload.fees, "fees"),
    shipping: money(payload.shipping, "shipping"),
  };
  const badAmount = Object.values(amounts).find((v) => typeof v === "string");
  if (typeof badAmount === "string") {
    return NextResponse.json({ error: badAmount }, { status: 400 });
  }
  let soldPrice = amounts.soldPrice as number;
  const cost = amounts.cost as number;
  let fees = amounts.fees as number;
  let shipping = amounts.shipping as number;
  let saleDate = (() => {
    const s = clean(payload.saleDate, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : new Date().toISOString().slice(0, 10);
  })();
  const leadId = clean(payload.leadId, 60) || "";
  let note = clean(payload.note, 240);

  // Mark Paid / Met logs the buy with sold price 0. If that row already has
  // its resale (paid changed to met later, say), it only updates the cost:
  // rewriting the row would wipe the sale.
  if (payload.buyOnly === true) {
    const read = await readLedger(0);
    const sold = ledgerRows(read.messages).find((s) => s.id === id && s.soldPrice > 0);
    if (sold) ({ device, platform, soldPrice, fees, shipping, saleDate, note } = { ...sold, note: sold.note || note });
  }

  // Body shape: tag on its own line, then `Key: value` rows. The GET
  // parser keys off line-anchored `KEY:` so the order doesn't matter,
  // only that each field is on its own line.
  const lines = [
    `[SALE: ${id}]`,
    `Device: ${device}`,
    `Platform: ${platform}`,
    `Sold-Price: ${soldPrice}`,
    `Cost: ${cost}`,
    `Fees: ${fees}`,
    `Shipping: ${shipping}`,
    `Sale-Date: ${saleDate}`,
  ];
  if (leadId) lines.push(`Lead-Id: ${leadId}`);
  if (note) lines.push(`Note: ${note}`);
  const body = lines.join("\n");

  try {
    const r = await fetch(`${MC_API}/api/comms`, {
      method: "POST",
      headers: { "x-api-key": MC_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "tcc-admin",
        fromName: "TCC Admin",
        role: "system",
        body,
        priority: "normal",
      }),
    });
    if (!r.ok) return NextResponse.json({ error: `MC HTTP ${r.status}` }, { status: 502 });
    invalidateCommsMemo(); // the page re-reads the ledger right after this
    const profit = +(soldPrice - cost - fees - shipping).toFixed(2);
    return NextResponse.json({
      ok: true,
      sale: { id, device, platform, soldPrice, cost, fees, shipping, saleDate, leadId: leadId || undefined, note: note || undefined, profit },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "MC unavailable" }, { status: 502 });
  }
}
