// =========================================================================
// /api/manychat/flow — the server-driven "pick your phone" wizard that runs
// INSIDE Facebook Messenger as a ManyChat Dynamic Block (v2).
// =========================================================================
// ManyChat's "auto" flow opens a Dynamic Block pointed here; every button the
// seller taps is a `dynamic_block_callback` quick reply that POSTs back with
// the running state in its `payload`, and we answer with the next step's
// buttons. Category -> line -> model -> (storage, condition, carrier / conn /
// disc / proc+mem+extras) -> live price. The options come straight from the
// /go board + engine, so the Messenger wizard can never drift from the site,
// and new models appear here the moment they're quotable (no ManyChat edit).
//
// At the price step we show the number and attach an `external_message_callback`:
// when the seller types their phone, ManyChat POSTs it back here (step "lead")
// and we record the lead in-code (recordManychatLead -> Mission Control + owner
// SMS) and confirm — no native capture step and no custom fields needed.
//
// AUTH: Bearer <MANYCHAT_TOKEN> (or ?token=), same token as quote/lead. The
// initial node carries the header in its config; callbacks carry it in the
// `headers` we emit on each quick reply.
//
// STATE: carried entirely in each callback's `payload` (we never trust
// ManyChat to hold wizard state between taps) — {step, cat, line, model,
// storage, condition, carrier, opt, processor, memory, extras}.
// =========================================================================
import { NextRequest, NextResponse } from "next/server";
import { safeEqual } from "../../../lib/admin-auth";
import { clientIp, rateLimit } from "../../../lib/rate-limit";
import { resolveGoSpec, goQuote, STORAGE_DISPLAY } from "../../../go/spec";
import { BOARD_MODELS, BOARD_BY_ID, storageKeysFor, type BoardModel, type GoStep } from "../../../go/board";
import { macOptions } from "../../../lib/macbook-quote";
import { recordManychatLead } from "../../../lib/manychat-lead";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ---- auth -------------------------------------------------------------
function token(): string {
  return process.env.MANYCHAT_TOKEN || "";
}
function authed(req: NextRequest): boolean {
  const mcTok = token();
  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  const qp = req.nextUrl.searchParams.get("token");
  if (mcTok && safeEqual(bearer || qp, mcTok)) return true;
  // Also accept the retired /api/msgr integration's "X-Bot-Secret" header, so
  // the live `auto` flow's dynamic block authenticates with the header it
  // already carries — no token re-entry in ManyChat. MSGR_BOT_SECRET is the
  // env var that header was always matched against.
  const botSecret = process.env.MSGR_BOT_SECRET || "";
  const xbs = req.headers.get("x-bot-secret")?.trim();
  if (botSecret && xbs && safeEqual(xbs, botSecret)) return true;
  return false;
}

// ---- the running wizard state (lives in callback payloads) ------------
type Cat = "iphone" | "galaxy" | "ipad" | "console" | "macbook" | "other";
type Answers = {
  storage?: string; condition?: string; carrier?: string; opt?: string;
  processor?: string; memory?: string; extras?: string;
};
type State = {
  step: string;
  cat?: Cat; line?: string; model?: string;
} & Answers;

// Which saved fields we carry forward on every tap.
const CARRY: (keyof State)[] = ["cat", "line", "model", "storage", "condition", "carrier", "opt", "processor", "memory", "extras"];

// ---- category -> board filter ----------------------------------------
function inCat(m: BoardModel, cat: Cat): boolean {
  if (cat === "iphone") return m.cat === "phone" && m.label.startsWith("iPhone");
  if (cat === "galaxy") return m.cat === "phone" && m.label.startsWith("Galaxy");
  if (cat === "ipad") return m.cat === "ipad";
  if (cat === "console") return m.cat === "console";
  if (cat === "macbook") return m.cat === "macbook";
  return false;
}

// ---- option labels ----------------------------------------------------
const CONDITION_LABEL: Record<string, string> = {
  sealed: "Sealed / New", mint: "Like New", good: "Good", fair: "Fair", broken: "Broken / Cracked",
};
const CARRIER_LABEL: Record<string, string> = {
  unlocked: "Unlocked", att: "AT&T", tmobile: "T-Mobile", verizon: "Verizon", other: "Other carrier", unknown: "Not sure",
};
const EXTRAS_LABEL: Record<string, string> = {
  ok: "All good", batt: "Weak battery", chrg: "No charger", both: "Both",
};

// Condition ladder: consoles drop "like new" (4-tier); everything else 5.
function conditionOptions(entry: BoardModel): { key: string; label: string }[] {
  const keys = entry.conditions === 4 ? ["sealed", "good", "fair", "broken"] : ["sealed", "mint", "good", "fair", "broken"];
  return keys.map((k) => ({ key: k, label: CONDITION_LABEL[k] }));
}
function storageOptions(entry: BoardModel): { key: string; label: string }[] {
  if (entry.cat === "macbook") {
    const o = macOptions(entry.id);
    return (o?.storage || []).map((s) => ({ key: s.id, label: s.label }));
  }
  return storageKeysFor(entry.id).map((k) => ({
    key: k,
    label: entry.storageLabels?.[k] ?? STORAGE_DISPLAY[k] ?? (k === "base" ? "Standard" : k),
  }));
}
function stepOptions(entry: BoardModel, step: GoStep): { key: string; label: string }[] {
  switch (step) {
    case "storage": return storageOptions(entry);
    case "condition": return conditionOptions(entry);
    case "carrier": return ["unlocked", "att", "tmobile", "verizon", "other", "unknown"].map((k) => ({ key: k, label: CARRIER_LABEL[k] }));
    case "connectivity": return [{ key: "wifi", label: "Wi-Fi only" }, { key: "cellular", label: "Wi-Fi + Cellular" }];
    case "disc": return [{ key: "disc", label: "Disc drive" }, { key: "digital", label: "Digital (no disc)" }];
    case "processor": return (macOptions(entry.id)?.processor || []).map((p) => ({ key: p.id, label: p.sub ? `${p.label} ${p.sub}` : p.label }));
    case "memory": return (macOptions(entry.id)?.memory || []).map((m) => ({ key: m.id, label: m.label }));
    case "extras": return ["ok", "batt", "chrg", "both"].map((k) => ({ key: k, label: EXTRAS_LABEL[k] }));
    default: return [];
  }
}
// The answer field a chip step writes (connectivity + disc both feed `opt`).
function fieldFor(step: GoStep): keyof Answers {
  if (step === "connectivity" || step === "disc") return "opt";
  return step as keyof Answers;
}
function stepPrompt(step: GoStep): string {
  switch (step) {
    case "storage": return "How much storage? 💾";
    case "condition": return "What condition is it in? ✨";
    case "carrier": return "Which carrier is it on? 📶";
    case "connectivity": return "Wi-Fi only, or Cellular too? 📶";
    case "disc": return "Disc drive, or digital? 💿";
    case "processor": return "Which chip? 🧠";
    case "memory": return "How much RAM? 🧠";
    case "extras": return "Anything off with it? 🔋";
    default: return "Pick one 👇";
  }
}

// ---- dynamic block (v2) builders -------------------------------------
type QR = Record<string, unknown>;
function carry(s: State): Partial<State> {
  const out: Partial<State> = {};
  for (const k of CARRY) if (s[k] != null && s[k] !== "") (out as Record<string, unknown>)[k] = s[k];
  return out;
}
function cb(origin: string, caption: string, payload: Record<string, unknown>): QR {
  return {
    type: "dynamic_block_callback",
    caption: caption.slice(0, 20), // Messenger caps quick-reply titles at 20 chars
    url: `${origin}/api/manychat/flow`,
    method: "post",
    headers: { Authorization: `Bearer ${token()}` },
    payload,
  };
}
function block(text: string, quick_replies: QR[], actions: Record<string, unknown>[] = []): NextResponse {
  return NextResponse.json({
    version: "v2",
    content: { messages: [{ type: "text", text }], actions, quick_replies },
  });
}
function restart(origin: string): QR {
  return cb(origin, "↩️ Start over", { step: "cat" });
}
// A block that WAITS for the seller's next message (their phone number) and
// POSTs it back to us via external_message_callback — this is how we capture
// the lead with no native ManyChat step. {{last_input_text}} = what they type;
// {{user_id}} / {{first_name}} are ManyChat merge fields filled when it fires.
function emc(origin: string, payload: Record<string, unknown>): Record<string, unknown> {
  return {
    url: `${origin}/api/manychat/flow`,
    method: "post",
    headers: { Authorization: `Bearer ${token()}` },
    payload: { id: "{{user_id}}", name: "{{first_name}} {{last_name}}", phone: "{{last_input_text}}", ...payload },
    timeout: 86_400,
  };
}
function blockAsk(text: string, external_message_callback: Record<string, unknown>): NextResponse {
  return NextResponse.json({
    version: "v2",
    content: { messages: [{ type: "text", text }], external_message_callback },
  });
}

// ---- next chip step in a model's sequence ----------------------------
function nextChip(entry: BoardModel, current: GoStep | null): GoStep | "price" {
  const steps = entry.steps;
  if (current == null) return steps[0] ?? "price";
  const i = steps.indexOf(current);
  return i >= 0 && i + 1 < steps.length ? steps[i + 1] : "price";
}

export async function POST(req: NextRequest) {
  if (!authed(req)) return NextResponse.json({ version: "v2", content: { messages: [{ type: "text", text: "unauthorized" }] } }, { status: 401 });
  if (!rateLimit(`mcf:${clientIp(req)}`, 600, 5 * 60_000).ok) {
    return NextResponse.json({ version: "v2", content: { messages: [{ type: "text", text: "Give me a sec and tap again 🙏" }] } });
  }

  let body: Record<string, unknown>;
  try { body = (await req.json()) as Record<string, unknown>; }
  catch { body = {}; }
  const s = body as State;
  const origin = `https://${req.headers.get("host") || "topcashcellular.com"}`;
  const step = String(s.step || "cat");

  // ---- category ----
  if (step === "cat") {
    const cats: { key: Cat; label: string }[] = [
      { key: "iphone", label: "📱 iPhone" },
      { key: "galaxy", label: "📱 Galaxy" },
      { key: "ipad", label: "📲 iPad" },
      { key: "console", label: "🎮 Game console" },
      { key: "macbook", label: "💻 MacBook" },
      { key: "other", label: "Something else" },
    ];
    const qrs = cats.map((c) =>
      c.key === "other"
        ? cb(origin, c.label, { step: "other" })
        : cb(origin, c.label, { step: "line", cat: c.key }),
    );
    return block("👋 What are you selling today? Tap it for an instant cash offer 👇", qrs);
  }

  // ---- "something else" → grab the number, price by hand ----
  if (step === "other") {
    return blockAsk(
      "No problem — we buy way more than what's on the list! 💵 Reply with your number (and what you've got) and we'll text you a real offer 📲",
      emc(origin, { step: "lead", spec: "other~~~~~~~" }),
    );
  }

  // ---- line (within a category) ----
  if (step === "line") {
    const cat = s.cat as Cat;
    const lines: string[] = [];
    for (const m of BOARD_MODELS) if (inCat(m, cat) && !lines.includes(m.line)) lines.push(m.line);
    const qrs = lines.slice(0, 10).map((ln) => cb(origin, ln, { ...carry({ ...s, step: "" }), step: "model", line: ln }));
    qrs.push(restart(origin));
    const noun = cat === "iphone" ? "iPhone" : cat === "galaxy" ? "Galaxy" : cat === "ipad" ? "iPad" : cat === "console" ? "console" : "MacBook";
    return block(`Which ${noun}? 👇`, qrs);
  }

  // ---- model (within a line) ----
  if (step === "model") {
    const cat = s.cat as Cat;
    const line = String(s.line || "");
    const models = BOARD_MODELS.filter((m) => inCat(m, cat) && m.line === line);
    const qrs = models.slice(0, 10).map((m) => {
      // Shorten the caption to the part past the line name ("Pro Max", "Pro"…).
      const short = m.label.replace(line, "").trim() || m.label;
      const first = m.steps[0] ?? "price";
      return cb(origin, short, { ...carry({ ...s, step: "" }), step: first, model: m.id });
    });
    qrs.push(restart(origin));
    return block("Which one exactly? 👇", qrs);
  }

  // ---- price (all chips answered) → show it, then wait for the number ----
  if (step === "price") {
    const entry = BOARD_BY_ID.get(String(s.model || ""));
    const res = resolveGoSpec({
      model: s.model, storage: s.storage, condition: s.condition, carrier: s.carrier,
      opt: s.opt, processor: s.processor, memory: s.memory, extras: s.extras,
    });
    const offer = res.ok ? await goQuote(res.spec) : null;
    const encoded = [s.model, s.storage, s.condition, s.carrier, s.opt, s.processor, s.memory, s.extras].map((x) => x || "").join("~");
    const chips = [
      s.storage && (STORAGE_DISPLAY[s.storage] || s.storage),
      s.condition && CONDITION_LABEL[s.condition],
      s.carrier && CARRIER_LABEL[s.carrier],
    ].filter(Boolean).join(" · ");
    const label = entry?.label || "device";
    const ask = emc(origin, { step: "lead", spec: encoded, offer: offer ?? "" });

    if (offer != null) {
      return blockAsk(
        `💰 We'll pay you *$${offer}* for your ${label}!\n${chips ? `(${chips})\n` : ""}\n🔒 To lock this for 14 days, reply with the best number to text you 📲`,
        ask,
      );
    }
    return blockAsk(
      `Your ${label} is one we price by hand to get you the most 💵\nReply with your number and we'll text your exact offer 📲`,
      ask,
    );
  }

  // ---- lead capture (seller typed their number; external_message_callback) ----
  if (step === "lead") {
    const phoneRaw = String(body.phone || "");
    const spec = String(body.spec || "");
    const rawName = String(body.name || "");
    const rawId = String(body.id || "");
    if (phoneRaw.replace(/\D/g, "").length < 7) {
      // That wasn't a number — ask once more, keeping the spec/offer.
      return blockAsk(
        "Hmm, I didn't catch a number there — reply with your best 10-digit number and we'll lock it in 📲",
        emc(origin, { step: "lead", spec, offer: body.offer ?? "" }),
      );
    }
    const r = await recordManychatLead({
      spec, phone: phoneRaw,
      name: rawName.includes("{{") ? "" : rawName,   // guard un-interpolated merge fields
      psid: rawId.includes("{{") ? "" : rawId,
    });
    const lockBit = r.lock_until ? ` till ${r.lock_until}` : "";
    const offerBit = r.offer != null ? ` your $${r.offer} offer` : " your exact offer";
    return block(
      `🔒 Locked${lockBit}! We'll text${offerBit} to set up a quick Austin meetup or a free FedEx label — cash the same day. 🙌`,
      [],
    );
  }

  // ---- a chip step (storage / condition / carrier / connectivity / disc / proc / mem / extras) ----
  const entry = BOARD_BY_ID.get(String(s.model || ""));
  if (entry && (entry.steps as string[]).includes(step)) {
    const chip = step as GoStep;
    const opts = stepOptions(entry, chip);
    const field = fieldFor(chip);
    const after = nextChip(entry, chip);
    const qrs = opts.slice(0, 10).map((o) =>
      cb(origin, o.label, { ...carry({ ...s, step: "" }), [field]: o.key, step: after }),
    );
    qrs.push(restart(origin));
    return block(stepPrompt(chip), qrs);
  }

  // Fallback — unknown step, start over.
  return block("Let's start over 👇", [restart(origin)]);
}
