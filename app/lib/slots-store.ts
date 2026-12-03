// Slot storage abstraction for local-handoff calendar.
//
// Live backend: TCC's own /api/slots routes, which proxy server-side to
// the MC slots API using the non-public MC_API_KEY. Prior version
// called MC directly from the browser using NEXT_PUBLIC_MC_API_KEY,
// which baked the MC key into every visitor's JS bundle — anyone with
// DevTools could extract it and call MC. The proxy fix (2026-05-24)
// keeps the MC key server-side and gives us a place to rate-limit and
// validate inputs.
//
// localStorage backend: single-browser stub for `next dev` offline ONLY
// (DEV_STUB). It used to kick in on the live site too: a window that failed to
// save went into the staff browser and looked added, and no customer saw it.
//
// Public signatures unchanged — callers in app/page.tsx and
// app/admin/slots/page.tsx don't change.

export type Slot = {
  id: string;
  date: string;   // YYYY-MM-DD
  time: string;   // HH:MM (24hr); empty string when allDay
  allDay?: boolean;             // "open day" — any time on this date works
  label?: string; // e.g. "South Austin"
  capacity: number;
  bookings: Booking[];          // local-backend ground truth; MC list returns []
  bookedCount?: number;         // count-only signal from MC list endpoint
                                // (use this when bookings.length is empty but
                                // we know seats are taken). UI helper below
                                // returns max(bookedCount, bookings.length).
};

// Single source of truth for "how many seats are taken on this slot".
// MC's list endpoint returns a `booked` count without per-booking detail;
// the local backend keeps the full Booking[] inline. UI code should call
// this instead of reading `.bookings.length` directly so it works against
// either backend.
export function slotBookedCount(slot: Slot): number {
  return Math.max(slot.bookedCount ?? 0, slot.bookings?.length ?? 0);
}

export type Booking = {
  id: string;
  bookedAt: string; // ISO timestamp
  sellerName: string;
  sellerPhone?: string;
  sellerEmail?: string;
  deviceLabel?: string;
  leadRef?: string;
};

export type SlotInput = {
  date: string;
  time?: string;       // omitted/empty when allDay is true
  allDay?: boolean;    // "open day" — Skywalker sets this when no specific time
  label?: string;
  capacity?: number;
};

const STORAGE_KEY = "tcc-slots-v1";
const DEV_STUB = process.env.NODE_ENV !== "production";
const SIGN_IN = "Not signed in — open /admin and sign in with Google (your session may have expired), then try again.";

// The route's own reason for a failed save, for the staff page.
async function saveError(r: Response): Promise<Error> {
  if (r.status === 401) return new Error(SIGN_IN);
  const d = await r.json().catch(() => null) as { error?: unknown } | null;
  return new Error(`That didn't save: ${typeof d?.error === "string" ? d.error : `HTTP ${r.status}`}`);
}

// MC list/create endpoint returns a flat record (no per-booking detail);
// shared normalizer keeps the Slot shape consistent for UI code.
type McSlotRecord = {
  id: string;
  date: string;
  time?: string;
  allDay?: boolean;
  label?: string | null;
  capacity: number;
  booked?: number;
};

function normalizeMcSlot(s: McSlotRecord): Slot {
  return {
    id: s.id,
    date: s.date,
    time: s.time || "",
    allDay: s.allDay === true,
    label: s.label ?? undefined,
    capacity: s.capacity,
    bookings: [],
    bookedCount: s.booked ?? 0,
  };
}

function readLocal(): Slot[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function writeLocal(slots: Slot[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(slots));
  } catch {}
}

// Session path (2026-09-26): the value is a placeholder — proxy.ts overwrites
// this header with the real token for a Google admin session, and without
// one the route answers 401. The raw TCC_ADMIN_TOKEN is no longer typed into
// (or read from) the browser.
function adminHeaders(): Record<string, string> {
  return { "Content-Type": "application/json", "x-admin-token": "session" };
}

function genId(): string {
  return Math.random().toString(36).slice(2, 11) + Date.now().toString(36).slice(-4);
}

// PUBLIC API ----------------------------------------------------------

export async function listSlots(opts?: { openOnly?: boolean; fromDate?: string }): Promise<Slot[]> {
  const params = new URLSearchParams();
  if (opts?.openOnly) params.set("open", "true");
  if (opts?.fromDate) params.set("from", opts.fromDate);
  try {
    const r = await fetch(`/api/slots?${params}`, { cache: "no-store" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = await r.json();
    // The route answers 200 with an empty list when Mission Control is down.
    if (data.error || data.mcStatus) throw new Error(`Couldn't load meetup windows (${data.error || `Mission Control ${data.mcStatus}`})`);
    const normalized = ((data.slots as McSlotRecord[]) || []).map(normalizeMcSlot);
    return normalized.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  } catch (e) {
    if (!DEV_STUB) throw e;
    // Offline fallback — let local dev keep working without MC.
    let slots = readLocal();
    if (opts?.fromDate) slots = slots.filter(s => s.date >= opts.fromDate!);
    if (opts?.openOnly) slots = slots.filter(s => slotBookedCount(s) < s.capacity);
    return slots.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  }
}

export async function addSlot(input: SlotInput): Promise<Slot> {
  try {
    const r = await fetch(`/api/admin/slots`, {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify(input),
    });
    if (!r.ok) throw await saveError(r);
    const s = await r.json();
    return normalizeMcSlot(s as McSlotRecord);
  } catch (e) {
    if (!DEV_STUB) throw e;
    const slot: Slot = {
      id: genId(),
      date: input.date,
      time: input.allDay ? "" : (input.time || ""),
      allDay: input.allDay === true,
      label: input.label?.trim() || undefined,
      capacity: input.capacity ?? 1,
      bookings: [],
    };
    const slots = readLocal();
    slots.push(slot);
    writeLocal(slots);
    return slot;
  }
}

export async function removeSlot(id: string): Promise<void> {
  try {
    const r = await fetch(`/api/admin/slots/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: adminHeaders(),
    });
    if (!r.ok && r.status !== 404) throw await saveError(r);
    return;
  } catch (e) {
    if (!DEV_STUB) throw e;
    writeLocal(readLocal().filter(s => s.id !== id));
  }
}

export async function bookSlot(id: string, booking: Omit<Booking, "id" | "bookedAt">): Promise<{ ok: true; booking: Booking } | { ok: false; error: string }> {
  try {
    const r = await fetch(`/api/slots/${encodeURIComponent(id)}/book`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(booking),
    });
    if (r.status === 409) return { ok: false, error: "already booked" };
    if (r.status === 429) {
      const data = await r.json().catch(() => ({ retryAfterSeconds: 60 }));
      return { ok: false, error: `Slow down — try again in ${data.retryAfterSeconds || 60}s.` };
    }
    if (!r.ok) return { ok: false, error: `HTTP ${r.status}` };
    const data = await r.json();
    if (!data.ok) return { ok: false, error: data.error || "Booking failed" };
    return { ok: true, booking: data.booking };
  } catch {
    if (!DEV_STUB) return { ok: false, error: "the connection dropped — please try again." };
    // Offline / fetch-failed fallback — write to local stub so demo
    // and dev keep working.
    const slots = readLocal();
    const slot = slots.find(s => s.id === id);
    if (!slot) return { ok: false, error: "slot not found" };
    if (slotBookedCount(slot) >= slot.capacity) return { ok: false, error: "already booked" };
    const newBooking: Booking = {
      ...booking,
      id: genId(),
      bookedAt: new Date().toISOString(),
    };
    slot.bookings.push(newBooking);
    writeLocal(slots);
    return { ok: true, booking: newBooking };
  }
}

// Backend label for the admin UI (informational).
export function backendLabel(): string {
  return DEV_STUB ? "TCC API — localStorage fallback on error (dev only)" : "Mission Control";
}
