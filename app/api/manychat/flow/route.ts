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
import { NextRequest, NextResponse, after } from "next/server";
import { safeEqual } from "../../../lib/admin-auth";
import { clientIp, rateLimit } from "../../../lib/rate-limit";
import { resolveGoSpec, goQuote, STORAGE_DISPLAY } from "../../../go/spec";
import { BOARD_MODELS, BOARD_BY_ID, storageKeysFor, type BoardModel, type GoStep } from "../../../go/board";
import { macOptions } from "../../../lib/macbook-quote";
import { recordManychatLead } from "../../../lib/manychat-lead";
import { notifyOwnerSms } from "../../../lib/owner-sms";
import { lookupImei, type ImeiLookup } from "../../../lib/imei-lookup";
import { luhnValid } from "../../../lib/sell-tools";
import { parseTyped, parseLine, saysCarrierLocked, guessCategory, saysClean, openBoxSaid, type ParsedItem } from "../../../lib/manychat-parse";
import { OPEN_BOX, OPEN_BOX_LABEL, openBoxQuote } from "../../../lib/open-box";
import { pricedByHand, notSureLine, notSureNote, notSureOwnerText, listPrice } from "../../../lib/not-sure";
import { ESTIMATE_LINE, ESTIMATE_CTL, estimateOff } from "../../../lib/estimate-line";
import { mediaIn, mediaWords, storeMessengerPhoto, MEDIA_WORDS, type Media } from "../../../lib/manychat-photo";
import { appendChatMsg, readChat, takeoverStale, type ChatState } from "../../../lib/gochat-store";
import { forwardSellerMessage, cleanSellerText } from "../../../lib/takeover-forward";
import { parkWait, readWait, clearWait } from "../../../lib/manychat-wait";
import { looksSpanish, looksEnglish, esText, esCaption } from "../../../lib/manychat-es";
import { POST as chatTurn } from "../../chat/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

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
  // The page's Default Reply block has always carried the same secret as
  // "?s=" on its address (the retired /api/msgr-ai read it there).
  const qs = req.nextUrl.searchParams.get("s")?.trim();
  if (botSecret && qs && safeEqual(qs, botSecret)) return true;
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
  id?: string;
  // "1" on a re-price button (It's unlocked): the estimate line was
  // already said on the offer it came from, so it is not said again.
  est?: string;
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
  [OPEN_BOX]: OPEN_BOX_LABEL,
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
    case "storage": return "How much storage does it have?";
    case "condition": return "What condition is it in?";
    // 2026-12-11: was "Which carrier is it on?" -- sellers named the carrier they
    // USE and a paid-off, unlocked iPhone 16 was priced locked ($145; the owner
    // paid $250). The buttons price the lock, so the question asks about the lock.
    // 2026-12-16: "Paid off and unlocked: tap Unlocked." dropped, the owner
    // found the messages too long; the offer still shows the unlocked price.
    case "carrier": return "Is it locked to a carrier?";
    case "connectivity": return "Wi-Fi only, or Wi-Fi + Cellular?";
    case "disc": return "Disc drive or digital edition?";
    case "processor": return "Which chip does it have?";
    case "memory": return "How much memory (RAM)?";
    case "extras": return "Anything we should know about the battery or charger?";
    default: return "Please choose one:";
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
  return cb(origin, "Start over", { step: "cat" });
}
// A block that WAITS for the seller's next message (their phone number) and
// POSTs it back to us via external_message_callback — this is how we capture
// the lead with no native ManyChat step. {{last_input_text}} = what they type;
// {{user_id}} / {{first_name}} are ManyChat merge fields filled when it fires.
// Every hook is parked here instead of left open with ManyChat (see
// parkHooks and lib/manychat-wait): an open hook answers the seller even while
// the owner chats in ManyChat's Inbox. `keep` marks the few that stay open:
// the "what's the best number to text you?" asks, so the number arrives with
// the seller's name; parkHooks strips the marker before ManyChat sees it.
function emc(origin: string, payload: Record<string, unknown>, field: "phone" | "text" = "phone", keep = false): Record<string, unknown> {
  return {
    url: `${origin}/api/manychat/flow`,
    method: "post",
    headers: { Authorization: `Bearer ${token()}` },
    payload: { id: "{{user_id}}", name: "{{first_name}} {{last_name}}", [field]: "{{last_input_text}}", ...payload },
    timeout: 86_400,
    ...(keep ? { keep: true } : {}),
  };
}
// TEST ONLY (2026-12-07). ManyChat drops a typed reply that has a line break
// in it before it ever reaches us ("Internal error" in its log): the text is
// pasted raw into the callback's JSON. Its own fix is the to_json filter. These
// two shapes are tried by hand ("zztest1" / "zztest2" typed in Messenger) to see
// which one ManyChat accepts in a callback, before every callback is moved to it.
function emcTest(origin: string, variant: "1" | "2"): Record<string, unknown> {
  const base = { url: `${origin}/api/manychat/flow`, method: "post", headers: { Authorization: `Bearer ${token()}` }, timeout: 86_400 };
  if (variant === "1") return { ...base, payload: `{"id":"{{user_id}}","step":"zzecho","v":"1","text":{{last_input_text|to_json:true}}}` };
  return { ...base, payload: { id: "{{user_id}}", step: "zzecho", v: "2", text: "{{last_input_text|to_json:true}}" } };
}

// An offer: buttons to tap AND a typed reply accepted, both tied to the same
// quote. A tap on Proceed asks for the number; a typed number or question
// goes to the lead step as before.
function offerBlock(origin: string, text: string, back: Record<string, unknown>, extra: QR[] = []): NextResponse {
  return NextResponse.json({
    version: "v2",
    content: {
      messages: [{ type: "text", text }],
      quick_replies: [cb(origin, "Proceed", { ...back, step: "proceed" }), ...extra, cb(origin, "Start over", { ...back, step: "cat" })],
      external_message_callback: emc(origin, { ...back, step: "lead" }),
    },
  });
}
// A button tap can reach us as plain text instead of as the button's own
// callback: while a typed reply is being waited for (an offer, the AI
// listening), Messenger hands the tapped caption over as that reply. So a
// message that is exactly a button's caption does what the button does.
function tapStep(t: string, atOffer: boolean): "proceed" | "cat" | "menu" | "unlocked" | null {
  if (atOffer && /^(proceed|continuar)$/i.test(t)) return "proceed";
  if (atOffer && UNLOCKED_TAP.test(t)) return "unlocked";
  if (/^(start over|empezar de nuevo|full menu|men[uú] completo|get instant quote|cotizar al instante|english|español)$/i.test(t)) return "cat";
  if (/^(iphone|samsung galaxy|ipad|game console|consola|macbook|several devices|varios equipos|something else|otra cosa|pick my \S+|elegir mi \S+)$/i.test(t)) return "menu";
  return null;
}
// If the same tap arrives both ways (its callback and as text), answer once.
const recentTaps = new Map<string, number>();
function tapSeen(key: string): boolean {
  const now = Date.now();
  if (now - (recentTaps.get(key) || 0) < 8000) return true;
  if (recentTaps.size > 2000) recentTaps.clear();
  recentTaps.set(key, now);
  return false;
}
function blockAsk(text: string, external_message_callback: Record<string, unknown>): NextResponse {
  return NextResponse.json({
    version: "v2",
    content: { messages: [{ type: "text", text }], external_message_callback },
  });
}

// ---- next chip step in a model's sequence ----------------------------
// The first question this model still needs answered — "price" when none.
// Skipping what's already known is what lets a typed "iPhone 15 Pro 256"
// land straight on the condition buttons.
function firstMissing(entry: BoardModel, s: Partial<State>): GoStep | "price" {
  for (const st of entry.steps) {
    const v = s[fieldFor(st)];
    if (v == null || v === "") return st;
  }
  return "price";
}

// The question the menu is waiting on, per contact. Its buttons carry the
// answers, but a seller who TYPES the answer ("no se", "256", "verizon")
// lands on the page's Default Reply with nothing attached. A seller who said
// "tengo un 17 promax", was asked the storage and typed "no se" was asked
// what phone she had (2026-12-07). Kept in memory and as a note in the chat
// store, so another server instance can find it.
// `both`: a "Do you have both?" question is open (the two specs it offered).
type Ask = { st: Partial<State>; next: GoStep; at: number; both?: { a: string; b: string } };
const pendingAsk = new Map<string, Ask>();
function noteAsk(psid: string, st: Partial<State>, next: GoStep, both?: Ask["both"]) {
  if (!psid) return;
  if (pendingAsk.size > 2000) pendingAsk.clear();
  const ask: Ask = { st: carry({ step: "", ...st } as State), next, at: Date.now(), ...(both ? { both } : {}) };
  pendingAsk.set(psid, ask);
  void appendChatMsg(`fbm-${psid}`, "note", `ASK: ${JSON.stringify({ st: ask.st, next, ...(both ? { both } : {}) })}`).catch(() => {});
}
function clearAsk(psid: string) {
  if (!psid) return;
  if (pendingAsk.delete(psid)) void appendChatMsg(`fbm-${psid}`, "note", "ASK: -").catch(() => {});
}
async function askFor(psid: string): Promise<Ask | null> {
  const m = pendingAsk.get(psid);
  if (m) return Date.now() - m.at < 3600_000 ? m : null;
  try {
    const since = Date.now() - 3600_000;
    const st = await readChat(`fbm-${psid}`, since, 30, 30);
    const last = st.msgs.filter((x) => x.role === "note" && x.ts > since && (x.text.startsWith("ASK: ") || x.text.startsWith("quote shown:") || x.text.startsWith("LOCKED:"))).pop();
    if (!last || !last.text.startsWith("ASK: {")) return null;
    const j = JSON.parse(last.text.slice(5)) as { st: Partial<State>; next: GoStep; both?: Ask["both"] };
    return j?.st?.model && j.next ? { st: j.st, next: j.next, at: last.ts, ...(j.both ? { both: j.both } : {}) } : null;
  } catch { return null; }
}
// One question of the menu, with its buttons. `who` (when known) rides along
// on the buttons so the next question is remembered too.
// The seller already said it's locked to a carrier ("it's lock to a carrier",
// "Locked" typed when asked the storage): the carrier question asks which
// one, with no Unlocked button (2026-12-21, two chats). Kept until a price
// is shown, so the question asked again still asks which carrier.
const lockedSaid = new Map<string, number>();
function markLocked(psid: string) {
  if (!psid) return;
  if (lockedSaid.size > 2000) lockedSaid.clear();
  lockedSaid.set(psid, Date.now());
}
function askBlock(origin: string, entry: BoardModel, st: Partial<State>, next: GoStep, who: string, lead = "", opt: { prompt?: string; omit?: string[]; add?: { after: string; key: string; label: string } } = {}): NextResponse {
  if (next === "carrier" && who && !opt.prompt && Date.now() - (lockedSaid.get(who) || 0) < 3600_000 && stepOptions(entry, "carrier").some((o) => o.key === "att")) {
    opt = { ...opt, prompt: "Which carrier is it locked to?", omit: [...(opt.omit || []), "unlocked"] };
  }
  const field = fieldFor(next);
  const options = stepOptions(entry, next).filter((o) => !opt.omit?.includes(o.key));
  if (opt.add) options.splice(options.findIndex((o) => o.key === opt.add!.after) + 1, 0, { key: opt.add.key, label: opt.add.label });
  const qrs = options.slice(0, 10).map((o) => {
    const filled = { ...st, step: "", [field]: o.key } as State;
    return cb(origin, o.label, { ...carry(filled), step: firstMissing(entry, filled), ...(who ? { id: who } : {}) });
  });
  qrs.push(restart(origin));
  if (who) noteAsk(who, st, next);
  return block(`${lead}${opt.prompt || stepPrompt(next)}`, qrs);
}
// "Is it locked to a carrier?" answered with a plain yes or no. "Yes" went to
// the AI, which asked again whether it was unlocked (2026-12-15).
const LOCKED_YES = /^\s*(?:yes|yeah|yea|yep|yup|ya|si|sí|correct|it\s+is|it['’]?s\s+locked|yes,?\s+(?:it['’]?s\s+|it\s+is\s+)?(?:carrier\s+)?locked|(?:carrier\s+)?locked|locked\s+(?:by|to)\s+(?:the\s+|a\s+)?carrier|bloqueado|s[ií],?\s+(?:est[aá]\s+)?bloqueado|est[aá]\s+bloqueado)\s*[.!]*\s*$/i;
const ICLOUD_LOCK = /(?:i\s?cloud\s*(?:lock|bloque)|passcode\s*lock\w*|locked\s+out\s+of\b|can['’]?t\s+(?:seem\s+to\s+)?get\s+(?:in|into)\s+(?:it|the\s+phone|my\s+phone)\b|(?:lock\w*|bloquead\w*)\s+(?:to|by|on|en|a|por|con)\s+(?:the\s+|my\s+|an?\s+|su\s+|mi\s+|la\s+)?(?:i\s?cloud|apple\s*id|cuenta)|activation\s*lock|forg[oe]t\w*\s+(?:the\s+|my\s+|his\s+|her\s+)?(?:apple\s*(?:id\s+)?|i\s?cloud\s+)?pas+\w*|(?:apple|i\s?cloud)\s*(?:id\s+)?pas+word|olvid\w*\s+(?:la\s+|mi\s+)?contrase[ñn]a|contrase[ñn]a\s+de\s+(?:apple|icloud))/i;
// "Can't erase the content." at the condition question (2026-12-27): the seller
// thought they had to wipe the phone first, the AI was down (no credit) and the
// generic backup reply left them stuck. They don't have to: we wipe it together
// at the meetup, and all they need is the password of the account on it.
const ERASE_SAID = /\b(?:can['’]?t|cannot|cant|couldn['’]?t|unable\s+to|won['’]?t\s+let\s+me|how\s+(?:do|can|to)\s+(?:i\s+)?|do\s+i\s+(?:need|have)\s+to\s+|should\s+i\s+|need\s+to\s+|have\s+to\s+|no\s+puedo\s+|c[oó]mo\s+(?:lo\s+|la\s+)?|tengo\s+que\s+|debo\s+)\s*(?:factory\s+)?(?:erase|wipe|reset|restore|format|delete\s+(?:all|everything|my\s+(?:stuff|data|content|info|pictures|photos))|borrar|restablecer|resetear|formatear|restaurar)|\bfactory\s+reset|\b(?:erase|wipe|reset|borrar|restablecer)\s+(?:all\s+)?(?:content|contents|data|everything|the\s+phone|my\s+phone|it|todo|el\s+contenido|los\s+datos)\b/i;
const ERASE_DONE = /\balready\b|\bya\s+(?:lo|la)\b/i;
function eraseHelp(e: BoardModel): string {
  const name = `${e.line} ${e.label}`;
  const tail = /galaxy|samsung|pixel/i.test(name) ? "Just have your Google account password handy so the account lock can come off."
    : e.cat === "console" ? "Just have your account password handy to sign out."
    : "Just have your Apple ID password handy so Find My can come off.";
  return `No need to erase it yourself — we wipe it together when we meet. ${tail}`;
}
// "I can't look it up cause my screen is broken", said when asked the storage
// (2026-12-26): the phone is damaged, and a damaged phone gets no number here
// (not-sure.ts), so the storage no longer matters. The question was asked again.
const DAMAGE_SAID = /\b(?:screen|display|pantalla|glass|back\s+glass|vidrio)\s+(?:is\s+|está\s+|esta\s+|all\s+|totally\s+|completely\s+)?(?:broken|cracked|shattered|busted|smashed|black|dead|rot[oa]|quebrad[oa]|estrellad[oa]|partid[oa])|\b(?:broken|cracked|shattered|busted|smashed)\s+(?:screen|display|glass|back|pantalla)|\bwon['’]?t\s+(?:turn|power|come)\s+on|\b(?:doesn['’]?t|does\s+not|dont|don['’]?t)\s+(?:turn|power)\s+on|\bno\s+(?:prende|enciende)|\bwater\s+damage/i;
const LOCKED_NO = /^\s*(?:no|nope|nah|no,?\s+it['’]?s\s+not|it['’]?s\s+not|no\s+est[aá]\s+bloqueado|no\s+lo\s+est[aá])\s*[.!]*\s*$/i;
const UNSURE = /(?:^|[^a-záéíóúñ])(no\s*s[eé]|no\s+lo\s+s[eé]|no\s+estoy\s+segur[oa]|ni\s+idea|no\s+tengo\s+idea|not\s+(too\s+|really\s+|100%\s+)?sure|unsure|no\s+idea|no\s+clue|idk|dunno|i\s*(do\s*not|don['’]?t|dont)\s+(really\s+)?know|can['’]?t\s+tell|(?:do\s*not|don['’]?t|dont|can['’]?t|cant)\s+remember|no\s+(?:me\s+)?acuerdo|no\s+recuerdo)(?![a-záéíóúñ])/i;
// Unsure about WHICH device it is (not about selling, the price, or one spec).
const WHICH_DEVICE = /\b(model|modelo|device|equipo|which\s+(one|iphone|phone|ipad|samsung|galaxy)|what\s+(i\s+have|it\s+is|phone|device|iphone|ipad|model|kind|type|one)|cu[aá]l(\s+es)?|qu[eé]\s+(modelo|iphone|tel[eé]fono|celular|equipo|tengo|es))\b/i;
const ASK_HELP: Partial<Record<GoStep, string>> = {
  condition: "No problem. Good is normal light wear, Fair is scratches or dents, Broken is cracked or not working right. Tap the closest one.",
};
// Where the storage is shown, for THIS device. A seller with a Galaxy S23 was
// sent to an iPhone's Settings > General > About, and then asked for the IMEI
// he had already sent (2026-12-15).
function storageHelp(e: BoardModel, sentImei: boolean): string {
  const name = `${e.line} ${e.label}`;
  const where = /galaxy|samsung/i.test(name) ? "Open Settings > Device care > Storage and look at the total, like 256 GB, then tap it below."
    : /pixel/i.test(name) ? "Open Settings > Storage and look at the total, like 128 GB, then tap it below."
    : e.cat === "macbook" ? "Click the Apple menu > About This Mac and look at Storage, then tap it below."
    : e.cat === "console" ? "Tap the closest one below."
    : "Open Settings > General > About and look at Capacity, then tap it below.";
  return `${sentImei ? "Our IMEI check didn't show the storage." : "No problem."} ${where}${sentImei || e.cat === "console" ? "" : " Or dial *#06# and send us the IMEI, and we'll look it up."}`;
}
// "Please look it up" / "you check it": the seller wants us to read the IMEI.
const LOOK_IT_UP = /\b(look\s*(?:it|that|them)?\s*up|check\s+(?:it|that|the\s+imei)|run\s+(?:it|that|the\s+imei)|you\s+(?:tell\s+me|check|look)|b[uú]scal[oa]|rev[ií]sal[oa]|ch[eé]cal[oa])\b/i;

const BARE_NEW = /^\s*(?:it'?s\s+|its\s+|it\s+is\s+|is\s+|est[aá]\s+|es\s+)?(?:brand\s+)?(?:new|nuev[oa])\s*[.!]*\s*$/i;
// "New" needs one more answer, and a new phone out of its box that was never
// used is its own case (open-box.ts): the old question sent it to Like New,
// the price of a used phone (2026-12-20).
const NEW_ASK = "Is it sealed in the box, opened but never used, or used?";
const NEVER_USED_BTN = { after: "sealed", key: OPEN_BOX, label: "Opened, never used" };
const USED_ONLY = /^\s*(?:it'?s\s+|its\s+|it\s+is\s+|es\s+|est[aá]\s+|ya\s+)?(?:used|usad[oa])\s*[.!]*\s*$/i;
const COLOR_ONLY = /^\s*(?:bur|burg|burgundy|black|white|silver|gold|blue|deep\s+blue|orange|cosmic\s+orange|natural|desert|titanium|natural\s+titanium|desert\s+titanium|space\s+(?:gray|grey|black)|gr[ae]y|pink|green|purple|red|yellow|teal|ultramarine|lavender|sage|mist\s+blue|sky\s+blue|light\s+gold|cloud\s+white|midnight|starlight|graphite|sierra\s+blue|negro|blanco|plata|plateado|dorado|azul|rosa|verde|morado|rojo|gris)(?:\s+(?:color|colou?r|titanium))?\s*[.!]*\s*$/i;

// What a typed message answers, if it answers the waiting question.
function answerTo(entry: BoardModel, ask: Ask, text: string): string {
  const opts = stepOptions(entry, ask.next);
  const t = text.trim().toLowerCase();
  const byLabel = opts.find((o) => o.label.toLowerCase() === t || esCaption(o.label).toLowerCase() === t);
  if (byLabel) return byLabel.key;
  const parsed = parseLine(`${entry.label} ${text}`);
  const v = parsed.model === entry.id ? (parsed as Record<string, unknown>)[fieldFor(ask.next)] : undefined;
  if (typeof v === "string" && opts.some((o) => o.key === v)) return v;
  // "It's clean", "No crack at all" at the condition question: Good, never
  // Broken (a seller who wrote "No crack at all" was priced as cracked, 2026-12-12).
  if (ask.next === "condition" && saysClean(text) && opts.some((o) => o.key === "good")) return "good";
  if (UNSURE.test(text.trim()) && !WHICH_DEVICE.test(text) && opts.some((o) => o.key === "unknown")) return "unknown";
  return "";
}

function repeatsAnswer(entry: BoardModel, ask: Ask, text: string): boolean {
  const parsed = parseLine(`${entry.label} ${text}`) as Record<string, unknown>;
  if (parsed.model !== entry.id) return false;
  const st = ask.st as Record<string, unknown>;
  let same = 0;
  for (const s of entry.steps as GoStep[]) {
    const f = fieldFor(s), v = parsed[f];
    if (typeof v !== "string" || !v) continue;
    if (s === ask.next || st[f] !== v) return false;
    same++;
  }
  return same > 0;
}
function otherAnswers(entry: BoardModel, ask: Ask, text: string): State | null {
  const parsed = parseLine(`${entry.label} ${text}`) as Record<string, unknown>;
  if (parsed.model !== entry.id) return null;
  const filled = { ...ask.st, step: "" } as Record<string, unknown>;
  let n = 0;
  for (const st of entry.steps as GoStep[]) {
    if (st === ask.next) continue;
    const f = fieldFor(st), v = parsed[f];
    if (!filled[f] && typeof v === "string" && stepOptions(entry, st).some((o) => o.key === v)) { filled[f] = v; n++; }
  }
  return n ? (filled as State) : null;
}

// Not sure what they have at all ("no se que modelo es", "not sure which
// iPhone"): the IMEI tells us, so ask for it instead of asking again.
const IMEI_ASK = "No problem. Dial *#06# on the phone and send us the IMEI. We'll tell you exactly what it is.\n\nNo IMEI (MacBook, Wi-Fi iPad)? Send the serial number instead.";
function unsureOfDevice(text: string): boolean {
  const t = text.trim();
  if (!UNSURE.test(t) || t.split(/\s+/).length > 20) return false;
  return t.split(/\s+/).length <= 4 || WHICH_DEVICE.test(t) || /\b(storage|gb|size|capacity|almacenamiento|capacidad|memoria)\b/i.test(t);
}
// A second, different model named while the first is still being asked about
// ("17 pro max", then "15 pro max"): ask whether it's both, never switch
// silently. The seller was left guessing which phone the bot meant (2026-12-08).
function bothBlock(origin: string, ask: Ask, a: BoardModel, it: ParsedItem, b: BoardModel, who: string): NextResponse {
  const stB = { step: "", model: it.model, storage: it.storage, condition: it.condition, carrier: it.carrier, opt: it.opt } as State;
  const stA = { step: "", ...ask.st } as State;
  const short = (m: BoardModel) => m.label.replace(/^(iPhone|Samsung Galaxy|Galaxy)\s+/i, "");
  const only = (m: BoardModel, st: State) => cb(origin, `Only ${short(m)}`, { ...carry(st), step: firstMissing(m, st), id: who });
  // Remembered, so a typed answer ("no, just the 16", "yes both") is understood:
  // the same question was asked four times in a row (2026-12-14).
  noteAsk(who, ask.st, ask.next, { a: specOf(stA), b: specOf(stB) });
  return block(`Do you have both, the ${a.label} and the ${b.label}?`, [
    cb(origin, "Both", { step: "both", a: specOf(stA), b: specOf(stB), id: who }),
    only(b, stB), only(a, stA), restart(origin),
  ]);
}

function itemOfSpec(sp: string): ParsedItem {
  const [model, storage, condition, carrier, opt] = String(sp || "").split("~");
  return { qty: 1, raw: "", model, storage: storage || undefined, condition: condition || undefined, carrier: carrier || undefined, opt: opt || undefined };
}
// A typed answer to "Do you have both, the A and the B?": "both" / "yes",
// "a" or "b" (one of them named, or "no, just the 16"), or null (not an answer).
function bothPick(text: string, both: { a: string; b: string }): "both" | "a" | "b" | null {
  const a = both.a.split("~")[0], b = both.b.split("~")[0];
  const named = new Set(parseTyped(text).filter((i) => i.model).map((i) => i.model!));
  const only = /\b(only|just|solo|nada\s+m[aá]s|no|nope|nah)\b/i.test(text);
  if (named.has(a) && named.has(b)) return only ? null : "both";
  if (named.has(b) && !named.has(a)) return "b";
  if (named.has(a) && !named.has(b)) return "a";
  if (named.size) return null;
  if (/\b(both|all|yes|yeah|yep|yup|ambos|los\s+dos|las\s+dos|s[ií]|i\s+do)\b/i.test(text) && !only) return "both";
  // "No" / "just one": the one named last is the one they meant ("actually it's a 16").
  if (/^\s*(no|nope|nah|just\s+one|only\s+one|solo\s+uno|solo\s+una)\b/i.test(text)) return "b";
  return null;
}

// ---- an IMEI typed into the chat: look it up and carry on with the menu ----
// The lookup names the model and the storage, so a seller who is not sure
// what they have only has to answer condition and carrier. Nothing about
// locks, Find My or the blacklist is ever said to the seller: those go to the
// owner's notes. The carrier is still asked, not taken from the lookup.
const imeiSeen = new Map<string, string>();
const IMEI_WAIT_MS = 5_500; // ManyChat gives a dynamic block about 10 s
// What each IMEI came back as. Sickw refuses the same IMEI twice inside two
// minutes ("Duplicate Order"), and its lock calls can run 25 s, so the model
// is kept the moment the first call names it — here and as a note in the chat.
const imeiModel = new Map<string, string>();
// The storage, which comes with the slower brand calls (Samsung's "Storage:
// 256 GB" arrives seconds after the model). Kept so "idk" at the storage
// question is answered from it, never with "send us the IMEI" again.
const imeiCap = new Map<string, string>();
const imeiSim = new Map<string, string>();
const imeiRunning = new Map<string, Promise<unknown>>();
const CAP_RE = /^\d+(?:\.\d+)?\s?(?:GB|TB)$/i;
// 15 digits, written any way the phone shows them ("35 655262 134883 8"),
// with or without words around them ("here's the imei …", "… look it up").
function imeiIn(text: string): string {
  const m = String(text).match(/(?:^|[^\d])((?:\d[\s\-./]?){14}\d)(?!\d)/);
  return m ? m[1].replace(/\D/g, "") : "";
}
async function knownImeiModel(psid: string, imei: string): Promise<string> {
  const mem = imeiModel.get(imei);
  if (mem) return mem;
  try {
    const st = await readChat(sidOf(psid), Date.now() - 14 * 86_400_000, 60, 60);
    const hit = st.msgs.filter((x) => x.role === "note" && x.text.startsWith(`IMEI: ${imei} → `) && !/lookup error|not looked up|fails checksum|unknown model/.test(x.text)).pop();
    const model = hit ? hit.text.slice(`IMEI: ${imei} → `.length).split(" · ")[0].trim() : "";
    if (model) imeiModel.set(imei, model);
    return model;
  } catch { return ""; }
}
async function knownImeiCap(psid: string, imei: string): Promise<string> {
  const mem = imeiCap.get(imei);
  if (mem) return mem;
  try {
    const st = await readChat(sidOf(psid), Date.now() - 14 * 86_400_000, 60, 60);
    for (const x of st.msgs.filter((m) => m.role === "note" && m.text.startsWith(`IMEI: ${imei} → `)).reverse()) {
      const cap = x.text.slice(`IMEI: ${imei} → `.length).split(" · ").map((s) => s.trim()).find((s) => CAP_RE.test(s));
      if (cap) { imeiCap.set(imei, cap); return cap; }
    }
  } catch { /* no store: nothing known */ }
  return "";
}
async function knownImeiSim(psid: string, imei: string): Promise<string> {
  const mem = imeiSim.get(imei);
  if (mem) return mem;
  try {
    const st = await readChat(sidOf(psid), Date.now() - 14 * 86_400_000, 60, 60);
    for (const x of st.msgs.filter((m) => m.role === "note" && m.text.startsWith(`IMEI: ${imei} → `)).reverse()) {
      const sim = x.text.slice(`IMEI: ${imei} → `.length).split(" · ").map((s) => s.trim()).find((s) => /^SIM /.test(s));
      if (sim) { imeiSim.set(imei, sim.slice(4)); return sim.slice(4); }
    }
  } catch { /* no store: nothing known */ }
  return "";
}
// The seller's IMEI for THIS device reads unlocked: the carrier question is
// not asked. A seller whose IMEI came back "256GB, unlocked" was still asked
// "Is it locked to a carrier?" (2026-12-15).
async function skipKnownCarrier(psid: string, entry: BoardModel, st: State): Promise<State> {
  if (!psid || firstMissing(entry, st) !== "carrier" || !stepOptions(entry, "carrier").some((o) => o.key === "unlocked")) return st;
  const imei = await lastImei(psid);
  if (!imei) return st;
  const model = imeiModel.get(imei) || await knownImeiModel(psid, imei);
  if (!model || readImeiModel(model, "").entry?.id !== entry.id) return st;
  return /^unlocked\b/i.test((await knownImeiSim(psid, imei)).trim()) ? { ...st, carrier: "unlocked" } : st;
}
// The IMEI this seller sent most recently (this instance, or the chat's notes).
async function lastImei(psid: string): Promise<string> {
  const mem = imeiSeen.get(psid);
  if (mem) return mem;
  try {
    const st = await readChat(sidOf(psid), Date.now() - 14 * 86_400_000, 60, 60);
    const hit = st.msgs.filter((m) => m.role === "note" && /^IMEI: \d{15} → /.test(m.text)).pop();
    return hit ? hit.text.slice(6, 21) : "";
  } catch { return ""; }
}
// A model name plus the storage the lookup found, read as one device.
function readImeiModel(model: string, cap: string) {
  const parsed = parseLine(cap && !/\d\s?(?:gb|tb)\b/i.test(model) ? `${model} ${cap}` : model);
  const entry = parsed.model ? BOARD_BY_ID.get(parsed.model) : undefined;
  const storage = entry && parsed.storage && stepOptions(entry, "storage").some((o) => o.key === parsed.storage) ? parsed.storage : undefined;
  return { entry, storage };
}
// The storage of `entry` from the seller's IMEI, if they sent one for THIS
// device. A lookup still running gets a few seconds to finish.
async function imeiStorage(psid: string, entry: BoardModel): Promise<{ key: string; sent: boolean }> {
  const imei = psid ? await lastImei(psid) : "";
  if (!imei) return { key: "", sent: false };
  const model = imeiModel.get(imei) || await knownImeiModel(psid, imei);
  if (!model || readImeiModel(model, "").entry?.id !== entry.id) return { key: "", sent: false };
  const running = imeiRunning.get(imei);
  if (running && !imeiCap.has(imei)) await Promise.race([running, new Promise((r) => setTimeout(r, 4_000))]);
  const got = readImeiModel(model, await knownImeiCap(psid, imei));
  return { key: got.storage || "", sent: true };
}
// The menu's next step for a device the lookup named.
async function imeiAnswer(origin: string, psid: string, imei: string, model: string, capText = "", saveOnly = ""): Promise<NextResponse | null> {
  const { entry, storage } = readImeiModel(model, capText);
  // saveOnly: sent at the number ask, so only the save for that phone answers.
  if (saveOnly && entry?.id !== saveOnly) return null;
  if (!entry) {
    noteOffer(psid, `IMEI ${imei} was looked up: it is a ${model}. It is not in the instant menu, so the team prices it. Tell them what it is in one short line and ask for their number. Do not call check_imei again.`);
    return null;
  }
  // The IMEI of a phone they were offered a locked price for: unlocked is
  // the unlocked offer, locked keeps the offer they had (owner 2026-12-18:
  // "if they're locked, the offer's pretty locked in").
  const prior = psid ? await lockedOfferFor(psid, entry.id) : null;
  if (!prior && saveOnly) return null;
  if (prior) {
    let sim = (await knownImeiSim(psid, imei)).trim();
    // The lock status comes with the slower lookup calls: a short wait, then
    // the "Show the result" button (ManyChat gives a block about 10 s).
    const running = imeiRunning.get(imei);
    if (!sim && running) {
      await Promise.race([running, new Promise((r) => setTimeout(r, 1_500))]);
      sim = (await knownImeiSim(psid, imei)).trim();
      if (!sim && imeiRunning.has(imei)) return imeiWaitBlock(origin, psid, imei, 0);
    }
    const was = { ...prior, storage: storage || prior.storage, id: psid } as State;
    clearAsk(psid);
    if (/^unlocked\b/i.test(sim)) return priceBlock(origin, { ...was, carrier: "unlocked" }, { lead: "Good news: that IMEI shows it's unlocked.\n\n" });
    if (/^locked\b/i.test(sim)) {
      const to = was.carrier && !["unknown", "other"].includes(String(was.carrier)) ? ` to ${CARRIER_LABEL[String(was.carrier)]}` : "";
      return priceBlock(origin, was, { lead: `That IMEI shows it's still locked${to}, so this is our best price on it.\n\n`, noUnlocked: true });
    }
    return priceBlock(origin, was, { lead: "Thanks. I couldn't read the lock status from that IMEI.\n\n" });
  }
  const st = { step: "", model: entry.id, storage } as State;
  const cap = st.storage ? ` ${STORAGE_DISPLAY[st.storage] || st.storage}` : "";
  // The seller named another device first (an "iPhone 16" whose IMEI is a
  // Galaxy S23, 2026-12-15): say so, so they can tell us which one they sell.
  const prev = psid ? await askFor(psid) : null;
  const was = prev?.st.model && prev.st.model !== entry.id ? BOARD_BY_ID.get(String(prev.st.model)) : undefined;
  const lead = was ? `That IMEI is ${/^[aeiou]/i.test(entry.label) ? "an" : "a"} ${entry.label}${cap}, not the ${was.label}.\n\n` : `Got it: ${entry.label}${cap}.\n\n`;
  const next = firstMissing(entry, st);
  if (next === "price") { clearAsk(psid); return priceBlock(origin, { ...st, id: psid } as State); }
  return askBlock(origin, entry, st, next, psid, lead);
}
const imeiWaitBlock = (origin: string, psid: string, imei: string, tries: number) =>
  block(tries ? "Still looking it up. One more moment." : "Looking up that IMEI. One moment.", [cb(origin, "Show the result", { step: "imei_wait", id: psid, imei, tries: String(tries + 1) })]);
async function imeiTurn(origin: string, psid: string, text: string, saveOnly = ""): Promise<NextResponse | null> {
  const imei = imeiIn(text);
  if (!imei || !psid) return null;
  // The seller's line is kept (2026-12-14): the console showed the lookup's
  // note with no message before it, so nobody could see the IMEI was sent.
  void appendChatMsg(sidOf(psid), "user", text.slice(0, 200)).catch(() => {});
  if (!luhnValid(imei)) return sayAndListen(origin, "That IMEI looks off by a digit. Please check it (dial *#06#) and send it again.");
  if (imeiSeen.size > 2000) imeiSeen.clear();
  imeiSeen.set(psid, imei);
  // Already looked up (this chat, or a moment ago): answer from that.
  const known = await knownImeiModel(psid, imei);
  if (known) return imeiAnswer(origin, psid, imei, known, await knownImeiCap(psid, imei), saveOnly);
  if (imeiRunning.has(imei)) return imeiWaitBlock(origin, psid, imei, 0);
  if (!rateLimit(`mcf-imei:${psid}`, 4, 10 * 60_000).ok || !rateLimit("mcf-imei:global", 30, 10 * 60_000).ok) return null;
  let named: (m: string) => void = () => {};
  const first = new Promise<string>((r) => { named = r; });
  const fn = (globalThis as { __tccImeiLookup?: typeof lookupImei }).__tccImeiLookup || lookupImei;
  const run = fn(imei, (model) => {
    if (imeiModel.size > 2000) imeiModel.clear();
    imeiModel.set(imei, model);
    void appendChatMsg(sidOf(psid), "note", `IMEI: ${imei} → ${model}`).catch(() => {});
    named(model);
  }).then(async (lk) => {
    if (lk?.capacity && CAP_RE.test(lk.capacity.trim())) { if (imeiCap.size > 2000) imeiCap.clear(); imeiCap.set(imei, lk.capacity.trim()); }
    if (lk?.simLock) { if (imeiSim.size > 2000) imeiSim.clear(); imeiSim.set(imei, lk.simLock.trim()); }
    if (lk?.ownerNote) await appendChatMsg(sidOf(psid), "note", lk.ownerNote).catch(() => {});
    if (lk?.ok && lk.model && !imeiModel.has(imei)) imeiModel.set(imei, lk.model);
    named(lk?.ok && lk.model ? lk.model : "");
  }).catch((e) => { console.error("[manychat/flow] imei lookup threw:", e); named(""); })
    .finally(() => { imeiRunning.delete(imei); });
  imeiRunning.set(imei, run);
  try { after(() => run); } catch { /* outside a request: it still runs */ }
  const t0 = Date.now();
  const got = await Promise.race([first, new Promise<null>((r) => setTimeout(() => r(null), IMEI_WAIT_MS))]);
  if (got === null) return imeiWaitBlock(origin, psid, imei, 0);
  if (!got) return null;
  // The model came from the fast call; the storage comes with the slower
  // ones. Use what is left of the wait for it.
  const left = IMEI_WAIT_MS - (Date.now() - t0);
  if (!imeiCap.has(imei) && !/\d\s?(?:gb|tb)\b/i.test(got) && left > 200) await Promise.race([run, new Promise((r) => setTimeout(r, left))]);
  return imeiAnswer(origin, psid, imei, imeiModel.get(imei) || got, imeiCap.get(imei) || "", saveOnly);
}

const TYPE_HINT =
  "Type your device in one message, like:\n\niPhone 15 Pro 256 good unlocked\n\nSeveral? One per line.";

function money(n: number): string { return `$${n.toLocaleString("en-US")}`; }
function specOf(i: { model?: string; storage?: string; condition?: string; carrier?: string; opt?: string; processor?: string; memory?: string; extras?: string }): string {
  return [i.model, i.storage, i.condition, i.carrier, i.opt, i.processor, i.memory, i.extras].map((x) => x || "").join("~");
}

// A seller who picked a locked carrier (or "not sure") also sees what the same
// phone pays unlocked, with a button to switch: a paid-off phone is often
// unlocked and its owner just named the carrier they use (2026-12-11).
const UNLOCKED_CAPTION = "It's unlocked";
// The offer for what the wizard holds. A new open-box device is not in the
// price engine: its rule lives in open-box.ts.
type Specish = { model?: string; storage?: string; condition?: string; carrier?: string; opt?: string; processor?: string; memory?: string; extras?: string };
async function quoteState(s: Specish): Promise<number | null> {
  if (s.condition === OPEN_BOX) return (await openBoxQuote(s)).offer;
  // Not sure (not-sure.ts): a cracked or broken device gets no number here.
  if (pricedByHand(s.condition)) return null;
  const res = resolveGoSpec({
    model: s.model, storage: s.storage, condition: s.condition, carrier: s.carrier,
    opt: s.opt, processor: s.processor, memory: s.memory, extras: s.extras,
  });
  return res.ok ? await goQuote(res.spec) : null;
}
const UNLOCKED_TAP = /^(it'?s unlocked|its unlocked|est[aá] desbloqueado)[.!]?$/i;
// The offer in the owner's voice (2026-12-19: "stop being generic with offers
// … say things like I can offer 225 for your device and let them know a
// human will check it soon … keep it short and stop asking a million
// questions at once"). An offer carries no question: every extra line is a
// statement with a button.
// Owner, 2026-12-24: the first number in a chat says it is an automated
// estimate a real person reviews, higher or lower (estimate-line.ts), once.
// Nothing calls it locked any more, so the button line is plain.
const OFFER_TAIL = "Tap Proceed to move forward.";
const OFFER_TAIL_LOT = OFFER_TAIL;
// Said once a chat: this instance's memory, then the chat record's flag,
// which the AI reads too (whichever gives the first number says it).
// Kept on globalThis so the offline checks can start a chat afresh.
const estimateTold: Map<string, number> = ((globalThis as { __tccEstimateTold?: Map<string, number> }).__tccEstimateTold ??= new Map());
async function estimateLine(psid: string): Promise<string> {
  if (estimateOff()) return "";
  if (psid) {
    if (estimateTold.has(psid)) return "";
    try { if ((await readChat(sidOf(psid), 0, 1, 0)).estimated) { estimateTold.set(psid, Date.now()); return ""; } } catch { /* say it */ }
    if (estimateTold.size > 5000) estimateTold.clear();
    estimateTold.set(psid, Date.now());
    void appendChatMsg(sidOf(psid), "ctl", ESTIMATE_CTL).catch(() => {});
  }
  return ESTIMATE_LINE;
}
async function unlockedOffer(s: State, offer: number): Promise<number | null> {
  if (!["att", "verizon", "unknown"].includes(String(s.carrier || ""))) return null;
  const u = await quoteState({ ...s, carrier: "unlocked" });
  return u != null && u > offer ? u : null;
}

// Offers shown per contact, so a second device priced soon after another
// ("I also have a paid off unlocked 17 Pro Max") can be sold together. The
// iPhone Duo she had just been offered was dropped and only the 17 Pro Max
// was locked (2026-12-15). Kept in memory and as a chat note.
const shown = new Map<string, { spec: string; at: number }[]>();
const SHOWN_MS = 3 * 3600_000;
async function shownBefore(psid: string, spec: string): Promise<string> {
  const model = spec.split("~")[0];
  let list = shown.get(psid);
  if (!list) {
    try {
      const st = await readChat(sidOf(psid), Date.now() - SHOWN_MS, 40, 40);
      list = [];
      for (const m of st.msgs) {
        if (m.role !== "note" || !m.text.startsWith("SHOWN: ")) continue;
        const v = m.text.slice(7).trim();
        if (v === "-") list = [];
        else list.push({ spec: v, at: m.ts });
      }
    } catch { list = []; }
  }
  const hit = list.filter((x) => Date.now() - x.at < SHOWN_MS && x.spec.split("~")[0] !== model && BOARD_BY_ID.has(x.spec.split("~")[0])).pop();
  return hit ? hit.spec : "";
}
function rememberShown(psid: string, spec: string) {
  if (shown.size > 2000) shown.clear();
  const list = (shown.get(psid) || []).filter((x) => x.spec !== spec && Date.now() - x.at < SHOWN_MS);
  list.push({ spec, at: Date.now() });
  shown.set(psid, list.slice(-5));
  void appendChatMsg(sidOf(psid), "note", `SHOWN: ${spec}`).catch(() => {});
}
// The last-minute save (owner 2026-12-18): a seller who wants more for a
// locked phone is asked for its IMEI, because a lot of "Verizon" phones are
// really unlocked. This is the newest offer the contact saw for `model`
// (the wizard's, or the AI's "quote shown" note) when it was priced at a
// locked carrier, so the IMEI they send can re-price it.
const LOCKED_CARRIERS = new Set(["att", "verizon", "tmobile", "other", "unknown"]);
async function lockedOfferFor(psid: string, model: string): Promise<State | null> {
  const seen: (ParsedItem & { at: number })[] = (shown.get(psid) || []).map((x) => ({ ...itemOfSpec(x.spec), at: x.at }));
  try {
    const st = await readChat(sidOf(psid), Date.now() - SHOWN_MS, 40, 40);
    for (const m of st.msgs) {
      if (m.role !== "note") continue;
      if (m.text.startsWith("SHOWN: ") && m.text.slice(7).trim() !== "-") seen.push({ ...itemOfSpec(m.text.slice(7).trim()), at: m.ts });
      const q = m.text.match(/^quote shown:\s*(.+?)\s*→\s*\$\d+/);
      if (q) { const p = parseLine(q[1]); if (p.model) seen.push({ ...p, at: m.ts }); }
    }
  } catch { /* no store: this instance's memory only */ }
  const hit = seen.filter((x) => x.model === model && Date.now() - x.at < SHOWN_MS).sort((a, b) => a.at - b.at).pop();
  if (!hit || !hit.condition || !LOCKED_CARRIERS.has(String(hit.carrier || ""))) return null;
  return { step: "", model: hit.model, storage: hit.storage, condition: hit.condition, carrier: hit.carrier, opt: hit.opt } as State;
}
function forgetShown(psid: string) {
  shown.delete(psid);
  void appendChatMsg(sidOf(psid), "note", "SHOWN: -").catch(() => {});
}

async function priceBlock(origin: string, s: State, opts: { lead?: string; noUnlocked?: boolean } = {}): Promise<NextResponse> {
  const entry = BOARD_BY_ID.get(String(s.model || ""));
  const offer = await quoteState(s);
  const encoded = specOf(s);
  const chips = [
    s.storage && (STORAGE_DISPLAY[s.storage] || s.storage),
    s.condition && CONDITION_LABEL[s.condition],
    s.carrier && CARRIER_LABEL[s.carrier],
  ].filter(Boolean).join(" · ");
  const label = entry?.label || "device";
  const ask = emc(origin, { step: "lead", spec: encoded, offer: offer ?? "" });
  const unl = offer != null && !opts.noUnlocked ? await unlockedOffer(s, offer) : null;
  const who = psidOf(s.id);
  if (who) lockedSaid.delete(who);
  const unlBtn = unl != null ? [cb(origin, UNLOCKED_CAPTION, { ...carry({ ...s, step: "" }), carrier: "unlocked", step: "price", est: "1", ...(who ? { id: who } : {}) })] : [];
  const prev = who && offer != null ? await shownBefore(who, encoded) : "";
  const prevLabel = prev ? BOARD_BY_ID.get(prev.split("~")[0])?.label || "" : "";
  const bothLine = prevLabel ? `Tap Both to sell it with the ${prevLabel}.` : "";
  const bothBtn = prevLabel ? [cb(origin, "Both", { step: "both", a: prev, b: encoded, id: who })] : [];
  if (who && offer != null) rememberShown(who, encoded);

  if (offer != null) {
    const unsure = s.carrier === "unknown";
    // The unlocked price rides on the offer line (its button says It's
    // unlocked), so the offer stays under the length he asked for (2026-12-16).
    const unlBit = unl != null ? `, or ${money(unl)} if it's unlocked` : "";
    const extra = [
      s.est === "1" ? "" : await estimateLine(who),
      unsure ? (unl != null ? "Send the IMEI (dial *#06#) and I'll check." : "Send the IMEI (dial *#06#) so I can check the carrier.") : "",
      bothLine,
    ].filter(Boolean);
    return offerBlock(origin,
      `${opts.lead || ""}I can offer ${money(offer)} for your ${label}${chips ? ` (${chips})` : ""}${unlBit}.\n\n${extra.map((l) => `${l}\n`).join("")}${extra.length ? "\n" : ""}${OFFER_TAIL}`,
      { spec: encoded, offer },
      [...unlBtn, ...bothBtn],
    );
  }
  if (s.condition === OPEN_BOX) {
    // A question typed next goes to the AI, which must not put a used price on it.
    if (who) noteOffer(who, `The seller's ${label} is NEW, OPEN BOX (opened, never used). A real person prices it by hand: give no number for it and never price it as Like New. We are waiting on their phone number.`);
    // The owner hears now, once per chat, in case no number follows.
    if (who && rateLimit(`openbox:fbm-${who}`, 1, 3600_000).ok) {
      const ob = await openBoxQuote(s);
      after(() => notifyOwnerSms(`📦 New open-box device needs your price: ${ob.specLine || label}${ob.sealed != null ? ` (sealed price $${ob.sealed})` : ""}. The seller is waiting in Messenger.`).catch(() => false));
    }
    return blockAsk(`It's new and never used, so a real person will price your ${label} to get you the most for it. What's the best number to text you?`, ask);
  }
  if (pricedByHand(s.condition)) {
    // A question typed next goes to the AI, which must not put a number on it.
    if (who) noteOffer(who, notSureNote(label));
    // The owner hears now, once an hour for each device in a chat, in case no
    // number follows. The list's price is his starting point.
    if (who && rateLimit(`notsure:fbm-${who}:${s.model || ""}`, 1, 3600_000).ok) {
      const lp = await listPrice(s);
      after(() => notifyOwnerSms(notSureOwnerText(lp.specLine || label, lp.price)).catch(() => false));
    }
    if (who && entry && (inCat(entry, "iphone") || inCat(entry, "galaxy") || inCat(entry, "ipad"))) {
      if (crackAsk.size > 2000) crackAsk.clear();
      crackAsk.set(who, { spec: encoded, label, at: Date.now() });
      return block(crackAskLine(label), [
        cb(origin, "Front", { step: "crack", spec: encoded, where: "front", id: who }),
        cb(origin, "Back", { step: "crack", spec: encoded, where: "back", id: who }),
        cb(origin, "Both", { step: "crack", spec: encoded, where: "both", id: who }),
      ]);
    }
    return blockAsk(notSureLine(label, true), ask);
  }
  // Owner, 2026-12-23: a hand quote sounds like him ("I'm not too sure on that one").
  return blockAsk(notSureLine(label), ask);
}

// ---- bulk lot: price every line the seller fully described ------------
// One question at a time (owner 2026-12-19): a lot with gaps used to list
// "need storage + condition + carrier" under every device (a seller with six
// iPhones got all of it at once). Now the first gap is asked, once, for the
// devices that have it, and the typed answer fills them all (lotFill).
const LOT_ASK = ["storage", "condition", "carrier", "opt"] as const;
function lotQuestion(field: string, subj: string, one: boolean, disc: boolean): string {
  const is = one ? "is" : "are", Is = one ? "Is" : "Are";
  if (field === "storage") return `What storage ${is} ${subj}?`;
  if (field === "condition") return `What condition ${is} ${subj} in?`;
  if (field === "carrier") return `${Is} ${subj} locked to a carrier?`;
  return disc ? `${Is} ${subj} the disc or digital edition?` : `${Is} ${subj} Wi-Fi only, or Wi-Fi + Cellular?`;
}
function lotAsk(items: ParsedItem[], open: ParsedItem[]): string {
  for (const field of LOT_ASK) {
    const need = open.filter((it) => {
      const entry = BOARD_BY_ID.get(it.model!)!;
      return entry.steps.some((st) => fieldFor(st) === field) && !it[field];
    });
    if (!need.length) continue;
    const units = need.reduce((n, it) => n + it.qty, 0);
    const one = units === 1;
    const subj = need.length === items.length
      ? (one ? "it" : "they")
      : need.map((it) => `the ${it.qty > 1 ? `${it.qty} ` : ""}${BOARD_BY_ID.get(it.model!)!.label}`)
        .join(", ").replace(/, (?=[^,]*$)/, " and ");
    const disc = need.some((it) => BOARD_BY_ID.get(it.model!)!.steps.includes("disc" as GoStep));
    return lotQuestion(field, subj, one, disc);
  }
  return "";
}
async function bulkBlock(origin: string, items: ParsedItem[], who = ""): Promise<NextResponse> {
  const lines: string[] = [];
  const open: ParsedItem[] = [];
  let total = 0, units = 0, unpriced = 0, otherGaps = false;
  for (const it of items) {
    const entry = BOARD_BY_ID.get(it.model!)!;
    units += it.qty;
    const bits = [
      it.storage && (entry.storageLabels?.[it.storage] ?? STORAGE_DISPLAY[it.storage] ?? it.storage),
      it.condition && CONDITION_LABEL[it.condition],
      it.carrier && CARRIER_LABEL[it.carrier],
    ].filter(Boolean).join(" · ");
    const name = `${it.qty > 1 ? `${it.qty}× ` : ""}${entry.label}${bits ? ` (${bits})` : ""}`;
    const missing = entry.steps.filter((st) => { const v = it[fieldFor(st) as keyof ParsedItem]; return v == null || v === ""; });
    let offer: number | null = null;
    if (!missing.length) {
      offer = await quoteState(it);
    }
    if (offer != null) {
      total += offer * it.qty;
      lines.push(`• ${name} — ${money(offer)}${it.qty > 1 ? ` each = ${money(offer * it.qty)}` : ""}`);
    } else {
      unpriced += it.qty;
      const gaps = missing.map(fieldFor).filter((f) => !(LOT_ASK as readonly string[]).includes(f));
      if (missing.length > gaps.length) open.push(it);
      if (gaps.length) otherGaps = true;
      // A gap the lot question will ask about isn't listed; one it can't
      // (a MacBook's chip or RAM) still is.
      lines.push(`• ${name}${gaps.length ? ` — need ${gaps.map((f) => stepWord(String(f))).join(" + ")}` : missing.length ? "" : " — priced by hand"}`);
    }
  }
  const shown = lines.slice(0, 15);
  if (lines.length > shown.length) shown.push(`…and ${lines.length - shown.length} more`);
  const encoded = items.map((it) => `${it.qty}*${specOf(it)}`).join("|");
  const devices = `${units} device${units === 1 ? "" : "s"}`;
  const head = total > 0
    ? `I can offer ${money(total)}${unpriced ? " so far" : ""} for your ${devices}:`
    : `Got it, ${devices}:`;
  const ask = open.length ? lotAsk(items, open) : "";
  const tail = ask
    || (otherGaps
      ? "Type each one on its own line with what's missing (like: iPhone 15 Pro Max 256 good unlocked) and we'll price them now. Or tap Proceed and we'll text you."
      : total > 0 ? OFFER_TAIL_LOT : "Tap Proceed and a real person will text you an offer.");
  // Only on the lot's real offer: a lot still asking a question waits.
  const real = total > 0 && !ask && !otherGaps;
  const est = real ? await estimateLine(who) : "";
  // "I'll take the $440" got "I don't have a record of a $440 quote" from
  // the AI (2026-12-22): it is told about the lot's offer now.
  if (real && who) noteOffer(who, `Offer ${money(total)} for ${devices}: ${lines.map((l) => l.replace(/^• /, "")).join("; ")}. An automated estimate a real person reviews. No phone number given yet.`);
  const imeiAsk = real && items.some((it) => it.carrier === "unknown") ? "Send the IMEI (dial *#06#) so I can check the carrier.\n\n" : "";
  return offerBlock(origin, `${head}\n\n${shown.join("\n")}\n\n${est ? `${est}\n\n` : ""}${imeiAsk}${tail}`, { items: encoded });
}

// =========================================================================
// THE AI CLOSER. Once the wizard has shown a price (or can't place what the
// seller typed), free text goes to the SAME brain as the website chat
// (/api/chat): same engine quotes, same pricing rules, same team hand-off,
// same owner takeover console. Each Messenger contact gets one chat-store
// session ("fbm-<contact id>"), so the conversation has memory and shows up
// in /admin/chats next to the site chats.
//
// ManyChat drops a dynamic block that takes longer than ~10 s, and a model
// turn with a tool call can run past that. So the turn is raced against a
// short clock: on time, the reply goes straight back; late, the seller gets a
// holding line with one button, the turn finishes in the background (its
// reply lands in the chat store) and the button fetches it.
// =========================================================================
const AI_ANSWER_MS = 8_000;
const psidOf = (raw: unknown): string => {
  const v = String(raw ?? "").trim().replace(/^\{([\s\S]*)\}$/, "$1").trim();
  return /^\d{3,20}$/.test(v) ? v : "";
};
const sidOf = (psid: string) => `fbm-${psid}`;
// Keeps the conversation open: whatever the seller types next comes back here.
function listen(origin: string): Record<string, unknown> {
  return emc(origin, { step: "ai" }, "text");
}
function sayAndListen(origin: string, text: string): NextResponse {
  return blockAsk(text.slice(0, 1900), listen(origin));
}
// Shortcut buttons under an AI reply. When the seller's message is about
// selling something, the AI's answer carries buttons into the wizard: tap one
// and the quote comes from the buttons; type instead and Messenger drops the
// buttons and the conversation simply carries on.
const CAT_NOUN: Record<string, string> = { iphone: "iPhone", galaxy: "Galaxy", ipad: "iPad", console: "console", macbook: "MacBook" };
function chipsFor(origin: string, text: string): QR[] {
  const cat = guessCategory(text);
  if (cat) return [cb(origin, `Pick my ${CAT_NOUN[cat]}`, { step: "line", cat }), cb(origin, "Full menu", { step: "cat" })];
  // Word stems, so plurals and endings count too ("watches", "selling", "phones").
  if (/\b(sell|sale|quote|offer|price|worth|how much|buy|trade|take|accept|watch|airpod|pixel|phone|tablet|laptop|device|mac|computer|cash|vend|cotiz|precio|cu[aá]nto|compra|reloj|tel[eé]fono|celular|tableta|oferta|pagan|efectivo|equipo)/i.test(text)) {
    return [cb(origin, "Get instant quote", { step: "cat" })];
  }
  return [];
}
// A short message that names a model and isn't a question ("18 pro max",
// "iphone 15 128 good") is the seller starting a quote: the wizard takes it.
// "How much you offer for", "what would you pay for my": the words before the
// device don't count toward a short line. "How much you offer for iphone 15
// pro 250gb Very good condition no flaws" went to the AI (2026-12-11).
const LEAD_IN = /^\s*(?:(?:hey|hi|hello|yo|ok|okay|so)[\s,!.]+)?(?:how\s+much\s+(?:(?:do|would|will|can|could)\s+)?(?:you|u|y'?all|ya)?\s*(?:guys\s+)?(?:offer|pay|give)?\s*(?:me\s+)?(?:for\s+)?|what\s+(?:do|would|will|can)\s+(?:you|u|y'?all)\s+(?:guys\s+)?(?:offer|pay|give)\s+(?:me\s+)?for\s+)(?:an?\s+|my\s+|the\s+)?/i;
// A price question: "how much", "what do you pay", "do you buy", "cuánto pagan".
const PRICE_Q = /\b(?:how\s+much|price|worth|quote|pay(?:ing)?|offer(?:ing)?|buy(?:ing)?|cu[aá]nto|precio|pagan|ofrecen|compran|cotizan?)\b/i;
function startsQuote(text: string): boolean {
  if (priorQuoteClaim(text)) return false;
  const named = parseTyped(text).filter((i) => i.model);
  if (text.includes("?")) {
    // "I have a 17 pro max new silver how much ?" went to the AI, which was
    // down (2026-12-26). A price question that names one device is the seller
    // starting a quote, and the menu's questions are the answer. Any other
    // question ("is the 17 pro max worth more than the 16?") still goes to the AI.
    // A comparison ("worth more than the 16?") is a question about two phones, not a quote.
    const compares = /\b(more|less|better|worse|than|vs\.?|versus|compared?|difference|instead|or\s+the)\b/i.test(text);
    return named.length === 1 && named[0].qty === 1 && PRICE_Q.test(text) && !compares && (text.match(/\?/g) || []).length === 1 && text.split(/\s+/).length <= 14;
  }
  // One device in a short line, or a list (several lines that name models).
  // The count is of the line that names it: a greeting on the line above
  // ("hey boss, couldn't find our chat") doesn't make it a question.
  return named.length >= 2 || (named.length === 1 && named[0].raw.replace(LEAD_IN, "").split(/\s+/).length <= 12);
}

// A phone number as people type one — 10 digits (with or without +1), 7 local,
// or a 15-digit IMEI — not "seven digits somewhere in the message". A seller
// who wrote "you told me 870 on the 30th, was it not good for 14 days" was
// taken for a phone number and told his price was locked (2026-12-07).
const PHONE_RE = /(?:^|\D)((?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4})(?!\d)|(?:^|\D)(\d{3}[\s.-]?\d{4})(?!\d)/;
function phoneOf(t: unknown): string {
  const m = String(t ?? "").match(PHONE_RE);
  return m ? (m[1] || m[2]) : "";
}
// "storage" -> "storage size", for the "need …" line of a bulk quote.
function stepWord(st: string): string {
  return ({ storage: "storage size", condition: "condition", carrier: "carrier", opt: "which version", processor: "chip", memory: "RAM", extras: "extras" } as Record<string, string>)[st] || st;
}
function hasPhone(t: unknown): boolean {
  return !!phoneOf(t) || /(?:^|\D)\d{15}(?!\d)/.test(String(t ?? "")) || !!imeiIn(String(t ?? ""));
}

// "You told me 870 on the 30th" / "I want 870 like you said": a price the
// seller says we already gave them (the owner quotes by hand too, in chats
// this bot never saw). Returns the amount, or "".
function priorQuoteClaim(t: string): string {
  // Subjects that mean us: "the guy at the mall offered $300" is another
  // buyer's price and used to be honored as ours.
  const said = /\b(you|u|ya?ll|y['’]all|you guys|sonny|the owner|your (guy|team|bot|page))\b[^.?!\n]{0,30}\b(told|said|quoted|offered|promised|gave)\b|\blike (you|u) said\b|\b(me\s+)?(dijiste|ofreciste)\b/i.test(t);
  if (!said) return "";
  const m = t.match(/\$\s?(\d{2,4})\b/) || t.match(/\b(\d{3,4})\b(?!\s*(?:gb|tb|g\b|pro\b|plus\b|max\b))/i);
  return m ? m[1] : "";
}
const claimAlerted = new Map<string, number>();
function alertPriorQuote(psid: string, amount: string, words: string) {
  const key = `${psid}|${amount}`;
  if (Date.now() - (claimAlerted.get(key) || 0) < 3600_000) return;
  if (claimAlerted.size > 2000) claimAlerted.clear();
  claimAlerted.set(key, Date.now());
  const on = offerFor(psid);
  const p = notifyOwnerSms(
    `💬 Messenger: a seller says we already quoted $${amount}. The bot told them it stands inside 14 days and that you'll confirm.\nTheir words: "${cleanSellerText(words).slice(0, 300)}"${on ? `\nOn the table: ${on}` : ""}\nReply in the chat: https://app.manychat.com/fb1156424260895883/chat/${psid}`,
  ).catch((e) => { console.error("[manychat/flow] prior-quote alert threw:", e); return false; });
  try { after(() => p); } catch { void p; }
  void appendChatMsg(sidOf(psid), "note", `HANDOFF: seller says we already quoted $${amount} — owner to confirm. Never deny it.`).catch(() => {});
}
const PRIOR_QUOTE_REPLY = (amount: string) => `Got it. If we quoted you $${amount} in the last 14 days, it stands. The owner will confirm it here shortly.`;

// A seller who says nobody followed up ("Nobody ever texted me about the
// phones and 2 ipads", "Me kede esperando", 2026-12-24). The AI answered
// "one moment while we check", and in Spanish promised the team's text "mañana
// en la mañana" again and again for two weeks. Now the owner is texted at once
// (its own limit, apart from the forwarder's 30 minutes), the words go to the
// team rail, the seller hears it once in his voice, and the chat is handed off
// so the bot stays quiet and forwards what follows.
const NOBODY_FOLLOWED_UP = /\b(?:nobody|no\s*one|noone|no\s*body|nadie)\s+(?:ever\s+|has\s+|had\s+|me\s+)?(?:texted|text|called|messaged|contacted|reached\s+out|got\s+back|wrote|answered|escribi[oó]|llam[oó]|contact[oó]|respondi[oó])|\b(?:still|sigo|segu[ií]|me\s+(?:qued[eé]|kede))\s+(?:waiting|esperando)|\bhaven['’]?t\s+(?:heard|gotten|received)\s+(?:back|anything|a\s+(?:text|call|message))|\bnever\s+(?:got|received|heard)\s+(?:a\s+|the\s+|any\s+)?(?:text|call|message|back)|\bno\s+me\s+(?:han\s+)?(?:escrito|llamado|contactado|respondido)\b/i;
// Owner, 2026-12-29 (a Spanish seller's chat): he set a meetup by hand in
// ManyChat's Inbox, which nothing here can see. A day later she wrote "Hola
// amigo" and the bot, with no memory of him, asked for her phones again, then
// told her no meeting was set and made up a meeting place. A returning seller
// whose words are a greeting or meetup talk, hours after the record's last
// message, is in a deal with him: the words are forwarded, he is texted once,
// the chat is held for him (the quiet rule), and the seller hears so once.
const GREETING_WORDS = new Set(["hi", "hii", "hiii", "hey", "heyy", "heyyy", "hello", "helo", "hellooo", "yo", "sup", "hola", "holaa", "buenas", "buenos", "dias", "días", "tardes", "noches", "good", "morning", "afternoon", "evening", "amigo", "amiga", "bro", "brother", "friend", "there", "again", "you", "u", "anyone", "oye", "estas", "estás", "ahi", "ahí", "ah", "q", "que", "qué", "tal", "how", "are", "doing", "hows", "it", "going", "como", "cómo", "esta", "está", "man", "sir", "boss", "jefe", "hermano", "disculpa", "disculpe", "perdon", "perdón", "sorry", "still"]);
function greetingOnly(t: string): boolean {
  const w = t.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  return w.length >= 1 && w.length <= 4 && w.every((x) => GREETING_WORDS.has(x));
}
const MEETUP_TALK = /\b(?:meet(?:ing|up|s)?|where (?:do|are|can|should|will) (?:we|you|i|u)|what time|on my way|omw|(?:i'?m|im|i am) (?:here|outside|there|pulling up|coming|running late|on the way|on my way|close|near|leaving|headed)|here now|are (?:you|u) (?:here|there|coming|close|near|on your way|still coming|on the way)|still (?:coming|on)|be there|pull(?:ing)? up|address|location|parking|see (?:you|u)|what car|which (?:store|entrance)|(?:we|you|u) said|yesterday|earlier|last time|the other day|running late|eta)\b|\b(?:nos vemos|d[oó]nde (?:nos vemos|est[aá]s|estas|te veo|quedamos|es)|a qu[eé] hora|ya (?:estoy|llegu[eé]|voy|sal[ií])|estoy (?:aqu[ií]|afuera|esperando|en camino|llegando|cerca)|voy (?:para|en camino|llegando|saliendo)|av[ií]same|vienes|llegas|te espero|ubicaci[oó]n|direcci[oó]n|qu[eé] carro|ayer|la cita|quedamos|nos vimos|todav[ií]a (?:vienes|nos vemos))\b/i;
const CONTINUATION_GAP_MS = 6 * 3600_000;
const CONTINUATION_REPLY = "Hey, one sec. I'm letting the person who was helping you know, and they'll answer you right here. If you want a price on something else, type MENU.";
async function continuationTurn(origin: string, psid: string, text: string): Promise<NextResponse | null> {
  if (!psid || !text || text.startsWith("IMG::") || /^What is IMEI /.test(text)) return null;
  if (parseTyped(typedLines(text)).some((i) => i.model)) return null;
  const meet = MEETUP_TALK.test(text);
  if (!meet && !greetingOnly(text)) return null;
  const sid = sidOf(psid);
  const live: ChatState | null = await readChat(sid, 0, 3).catch(() => null);
  // A brand-new contact gets the menu; a chat the bot answered an hour ago is
  // still the bot's. The gap is measured to the newest seller or bot record,
  // not to the record's flags: the language flag this very request may have
  // just written would make every returning seller look like a live chat.
  const now = Date.now();
  const prior = live ? [...live.msgs].reverse().find((m) => now - m.ts > 15_000) : undefined;
  const lastOld = prior ? prior.ts : live && live.firstTs && now - live.firstTs >= CONTINUATION_GAP_MS ? live.firstTs : 0;
  if (!live || !live.firstTs || !lastOld || now - lastOld < CONTINUATION_GAP_MS) return null;
  await appendChatMsg(sid, "user", text).catch(() => {});
  await appendChatMsg(sid, "ctl", "takeover:handoff").catch(() => {});
  after(() => forwardSellerMessage(sid, text, "back"));
  if (!rateLimit(`cont-say:${sid}`, 1, 6 * 3600_000).ok) return NextResponse.json({ version: "v2", content: { messages: [], external_message_callback: listen(origin) } });
  await appendChatMsg(sid, "bot", CONTINUATION_REPLY).catch(() => {});
  return sayAndListen(origin, CONTINUATION_REPLY);
}

// Owner, 2026-12-29: his first question on a cracked phone is "which is
// cracked, the front or the back? I can pay more, the back is easy to fix"
// (a 17 Pro Max 512, 2026-12-28). Phones and tablets get that question with
// buttons; the answer rides on his text and on the note the AI reads.
const crackAsk = new Map<string, { spec: string; label: string; at: number }>();
function crackAskLine(label: string): string {
  return `I'm not too sure on that one. Is it the front or the back that's cracked on the ${label}? The back is an easy fix, so I can pay more for that.`;
}
const CRACK_WHERE: Record<string, string> = { front: "front", back: "back", both: "front and back" };
function crackWhereSaid(t: string): string {
  const s = t.toLowerCase();
  const front = /\b(front|screen|display|lcd|pantalla|frente|delantera|enfrente|adelante)\b/.test(s);
  const back = /\b(back|rear|backglass|back glass|atr[aá]s|trasera|detr[aá]s)\b/.test(s);
  if (/\b(both|ambos|los dos|las dos|everything|todo)\b/.test(s) || (front && back)) return "both";
  if (front) return "front";
  if (back) return "back";
  return "";
}
async function crackTurn(origin: string, psid: string, spec: string, where: string): Promise<NextResponse> {
  const it = itemOfSpec(spec);
  const label = BOARD_BY_ID.get(String(it.model || ""))?.label || crackAsk.get(psid)?.label || "device";
  crackAsk.delete(psid);
  const w = CRACK_WHERE[where] || where;
  noteOffer(psid, `${notSureNote(label)} The seller said the crack is on the ${w}.`);
  if (rateLimit(`crackwhere:fbm-${psid}:${it.model || ""}`, 1, 3600_000).ok) {
    after(() => notifyOwnerSms(`🔧 Update on the cracked ${label}: the crack is on the ${w}.`).catch(() => false));
  }
  return blockAsk(`Got it, the ${w}. Let me get you a real number on that. What's the best number to text you?`, emc(origin, { step: "lead", spec, offer: "" }, "phone", true));
}

const WAITING_REPLY = "Sorry about that — I just flagged this to a real person on our team, and they'll get back to you shortly.";
// What a seller asks when a deal already handed to him has gone quiet ("did
// your team ever get together and give me a price?", "any update?"). Read
// ONLY while the bot is quiet after a handoff: mid-quote, "did you find
// anything out?" is about the IMEI check, not a complaint (2026-12-28).
const QUIET_FOLLOW_UP = new RegExp(
  NOBODY_FOLLOWED_UP.source +
    "|\\b(?:any|got|have|is there)\\s+(?:an?\\s+)?(?:update|updates|news|word|answer|price|offer|quote)\\b" +
    "|\\bdid\\s+(?:your\\s+team|y'?all|you\\s+guys|anyone|anybody|someone|they|you)\\s+(?:ever\\s+)?(?:get\\s+(?:back|together|a\\s+chance|around)|figure|find\\s+(?:anything\\s+)?out|come\\s+up|look|decide|have\\s+(?:a|an|the)\\s+(?:price|number|offer|quote)|give\\s+me|price)\\b" +
    "|\\bheard?\\s+(?:back|anything)\\b|\\bwhat\\s+happened\\s+(?:with|to)\\b|\\b(?:price|offer|quote|number|answer)\\s+yet\\b|\\bhow\\s+long\\b.*\\b(?:wait|take|hear|until|before)" +
    "|\\balguna\\s+(?:noticia|respuesta|novedad)\\b|\\bya\\s+(?:tienen|saben|revisaron|vieron)\\b|\\bsigo\\s+esperando\\b|\\bqu[eé]\\s+pas[oó]\\s+con\\b",
  "i",
);
async function waitingTurn(origin: string, psid: string, text: string): Promise<NextResponse> {
  const sid = sidOf(psid);
  const link = `https://topcashcellular.com/admin/chats?session=${sid}`;
  await appendChatMsg(sid, "user", text).catch(() => {});
  await appendChatMsg(sid, "note", "HANDOFF: the seller says nobody followed up. The owner was texted. Never promise a text or a call again; a real person answers here.").catch(() => {});
  await appendChatMsg(sid, "ctl", "takeover:handoff").catch(() => {});
  const jobs: Promise<unknown>[] = [forwardSellerMessage(sid, text, "handoff")];
  if (rateLimit(`waiting:${sid}`, 1, 6 * 3600_000).ok) {
    jobs.push(notifyOwnerSms(`⏰ Messenger: a seller says nobody followed up: "${cleanSellerText(text).slice(0, 200)}"\nOpen chat: ${link}`).catch(() => false));
  }
  const p = Promise.all(jobs);
  try { after(() => p); } catch { void p; }
  return block(WAITING_REPLY, []);
}

// A lot of one model that is still missing something ("2 iPhone 18 Pro Max —
// need storage + carrier"), and the seller types the missing part ("256
// verizon"): fill it in and price the lot, instead of sending it to the AI.
// What a typed message adds to a lot on the table: the whole lot back with the
// gaps it fills, or null (not about the lot). A line naming a lot device fills
// that device; words naming no device ("both are 256GB T-Mobile") fill every
// device still missing them. Typing one device's line used to price that one
// alone and drop the rest of the lot (2026-12-13).
const LOT_FIELDS = ["storage", "condition", "carrier", "opt"] as const;
// Which of a lot is locked: "one is locked and one is unlocked" → one-locked;
// "one unlocked, the other locked" → one-unlocked. Null when not mixed.
function mixedLock(typed: string): "one-locked" | "one-unlocked" | null {
  const t = typed.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (!/\bunlock|\bdesbloque/.test(t) || !/(?<!un)lock(?:ed)?\b|(?<!des)bloquead/.test(t)) return null;
  const m = t.match(/\b(?:one|1|uno|una)\b\s+(?:of\s+them\s+)?(?:is\s+|esta\s+|es\s+)?(un|des)?(?:lock|bloque)/);
  return m ? (m[1] ? "one-unlocked" : "one-locked") : null;
}
function lotFill(itemsRaw: unknown, typed: string): ParsedItem[] | null {
  const lot: ParsedItem[] = [];
  for (const x of String(itemsRaw || "").split("|").filter(Boolean)) {
    const m = x.match(/^(\d+)\*(.+)$/);
    if (!m) return null;
    const it = { ...itemOfSpec(m[2]), qty: Number(m[1]) || 1, raw: typed };
    if (!it.model || !BOARD_BY_ID.has(it.model)) return null;
    lot.push(it);
  }
  if (!lot.length) return null;
  // "One is locked and one is unlocked" (2026-12-22): both were priced
  // unlocked. The locked one is priced as Not sure (the locked rate, and
  // its IMEI can show it's paid off), the other as unlocked.
  const mixed = mixedLock(typed);
  if (mixed) {
    const need = lot.filter((it) => !it.carrier && stepOptions(BOARD_BY_ID.get(it.model!)!, "carrier").some((o) => o.key === "unknown"));
    if (need.length === 1 && need[0].qty >= 2) {
      const it = need[0];
      const lockedN = mixed === "one-locked" ? 1 : it.qty - 1;
      lot.splice(lot.indexOf(it), 1, { ...it, qty: it.qty - lockedN, carrier: "unlocked" }, { ...it, qty: lockedN, carrier: "unknown" });
      return lot;
    }
  }
  const words = typed.split(/\s+/).filter(Boolean).length;
  const fill = (it: ParsedItem, add: ParsedItem, got: Set<string>) => {
    for (const k of LOT_FIELDS) if (!it[k] && add[k]) { it[k] = add[k]; got.add(k); }
  };
  const got = new Set<string>();
  const named = lot.length > 1 ? parseTyped(typed).filter((i) => i.model) : [];
  if (named.length) {
    // A device that isn't in the lot: that's a new quote, not a fill.
    if (named.some((n) => !lot.some((it) => it.model === n.model))) return null;
    for (const n of named) {
      const it = lot.find((x) => x.model === n.model && LOT_FIELDS.some((k) => !x[k] && n[k])) || lot.find((x) => x.model === n.model)!;
      fill(it, n, got);
    }
    return got.size ? lot : null;
  }
  for (const it of lot) {
    const add = parseLine(`${BOARD_BY_ID.get(it.model!)!.label} ${typed}`);
    if (add.model === it.model) fill(it, add, got);
  }
  // Short answers fill; a long message only when it plainly lists the specs
  // (a question that mentions one spec stays a question).
  if (!got.size || words > 40 || (words > 8 && got.size < 2)) return null;
  return lot;
}

// `backTo`: the wizard step to return to after the answer. A question asked
// while an offer is on the table is answered, and the next message (the
// seller's number, or another question) still lands on that offer.
// The last offer each contact was shown, so the AI can be told about it on
// any later turn (per server instance, best effort; the chat store has it too).
const lastOffer = new Map<string, { line: string; at: number }>();
// A phone locked to an Apple ID, or behind a passcode nobody knows: the team
// prices it by hand. The AI says so in one line and takes the number.
const icloudNote = (label: string) => `The seller says the ${label} is locked to an Apple ID / iCloud (password forgotten) or behind a passcode they can't open. Do not quote it and do not ask the menu's questions: say in one short line that our team prices locked phones like this by hand, ask for their number, and call notify_team.`;
function noteOffer(psid: string, line: string) {
  if (!psid || !line) return;
  if (lastOffer.size > 2000) lastOffer.clear();
  lastOffer.set(psid, { line, at: Date.now() });
}
function offerFor(psid: string): string {
  const o = lastOffer.get(psid);
  return o && Date.now() - o.at < 24 * 3600_000 ? o.line : "";
}
async function aiTurn(origin: string, psid: string, text: string, keepListening = true, backTo?: Record<string, unknown>, opt: { budgetMs?: number; asking?: string } = {}): Promise<NextResponse> {
  const isPhoto = text.startsWith("IMG::");
  if (!isPhoto) { const held = await continuationTurn(origin, psid, text); if (held) return held; }
  const chips = backTo || isPhoto ? [] : chipsFor(origin, text);
  // With buttons attached there is no typed-reply callback on the block: a
  // typed answer goes to the page's Default Reply, which is this same AI.
  const say = (line: string) => (chips.length ? block(line.slice(0, 1900), chips) : backTo ? blockAsk(line.slice(0, 1900), emc(origin, backTo)) : keepListening ? sayAndListen(origin, line) : block(line.slice(0, 1900), []));
  // A price they say we already gave: it stands inside the 14 days, and the
  // owner hears about it now. The AI is not asked; it has no record to check.
  const claimed = isPhoto ? "" : priorQuoteClaim(text);
  if (claimed) {
    alertPriorQuote(psid, claimed, text);
    await appendChatMsg(sidOf(psid), "user", text.slice(0, 1500)).catch(() => {});
    // The reply tells them the owner will confirm, and he answers from
    // Facebook: the bot goes quiet on this chat like after any handoff
    // (owner 2026-12-10, the bot was talking over him).
    await appendChatMsg(sidOf(psid), "ctl", "takeover:handoff").catch(() => {});
    const line = PRIOR_QUOTE_REPLY(claimed);
    return backTo ? blockAsk(line, emc(origin, backTo)) : keepListening ? sayAndListen(origin, line) : block(line, []);
  }
  const since = Date.now();
  const req = new NextRequest(`${origin}/api/chat`, {
    method: "POST",
    // Per-contact key for the chat route's own rate limit (it keys on the
    // caller address, and every Messenger turn arrives from this server).
    headers: { "content-type": "application/json", "x-forwarded-for": sidOf(psid), "x-wizard-key": token() },
    body: JSON.stringify({ message: text.slice(0, 1500), sessionId: sidOf(psid), src: "fbmsgr", history: [], turnId: `fbm${psid}${since}`, wizard: offerFor(psid), asking: opt.asking || "", lang: langOf.get(psid) || "" }),
  });
  const run: Promise<{ reply?: string | null; takeover?: boolean; silent?: boolean } | null> = chatTurn(req)
    .then((r) => r.json())
    .catch((e) => { console.error("[manychat/flow] ai turn threw:", e); return null; });
  const late = Symbol("late");
  const got = await Promise.race([run, new Promise<typeof late>((r) => setTimeout(() => r(late), opt.budgetMs ?? AI_ANSWER_MS))]);
  if (got === late) {
    after(() => run); // let the turn finish; its reply is written to the chat store
    return block("One moment while we check on that for you.", [cb(origin, "Show the reply", { step: "ai_wait", psid, since: String(since) })]);
  }
  // Owner has taken this chat over in the console, or the route chose to say
  // nothing (a repeat of its last line after a bare "ok"): keep listening.
  if (got?.takeover || got?.silent) return NextResponse.json({ version: "v2", content: { messages: [], ...(keepListening ? { external_message_callback: listen(origin) } : {}) } });
  const reply = (got?.reply || "").trim();
  return say(reply || "Thanks for the message. We'll get back to you shortly.");
}
// ---- a picture from the seller (owner 2026-12-19: "reading pictures") ----
// The photo is copied into our store and written to the thread as
// `IMG::<url>`, exactly like a website-chat upload, and the AI turn that
// follows sees it. Anything that isn't a photo we can keep reaches the AI
// as words that name it ("(sent a voice message)").
async function photoTurn(origin: string, psid: string, media: Media, step: string, backTo: Record<string, unknown> | undefined, ctx: Ctx): Promise<NextResponse> {
  // The same picture can arrive twice (an open reply hook and Default Reply): one answer.
  const key = turnText(media.url);
  if (step === "dr" && !ctx.drChecked) {
    await new Promise((r) => setTimeout(r, 1200));
    if (sawTurn(psid, key)) return SILENT();
  }
  markTurn(psid, key);
  const stored = media.kind === "photo" ? await storeMessengerPhoto(psid, media.url) : null;
  if (stored) await appendChatMsg(sidOf(psid), "user", `IMG::${stored}`).catch(() => {});
  // ManyChat allows a reply about ten seconds; what the fetch used comes off the AI's share.
  const budgetMs = Math.max(2_000, Math.min(AI_ANSWER_MS, 9_000 - (Date.now() - ctx.t0)));
  // A picture sent in the middle of the menu ("What condition is it in?"
  // answered with a photo): the AI is told which device the menu has.
  const ask = backTo ? null : await askFor(psid);
  const entry = ask ? BOARD_BY_ID.get(String(ask.st.model || "")) : undefined;
  const have = ask && entry ? (["storage", "condition", "carrier"] as GoStep[]).map((f) => {
    const v = String((ask.st as Record<string, unknown>)[f] || "");
    return v ? stepOptions(entry, f).find((o) => o.key === v)?.label || "" : "";
  }).filter(Boolean) : [];
  const asking = ask && entry ? `${[entry.label, ...have].join(" · ")}. Its open question: "${stepPrompt(ask.next)}"` : "";
  return aiTurn(origin, psid, stored ? `IMG::${stored}` : MEDIA_WORDS[media.kind], true, backTo, { budgetMs, asking });
}

// ---- a dealer's list: several IMEIs in one message ----
// A seller pasted a whole inventory (models, each with its IMEIs) and the
// wizard answered "Got it: iPhone Duo. How much storage does it have?"
// about the first word; the owner then called him. A list like that is the
// owner's to price: the seller is told a person will go through it, the
// owner is texted, and the bot goes quiet on the chat like after any handoff.
const BIG_LIST_REPLY = "That's a big list. A real person will go through it and get back to you here soon.";
const imeiCount = (t: string) => new Set(t.match(/(?<!\d)\d{15}(?!\d)/g) || []).size;
async function bigListTurn(origin: string, psid: string, text: string): Promise<NextResponse> {
  const sid = sidOf(psid);
  await appendChatMsg(sid, "user", text.slice(0, 1500)).catch(() => {});
  await appendChatMsg(sid, "note", "HANDOFF: seller sent a list of devices with IMEIs — owner prices it by hand.").catch(() => {});
  await appendChatMsg(sid, "ctl", "takeover:handoff").catch(() => {});
  const key = `${psid}|list`;
  if (Date.now() - (claimAlerted.get(key) || 0) > 3600_000) {
    if (claimAlerted.size > 2000) claimAlerted.clear();
    claimAlerted.set(key, Date.now());
    const p = notifyOwnerSms(
      `📋 Messenger: a seller sent a list with ${imeiCount(text)} IMEIs. The bot said a real person will go through it and stopped answering.\nReply in the chat: https://app.manychat.com/fb1156424260895883/chat/${psid}`,
    ).catch((e) => { console.error("[manychat/flow] big-list alert threw:", e); return false; });
    try { after(() => p); } catch { void p; }
  }
  return sayAndListen(origin, BIG_LIST_REPLY);
}

function lotItems(itemsRaw: string): ParsedItem[] | null {
  const lot: ParsedItem[] = [];
  for (const x of itemsRaw.split("|").filter(Boolean)) {
    const m = x.match(/^(\d+)\*(.+)$/);
    if (!m) return null;
    const it = { ...itemOfSpec(m[2]), qty: Number(m[1]) || 1, raw: "" };
    if (!it.model || !BOARD_BY_ID.has(it.model)) return null;
    lot.push(it);
  }
  return lot.length ? lot : null;
}
function lotMissing(it: ParsedItem): string[] {
  const entry = BOARD_BY_ID.get(it.model!)!;
  return entry.steps.map(fieldFor).filter((f) => (LOT_ASK as readonly string[]).includes(f) && !it[f as keyof ParsedItem]);
}
async function lotTotal(items: ParsedItem[]): Promise<number | null> {
  let total = 0;
  for (const it of items) { const o = await quoteState(it); if (o == null) return null; total += o * it.qty; }
  return total;
}
const NO_PHONE_REPLY = "No problem. A real person will message you right here on Messenger soon.";
async function noPhoneTurn(origin: string, psid: string, spec: string, items: string, offer: unknown): Promise<NextResponse> {
  const sid = sidOf(psid);
  const what = items ? `a lot (${items.split("|").length} lines)` : (spec.split("~")[0] ? (BOARD_BY_ID.get(spec.split("~")[0])?.label || "a device") : "a device");
  await appendChatMsg(sid, "note", `HANDOFF: the seller has no phone line and wants to stay on Messenger (${what}${offer ? `, offer $${offer}` : ""}).`).catch(() => {});
  await appendChatMsg(sid, "ctl", "takeover:handoff").catch(() => {});
  const key = `${psid}|nophone`;
  if (Date.now() - (claimAlerted.get(key) || 0) > 3600_000) {
    if (claimAlerted.size > 2000) claimAlerted.clear();
    claimAlerted.set(key, Date.now());
    const p = notifyOwnerSms(
      `💬 Messenger: a seller wants to sell ${what}${offer ? ` at the $${offer} estimate` : ""} but has no phone line. The bot said you'll message them there and stopped answering.\nReply in the chat: https://app.manychat.com/fb1156424260895883/chat/${psid}`,
    ).catch((e) => { console.error("[manychat/flow] no-phone alert threw:", e); return false; });
    try { after(() => p); } catch { void p; }
  }
  return sayAndListen(origin, NO_PHONE_REPLY);
}

// Other devices priced in this chat that the lead being recorded leaves out.
// A seller with two phones was quoted both by the AI, then the wizard locked
// one and the lead said nothing of the other (2026-12-18). They go on the
// lead as a line for the owner; the lead's own quote is unchanged.
async function otherQuotes(psid: string, model: string): Promise<string[]> {
  const byModel = new Map<string, string>();
  try {
    const st = await readChat(sidOf(psid), Date.now() - SHOWN_MS, 40, 40);
    for (const m of st.msgs) {
      if (m.role !== "note") continue;
      // A lock already recorded those: only what was quoted since counts.
      if (m.text.startsWith("SHOWN: -") || m.text.startsWith("LOCKED")) { byModel.clear(); continue; }
      const q = m.text.match(/^quote shown:\s*(.+?)\s*→\s*\$([\d,]+)/);
      if (!q) continue;
      const p = parseLine(q[1]);
      if (p.model && p.model !== model) byModel.set(p.model, `${q[1]} → $${q[2]}`);
    }
  } catch { /* no store: nothing to add */ }
  return [...byModel.values()].slice(-4);
}
// Typed under an offer, a yes: "ok", "deal", "I'll take it", "I'll take the $440".
const ACCEPT = /^(?!\s*(?:ok|okay|k)[\s,!.]+(?:thanks|thank you|thx|ty|gracias)\s*[.!]*$)\s*(?:(?:yes|yeah|yep|yup|ok|okay|sure|deal|bet|proceed|si|sí|claro|dale|listo|va|de acuerdo)(?:[\s,!.]+(?:please|thanks|thank you|deal|sounds good|let'?s do it|i'?ll take it|gracias))?|i'?ll take (?:it|that|the (?:offer|deal|money|cash)|(?:the\s+)?\$?\s*[\d,]+)|i will take (?:it|that|(?:the\s+)?\$?\s*[\d,]+)|i accept|accept(?:ed)?|sounds good|that works|works for me|let'?s do it|lets do it|let'?s go|lock it(?: in)?|acepto|lo acepto|trato hecho|me sirve)(?:[\s,]+(?:thanks|thank you|gracias))?[\s.!]*$/i;
// No phone line to text: they want to stay on Messenger.
const NO_PHONE = /^(?=.{0,70}$)\s*(?:(?:through|thru|on|right|just|in)\s+here|here|(?:on\s+|through\s+|by\s+)?(?:messenger|fb|facebook)(?:\s+messenger)?|(?:i\s+)?(?:don'?t|do\s+not|dont)\s+have\s+(?:a\s+)?(?:phone|number|cell|line|service)(?:\s+(?:line|number|service|on))?\b.*|no\s+(?:phone|number|cell|line|service)(?:\s+(?:line|number|service))?\b.*|(?:por\s+)?aqu[ií]|por\s+messenger|no\s+tengo\s+(?:tel[eé]fono|n[uú]mero|l[ií]nea|servicio)\b.*)[\s.!]*$/i;
// A thumbs-up (typed, or the sticker) under an offer is a yes.
const THUMBS = /^\s*(?:👍|👌|✅|🤝)[\u{1F3FB}-\u{1F3FF}\uFE0F]*\s*$/u;

// Brief the AI on what the wizard already did, in the note formats it reads.
async function briefAi(psid: string, quotes: { spec: string; offer: number }[], contact?: string, locked?: boolean) {
  const sid = sidOf(psid);
  try {
    for (const q of quotes.slice(0, 15)) await appendChatMsg(sid, "note", `quote shown: ${q.spec} → $${q.offer}`);
    if (contact) {
      await appendChatMsg(sid, "note", `CONTACT: ${contact}`);
      if (locked) for (const q of quotes.slice(0, 15)) await appendChatMsg(sid, "note", `LOCKED: ${q.spec} $${q.offer} — ${contact.slice(0, 60)}`);
    }
  } catch (e) { console.error("[manychat/flow] briefAi failed:", e); }
}

// One answer per message. With the page's Default Reply pointed here (step
// "dr"), a message typed while the wizard is waiting for one can reach us
// twice — once through the wizard's own callback and once through Default
// Reply. The wizard's copy carries the context (which quote, which step), so
// it wins: the Default Reply copy waits a beat and stands down if the same
// contact + text already came in the other way. Per server instance, best
// effort.
const recentTurns = new Map<string, number>();
// Default Reply shows "typing" for 30 s before it calls us, so its copy of a
// message lands well after the wizard's.
const DUP_WINDOW_MS = 90_000;
const turnKey = (psid: string, text: string) => `${psid}|${text.trim().toLowerCase().slice(0, 200)}`;
function markTurn(psid: string, text: string) {
  if (!psid || !text.trim()) return;
  if (recentTurns.size > 2000) recentTurns.clear();
  recentTurns.set(turnKey(psid, text), Date.now());
}
const sawTurn = (psid: string, text: string) => Date.now() - (recentTurns.get(turnKey(psid, text)) || 0) < DUP_WINDOW_MS;
const SILENT = () => NextResponse.json({ version: "v2", content: { messages: [] } });
// ManyChat wraps a field value in literal braces, and hands over a photo or
// voice note as its CDN link.
function cleanTyped(raw: unknown): string {
  return mediaWords(String(raw ?? "").trim().replace(/^\{([\s\S]*)\}$/, "$1"))
    .replace(/\s+/g, " ").trim().slice(0, 1500);
}
// What a typed value counts as for the one-answer-per-message check. A
// picture is its own file: two different pictures are two messages, the
// same one arriving twice is one.
function turnText(raw: unknown): string {
  const s = String(raw ?? "").trim().replace(/^\{([\s\S]*)\}$/, "$1");
  const m = mediaIn(s);
  return m && !m.rest && m.kind !== "like" ? `media:${m.url.split("?")[0].slice(-160)}` : cleanTyped(s);
}
// The same, with line breaks kept: a typed list is one device per line.
function typedLines(raw: unknown): string {
  return String(raw ?? "").trim().replace(/^\{([\s\S]*)\}$/, "$1")
    .split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n").slice(0, 1500);
}

const wantsMenu = (text: string) =>
  /^(sell|sell now|sell (a |my )?(device|phone)|menu|main menu|start|start over|restart|get started|new quote|another (one|device|phone)|quote)[.!?]*$/i.test(text)
  || /^(vender|vendo|quiero vender|men[uú]|empezar|inicio|iniciar|cotizar|cotizaci[oó]n|nueva cotizaci[oó]n|otro|otra)[.!?]*$/i.test(text)
  || (/\b(menu|buttons|options|botones|opciones)\b|men[uú]/i.test(text) && text.length <= 60);

// ---- Spanish ----
// A seller who writes Spanish gets the wizard in Spanish. The language rides
// along in every button and callback payload ("lang"), and is remembered per
// contact for messages that arrive without one (best effort, per instance).
const langOf = new Map<string, "es" | "en">();
type Ctx = {
  lang: "en" | "es";
  t0: number;          // when this request came in
  who?: string;        // the contact (psid), once the body is read
  consumed?: boolean;  // a parked hook was picked up by this message
  drChecked?: boolean; // Default Reply's wait + repeat check already done
};
async function toSpanish(res: NextResponse): Promise<NextResponse> {
  let j: { content?: Record<string, unknown> } & Record<string, unknown>;
  try { j = await res.json(); } catch { return res; }
  const c = (j.content || {}) as {
    messages?: { text?: string }[];
    quick_replies?: { caption?: string; payload?: Record<string, unknown> }[];
    external_message_callback?: { payload?: Record<string, unknown> };
  };
  for (const m of c.messages || []) if (typeof m.text === "string") m.text = esText(m.text);
  for (const q of c.quick_replies || []) {
    if (typeof q.caption === "string") q.caption = esCaption(q.caption).slice(0, 20);
    q.payload = { lang: "es", ...(q.payload || {}) };
  }
  if (c.external_message_callback) c.external_message_callback.payload = { ...(c.external_message_callback.payload || {}), lang: "es" };
  return NextResponse.json(j, { status: res.status });
}

export async function POST(req: NextRequest) {
  const ctx: Ctx = { lang: "en", t0: Date.now() };
  let res: NextResponse;
  try {
    res = await handle(req, ctx);
  } catch (e) {
    // A thrown turn used to reach ManyChat as a 500, which it shows the
    // seller as nothing at all.
    console.error("[manychat/flow] turn threw:", e);
    res = block("One moment — we hit a snag. Tap Menu to start over, or just tell us the phone and we'll price it.", []);
  }
  const out = ctx.lang === "es" ? await toSpanish(res) : res;
  return ctx.who ? parkHooks(out, ctx) : out;
}

// ---- reply hooks stay with us, not with ManyChat ----
// Owner 2026-12-10: "I'm using ManyChat and the bot is still taking over my
// response." ManyChat pauses its automations while he chats in its Inbox, but
// a contact inside an active automation still gets its messages, and an open
// external_message_callback is that: ManyChat sends the seller's next text to
// us for up to a day and delivers whatever we answer, pause or not. So a
// reply's hook is taken off before ManyChat sees it and kept here; the
// seller's next typed message comes in through Default Reply (which the pause
// does stop) and picks it back up (top of handle). Only the number asks keep
// an open hook. A reply that moves the chat on with no hook clears the wait.
async function parkHooks(res: NextResponse, ctx: Ctx): Promise<NextResponse> {
  const who = ctx.who as string;
  if (res.status !== 200) return res;
  let j: { content?: Record<string, unknown> } & Record<string, unknown>;
  try { j = await res.clone().json(); } catch { return res; }
  const c = j?.content as { messages?: unknown[]; external_message_callback?: Record<string, unknown> } | undefined;
  if (!c || typeof c !== "object") return res;
  const hook = c.external_message_callback;
  if (hook && typeof hook === "object") {
    if (hook.keep) {
      delete hook.keep;
      after(() => clearWait(who, ctx.t0));
      return NextResponse.json(j);
    }
    const payload = hook.payload;
    if (!payload || typeof payload !== "object") return res; // a hand test's raw payload stays as it is
    delete c.external_message_callback;
    after(() => parkWait(who, payload as Record<string, unknown>));
    return NextResponse.json(j);
  }
  if ((Array.isArray(c.messages) && c.messages.length > 0) || ctx.consumed) after(() => clearWait(who, ctx.t0));
  return res;
}

async function handle(req: NextRequest, ctx: Ctx): Promise<NextResponse> {
  if (!authed(req)) return NextResponse.json({ version: "v2", content: { messages: [{ type: "text", text: "unauthorized" }] } }, { status: 401 });
  if (!rateLimit(`mcf:${clientIp(req)}`, 600, 5 * 60_000).ok) {
    return NextResponse.json({ version: "v2", content: { messages: [{ type: "text", text: "One moment, then please tap again." }] } });
  }

  // ManyChat drops the seller's typed text into the JSON as-is; a multi-line
  // list can arrive with raw newlines, which strict JSON rejects — retry with
  // them escaped before giving up.
  let body: Record<string, unknown>;
  const rawBody = await req.text();
  try { body = JSON.parse(rawBody) as Record<string, unknown>; }
  catch {
    try { body = JSON.parse(rawBody.replace(/\r?\n/g, "\\n").replace(/\t/g, " ")) as Record<string, unknown>; }
    catch {
      // Still not JSON — usually a quote mark inside what the seller typed.
      // Pull the two fields that matter out by hand rather than lose the message.
      body = {};
      // Quoted, or bare (the Default Reply block sends the text JSON-encoded,
      // without quotes of its own; if that ever arrives un-encoded, keep it).
      const mt = rawBody.match(/"text"\s*:\s*"([\s\S]*?)"\s*(?:,\s*"(?:ctx|psid|id|name|step)"\s*:|\}\s*$)/)
        || rawBody.match(/"text"\s*:\s*([\s\S]*?)\s*,\s*"(?:ctx|psid|id|name|step)"\s*:/);
      const mp = rawBody.match(/"(?:psid|id)"\s*:\s*"\{?(\d{3,20})\}?"/);
      if (mt) body.text = mt[1];
      if (mp) body.id = mp[1];
    }
  }
  if (!body || typeof body !== "object") body = {};
  // The Default Reply block keeps the body it always sent ({text, ctx, psid});
  // it says which step it is on its address (?step=dr) and names the contact "psid".
  const qStep = req.nextUrl.searchParams.get("step");
  if (qStep && !body.step) body.step = qStep;
  if (body.id == null && body.psid != null) body.id = body.psid;
  ctx.who = psidOf(body.id) || psidOf(body.psid);
  // A message through Default Reply while a hook is parked for this contact
  // (see parkHooks): it is the message that hook was waiting for, so it is
  // handled exactly as if the hook had fired. Default Reply's own short wait
  // and repeat check come first: a number the open number-ask hook already
  // took must not be answered twice.
  if (body.step === "dr" && ctx.who) {
    const typed = String(body.text ?? "").trim().replace(/^\{([\s\S]*)\}$/, "$1").trim();
    if (typed) {
      ctx.drChecked = true;
      await new Promise((r) => setTimeout(r, 1200));
      if (sawTurn(ctx.who, turnText(typed))) return SILENT();
      const w = await readWait(ctx.who);
      if (w) {
        ctx.consumed = true;
        body = { ...w.payload, id: ctx.who, [w.field]: typed };
      }
    }
  }
  // The line-break test (see emcTest).
  {
    const zz = String(body.text ?? body.phone ?? "").trim().toLowerCase();
    if (zz === "zztest1" || zz === "zztest2") {
      const v = zz === "zztest1" ? "1" : "2";
      return blockAsk(`Test ${v}: now send one message that has two lines.`, emcTest(`https://${req.headers.get("host") || "topcashcellular.com"}`, v));
    }
    if (body.step === "zzecho") return block(`Test ${String(body.v || "?")} received: ${JSON.stringify(body.text ?? null).slice(0, 600)}`, []);
  }
  const s = body as State;
  const origin = `https://${req.headers.get("host") || "topcashcellular.com"}`;
  let step = String(s.step || "cat");

  // The chat record's flags (takeover, handoff, language), read once a turn.
  const liveWho = psidOf(body.id) || psidOf(body.psid);
  const liveState = liveWho ? await readChat(sidOf(liveWho), Date.now(), 1).catch(() => null) : null;

  // Which language this turn is in.
  {
    // English unless the seller chose Spanish (the "Español" button, which
    // then rides along in every button) or wrote a message that is plainly
    // Spanish. Once Spanish, the contact is remembered as Spanish, so a bare
    // model name or a phone number still gets a Spanish answer; one English
    // word, or the "English" button, puts them back.
    const said = cleanTyped(body.text ?? body.phone);
    const who = psidOf(body.id) || psidOf(body.psid);
    // The memory below lives in one server, and Vercel runs several: a
    // Spanish seller's bare "256" could land where their Spanish was never
    // seen and get an English question (2026-12-27). The chat record keeps
    // the language too (ctl lang:es / lang:en), read with the takeover flags.
    const remembered = (who && langOf.get(who)) || liveState?.lang || "";
    if (body.lang === "en") ctx.lang = "en";
    else if (looksSpanish(said) || /^\s*(?:empezar|comenzar|iniciar|inicio)\s*[.!]*\s*$/i.test(said)) ctx.lang = "es";
    else if (looksEnglish(said)) ctx.lang = "en";
    else if (body.lang === "es" || remembered === "es") ctx.lang = "es";
    if (who) {
      if (langOf.size > 5000) langOf.clear();
      if (ctx.lang === "es") langOf.set(who, "es");
      // English is remembered too, so the AI is told to answer in English: the
      // welcome is in both languages and English sellers got Spanish (2026-12-10, -12).
      else if (looksEnglish(said) || body.lang === "en" || remembered === "en") langOf.set(who, "en");
      const now = langOf.get(who) || "";
      if (now && now !== (liveState?.lang || "")) after(() => appendChatMsg(sidOf(who), "ctl", `lang:${now}`).catch(() => {}));
    }
  }

  // ---- the owner has this chat ----
  // Owner 2026-12-08: "the bot spoke over me". Take over (the console button)
  // only silenced the AI's own turns; a button tap, a typed quote, an IMEI,
  // the "already quoted" line and the wait buttons all still answered. While
  // he has the chat, every step is silent: what the seller types is kept for
  // the console, nothing is sent, and the block keeps listening. It ends when
  // he hands the chat back, or by itself after 48 hours (he answers from
  // Facebook's app, where nothing here sees him, so the old "two hours
  // without him" ended it mid-conversation: owner 2026-12-10).
  //
  // Owner 2026-12-09: the same once a deal is HANDED to him (a handoff with
  // the seller's number, or a price locked here): quiet for 48 hours, and
  // what the seller writes is forwarded to him. Two things still answer after
  // a handoff (never during his own takeover): typing MENU / start over to
  // sell another device, and the number for a NEW lock in that menu.
  {
    const who = psidOf(body.id) || psidOf(body.psid);
    const live = liveState;
    if (live?.takeover && !takeoverStale(live)) {
      const said = cleanTyped(body.text ?? body.phone);
      // Only a typed phone number (a new lead) or "menu" wakes the bot while
      // the owner has the chat: plain words at step "lead" used to get a
      // bot reply on top of his.
      const newDevice = live.handedOff && ((s.step === "lead" && hasPhone(said)) || /^\s*(menu|men[uú]|start over|empezar de nuevo)\s*[.!]?\s*$/i.test(said));
      if (!newDevice) {
        if (said) {
          await appendChatMsg(sidOf(who), "user", said).catch(() => {});
          after(() => forwardSellerMessage(sidOf(who), said, live.handedOff ? "handoff" : "takeover"));
          // A seller asking what became of a deal already handed to him
          // ("did your team ever get together and give me a price?") heard
          // nothing at all here (a three-device lot, 2026-12-27). Once in
          // six hours they hear it was flagged, and he gets a ⏰ text on top
          // of the forwarded words. Only after a handoff: while he is in the
          // chat himself, a bot line would talk over him.
          if (live.handedOff && QUIET_FOLLOW_UP.test(said) && said.split(/\s+/).length <= 40 && rateLimit(`waiting:${sidOf(who)}`, 1, 6 * 3600_000).ok) {
            const link = `https://topcashcellular.com/admin/chats?session=${sidOf(who)}`;
            after(() => notifyOwnerSms(`⏰ Messenger: a seller is still waiting on a deal handed to you: "${cleanSellerText(said).slice(0, 200)}"\nOpen chat: ${link}`).catch(() => false));
            await appendChatMsg(sidOf(who), "bot", WAITING_REPLY).catch(() => {});
            return sayAndListen(origin, WAITING_REPLY);
          }
        }
        return NextResponse.json({ version: "v2", content: { messages: [], external_message_callback: listen(origin) } });
      }
    }
  }

  // ---- a picture, a sticker, a voice note (owner 2026-12-19) ----
  // ManyChat hands these over as a Facebook CDN link in the text field. The
  // Like button's thumbs-up is the seller saying OK and is read as one. A
  // photo is stored and shown to the AI; a voice note or video is named for
  // what it is. All of them used to be answered "pictures don't open".
  {
    const who = psidOf(body.id) || psidOf(body.psid);
    const field = body.text != null ? "text" : body.phone != null ? "phone" : "";
    const media = field ? mediaIn(String(body[field] ?? "").trim().replace(/^\{([\s\S]*)\}$/, "$1")) : null;
    if (media?.kind === "like") body[field] = media.rest || MEDIA_WORDS.like;
    else if (media && who && !media.rest) {
      return photoTurn(origin, who, media, step,
        step === "lead" ? { step: "lead", spec: String(body.spec || ""), items: body.items ?? "", offer: body.offer ?? "" } : undefined, ctx);
    }
  }
  // ---- a dealer's list (three or more IMEIs in one message) ----
  {
    const who = psidOf(body.id) || psidOf(body.psid);
    const said = cleanTyped(body.text ?? body.phone);
    if (who && imeiCount(said) >= 3) {
      if (step === "dr" && !ctx.drChecked) {
        await new Promise((r) => setTimeout(r, 1200));
        if (sawTurn(who, said)) return SILENT();
      }
      markTurn(who, said);
      return bigListTurn(origin, who, typedLines(body.text ?? body.phone));
    }
  }

  // ---- asking for the menu, in words ----
  // While the AI is listening, a typed "sell" or "menu" reaches it instead of
  // the page's keyword trigger. It must bring the buttons back, not be answered
  // as chat.
  // "Start over" tapped under an offer (its button carries the quote).
  let startOverTap = step === "cat" && !!(body.spec || body.items);
  if ((step === "ai" || step === "dr") && wantsMenu(cleanTyped(body.text))) step = "cat";
  // The same while an offer is waiting for a number: "menu" / "sell" opens the
  // menu, and a new device typed there starts a new quote. Neither is a
  // question for the AI.
  if (step === "lead" && !hasPhone(body.phone)) {
    const t = cleanTyped(body.phone);
    const tap = tapStep(t, true);
    const filled = tap ? null : lotFill(body.items, t);
    if (tap === "unlocked" && String(body.spec || "").includes("~")) {
      markTurn(psidOf(body.id), t);
      const [model, storage, condition, , opt, processor, memory, extras] = String(body.spec).split("~");
      Object.assign(body, { model, storage, condition, carrier: "unlocked", opt, processor, memory, extras });
      step = "price";
    } else if (tap === "unlocked") step = "lead";
    else if (tap) { markTurn(psidOf(body.id), t); step = tap; if (tap === "menu") body.text = t; if (/^(start over|empezar de nuevo)$/i.test(t)) startOverTap = true; }
    else if (wantsMenu(t)) step = "cat";
    else if (filled) { markTurn(psidOf(body.id), t); return bulkBlock(origin, filled, psidOf(body.id)); }
    else if (/[a-z]{2,}/i.test(t) && startsQuote(typedLines(body.phone))) {
      // "I did the 18 pro max" — naming the device already quoted, with nothing
      // new, is talk about this offer, not a fresh quote.
      const named = parseTyped(typedLines(body.phone)).filter((i) => i.model);
      const same = named.length === 1 && named[0].qty === 1 && named[0].model === String(body.spec || "").split("~")[0]
        && !named[0].storage && !named[0].condition && !named[0].carrier;
      if (!same) { step = "typed"; body.text = typedLines(body.phone); }
    }
  }
  // A button caption arriving as the reply the AI (or the "type it" step) was listening for.
  if (step === "ai" || step === "typed") {
    const t = cleanTyped(body.text);
    const tap = tapStep(t, false);
    if (tap) { markTurn(psidOf(body.id), t); step = tap; if (tap === "menu") body.text = t; }
  }
  // …and so must a device named while the AI is listening ("18 pro max").
  if (step === "ai" && startsQuote(typedLines(body.text))) { step = "typed"; body.text = typedLines(body.text); }

  // ---- DEFAULT REPLY: any message no wizard step was waiting for ----
  // The AI answers it. A message that already names a whole device skips the
  // back-and-forth and goes through the typed fast path instead.
  if (step === "dr") {
    const psid = psidOf(body.id);
    const text = cleanTyped(body.text);
    if (!text) return SILENT();
    if (!ctx.drChecked) {
      await new Promise((r) => setTimeout(r, 1200));
      if (psid && sawTurn(psid, text)) return SILENT();
    }
    const byImei = await imeiTurn(origin, psid, text);
    if (byImei) return byImei;
    const tap = tapStep(text, false);
    const ask = psid && !tap && !wantsMenu(text) ? await askFor(psid) : null;
    const askEntry = ask ? BOARD_BY_ID.get(String(ask.st.model || "")) : undefined;
    // A typed answer to "the front or the back?" on a cracked phone: the same
    // path as a tapped button.
    if (psid && !tap && !ask) {
      const pending = crackAsk.get(psid);
      if (pending && Date.now() - pending.at < 6 * 3600_000 && !parseLine(text).model) {
        const w = crackWhereSaid(text);
        if (w) return crackTurn(origin, psid, pending.spec, w);
      }
    }
    if (ask?.both && !tap && !priorQuoteClaim(text)) {
      const pick = bothPick(text, ask.both);
      const pair = [itemOfSpec(ask.both.a), itemOfSpec(ask.both.b)].filter((i) => i.model && BOARD_BY_ID.has(i.model));
      if (pick && pair.length === 2) {
        clearAsk(psid);
        if (pick === "both") return bulkBlock(origin, pair, psid);
        const it = pick === "a" ? pair[0] : pair[1];
        const e = BOARD_BY_ID.get(it.model!)!;
        const st = { step: "", id: psid, model: it.model, storage: it.storage, condition: it.condition, carrier: it.carrier, opt: it.opt } as State;
        const nx = firstMissing(e, st);
        return nx === "price" ? priceBlock(origin, { ...st, id: psid } as State) : askBlock(origin, e, st, nx, psid);
      }
    }
    // A longer message is read as the condition only when it names one ("Back
    // glass is cracked and so is front glass ... nothing shows on the lcd"
    // went to the AI, 2026-12-09). Lowest wins, so cracked stays cracked.
    const nWords = text.split(/\s+/).length;
    const longCondition = !!ask && !!askEntry && ask.next === "condition" && nWords > 10 && nWords <= 30 && !!answerTo(askEntry, ask, text);
    // Locked to an Apple ID ("Is no looked but I forget apple pasword",
    // 2026-12-15): not a carrier answer. The team prices these by hand.
    if (ask && askEntry && ICLOUD_LOCK.test(text)) {
      clearAsk(psid);
      noteOffer(psid, icloudNote(askEntry.label));
      return aiTurn(origin, psid, text);
    }
    // "Can't erase the content." while a question waits: they don't have to.
    // Say so and ask the same question again (2026-12-27).
    if (ask && askEntry && ERASE_SAID.test(text) && !ERASE_DONE.test(text)) {
      return askBlock(origin, askEntry, ask.st, ask.next, psid, eraseHelp(askEntry) + " ");
    }
    // Damage named while another question waits: a real person prices it.
    if (ask && askEntry && ask.next !== "condition" && DAMAGE_SAID.test(text) && !parseLine(text).model) {
      clearAsk(psid);
      return priceBlock(origin, { ...ask.st, condition: "broken", id: psid } as State);
    }
    if (ask && askEntry && (nWords <= 10 || longCondition) && !parseLine(text).model && !priorQuoteClaim(text)) {
      if (ask.next === "carrier" && LOCKED_YES.test(text) && stepOptions(askEntry, "carrier").some((o) => o.key === "att")) {
        return askBlock(origin, askEntry, ask.st, "carrier", psid, "", { prompt: "Which carrier is it locked to?", omit: ["unlocked"] });
      }
      if (ask.next === "carrier" && LOCKED_NO.test(text) && stepOptions(askEntry, "carrier").some((o) => o.key === "unlocked")) {
        const filled = { ...ask.st, step: "", carrier: "unlocked" } as State;
        const nx = firstMissing(askEntry, filled);
        if (nx === "price") { clearAsk(psid); return priceBlock(origin, { ...filled, id: psid } as State); }
        return askBlock(origin, askEntry, filled, nx, psid);
      }
      // "New" / "nuevo" alone: still sealed, or opened and used? "Está nuevo"
      // from a seller who had used it two months was priced sealed, and "new"
      // went to the AI (2026-12-10).
      if (ask.next === "condition" && BARE_NEW.test(text) && stepOptions(askEntry, "condition").some((o) => o.key === "sealed")) {
        return askBlock(origin, askEntry, ask.st, ask.next, psid, "", { prompt: NEW_ASK, add: NEVER_USED_BTN });
      }
      // New but out of its box ("never used", "sin usar", "open box"): its
      // own answer, never Like New (2026-12-20).
      if (ask.next === "condition" && openBoxSaid(text, answerTo(askEntry, ask, text) || undefined)) {
        const filled = { ...ask.st, step: "", condition: OPEN_BOX } as State;
        const nx = firstMissing(askEntry, filled);
        if (nx === "price") { clearAsk(psid); return priceBlock(origin, { ...filled, id: psid } as State); }
        return askBlock(origin, askEntry, filled, nx, psid);
      }
      // "Used", after that question: now the normal condition buttons.
      if (ask.next === "condition" && USED_ONLY.test(text)) {
        return askBlock(origin, askEntry, ask.st, ask.next, psid, "Got it. ", { omit: ["sealed"] });
      }
      // A colour ("Bur" for Burgundy) answers no question: keep it for the
      // owner and ask again. It went to the AI, which answered an English
      // seller in Spanish (2026-12-10).
      if (COLOR_ONLY.test(text)) {
        void appendChatMsg(sidOf(psid), "note", `color: ${text.slice(0, 40)}`).catch(() => {});
        return askBlock(origin, askEntry, ask.st, ask.next, psid, "Got it. ");
      }
      const val = answerTo(askEntry, ask, text);
      if (val) {
        const filled = await skipKnownCarrier(psid, askEntry, { ...ask.st, step: "", [fieldFor(ask.next)]: val } as State);
        const nx = firstMissing(askEntry, filled);
        if (nx === "price") { clearAsk(psid); return priceBlock(origin, { ...filled, id: psid } as State); }
        return askBlock(origin, askEntry, filled, nx, psid);
      }
      // A size this device does not come in ("128GB" for an iPhone Duo): list
      // the sizes. It went to the AI, and the chat got lost (2026-12-15).
      if (ask.next === "storage" && /^\s*(?:it['’]?s\s+|the\s+\w+\s+is\s+)?\d+\s*(?:gb|tb|g|gigs?)?\s*[.!]*\s*$/i.test(text)) {
        const sizes = stepOptions(askEntry, "storage").map((o) => o.label);
        if (sizes.length > 1) return askBlock(origin, askEntry, ask.st, "storage", psid, "", { prompt: `The ${askEntry.label} comes in ${sizes.slice(0, -1).join(", ")} or ${sizes[sizes.length - 1]}. Which is yours?` });
      }
      // The answer to a different question of the same device ("Unlocked" when
      // asked the condition): keep it and ask this one again. It went to the AI,
      // which answered an English seller in Spanish (2026-12-13).
      const more = otherAnswers(askEntry, ask, text);
      if (more) { const nx = firstMissing(askEntry, more); if (nx !== "price") return askBlock(origin, askEntry, more, nx, psid, "Got it. "); }
      // "Locked" typed when asked the storage (2026-12-21): kept for the
      // carrier question, and this question asked again. It went to the AI.
      if (ask.next !== "carrier" && (LOCKED_YES.test(text) && /lock|bloque/i.test(text)) && stepOptions(askEntry, "carrier").some((o) => o.key === "att")) {
        markLocked(psid);
        return askBlock(origin, askEntry, ask.st, ask.next, psid, "Got it. ");
      }
      // The answer to a question already answered ("512GB" when asked the
      // condition, "256" when asked the carrier): ask this one again. The
      // AI answered "I guessed AT&T" to one of them (2026-12-21).
      if (nWords <= 4 && repeatsAnswer(askEntry, ask, text)) return askBlock(origin, askEntry, ask.st, ask.next, psid, "Got it. ");
      // Not sure of the storage, or "please look it up": the IMEI they sent
      // already has it (2026-12-15, a Galaxy S23 whose lookup said 256 GB).
      if (ask.next === "storage" && (UNSURE.test(text) || LOOK_IT_UP.test(text) || /\bimei\b/i.test(text)) && !WHICH_DEVICE.test(text)) {
        const fromImei = await imeiStorage(psid, askEntry);
        if (fromImei.key) {
          const filled = await skipKnownCarrier(psid, askEntry, { ...ask.st, step: "", storage: fromImei.key } as State);
          const nx = firstMissing(askEntry, filled);
          if (nx === "price") { clearAsk(psid); return priceBlock(origin, { ...filled, id: psid } as State); }
          return askBlock(origin, askEntry, filled, nx, psid, `Your IMEI shows ${STORAGE_DISPLAY[fromImei.key] || fromImei.key}.\n\n`);
        }
        return askBlock(origin, askEntry, ask.st, ask.next, psid, `${storageHelp(askEntry, fromImei.sent)}\n\n`);
      }
      if (UNSURE.test(text) && !WHICH_DEVICE.test(text)) return askBlock(origin, askEntry, ask.st, ask.next, psid, `${ASK_HELP[ask.next] || "No problem. Tap the closest one below."}\n\n`);
    }
    if (ask && !tap && UNSURE.test(text) && WHICH_DEVICE.test(text) && text.split(/\s+/).length <= 20) {
      clearAsk(psid);
      noteOffer(psid, "No price shown yet. The seller is not sure which device they have, and was just asked for the IMEI (dial *#06#) or the serial number. When it arrives, tell them the model in one short line, then ask only for what is still missing.");
      return sayAndListen(origin, IMEI_ASK);
    }
    if (ask && askEntry && !tap && !priorQuoteClaim(text)) {
      const named = parseTyped(typedLines(body.text)).filter((i) => i.model);
      const other = named.length === 1 && named[0].qty === 1 && named[0].model !== askEntry.id ? BOARD_BY_ID.get(named[0].model!) : undefined;
      // Only a bare model: a fully described device is simply a new quote.
      const bare = !!named[0] && !named[0].storage && !named[0].condition && !named[0].carrier;
      if (other && bare && named[0].raw.split(/\s+/).length <= 12) return bothBlock(origin, ask, askEntry, named[0], other, psid);
    }
    if (psid && !tap && !ask && unsureOfDevice(text)) {
      noteOffer(psid, "No price shown yet. The seller is not sure what device they have, and was just asked for the IMEI (dial *#06#). When it arrives, call check_imei, tell them the model in one short line, then ask only for what is still missing.");
      return sayAndListen(origin, IMEI_ASK);
    }
    if (ask && askEntry && !tap) {
      // Anything else typed while a question waits goes to the AI, which is
      // told what is on the table so it never asks what the device is.
      noteOffer(psid, `No price shown yet. The seller is pricing a ${askEntry.label}; the menu's buttons just asked them: "${stepPrompt(ask.next)}". Never ask what device it is. Answer what they said in one short line and ask that same question again.`);
    }
    if (psid && !tap && NOBODY_FOLLOWED_UP.test(text) && text.split(/\s+/).length <= 40) return waitingTurn(origin, psid, text);
    if (tap) { step = tap; if (tap === "menu") body.text = text; }
    else if (startsQuote(typedLines(body.text))) { step = "typed"; body.text = typedLines(body.text); }
    else if (!psid) return block("Thanks for the message. We'll get back to you shortly.", []);
    else return aiTurn(origin, psid, text, false);
  } else {
    // A wizard callback carrying typed text: note it so Default Reply's copy stands down.
    const typed = cleanTyped(body.text ?? body.phone);
    if (typed && (step === "ai" || step === "typed" || step === "lead")) markTurn(psidOf(body.id), typed);
  }

  // ---- a tap on the STATIC first message ----
  // The first message of the ManyChat flow is a fixed menu (Facebook ads need
  // a fixed first message with buttons), so its taps can't carry a payload.
  // The node sends the tapped caption as `text` instead; map it to the step
  // that button stands for. Anything unrecognised just shows the menu.
  if (step === "menu") {
    const t = String(body.text || "").replace(/^\{([\s\S]*)\}$/, "$1").toLowerCase();
    const cat: Cat | null = /iphone/.test(t) ? "iphone" : /galaxy|samsung/.test(t) ? "galaxy" : /ipad/.test(t) ? "ipad"
      : /consol|game/.test(t) ? "console" : /macbook/.test(t) ? "macbook" : null;
    if (/type it|several|varios/.test(t)) step = "type";
    else if (/something else|otra cosa/.test(t)) step = "other";
    else if (cat) { step = "line"; s.cat = cat; }
    else step = "cat";
  }

  // ---- category ----
  if (step === "cat") {
    // "Start over" under an offer, arriving twice.
    if (startOverTap && tapSeen(`c|${body.spec || ""}|${body.items || ""}`)) return SILENT();
    const cats: { key: Cat; label: string }[] = [
      { key: "iphone", label: "iPhone" },
      { key: "galaxy", label: "Samsung Galaxy" },
      { key: "ipad", label: "iPad" },
      { key: "console", label: "Game console" },
      { key: "macbook", label: "MacBook" },
    ];
    // No "type it" button: typing is always open, and the message says so.
    // The welcome is short and carries both languages, since nobody has
    // typed anything yet when they first see it.
    const qrs = [
      ...cats.map((c) => cb(origin, c.label, { step: "line", cat: c.key })),
      cb(origin, "Several devices", { step: "type" }),
      cb(origin, "Something else", { step: "other" }),
    ];
    return block("Top Cash Cellular: type or select your device to see its value. iPhone 13 and up, locked or unlocked.\n\nEscribe o selecciona tu equipo para ver su valor.", qrs);
  }

  // ---- fast path: wait for one typed message (a device, or a list) ----
  if (step === "type") {
    return blockAsk(TYPE_HINT, emc(origin, { step: "typed" }, "text"));
  }

  // ---- fast path: the typed message came back ----
  if (step === "typed") {
    const text = String(body.text || "").trim();
    const items = parseTyped(text).filter((i) => i.model);

    if (!items.length) {
      // A phone number with no device we know → hand-priced lead, keep their words.
      if (hasPhone(text)) {
        const rawName = String(body.name || ""), rawId = String(body.id || "");
        await recordManychatLead({
          spec: "other~~~~~~~", phone: text, note: text,
          name: rawName.includes("{{") ? "" : rawName, psid: rawId.includes("{{") ? "" : rawId,
        });
        return block("Thanks. A real person will text you an offer soon.", []);
      }
      const asker = psidOf(body.id);
      if (asker && /[a-z]{2,}/i.test(text)) return aiTurn(origin, asker, text);
      const guess = guessCategory(text);
      const qrs = [cb(origin, "Type it again", { step: "type" })];
      if (guess) qrs.push(cb(origin, "Pick it with buttons", { step: "line", cat: guess }));
      qrs.push(cb(origin, "Something else", { step: "other" }), restart(origin));
      return block("Sorry, we couldn't match that to a model. Try it like this: iPhone 15 Pro 256 good unlocked. Or use the buttons below.", qrs);
    }

    // "15 and I cloud locked" started the menu and asked the storage (2026-12-17);
    // "iPhone 15 great condition passcode lock" the same (2026-12-16). As
    // mid-menu: no quote, the team prices it by hand.
    if (items.length === 1 && ICLOUD_LOCK.test(text) && psidOf(body.id)) {
      const psid = psidOf(body.id);
      clearAsk(psid);
      noteOffer(psid, icloudNote(BOARD_BY_ID.get(items[0].model!)?.label || "phone"));
      return aiTurn(origin, psid, text);
    }
    if (items.length === 1 && items[0].qty === 1) {
      // One device: jump to the price, or to the first thing they left out.
      const it = items[0];
      const entry = BOARD_BY_ID.get(it.model!)!;
      const st: State = { step: "", model: it.model, storage: it.storage, condition: it.condition, carrier: it.carrier, opt: it.opt };
      const next = firstMissing(entry, st);
      if (!it.carrier && saysCarrierLocked(text)) markLocked(psidOf(body.id));
      if (next !== "price") return askBlock(origin, entry, st, next, psidOf(body.id), `${entry.label}. `);
      clearAsk(psidOf(body.id));
      Object.assign(s, st, psidOf(body.id) ? { id: psidOf(body.id) } : {});
      return priceBlock(origin, s);
    }

    return bulkBlock(origin, items, psidOf(body.id));
  }

  // ---- "something else" → grab the number, price by hand ----
  if (step === "other") {
    return blockAsk(
      "No problem. We buy more than what's on the list.\n\nReply with the best number to text you and what you have, and we'll send you an offer.",
      emc(origin, { step: "lead", spec: "other~~~~~~~" }, "phone", true),
    );
  }

  // ---- line (within a category) ----
  if (step === "line") {
    const cat = s.cat as Cat;
    const lines: string[] = [];
    for (const m of BOARD_MODELS) if (inCat(m, cat) && !lines.includes(m.line)) lines.push(m.line);
    const qrs = lines.slice(0, 10).map((ln) => {
      const inLine = BOARD_MODELS.filter((m) => inCat(m, cat) && m.line === ln);
      // A line with a single model skips the "which one exactly?" tap.
      if (inLine.length === 1) return cb(origin, ln, { cat, line: ln, model: inLine[0].id, step: firstMissing(inLine[0], {}) });
      return cb(origin, ln, { ...carry({ ...s, step: "" }), step: "model", line: ln });
    });
    qrs.push(restart(origin));
    // The one place the seller is asked about language: keep tapping and it
    // stays English; tap this and the rest of the quote is in Spanish.
    qrs.push(ctx.lang === "es" ? cb(origin, "English", { step: "line", cat, lang: "en" }) : cb(origin, "Español", { step: "line", cat, lang: "es" }));
    const noun = cat === "iphone" ? "iPhone" : cat === "galaxy" ? "Galaxy" : cat === "ipad" ? "iPad" : cat === "console" ? "console" : "MacBook";
    return block(`Which ${noun} do you have?`, qrs);
  }

  // ---- model (within a line) ----
  if (step === "model") {
    const cat = s.cat as Cat;
    const line = String(s.line || "");
    const models = BOARD_MODELS.filter((m) => inCat(m, cat) && m.line === line);
    const qrs = models.slice(0, 10).map((m) => {
      // Shorten the caption to the part past the line name ("Pro Max", "Pro"…).
      const short = m.label.replace(line, "").trim() || m.label;
      return cb(origin, short, { cat, line, step: firstMissing(m, {}), model: m.id });
    });
    qrs.push(restart(origin));
    return block("Which model exactly?", qrs);
  }

  // ---- price (all chips answered) → show it, then wait for the number ----
  if (step === "price") { clearAsk(psidOf(body.id)); return priceBlock(origin, s); }
  // "Show the result" under a lookup that was still running.
  if (step === "imei_wait") {
    const psid = psidOf(body.id);
    const imei = String(body.imei || "").replace(/\D/g, "");
    const tries = Number(body.tries) || 1;
    const model = psid && imei ? await knownImeiModel(psid, imei) : "";
    if (model) {
      const ans = await imeiAnswer(origin, psid, imei, model, await knownImeiCap(psid, imei));
      return ans || aiTurn(origin, psid, `What is IMEI ${imei}?`);
    }
    if (tries < 4 && imei && psid) return imeiWaitBlock(origin, psid, imei, tries);
    return sayAndListen(origin, "That lookup is taking too long. Tell us the model and storage and we'll price it, or our team will confirm it from the IMEI.");
  }
  if (step === "crack") {
    const psid = psidOf(body.id);
    const where = String(body.where || "");
    if (!psid || !CRACK_WHERE[where]) return blockAsk(TYPE_HINT, emc(origin, { step: "typed" }, "text"));
    return crackTurn(origin, psid, String(body.spec || ""), where);
  }
  if (step === "both") {
    clearAsk(psidOf(body.id));
    const items = [String(body.a || ""), String(body.b || "")].map(itemOfSpec).filter((i) => i.model && BOARD_BY_ID.has(i.model));
    if (items.length === 2) return bulkBlock(origin, items, psidOf(body.id));
    return blockAsk(TYPE_HINT, emc(origin, { step: "typed" }, "text"));
  }

  // ---- AI closer: a free-text turn ----
  if (step === "ai") {
    const psid = psidOf(body.id);
    const text = String(body.text || "").trim();
    if (!psid || !text) return sayAndListen(origin, "Thanks for the message. We'll get back to you shortly.");
    const byImei = await imeiTurn(origin, psid, text);
    if (byImei) return byImei;
    return aiTurn(origin, psid, text);
  }
  // ---- AI closer: fetch a reply that took longer than ManyChat waits ----
  if (step === "ai_wait") {
    const psid = psidOf(body.psid);
    const since = Number(body.since) || 0;
    const tries = Number(body.tries) || 0;
    const state = psid ? await readChat(sidOf(psid), since, 20).catch(() => null) : null;
    const reply = state?.msgs.filter((m) => m.role === "bot" && m.ts > since).pop()?.text;
    if (reply) return sayAndListen(origin, reply);
    if (tries >= 3) return sayAndListen(origin, "Thanks for your patience. We'll get back to you shortly.");
    return block("Still checking. One more moment.", [cb(origin, "Show the reply", { step: "ai_wait", psid, since: String(since), tries: String(tries + 1) })]);
  }

  // ---- lead capture (seller typed their number; external_message_callback) ----
  // ---- Proceed tapped under an offer: ask for the number ----
  if (step === "proceed") {
    if (tapSeen(`p|${body.spec || ""}|${body.items || ""}`)) return SILENT();
    return blockAsk("Great. What's the best number to text you?",
      emc(origin, { step: "lead", spec: String(body.spec || ""), items: body.items ?? "", offer: body.offer ?? "" }, "phone", true));
  }

  if (step === "lead") {
    const phoneRaw = String(body.phone || "");
    const spec = String(body.spec || "");
    const rawName = String(body.name || "");
    const rawId = String(body.id || "");
    const psid = psidOf(rawId);
    // Not a number but real words ("can you do more?", "where do we meet?"):
    // that's a question about the offer, so the AI closer answers it — with
    // the quote on the table — instead of asking for the number again.
    const back = { step: "lead", spec, items: body.items ?? "", offer: body.offer ?? "" };
    // "Yes" / "ok" / "I'll take the $440": they want to go ahead, so ask
    // for the number. "I'll take the $440." went to the AI, which said it
    // had no record of a $440 quote (2026-12-22). A lot still asking a
    // question asks it again instead: "Yes" to "What storage are they?"
    // skipped the price (2026-12-21).
    if (!hasPhone(phoneRaw) && (ACCEPT.test(phoneRaw) || THUMBS.test(phoneRaw))) {
      const lot = typeof body.items === "string" && body.items ? lotItems(body.items) : null;
      if (lot && lot.some((it) => lotMissing(it).length)) return bulkBlock(origin, lot, psid);
      const said = phoneRaw.match(/\$\s*([\d,]+)|\b(\d{2,5})\b/);
      const amount = said ? Number((said[1] || said[2]).replace(/,/g, "")) : null;
      const offered = lot ? await lotTotal(lot) : Number(body.offer) || (amount != null && spec ? await quoteState(itemOfSpec(spec)) : null);
      if (amount == null || amount === offered) return blockAsk("Great. What's the best number to text you?", emc(origin, back, "phone", true));
    }
    // No phone line ("Through here", "I don't have a phone line on",
    // 2026-12-21): the owner answers in Messenger instead of by text.
    if (psid && !hasPhone(phoneRaw) && NO_PHONE.test(phoneRaw)) return noPhoneTurn(origin, psid, spec, String(body.items || ""), body.offer);
    // A counter-offer ("$200?") is talk about the offer too, not a bad number (2026-12-13).
    if (psid && !hasPhone(phoneRaw) && (/[a-z]{2,}/i.test(phoneRaw) || /\$\s*\d/.test(phoneRaw) || /^\s*[?¿]+\s*$/.test(phoneRaw))) {
      const [model, storage, condition, carrier, opt, processor, memory, extras] = spec.split("~");
      if (condition === OPEN_BOX) {
        const ob = await openBoxQuote({ model, storage, carrier, opt, processor, memory, extras });
        if (ob.offer != null) {
          noteOffer(psid, `Offer $${ob.offer} for ${ob.specLine} (new, opened, never used), an automated estimate a real person reviews. No phone number given yet.`);
          await briefAi(psid, [{ spec: ob.specLine, offer: ob.offer }]);
        } else noteOffer(psid, `The seller's ${ob.label || "device"} is NEW, OPEN BOX (opened, never used). A real person prices it by hand: give no number for it and never price it as Like New. We are waiting on their phone number.`);
        return aiTurn(origin, psid, phoneRaw, true, back);
      }
      if (pricedByHand(condition)) {
        noteOffer(psid, notSureNote(BOARD_BY_ID.get(model)?.label || "device"));
        return aiTurn(origin, psid, phoneRaw, true, back);
      }
      const res = resolveGoSpec({ model, storage, condition, carrier, opt, processor, memory, extras });
      const offer = res.ok ? await goQuote(res.spec) : null;
      if (res.ok && offer != null) {
        noteOffer(psid, `Offer $${offer} for ${res.spec.specLine}, an automated estimate a real person reviews. No phone number given yet.`);
        await briefAi(psid, [{ spec: res.spec.specLine, offer }]);
      } else if (body.offer) noteOffer(psid, `Offer $${body.offer} shown by the wizard a moment ago. Not locked yet.`);
      return aiTurn(origin, psid, phoneRaw, true, back);
    }
    if (!hasPhone(phoneRaw)) {
      // That wasn't a number — ask once more, keeping the spec/offer.
      return blockAsk(
        "We didn't catch a phone number there. Please reply with your 10-digit number and a real person will text you.",
        emc(origin, { step: "lead", spec, items: body.items ?? "", offer: body.offer ?? "" }, "phone", true),
      );
    }
    // A 15-digit number alone is the IMEI, not a phone: keep it and ask for the number.
    const imei = String(body.imei || "").replace(/\D/g, "") || imeiSeen.get(psid) || "";
    // An IMEI as the phone shows it ("35 655262 134883 8") counts too.
    if (/^\D*\d{15}\D*$/.test(phoneRaw) || imeiIn(phoneRaw)) {
      // The last-minute save: the IMEI of a phone offered a locked price is
      // checked now, and an unlocked one re-priced (owner 2026-12-18).
      if (psid && LOCKED_CARRIERS.has(spec.split("~")[3] || "")) {
        const saved = await imeiTurn(origin, psid, phoneRaw, spec.split("~")[0]);
        if (saved) return saved;
      }
      return blockAsk("Got the IMEI. What's the best number to text you?",
        emc(origin, { step: "lead", spec, items: body.items ?? "", offer: body.offer ?? "", imei: phoneRaw.replace(/\D/g, "") }, "phone", true));
    }
    const r = await recordManychatLead({
      spec, phone: phoneOf(phoneRaw) || phoneRaw,
      items: typeof body.items === "string" ? body.items : "",
      // "Something else" sellers describe the device next to their number.
      note: [/[a-z]{3}/i.test(phoneRaw) ? phoneRaw : "", imei ? `IMEI ${imei}` : ""].filter(Boolean).join(" · "),
      also: psid && !body.items ? (await otherQuotes(psid, spec.split("~")[0])).join("; ") : "",
      name: rawName.includes("{{") ? "" : rawName,   // guard un-interpolated merge fields
      psid: rawId.includes("{{") ? "" : rawId,
    });
    if (psid) await briefAi(psid, r.quotes || [], r.contact, true);
    if (psid) forgetShown(psid);
    if (psid && r.offer != null) noteOffer(psid, `ACCEPTED: $${r.offer}, the wizard's automated estimate, number on file. A real person reviews it and texts them; they may still ask about it.`);
    // "When will yah send text" (2026-12-18): the seller is told a real
    // person texts them, the owner's own follow-up. The number is an
    // automated estimate he reviews (2026-12-24), so it is not called locked.
    // Owner, 2026-12-29: his own words after a deal ("I'll text you", "cash
    // or Zelle", "I'm mobile mostly north"), not a cheer.
    const textLine = r.offer != null
      ? `I'll text you shortly to go over the $${r.offer} and set up a quick meetup, cash on the spot.`
      : "I'll text you shortly with your exact offer and set up a quick meetup, cash on the spot.";
    // Carrier "Not sure" and no IMEI yet: it's needed to verify the carrier.
    const imeiBit = spec.split("~")[3] === "unknown" && !imei ? " Send your IMEI (dial *#06#) so we can verify the carrier." : "";
    // "Where are you located? <name> <number>" got the confirmation and no answer
    // (2026-12-18). The owner's own words: "Mostly meet north Austin area".
    const whereBit = /\b(where|located|location)\b|d[oó]nde|ubicad/i.test(phoneRaw) ? " I'm mobile, mostly north Austin, and we meet at a public spot." : "";
    return blockAsk(
      `Got it. ${textLine}${whereBit}${imeiBit}`,
      listen(origin),
    );
  }

  // ---- a chip step (storage / condition / carrier / connectivity / disc / proc / mem / extras) ----
  const entry = BOARD_BY_ID.get(String(s.model || ""));
  if (entry && (entry.steps as string[]).includes(step)) {
    return askBlock(origin, entry, carry(s), step as GoStep, psidOf(body.id));
  }

  // Fallback — unknown step, start over.
  return block("Let's start again.", [restart(origin)]);
}
