// =========================================================================
// Parked reply hooks for the Messenger wizard (owner 2026-12-10: "I'm using
// ManyChat and the bot is still taking over my response").
// =========================================================================
// ManyChat pauses its automations for a contact while the owner chats in its
// Inbox (30 minutes by default, Settings > Inbox Behavior). The pause stops
// Default Reply and keywords, but a contact already inside an active
// automation keeps getting its messages, and an open external_message_callback
// is exactly that: ManyChat hands the seller's next text to us for up to a
// day and sends whatever we answer, pause or not.
//
// So the wizard no longer leaves those hooks open with ManyChat (only the
// short "what's the best number to text you?" asks keep theirs). What a hook
// would have carried is kept here instead, and the seller's next typed
// message, which then arrives through the page's Default Reply (paused while
// the owner chats), picks it back up as if the hook had fired.
//
// One record per contact: mcwait/<psid>/<ts>-<rand>.json, unique paths like
// the chat store (never overwritten); older records are deleted when a newer
// one is written or the wait is cleared.
// =========================================================================
import { put, list, del } from "@vercel/blob";

const OP_MS = 6_000;
const deadline = (ms: number) => AbortSignal.timeout(ms);
// The hooks' own timeout (86 400 s): a wait older than this has expired.
export const WAIT_MS = 86_400_000;
const PSID_RE = /^\d{3,20}$/;

export type Wait = { payload: Record<string, unknown>; field: string; at: number };
type Rec = { url: string; pathname: string; ts: number };

const tsOf = (pathname: string) => Number((pathname.split("/").pop() || "").split("-")[0]) || 0;

async function records(psid: string): Promise<Rec[]> {
  const res = await list({ prefix: `mcwait/${psid}/`, limit: 1000, abortSignal: deadline(OP_MS) });
  return res.blobs
    .map((b) => ({ url: b.url, pathname: b.pathname, ts: tsOf(b.pathname) }))
    .filter((r) => r.ts > 0)
    .sort((a, b) => a.ts - b.ts);
}

// The payload field ManyChat would have filled with the seller's text.
function fieldOf(payload: Record<string, unknown>): string {
  return Object.keys(payload).find((k) => /\{\{\s*last_input_text/.test(String(payload[k] ?? ""))) || "phone";
}

/** Keep a hook's payload as this contact's pending wait (replaces any older one). */
export async function parkWait(psid: string, payload: Record<string, unknown>, now = Date.now()): Promise<void> {
  if (!PSID_RE.test(psid)) return;
  try {
    const path = `mcwait/${psid}/${now}-${Math.random().toString(36).slice(2, 6)}.json`;
    await put(path, JSON.stringify({ payload, field: fieldOf(payload), at: now }), {
      access: "public", contentType: "application/json", addRandomSuffix: false, abortSignal: deadline(OP_MS),
    });
    const old = (await records(psid)).filter((r) => r.pathname !== path && r.ts <= now);
    if (old.length) await del(old.map((r) => r.url), { abortSignal: deadline(OP_MS) });
  } catch (e) {
    console.error("[manychat-wait] park failed:", e);
  }
}

/** The contact's pending wait, if one is still inside its day. */
export async function readWait(psid: string, now = Date.now()): Promise<Wait | null> {
  if (!PSID_RE.test(psid)) return null;
  try {
    const last = (await records(psid)).pop();
    if (!last || now - last.ts > WAIT_MS) return null;
    const r = await fetch(last.url, { cache: "no-store", signal: deadline(OP_MS) });
    const j = (await r.json()) as Partial<Wait>;
    if (!j || !j.payload || typeof j.payload !== "object") return null;
    return { payload: j.payload as Record<string, unknown>, field: typeof j.field === "string" ? j.field : fieldOf(j.payload as Record<string, unknown>), at: last.ts };
  } catch {
    return null;
  }
}

/** Drop the contact's waits written before `before` (a newer one stays). */
export async function clearWait(psid: string, before = Date.now()): Promise<void> {
  if (!PSID_RE.test(psid)) return;
  try {
    const old = (await records(psid)).filter((r) => r.ts < before);
    if (old.length) await del(old.map((r) => r.url), { abortSignal: deadline(OP_MS) });
  } catch (e) {
    console.error("[manychat-wait] clear failed:", e);
  }
}
