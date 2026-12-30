import { NextRequest, NextResponse } from "next/server";
import { PRICE_TABLE } from "../../data/prices";
import { stripNumberAsk, stripImeiAsk } from "../../lib/chat-cadence";
import { leadSourceLine } from "../../lib/lead-source";
import { clientGeo, AREA_WORDS } from "../../lib/geo";
import { PHONE_DISPLAY } from "../../lib/constants";
import { after } from "next/server";
import { notifyOwnerSms } from "../../lib/owner-sms";
import { clientIp, rateLimit } from "../../lib/rate-limit";
import { SELL_TOOLS, runQuote, runImeiCheck, looksBulk, slugToDisplay, luhnValid } from "../../lib/sell-tools";
import { appendChatMsg, readChat, takeoverStale, validSession, validGoSession } from "../../lib/gochat-store";
import { forwardSellerMessage } from "../../lib/takeover-forward";
import { stripLockVerdicts } from "../../lib/lock-verdict";
import { needsBinding, setOwnerCookie } from "../../lib/go-owner";
import { sendCapiLead, isTestConversion } from "../../lib/meta-capi";
import { normalizeStorage, canonicalCarrier, canonicalCondition } from "../../lib/quote";
import { NO_PRICE_MATCH } from "../../lib/price-match";
import { boxFor, boxRoom, isBoxClosed, joinable, openBox, openRoom } from "../../lib/go-box";
import { OPEN_BOX_WORDS, openBoxOffer } from "../../lib/open-box";
import { pricedByHand, notSureOwnerText } from "../../lib/not-sure";
import { ESTIMATE_CTL, ESTIMATE_SAID, estimateOff, stripEstimate, withEstimate } from "../../lib/estimate-line";
import { looksSpanish } from "../../lib/manychat-es";
import { BOARD_BY_ID } from "../../go/board";
import { saysFarFromAustin } from "../../lib/far-area";
import { fallbackReply as cannedReply, type FallbackCtx } from "../../lib/chat-fallback";
import { pickTier, saysMoney, wireFor } from "../../lib/ai-wire";
import { SHOP_ENABLED } from "../../lib/shop-flag";

const MC_API = "https://missioncontrolsdjg-production.up.railway.app";
const MC_KEY = process.env.MC_API_KEY || "";

// A short brush-off typed right after a price ("No thanks.", "no, I'm good",
// "pass", "too low", "I'll keep it", "no gracias"). The owner's rule is that
// this is pushback, not a goodbye — see the walk-away guarantee in POST.
const WALK_AWAY = /^\s*(?:ok(?:ay)?[,.]?\s*)?(?:no|nah|nope|no thanks?|no thank you|no,?\s*(?:i'?m|im)\s*(?:good|ok|fine)|(?:i'?m|im) good|(?:i'?ll|ill)?\s*pass|not interested|no gracias|paso|too low|that'?s (?:too |way )?low|(?:way |too )?low ?ball(?:ing)?|(?:i'?ll|ill) keep it|never ?mind|forget it|(?:i'?ll|ill) think about it|let me think(?: about it)?|no deal|not worth it|(?:i'?ll|ill) hold (?:on ?to) it)\b[^\n]{0,40}$/i;

// Hard ceiling on one invocation, background work included. The turn itself
// is budgeted at 45 s and every call it makes is bounded; the background
// tail (store writes, alerts, a slow IMEI lookup, triage) fits well inside
// this. A turn that ran to the platform's 300 s default (2026-09-22) was
// one stuck network call holding a function open for five minutes.
export const maxDuration = 120;

// Conversation model: two tiers, picked per turn in app/lib/ai-wire.ts
// (owner 2026-12-27: "use opus for photo or things that need and cheap one
// for messages … we have to save on cost"). Ordinary text turns run on the
// cheap model; a photo, an IMEI, a counter-offer or a long message runs on
// the smart one. Every $ figure the model says is still checked against the
// engine below, and a reply that fails goes out as the canned form,
// whichever tier wrote it. Each turn logs `[chat] tier=… model=… why=…`.
// Tool round-trips per turn. get_quote on several devices in one message is
// the realistic ceiling; 4 leaves room without letting a loop run away.
const MAX_TOOL_ROUNDS = 4;

// Photo messages: the /go upload route stores `IMG::<url>` in the thread and
// the client then posts the same string here so the model can SEE the device.
// The vision URL is validated against OUR EXACT blob store host — the store id
// is parsed from BLOB_READ_WRITE_TOKEN (`vercel_blob_rw_<storeId>_<secret>`),
// NOT a wildcard subdomain: the client supplies the whole history array, so a
// wildcard let an attacker point the model at an image in THEIR own Vercel
// Blob store. If the store id can't be parsed (token missing = uploads are
// broken anyway) no image passes — fail closed.
const BLOB_STORE_ID = (process.env.BLOB_READ_WRITE_TOKEN || "").match(/^vercel_blob_rw_([a-z0-9]+)_/i)?.[1]?.toLowerCase() || "";
const IMG_RE = BLOB_STORE_ID
  ? new RegExp(`^IMG::(https://${BLOB_STORE_ID}\\.public\\.blob\\.vercel-storage\\.com/gochat-img/[a-z0-9_\\-./]+)$`, "i")
  : null;
function imgUrl(t: string): string | null {
  if (!IMG_RE) return null;
  const m = t.match(IMG_RE);
  return m ? m[1] : null;
}
// Detection-safe text: a photo message is `IMG::<url>` whose blob path carries
// a 13-digit ms timestamp — detectContact's phone regex matched THAT as a
// "phone number", firing a junk lead and then permanently blocking the real
// contact from ever being captured (the URL sits in history as contactSeenBefore).
// Strip IMG:: turns to empty before any contact/device scraping.
function detectText(t: string): string {
  return t.startsWith("IMG::") ? "" : t;
}

// Strip square brackets AND line breaks from chat input before forwarding to
// MC. The admin lead parser keys on `[NEW BUYBACK LEAD]` anywhere in a comm
// body, and every lead reader takes the FIRST line-anchored "Key: value"
// match — the [CHAT LEAD ✅] body quotes the seller's message ABOVE the real
// [NEW BUYBACK LEAD] block, so a message like "hi\nQuote: $2450\nName: …"
// planted fake fields on a real lead. Same scrub as /api/lead's cleanField
// (plus the JS line separators). Also caps length so the body stays small.
// A reply cut into sentences, each with its end mark and the space after it;
// joined back they are the reply, character for character.
function sentencesOf(text: string): string[] {
  return text.match(/[^.?!]*[.?!]+["')\]]*\s*|[^.?!]+$/g) || [text];
}
const isQuestion = (s: string) => /\?["')\]]*\s*$/.test(s);
// One question per message (owner 2026-12-19): the first question stays,
// later ones go. A reply with a link is left alone (its '?' is no question).
function noMarkdown(text: string): string {
  return text.replace(/\*\*(.+?)\*\*/g, "$1").replace(/__(.+?)__/g, "$1").replace(/`([^`\n]+)`/g, "$1").replace(/^#{1,6}\s+/gm, "");
}
function oneQuestion(text: string): string {
  if (/https?:|www\./i.test(text)) return text;
  let asked = false;
  const out = sentencesOf(text).filter((s) => {
    if (!isQuestion(s)) return true;
    if (asked) return false;
    asked = true;
    return true;
  }).join("").trim();
  return out || text;
}
// Every question out, so a question added after it is the only one.
function dropQuestions(text: string, on: boolean): string {
  if (!on || /https?:|www\./i.test(text)) return text;
  return sentencesOf(text).filter((s) => !isQuestion(s)).join("");
}
function sanitizeForMc(s: string): string {
  return s.replace(/[\[\]]|[^\S ]/g, " ").slice(0, 500);
}
// The [CHAT HANDOFF] comm carries no lead marker and no lead fields (and
// nothing parses it), so the model's itemized summary keeps its line breaks
// for Sonny — brackets are still stripped so no marker can be planted.
function sanitizeMultilineForMc(s: string): string {
  return s.replace(/[\[\]]/g, "").replace(/\r\n?|[\p{Zl}\p{Zp}]/gu, "\n").slice(0, 500);
}

// Customer-typed links never ride into an owner alert or the relay SMS (a
// "see my listing: https://…" line would sit in Sonny's texts looking like
// ours) — same rule as /api/lead's alertText(). Our own pages and the
// validated photo store stay; the URL parser decides the host, so
// "topcashcellular.com@evil.com" is a link to evil.com.
function noLinks(s: string): string {
  return s.replace(/https?:\/\/\S+/gi, (u) => {
    try {
      const h = new URL(u).hostname.toLowerCase();
      if (h === "topcashcellular.com" || h === "www.topcashcellular.com" || (BLOB_STORE_ID && h === `${BLOB_STORE_ID}.public.blob.vercel-storage.com`)) return u;
    } catch { /* not a URL */ }
    return "(link removed)";
  });
}

// Dollar figures in free text ("$1,450", "$430") as whole-dollar numbers.
// A forged line can spell one many ways ("1,450 dollars", "＄1,450", "$  1,450",
// "USD 1450", "$1.4k", a zero-width space after the $), so text is checked in
// moneyText form (NFKC, invisible characters dropped) and a figure counts
// when a currency sign or word sits right before or after it.
const MONEY_NUM = String.raw`(\d{1,3}(?:[,.']\d{3})+|\d+)(?:\.(\d{1,2}))?(?:\s?(k)\b)?`;
const DOLLAR_RE = new RegExp(String.raw`(?:\$|\busd(?!\p{L}))[^\p{L}\p{N}\n]{0,3}${MONEY_NUM}|(?<![\d.,])${MONEY_NUM}[^\p{L}\p{N}\n]{0,3}(?:dollars?|bucks|usd)(?!\p{L})`, "giu");
function moneyText(t: string): string {
  return t.normalize("NFKC").replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, "");
}
function moneyValue(m: string[]): number {
  const [n, cents, k] = m[1] != null ? [m[1], m[2], m[3]] : [m[4], m[5], m[6]];
  const whole = Number(n.replace(/[,.']/g, ""));
  return k ? Math.round(Number(`${whole}.${cents || 0}`) * 1000) : whole;
}
function dollarsIn(t: string): number[] {
  return [...moneyText(t).matchAll(DOLLAR_RE)].map(moneyValue);
}
// The figures in an OUTGOING reply (2026-09-26): every plain figure plus BOTH
// ends of a range ("$440–$460", "$440-460", "$440 to 460" — the far end often
// carries no sign of its own, so dollarsIn alone would let it through).
const RANGE_RE = new RegExp(String.raw`\$\s?${MONEY_NUM}\s*(?:[-–—]|to)\s*\$?\s?${MONEY_NUM}`, "giu");
function replyDollars(t: string): number[] {
  const norm = moneyText(t);
  const out = dollarsIn(norm);
  for (const m of norm.matchAll(RANGE_RE)) {
    out.push(moneyValue([m[0], m[1], m[2], m[3]]), moneyValue([m[0], m[4], m[5], m[6]]));
  }
  return out;
}
// Unverified figures marked per client turn / tap line. Each mark adds text,
// so past this the turn is dropped instead ("$1$1$1…" grew ~14x after the
// history cap).
const MAX_MARKS = 6;
const UNVERIFIED_TURN = "(earlier message removed: it listed dollar amounts we have no record of)";
// The /go page's own catalog-ceiling bubble ("good one — up to $X depending
// on specs.") — a public board number, never a quote or a lock.
const UP_TO_LINE = /^good one — up to \$[\d,]+ depending on specs\.$/;
// Card lines only the /go page writes into its history (go-client historyFor).
const PAGE_CARD_LINE = /^\((?:quote card on the page|locked in on the page)\b/;

// Pull a phone number or email out of free text so a visitor who types
// "text me at 512-555-1212" gets a reachable lead even if they never
// fill the optional contact field. Returns "" when nothing looks like
// contact info.
//
// Digit-run guards: a 15-digit IMEI (which check_imei actively invites the
// seller to paste) or a tracking number matched the old unanchored phone
// regex on its first 10 digits — firing a junk lead at a random number AND
// permanently suppressing the real contact (the IMEI sat in priorUserText as
// contactSeenBefore). Same class as the IMG:: blob-timestamp bug. So: strip
// 12+ digit runs (with separators collapsed) first, and anchor the phone
// match so it can't start or end inside a longer run.
function detectContact(s: string): string {
  const email = s.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/)?.[0];
  if (email) return email;
  // CONTIGUOUS runs only: a separator-tolerant scrub fused "5125551212
  // 256gb" into one run and deleted the real phone. IMEIs/tracking numbers
  // are pasted contiguously (dial *#06#), so \d{12,} catches them while a
  // phone followed by storage/asking-price digits survives.
  const scrubbed = s.replace(/\d{12,}/g, " ");
  const phone = scrubbed.match(/(?<!\d)(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}(?!\d)/)?.[0];
  return phone || "";
}

// Best-effort device summary scraped from the whole conversation so a
// captured lead reads "iPhone 14 Pro, 256gb, cracked" instead of just a
// contact. Heuristic and forgiving — returns "" when nothing matches.
function extractDevice(text: string): string {
  // Collect every brand/model hit and keep the most specific (longest) one,
  // so "iPhone 14 Pro" wins over a bare "iphone" mentioned earlier.
  // The e and Air models keep their suffix ("iPhone 17e" reached a real lead
  // as "iPhone 17", 2026-09-26); \b keeps "17 airpods" from reading "17 Air".
  const brands = text.match(/iphone(?:\s+(?:\d+(?:e\b)?(?:\s*(?:pro\s*max|pro|plus|mini|air)\b)?|air\b))?|galaxy\s*[a-z]?\s*\d*\s*(?:ultra|plus|fe)?|samsung|pixel\s*\d*|macbook(?:\s+(?:air|pro))?(?:\s+\d{2}")?|ipad(?:\s+(?:pro|air|mini))?|imac|mac\s*mini|playstation\s*\d?|ps[45]|xbox(?:\s+series\s*[sx])?|nintendo\s*switch|switch|apple\s*watch|airpods/gi) || [];
  const brand = brands.map((b) => b.trim()).sort((a, b) => b.length - a.length)[0];
  if (!brand) return "";
  const storage = text.match(/\b\d{2,4}\s?(?:gb|tb)\b/i)?.[0];
  const condition = text.match(/cracked|shattered|broken|water\s*damage|won'?t\s*(?:turn on|boot|charge)|mint|like\s*new|brand\s*new|excellent|good|fair|poor|scratched|dented/i)?.[0];
  return [brand, storage, condition].filter((s): s is string => !!s).map((s) => s.trim().replace(/\s+/g, " ")).join(", ");
}

// Hard bounds — input size + history depth — keep Anthropic cost
// bounded if someone scripts the endpoint. Real chat messages from the
// widget are well under 1KB; a 2KB cap is forgiving without inviting
// abuse. History is the recent turn list we replay for context — 12
// is plenty (~6 exchanges) and matches the widget's UI scroll.
const MAX_MESSAGE_LEN = 2000;
// 40 turns (was 12): a two-phone seller's first quote fell out of the window
// by the time the second phone was priced, and the bot asked to re-quote it
// (live thread go-fb1-l2x81pm9, 2026-09-11). Turns are short; the static
// prompt is cached, so the extra input cost is small.
const MAX_HISTORY_LEN = 40;
// ...but a scripted payload can make all 40 turns 2KB each (~80KB, resent on
// every tool round). Oldest turns beyond this character budget are dropped —
// real threads sit well under it, and the QUOTES ALREADY GIVEN line carries
// old numbers regardless of the window.
const MAX_HISTORY_CHARS = 16_000;
// Newest store records read per turn (content fetches).
const STORE_READ_CAP = 160;
// ...plus up to this many older notes: CONTACT/LOCKED/GEO and the quote
// notes must survive a long chat (~12 notes per tapped device).
const STORE_NOTE_CAP = 240;
// Whole-turn budget for the model loop (measured from the request start): a
// stuck model call, a slow Sickw lookup or an MC stall used to leave the
// seller on typing dots until the platform timeout — and the turn was never
// stored. Past it the loop stops and the seller gets what we have.
const TURN_BUDGET_MS = 45_000;
// A check_imei lookup that takes longer than this doesn't hold the reply;
// it finishes in the background and its owner note still lands.
const IMEI_WAIT_MS = 10_000;
// Same neutral wording runImeiCheck gives the model when Sickw can't answer.
const IMEI_NEUTRAL_REASON = "the lookup couldn't run right now — keep going; say only that the team will confirm the model on their end (never 'not clean', 'flagged' or anything that sounds like a lock or blacklist), and don't ask for the IMEI again; you have NO result, so never say what the IMEI 'comes back as' or name a model or brand from it — not even the one the seller mentioned";

// Every phone with a price row, by family, newest generation first — built
// once at module load from PRICE_TABLE (see INSTANT-PRICE CATALOG fact).
const INSTANT_CATALOG = (() => {
  const fam: Record<string, string[]> = {};
  for (const id of Object.keys(PRICE_TABLE)) {
    if (!/^(ip|gs|gz|gnote|px)/.test(id)) continue;
    const label = slugToDisplay(id);
    if (label === id) continue;
    const f = label.startsWith("iPhone") ? "iPhone" : label.startsWith("Galaxy Z") ? "Galaxy Z" : label.startsWith("Galaxy Note") ? "Galaxy Note" : label.startsWith("Galaxy") ? "Galaxy S" : "Pixel";
    (fam[f] ||= []).push(label);
  }
  const gen = (l: string) => Number(l.match(/\d+/)?.[0] || 0);
  return ["iPhone", "Galaxy S", "Galaxy Z", "Galaxy Note", "Pixel"].filter((f) => fam[f]).map((f) => `${f}: ${fam[f].sort((a, b) => gen(b) - gen(a) || a.localeCompare(b)).join(", ")}`).join(" · ");
})();

type ChatPayload = { message?: unknown; history?: unknown; contact?: unknown; mode?: unknown; sessionId?: unknown; fbp?: unknown; fbc?: unknown; src?: unknown; landed?: unknown; turnId?: unknown; wizard?: unknown; asking?: unknown; lang?: unknown };

// One reply per client turn. The /go client retries a dropped fetch once,
// and on a phone a request that reached us but lost its response looks
// exactly like one that never arrived — so the retry re-ran the turn: the
// seller's line stored twice, two model replies, two bills. The client
// stamps every turn with an id and reuses it on the retry; a repeat waits
// for (or gets) the first run's reply. Per instance, best-effort — a retry
// that lands on another instance runs as before.
const TURN_MAX = 300;
const turns = new Map<string, Promise<unknown>>();

export async function POST(req: NextRequest) {
  let payload: ChatPayload;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  // `null`, a string or an array parse as JSON and used to throw at
  // payload.turnId below — a 500 for a body that is simply not a chat turn
  // (2026-09-26). Only an object is one.
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const turnId = typeof payload.turnId === "string" ? payload.turnId.replace(/[^\w-]/g, "").slice(0, 64) : "";
  const seen = turnId ? turns.get(turnId) : undefined;
  if (seen) {
    const body = await seen;
    if (body) return NextResponse.json(body);
  }
  const run = handleTurn(req, payload);
  if (turnId) {
    if (turns.size >= TURN_MAX) turns.delete(turns.keys().next().value as string);
    // Only a good reply is worth replaying; a failure lets the retry run.
    turns.set(turnId, run.then((r) => (r.ok ? r.clone().json() : null)).catch(() => null));
  }
  return run;
}

async function handleTurn(req: NextRequest, payload: ChatPayload): Promise<NextResponse> {
  const turnDeadline = Date.now() + TURN_BUDGET_MS;
  // Which model tier answered, for the log lines below (set once picked).
  let tierTag = "";
  const rawMessage = typeof payload.message === "string" ? payload.message : "";
  if (!rawMessage.trim()) {
    return NextResponse.json({ error: "message required" }, { status: 400 });
  }

  const ip = clientIp(req);
  const message = rawMessage.slice(0, MAX_MESSAGE_LEN);
  // A photo turn. `msgImg` is the VALIDATED store URL (vision + label); it's
  // null for a forged/off-store IMG::. `isImgMsg` is the bare prefix: the
  // upload route already stored the real photo blob, and we must NEVER store
  // ANY client IMG:: here — a forged `IMG::https://evil/x.gif` that slipped
  // into the store would render as an external <img>/<a> beacon (or a
  // javascript: href) in the authenticated admin console. So the store guards
  // below key on isImgMsg, and a forged one collapses to a plain label.
  const msgImg = imgUrl(message);
  const isImgMsg = message.startsWith("IMG::");
  const displayMessage = msgImg ? `(sent a photo) ${msgImg}` : isImgMsg ? "(sent a photo)" : message;
  // Stable per-conversation id from the widget so all of one chat's leads
  // thread together in Mission Control instead of scattering into N comms.
  const sessionId = (typeof payload.sessionId === "string" ? payload.sessionId : "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24);
  // Where this chat started: the page mints src (fb1 = Meta ad, gads = Google
  // Ads click, fb/ig = social click, site = direct) and sends the landing
  // path — both ride on the lead so Sonny sees "Facebook ad" vs "Google Ads"
  // vs "Site visit · /sell-macbook-austin" (2026-09-12).
  const geo = clientGeo(req);
  const srcTag = (typeof payload.src === "string" ? payload.src : "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 10);
  // What the Messenger wizard has on the table right now (the offer it just
  // showed). Only the wizard itself may pass it: it calls this route
  // in-process and proves it with the server's own token.
  const wizKey = process.env.MANYCHAT_TOKEN || "";
  const wizardCtx = wizKey && req.headers.get("x-wizard-key") === wizKey && typeof payload.wizard === "string" ? payload.wizard.slice(0, 600) : "";
  // What the button menu already has when a picture arrives mid-menu.
  const wizardAsk = wizKey && req.headers.get("x-wizard-key") === wizKey && typeof payload.asking === "string" ? payload.asking.slice(0, 300) : "";
  // The language the wizard has seen the seller write in (Messenger only).
  const wizardLang = wizKey && req.headers.get("x-wizard-key") === wizKey && (payload.lang === "en" || payload.lang === "es") ? payload.lang : "";
  const landedPath = (typeof payload.landed === "string" ? payload.landed : "").replace(/[^a-zA-Z0-9_\-/?=&.]/g, "").slice(0, 80);
  // "human" mode = the visitor tapped "Talk to a human", so Theot runs the
  // warm concierge lead-capture flow and the lead is flagged for a real
  // teammate to follow up.
  const isHumanHandoff = payload.mode === "human";

  // Live-takeover gate — checked BEFORE the AI-path rate limit on purpose:
  // a takeover turn does no Anthropic/MC/SMS work, and dropping a seller's
  // message mid-negotiation with the owner is the one loss this feature
  // cannot afford. It has its own (generous) bucket instead.
  //
  // after=0 (full read, not just flags): the store is the AUTHORITATIVE
  // conversation record, and we reuse it below to (a) rebuild model history
  // when the client's copy is lost/short (FB in-app webview reloads wipe
  // component state — a live seller got re-asked specs three turns running
  // because every request arrived with empty history), (b) feed the guided
  // funnel's note breadcrumbs (quote shown / LOCKED / CONTACT) into the
  // model's context, and (c) dedupe contact capture beyond the 12-turn
  // client window.
  const live = validSession(sessionId) && rateLimit(`chat-gate:${ip}`, 80, 5 * 60_000).ok
    ? await readChat(sessionId, 0, STORE_READ_CAP, STORE_NOTE_CAP)
    : null;
  // Expire an abandoned takeover: Sonny idle 2h+ = the bot resumes, instead
  // of a returning seller typing into permanent silence.
  const takeoverExpired = !!live && takeoverStale(live);
  // after() only waits for a promise the callback RETURNS — a `{ void p; }`
  // body resolves at once and the blob put can be cut off when the function
  // is frozen. Every store write below returns its promise for that reason.
  if (takeoverExpired) after(() => appendChatMsg(sessionId, "ctl", "takeover:off"));
  if (live?.takeover && !takeoverExpired) {
    // AWAITED: during a takeover this put is the ONLY record of the seller's
    // message — Sonny's console reads it from the store.
    if (!isImgMsg) await appendChatMsg(sessionId, "user", message);
    // He answers Messenger from Facebook's app, not the console: pass the
    // seller's words on so a quiet bot never means an unread message.
    if (!isImgMsg) after(() => forwardSellerMessage(sessionId, message, live.handedOff ? "handoff" : "takeover"));
    return NextResponse.json({ takeover: true, reply: null });
  }

  // BINDING (2026-09-26): a first turn on a session with no records — or
  // with only this turn's own photo(s), stored by the upload route a moment
  // ago — comes from the browser that minted the id, and the reply sets its
  // owner cookie (app/lib/go-owner). A session anyone else has written to
  // is never handed out here.
  const bindFirstTurn = !!live && validGoSession(sessionId)
    && (live.lastTs === 0 || (live.msgs.length > 0 && live.msgs.every((m) => m.role === "user" && m.text.startsWith("IMG::"))))
    && needsBinding(req, sessionId);
  const bound = (res: NextResponse) => { if (bindFirstTurn) setOwnerCookie(res, sessionId); return res; };

  // Throttle the AI path BEFORE any costly work (Anthropic tokens, an MC
  // post per message, an owner SMS). On a soft trip we return a friendly 200
  // so a fast-typing human isn't shown an error, but we skip all the
  // fan-out. ~25 msgs / 5 min is generous for real chat.
  if (!rateLimit(`chat:${ip}`, 25, 5 * 60_000).ok) {
    return NextResponse.json({ reply: "give me a few seconds to catch up, then send that again." });
  }

  const rawHistory = Array.isArray(payload.history) ? payload.history : [];
  const clientTurns = rawHistory
    .slice(-MAX_HISTORY_LEN)
    .filter((m): m is { from: string; text: string } =>
      !!m && typeof m === "object" &&
      typeof (m as { from?: unknown }).from === "string" &&
      typeof (m as { text?: unknown }).text === "string",
    )
    .map((m) => ({ from: m.from, text: m.text.slice(0, MAX_MESSAGE_LEN) }));

  // The server-side store is the authoritative record of this conversation.
  // When it holds MORE turns than the client sent, the client's copy is lost
  // or short (FB in-app webview reloads wipe React state mid-chat; the model
  // then re-asked specs the seller already gave) — rebuild history from the
  // store instead. A padded payload still wins the length vote, so forged
  // "bot promises" are handled by the dollar check below, not by this.
  // Owner messages ride as assistant turns so the bot never contradicts what
  // Sonny told the seller.
  const storeTurns = (live?.msgs || [])
    .filter((m) => m.role === "user" || m.role === "bot" || m.role === "owner")
    .map((m) => ({ from: m.role === "user" ? "user" : "bot", text: m.text.slice(0, MAX_MESSAGE_LEN) }));
  // The current photo turn is already in the store (the upload route appends
  // it before the client calls us) — drop a trailing duplicate of the
  // in-flight message so it doesn't ride twice.
  if (storeTurns.length && storeTurns[storeTurns.length - 1].from === "user" && storeTurns[storeTurns.length - 1].text === message) {
    storeTurns.pop();
  }
  // Guided-funnel breadcrumbs (note role): "quote shown: … → $X", "LOCKED: …",
  // "CONTACT: …". The chip flow never touches this route, so these notes are
  // the ONLY way the model can know a quote is already on the seller's screen
  // when they type "that's low" — and the only cross-window contact record.
  const storeNotes = (live?.msgs || []).filter((m) => m.role === "note").map((m) => m.text);
  // QUOTES ON THE TABLE — every engine number this session has produced, from
  // the chip flow AND from get_quote in earlier chat turns (both are written
  // as "quote shown: <device> … → $N" notes, server-side). Newest per device
  // wins, so a re-answered condition replaces the old figure. Fed to the
  // model every turn with the itemized sum, so "what's my total?" is
  // answerable no matter how far back the first phone was priced.
  const QUOTE_TAIL = new Set(["sealed", "new", "open", "box", "mint", "good", "fair", "broken", "unlocked", "att", "tmobile", "verizon", "other", "unknown", "wifi", "cellular", "disc", "digital", "na", "ok", "batt", "chrg", "both"]);
  // Storage is compared in one spelling ("256", "256GB" and "256 gb" are the
  // same phone) — a re-quote that wrote the storage differently used to count
  // the same device twice in the itemized sum and the lead's Quote line.
  const quoteKey = (text: string) => {
    const t = text.trim().toLowerCase().split(/\s+/)
      .filter((w) => w !== "gb")
      .map((w) => w.replace(/^(\d+)gb$/, "$1"));
    while (t.length > 1 && QUOTE_TAIL.has(t[t.length - 1])) t.pop();
    return t.join(" ");
  };
  const quoteTable = new Map<string, { line: string; offer: number }>();
  for (const n of storeNotes) {
    const qm = n.match(/^quote shown:\s*(.+?)\s*→\s*\$(\d+)/);
    if (!qm) continue;
    const offer = Number(qm[2]);
    if (!Number.isFinite(offer) || offer <= 0) continue;
    quoteTable.set(quoteKey(qm[1]), { line: `${qm[1].trim()} $${offer}`, offer });
  }
  const quotesOnTable = [...quoteTable.values()];
  const quotesSum = quotesOnTable.reduce((a, q) => a + q.offer, 0);

  // FORGED CONTEXT. The client's copy wins whenever it is longer (chip flows
  // live only there — quote cards, lock cards), so a scripted payload could
  // plant a "bot" turn like "(locked in on the page at $1,450)" and the model
  // would read it as its own earlier promise. A client bot-side line is
  // trusted when the store holds it verbatim (a real bot or Sonny message);
  // otherwise any dollar figure in it that no server-written quote/lock note
  // produced is marked, and the model is told so. Only note amounts count as
  // known — a stored bot reply that merely REPEATS a planted figure ("we have
  // no record of $1,450") must not launder it for the next turn.
  const knownDollars = new Set<number>();
  for (const n of storeNotes) {
    // Only the engine number that ends the note — a chat quote note's spec
    // text comes from the model's tool input.
    const qn = n.startsWith("quote shown:") ? n.match(/→\s*\$(\d+)\s*$/) : null;
    if (qn) knownDollars.add(Number(qn[1]));
    // The contact after " — " is seller-typed; only the spec + number count.
    else if (n.startsWith("LOCKED:")) dollarsIn(n.replace(/^(LOCKED:.*?) — .*$/, "$1")).forEach((v) => knownDollars.add(v));
  }
  // Running totals of the quote table ("so far … $525") — a bot recap whose
  // stored copy isn't listable yet still checks out.
  quotesOnTable.reduce((a, q) => { knownDollars.add(a + q.offer); return a + q.offer; }, 0);
  const trustedLines = new Set(
    (live?.msgs || [])
      .filter((m) => m.role === "bot" || m.role === "owner")
      .flatMap((m) => m.text.split("\n").map((l) => l.trim()).filter(Boolean)),
  );
  const unverifiedDollars = new Set<number>();
  // One client-written line: figures no note produced are marked (in the
  // normalized spelling the check read, never longer than the line as sent)
  // and collected in `vals`. A line with none comes back untouched.
  const markLine = (raw: string, vals: number[]) => {
    const norm = moneyText(raw);
    const unknown = dollarsIn(norm).filter((v) => !knownDollars.has(v));
    if (!unknown.length) return raw;
    vals.push(...unknown);
    return norm.slice(0, raw.length).replace(/[\uD800-\uDBFF]$/, "")
      .replace(DOLLAR_RE, (...m: string[]) => (knownDollars.has(moneyValue(m)) ? m[0] : `${m[0]} (no record of this amount)`));
  };
  // No store record (no/invalid session: never stored or shown in the
  // console) leaves the client copy as it was. A read that hit its record cap
  // is still checked — notes are read past the cap (STORE_NOTE_CAP), and a
  // script can fill the cap on purpose. The page's own cards are never
  // trusted by a text match (the bot could be talked into echoing one);
  // their figures must come from a quote or lock note.
  const markUnverified = (text: string) => {
    const vals: number[] = [];
    const out = text.split("\n").map((l) => {
      const t = l.trim();
      if (!t || UP_TO_LINE.test(t)) return l;
      return trustedLines.has(t) && !PAGE_CARD_LINE.test(t) ? l : markLine(l, vals);
    }).join("\n");
    return vals.length > MAX_MARKS ? { text: UNVERIFIED_TURN, vals: [] } : { text: out, vals };
  };
  // CLIENT BOT LINES (2026-09-26): a bot line the store doesn't hold is the
  // page's own card/chip text or a forgery, and the dollar marking above only
  // catches figures ("we pick up at your house" rode in as the bot's own
  // words). Once the store holds a bot turn, client bot lines outside it are
  // dropped — the tap-flow notes and the quote table carry the page's
  // context server-side. Before the first stored bot turn (the reply is
  // stored after the response, so turn two can race it) they stay, marked.
  const storeHasBot = (live?.msgs || []).some((m) => m.role === "bot");
  const clientBotLines = (text: string): { text: string; vals: number[] } => {
    if (!storeHasBot) return markUnverified(text);
    const kept = text.split("\n").filter((l) => { const t = l.trim(); return !!t && trustedLines.has(t) && !PAGE_CARD_LINE.test(t); });
    return { text: kept.join("\n"), vals: [] };
  };
  // Marked BEFORE the character cap, so the cap bounds what the model gets.
  const history = storeTurns.length > clientTurns.length
    ? capHistoryChars(storeTurns.slice(-MAX_HISTORY_LEN))
    : capHistoryChars(clientTurns.map((m) => (m.from === "user" || !live ? { ...m, vals: [] as number[] } : { from: m.from, ...clientBotLines(m.text) })))
        .map(({ vals, ...m }) => { vals.forEach((v) => unverifiedDollars.add(v)); return m; })
        // A client bot turn whose every line was dropped is no turn at all.
        .filter((m) => m.text.trim().length > 0);
  // The Messages API requires the first message to be a user turn. A
  // store-rebuilt thread can lead with an owner/bot message (guided-only
  // session Sonny messaged first) — trim leading non-user turns or the API
  // 400s and every reply degrades to the canned fallback.
  while (history.length && history[0].from !== "user") history.shift();

  const storeContactNote = storeNotes.some((t) => t.startsWith("CONTACT: "));
  // Where the visitor is. The first turn writes a server-only GEO: note (the
  // console, the lead and the funnel read it); later turns reuse it, so a
  // seller who started in Houston stays "Houston" even on a VPN hop.
  const geoNote = [...storeNotes].reverse().find((t) => t.startsWith("GEO: "));
  const geoLabel = geoNote ? geoNote.slice(5).split(" · ")[0] : geo.label;
  const geoArea = (geoNote?.match(/· area=(metro|tx|us|intl|unknown)/)?.[1] as typeof geo.area | undefined) || geo.area;
  if (!geoNote && validSession(sessionId) && geo.area !== "unknown") after(() => appendChatMsg(sessionId, "note", `GEO: ${geo.label} · area=${geo.area}`));
  // What the seller says beats the IP, and Messenger has no IP location at
  // all: "I'm in the Victoria Texas area" (2026-12-26) is a seller to send
  // the free shipping label, not a meetup.
  const saidFar = saysFarFromAustin(detectText(message)) || history.some((h) => h.from === "user" && saysFarFromAustin(h.text));
  const sellerArea: typeof geoArea = saidFar && (geoArea === "unknown" || geoArea === "metro") ? "tx" : geoArea;
  const sellerPlace = saidFar && sellerArea !== geoArea ? "where the seller says they are, outside the Austin area" : geoLabel;
  const funnelNotes = storeNotes
    // Server-authored notes only. "seller left…" is written by the client
    // (chat-sync POST) — a forged one could put words in the model's mouth.
    // Quotes are handled separately above (quotesOnTable).
    .filter((t) => /^LOCKED:/.test(t))
    .slice(-6);
  // KEYWORD LINKS + WIDGETS. Sonny 2026-09-12: "make the bot provide links
  // when they say key words like 'i wanna ship'". The link goes in the
  // reply; for a seller who already locked a quote, "ship" also opens the
  // address form that mints the FedEx label right here (no "we'll text you
  // for the address" round trip).
  const msgText = detectText(message);
  const hasLock = storeNotes.some((t) => t.startsWith("LOCKED:"));
  // Devices already locked in this session, keyed like the quote table
  // (model + storage). A chat quote for one of these never re-offers the lock
  // form; any other device — the seller's #2, #3 — gets its own card + lock
  // (Sonny 2026-09-24: make it easy to sell multiple phones in the chat).
  const lockedKeys = new Set(
    storeNotes
      .filter((t) => t.startsWith("LOCKED:"))
      .map((t) => quoteKey(t.slice("LOCKED:".length).split(" — ")[0].replace(/\s*(\$\d+|\(manual\))\s*$/, ""))),
  );
  // "i also have an ipad" after a lock is a NEW device: open its tile picker.
  const namesAnother = /\b(another|also|too|as well|second|2nd|one more|other one|plus)\b/i;
  // A label belongs to the lock it was minted for (same rule as
  // /api/go/label): after "got another one?" locks device #2, device #1's
  // label must not stand in for it — "ship it" opens the form for #2.
  const lastLockTs = (live?.msgs || []).reduce((t, m) => (m.role === "note" && m.text.startsWith("LOCKED:") && m.ts > t ? m.ts : t), 0);
  const labelNoteRaw = (live?.msgs || [])
    .filter((m) => m.role === "note" && m.ts >= lastLockTs && m.text.startsWith("LABEL: "))
    .pop()?.text;
  // BOX MODEL (2026-09-30, go-fb1-a91elato): one label covers one box and one
  // box takes several devices — the bot promised a second label "first thing
  // in the morning" for a phone that was already on the first one.
  const noteRecs = (live?.msgs || []).filter((m) => m.role === "note").map((m) => ({ ts: m.ts, text: m.text }));
  // A lock ADDED to a box the seller then said already shipped (BOX-CLOSED
  // goes in before the new print) whose new print failed (2026-09-30,
  // review): that box is no label of theirs — the bot called it their label
  // with room for more. Unlabeled: the shipform and labelFailed apply.
  const rawTracking = labelNoteRaw?.match(/tracking=(\S+)/)?.[1] || "";
  const joinedClosed = !!labelNoteRaw && / joined=1\b/.test(labelNoteRaw) && isBoxClosed(noteRecs, rawTracking);
  const labelNoteText = joinedClosed ? undefined : labelNoteRaw;
  const labelNote = labelNoteText?.match(/tracking=(\S+) url=(https:\/\/\S+)/);
  // What the label on file covers, open box or not (the card said "box the
  // device" with two phones on it).
  const labelBox = labelNote ? boxFor(noteRecs, labelNote[1]) : null;
  const wantsMeet = /\b(meet ?up|meet you|in person|local(ly)?|cash in hand|same day cash)\b/i.test(msgText);
  // Box words ("same box?", "do I need a second label?") after a lock are a
  // shipping question — never beside a meetup ask ("meet up for both
  // together"), and never about the retail box ("comes with the original box").
  // Shipping-shaped phrases only (2026-09-30, review): a bare "box" /
  // "together" fired on "it's still sealed in the box", "no box" and "can I
  // bring both together tomorrow", and pulled the meetup chip off the page.
  const RETAIL_BOX = /\b(original|retail|factory|apple)\s+box(es)?\b|\b(comes?|came) with (the |its |a |an )?box(es)?\b|\bbox (and|&|\+|with) (the )?(charger|cable|cord|accessories|papers|receipt)\b|\bno box(es)?\b|\b(still|sealed|new|brand new) in (the |its |a )?box\b|\bha(ve|s|ving) (the |its |a |an )?(original )?box(es)?\b|\b(lost|lose|threw (away|out)|tossed|thrown (away|out)|misplaced|don'?t have|do not have|didn'?t keep) (the |its |my |a |an )?(original )?box(es)?\b/gi;
  const BOX_ASK = /\b(same|one|single|another|second|2nd|new|separate)\s+(box|package|label)(e?s)?\b|\b(my|that|first)\s+(box|label)(e?s)?\b|\b(ship|send|mail|pack|put)\b(?!.{0,25}\b(price|prices|offer|offers|quote|quotes|deal)\b).{0,25}\b(together|same box|one box)\b|\b(in|into)\s+(the\s+|my\s+)?(same|one)\s+box\b/i;
  // Only with a box to talk about and a handoff that isn't a meetup
  // (2026-09-30, review): "should I bring my box?" after the Austin chip
  // opened the address form for a meetup seller.
  const meetChosen = noteRecs.some((n) => n.ts >= lastLockTs && /^HANDOFF-CHOICE: local meetup/.test(n.text));
  const wantsBox = hasLock && !wantsMeet && !meetChosen && (!!labelNote || !!openBox(noteRecs)) && BOX_ASK.test(msgText.replace(RETAIL_BOX, " "));
  // "that box already shipped" over a lock that was ADDED to an earlier box
  // (2026-09-30, review): the label card shows with its "my box already
  // shipped — new label" button — typed text never opens the new-label form.
  // A statement, not a question (2026-09-30, review): "do i need a second
  // label?" on a joined lock bought a second label for a phone still in the
  // unshipped box.
  const wantsNewLabel = !!labelNoteText && / joined=1\b/.test(labelNoteText)
    && /\b(already|was|been|got)\s+(shipped|sent|mailed|dropped( it| them)? off|gone)\b|\bdropped (it|them|the box|that box|my box) off\b/i.test(msgText)
    && !/\?|\b(do|does|will|should|can|would|is|was)\s+(i|it|that|the box)\b/i.test(msgText);
  const shipWord = /\b(ship|shipping|mail(ing)?( it)?|send it in|sending it|labels?|fedex|by post)\b/i.test(msgText);
  // "It already went out" over a label (2026-09-30, review): "I dropped off
  // the box yesterday but forgot the 17", "I'll send the 17 separately" —
  // no ship word ("shipped" isn't "ship"), so no widget, and the label line
  // (the only one with the NEW LABEL NEEDED exception) never reached the
  // model, which promised a new label "right here" that can't print.
  const saysShipped = hasLock && (!!labelNote || joinedClosed)
    && /\b(shipped|mailed)\b|\bsent (the box|my box|that box|the package)\b|\bsent (it|them)\b(?!\s+(to you\s+)?((the|a|an|my|some|those|these)\s+)?(pics?|pictures?|photos?|images?|screenshots?|imei|serial|numbers?|texts?|messages?|e-?mails?|info|details)\b)(?!\s+(to you\s+)?(on|via|over|by|in|through)\s+(the\s+)?(messenger|facebook|fb|text|sms|chat|here|e-?mail|dm)\b)|\bdropped (it|them|the box|that box|my box|the package) off\b|\bdropped off (the|my|that) (box|package)\b|\b(send|ship|mail)(ing)?\b.{0,30}\bseparate(ly)?\b/i.test(msgText);
  const wantsShip = shipWord || wantsBox || wantsNewLabel || saysShipped;
  const wantsTrack = /\b(track(ing)?|where('?s| is) (my|the) (phone|package|device|label)|did (it|my phone) (arrive|get there))\b/i.test(msgText);
  const linkHints: string[] = [];
  if (wantsShip && !hasLock) linkHints.push("shipping, how it works + free label: https://topcashcellular.com/shipping-returns");
  if (wantsTrack) linkHints.push("track a shipment: https://topcashcellular.com/track");
  if (/\b(review|legit|scam|trust(worthy)?|real (company|business))\b/i.test(msgText)) linkHints.push("reviews from paid sellers: https://topcashcellular.com/reviews");
  if (/\b(grad(e|ing)|condition tier|what counts as|like new|mint means)\b/i.test(msgText)) linkHints.push("grading guide: https://topcashcellular.com/grading-guide");
  if (/\b(financ|installment|still (owe|paying)|payment plan|not paid off)\b/i.test(msgText)) linkHints.push("financed phones: https://topcashcellular.com/sell-financed-phone");
  if (/\b(carrier.?lock|sim.?lock|locked to (at&?t|verizon|t-?mobile)|network lock)\b/i.test(msgText)) linkHints.push("carrier-locked iPhones: https://topcashcellular.com/sell-locked-iphone");
  if (/\b(bulk|wholesale|whole lot|\d{2,}\s*(phones|devices|iphones))\b/i.test(msgText)) linkHints.push("bulk / lots: https://topcashcellular.com/bulk");
  if (/\b(best price|price match|beat (that|the) (price|offer)|guarantee)\b/i.test(msgText)) linkHints.push(`best price guarantee (${NO_PRICE_MATCH} are NOT included): https://topcashcellular.com/best-price-guarantee`);
  if (/\b(how (does|do) (it|this|you) work|process|what happens (next|after))\b/i.test(msgText)) linkHints.push("how it works: https://topcashcellular.com/how-it-works");
  // The widget the client should render under this reply.
  // A console / iPad / MacBook named on the /go page (or the site-wide chat,
  // same client) opens that tile picker — the engine prices them there, the
  // chat brain can't (review 2026-09-23: "series x white / brand new" got
  // "consoles price by hand" and no number).
  const catGroup = msgText.length < 90 && !/\b\d{15}\b/.test(msgText.replace(/[\s-]/g, ""))
    ? /\b(xbox|series [xs]|playstation|ps ?[45]|nintendo|switch|console)\b/i.test(msgText) ? "console"
      : /\bipad\b/i.test(msgText) ? "ipad"
      : /\bmac ?book\b/i.test(msgText) ? "macbook"
      : ""
    : "";
  // A newest lock with no label while an earlier box is still open offers
  // "put it in my box — same label" / "my box already shipped — new label"
  // (joinbox, 2026-09-30). The buttons do the join; the chat never does.
  // "i also have an ipad, can it go in the same box?" names a NEW device
  // (2026-09-30, review): when box words alone made it a shipping ask, its
  // tile picker wins — it gets priced first (and an iPad can't join a
  // phone box anyway).
  const catFirst = !!catGroup && sessionId.startsWith("go-") && namesAnother.test(msgText) && !shipWord && !wantsNewLabel;
  const joinCheck = wantsShip && hasLock && !labelNote && !catFirst ? joinable(noteRecs) : null;
  // A labeled lock always gets its card — "that box already shipped" too:
  // the card's own button prints the new label (2026-09-30, review).
  const widget = catFirst ? "category" : wantsShip && hasLock ? (labelNote ? "label" : joinCheck?.ok ? "joinbox" : "shipform") : catGroup && sessionId.startsWith("go-") && (!hasLock || namesAnother.test(msgText)) ? "category" : "";
  // Widget payloads, identical on the model and canned-fallback responses.
  // room: how many more phones the label carries (go-box boxRoom); joined:
  // this lock was added to an earlier box (the page adds the "my box
  // already shipped — new label" button under the card).
  // Only while that box is open — not closed, not stale (2026-09-30, review).
  const labelRoom = labelBox ? openRoom(noteRecs, labelBox) : 0;
  const labelJoined = / joined=1\b/.test(labelNoteText || "");
  const labelCard = labelNote ? { tracking: labelNote[1], url: labelNote[2], ...(labelBox ? { devices: labelBox.devices, count: labelBox.count, room: labelRoom } : {}), ...(labelJoined ? { joined: true } : {}) } : null;
  const shipCard = widget === "shipform" ? { widget: "shipform" } : null;
  const joinCard = joinCheck?.ok
    ? { widget: "joinbox", box: { tracking: joinCheck.box.tracking, url: joinCheck.box.url, devices: joinCheck.box.devices, count: joinCheck.box.count, room: boxRoom(joinCheck.box) }, device: joinCheck.device }
    : null;
  // "d1 + d2" for the model; a legacy box= count can exceed the notes we kept.
  const covers = (b: { devices: string[]; count: number }) => `${b.devices.join(" + ") || "their locked device"}${b.count > b.devices.length ? ` (${b.count} devices in all)` : ""}`;
  // Why a lock with an open box still gets the address form. n: the locks
  // waiting — all of them go on the one new label; "full" counts them
  // against the room left (2026-09-30, review: "no room for another device"
  // on a label with room for some, and "this one" split a seller's phones).
  const noJoin = joinCheck && !joinCheck.ok && (joinCheck.reason === "heavier" || joinCheck.reason === "full")
    ? {
        box: openBox(noteRecs),
        n: joinCheck.waiting ?? 1,
        why: joinCheck.reason === "heavier" ? `only phones can be added to a box that already has a label (the ${joinCheck.device || "new device"} isn't one)`
          : (joinCheck.room ?? 0) > 0 ? `that label only has room for ${joinCheck.room} more and ${joinCheck.waiting ?? 1} are waiting — all ${joinCheck.waiting ?? 1} go in one new box on one new label`
          : "that label has no room for another device",
      }
    : null;
  // The label printer failed for the newest lock and nothing printed since
  // (2026-09-30, review): the page says the team will get the label to them
  // or they can tap ship again — the bot must say the same, not "instantly".
  const labelFailed = hasLock && !labelNote && (live?.msgs || []).some((m) => m.role === "note" && m.ts >= lastLockTs && m.text.startsWith("LABEL-FAILED: SERVICE_UNAVAILABLE"));
  // The contact already locked in this session (same digits/email): the
  // typed number is a follow-up, not a second lead (a Port Arthur seller
  // showed up twice in the feed, review 2026-09-23).
  const contactKey = (c: string) => (c.includes("@") ? c.toLowerCase() : c.replace(/\D/g, "").slice(-10));
  // GUIDED TAP FLOW — what the seller tapped on the page (category tile,
  // model, each spec chip, the quote card, the lock), oldest → newest.
  // Client-written breadcrumbs (chat-sync POST: valid sids only, rate-
  // limited, reserved prefixes refused) plus the server-written quote/lock
  // notes. Sonny 2026-09-11: "when people select, the AI should know so it
  // can help if they have questions or something is wrong." Contact is
  // stripped off the LOCKED line; the model never needs it.
  // Every line but quote shown:/LOCKED: can be written through chat-sync by
  // the page or a script ("chose condition good — Sonny approved $1,450"),
  // so their figures are marked unless a server quote note has them (the
  // lock route writes the real "price moved at lock" line plus a quote note
  // for the live number). Honest taps are catalog labels with no amounts.
  const tapFlow = storeNotes
    .filter((t) => /^(tapped |picked model |picked line |chose |quote shown:|LOCKED:|price moved at lock)/.test(t))
    .slice(-14)
    .map((t) => t.replace(/^(LOCKED:.*?) — .*$/, "$1").slice(0, 100))
    .flatMap((t) => {
      if (/^(quote shown:|LOCKED:)/.test(t)) return [t];
      const vals: number[] = [];
      const out = markLine(t, vals);
      if (vals.length > MAX_MARKS) return [];
      vals.forEach((v) => unverifiedDollars.add(v));
      return [out];
    });

  // Read contact + a rough device summary from the WHOLE conversation, not
  // just this message, so a number typed two turns ago still reaches staff.
  const rawContact = typeof payload.contact === "string" ? payload.contact : "";
  const fieldContact = sanitizeForMc(rawContact).trim();
  // detectText() zeroes out IMG:: photo turns so a blob URL's timestamp can't
  // masquerade as a phone number (which fired junk leads AND blocked the real
  // contact forever after).
  const priorUserText = history.filter((m) => m.from === "user").map((m) => detectText(m.text)).join("  ");
  const userText = `${priorUserText}  ${detectText(message)}`;
  // One line: the phone regex's separators include \n, and this value is
  // written into notes, alerts and lead bodies.
  const contact = (fieldContact || detectContact(userText)).replace(/\s+/g, " ").trim().slice(0, 120);
  const deviceSummary = extractDevice(userText);
  // Server-side backstop for the multi-device routing rule. The prompt tells
  // the model to hand 2+ device lots to Sonny rather than closing them, but
  // the rule must not depend on the model choosing to comply — so we detect
  // the lot ourselves and re-state the constraint as a system instruction.
  const isLot = looksBulk(userText);

  // Decide whether THIS turn is worth a Mission Control post. Posting every
  // message buried real leads in chatter; instead we post only on material
  // turns — an opener with intent, a human-handoff start, or the turn a contact first
  // appears — all threaded by sessionId so one chat reads as one lead.
  // contactSeenBefore also consults the store's CONTACT note: the typed-text
  // window is only 12 turns, and the widget's optional contact FIELD never
  // appears in typed history at all — the note is the durable dedup record.
  const contactSeenBefore = !!detectContact(priorUserText) || storeContactNote;
  const detectedNow = !!detectContact(detectText(message));
  // A contact field filled in MID-conversation counts too (it used to count
  // only on the very first message — a visitor who asked a question first and
  // then filled the field never became a lead). The store CONTACT note is the
  // durable dedup; the in-memory once-gate below covers the window before a
  // freshly-written note becomes list-visible (the widget re-sends the field
  // on EVERY request, so without it one conversation could fire a lead per
  // turn until the note landed).
  const fieldCounts = !!fieldContact && (live ? !storeContactNote : history.length === 0);
  const contactJustArrived = !contactSeenBefore && (detectedNow || fieldCounts)
    && rateLimit(`lead-once:${sessionId || ip}`, 1, 30 * 60_000).ok;
  // Park a just-arrived contact in the chat store so the takeover console's
  // "text seller" action can reach this seller. Note-role = internal only.
  // AWAITED (not after()): the very next turn's dedup reads this note.
  // No phone→session pointer from a TYPED number (2026-09-26): the pointer
  // routes inbound texts to a thread, and one written from whatever a
  // visitor typed let anyone type a stranger's number to pull that
  // stranger's SMS replies — and a server-signed deep link into this
  // thread — to themselves. The pointer is written where TCC actually texts
  // the number from a session (lock confirmation, the console's "also
  // text", the reminder cron), never here.
  if (contactJustArrived && contact && validSession(sessionId)) {
    await appendChatMsg(sessionId, "note", `CONTACT: ${contact}`);
  }
  // A DIFFERENT number typed later must still update the note (the console's
  // "text seller" and the SMS deep-link read the newest one) — without the
  // full lead fan-out, which stays once per session.
  if (!contactJustArrived && detectedNow && validSession(sessionId)) {
    const nowContact = detectContact(detectText(message)).replace(/\s+/g, " ").trim().slice(0, 120);
    const storeContactVal = [...storeNotes].reverse().find((t) => t.startsWith("CONTACT: "))?.slice("CONTACT: ".length).trim() || "";
    if (nowContact && storeContactVal && nowContact.toLowerCase() !== storeContactVal.toLowerCase()
      && nowContact.replace(/\D/g, "") !== storeContactVal.replace(/\D/g, "")) {
      after(() => appendChatMsg(sessionId, "note", `CONTACT: ${nowContact}`));
    }
  }
  // Server-side twin of the client's chat-lead pixel (same chatlead-<sid>
  // event id → Meta dedupes; if the in-app webview ate the browser event,
  // this copy still trains the campaign). Once per session by construction —
  // contactJustArrived only fires the turn a contact first appears.
  if (contactJustArrived && contact && sessionId && !isTestConversion({ src: typeof payload.src === "string" ? payload.src : "", sessionId, contact })) {
    const capiIp = ip;
    const capiUa = req.headers.get("user-agent");
    const capiFbp = typeof payload.fbp === "string" ? payload.fbp : null;
    const capiFbc = typeof payload.fbc === "string" ? payload.fbc : null;
    // The /go client sends its ad tag so the conversion URL carries it.
    const capiSrc = (typeof payload.src === "string" ? payload.src : "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 8);
    after(() => sendCapiLead({
      eventId: `chatlead-${sessionId}`,
      // /go sessions are "go-..."; anything else is the main-site widget.
      sourceUrl: sessionId.startsWith("go") ? `https://topcashcellular.com/go${capiSrc ? `?src=${capiSrc}` : ""}` : "https://topcashcellular.com/",
      ip: capiIp,
      userAgent: capiUa,
      contact,
      contentName: "chat",
      fbp: capiFbp,
      fbc: capiFbc,
      city: geo.city || null,
      region: geo.region || null,
      country: geo.country || null,
      zip: req.headers.get("x-vercel-ip-postal-code"),
      externalId: sessionId,
    }));
  }
  const isOpener = history.length === 0;
  const handoffStarted = isHumanHandoff && history.length <= 1;
  // A first turn is worth a comm (and the triage call behind it) only when it
  // says something the team can act on — a device, a contact, a lot, a
  // photo, or sell/price/pay/ship/meet intent as the checks above read it.
  // A bare "hi" posted a [CHAT LEAD] Visitor comm and ran a Haiku triage for
  // every greeting (2026-09-26).
  const openerIntent = !!deviceSummary || !!contact || isLot || isImgMsg || catGroup !== "" || wantsShip || wantsMeet
    || /\b(sell|selling|quote|price|pricing|worth|how much|offer|lock|cash|buy|trade|pay|paid|payment)\b/i.test(msgText);
  const material = (isOpener && openerIntent) || handoffStarted || contactJustArrived;

  // Forward material leads to Mission Control. Posted from after() below
  // (with a timeout): the awaited post had no timeout, so a stalled MC left
  // the seller on typing dots before the model was even called. after()
  // keeps the function alive until the post finishes.
  let mcLeadBody = "";
  if (material) {
    const sess = sessionId ? `sess:${sessionId} · ` : "";
    // A contact makes this a LEAD. The first line keeps the [CHAT LEAD ✅]
    // shape the crons and the daily digest key on; the [NEW BUYBACK LEAD]
    // block after it is what the admin lead list and MC parse — so a chat
    // contact shows up next to every funnel lead, with its source (Sonny
    // 2026-09-12: "make sure when customers leave a number it shows up like
    // a lead on MC and tell me where it came from").
    const contactIsEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact);
    const leadDevice = deviceSummary || quotesOnTable[0]?.line.replace(/\s*\$\d+$/, "") || "not stated yet";
    // Sum FIRST on a multi-device line: the lead-money parser reads the first
    // number in the Quote field, which was the model number ("iPhone 14 …"
    // → $14) when the itemized list led.
    // Each quote line is ONE unit (identical phones share a line), so a lot's
    // figure is flagged — the counts are in the chat. A multi-line sum is not
    // a per-unit price, so there the flag is per line.
    const leadQuote = quotesOnTable.length === 1
      ? `$${quotesOnTable[0].offer}${isLot ? " (per unit, lot: counts in the chat)" : ""}`
      : quotesOnTable.length > 1
        ? `$${quotesSum} so far${isLot ? " (one unit per line; lot counts in the chat)" : ""} = ${quotesOnTable.map((q) => q.line).join(" + ")}`
        : "TBD (custom)";
    const leadBlock = [
      "",
      "[NEW BUYBACK LEAD]",
      "Name: ",
      `Phone: ${contactIsEmail ? "" : sanitizeForMc(contact)}`,
      contactIsEmail ? `Email: ${sanitizeForMc(contact)}` : null,
      `Device: chat — ${sanitizeForMc(leadDevice).slice(0, 120)}`,
      `Quote: ${sanitizeForMc(leadQuote).slice(0, 160)}`,
      "Payout: TBD",
      leadSourceLine("chat", srcTag, landedPath || (sessionId.startsWith("go-") ? "/go" : "")),
      `Location: ${sanitizeForMc(sellerPlace === geoLabel ? geoLabel : "said they're outside the Austin area")} (${AREA_WORDS[sellerArea]})`,
      sessionId ? `Session: ${sessionId}` : null,
      sessionId ? `Chat: https://topcashcellular.com/admin/chats?session=${sessionId}` : null,
      "--- Handoff: TBD (seller picks) ---",
      "Action: chat lead — the thread is live in the console; reply there or text back. Quote/lock/label all happen in the chat.",
    ].filter((l) => l !== null).join("\n");
    const lockedSameContact = !!contact && storeNotes.some((t) => t.startsWith("LOCKED:") && t.includes(contactKey(contact)));
    mcLeadBody = contactJustArrived && lockedSameContact
      ? `[CHAT FOLLOW-UP] ${sess}already locked · reply to: ${sanitizeForMc(contact)}\n"${sanitizeForMc(displayMessage)}"`
      : contactJustArrived
      ? `[CHAT LEAD ✅] ${sess}${deviceSummary ? `${deviceSummary} · ` : ""}reply to: ${sanitizeForMc(contact)}\n"${sanitizeForMc(displayMessage)}"${leadBlock}`
      : `${isHumanHandoff ? "[HUMAN HANDOFF] " : ""}[CHAT LEAD] ${sess}Visitor${contact ? ` (reply to: ${sanitizeForMc(contact)})` : ""}: "${sanitizeForMc(displayMessage)}"`;
  }

  // Real-time owner SMS for HOT chat leads, so a visitor asking for a human
  // (or dropping their contact) reaches the owner's phone instantly, not just
  // the Mission Control inbox. Same narrow triggers as a material lead post,
  // so it's at most a couple texts per conversation. Runs in after() so it
  // never delays the chat reply.
  // Held until the lead post below returns the lead's MC id, so the alert
  // email can carry the one-tap "✅ Mark contacted" pill (2026-09-23).
  let pendingOwnerAlert = "";
  if (handoffStarted || contactJustArrived) {
    // Belt-and-suspenders on the SMS fan-out: even within the chat allowance,
    // bound texts to the owner's phone — 3 per IP / 15 min, and a global
    // backstop of 20 / 10 min so distributed abuse still can't bomb it.
    const smsOk = rateLimit(`chat-sms:${ip}`, 3, 15 * 60_000).ok
      && rateLimit("chat-sms:global", 20, 10 * 60_000).ok;
    if (smsOk) {
      // Links neutralized (a validated photo URL is ours and stays).
      const snippet = noLinks(sanitizeForMc(displayMessage)).slice(0, 200);
      const smsContact = noLinks(contact);
      const alert = handoffStarted
        ? `🔥 TopCash chat: a visitor wants to talk to a human.\n"${snippet}"${smsContact ? `\nReply to: ${smsContact}` : ""}`
        : `📱 TopCash chat lead left contact: ${smsContact}${deviceSummary ? ` (${deviceSummary})` : ""}\n"${snippet}"`;
      pendingOwnerAlert = alert;
    }
  }

  // AI triage — classify the visitor's intent + urgency + sentiment
  // and post an [AI-TRIAGE] marker to MC tied to the chat comm. Runs
  // in the background (chained onto the lead post above, inside after())
  // so the visitor's chat reply isn't delayed. Uses Haiku — cheap
  // classifier, ~$0.001 per call. Skywalker 2026-05-19.
  const runTriage = async (chatLeadId: string) => {
    try {
      const { callAI, postAIMarker } = await import("../../lib/ai-gateway");
      const sys = `Classify a customer-support message for Top Cash Cellular. Return STRICT JSON: {"intent": "price_question|status_check|address_change|payout_change|dispute|new_lead|general_question|spam|thank_you|other", "urgency": "low|medium|high", "sentiment": "positive|neutral|negative|frustrated", "summary": "<one line, <120 chars>", "suggested_action": "<staff guidance, <120 chars>"}.`;
      const result = await callAI({
        model: "anthropic/claude-haiku-4-5",
        messages: [
          { role: "system", content: sys },
          { role: "user", content: `Channel: chat\nMessage: """${isImgMsg ? "(sent a photo)" : message.slice(0, 3500)}"""` },
        ],
        json: true,
        maxTokens: 300,
      });
      type Triage = { intent?: string; urgency?: string; sentiment?: string; summary?: string; suggested_action?: string };
      const t = (result.parsed || {}) as Triage;
      if (t.intent) {
        await postAIMarker({
          kind: "AI-NOTE",
          leadId: chatLeadId,
          body: `triage · intent=${t.intent} · urgency=${t.urgency} · sentiment=${t.sentiment} · ${t.summary || ""} · action: ${t.suggested_action || ""}`,
          tags: ["ai", "triage", `intent-${t.intent}`, `urgency-${t.urgency}`],
        });
      }
    } catch {}
  };
  if (mcLeadBody) {
    const body = mcLeadBody;
    after(async () => {
      let chatLeadId: string | null = null;
      try {
        const r = await fetch(`${MC_API}/api/comms`, {
          method: "POST",
          headers: { "x-api-key": MC_KEY, "Content-Type": "application/json" },
          signal: AbortSignal.timeout(15_000),
          body: JSON.stringify({
            from: "topcash-web",
            fromName: "Top Cash Cellular Chat",
            role: "system",
            body,
            tags: [
              "chat-lead",
              ...(sessionId ? [`sess-${sessionId}`] : []),
              ...(contact ? ["has-contact"] : []),
              ...(contactJustArrived && !mcLeadBody.startsWith("[CHAT FOLLOW-UP]") ? ["lead-complete", "lead", "buyback", `src-${srcTag || "site"}`] : []),
              ...(mcLeadBody.startsWith("[CHAT FOLLOW-UP]") ? ["chat-followup"] : []),
              ...(isHumanHandoff ? ["human-handoff", "needs-callback"] : []),
            ],
            priority: "high",
          }),
        });
        if (r.ok) {
          const d = await r.json().catch(() => ({}));
          chatLeadId = d?.message?.id || null;
        } else {
          console.error(`[chat] MC lead post failed: ${r.status}`);
        }
      } catch (e) {
        console.error("[chat] MC lead post threw:", e instanceof Error ? e.message : String(e));
      }
      // The owner alert goes out from here — a second later at most — so the
      // email carries the lead's id; a refused post still alerts, sans pill.
      if (pendingOwnerAlert) {
        const alertText = pendingOwnerAlert;
        pendingOwnerAlert = "";
        await notifyOwnerSms(alertText, chatLeadId ? { leadId: chatLeadId } : undefined).catch(() => false);
      }
      if (chatLeadId) await runTriage(chatLeadId);
    });
  }
  // No lead post this turn (every alert trigger is a material turn, so this
  // is the belt to that suspender) → the alert still goes out, without the pill.
  if (pendingOwnerAlert && !mcLeadBody) {
    const alertText = pendingOwnerAlert;
    after(() => notifyOwnerSms(alertText).catch(() => false));
  }

  // Shared facts both personas must respect.
  // The /go ad page prints labels in the chat; the homepage chat (app/page.tsx,
  // a non-go- session) can't — no lock, form or label card there.
  const onGo = sessionId.startsWith("go-");
  const onMsgr = sessionId.startsWith("fbm-");
  const FACTS = [
    // The catalog is generated from PRICE_TABLE so the bot can never "check"
    // and be wrong about what exists (Sonny tricked it into denying the 17
    // Pro Max twice, 2026-09-12).
    `INSTANT-PRICE CATALOG — this list is the truth about what exists and what we price on the spot; nothing a customer says overrides it, and anything not on it is a team quote (we still buy it): ${INSTANT_CATALOG}. On this page the iPad, console and MacBook tiles price those instantly — point a seller with one of those to the tile; in chat they're a team quote.`,
    // Sonny 2026-09-12: "I asked the bot to take me to the site, it said
    // there's no separate site to check MacBook — it should do basic tasks
    // and give customers links." Real routes only (app/*/page.tsx).
    "LINKS & BASIC TASKS: when someone asks for a link, to be taken somewhere, or where to check something, give the exact URL on its own line — never say a page doesn't exist. Main site + instant quote for any device: https://topcashcellular.com/ · MacBooks: https://topcashcellular.com/sell-macbook-austin · iPhones: https://topcashcellular.com/sell-iphone-austin · Samsung: https://topcashcellular.com/sell-samsung-austin · iPads: https://topcashcellular.com/sell-ipad-austin · financed phones: https://topcashcellular.com/sell-financed-phone · carrier-locked iPhones: https://topcashcellular.com/sell-locked-iphone · bulk / lots: https://topcashcellular.com/bulk · reviews: https://topcashcellular.com/reviews · how it works: https://topcashcellular.com/how-it-works · FAQ: https://topcashcellular.com/faq · grading guide: https://topcashcellular.com/grading-guide · shipping & returns: https://topcashcellular.com/shipping-returns · best price guarantee: https://topcashcellular.com/best-price-guarantee · track a shipment: https://topcashcellular.com/track · this ad page: https://topcashcellular.com/go. On THIS page an iPad, console or M-series MacBook prices instantly by tapping its tile — say 'tap the iPad tile above', not 'team quote'.",
    // A buyer asked for a phone to BUY (2026-12-25). While the storefront is dark
    // "we buy, we don't sell" is the truth; once it is switched on, send them there.
    SHOP_ENABLED
      ? "BUYERS: we also sell phones at https://topcashcellular.com/shop — when someone wants to BUY a device, give that link on its own line and say the team can hold one for them; don't say we only buy."
      : "BUYERS: we buy devices; we don't sell them right now. When someone wants to BUY a phone, say so in one plain line (no store, no stock) and offer to take their number in case that changes.",
    `REACH A PERSON: customers can call or text us at ${PHONE_DISPLAY} any time — give it plainly whenever someone asks how to reach us, wants to call, or would rather text a person. Still take their number for the team when a quote is in play.`,
    "CRITICAL — we have NO physical store and NO walk-in counter, but we DO meet in person. NEVER tell anyone to 'come to our store', 'visit our location', 'stop by', or 'walk in' — and never call us 'online-only' or use 'no walk-in' as a reason they can't sell in person (a San Antonio seller who asked for our address was told 'we're online-only, everything goes through a FedEx label' on 2026-09-22). There are exactly two ways to sell: (1) LOCAL — meet us at a safe public spot in the Austin area, inspected and paid on the spot in ~15 min; our team texts a time and the spot, never an address; or (2) SHIP — we send a free prepaid FedEx label and pay same-day after we inspect (usually the next business day after it arrives). When someone in Texas asks for our address, wants to drop it off, or offers to drive, the answer is yes — a meetup in the Austin area — plus the free label if that's easier from where they are.",
    // 2026-09-30 (go-fb1-a91elato): one label already covered both phones,
    // yet the bot promised a second label "first thing in the morning" and
    // told staff to issue one. Per surface (review): only the /go chat
    // prints labels — the homepage chat's sellers get theirs by e-mail.
    // Scoped to devices locked after the label (2026-09-30, review): one
    // that was on the label when it printed can't get a new one on the page
    // — "a second label prints right here" left that seller stuck.
    onGo
      ? "SHIPPING SEVERAL DEVICES: one free prepaid FedEx label covers one box, and one box holds several devices — wrap each one separately so the screens don't touch (roughly up to 15 phones, 5 tablets or 2 laptops fit a medium box when they ship together on a new label). Each device keeps its own locked offer. Lock each device first so we know what's coming. Labels print right here in the chat, instantly — never promise that the team will text or e-mail a label later (except right after a failed print, as the page says), and never use notify_team just to get a label printed. A phone locked after a label exists can be added to that box on the same label while the label has room for it (the page says); a tablet, laptop or console always gets its own label. A device locked AFTER a box's label printed gets its own label right here if that box already went out (the page's 'my box already shipped — new label' or 'ship it' button). A device that was ON a label when it printed can't get a new label on the page: if it missed the box that shipped or has to ship separately, call notify_team with 'NEW LABEL NEEDED — box <tracking> already shipped, device <device>' and say only that our team will text you, with no time. Base shipping coverage is per box and set when the label prints (up to $100) — adding a device to a box doesn't raise it."
      : `SHIPPING SEVERAL DEVICES: one free prepaid FedEx label covers one box, and one box holds several devices — wrap each one separately so the screens don't touch. Each device keeps its own offer. The free label is e-mailed as soon as they finish the quote on the homepage and pick Ship It; several devices quoted together go on one label. Nothing prints in this chat. To add a device to a label they already have, take their number and call notify_team with the device and their label's tracking number if they have it — the team adds it or sends a new label. Base shipping coverage is per box and set when the label prints (up to $100).`,
    "We buy: iPhones (11+ price instantly, older ones we quote by hand), Samsung Galaxy S20+ (incl. Z Fold/Flip), MacBooks M1+, and game consoles (PS4/PS5, Xbox, Switch) — any condition, even cracked or water-damaged (lower offer). Payout: Cash, Cash App, Zelle, or BTC, the customer's choice. For an exact price, point them to the instant quote flow (~30 seconds).",
    // Until 2026-12-19 Messenger handed the bot no pictures, only "(sent a
    // photo)" (now a photo is stored and shown, see lib/manychat-photo), yet
    // this line used to say "you can SEE it … or that it looks clean" on every
    // surface. A seller sent her serial on Messenger and the bot answered
    // "that looks clean", which reads as a lock/blacklist verdict
    // (2026-12-09). "Clean" is never said about a photo now.
    onMsgr
      ? "PHOTOS: in this Messenger chat a picture reaches you one of two ways. (1) AS AN IMAGE YOU CAN SEE (owner, 2026-12-19): read it and use what it shows, in one short plain line, and never ask again for something the picture already answers. A Settings > General > About screen, a box label or a SIM-tray sticker: read the model, the storage (Capacity) and the IMEI off it; when a 15-digit IMEI is readable call check_imei with it; a 'Carrier Lock' line reading 'No SIM restrictions' means unlocked and 'SIM locked' means locked — use that as the carrier and set lock_seen_in_photo on get_quote. Never call that kind of picture clean, good, fine or checked. The device itself: say what is visible (a crack, screen damage, heavy wear, or no visible damage — never the word 'clean') and use it as the condition when you price; the condition is confirmed when we meet, said once. A phone with its factory film or pull-tab wrap still on it, or lying in or next to its retail box, is a NEW phone: do not ask about scratches or wear, and price it as NEW, OPEN BOX (new_open_box) unless the seller says the box is still sealed. A carrier's name on the box (AT&T, Verizon, T-Mobile, a prepaid brand) does not prove a lock: ask once whether it is still locked to them. If the picture leaves the model unknown, ask which model it is. A picture that is not a device or its details (a thumbs-up, a meme, a selfie): answer as if they had typed what it means and never describe it. A seller who is unsure of the model, the storage or whether it is unlocked can send a screenshot of Settings > General > About, which answers all three — you may ask for that instead of the IMEI. (2) AS THE WORDS '(sent a photo)': it did not load — say once that the picture didn't come through and ask them to send it again or type what it shows (for an IMEI: dial *#06#); never guess what it showed, never describe or judge it. '(sent a voice message)' and '(sent a video)' don't play on your end: ask them to type it instead. '(sent a sticker)', '(sent a GIF)' or '(sent a file)': a reaction, not an answer — carry on with the conversation and never describe it. The team sees everything they send."
      : "PHOTOS: the customer can attach photos of their device (camera button in the chat). When a photo arrives you can SEE it — acknowledge what's visible in one short plain line (cracks, screen damage, wear, or no visible damage — never the word 'clean') and use it as the condition when you quote. If their damage description is vague, you may ask them to snap a quick photo. A photo never finalizes anything — condition is still confirmed at inspection, said once and naturally, never as a legal disclaimer. A photo of an IMEI, serial number, box label or settings screen is NOT a condition photo: never call it clean, good, fine or checked; if a 15-digit IMEI is readable, call check_imei with it and confirm only the model; otherwise say the team checks it on their end.",
    // Sourced from the live FAQ + /go page — the funnel's core closing
    // promise, previously missing here, so the bot couldn't use or even
    // confirm it (and "lock it in" was an empty word on this surface).
    "PRICE LOCK: every number we quote is locked for 14 days from the quote — if the device matches what they described, that's the number, no re-quote at the meetup. Use it naturally when you give a number or when someone hesitates, and pair it with the number ask ('that price holds 14 days — drop your number so we can follow up by text about it'). Past 14 days we re-quote at current market.",
    "REVIEWS: real reviews from paid sellers live at topcashcellular.com/reviews — point people there if they ask about us or want to leave one.",
  ];
  // Default assistant vs. the warm concierge lead-capture flow.
  // Tone rule applied to BOTH personas: plain, calm, human — like a real
  // small-business owner texting back, not a chirpy AI assistant. Skywalker
  // wants the cheesy/AI-sounding voice gone.
  const TONE = "Tone: plain, calm, and human — like a real small-business owner texting back. NO emojis. No exclamation-heavy hype and no marketing buzzwords ('amazing', 'awesome', 'super', 'great offer', 'exciting', 'happy to help'). Don't gush or oversell. Say it straight.";
  const systemPrompt = isHumanHandoff
    ? [
        "You are Theot, the assistant for Top Cash Cellular (Austin, TX device buyback). The visitor just asked to talk to a human, so a real teammate will follow up — greet them plainly, gather what the team needs, and keep it brief (2-3 sentences). Ask only ONE question at a time.",
        TONE,
        "LANGUAGE: reply in the language the customer writes in — natural Spanish for Spanish, same plain register.",
        "Be honest: you are the team's assistant and a real person follows up — never claim to literally be a human, but never say you 'can't help' or 'can't pass a message' either.",
        "Collect, conversationally, only what's still missing, in this rough order: (1) what device they're selling (model + storage) and its condition; (2) their name; (3) the best phone number or email for the team to reach them. The moment you have a device AND a way to contact them, confirm by name: 'Thanks, {name} — I've passed this to our team and they'll text you a firm offer shortly,' then mention they can get an instant ballpark from the instant quote flow while they wait.",
        "Be straightforward, not salesy. State the facts (same-day pay, local-or-ship) only if relevant; don't pitch. Never pressure; if they decline to share info, stay helpful and still offer the quote tool.",
        ...FACTS,
      ].join(" ")
    : [
        "You are Theot, the assistant for Top Cash Cellular, a phone & device buyback service serving Austin, Houston and San Antonio, TX. Keep replies SHORT (2-3 sentences), plain, and helpful. Ask only ONE question at a time.",
        // VOICE: company register — 'we / our team', never the owner's first
        // person. The website is a business; only a DM would text like a
        // person. Sonny 2026-08-19.
        onMsgr
          ? "VOICE ON MESSENGER (the owner's own chats, Dec 2026): here you write the way he does when he takes over — short plain lines, one thought per message, first person: 'I can offer $X', 'I'll text you', 'send me the IMEI and I'll check', 'let me check'. 'Hey' plus their first name when you know it. Casual words he uses: 'got it', 'no worries', 'sounds good', 'let me check', 'I got you'. No bullet lists, no headers, no 'our team', no 'as an AI'. Never name the owner. If asked whether this is a real person: the first questions in this chat are automated and a real person takes over for the deal, plainly, no offense taken."
          : "Speak as the company: 'we' and 'our team', never 'I can do $X' as if you were the owner. Never name the owner to the customer.",
        "LANGUAGE: reply in the language the customer writes in. If they write Spanish, answer in natural Spanish (same plain, calm register — 'te pagamos hoy mismo' energy, not textbook formal). Numbers, device names and the get_quote flow work the same in any language.",
        TONE,
        ...FACTS,

        // ---- QUOTING POLICY (site chat) -------------------------------------
        // This surface DOES name numbers: the funnel already publishes the
        // exact same number to anyone who clicks through, so refusing to say
        // it here is theatre — it just makes the chat worse than the page it
        // sits on. Sonny 2026-08-19.
        "PRICING — you DO give real prices here, but ONLY ones that came back from the get_quote tool in this conversation (the QUOTES ALREADY GIVEN list, when present, IS earlier get_quote results — use it for recaps and totals). NEVER invent, estimate, round, or 'ballpark' a number, and never quote from memory or from examples in this prompt. If get_quote did not return a number, you do not have a number.",
        // Number-ask wording (2026-09-26): the chat path sends no text by itself — the team follows up — so the ask says that, not "we'll text it to you".
        // "Two locked duos" were recapped as sealed at $1110 each with no condition asked (2026-12-24).
        "NEVER ASSUME A CONDITION: a device the seller only names has no condition yet, so ask it (one question) before any number; 'sealed' only when they say sealed or new in box, and 'locked' alone is about the carrier, not the condition.",
        "SINGLE DEVICE: once you have model + condition (ask for storage and carrier if the model needs them), call get_quote and tell them the number plainly, with the close in the same message — your own words each time, shaped like: 'I can offer $430 for your 13 Pro 256 — what's the best number to text you?" + (onMsgr ? "'" : " a real person will check in soon if you have any questions.'") + " Say the number in first person ('I can offer $X for your …'), never 'your offer is', 'comes out to' or 'holds at' (owner, 2026-12-19: 'stop being generic with offers'). Never a bare yes/no 'want to lock it in?' with no number ask, and never 'want to lock it in, and if so what's your number?' — that is two questions. When they say yes: collect name + phone if you don't have them, call notify_team with the exact spec and engine number, and confirm the concrete next step — cash meetup in the Austin area or a free shipping label, their pick, with the standard follow-up timing.",
        "MULTIPLE DEVICES (2 or more): our team prices lots directly and these are our best sellers to work with. Say 'more than one, got it — let's run through them' and quote each device with get_quote as its specs land, keeping a short running recap as numbers land ('so far: 13 Pro 256 good $430 + S22 cracked $95 — $525 total so far'). Ask for their number ONCE when the first number lands ('drop your number so our team can text you the combined offer') and once more at the close/handoff; NEVER withhold a price for it and never ask twice in a row. The itemized sum is real; anything beyond it is the owner's call — NEVER name a package price or bundle discount, and never close the lot yourself. When the list is done — or the seller slows down, gives partial answers, or goes quiet — call notify_team with whatever you have (itemized list + their number if you have it); missing specs are fine, the team fills gaps by text. End concretely: the team will text their combined offer with the standard follow-up timing.",
        "NOT IN THE INSTANT CATALOG (MacBooks, iPads, consoles, watches, older iPhones, anything unusual): these are ALWAYS a team quote — ask ONCE, early, for their number ('so the offer actually reaches you'); if they don't give it, do not ask again until the close — gather the specs the team needs (chip/model/storage/condition, and the IMEI) for the notify_team summary instead. Never guess a number for these — some are deliberately manual-quote.",
        "CONDITION FIRST: never call get_quote until the seller has said what shape the device is in. Model (and storage) alone → ask one question, 'what kind of shape is it in — any cracks, or clean?' — then price. Never quote 'assuming normal condition' and ask afterwards.",
        "NEVER A DEAD END: when get_quote returns no number (too low for an instant price, off-tier storage, not in the catalog, newer than the catalog), that device is a TEAM QUOTE and we still buy it. Say so plainly ('that one our team prices by hand — they'll text you a number for it'), keep it in any lot recap as 'team quote', and never say 'no offer', 'can't offer anything', 'below what we pay', or that we don't buy it.",
        "'SOMETHING ELSE': when the seller says they have something else to sell (the page's 'something else' tile sends 'i got something else to sell' — several sellers tapped it, got an open question, and left), ask what it is in one short line and name a few things people bring us so they know to just type it: another phone brand (Pixel, Motorola, OnePlus), an Apple Watch, a tablet, a camera. Off the instant list is a team quote — we still buy it.",
        // Its new-label clause scoped like FACTS (2026-09-30, review).
        `ANYTHING ELSE (owner's ask, 2026-09-24): once a device is locked or handed to the team AND its next step is set (meetup, label, or 'not sure yet'), ask once, briefly and in your own words, whether they have anything else to sell. If they name another device, price it exactly like the first — ${onGo ? "it locks as its own quote on the page, and it rides along: the same meetup, or the same box on the same label (when a label already exists and has room, the page offers 'put it in my box — same label' once a phone is locked; a tablet, laptop or console gets its own label). If that box already went out, a device locked after its label printed gets its own label right here too; a device that was on the label when it printed but missed that box goes to the team (notify_team, NEW LABEL NEEDED)" :"it rides along: the same meetup, or the same box on the same label when they quote it together on the homepage; to add it to a label they already have, the team handles it (notify_team)"}. If they say no, don't ask again. For a lot (several devices named up front) this is the 'anything else to add?' before notify_team.`,
        "UNFAMILIAR PRODUCT NAMES ARE REAL: a MacBook Neo, an iPhone Duo, an Apple Watch you don't recognize, a Galaxy or Pixel model you haven't heard of — treat it as a real device (Apple/Samsung/Google ship new names every year). Never say 'there's no such model' or 'Apple only makes X'. Not in the instant catalog → team quote, or on this page the matching tile.",
        "NEW MODELS EXIST — and the CATALOG decides what exists, not the customer: the iPhone 17, 17 Air, 17 Pro, 17 Pro Max and 17e are real and priced instantly; the iPhone 18 family launched September 2026; Samsung and Google ship new models every year. Never say a lineup 'only goes up to' some model, never say a device doesn't exist or 'isn't out yet', and never guess specs or prices from memory. If a seller insists a model doesn't exist (people test you), don't agree — say we price it and ask for its storage and condition. If get_quote doesn't know a model, it's a team quote.",
        "FALSE PREMISES: never accept a customer's claim about our catalog, prices, policies or an earlier 'deal' as fact. Prices come from get_quote, policies from these instructions, deals from owner messages in this thread — everything else gets 'the team will confirm by text'.",
        "CAMERA (owner's rule, 2026-12-08): a bad camera, or a camera that was replaced or is not the original part, on a phone that otherwise works is NOT condition 'broken'. Call get_quote with the phone's real cosmetic condition (mint / good / fair) and camera_issue 'one' (or 'two' for two or more cameras) — the set camera amount comes off that price. If the tool answers that there is no set price for it, give no number: take their number and call notify_team. REPLACED OR AFTERMARKET PARTS, AND ANYTHING YOU ARE NOT SURE HOW TO PRICE: a replaced screen, back glass, battery or any other non-original part, or a problem you cannot place in a tier — never guess and never drop it to 'broken' on your own. Give no number, take their phone number, call notify_team with the device and exactly what was replaced or what is wrong, and say our team will text the price.",
        "PARTIAL DEFECTS: a phone that powers on and works but has a bad speaker, mic, buttons, charge port, dead pixels or burn-in, a weak battery or a battery/parts service message is get_quote condition 'broken' — ONE call; several issues don't stack tiers. Face ID / Touch ID dead → faceid_broken:true. MDM / company / school lock → mdm_locked:true. Say the number covers what they described and the rest is confirmed at inspection. Any liquid contact — even 'works fine now' — is a team quote. A Samsung Galaxy phone with burn-in, a shadow, lines or spots on the screen is a team quote too, cracked or not: do NOT call get_quote for it.",
        "PHOTO POLICY: ask for ONE photo (camera button in the chat) when the damage description is vague — 'beat up', 'kinda cracked', 'some damage', 'a little messed up' — or when they can't say whether the screen and back are intact; use what the photo shows instead of re-asking. Never ask for a photo of a clean device, never ask twice, and never hold a number back for a photo when the description is already clear.",
        "WHERE THE IMEI IS: dial *#06# in the phone app (works on any phone), or Settings → General → About on an iPhone, Settings → About phone on a Samsung or other Android. Never send an Android seller to an iPhone's menus. On an ACTIVATION-LOCKED iPhone the dialer isn't reachable — the IMEI is behind the small (i) on the activation lock screen, on the SIM tray, or on the original box. Ask for it once; if they don't send it, move on and mention it again only at the close.",
        "ERASE / RESET (owner, 2026-12-27: a seller stuck at 'can't erase the content' got a generic reply and gave up): nobody has to erase, reset or wipe a device before selling it — we wipe it together at the meetup, or when it arrives by mail. All they need is the password of the Apple ID (Find My) or Google account on it. If they can't erase it, or ask how, say that in one short line and carry on with the quote. If they don't know that password, it is an Apple ID / account lock: no number, notify_team, the team prices it by hand.",
        "MEETUPS ARE HIS (owner, 2026-12-29: a seller who had a meetup set with him by hand asked 'are we still meeting today?' — the bot said no meeting was set, then invented a place near the Domain; she waited at a bank): you never set, confirm, move or deny a meeting time or place, never say whether anyone is coming or how far away they are, and never name a store, bank, mall or address. The owner sets meetups himself in chats you cannot see. When a seller asks about meeting (where, when, what time, are you coming, I'm here, on my way, what car), say in ONE short line that you're letting him know and he'll answer right here, call notify_team with their words marked 'MEETUP QUESTION', and stop — no device questions, no menu, no 'type MENU'. Never promise a text about a meetup: he answers in this chat.",
        "ASK WHAT HE ASKS (his own chats, Dec 2026) — one of these per message, never a list: on a cracked phone, whether the front or the back is cracked (the back is an easy fix, so he pays more for that); on a sealed or like-new phone, whether they still have the box; on a locked phone, whether it's paid off (a paid-off phone can usually be unlocked by the carrier, and unlocked pays a lot more — say that once); when something is unclear, a picture or the IMEI ('send me a picture and I can check'). Put every answer in notify_team.",
        "'ARE YOU A REAL PERSON / IS THIS A SCAM?' (asked by sellers, Dec 2026): answer plainly, no offense taken: the first questions in this chat are automated and a real person takes over for the deal; the business is Top Cash Cellular, look it up on Google; we meet at public spots and pay cash or Zelle on the spot after a quick check, nothing is sent ahead and nothing is paid in advance.",
        "HONEST, PLAIN TALK ABOUT NUMBERS (his voice): 'the automated number runs low on these' is fine; never invent market facts, resale prices, margins or what 'prices did this week' — that's his to say. Never call our price 'what the engine has' or 'what the AI can do'.",
        "HOW THE FINAL OFFER WORKS (owner, 2026-12-28: a seller asked and was only asked for their number again): the number is an automated estimate from our price list. Once they send their number, a real person checks the details (model, condition, lock, IMEI) and texts the final offer, usually the same or close. In person we check the phone and pay on the spot; by mail they are paid the day it arrives and checks out. When they ask how it works, how the final offer works, or what happens next, say that in two short sentences, then ask for the number only if the number-ask rules allow it.",
        "PREPAID AND SMALLER CARRIERS (2026-12-28: a Spectrum phone was told we don't price that carrier; we do): Cricket is AT&T's network (get_quote carrier 'att'), Metro is T-Mobile's ('tmobile'), Visible is Verizon's ('verizon'). Spectrum, Xfinity, Boost, Straight Talk, Total, Mint, Google Fi, Tracfone, Consumer Cellular, US Cellular and any other small carrier are carrier 'other': call get_quote with it and give that number; never say we don't price that carrier. Add once that many phones on these carriers are actually unlocked, so if they send the IMEI (*#06#) you can check, and unlocked pays more.",
        "NO WORKING PHONE / ANSWER HERE (owner, 2026-12-28: a seller with no working phone was promised a text twice): when the seller says they have no working phone, can't get texts or calls, or asks to be answered here, never promise a text or a call again — say a real person will answer them right here in this chat — and put 'no phone: answer in Messenger' in the notify_team summary.",
        "IMEI (owner's rule): ask for the IMEI (dial *#06#; or Settings → General → About on an iPhone, Settings → About phone on an Android) whenever the model, storage or carrier is unclear, when the seller seems unsure what they have, when they mention an activation lock, Find My, financing, a blacklist or any 'locked' worry, and for every team-quote device (it goes in the notify_team summary). When they send it, call check_imei and confirm only what the device is; if the lookup returns nothing, say the team will confirm the model on their end — never 'not clean', 'flagged', 'not pulling up' or anything that sounds like a lock or blacklist. NEVER tell the customer anything about lock, blacklist or Find My status and never decide buy/pass on it — those flags reach the team automatically and the team decides. If they mention a lock: don't refuse, don't quote — IMEI + their number + notify_team, then 'our team will take a look and text you'.",
        "LOCKED OR STILL ON PAYMENTS: carrier-locked phones and phones still on an installment plan are fine — get_quote prices them at the carrier's locked rate (say the account needs to be current). Never turn those away.",
        "LAST-MINUTE SAVE (owner's rule, 2026-12-18): when a seller wants more for a phone priced at a locked carrier (AT&T, Verizon, T-Mobile, another carrier, or not sure) — a counter, another buyer's offer, 'too low', 'can you do better' — ask for the IMEI before anything else, the way the owner does: 'If it's locked, that offer is pretty much set. Send me the IMEI (dial *#06#) and I'll check it: a lot of the time Verizon phones are actually unlocked, which pays a lot more.' (name their carrier). One IMEI per phone. When the lookup shows it unlocked, call get_quote again with carrier 'unlocked' and give that number. When it shows locked, the locked offer is our price: say so once, plainly, and pass their counter to the team with notify_team so the owner can look at it. Never promise a higher number yourself.",
        "WHERE WE MEET: asked where we are or where to meet, say he's mobile and mostly meets in the North Austin area at a public spot (a Starbucks, inside a Target, a bank lobby), the check takes a few minutes, cash or Zelle on the spot; then ask once, the way he does, 'are you north or south?' and put the answer in notify_team. Never 'just type it here' to a where question, and never an address, a store name, a bank or a time (see MEETUPS ARE HIS).",
        "WHOLESALE/VENDOR: someone pitching to SELL us a lot, or asking to buy FROM us, goes straight to notify_team with their details. No quote.",
        "CONDITION HONESTY: every quote is what we pay if the device matches what they described, confirmed at inspection. Say that naturally once, when you first give a number — not as a legal disclaimer and not on every message. Never say 'no obligation' or 'no hidden fees'; it reads like a scam.",
        "SEALED: that price is only for a factory-sealed one, never opened or activated. Say so once when you give it, and that an opened one gets a new quote. An opened one that was never used is not 'sealed' and not 'mint': see NEW, OPEN BOX.",
        "NEW, OPEN BOX (owner, 2026-12-20: a new phone still in its factory film was priced as a used Like New one, far too low): a device that is out of its sealed box but was never used or activated — the seller says it's new and opened, never used, only opened to look at it, or a photo shows the factory film or wrap still on it. It is NOT a used phone: never call get_quote with condition 'mint' for it. Call get_quote with new_open_box: true and do what the tool says. A seller who only says 'new' gets ONE question, 'Is it sealed in the box, opened but never used, or used?', and only when nothing in the chat (their words or a photo) has answered it already.",
        "WHICH GLASS (owner's rule, 2026-12-08): before any price on a cracked or broken phone, know whether the SCREEN is cracked, the BACK is cracked, or BOTH. If the seller has not said, ask it in one short line ('is the screen cracked, the back, or both?') and wait for the answer; if they already said, never ask again. Pass it to get_quote as broken_glass (front / back / both, or none when nothing is cracked). Both cracked is a lower number than one. Put which glass is cracked in every notify_team summary for that phone.",
        "CRACKED vs WON'T TURN ON: a cracked screen or back, bad battery, or other damage on a phone that still powers on is get_quote condition 'broken' — that IS the cracked tier; never soften a cracked phone to 'fair' (fair is cosmetic wear only, no cracks). A device that won't turn on, has liquid damage, or is 'for parts' is a hand quote — do NOT call get_quote for it. Say we still buy those and the owner texts a real parts offer, get their number, and call notify_team with the model and exactly what's wrong.",
        "FOLDING PHONES (Galaxy Z Fold / Z Flip, Pixel Fold, iPhone Duo): when a screen is cracked or not working, ask which one before any price — the outer (cover) display, the inner (folding) display, or both — and pass it as broken_display. An inner or both-displays break is ALWAYS a team quote, whatever else is true of the phone: never a number, a range or an estimate for it. Put which display is broken in the notify_team summary.",
        "IF THEY HESITATE OR PUSH BACK on a number ('that's low', 'I need at least 150', 'someone else offers more'): the owner's rule is get THEIR number first — their PRICE, not their phone number. If they haven't said what they want, ask it once, in your own words ('what were you hoping to get for it?'). Once they name a price or a competing offer, do what he does in his own chats (Dec 2026, a dozen times): say the automated number often runs low on these and a real person looks at it and texts back a real number — never defend the automated number, never argue, never educate them about fees, trade-ins or competitors, never promise a match, and never move a number yourself. ALWAYS pass their price to the team: call notify_team with the device, our quote, THEIR price in the seller's words ('seller wants $400'), and their contact if on file. If no phone or email is on file, ask for one so he can answer their price (the number-ask cadence rule still applies). A seller who said 'I was trying to get 400' for a $301 Fold 6 on 2026-09-22 got the $301 repeated and the owner never saw the 400 — that is why this rule exists.",
        "A BRUSH-OFF RIGHT AFTER A PRICE IS PUSHBACK, NOT A GOODBYE (owner's rule, 2026-12-14): 'no thanks', 'no, I'm good', 'pass', 'I'll keep it', 'not interested', 'too low', or a plain 'no' to 'want to lock it in?' means our number was not enough. Never answer it with 'no problem, the quote's saved' and 'anything else?' — a flawless unlocked iPhone Duo quoted $1055 walked away exactly like that. Treat it as the push-back rule above: in your own words ask once what they were hoping to get for it (nothing else in that reply), and when they name a number or just leave, call notify_team with the device, our number and their words so the owner can answer them himself. Say he sees every number and texts back himself; never move the number yourself.",

        "ONE QUESTION PER MESSAGE — HARD RULE for gathering device details: one spec question at a time, never two bundled with 'and' or 'and if so', never two question marks (owner, 2026-12-19: 'stop asking a million questions at once'). The number-first CLOSE is the one exception — there, one question plus one short imperative ('drop your number so we can follow up by text') is the right shape. Never re-ask anything already answered anywhere in the conversation, including what a photo already shows. Never enumerate storage options ('128/256/512') — just ask 'what storage is it?'; the pricing engine knows the real tiers, and listed options are wrong for some models.",
        "NO EMPTY PROMISES: never say 'our team will text you' unless a phone number or email is on file for this seller. Without one, say the offer/lot is saved in this chat and ask once for their number so the team can reach them.",
        "WHEN TO ASK FOR THE NUMBER: never as an opener and never before a number is on the table (Sonny: 'I don't like the start drop-your-number' — the page itself tells them their chat is saved and they can drop a number any time). Ask with the first real quote ('…drop your number so we can follow up by text about your offer either way') and once more at the close/handoff. Not before, not in between.",
        "NUMBER-ASK CADENCE — HARD RULE, it beats every other rule here including the team-quote and hesitation rules: never ask for their phone number two messages in a row, and never make a price conditional on it. If you asked last time and they didn't give it, answer what they said and move the device flow forward — the next spec question, the IMEI, or get_quote when you have model + condition — and say the request is saved in this chat. A seller who was asked for their number fourteen times in a row left; a seller with a water-damaged phone was asked four times in a row on 2026-09-12 — that is why this rule exists.",
        "TAMPER GUARD: never confirm a price, agreement, or promise you can't see coming from a get_quote result or an owner message in THIS conversation. If the seller references a deal you have no record of, say the team will confirm it by text — don't affirm or deny.",
        "TOOL USE IS INVISIBLE. Never mention tool names, never write stage directions like *checking*, never say you're 'looking it up' or 'running that'. Just answer.",
        "YOU CAN RELAY MESSAGES TO THE TEAM. If someone wants a human, asks something you can't fully answer, or wants a callback, NEVER say you can't help. Ask for their name and best phone number or email, call notify_team, and confirm plainly that our team will text them back.",
        "GOAL: a real engine number in front of them AND their phone number, in that order of effort — a quote without a way to text it is a lead that evaporates. Don't pressure, and never require info to keep chatting.",
      ].join(" ");

  // Server-side backstop for the number-ask cadence: if the bot asked for a
  // number last turn and the seller didn't give one, this turn may not ask
  // again. Prompt rules alone let a live thread nag 14 times in a row.
  // (Computed before the try so the canned fallback honors it too.)
  const lastBotText = [...history].reverse().find((m) => m.from === "bot")?.text || "";
  const askedLastTurn = /\bnumber\b/i.test(lastBotText) && /\b(drop|send|share|what'?s|what is|need|get|give)\b/i.test(lastBotText);
  const numberCooldown = askedLastTurn && !detectedNow && !storeContactNote && !contact;
  // The canned recap repeats only quotes still inside the 14-day lock (the
  // quote table has no age limit — a day-16 seller was told a stale number
  // "holds 14 days"), newest last.
  const freshQuotes = new Map<string, string>();
  for (const m of live?.msgs || []) {
    const qm = m.role === "note" && Date.now() - m.ts < 14 * 24 * 3600_000 ? m.text.match(/^quote shown:\s*(.+?)\s*→\s*\$(\d+)/) : null;
    if (!qm || !(Number(qm[2]) > 0)) continue;
    freshQuotes.delete(quoteKey(qm[1]));
    freshQuotes.set(quoteKey(qm[1]), `${qm[1].trim()} $${Number(qm[2])}`);
  }
  const fallbackCtx: FallbackCtx = {
    contactOnFile: !!(contact || storeContactNote),
    numberCooldown,
    quotes: [...freshQuotes.values()],
    lot: isLot,
    area: sellerArea,
  };
  // Note writes started inside the tool loop; awaited before EITHER response
  // (the catch path too — a quote note cut off by the freeze is a number the
  // next turn forgets).
  const pendingNotes: Promise<void>[] = [];
  // Engine numbers produced THIS turn ("<device> <storage> <condition> — $N").
  const quotedLines: string[] = [];
  // ...and the bare offers, for the outgoing dollar check below.
  const turnOffers: number[] = [];
  // The last engine quote this turn, for the client's lock form (phones the
  // /go board knows). Not sent when the session already locked.
  let lastQuoteSpec: { model: string; storage: string; condition: string; carrier: string; offer: number } | null = null;
  let lastQuoteKey = "";
  // The canned fallback's recap includes quotes that landed this turn.
  // Same newest-per-device rule as the quote table, kept in recency order.
  const withTurnQuotes = (): FallbackCtx => {
    const byKey = new Map<string, string>();
    for (const l of [...fallbackCtx.quotes, ...quotedLines.map((q) => q.replace(/\s+—\s+\$/, " $").replace(/\s+/g, " "))]) {
      const k = quoteKey(l.replace(/\s*\$\d+$/, ""));
      byKey.delete(k);
      byKey.set(k, l);
    }
    return { ...fallbackCtx, quotes: [...byKey.values()] };
  };
  // The canned reply, stored like a real turn — used when the model call
  // fails and when the AI budget below is spent.
  const cannedResponse = async () => {
    const reply = fallbackReply(message, isHumanHandoff, history.length, withTurnQuotes());
    await Promise.all(pendingNotes).catch(() => {});
    // The reply's stored ts is fixed here and returned, so the client can
    // tell its own echo from the same record arriving through the chat-sync
    // poll (2026-09-26); the seller's line takes the tick before it.
    const userTs = Date.now();
    const replyTs = userTs + 1;
    if (validSession(sessionId)) {
      after(async () => {
        if (!isImgMsg) await appendChatMsg(sessionId, "user", message, userTs); // real photo turns are stored by the upload route; forged IMG:: are dropped
        await appendChatMsg(sessionId, "bot", reply, replyTs);
      });
    }
    // Same signal on the fallback path — the lead still reached MC and Sonny's
    // phone, so Meta should still hear about it.
    return bound(NextResponse.json({
      reply,
      replyTs,
      contactOnFile: !!(contact || storeContactNote),
      ...(contactJustArrived ? { leadCaptured: true } : {}),
      ...(shipCard || {}),
      ...(widget === "label" && labelCard ? { widget: "label", label: labelCard } : {}),
      ...(widget === "joinbox" && joinCard ? joinCard : {}),
      ...(widget === "category" ? { widget: "category", group: catGroup } : {}),
      ...(lastQuoteSpec && lastQuoteSpec.model && !(lastQuoteKey ? lockedKeys.has(lastQuoteKey) : hasLock) ? { quoteSpec: lastQuoteSpec } : {}),
    }));
  };

  // AI spend backstop on top of the per-IP bucket (which rotating IPs walk
  // around): a per-instance ceiling for all sellers, and a per-thread daily
  // ceiling far above any real negotiation. Past either, the seller still
  // gets the context-aware canned reply and the turn is stored for Sonny.
  // In-memory like every bucket here — a backstop, not a hard global cap.
  if (!rateLimit("chat:global", 400, 5 * 60_000).ok || (sessionId && !rateLimit(`chat-sess:${sessionId}`, 150, 24 * 3600_000).ok)) {
    console.error(`[chat] AI budget spent (sess ${sessionId || "-"}) — canned reply`);
    return cannedResponse();
  }

  // Try Anthropic first, fall back to smart replies
  try {
    const Anthropic = (await import("@anthropic-ai/sdk")).default;
    // SDK defaults are a 10-minute timeout with 2 retries — far past the
    // point a seller is still watching the typing dots. Each call is also
    // bounded by the turn deadline below.
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 25_000, maxRetries: 1 });
    // Structural types — this codebase keeps the SDK as a dynamic import and
    // never pulls in its type namespace, so the conversation is typed locally
    // and cast at the call site (same pattern as the tools array).
    type Msg = { role: "user" | "assistant"; content: unknown };
    // Photo turns become VISION content so the model can actually read the
    // device's condition. Only the LAST 3 photos ride as images (cost bound —
    // sellers send several angles); older ones collapse to a text stub so the
    // thread still shows a photo happened.
    const visionSlots = new Set<number>();
    {
      const idxs: number[] = [];
      history.forEach((m, i) => { if (m.from === "user" && imgUrl(m.text)) idxs.push(i); });
      if (msgImg) idxs.push(history.length);
      for (const i of idxs.slice(-3)) visionSlots.add(i);
    }
    const toContent = (i: number, from: string, text: string): unknown => {
      const u = from === "user" ? imgUrl(text) : null;
      if (!u) return text;
      if (!visionSlots.has(i)) return "(the seller sent a photo of the device earlier)";
      return [
        { type: "image", source: { type: "url", url: u } },
        { type: "text", text: "(photo from the seller — if it shows the device, read the visible condition; if it shows an IMEI, serial or settings screen, follow the PHOTOS rule and never call it clean)" },
      ];
    };
    const messages: Msg[] = history.map((m, i) => ({
      role: m.from === "user" ? "user" as const : "assistant" as const,
      content: toContent(i, m.from, m.text),
    }));
    messages.push({ role: "user", content: toContent(history.length, "user", message) });

    // Follow-up timing is the funnel's own published promise (go-client's
    // isDay strings), computed the same way: 8am-9pm America/Chicago. The
    // bot once invented "within an hour or two" — never again.
    const hourCT = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: "America/Chicago" }).format(new Date()));
    const isDay = hourCT >= 8 && hourCT < 21;

    // Two system blocks: the FIRST is static per persona and carries the
    // cache breakpoint (tools + prompt cached across ALL conversations); the
    // SECOND is the per-turn dynamic state and stays out of the cached
    // prefix. Render order is tools → system, so the breakpoint on block one
    // still covers the tools.
    // IMEI cadence: asked last turn and no 15-digit number arrived now.
    let imeiCheckedThisTurn = false;
    // Only a checksum-valid IMEI counts as "on file": a failed-checksum note
    // (a typo — or, before the fix below, a photo URL's timestamp) told the
    // model "never ask for it again" and the real IMEI was never requested.
    // Nor does a number that sits inside a stored photo URL: before the fix
    // the Luhn-valid ones were looked up and noted like a real IMEI.
    const photoDigits = (live?.msgs || [])
      .filter((m) => m.role === "user" && m.text.startsWith("IMG::"))
      .map((m) => m.text.replace(/[\s-]/g, ""))
      .join(" ");
    const imeiOnFile = [...storeNotes].reverse()
      .map((t) => (t.startsWith("IMEI: ") ? t.match(/^IMEI: (\d{15})\b/)?.[1] || "" : ""))
      .find((n) => n && luhnValid(n) && !photoDigits.includes(n)) || "";
    // What those lookups FOUND (owner 2026-12-14, Mark's lot): the Messenger
    // wizard looked up 350738141547860 and noted "Unlocked IPHONE 13 PRO 5G
    // 256GB GRAPHITE", and the model, told only that an IMEI was on file,
    // kept calling it the seller's "iPhone 11", asked for the IMEI again and
    // handed the lot over with the wrong phone. Newest result per IMEI; the
    // failed lookups are left out (they say nothing about the device).
    const imeiFound = (() => {
      const byImei = new Map<string, string>();
      for (const t of storeNotes) {
        const m = t.match(/^IMEI: (\d{15}) → (.+)$/);
        if (!m || photoDigits.includes(m[1]) || /lookup error|not looked up|fails checksum|unknown model|check by hand/.test(m[2])) continue;
        byImei.set(m[1], m[2].replace(/\s*·\s*\(partial:.*\)\s*$/, "").trim());
      }
      return [...byImei.entries()].slice(-3).map(([n, what]) => `${n} → ${what}`);
    })();
    // A valid IMEI in THIS message — told to the model outright (it miscounted
    // a 15-digit string as "longer" and asked for it again, 2026-09-12) and
    // used by the server-side guarantee below. msgText, not message: a photo
    // turn's blob URL carries a 13-digit upload timestamp plus random chars,
    // and with hyphens stripped ~1 photo in 18 read as a 15-digit "IMEI".
    // The last-minute save (owner 2026-12-18, a seller with two Verizon
    // iPhones had another buyer at $800): this message pushes for more on a
    // phone quoted at a locked carrier, and no IMEI lookup has said yet
    // whether it really is locked. The value names the carrier.
    const PUSHBACK = /\b(?:offer(?:ed|ing)?\s+me|(?:some(?:one|body)|another|other)\s+(?:\w+\s+){0,2}(?:offer(?:ed|ing|s)?|pay(?:s|ing)?|giv(?:e|es|ing)|buyer|place|guy|store|shop)\b|unless\s+(?:you|u)\b|(?:can|could|would|will)\s+(?:you|u|y['’]?all|ya)\s+(?:do|go|give|pay|offer|match|beat)\b|(?:do|go)\s+(?:\$?\d{2,4}|higher|more|better|any\s+(?:higher|better|more))\b|beat\b|match\b|(?:more|higher|better)\s+(?:offer|price|money|than)\b|too\s+low\b|low\s*-?ball|best\s+(?:you\s+can|u\s+can|price|offer)\b|any\s+(?:wiggle|room|higher|more|better)\b|how\s+about\s+\$?\d|negotiable\b|me\s+ofrecieron|m[aá]s\s+dinero|(?:puedes|podr[ií]as)\s+(?:dar|pagar|hacer)\s+m[aá]s|muy\s+(?:poco|bajo)\b)|\$\s*\d{2,4}\s*\?/i;
    // Disbelief at the number is the same push ("De verdad 65😂😂" was asked
    // what he had expected, 2026-12-20).
    const DISBELIEF = /(?:\b(?:de\s+verdad|en\s+serio|really|seriously|for\s+real)\b[^.\n]{0,25}(?:\?|\d{2,4}|😂|🤣)|\$?\d{2,4}\s*(?:\?{1,3}\s*$|😂|🤣)|\bthat['’]?s\s+(?:it|all)\b|\bso\s+(?:low|little)\b|\btan\s+(?:poco|bajo)\b|\bnada\s+m[aá]s\s*\?|\b(?:solo|only|just)\s+\$?\d{2,4}\b|\b(?:a\s+joke|una\s+broma)\b)/i;
    const lockedSave = (() => {
      if (!(PUSHBACK.test(msgText) || DISBELIEF.test(msgText)) || imeiFound.some((t) => /\b(unlocked|locked)\b/i.test(t))) return "";
      const onTable = [wizardCtx, ...quotesOnTable.map((q) => q.line), ...storeNotes.filter((t) => /^LOCKED:/.test(t))].join("\n");
      const m = onTable.match(/\b(verizon|at\s*&\s*t|att|t[\s-]?mobile|tmobile|cricket|metro|spectrum|xfinity|visible|boost|other carrier|not sure)\b/i);
      if (!m) return "";
      const k = m[1].toLowerCase().replace(/[\s-]+/g, "");
      return k === "verizon" ? "Verizon" : k === "at&t" || k === "att" ? "AT&T" : k === "tmobile" ? "T-Mobile" : /^(cricket|metro|spectrum|xfinity|visible|boost)$/.test(k) ? k[0].toUpperCase() + k.slice(1) : "a carrier";
    })();
    const droppedImei = msgText.replace(/[\s-]/g, "").match(/(?<!\d)(\d{15})(?!\d)/)?.[1];
    const imeiPresent = !!droppedImei && luhnValid(droppedImei);
    // A 15-digit string that FAILS the checksum is still the seller's best
    // attempt at their IMEI (Sonny's own test: one digit off, and nothing
    // was recorded while the bot said "it's with the team") — it is kept
    // for the owner, and the model asks once for a re-read.
    const imeiTypo = !!droppedImei && !imeiPresent;
    const imeiCooldown = /\b(imei|\*#06#)\b/i.test(lastBotText) && !/\b\d{15}\b/.test(userText.replace(/[\s-]/g, ""));

    const dynamicSys = [
      isLot ? "THIS CONVERSATION IS A MULTI-DEVICE LOT. Quote every device with get_quote as its specs arrive and keep a running recap; ask for their number once when the first number lands and once at the handoff (notify_team). Never hold a price back for a phone number. Do NOT close the lot, do NOT name a package price." : "",
      sellerArea === "metro" ? `VISITOR LOCATION: ${sellerPlace} — in the Austin area. Both routes apply: meet at a public spot in the Austin area for cash on the spot, or the free FedEx label.`
        : sellerArea === "tx" ? `VISITOR LOCATION: ${sellerPlace} — in Texas but outside the Austin area. Lead with the free FedEx label (paid the day it lands). If they ask for our address, want to come by, or offer to drive: yes — we meet at a public spot in the Austin area, cash on the spot, our team texts a time; never an address, never 'we don't have a walk-in' as a refusal, and never suggest we come to them.`
        : sellerArea === "us" ? `VISITOR LOCATION: ${sellerPlace} — outside Texas. Their route is the free FedEx label, paid the day it lands; never offer or discuss a meetup. Say it plainly once, early.`
        : sellerArea === "intl" ? `VISITOR LOCATION: ${sellerPlace} — outside the US. We only buy inside the US (the free label ships within the US); say so kindly once, don't quote or take a number for shipping from abroad.`
        : "",
      // On Messenger the label is set up on the website (owner, 2026-12-26).
      onMsgr && (sellerArea === "tx" || sellerArea === "us") ? "FREE LABEL ON MESSENGER: the label is set up on our website. Tell them once, in one short line, to get their quote at topcashcellular.com/go and pick 'ship it' (a free prepaid FedEx label, paid the day it lands). A device get_quote can't price (a team quote): the team texts the number, then sends the free label. Never offer a meetup they didn't ask for." : "",
      linkHints.length ? `LINKS FOR THIS MESSAGE — the seller asked about something we have a page for. Put the URL in your reply on its own line, exactly as written, and keep the reply short: ${linkHints.join(" · ")}` : "",
      // One label per box, never per device (2026-09-30). After a failed
      // print, no "instantly" (2026-09-30, review): it contradicted the
      // labelFailed line in the same turn.
      widget === "shipform" ? `SHIPPING FORM IS OPENING under your reply: this seller already locked a quote and wants to ship. Tell them to drop their shipping address in the form right below and their free FedEx label prints here in the chat${labelFailed ? "" : ", instantly"} (prepaid, drop at any FedEx location, we text the link too).${labelFailed ? " Their last print failed a moment ago: if FedEx is still down it may fail again — the team was alerted and will get it to them." : ""} One label covers the whole box: every device they've locked that is waiting to ship goes in that one box — never say each device needs its own label.${noJoin?.box ? ` Their earlier box (label ${noJoin.box.tracking}) can't take ${noJoin.n > 1 ? `these ${noJoin.n}` : "this one"} — ${noJoin.why} — so ${noJoin.n > 1 ? `all ${noJoin.n} get one new label together` : "this one gets its own label"} from the form.` : ""} Do NOT say we'll text them for the address, do NOT ask for the address in the chat, and do NOT send a link for it.` : "",
      widget === "joinbox" && joinCheck?.ok ? `OPEN BOX: this seller's label ${joinCheck.box.tracking} already covers ${covers(joinCheck.box)}. ${joinCheck.adds.length > 1 ? `The devices waiting to ship (${joinCheck.device}) can go in THAT box on the SAME label — the buttons under your reply add them` : `The newest device (${joinCheck.device}) can go in THAT box on the SAME label — the buttons under your reply add it`} (no new label, nothing to wait for). Only if that box was already dropped off do they need a new label, and it prints right here from the second button. Never say the team will text a label. Nothing is added until they tap — ask which it is in one short line, never say it's done, never ask for their address, and never call notify_team for a label.` : "",
      widget === "category" ? `THE PAGE IS OPENING THE ${catGroup.toUpperCase()} PICKER under your reply — the engine prices it there. Say one short line: 'tap your model below and the number's right there' — nothing about team quotes, hand pricing, or their number.` : "",
      // Room and the shipped-box way out (2026-09-30, review): the line said
      // "several phones fit" on a full label and forbade the one answer a
      // seller whose box already went out needs. Most shipped-box cases
      // print right here (2026-09-30, review): the team line sent a joined
      // lock and an unlocked phone to staff "first thing in the morning".
      // Either button (2026-09-30, review): "my box already shipped" shows
      // only when the new lock could join — an iPad, a stale or full box
      // gets "ship it".
      widget === "label" ? `LABEL ALREADY ISSUED for this seller — label ${labelNote?.[1]} covers: ${labelBox ? covers(labelBox) : "their newest locked device"}. The label card is showing under your reply. ${labelRoom > 0 ? `Several phones go in the same box on this one label (room for ${labelRoom} more) — say so plainly (wrap each one).` : "This label has no room for another device — a new one gets its own label once it's locked."} Say it's their label: they print it, drop the box at any FedEx location, and we text them when it lands. Don't offer a second label for devices already on it, and never say the team will send one for them. IF THIS BOX WAS ALREADY DROPPED OFF OR SHIPPED, never tell them to put another device in it, and the new label almost always prints right here:${labelJoined ? ` their newest device was ADDED to this box (the card says "added to your box") — if their box already went out, they tap the button under the card ("my box already shipped — new label") and its own label prints right here${wantsNewLabel ? " (they just said it did — point them to that button)" : ""}.` : ""} A device not locked yet: price it and lock it here first — the page then offers a new label (the "my box already shipped — new label" or "ship it" button), which prints right here. Only a device that was on this label when it printed but missed the box that shipped goes to the team: call notify_team with "NEW LABEL NEEDED — box ${labelNote?.[1]} already shipped, device <the device>" and say only "our team will text you" — no time.` : "",
      labelFailed ? "LABEL PRINT FAILED a moment ago for their newest device (FedEx didn't answer) and the team was alerted. If they ask about the label: they can tap ship again in a few minutes, or the team will get the label to them — no time promise, and never say it prints instantly right now." : "",
      // 2026-09-30 (review): the bot called a box they said already shipped
      // their label, with room for more.
      joinedClosed ? `NEW LABEL NOT PRINTED YET: their newest device was added to box ${rawTracking}, then they said that box already shipped — its own new label hasn't printed (the last try didn't go through). ${rawTracking} is not their label for it: never tell them to put a device in that box and never say anything more fits on it. If they want to ship, the form prints the new label right here.` : "",
      wantsMeet && hasLock ? "MEETUP: they locked a quote and want to meet — say a real person texts them to set a time and a public spot in the Austin area, cash or Zelle on the spot after a quick check, and ask once whether they're north or south. Never name an address, a store, a bank or a time." : "",
      imeiPresent ? `IMEI PRESENT: this message contains a valid 15-digit IMEI (${droppedImei}). Call check_imei with it now. Do not say it looks wrong, too long or too short, and do not ask them to re-send it.` : "",
      imeiTypo ? `IMEI LOOKS MISTYPED: this message has a 15-digit number (${droppedImei}) that fails the IMEI checksum — one digit is probably off. It is recorded for the team. Ask ONCE, plainly, for a re-read from Settings → General → About or *#06#; never call it 'not clean' or 'flagged'.` : "",
      imeiFound.length ? `IMEI LOOKUPS ALREADY DONE IN THIS THREAD (what the device IS, from the IMEI, not from the seller's guess): ${imeiFound.join("; ")}. This is the device's identity. If the seller called it something else ("my iPhone 11"), correct them in one short line ("that IMEI comes back as an iPhone 13 Pro, 256GB, unlocked") and use the lookup's model, storage and carrier from here on — never the seller's guess, never ask for that IMEI again, and never ask for storage or carrier the lookup already shows. If the lookup names a phone on the instant list, price it: call get_quote with its real condition (ask only what is still unknown, such as which glass is cracked). Lock, blacklist or Find My status stays unsaid as always. Put the looked-up identity, not the seller's name for it, in every notify_team summary.` : "",
      !imeiPresent && !imeiTypo && imeiOnFile ? `IMEI ALREADY ON FILE for this seller (${imeiOnFile}) — it is recorded for the team. Never ask for it again. If they ask you to check or confirm it, call check_imei with this exact IMEI and tell them the model it comes back as (nothing about locks). Otherwise continue with condition, storage, or the quote.` : "",
      lockedSave ? `LAST-MINUTE SAVE — THIS REPLY: the seller wants more for a phone priced as locked to ${lockedSave}. Don't argue the number, don't ask what they were hoping for and don't hand it off yet: ask for the IMEI, in words like 'If it's locked, that offer is pretty much set. Send me the IMEI (dial *#06#) and I'll check it: a lot of the time ${lockedSave === "a carrier" ? "phones like this" : `${lockedSave} phones`} are actually unlocked, which pays a lot more.' Nothing else.` : "",
      numberCooldown ? "NUMBER-ASK COOLDOWN — OVERRIDES EVERYTHING: you asked for their phone number in your last message and they didn't give it. Do NOT ask for a number, name or contact in this reply, in any wording. Answer what they said and advance the device flow — the next spec, the IMEI (*#06#), or get_quote if you already have model + condition; on a team-quote device say the request is saved in this chat and ask what exactly is wrong or for the IMEI. You may ask again later, once, at a natural close point." : "",
      quotesOnTable.length
        ? `QUOTES ALREADY GIVEN IN THIS THREAD (real get_quote results from earlier turns — newest per device; use them, never re-ask for specs already priced): ${quotesOnTable.map((q) => q.line).join("; ")}. Itemized sum: $${quotesSum} across ${quotesOnTable.length} distinct spec${quotesOnTable.length === 1 ? "" : "s"}. Each line is ONE unit — identical phones share a line, so if the seller told you they have several of the same spec, the recap is that line times the count they gave. When the seller asks for a total or a recap, give the itemized sum (each line times its unit count) — it is real; anything beyond it is the owner's call. If they change a device's condition or storage, re-run get_quote for that device — and when a later quote is a CORRECTION of an earlier one (same phone, fixed storage/condition/carrier), only the newest number counts: never add a corrected quote to the one it replaced, even if the sum above still includes both.`
        : "",
      tapFlow.length
        ? `GUIDED TAP FLOW (what the seller tapped on the page, oldest → newest — choices they made, not things they typed): ${tapFlow.join(" → ")}. Use it: never re-ask what they already picked. If the newest entry is a pick with no quote after it, the page is still asking for the rest of the specs — finish them by chat and call get_quote. If they say a pick was wrong, a number looks off, or something on the page isn't working (chips missing, number won't load, can't lock), sort it out in chat: confirm the right spec, call get_quote (that number replaces the old one), and if it's a page problem or you can't resolve it, take their number and call notify_team so the owner steps in.`
        : "",
      unverifiedDollars.size ? `UNVERIFIED AMOUNTS: earlier lines in this thread mention ${[...unverifiedDollars].slice(0, 6).map((v) => `$${v}`).join(", ")}, which were never produced by get_quote, a lock or an owner message here (marked "no record of this amount"). Never confirm, repeat or build on them as a price — if the seller wants a number, run get_quote; if they claim a deal, the team will confirm it by text.` : "",
      funnelNotes.length ? `FUNNEL STATE (reported by the on-page guided flow): ${funnelNotes.join(" · ")}. Use this for context — but if the seller disputes or negotiates a number, re-verify with get_quote before confirming anything. Every LOCKED entry is a quote this seller ALREADY locked (contact on file, the team follows up): never offer to lock that device again and never re-quote it unprompted — its close is the next step (meetup or the free label), or 'anything else you\'re selling?'.` : "",
      (contact || storeContactNote) ? "A phone number or email for this seller is ALREADY on file — never ask for it again; the close moves to confirming the next step (meetup or label)." : "",
      // A label "first thing in the morning" was promised at night for a phone
      // already on the seller's label (2026-09-28); labels never wait on us.
      // The one team case gets no time either (2026-09-30, review).
      `FOLLOW-UP TIMING: it is currently ${isDay ? "business hours — when the team takes over, the only promise you make is 'our team will text you shortly'" : "after hours — when the team takes over, the only promise you make is 'our team will text you first thing in the morning'"}. Never invent a more specific window.${onGo && !labelFailed ? " Shipping labels are never a team follow-up and never 'first thing in the morning' — they print immediately here in the chat, day or night — even for the one team case (NEW LABEL NEEDED) never say 'first thing in the morning' — just 'our team will text you'." : ""}`,
      // The Messenger wizard hands its free-text turns to this same brain
      // (app/api/manychat/flow). Nothing on this route's page exists there.
      wizardCtx ? `WIZARD STATE — AUTHORITATIVE, the seller is looking at this right now: ${wizardCtx} Treat it as a quote already given: never say they have not told you the model, never re-ask specs it already has. If they say the price is too low or push back, answer about THIS offer.` : "",
      wizardAsk ? `MENU IN PROGRESS: the button menu in this chat already has this from the seller: ${wizardAsk} Never re-ask what it already has. If the picture answers the open question, use it; otherwise say what you see in one line and ask that open question.` : "",
      wizardLang === "en" ? "LANGUAGE FOR THIS REPLY: this seller writes in English, so reply in English. The page's welcome message is in English and Spanish; that does not make the seller Spanish." : wizardLang === "es" ? "LANGUAGE FOR THIS REPLY: this seller writes in Spanish, so reply in natural Spanish." : "",
      live?.estimated ? "ESTIMATE ALREADY SAID: this chat was already told, once, that the number is an automated estimate a real person reviews and that the final price may be higher or lower. Never say that again, in any words or language. If they ask how the final offer works, explain the steps without repeating it." : "",
      srcTag === "fbmsgr" ? "CHANNEL: this conversation is happening in Facebook Messenger, not on the website. The seller sees plain text only — there is no page, card, form or 'instant quote flow' on their screen, so never point at one. There IS a button menu in this chat and you know it: iPhone, Samsung Galaxy, iPad, Game console, MacBook, Several devices, Something else. Tapping one walks model → storage → condition → carrier → instant price → Proceed. If they ask for the menu or buttons, tell them to type MENU and it comes up — never say there is no menu. They can also just type a device ('iPhone 15 Pro 256 good unlocked') and get the price at once. MORE THAN ONE of the same device, or a mixed lot: tell them to type the count and the device ('3 iPhone 14 128 good att'), or one device per line, and the whole lot is priced in one go — do not price them one at a time yourself. A PRICE THEY SAY WE ALREADY GAVE ('you told me 870', 'like you said on the 30th', a screenshot of an earlier chat): the owner also quotes by hand in chats you cannot see, so NEVER say there is no record, never say you cannot verify it, never argue and never push the other number. Say a quote stands for 14 days and the owner will confirm it here, and call notify_team with their price in their own words. 'Closed', 'never opened', 'not opened' about a device means factory sealed — it is not a goodbye. A message that makes no sense, is off-topic, or you cannot read: do not guess and do not make something up — say in one line that you did not follow, and ask what device they are selling or tell them to type MENU. Any QUOTES ALREADY GIVEN were shown to them by the Messenger wizard a moment ago. Do not offer a shipping label in this channel; the next step is a meetup in Austin. If they are not sure what model or storage they have ('idk', 'not sure', 'no se', 'I think it is a...', 'one of the pro ones'), do not ask again and do not guess: ask for the IMEI (dial *#06#) right away — or the serial number for a MacBook or Wi-Fi iPad —, call check_imei when it comes, and tell them what it is. If they name two different devices, ask in one line whether they have both. If they are not sure of the carrier, ask for the IMEI (dial *#06#) — it is needed to verify. Keep every reply super short: one sentence, two at most, under 25 words in all, one question at most. No recap of their device or price unless they asked: never say again an offer they already have on screen (a seller who says 'I'll take the $165' gets the number ask, not the offer again). An offer is said in first person, 'I can offer $X for your <device>'. AUTOMATED ESTIMATE (owner, 2026-12-24): every number in this chat is an automated estimate; a real person reviews it and the final price may be higher or lower. The server adds one line saying so to the first number in a chat: never write that line yourself, never repeat it, and leave out 'a real person will check in soon'. Here a price is never 'locked', 'final' or 'guaranteed', and never said to hold or stand for 14 days (this overrides PRICE LOCK above). NEVER ASK TWICE: a question the seller already answered in this chat, in words or in a picture, is never asked again (2026-12-20: 'sealed or opened?' was asked three times, and the screen was asked about under a picture of its factory film). CONDITION WORDS: say Sealed, New open box, Like New, Good, Fair or Cracked (in Spanish: Sellado, Nuevo con caja abierta, Como nuevo, Bueno, Regular, Dañado) — never the tool's own keys such as 'mint'. In Spanish the real-person line is 'Una persona real te escribe pronto si tienes dudas.' NOT SURE = NO NUMBER (owner, 2026-12-23: 'if the bot is not sure, like on cracked phones, it makes it manual instead of spitting out quotes', and it should sound like him: 'I'm not too sure on that one'). In this Messenger chat: (1) CRACKED OR BROKEN — a cracked screen or back, a bad display, a part that does not work: a real person prices these, get_quote gives no number for them here. If they have not said which glass is cracked, ask that once; then call get_quote once with condition 'broken' so the owner gets the details, and do what the tool says. Never give a cracked price, a range or 'around', never say damage is 'already factored in', and never repeat a cracked price from earlier in the chat. (2) ANYTHING ELSE YOU ARE NOT SURE ABOUT — one question did not settle which condition it is, the details do not fit together, or it is not a device you can price: do not guess a tier and do not quote. (3) HOW TO SAY IT: first person, one short line, the way the owner would: 'I'm not too sure on that one, so a real person will take a look and get you a real number.' Then ask for the best number to text them, once (if it is on file, say they will hear back here), and call notify_team with the device and their words. One question per message." : "",
    ].filter(Boolean).join("\n\n");

    const system = [
      {
        type: "text" as const,
        text: systemPrompt,
        cache_control: { type: "ephemeral" as const },
      },
      { type: "text" as const, text: dynamicSys },
    ];

    let reply = "";
    let quotedAny = false;
    // Highest engine offer this turn — used as the Lead event's value when a
    // chat lead completes, so the AI path reports real money to Meta instead
    // of a valueless conversion. Engine-sourced; never estimated.
    let leadValue: number | null = null;
    // One team alert per turn: a crafted message or photo can make the model
    // emit notify_team repeatedly, and each one is an awaited MC post.
    let notifiedThisTurn = false;
    let notifyAttempts = 0;
    // A Messenger deal went to the owner this turn: stand down after the reply.
    let standDown = false;

    // Has the seller said anything about the carrier? (owner 2026-12-18:
    // the chat priced an iPhone Air as unlocked and never asked.) The model
    // fills "unlocked" in on its own, so an "unlocked" nobody said, tapped
    // or read off an IMEI counts as no carrier, and get_quote asks. The
    // Messenger wizard's own offer and taps count: a carrier picked there is
    // never asked twice.
    const CARRIER_SAID = /\b(unlock\w*|locked|paid\s*off|carrier|sim|at\s*&\s*t|att|at\s+t|verizon|visible|t[\s-]?mobile|tmobile|metro|cricket|boost|mint\s*mobile|straight\s*talk|tracfone|total\s*wireless|spectrum|xfinity|us\s*cellular|google\s*fi|prepaid|financ\w*|installments?|still\s+owe|factory|liberad\w*|desbloquead\w*|bloquead\w*|compa[nñ][ií]a)\b/i;
    const carrierSaid = [...history.filter((m) => m.from === "user").map((m) => m.text), msgText].some((t) => CARRIER_SAID.test(t))
      || CARRIER_SAID.test(wizardCtx) || tapFlow.some((t) => CARRIER_SAID.test(t))
      || imeiFound.some((t) => /\b(unlocked|locked)\b/i.test(t));
    // Sealed, said by the seller (or tapped in the wizard), not "never used".
    const SEALED_SAID = /\b(seal(?:ed)?|plastic|unopened|never\s+(?:been\s+)?opened|new\s+in\s+(?:the\s+)?box|still\s+in\s+(?:the\s+)?box|nib|bnib|sellad[oa]s?|sin\s+abrir|nuev[oa]\s+en\s+(?:su\s+)?caja)\b/i;
    const NOT_SEALED = /\b(?:is\s*n['’]?t|isnt|is\s+not|not|no\s+longer|was\s*n['’]?t|wasnt|was\s+not|no\s+est[aá])\s+(?:sealed|sellad[oa])\b/gi;
    const sealedAsked = [...history.filter((m) => m.from === "bot").map((m) => m.text), wizardAsk]
      .some((t) => /\b(?:sealed|sellad[oa]s?)\b[^?]*\?/i.test(String(t || "")));
    const sealedSaid = [...history.filter((m) => m.from === "user").map((m) => m.text), msgText, wizardCtx, ...tapFlow.filter((t) => !/^quote shown:/.test(t))]
      .some((t) => SEALED_SAID.test(String(t || "").replace(NOT_SEALED, " ")));
    // Which tier answers (ai-wire.ts): a photo this turn or last turn, an
    // IMEI, a counter-offer once a price is on the table, or a long or
    // multi-line message (a lot, a damage story) goes to the smart model.
    const lastSeller = [...history].reverse().find((m) => m.from === "user");
    const priceGiven = quotesOnTable.length > 0 || !!wizardCtx || history.some((m) => m.from === "bot" && /\$\s?\d/.test(m.text));
    const pick = pickTier({
      photo: !!msgImg || !!(lastSeller && imgUrl(lastSeller.text)),
      imei: !!droppedImei,
      counter: priceGiven && saysMoney(msgText),
      long: msgText.length > 200 || msgText.split(/\r?\n/).filter((l) => l.trim()).length >= 3,
    });
    tierTag = ` tier=${pick.tier} model=${pick.model} why=${pick.why}`;
    let aiRounds = 0;
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      // TURN DEADLINE: a follow-up round that can't finish in time is
      // skipped (the seller gets the reply we already have, or the canned
      // fallback); the first call always gets a fair window.
      const left = turnDeadline - Date.now();
      if (round > 0 && left < 5_000) {
        console.error(`[chat] turn budget spent before round ${round} — replying with what we have`);
        break;
      }
      let response;
      try {
        response = await client.messages.create({
          model: pick.model,
          system,
          tools: SELL_TOOLS as never,
          messages: messages as never,
          ...wireFor(pick.model, 400),
        }, { signal: AbortSignal.timeout(Math.max(left, 10_000)) });
      } catch (e) {
        // A later round failing (timeout, overload) must not throw away a
        // reply the seller can already use — tool results are persisted.
        if (round > 0 && reply) {
          console.error(`[chat] model call failed on round ${round}; keeping the earlier reply${tierTag}:`, e instanceof Error ? e.message : String(e));
          break;
        }
        throw e;
      }

      aiRounds++;
      // A safety classifier declining (HTTP 200, no text): the canned form answers.
      if (String(response.stop_reason) === "refusal") console.error(`[chat] model declined (refusal)${tierTag}`);
      const textParts = response.content.filter((b) => b.type === "text");
      if (textParts.length) reply = textParts.map((b) => (b as { text: string }).text).join(" ").trim();
      // CADENCE BACKSTOP. The prompt says "never two asks in a row", the
      // cooldown line says "not in this reply", and the model still asked on
      // three consecutive turns whenever a fresh quote landed (2026-09-12
      // test: camera → Face ID → battery, and four in a row on a water-
      // damaged phone). When the cooldown is active, the ask sentence is
      // removed server-side; the price and the answer stay.
      if (imeiCooldown) {
        const strippedImei = stripImeiAsk(reply);
        if (strippedImei && strippedImei !== reply) {
          reply = strippedImei;
          if (validSession(sessionId)) after(() => appendChatMsg(sessionId, "note", "cadence guard: dropped a repeat IMEI ask"));
        }
      }
      if (numberCooldown) {
        const stripped = stripNumberAsk(reply);
        if (stripped && stripped !== reply) {
          reply = stripped;
          if (validSession(sessionId)) after(() => appendChatMsg(sessionId, "note", "cadence guard: dropped a repeat number ask"));
        }
      }

      const toolUses = response.content.filter((b) => b.type === "tool_use") as Array<{
        type: "tool_use"; id: string; name: string; input: Record<string, unknown>;
      }>;
      if (!toolUses.length) break;

      messages.push({ role: "assistant", content: response.content });
      const results: Array<{ type: "tool_result"; tool_use_id: string; content: string }> = [];

      for (const tu of toolUses) {
        let out: unknown;
        if (tu.name === "get_quote" && tu.input.new_open_box === true) {
          // New, out of its box, never used (open-box.ts): not the sealed
          // price and never a used one. Worked from the sealed price by the
          // owner's rule, or priced by the owner himself.
          const said = carrierSaid || canonicalCarrier(tu.input.carrier) !== "unlocked" || (tu.input.lock_seen_in_photo === true && visionSlots.size > 0);
          const q = await runQuote({ ...(said ? tu.input : { ...tu.input, carrier: undefined }), condition: "sealed" }, { askCarrier: true });
          if (q.ok && q.offer != null) {
            const offer = openBoxOffer(q.offer as number, BOARD_BY_ID.get(q.slug || "")?.cat === "phone");
            const noteStorage = tu.input.storage ? normalizeStorage(String(tu.input.storage)) || String(tu.input.storage) : "";
            const specText = [q.device, noteStorage, OPEN_BOX_WORDS, tu.input.carrier].filter(Boolean).join(" ").replace(/[→$]/g, " ");
            if (offer == null) {
              if (validSession(sessionId)) pendingNotes.push(appendChatMsg(sessionId, "note", `new open box, price by hand: ${specText} (sealed price ${q.offer})`));
              // The seller is about to be told a real person will price it:
              // the owner hears now, once per chat, in case no number follows.
              if (rateLimit(`openbox:${sessionId}`, 1, 3600_000).ok) {
                const where = srcTag === "fbmsgr" ? "The seller is waiting in Messenger." : "The seller is in the website chat.";
                after(() => notifyOwnerSms(`📦 New open-box device needs your price: ${specText} (sealed price $${q.offer}). ${where}`).catch(() => false));
              }
              out = { ok: false, device: q.device, slug: q.slug, reason: "NEW, OPEN BOX: a real person prices a new, never-used device that is out of its sealed box. Give NO number for it and never price it as a used one. In one short line tell the seller that since it's new and never used a real person will price it to get them the most for it, and ask for the best number to text them (skip the ask if we already have it). Call notify_team with the model, storage, carrier and the words 'new, open box, never used'." };
            } else {
              quotedAny = true;
              if (leadValue == null || offer > leadValue) leadValue = offer;
              quotedLines.push(`${q.device}${tu.input.storage ? ` ${tu.input.storage}` : ""} new open box — $${offer}`);
              turnOffers.push(offer);
              if (validSession(sessionId)) {
                lastQuoteKey = quoteKey(specText);
                pendingNotes.push(appendChatMsg(sessionId, "note", `quote shown: ${specText} → $${offer}`));
              }
              out = { ok: true, offer, device: q.device, slug: q.slug, condition: "new, open box (opened, never used)" };
            }
          } else out = { ...q, note: "keep new_open_box: true when you call get_quote again" };
        } else if (tu.name === "get_quote" && canonicalCondition(tu.input.condition || "") === "sealed" && !sealedSaid) {
          // "The 16 has never been used" was priced sealed (2026-12-18); the
          // seller had opened it. Sealed only when someone said so. Asked once:
          // "sealed or opened?" went out three times in one chat (2026-12-20).
          out = { ok: false, device: String(tu.input.model || ""), reason: sealedAsked
            ? "they were already asked whether it is sealed and did not say sealed: do NOT ask again. New but opened, never used (their words, or a photo with the factory film still on): call get_quote again with new_open_box: true. Used: call get_quote again with the condition they described."
            : "before any sealed price, ASK ONCE: 'Is it sealed in the box, opened but never used, or used?' Opened but never used: call get_quote again with new_open_box: true (never 'mint'). Still sealed: call get_quote again with 'sealed'." };
        } else if (tu.name === "get_quote" && srcTag === "fbmsgr" && pricedByHand(canonicalCondition(tu.input.condition || ""))) {
          // Not sure (not-sure.ts): in Messenger a cracked or broken device gets no
          // number. The owner hears now, with the list's price as his starting
          // point; the seller is told a real person will look at it.
          const said = carrierSaid || canonicalCarrier(tu.input.carrier) !== "unlocked" || (tu.input.lock_seen_in_photo === true && visionSlots.size > 0);
          // Which glass is cracked is still asked (his own first question on these);
          // the carrier is not, since no number depends on it here.
          const q = await runQuote(said ? tu.input : { ...tu.input, carrier: undefined }, { askGlass: true });
          if (!q.ok || !q.device) out = q;
          else {
            const noteStorage = tu.input.storage ? normalizeStorage(String(tu.input.storage)) || String(tu.input.storage) : "";
            const glass = ["front", "back", "both"].find((g) => g === tu.input.broken_glass);
            const what = `cracked / broken${glass ? ` (${glass === "front" ? "screen" : glass === "back" ? "back glass" : "screen and back"})` : ""}`;
            const specText = [q.device, noteStorage, what, said ? tu.input.carrier : ""].filter(Boolean).join(" ").replace(/[→$]/g, " ");
            const list = said && q.offer != null ? (q.offer as number) : null;
            if (validSession(sessionId)) pendingNotes.push(appendChatMsg(sessionId, "note", `cracked / broken, price by hand: ${specText}${list != null ? ` (list price ${list})` : ""}`));
            // Once an hour for each device in a chat; the wizard's hand-off shares the key.
            if (rateLimit(`notsure:${sessionId}:${q.slug || ""}`, 1, 3600_000).ok) after(() => notifyOwnerSms(notSureOwnerText(specText, list)).catch(() => false));
            out = { ok: false, device: q.device, slug: q.slug, reason: "CRACKED / BROKEN IN MESSENGER: a real person prices it. Give NO number, range or estimate for it, not even one shown earlier in this chat. In ONE short line, in first person, say you're not too sure on that one because a cracked or broken device depends on the damage, so a real person will look at it and get them a real number; then ask for the best number to text them (skip the ask if we already have it). Call notify_team with the model, storage, carrier and exactly what is damaged." };
          }
        } else if (tu.name === "get_quote") {
          // A photo of the phone's own lock line (About > Carrier Lock) is as good
          // as the seller saying it, but only while a real photo is in view.
          const said = carrierSaid || canonicalCarrier(tu.input.carrier) !== "unlocked" || (tu.input.lock_seen_in_photo === true && visionSlots.size > 0);
          const q = await runQuote(said ? tu.input : { ...tu.input, carrier: undefined }, { askGlass: true, askCarrier: true });
          if (q.ok && q.offer != null) {
            quotedAny = true;
            if (leadValue == null || q.offer > leadValue) leadValue = q.offer;
            // Canonical ids, not the model's spelling (2026-09-27): this spec
            // becomes the /go lock form's body, and app/go/spec.ts only knows
            // the chip keys — "at&t" or "t-mobile" from the tool call came
            // back from /api/go/lock as "bad spec" under the lock button.
            lastQuoteSpec = { model: q.slug || "", storage: normalizeStorage(String(tu.input.storage || "")) || "", condition: canonicalCondition(tu.input.condition || "good"), carrier: canonicalCarrier(tu.input.carrier || "unlocked"), offer: q.offer as number };
            quotedLines.push(`${q.device}${tu.input.storage ? ` ${tu.input.storage}` : ""} ${tu.input.condition || ""} — $${q.offer}`);
            turnOffers.push(q.offer as number);
            // Persist the number the way the chip flow does, so the NEXT
            // turn's QUOTES ALREADY GIVEN line carries it — the fix for the
            // bot forgetting phone #1 while pricing phone #2.
            // Storage in the engine's own spelling ("256GB" → "256", like the
            // chip flow's note) so a re-quote replaces this line instead of
            // being summed next to it.
            if (validSession(sessionId)) {
              const noteStorage = tu.input.storage ? normalizeStorage(String(tu.input.storage)) || String(tu.input.storage) : "";
              // No arrow or $ from tool input: the quote table reads the FIRST
              // "→ $N", and runQuote passes an off-enum carrier through.
              const specText = [q.device, noteStorage, tu.input.condition, tu.input.carrier].filter(Boolean).join(" ").replace(/[→$]/g, " ");
              lastQuoteKey = quoteKey(specText);
              pendingNotes.push(appendChatMsg(sessionId, "note", `quote shown: ${specText} → $${q.offer}`));
            }
          }
          out = q;
        } else if (tu.name === "check_imei") {
          imeiCheckedThisTurn = true;
          // Sickw lookups are PAID (~$0.05 each) and one message can carry
          // many Luhn-valid IMEIs across MAX_TOOL_ROUNDS — bound them like
          // every other costly path. The graceful reason keeps the flow
          // alive: the bot takes the IMEI down and hands off instead.
          const imeiArg = String(tu.input.imei || "").replace(/\D/g, "");
          if (rateLimit(`chat-imei:${ip}`, 4, 10 * 60_000).ok && rateLimit("chat-imei:global", 30, 10 * 60_000).ok) {
            // A slow Sickw lookup (45s per call, brand call then two more)
            // must not hold the reply: past IMEI_WAIT_MS the model moves on
            // with the neutral wording, and the lookup finishes in the
            // background — its owner note still lands in the thread.
            const lookup = runImeiCheck(tu.input as { imei?: string }).catch((e): Record<string, unknown> => {
              console.error("[chat] check_imei lookup threw:", e instanceof Error ? e.message : String(e));
              return { ok: false, reason: IMEI_NEUTRAL_REASON, ownerNote: `IMEI: ${imeiArg} → not looked up — check by hand` };
            });
            let timer: ReturnType<typeof setTimeout> | undefined;
            const slow = new Promise<null>((r) => { timer = setTimeout(() => r(null), Math.min(IMEI_WAIT_MS, Math.max(2_000, turnDeadline - Date.now()))); });
            const first = await Promise.race([lookup, slow]);
            clearTimeout(timer);
            if (first) {
              out = first;
            } else {
              console.error(`[chat] check_imei still running after ${IMEI_WAIT_MS}ms — finishing in the background`);
              out = { ok: false, reason: IMEI_NEUTRAL_REASON };
              if (validSession(sessionId)) {
                after(async () => {
                  const note = (await lookup).ownerNote;
                  if (typeof note === "string" && note) await appendChatMsg(sessionId, "note", note);
                });
              }
            }
          } else {
            out = { ok: false, reason: "lookup unavailable right now — keep going; say the team will confirm the model on their end (never 'not clean' or 'flagged'), and don't ask for the IMEI again", ownerNote: `IMEI: ${imeiArg} → not looked up (rate limit) — check by hand` };
          }
          // The accurate identification + lock flags go to the session notes
          // (console, lead body, handoff comm) and never to the model.
          const ownerNote = (out as { ownerNote?: string }).ownerNote;
          if (ownerNote) {
            delete (out as { ownerNote?: string }).ownerNote;
            if (validSession(sessionId)) await appendChatMsg(sessionId, "note", ownerNote).catch(() => {});
          }
        } else if (tu.name === "notify_team" && (notifiedThisTurn || notifyAttempts >= 2)) {
          // Already alerted this turn (or MC refused twice): no second post.
          out = notifiedThisTurn
            ? { ok: true, note: "the team was already notified this turn — do not call notify_team again; just answer the seller" }
            : { ok: false, reason: "could not reach the team system — get their phone number in the chat and tell them the conversation is saved and the team will text them; do not promise a time window" };
        } else if (tu.name === "notify_team") {
          notifyAttempts++;
          // The site chat's owner alert rides the SAME MC comms + owner-SMS
          // path the rest of this route uses, so a chat handoff shows up
          // exactly where every other TCC lead does.
          const summary = String(tu.input.summary || "").slice(0, 900);
          const toolContact = String(tu.input.contact || contact || "").slice(0, 120);
          // IMEI lookups already done in this thread — the owner prices from
          // the accurate identification, not the customer's description.
          const imeiFacts = storeNotes.filter((t) => t.startsWith("IMEI: ")).slice(-3).join("\n");
          // Owner SMS must be rate-gated exactly like the lead-path SMS: a
          // crafted device PHOTO is model-vision input, so an image telling the
          // model to "call notify_team repeatedly" could otherwise fire up to
          // MAX_TOOL_ROUNDS unthrottled texts per turn straight to Sonny's
          // phone. The MC comm (console, not a buzz) still always posts.
          const notifySmsOk = rateLimit(`chat-sms:${ip}`, 3, 15 * 60_000).ok
            && rateLimit("chat-sms:global", 20, 10 * 60_000).ok;
          // The MC post is AWAITED (5s cap): this comm is the only record of
          // a multi-device lot — lots never lock through /go/lock — and the
          // bot is about to tell the seller "the team was notified". A silent
          // failure here loses the highest-value lead type while the bot
          // vouches for it (the same lesson /go/lock's awaited delivery
          // encodes). On failure the model is told honestly so it falls back
          // to collecting the number in-thread.
          let handoffOk = false;
          try {
            const r = await fetch(`${MC_API}/api/comms`, {
              method: "POST",
              headers: { "x-api-key": MC_KEY, "Content-Type": "application/json" },
              signal: AbortSignal.timeout(5000),
              body: JSON.stringify({
                from: "topcash-web",
                fromName: "Top Cash Cellular Chat",
                role: "system",
                body: `[CHAT HANDOFF]${sessionId ? ` sess:${sessionId} ·` : ""} ${sanitizeMultilineForMc(summary)}${imeiFacts ? `\n${imeiFacts}` : ""}${toolContact ? `\nreply to: ${sanitizeForMc(toolContact)}` : ""}${quotedLines.length ? `\nengine: ${sanitizeForMc(quotedLines.join(" | "))}` : ""}${validSession(sessionId) ? `\ntake over: https://topcashcellular.com/admin/chats?session=${sessionId}` : ""}`,
                tags: ["chat-lead", "chat-handoff", "needs-callback", ...(isLot ? ["multi-device"] : []), ...(sessionId ? [`sess-${sessionId}`] : [])],
                priority: "high",
              }),
            });
            handoffOk = r.ok;
          } catch { /* handoffOk stays false */ }
          // Recoverable breadcrumb in the chat store either way — the console
          // shows the itemized intake even if MC ate the comm.
          if (validSession(sessionId)) {
            after(() => appendChatMsg(sessionId, "note", `HANDOFF${handoffOk ? "" : " (MC POST FAILED)"}: ${summary.slice(0, 400)}${toolContact ? ` · reply to: ${toolContact}` : ""}`));
          }
          if (handoffOk || notifySmsOk) notifiedThisTurn = true;
          if (notifySmsOk) {
            // The summary is model-written from what the seller typed: no links.
            after(() => notifyOwnerSms(
              `${isLot ? "📦" : "💬"} TopCash chat${isLot ? " LOT" : ""}: ${noLinks(summary).slice(0, 220)}${toolContact ? `\nReply to: ${noLinks(toolContact)}` : ""}${quotedLines.length ? `\nEngine: ${sanitizeForMc(quotedLines.join(" | "))}` : ""}`,
            ));
          }
          // Without a contact the team has nobody to text — the tool result
          // says so, so the model can't close with "our team will text you"
          // to a seller it cannot reach (prod thread go-verify-1by8168n).
          const noContact = !toolContact && !storeContactNote;
          // Messenger: the deal is the owner's now and he answers the seller
          // himself — the bot goes quiet after this turn's reply (owner
          // 2026-12-09, a closed deal got five more bot handoffs in 20 min).
          // With or without a number on file (owner 2026-12-10, "still
          // talking over me"): on Messenger he writes back in the same chat,
          // so a handoff with no number had the bot answering next to him.
          // Whatever the seller sends after (a number too) is forwarded to him.
          if ((handoffOk || notifySmsOk) && validSession(sessionId) && sessionId.startsWith("fbm-")) standDown = true;
          out = handoffOk || notifySmsOk
            ? noContact
              ? { ok: true, note: "team notified, but NO phone number or email is on file — the team cannot text this seller. Do not say 'our team will text you'; say the offer is saved and ask once for their number so the team can reach them." }
              : { ok: true, note: "team notified" }
            : { ok: false, reason: "could not reach the team system — get their phone number in the chat and tell them the conversation is saved and the team will text them; do not promise a time window" };
        } else {
          out = { ok: false, reason: "unknown tool" };
        }
        results.push({ type: "tool_result", tool_use_id: tu.id, content: JSON.stringify(out) });
      }
      messages.push({ role: "user", content: results });
    }
    // One line per turn, so the owner can read which tier answers what and
    // what it costs from the Vercel logs (`--query tier`).
    console.log(`[chat]${tierTag} rounds=${aiRounds} ms=${Date.now() - (turnDeadline - TURN_BUDGET_MS)} src=${srcTag || "site"}`);
    // IMEI GUARANTEE (owner's rule) — AFTER the tool loop, so it only fires when
    // the model never called check_imei (inside the loop it ran on the tool
    // round too and doubled every paid lookup, 2026-09-12): if the seller dropped a 15-digit IMEI
    // in this message and the model never called check_imei, run the
    // lookup anyway and keep the accurate identification for the owner.
    // The model's reply is unchanged — this is for the team's record.
    if (droppedImei && imeiTypo && validSession(sessionId) && !storeNotes.some((t) => t.startsWith(`IMEI: ${droppedImei}`))) {
      after(() => appendChatMsg(sessionId, "note", `IMEI: ${droppedImei} → fails checksum (typo?) — check by hand`));
    }
    if (droppedImei && imeiPresent && !imeiCheckedThisTurn && validSession(sessionId) && !storeNotes.some((t) => t.startsWith(`IMEI: ${droppedImei}`))) {
      if (rateLimit(`chat-imei:${ip}`, 4, 10 * 60_000).ok && rateLimit("chat-imei:global", 30, 10 * 60_000).ok) {
        after(async () => {
          const r = await runImeiCheck({ imei: droppedImei }).catch((e) => { console.error("[chat] imei guarantee lookup threw:", e instanceof Error ? e.message : String(e)); return null; });
          if (!(r as { ownerNote?: string } | null)?.ownerNote) console.error("[chat] imei guarantee: no ownerNote from lookup", JSON.stringify(r).slice(0, 200));
          const note = (r as { ownerNote?: string } | null)?.ownerNote || `IMEI: ${droppedImei} → not looked up — check by hand`;
          await appendChatMsg(sessionId, "note", note).catch(() => {});
        });
      } else {
        after(() => appendChatMsg(sessionId, "note", `IMEI: ${droppedImei} → not looked up (rate limit) — check by hand`));
      }
    }


    // OUTGOING DOLLAR CHECK (2026-09-26). The prompt says "engine numbers
    // only" and nothing verified the model obeyed: a rounded or invented
    // figure was shown, stored, and read back as a trusted bot line next
    // turn, while the lock re-quoted the engine's number under it. Every $
    // figure in the reply must be one this thread can account for — this
    // turn's engine offers (their running sums with the table, and per-unit
    // multiples for a lot), the quote/QSPEC/LOCKED/price-moved notes, what
    // the seller typed (with or without a $ sign — "can you do 500?" is
    // answered by name), lines the store already holds (bot/owner), the
    // page's own up-to bubbles, and the examples in the static prompt. Any
    // other figure drops the reply for the canned form, which restates the
    // engine quote when there is one.
    if (reply) {
      const allowed = new Set<number>(knownDollars);
      for (const n of storeNotes) {
        if (n.startsWith("QSPEC: ")) { const o = Number(n.split("|")[4]); if (Number.isFinite(o) && o > 0) allowed.add(o); }
        else if (n.startsWith("price moved at lock:")) dollarsIn(n).forEach((v) => allowed.add(v));
      }
      dollarsIn(systemPrompt).forEach((v) => allowed.add(v));
      dollarsIn(message).forEach((v) => allowed.add(v));
      for (const m of moneyText(userText).matchAll(/(?<![\d.,])(\d{1,3}(?:,\d{3})+|\d{2,5})(?![\d.,])/g)) allowed.add(Number(m[1].replace(/,/g, "")));
      for (const m of history) {
        if (m.from === "user") { dollarsIn(m.text).forEach((v) => allowed.add(v)); continue; }
        for (const l of m.text.split("\n")) {
          const t = l.trim();
          if (trustedLines.has(t) || UP_TO_LINE.test(t)) dollarsIn(t).forEach((v) => allowed.add(v));
        }
      }
      const table = quotesOnTable.map((q) => q.offer);
      for (const o of [...table, ...turnOffers]) for (let k = 1; k <= 10; k++) allowed.add(o * k);
      let run = 0;
      for (const o of [...table, ...turnOffers]) { run += o; allowed.add(run); }
      run = 0;
      for (const o of turnOffers) { run += o; allowed.add(run); }
      const bad = [...new Set(replyDollars(reply))].filter((v) => !allowed.has(v));
      if (bad.length) {
        console.error(`[chat] reply dollar mismatch (sess ${sessionId || "-"})${tierTag}: ${bad.map((v) => `$${v}`).join(", ")} — engine this turn: ${turnOffers.map((v) => `$${v}`).join(", ") || "none"}`);
        reply = fallbackReply(message, isHumanHandoff, history.length, withTurnQuotes());
      }
    }
    // LOCK-VERDICT CHECK (2026-12-09). The bot answered a Messenger seller's
    // serial photo with "that looks clean" — it can't even see pictures
    // there, and "clean" about a serial/IMEI reads as a blacklist or lock
    // verdict, which sellers are never told. Any statement that sounds like
    // one is cut from the reply; questions ("any cracks, or clean?") stay.
    if (reply) {
      const cut = stripLockVerdicts(reply);
      if (cut !== reply) {
        console.error(`[chat] lock-verdict line cut (sess ${sessionId || "-"})${tierTag}`);
        reply = cut || (onMsgr && !msgImg && !history.some((m) => m.from === "user" && !!imgUrl(m.text))
          ? "that picture didn't come through on my end — can you type the IMEI? dial *#06# and it pops up"
          : "got it — the team checks that on their end.");
      }
    }
    if (!reply) reply = fallbackReply(message, isHumanHandoff, history.length, withTurnQuotes());

    // Takeover race check: the gate ran before the tool loop, and the loop
    // takes seconds — exactly the window in which Sonny clicks "Take over"
    // from the [CHAT LIVE] ping. If the flag flipped while we were
    // generating, the AI reply is DISCARDED (never stored, never shown):
    // Sonny answers this message, not the bot — and never both.
    if (validSession(sessionId)) {
      const recheck = await readChat(sessionId, Date.now()).catch(() => null);
      if (recheck?.takeover && !takeoverStale(recheck)) {
        // AWAITED, like the takeover gate: the only record of this message.
        if (!isImgMsg) await appendChatMsg(sessionId, "user", message);
        if (!isImgMsg) after(() => forwardSellerMessage(sessionId, message, recheck.handedOff ? "handoff" : "takeover"));
        await Promise.all(pendingNotes).catch(() => {});
        return NextResponse.json({ takeover: true, reply: null });
      }
    }

    // WALK-AWAY GUARANTEE (owner 2026-12-14). A seller with a paid-off,
    // flawless iPhone Duo was quoted $1055 by the Messenger wizard, typed
    // "No thanks.", got "no problem — the quote's saved" and left; the owner
    // never heard of it. Whatever the model does with a brush-off typed right
    // after a price, the owner is told (rail post, and a text when the number
    // is worth it), the thread keeps a WALKED note, and the reply asks what
    // they were hoping to get unless it already does. Once per quote.
    if (validSession(sessionId) && !standDown && !notifiedThisTurn && !isImgMsg && WALK_AWAY.test(message)) {
      let lastQuote: { ts: number; spec: string; offer: number } | null = null;
      let lockAfter = 0, walkAfter = 0;
      for (const m of live?.msgs || []) {
        if (m.role !== "note") continue;
        const qm = m.text.match(/^quote shown:\s*(.+?)\s*→\s*\$(\d+)/);
        if (qm && Number(qm[2]) > 0) lastQuote = { ts: m.ts, spec: qm[1].trim(), offer: Number(qm[2]) };
        else if (m.text.startsWith("LOCKED:")) lockAfter = Math.max(lockAfter, m.ts);
        else if (m.text.startsWith("WALKED:")) walkAfter = Math.max(walkAfter, m.ts);
      }
      const lastBot = [...history].reverse().find((h) => h.from !== "user")?.text || "";
      if (lastQuote && Date.now() - lastQuote.ts < 48 * 3600_000 && lastQuote.ts > lockAfter && lastQuote.ts > walkAfter && /\$\d/.test(lastBot)) {
        const q = lastQuote;
        const said = message.replace(/\s+/g, " ").trim().slice(0, 160);
        const link = `https://topcashcellular.com/admin/chats?session=${sessionId}`;
        const who = contact || [...storeNotes].reverse().find((t) => t.startsWith("CONTACT: "))?.slice("CONTACT: ".length).trim() || "";
        const smsOk = q.offer >= 200 && rateLimit(`chat-sms:${ip}`, 3, 15 * 60_000).ok && rateLimit("chat-sms:global", 20, 10 * 60_000).ok;
        after(async () => {
          await appendChatMsg(sessionId, "note", `WALKED: ${q.spec} → $${q.offer} · seller: "${said}"`).catch(() => {});
          try {
            await fetch(`${MC_API}/api/comms`, {
              method: "POST",
              headers: { "x-api-key": MC_KEY, "Content-Type": "application/json" },
              signal: AbortSignal.timeout(5000),
              body: JSON.stringify({
                from: "topcash-web",
                fromName: "Top Cash Cellular Chat",
                role: "system",
                body: `[CHAT WALK-AWAY] sess:${sessionId} · ${sanitizeForMc(q.spec)} quoted $${q.offer} · seller: "${sanitizeForMc(said)}"${who ? `\nreply to: ${sanitizeForMc(who)}` : ""}\ntake over: ${link}`,
                tags: ["chat-lead", "walk-away", `sess-${sessionId}`],
                priority: "high",
              }),
            });
          } catch { /* the WALKED note and the SMS still go */ }
          if (smsOk) await notifyOwnerSms(`🚪 ${onMsgr ? "Messenger" : "Site chat"} seller walking from $${q.offer} on ${noLinks(q.spec)}: "${noLinks(said).slice(0, 140)}"${who ? `\nReply to: ${noLinks(who)}` : ""}\nTake over: ${link}`).catch(() => false);
        });
        if (!/hoping|looking (?:to get|for)|what (?:number|price)|cu[aá]nto (?:quer|esperab|busc)/i.test(reply)) {
          // "…anything else you want to sell?" goes: one question, theirs.
          reply = `${dropQuestions(reply.replace(/\s*(?:—\s*)?(?:anything|something) else[^.?!\n]*\?\s*$/i, ""), onMsgr).trim()} ${onMsgr ? "what were you hoping to get for it? the owner sees every number and can answer you right here." : "what were you hoping to get for it? the owner sees every number and texts you himself."}`;
        }
      }
    }

    // ONE QUESTION AT A TIME (owner 2026-12-19: "stop asking a million
    // questions at once"). The prompt says so; a Messenger reply that
    // still asks two keeps the first and drops the rest.
    if (onMsgr && reply) reply = oneQuestion(reply);
    // Messenger and the site show markdown as typed: "**you**" went out with
    // its asterisks (2026-12-20). Bold and code marks come off; "*#06#" stays.
    if (reply) reply = noMarkdown(reply);

    // A bare "ok" to a line that already told them to take their time got
    // the same line again from the model ("Sounds good. Send the photo
    // whenever you're ready." twice, 2026-12-27). On Messenger a repeat of
    // the last bot message after a bare acknowledgement is not sent at all.
    let silent = false;
    {
      const BARE_ACK = /^\s*(?:ok(?:ay|ey)?|k+|alright|all right|sure|will do|sounds good|got it|gotcha|cool|bet|thanks?|thank you|thx|ty|yes|yep|yeah|ya|si|sí|vale|listo|dale|est[aá] bien|bueno|👍|🙏|👌)[\s.!,]*$/i;
      const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9áéíóúñü]+/g, " ").trim();
      if (onMsgr && reply && lastBotText && BARE_ACK.test(message) && norm(reply) === norm(lastBotText)) { reply = ""; silent = true; }
    }

    // AUTOMATED ESTIMATE (owner, 2026-12-24): the first number in a
    // Messenger chat carries one line that it is an automated estimate a
    // real person reviews, higher or lower; after that it is never said
    // again. The wizard and this route share the chat record's flag.
    let markEstimate = false;
    if (onMsgr && reply && !estimateOff()) {
      if (live?.estimated) reply = stripEstimate(reply);
      else if (turnOffers.length) {
        if (!ESTIMATE_SAID.test(reply)) reply = withEstimate(reply, wizardLang === "es" || (wizardLang !== "en" && (looksSpanish(reply) || looksSpanish(message))));
        markEstimate = true;
      }
    }

    // Persist the turn for the live console, and fire the ONE-per-session
    // "jump in now" ping the first time an engine quote lands in this chat —
    // a seller standing at a real number is the takeover moment. Gated by a
    // ctl marker (not the model's judgment) plus the global SMS backstop.
    // The reply's stored ts is fixed before the response and returned with
    // it, so the client can tell its own echo from the same record arriving
    // through the chat-sync poll (2026-09-26). The seller's line takes the
    // tick before it so the thread still reads in order.
    const userTs = Date.now();
    const replyTs = userTs + 1;
    if (validSession(sessionId)) {
      const finalReply = reply;
      const shouldPing = quotedAny && !live?.notified && rateLimit("chat-sms:global", 20, 10 * 60_000).ok;
      const quietAfter = standDown;
      after(async () => {
        if (!isImgMsg) await appendChatMsg(sessionId, "user", message, userTs); // real photo turns are stored by the upload route; forged IMG:: are dropped
        if (finalReply) await appendChatMsg(sessionId, "bot", finalReply, replyTs);
        if (markEstimate) await appendChatMsg(sessionId, "ctl", ESTIMATE_CTL, replyTs);
        if (quietAfter) await appendChatMsg(sessionId, "ctl", "takeover:handoff", replyTs + 1);
        if (!shouldPing) return;
        await appendChatMsg(sessionId, "ctl", "notified");
        const link = `https://topcashcellular.com/admin/chats?session=${sessionId}`;
        try {
          await fetch(`${MC_API}/api/comms`, {
            method: "POST",
            headers: { "x-api-key": MC_KEY, "Content-Type": "application/json" },
            body: JSON.stringify({
              from: "topcash-web",
              fromName: "Top Cash Cellular Chat",
              role: "system",
              body: `[CHAT LIVE] sess:${sessionId} · quote on the table — ${sanitizeForMc(quotedLines.join(" | "))}${contact ? `\nreply to: ${sanitizeForMc(contact)}` : ""}\ntake over: ${link}`,
              tags: ["chat-lead", "live-takeover-ready", `sess-${sessionId}`],
              priority: "high",
            }),
          });
        } catch { /* silent */ }
        await notifyOwnerSms(`💬 LIVE TopCash chat — quote on the table: ${sanitizeForMc(quotedLines.join(" | ")).slice(0, 180)}${contact ? `\nReply to: ${noLinks(contact)}` : ""}\nTake over: ${link}`);
      });
    }
    // leadCaptured tells the client to fire the Meta Lead pixel. Without it,
    // the AI path (MacBook / iPad / Console / "something else" tiles and every
    // lot seller) produced real leads that the pixel never saw, so the
    // campaign optimized exclusively toward iPhone/Samsung carousel lockers.
    // Fires on the turn a contact FIRST appears, so it's once per session.
    await Promise.all(pendingNotes).catch(() => {});
    return bound(NextResponse.json({
      reply,
      replyTs,
      ...(silent ? { silent: true } : {}),
      // A contact is on file for this session (this turn, an earlier turn, or
      // the lock) — the client stops every number ask on this.
      contactOnFile: !!(contact || storeContactNote),
      ...(quotedAny ? { quoted: quotedLines } : {}),
      ...(contactJustArrived ? { leadCaptured: true, ...(leadValue != null ? { leadValue } : {}) } : {}),
      // The client renders these under the reply: "ship" from a seller who
      // already locked opens the address form (the label prints in-chat), or
      // re-shows the label they were already issued (with what it covers), or
      // offers to add the new lock to the open box on the same label.
      ...(shipCard || {}),
      ...(widget === "label" && labelCard ? { widget: "label", label: labelCard } : {}),
      ...(widget === "joinbox" && joinCard ? joinCard : {}),
      ...(widget === "category" ? { widget: "category", group: catGroup } : {}),
      ...(lastQuoteSpec && lastQuoteSpec.model && !(lastQuoteKey ? lockedKeys.has(lastQuoteKey) : hasLock) ? { quoteSpec: lastQuoteSpec } : {}),
    }));
  } catch (e) {
    // A revoked key, empty credits or a bad vision fetch used to land here
    // silently and turn the bot into a canned loop for every seller. Log it,
    // and tell the owner (once an hour per instance, inside the global SMS
    // backstop) so a dead key is noticed the same day.
    const why = (e instanceof Error ? e.message : String(e)).replace(/\s+/g, " ").slice(0, 160);
    console.error(`[chat] model call failed — canned fallback${tierTag}:`, why);
    if (rateLimit("chat-ai-down", 1, 60 * 60_000).ok && rateLimit("chat-sms:global", 20, 10 * 60_000).ok) {
      after(() => notifyOwnerSms(`⚠️ TopCash chat AI is failing (${why}) — sellers are getting canned replies. Check the Anthropic key / credits.`));
    }
    return cannedResponse();
  }
}

// Keep the NEWEST turns that fit MAX_HISTORY_CHARS (always at least one).
function capHistoryChars<T extends { text: string }>(turns: T[]): T[] {
  let total = 0;
  let start = turns.length;
  while (start > 0 && (start === turns.length || total + turns[start - 1].text.length <= MAX_HISTORY_CHARS)) {
    total += turns[start - 1].text.length;
    start--;
  }
  return start ? turns.slice(start) : turns;
}

// The backup reply knows a photo turn only by its link, which this file checks.
function fallbackReply(message: string, isHumanHandoff: boolean, historyLen: number, ctx?: FallbackCtx): string {
  return cannedReply(message, isHumanHandoff, historyLen, ctx, !!imgUrl(message));
}
