import { W } from "./state.mjs";
// Offline check of the Messenger quiet-after-handoff rule (owner 2026-12-09).
// Real route code; Blob, Mission Control, owner texts and the AI are faked in
// memory, so nothing leaves this machine. Run: npx tsx scripts/test-handoff-quiet/run.mts
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
const REPO = path.resolve(fileURLToPath(new URL("../../", import.meta.url)));
const at = (rel: string) => pathToFileURL(path.join(REPO, rel)).href;
process.env.MC_API_KEY = "test-mc"; process.env.MANYCHAT_TOKEN = "test-mc-token"; process.env.ANTHROPIC_API_KEY = "test-ai";
// A made-up store id, so the chat route accepts a photo on "our" store (no real token).
process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_teststore_notasecret";

// ---- fake network ----
let aiScript: any[] = [];
// Facebook's CDN (and a host that is not it), faked: what a photo link answers.
let cdn: ((url: string) => Response) | null = null;
const cdnHits: string[] = [];
globalThis.fetch = (async (input: any, init: any = {}) => {
  const url = typeof input === "string" ? input : input.url;
  const body = init.body ?? (input instanceof Request ? await input.clone().text() : undefined);
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
  if (/^https?:\/\/[^/]*(fbcdn\.net|fbsbx\.com|evil\.test)\//.test(url)) { cdnHits.push(url); return cdn ? cdn(url) : new Response("", { status: 404 }); }
  if (url.startsWith("mem://")) { const v = W.blobs.get(url.slice(6)); return v ? new Response(v) : new Response("", { status: 404 }); }
  if (url.includes("missioncontrolsdjg")) { try { W.mc.push(JSON.parse(String(body))); } catch { W.mc.push(body); } return json({ ok: true, message: { id: "m" + W.mc.length } }); }
  if (url.includes("anthropic.com")) {
    W.ai.push(body);
    const next = (String(body).includes('"tools"') ? aiScript.shift() : null) ?? { content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" };
    // An API error, like 2026-12-26's "credit balance is too low".
    if (next.__status) return json(next.__body, next.__status);
    return json({ id: "msg_" + W.ai.length, type: "message", role: "assistant", model: "x", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 }, ...next });
  }
  return json({ ok: true });
}) as typeof fetch;

import { createRequire } from "node:module";
import Mod from "node:module";
const req = createRequire(path.join(REPO, "package.json"));
const plant = (file: string, exports: unknown) => { const m = new (Mod as any)(file); m.filename = file; m.loaded = true; m.exports = exports; req.cache[file] = m; };
plant(req.resolve("@vercel/blob"), await import("./blob-stub.mjs"));
plant(path.join(REPO, "app", "lib", "owner-sms.ts"), await import("./sms-stub.mjs"));
const ns = req("next/server");
ns.after = (task: any) => { const p = Promise.resolve().then(() => (typeof task === "function" ? task() : task)); W.afters.push(p.catch((e: unknown) => console.error("after() threw", e))); };
const { NextRequest } = ns;
const flow = await import(at("app/api/manychat/flow/route.ts"));
const chat = await import(at("app/api/chat/route.ts"));
const store = await import(at("app/lib/gochat-store.ts"));
const lead = await import(at("app/lib/manychat-lead.ts"));

const drain = async () => { for (let i = 0; i < 5; i++) { const a = W.afters.splice(0); if (!a.length) break; await Promise.all(a); } };
let fails = 0;
const check = (ok: boolean, what: string, extra = "") => { if (!ok) fails++; console.log(ok ? "ok  " : "FAIL", what, extra); };
const msgr = async (psid: string, text: string, step = "ai") => {
  const res = await flow.POST(new NextRequest("https://topcashcellular.com/api/manychat/flow", { method: "POST", headers: { authorization: "Bearer test-mc-token", "content-type": "application/json", host: "topcashcellular.com" }, body: JSON.stringify({ id: psid, text, step }) }));
  await drain();
  const j = await res.json();
  return (j.content?.messages || []) as any[];
};
const chatTurn = async (psid: string, text: string) => {
  const res = await chat.POST(new NextRequest("https://topcashcellular.com/api/chat", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `fbm-${psid}` }, body: JSON.stringify({ message: text, sessionId: `fbm-${psid}`, src: "fbmsgr", history: [], turnId: "t" + Date.now() + Math.random() }) }));
  await drain();
  return res.json();
};
const sellerWrote = () => W.mc.filter((m: any) => String(m.body || "").startsWith("[CHAT SELLER WROTE]")).length;
const handoffs = () => W.mc.filter((m: any) => String(m.body || "").startsWith("[CHAT HANDOFF]")).length;

// 1. The live case: the bot hands the deal over (notify_team with the seller's number).
const A = "111222333";
aiScript = [
  { content: [{ type: "tool_use", id: "tu1", name: "notify_team", input: { summary: "iPhone 18 Pro Max 256 mint Verizon, quoted $655, wants to meet today", contact: "5125550100" } }], stop_reason: "tool_use" },
  { content: [{ type: "text", text: "got it — our team will text you to set up the meetup." }], stop_reason: "end_turn" },
];
const r1 = await chatTurn(A, "yes lets meet today, my number is 512 555 0100");
check(typeof r1.reply === "string" && /team will text/.test(r1.reply), "handoff turn: the bot still sends its one closing line", JSON.stringify(r1.reply));
check(handoffs() === 1, "handoff turn: one handoff to the team");
let st = await store.readChat(`fbm-${A}`);
check(st.takeover && st.handedOff, "after the handoff the chat is marked handed off");

// 2. Seller keeps typing in Messenger: the bot says nothing, you get it forwarded.
const aiBefore = W.ai.length, smsBefore = W.sms.length;
const m2 = await msgr(A, "someone already texted me, is that you guys?");
check(m2.length === 0, "seller message after handoff: bot sends nothing");
check(sellerWrote() === 1, "…and it is forwarded to the team rail");
check(W.sms.length === smsBefore + 1, "…and texted to you");
check(W.ai.length === aiBefore, "…and the AI is never asked");
const m3 = await msgr(A, "hello??");
check(m3.length === 0 && sellerWrote() === 2, "second message: silent, forwarded");
check(W.sms.length === smsBefore + 1, "…but no second text within 30 minutes");
const r4 = await chatTurn(A, "can you do 700?");
check(r4.takeover === true && !r4.reply, "the chat path itself stays quiet too");
check(handoffs() === 1, "no more handoffs posted (it was five in 20 minutes)");
st = await store.readChat(`fbm-${A}`);
check(st.msgs.some((m: any) => m.role === "user" && m.text === "hello??"), "seller messages are kept in the console");

// 3. They want to sell something else: MENU still works.
const m5 = await msgr(A, "menu");
check(m5.length > 0, "typing MENU after a handoff still brings up the menu");

// 4. A deal locked through the Messenger lead step (no AI at all).
const B = "444555666";
const lr = await lead.recordManychatLead({ spec: "other~~~~~~~", phone: "5125550101", note: "ipad", psid: B });
await drain();
check(!!lr.ok, "button-menu lead recorded");
st = await store.readChat(`fbm-${B}`);
check(st.takeover && st.handedOff, "a lead locked in the menu also quiets the bot");
check((await msgr(B, "when can we meet")).length === 0, "…and the seller's next message gets no bot reply");

// 5. Hand back to bot: the bot answers again.
await store.appendChatMsg(`fbm-${A}`, "ctl", "takeover:off");
aiScript = [{ content: [{ type: "text", text: "what device do you have?" }], stop_reason: "end_turn" }];
const aiB = W.ai.length;
const m6 = await msgr(A, "I have another phone to sell");
check(W.ai.length > aiB && m6.length > 0, "after Hand back to bot, the bot answers again");

// 6. A chat with no handoff is untouched.
const C = "777888999";
aiScript = [{ content: [{ type: "text", text: "sure, what model?" }], stop_reason: "end_turn" }];
const m7 = await msgr(C, "do you buy iphones");
check(m7.length > 0, "a normal chat with no handoff still gets answers");

// 7. Your own Take over: MENU stays silent too (only a handoff lets it through).
await store.appendChatMsg(`fbm-${C}`, "ctl", "takeover:on");
check((await msgr(C, "menu")).length === 0, "during your own Take over even MENU is silent");

// 8. A handoff with NO phone number quiets the bot too (owner 2026-12-10): on
// Messenger he answers in the same chat, so the bot must not answer next to him.
const D = "121212121";
aiScript = [
  { content: [{ type: "tool_use", id: "tu2", name: "notify_team", input: { summary: "Galaxy S24 question" } }], stop_reason: "tool_use" },
  { content: [{ type: "text", text: "what's the best number to text you?" }], stop_reason: "end_turn" },
];
const r8 = await chatTurn(D, "can a person help me");
check(typeof r8.reply === "string" && r8.reply.length > 0, "no-number handoff: the bot still sends its one closing line");
st = await store.readChat(`fbm-${D}`);
check(st.takeover && st.handedOff, "a handoff without the seller's number also quiets the bot");
const aiD = W.ai.length, fwdD = sellerWrote();
check((await msgr(D, "512 555 0102")).length === 0, "…the seller's next message gets no bot reply");
check(W.ai.length === aiD && sellerWrote() === fwdD + 1, "…and it is forwarded to you instead of the AI");

// 9. Your own Take over on Messenger lasts 48 hours, not 2 (you answer from
// Facebook's app, which the site never sees). Site chats keep the 2 hours.
const E = "343434343", H3 = 3 * 3600_000;
await store.appendChatMsg(`fbm-${E}`, "ctl", "takeover:on", Date.now() - H3);
st = await store.readChat(`fbm-${E}`);
check(st.takeover && !store.takeoverStale(st), "Messenger Take over from 3 hours ago is still on");
check((await msgr(E, "you there?")).length === 0, "…so the bot stays silent 3 hours in");
check(store.takeoverStale(st, Date.now() + 46 * 3600_000), "…and it ends by itself after 48 hours");
await store.appendChatMsg("go-test-web-1", "ctl", "takeover:on", Date.now() - H3);
check(store.takeoverStale(await store.readChat("go-test-web-1")), "a site chat Take over still ends after 2 hours");

// 10. "You already quoted me $870": the bot says the owner will confirm, then goes quiet.
const F = "565656565";
const aiF = W.ai.length;
const m10 = await msgr(F, "you told me $870 last week for my 17 pro max");
check(m10.length > 0 && /owner will confirm/i.test(JSON.stringify(m10)), "already-quoted claim: the bot says the owner will confirm");
st = await store.readChat(`fbm-${F}`);
check(st.takeover && st.handedOff, "…and the chat is handed to you");
check((await msgr(F, "ok so when can we meet")).length === 0 && W.ai.length === aiF, "…so the next message gets no bot reply");

// 11. ManyChat's pause (owner 2026-12-10: "I'm using ManyChat and the bot is
// still taking over my response"). ManyChat pauses Default Reply while he
// chats in its Inbox, but an open reply hook still hands the seller's text to
// the bot. So no reply leaves a hook open except the number asks; the seller's
// next message comes through Default Reply and carries on where the hook would.
const raw = async (body: Record<string, unknown>, q = "") => {
  const res = await flow.POST(new NextRequest(`https://topcashcellular.com/api/manychat/flow${q}`, { method: "POST", headers: { authorization: "Bearer test-mc-token", "content-type": "application/json", host: "topcashcellular.com" }, body: JSON.stringify(body) }));
  await drain();
  return ((await res.json()).content || {}) as any;
};
const dr = (psid: string, text: string) => raw({ text: `{${text}}`, ctx: "", psid: `{${psid}}` }, "?step=dr");
const waits = (psid: string) => [...W.blobs.keys()].filter((k) => k.startsWith(`mcwait/${psid}/`));
const said = (c: any) => JSON.stringify(c.messages || []);

const G = "909090909";
aiScript = [{ content: [{ type: "text", text: "we're in north Austin, we meet at a public spot" }], stop_reason: "end_turn" }];
let c11 = await raw({ id: G, text: "where are you located", step: "ai" });
check(/north Austin/.test(said(c11)) && !c11.external_message_callback, "an AI answer goes out with no open hook");
check(waits(G).length === 1, "…the hook is kept on our side instead");
aiScript = [{ content: [{ type: "text", text: "yes, it is a busy public spot" }], stop_reason: "end_turn" }];
const aiG = W.ai.length;
c11 = await dr(G, "is the spot safe");
check(W.ai.length > aiG && /busy public spot/.test(said(c11)) && !c11.external_message_callback, "the next message through Default Reply is answered the same way");
check(waits(G).length === 1, "…and one hook is kept, not two");

const H = "808080808";
c11 = await raw({ id: H, step: "proceed", spec: "other~~~~~~~", items: "", offer: "" });
check(/best number/i.test(said(c11)) && !!c11.external_message_callback && !("keep" in c11.external_message_callback), "asking for the number keeps that one hook open (marker removed)");
check(waits(H).length === 0, "…so nothing is kept on our side for it");
aiScript = [{ content: [{ type: "text", text: "sure, 5 works" }], stop_reason: "end_turn" }];
c11 = await raw({ id: H, name: "Ana Lopez", phone: "can i come at 5", step: "lead", spec: "other~~~~~~~", items: "", offer: "" });
check(/5 works/.test(said(c11)) && !c11.external_message_callback && waits(H).length === 1, "a question instead of the number: answered, hook kept on our side");
const mcH = W.mc.length;
c11 = await dr(H, "512 555 0123");
check(/Got it\. I'll text you shortly/.test(said(c11)) && !c11.external_message_callback, "the number then sent through Default Reply still records the lead (hand-priced: no price to lock)");
check(W.mc.length > mcH && JSON.stringify(W.mc.slice(mcH)).includes("555"), "…and the lead reaches Mission Control");
st = await store.readChat(`fbm-${H}`);
check(st.takeover && st.handedOff, "…and the chat is handed to you");

const I = "707070707";
await raw({ id: I, step: "proceed", spec: "other~~~~~~~", items: "", offer: "" });
c11 = await raw({ id: I, name: "Sam", phone: "5125550124", step: "lead", spec: "other~~~~~~~", items: "", offer: "" });
check(/Got it\. I'll text you shortly/.test(said(c11)), "a number through the open number-ask hook records the lead");
const mcI = W.mc.length;
c11 = await dr(I, "5125550124");
check(!(c11.messages || []).length && W.mc.length === mcI, "…and Default Reply's copy of that number is not answered twice");

c11 = await raw({ id: C, text: "hello?", step: "ai" });
check(!(c11.messages || []).length && !c11.external_message_callback, "during a takeover the bot is silent and leaves no open hook");

c11 = await raw({ id: G, step: "cat" });
check((c11.messages || []).length > 0 && waits(G).length === 0, "tapping into the menu drops the kept hook");

// 12. A brush-off right after a price (owner 2026-12-14: a flawless unlocked
// Duo quoted $1055 by the wizard, "No thanks.", and the bot waved goodbye).
// Whatever the AI answers, you are told and the seller is asked their number.
const walkAways = () => W.mc.filter((m: any) => String(m.body || "").startsWith("[CHAT WALK-AWAY]")).length;
const J = "232323232";
await store.appendChatMsg(`fbm-${J}`, "user", "Have a paid off 256 gig unlocked duo for sale. With box and flawless. How much.", Date.now() - 3000);
await store.appendChatMsg(`fbm-${J}`, "note", "quote shown: iPhone Duo 256 mint unlocked → $1055", Date.now() - 2000);
await store.appendChatMsg(`fbm-${J}`, "bot", "Your iPhone Duo 256GB unlocked, flawless condition, comes out to $1055. That holds for 14 days — want to lock it in?", Date.now() - 1000);
aiScript = [{ content: [{ type: "text", text: "No problem — the quote's saved here if you change your mind. Anything else you want to sell?" }], stop_reason: "end_turn" }];
const smsJ = W.sms.length;
const r12 = await chatTurn(J, "No thanks.");
check(typeof r12.reply === "string" && /hoping to get/i.test(r12.reply), "brush-off after a price: the reply asks what they were hoping to get", JSON.stringify(r12.reply));
check(walkAways() === 1, "…and the team rail gets a walk-away post");
check(W.sms.length === smsJ + 1 && /1055/.test(String(W.sms[W.sms.length - 1])), "…and you are texted with the number");
st = await store.readChat(`fbm-${J}`);
check(st.msgs.some((m: any) => m.role === "note" && m.text.startsWith("WALKED: iPhone Duo")), "…and the thread keeps a WALKED note");
aiScript = [{ content: [{ type: "text", text: "Sounds good — take care." }], stop_reason: "end_turn" }];
const r12b = await chatTurn(J, "No, I'm good.");
check(walkAways() === 1 && W.sms.length === smsJ + 1 && !/hoping to get/i.test(String(r12b.reply)), "a second brush-off on the same quote is not reported twice");
const K = "242424242";
aiScript = [{ content: [{ type: "text", text: "no worries — what device do you have?" }], stop_reason: "end_turn" }];
const walkK = walkAways();
await chatTurn(K, "no");
check(walkAways() === walkK, "a 'no' with no price on the table is not a walk-away");

// 13. An IMEI the wizard looked up is what the AI is told the device IS
// (owner 2026-12-14, Mark's lot: the lookup said 13 Pro 256 unlocked, the bot
// kept saying "iPhone 11" and asked for the IMEI again).
const L = "252525252";
await store.appendChatMsg(`fbm-${L}`, "user", "I got an iphone 11 but the back is cracked", Date.now() - 4000);
await store.appendChatMsg(`fbm-${L}`, "bot", "can you read me the IMEI off the tray, or dial *#06#?", Date.now() - 3000);
await store.appendChatMsg(`fbm-${L}`, "user", "350738141547860", Date.now() - 2000);
await store.appendChatMsg(`fbm-${L}`, "note", "IMEI: 350738141547860 → Unlocked IPHONE 13 PRO 5G 256GB GRAPHITE · (partial: 61:threw The operation was aborted due to timeout)", Date.now() - 1000);
aiScript = [{ content: [{ type: "text", text: "that IMEI comes back as an iPhone 13 Pro, 256GB, unlocked — is the screen cracked too, or just the back?" }], stop_reason: "end_turn" }];
const aiL = W.ai.length;
await chatTurn(L, "Think its locked");
const sentL = String(W.ai[W.ai.length - 1] || "");
check(W.ai.length > aiL && /IMEI LOOKUPS ALREADY DONE/.test(sentL) && /13 PRO 5G 256GB/.test(sentL) && !/partial:/.test(sentL), "the AI is told what the looked-up IMEI is (without the lookup's error tail)");
check(/never ask for that IMEI again/.test(sentL), "…and not to ask for it again");

// 2026-12-18, a Messenger chat: "iPhone Air 256gb", "It's in clean shape." and the
// AI priced it with no carrier question. A get_quote with no carrier, or with
// an "unlocked" the seller never said, must come back as a question.
const quoteCall = (input: Record<string, unknown>, id: string) => ({ content: [{ type: "tool_use", id, name: "get_quote", input }], stop_reason: "tool_use" });
const lastToolResult = () => { const b = String(W.ai[W.ai.length - 1] || ""); const i = b.lastIndexOf("tool_result"); return i < 0 ? "" : b.slice(i, i + 1200); };
const airChat = async (psid: string, lines: [string, string][], last: string, input: Record<string, unknown>) => {
  let t = Date.now() - 10_000;
  for (const [role, text] of lines) await store.appendChatMsg(`fbm-${psid}`, role, text, t += 1000);
  aiScript = [quoteCall(input, "tq" + psid), { content: [{ type: "text", text: "is it locked to a carrier?" }], stop_reason: "end_turn" }];
  await chatTurn(psid, last);
  return lastToolResult();
};
const AIRCHAT: [string, string][] = [["user", "Hello"], ["bot", "what device are you looking to sell?"], ["user", "iPhone Air 256gb"], ["bot", "what shape is it in, any cracks or clean?"]];
let tr = await airChat("181800001", AIRCHAT, "It's in clean shape.", { model: "iPhone Air", storage: "256", condition: "good" });
check(/Is it locked to a carrier/.test(tr) && !/offer\W{1,4}\d/.test(tr), "Air chat: no carrier in the call → the tool asks, no number", tr.slice(0, 160));
tr = await airChat("181800002", AIRCHAT, "It's in clean shape.", { model: "iPhone Air", storage: "256", condition: "good", carrier: "unlocked" });
check(/Is it locked to a carrier/.test(tr) && !/offer\W{1,4}\d/.test(tr), "Air chat: an 'unlocked' she never said → still asked", tr.slice(0, 160));
tr = await airChat("181800003", [...AIRCHAT, ["user", "It's in clean shape."], ["bot", "is it locked to a carrier?"]], "Its unlocked", { model: "iPhone Air", storage: "256", condition: "good", carrier: "unlocked" });
check(/offer\W{1,4}\d/.test(tr) && !/locked to a carrier/.test(tr), "she says 'Its unlocked' → priced", tr.slice(0, 160));
tr = await airChat("181800004", [...AIRCHAT, ["user", "It's in clean shape."], ["bot", "is it locked to a carrier?"]], "yes att", { model: "iPhone Air", storage: "256", condition: "good", carrier: "att" });
check(/offer\W{1,4}\d/.test(tr), "she says AT&T → priced at the AT&T rate", tr.slice(0, 160));
tr = await airChat("181800005", [["user", "Hello"], ["bot", "what device?"], ["user", "356938035643916"], ["note", "IMEI: 356938035643916 → IPHONE AIR 256GB SKY BLUE · SIM Unlocked"]], "its clean", { model: "iPhone Air", storage: "256", condition: "good", carrier: "unlocked" });
check(/offer\W{1,4}\d/.test(tr), "an IMEI lookup that shows Unlocked answers it → priced", tr.slice(0, 160));

// 2026-12-18, two Verizon iPhones and another buyer at $800: a push for more
// on a locked quote gets the IMEI ask (the owner's last-minute save).
const sysOf = () => { const b = String(W.ai[W.ai.length - 1] || ""); try { return JSON.stringify(JSON.parse(b).system ?? ""); } catch { return b; } };
const saveTurn = async (psid: string, notes: string[], text: string) => {
  let t = Date.now() - 10_000;
  await store.appendChatMsg(`fbm-${psid}`, "user", "I've got an iPhone 16 128 and a 17 Pro 256, locked to Verizon", t += 1000);
  for (const n of notes) await store.appendChatMsg(`fbm-${psid}`, "note", n, t += 1000);
  await store.appendChatMsg(`fbm-${psid}`, "bot", "your 17 Pro comes out to $455 and the 16 to $145, $600 total", t += 1000);
  aiScript = [{ content: [{ type: "text", text: "send me the IMEI and I'll check it" }], stop_reason: "end_turn" }];
  await chatTurn(psid, text);
  return sysOf();
};
const VZ = ["quote shown: iPhone 17 Pro 256 mint verizon → $455", "quote shown: iPhone 16 128 mint verizon → $145"];
let sys = await saveTurn("181800011", VZ, "Somebody just offered me 800 so unless you\u2019re willing to do 900 I\u2019m gonna have to go with him");
check(/LAST-MINUTE SAVE — THIS REPLY/.test(sys) && /locked to Verizon/.test(sys) && /Verizon phones are actually unlocked/.test(sys), "save: another buyer's $800 on Verizon phones → this reply asks for the IMEI");
sys = await saveTurn("181800012", VZ, "can you do any better?");
check(/LAST-MINUTE SAVE — THIS REPLY/.test(sys), "save: 'can you do any better?' → the IMEI ask");
sys = await saveTurn("181800013", VZ, "ok where do we meet");
check(!/LAST-MINUTE SAVE — THIS REPLY/.test(sys), "save: not asked when they are not pushing for more");
sys = await saveTurn("181800014", ["quote shown: iPhone 16 128 mint unlocked → $275"], "can you do 350?");
check(!/LAST-MINUTE SAVE — THIS REPLY/.test(sys), "save: not asked on an unlocked quote");
sys = await saveTurn("181800015", [...VZ, "IMEI: 356938035661058 → IPHONE 16 128GB BLACK · SIM Locked"], "can you do 900?");
check(!/LAST-MINUTE SAVE — THIS REPLY/.test(sys), "save: not asked again once an IMEI shows it locked");
check(/LAST-MINUTE SAVE \(owner's rule/.test(sys), "save: the standing rule is in every prompt");

// The 16 "has never been used" was priced sealed; it had been opened.
const sealedCase = async (psid: string, said: string) => {
  let t = Date.now() - 10_000;
  await store.appendChatMsg(`fbm-${psid}`, "user", said, t += 1000);
  await store.appendChatMsg(`fbm-${psid}`, "bot", "what storage is the 16?", t += 1000);
  aiScript = [quoteCall({ model: "iPhone 16", storage: "128", condition: "sealed", carrier: "verizon" }, "ts" + psid), { content: [{ type: "text", text: "is it still sealed?" }], stop_reason: "end_turn" }];
  await chatTurn(psid, "128GB");
  return lastToolResult();
};
tr = await sealedCase("181800021", "I've got a iPhone 16. The 16 has never been used. It's locked to Verizon");
check(/ASK ONCE: 'Is it sealed in the box, opened but never used, or used\?'/.test(tr) && /new_open_box: true/.test(tr) && !/offer\W{1,4}\d/.test(tr), "sealed: 'never been used' → asked sealed, opened or used, no number", tr.slice(0, 160));
tr = await sealedCase("181800022", "I've got a iPhone 16, still sealed in the plastic, locked to Verizon");
check(/offer\W{1,4}\d/.test(tr), "sealed: 'still sealed in the plastic' → priced", tr.slice(0, 160));
tr = await sealedCase("181800023", "The 16 isn\u2019t sealed, locked to Verizon");
check(/ASK ONCE: 'Is it sealed in the box/.test(tr) && !/offer\W{1,4}\d/.test(tr), "sealed: 'isn\u2019t sealed' never counts as sealed", tr.slice(0, 160));

// The IMEI a Messenger seller sends after the AI's locked quote re-prices it.
{
  const G = globalThis as { __tccImeiLookup?: unknown };
  G.__tccImeiLookup = async (imei: string) => ({ ok: true, imei, model: "iPhone 16 128GB Black", capacity: "128GB", simLock: "Unlocked", fmiOn: false, blacklisted: false, cost: 0.14, ownerNote: `IMEI: ${imei} → iPhone 16 128GB Black · 128GB · SIM Unlocked` });
  await store.appendChatMsg("fbm-181800031", "note", "quote shown: iPhone 16 128 mint verizon → $145", Date.now() - 5000);
  const out = await msgr("181800031", "356938035661066", "dr");
  const said = out.map((m: any) => m.text).join(" ");
  check(/^Good news: that IMEI shows it's unlocked\./.test(said) && /I can offer \$\d+/.test(said) && /Unlocked/.test(said) && !/\$145\b/.test(said), "save: the AI's Verizon quote + an IMEI that reads unlocked → the unlocked offer", said.slice(0, 160));
  delete G.__tccImeiLookup;
}

// One question per Messenger message (owner 2026-12-19: "stop asking a
// million questions at once"): a reply that asks two keeps the first.
{
  aiScript = [{ content: [{ type: "text", text: "Got it. What storage is it? And is it locked to a carrier?" }], stop_reason: "end_turn" }];
  let out = await chatTurn("181900001", "I have an iPhone 15 Pro");
  check(out.reply === "Got it. What storage is it?", "one question: the second question is dropped", JSON.stringify(out.reply));
  aiScript = [{ content: [{ type: "text", text: "I can offer $430 for your 13 Pro 256. What's the best number to text you? A real person will check in soon if you have any questions." }], stop_reason: "end_turn" }];
  out = await chatTurn("181900002", "it's in good shape");
  check(out.reply === "I can offer $430 for your 13 Pro 256. What's the best number to text you? A real person will check in soon if you have any questions.", "one question: an offer with one question is left whole", JSON.stringify(out.reply));
  aiScript = [{ content: [{ type: "text", text: "¿Qué almacenamiento tiene? ¿Y está bloqueado?" }], stop_reason: "end_turn" }];
  out = await chatTurn("181900003", "tengo un iphone 15 pro");
  check(out.reply === "¿Qué almacenamiento tiene?", "one question: the same in Spanish", JSON.stringify(out.reply));
  aiScript = [{ content: [{ type: "text", text: "the link is https://topcashcellular.com/go?x=1 — what storage is it?" }], stop_reason: "end_turn" }];
  out = await chatTurn("181900004", "do you have a website");
  check(/https:\/\/topcashcellular\.com\/go\?x=1/.test(String(out.reply)), "one question: a link's '?' is left alone", JSON.stringify(out.reply));
  await chatTurn("181900005", "hi");
  const p = sysOf();
  check(/'I can offer \$430 for your 13 Pro 256/.test(p) && /NOT SURE = NO NUMBER \(owner, 2026-12-23/.test(p) && !/SMALL DAMAGE AFTER A CRACKED PRICE/.test(p) && /AUTOMATED ESTIMATE \(owner, 2026-12-24\)/.test(p) && !/a real person will check in soon if/.test(p), "voice: the prompt has 'I can offer', the real-person line and the not-sure rule");
}

// ---- pictures on Messenger (owner 2026-12-19: "reading pictures") ----
{
  const G = globalThis as { __tccStorePhoto?: (psid: string, url: string) => Promise<string | null>; __tccImeiLookup?: unknown };
  const full = async (body: Record<string, unknown>) => {
    const res = await flow.POST(new NextRequest("https://topcashcellular.com/api/manychat/flow", { method: "POST", headers: { authorization: "Bearer test-mc-token", "content-type": "application/json", host: "topcashcellular.com" }, body: JSON.stringify(body) }));
    await drain();
    return res.json();
  };
  // The seller's turn (the call with the tools), not a background classifier.
  const lastAi = () => String([...W.ai].reverse().find((b: any) => String(b).includes('"tools"')) || "");
  const sysOf = () => { try { return JSON.stringify(JSON.parse(lastAi()).system ?? ""); } catch { return lastAi(); } };
  const userMsgs = async (psid: string) => (await store.readChat(`fbm-${psid}`, 0, 50, 50)).msgs.filter((m: any) => m.role === "user").map((m: any) => m.text);
  const FB = "https://scontent-dfw5-1.xx.fbcdn.net/v/t1.15752-9/614503412_1178291470_n.jpg?stp=dst-jpg_s2048x2048&_nc_cat=104&oh=03_Q7cD2AE&oe=6764A1B2";
  const OURS = (psid: string, n = 1) => `https://teststore.public.blob.vercel-storage.com/gochat-img/fbm-${psid}/170000000000${n}-abc123.jpg`;
  let stored: string[] = [];
  G.__tccStorePhoto = async (psid, url) => { stored.push(url); return OURS(psid, stored.length); };

  // 1. A photo through Default Reply: stored, shown to the AI, answered once.
  let calls = W.ai.length;
  aiScript = [{ content: [{ type: "text", text: "that shows an iPhone 15 Pro, 256GB. what condition is it in?" }], stop_reason: "end_turn" }];
  let out = await msgr("182000001", FB, "dr");
  let said = out.map((m: any) => m.text).join(" ");
  check(said === "that shows an iPhone 15 Pro, 256GB. what condition is it in?", "photo: the AI's answer is what the seller gets", said.slice(0, 120));
  check(stored.length === 1 && stored[0] === FB, "photo: the Facebook link is what gets stored", JSON.stringify(stored).slice(0, 120));
  check(lastAi().includes('"type":"image"') && lastAi().includes(OURS("182000001")), "photo: the AI is sent the picture from our own store");
  { const b = JSON.parse(lastAi()); check(b.model === "claude-opus-5-6" && !("thinking" in b) && b.output_config?.effort === "low" && b.max_tokens === 2000, "tiers: a photo runs on the smart model, low effort, room to think", `${b.model} ${JSON.stringify(b.thinking)} ${JSON.stringify(b.output_config)} ${b.max_tokens}`); }
  check(!W.ai.slice(calls).some((b: any) => String(b).includes("fbcdn.net")), "photo: Facebook's link never goes to the AI");
  check(!W.ai.slice(calls).some((b: any) => !String(b).includes('"tools"') && String(b).includes("IMG::")), "photo: the background classifier is not handed the picture's address");
  check(/AS AN IMAGE YOU CAN SEE/.test(sysOf()) && !/you CANNOT see pictures/.test(sysOf()), "photo: the prompt says pictures can be read");
  let um = await userMsgs("182000001");
  check(um.filter((t: string) => t.startsWith("IMG::")).length === 1 && um.length === 1, "photo: kept once in the chat record", JSON.stringify(um).slice(0, 160));
  // 2. The same picture again inside the window (hook + Default Reply): silent.
  calls = W.ai.length;
  out = await msgr("182000001", FB, "dr");
  check(out.length === 0 && W.ai.length === calls, "photo: the same picture twice gets one answer", JSON.stringify(out).slice(0, 120));

  // 3. A picture that can't be kept: the AI hears a photo was sent, sees none.
  G.__tccStorePhoto = async () => null;
  aiScript = [{ content: [{ type: "text", text: "that picture didn't come through. can you send it again?" }], stop_reason: "end_turn" }];
  out = await msgr("182000002", FB.replace("614503412", "614503413"), "dr");
  check(/didn't come through/.test(out.map((m: any) => m.text).join(" ")) && !lastAi().includes('"type":"image"') && lastAi().includes("(sent a photo)"), "photo: one that didn't load reaches the AI as words only");

  // 4. A voice note, a video: named for what they are, never fetched.
  stored = [];
  G.__tccStorePhoto = async (psid, url) => { stored.push(url); return OURS(psid); };
  aiScript = [{ content: [{ type: "text", text: "voice messages don't play on my end. can you type it?" }], stop_reason: "end_turn" }];
  out = await msgr("182000003", "https://cdn.fbsbx.com/v/t59.3654-21/audioclip-1734600000000-4096.mp4?oh=abc", "dr");
  check(stored.length === 0 && lastAi().includes("(sent a voice message)"), "voice note: the AI is told it was a voice message, nothing is stored", JSON.stringify(stored));
  aiScript = [{ content: [{ type: "text", text: "videos don't play on my end. can you type it?" }], stop_reason: "end_turn" }];
  out = await msgr("182000004", "https://video.xx.fbcdn.net/v/t42.3356-2/12345_n.mp4?oh=abc", "dr");
  check(stored.length === 0 && lastAi().includes("(sent a video)"), "video: the AI is told it was a video, nothing is stored");

  // 5. A picture at the number ask: the offer stays on the table.
  stored = [];
  aiScript = [{ content: [{ type: "text", text: "i can see the screen has no visible damage. what's the best number to text you?" }], stop_reason: "end_turn" }];
  let j = await full({ id: "182000005", step: "lead", spec: "ip15pm~256~good~att~~~~", offer: "180", phone: FB.replace("614503412", "614503415") });
  const hook5 = j.content?.external_message_callback?.payload;
  const parked5 = (await import(at("app/lib/manychat-wait.ts"))).readWait ? await (await import(at("app/lib/manychat-wait.ts"))).readWait("182000005") : null;
  const back5 = hook5 || parked5?.payload;
  check(stored.length === 1 && /best number/.test(String(j.content?.messages?.[0]?.text)), "photo at the number ask: the AI answers it", JSON.stringify(j.content?.messages).slice(0, 140));
  check(back5?.step === "lead" && back5?.spec === "ip15pm~256~good~att~~~~", "photo at the number ask: the next message still goes to the offer", JSON.stringify(back5).slice(0, 160));

  // 6. A thumbs-up sticker under an offer is a yes, not a picture.
  stored = [];
  calls = W.ai.length;
  j = await full({ id: "182000006", step: "lead", spec: "ip15pm~256~good~att~~~~", offer: "180", phone: "https://scontent.xx.fbcdn.net/v/t39.1997-6/39178562_1505197616293642_5411344281094848512_n.png?_nc_cat=1&oh=abc" });
  check(/^Great\. What's the best number to text you\?$/.test(String(j.content?.messages?.[0]?.text)) && stored.length === 0 && W.ai.length === calls, "thumbs-up sticker under an offer: asked for the number, no AI, nothing stored", JSON.stringify(j.content?.messages).slice(0, 140));
  j = await full({ id: "182000007", step: "lead", spec: "ip15pm~256~good~att~~~~", offer: "180", phone: "👍" });
  check(/^Great\. What's the best number to text you\?$/.test(String(j.content?.messages?.[0]?.text)), "a typed 👍 under an offer: asked for the number", JSON.stringify(j.content?.messages).slice(0, 140));

  // Any other sticker under an offer is not a yes: the AI answers, with the offer kept.
  aiScript = [{ content: [{ type: "text", text: "want to go ahead? what's the best number to text you?" }], stop_reason: "end_turn" }];
  j = await full({ id: "182000013", step: "lead", spec: "ip15pm~256~good~att~~~~", offer: "180", phone: "https://scontent.xx.fbcdn.net/v/t39.1997-6/12345678_987654321098765_1234567890_n.png?oh=abc" });
  check(!/^Great\./.test(String(j.content?.messages?.[0]?.text)) && stored.length === 0 && lastAi().includes("(sent a sticker)"), "another sticker under an offer: not taken as a yes, the AI is told it was a sticker", JSON.stringify(j.content?.messages).slice(0, 140));

  // 7. While the owner has the chat: nothing fetched, nothing said, he is told.
  stored = [];
  await store.appendChatMsg("fbm-182000008", "user", "hello", Date.now() - 4000);
  await store.appendChatMsg("fbm-182000008", "ctl", "takeover:handoff", Date.now() - 3000);
  calls = W.ai.length;
  const wrote = sellerWrote();
  out = await msgr("182000008", FB.replace("614503412", "614503418"), "dr");
  check(out.length === 0 && stored.length === 0 && W.ai.length === calls && sellerWrote() === wrote + 1, "photo while the owner has the chat: silent, not fetched, forwarded to him", `${out.length}/${stored.length}/${sellerWrote() - wrote}`);

  // 8. A picture in the middle of the menu: the AI is told what the menu has.
  stored = [];
  await msgr("182000009", "iPhone 15 Pro 256", "dr");
  aiScript = [{ content: [{ type: "text", text: "i can see a crack on the back glass. is the screen cracked too?" }], stop_reason: "end_turn" }];
  out = await msgr("182000009", FB.replace("614503412", "614503419"), "dr");
  check(stored.length === 1 && /MENU IN PROGRESS: [^"]*iPhone 15 Pro · 256GB/.test(sysOf()) && /What condition is it in\?/.test(sysOf()), "photo mid-menu: the AI is told the phone and the open question", (sysOf().match(/MENU IN PROGRESS.{0,160}/) || [""])[0]);

  // 9. A lock status read off a photo counts as said; without a photo it does not.
  const quoteIn = { model: "iPhone 15 Pro", storage: "256", condition: "good", carrier: "unlocked", lock_seen_in_photo: true };
  await store.appendChatMsg("fbm-182000010", "user", "i have an iphone 15 pro 256 in good shape", Date.now() - 5000);
  await store.appendChatMsg("fbm-182000010", "bot", "is it locked to a carrier?", Date.now() - 4000);
  await store.appendChatMsg("fbm-182000010", "user", `IMG::${OURS("182000010")}`, Date.now() - 1000);
  aiScript = [quoteCall(quoteIn, "tqp1"), { content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" }];
  await chatTurn("182000010", `IMG::${OURS("182000010")}`);
  check(/offer\W{1,4}\d/.test(lastToolResult()) && !/locked to a carrier/i.test(lastToolResult()), "lock line seen in a photo → priced without asking the carrier", lastToolResult().slice(0, 160));
  await store.appendChatMsg("fbm-182000011", "user", "i have an iphone 15 pro 256", Date.now() - 5000);
  aiScript = [quoteCall(quoteIn, "tqp2"), { content: [{ type: "text", text: "is it locked to a carrier?" }], stop_reason: "end_turn" }];
  await chatTurn("182000011", "its in good shape");
  check(/Is it locked to a carrier/.test(lastToolResult()) && !/offer\W{1,4}\d/.test(lastToolResult()), "'seen in a photo' with no photo in the chat → still asked", lastToolResult().slice(0, 160));
  // A picture on someone else's store is never shown to the AI.
  aiScript = [{ content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" }];
  await chatTurn("182000012", "IMG::https://otherstore.public.blob.vercel-storage.com/gochat-img/fbm-182000012/1.jpg");
  check(!lastAi().includes('"type":"image"'), "a picture that is not on our store is never shown to the AI");
  delete G.__tccStorePhoto;

  // 10. The real fetch-and-store, against a faked Facebook CDN.
  const photo = await import(at("app/lib/manychat-photo.ts"));
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1]);
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52]);
  const img = (bytes: Uint8Array, type: string, extra: Record<string, string> = {}) => new Response(bytes as unknown as BodyInit, { status: 200, headers: { "content-type": type, ...extra } });
  const blobsFor = (psid: string) => [...W.blobs.keys()].filter((k: string) => k.startsWith(`gochat-img/fbm-${psid}/`));
  cdn = () => img(JPEG, "image/jpeg");
  let u = await photo.storeMessengerPhoto("182000101", FB);
  check(typeof u === "string" && /gochat-img\/fbm-182000101\/\d{13}-[a-z0-9]+\.jpg$/.test(String(u)) && blobsFor("182000101").length === 1, "store: a real JPEG from Facebook's CDN is kept under the contact's folder", String(u));
  cdn = () => img(PNG, "image/png");
  u = await photo.storeMessengerPhoto("182000102", FB);
  check(/\.png$/.test(String(u)), "store: a PNG is kept as a PNG", String(u));
  let hits = cdnHits.length;
  u = await photo.storeMessengerPhoto("182000103", "https://evil.test/v/photo.jpg");
  check(u === null && cdnHits.length === hits, "store: a link that is not Facebook's CDN is never fetched");
  u = await photo.storeMessengerPhoto("182000103", "http://scontent.xx.fbcdn.net/v/photo.jpg");
  check(u === null && cdnHits.length === hits, "store: a plain-http link is never fetched");
  u = await photo.storeMessengerPhoto("182000103", "https://fbcdn.net.evil.test/v/photo.jpg");
  check(u === null && cdnHits.length === hits, "store: a look-alike host is never fetched");
  u = await photo.storeMessengerPhoto("not-a-contact", FB);
  check(u === null && cdnHits.length === hits, "store: no contact id, nothing fetched");
  cdn = (url) => (url.includes("evil.test") ? img(JPEG, "image/jpeg") : new Response("", { status: 302, headers: { location: "https://evil.test/steal.jpg" } }));
  hits = cdnHits.length;
  u = await photo.storeMessengerPhoto("182000104", FB);
  check(u === null && !cdnHits.slice(hits).some((h) => h.includes("evil.test")) && blobsFor("182000104").length === 0, "store: a redirect off Facebook's CDN is refused, not followed");
  cdn = (url) => (url.includes("scontent-b") ? img(JPEG, "image/jpeg") : new Response("", { status: 302, headers: { location: "https://scontent-b.xx.fbcdn.net/v/photo2.jpg" } }));
  u = await photo.storeMessengerPhoto("182000105", FB);
  check(typeof u === "string" && blobsFor("182000105").length === 1, "store: a redirect that stays on Facebook's CDN is followed");
  cdn = () => new Response("<html>sign in</html>", { status: 200, headers: { "content-type": "text/html" } });
  u = await photo.storeMessengerPhoto("182000106", FB);
  check(u === null && blobsFor("182000106").length === 0, "store: a web page is not kept");
  cdn = () => img(new TextEncoder().encode("<script>alert(1)</script>....."), "image/jpeg");
  u = await photo.storeMessengerPhoto("182000107", FB);
  check(u === null && blobsFor("182000107").length === 0, "store: something that only claims to be a JPEG is not kept");
  cdn = () => img(JPEG, "image/jpeg", { "content-length": String(9 * 1024 * 1024) });
  u = await photo.storeMessengerPhoto("182000108", FB);
  check(u === null, "store: a file over the size limit is not kept");
  cdn = () => img(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0, 0, 0]), "image/gif");
  u = await photo.storeMessengerPhoto("182000109", FB);
  check(u === null, "store: a GIF is not kept");
  cdn = () => img(JPEG, "image/jpeg");
  let kept = 0;
  for (let i = 0; i < 10; i++) if (await photo.storeMessengerPhoto("182000110", FB)) kept++;
  check(kept === 8, "store: at most 8 pictures per contact in ten minutes", String(kept));
  cdn = null;

  // 11. A dealer's list (three or more IMEIs): handed to the owner, once.
  let lookups = 0;
  G.__tccImeiLookup = async (imei: string) => { lookups++; return { ok: true, imei, model: "iPhone 16 128GB Black", capacity: "128GB", simLock: "Unlocked", fmiOn: false, blacklisted: false, cost: 0.14, ownerNote: "" }; };
  const sms = W.sms.length;
  calls = W.ai.length;
  out = await msgr("182000201", "iPhone Duo 256\n356938035661066\n356938035661074\n17 Pro Max 512\n356938035661082\n356938035661090", "dr");
  said = out.map((m: any) => m.text).join(" ");
  check(said === "That's a big list. A real person will go through it and get back to you here soon." && W.ai.length === calls && lookups === 0, "dealer list: told a real person will go through it; no AI, no paid lookups", said.slice(0, 120));
  check(W.sms.length === sms + 1 && /list with 4 IMEIs/.test(String(W.sms[W.sms.length - 1])) && !/3569380/.test(String(W.sms[W.sms.length - 1])), "dealer list: the owner is texted, without the IMEIs", String(W.sms[W.sms.length - 1]).slice(0, 120));
  out = await msgr("182000201", "hello? anything", "dr");
  check(out.length === 0, "dealer list: the bot stays quiet afterwards", JSON.stringify(out).slice(0, 120));
  out = await msgr("182000202", "356938035661066 and 356938035661066", "dr");
  check(!/big list/.test(out.map((m: any) => m.text).join(" ")), "one IMEI typed twice is not a dealer list");
  delete G.__tccImeiLookup;

  // 12. The other phone quoted in the chat rides along on the lead.
  await store.appendChatMsg("fbm-182000301", "note", "quote shown: iPhone 16 128GB Like New Verizon → $145", Date.now() - 9000);
  await store.appendChatMsg("fbm-182000301", "note", "quote shown: iPhone 17 Pro 256GB Like New Verizon → $450", Date.now() - 8000);
  const mcN = W.mc.length;
  await full({ id: "182000301", step: "lead", spec: "ip16~128~mint~verizon~~~~", offer: "145", phone: "512-555-0142", name: "A B" });
  const leadBody = String((W.mc.slice(mcN).find((m: any) => String(m.body || "").startsWith("[NEW BUYBACK LEAD]")) as any)?.body || "");
  check(/Also quoted in this chat: iPhone 17 Pro 256GB Like New Verizon → \$450/.test(leadBody) && !/Also quoted[^\n]*iPhone 16 /.test(leadBody), "lead: the other phone quoted in the chat is on it, the locked one is not repeated", (leadBody.match(/Also quoted[^\n]*/) || [leadBody.slice(0, 120)])[0]);
  const mcN2 = W.mc.length;
  await full({ id: "182000302", step: "lead", spec: "ip16~128~mint~verizon~~~~", offer: "145", phone: "512-555-0143", name: "C D" });
  const leadBody2 = String((W.mc.slice(mcN2).find((m: any) => String(m.body || "").startsWith("[NEW BUYBACK LEAD]")) as any)?.body || "");
  check(leadBody2.length > 0 && !/Also quoted/.test(leadBody2), "lead: nothing extra when only one phone was quoted");
}

// 2026-12-20: a new phone still in its factory film, its box opened, was
// priced as a used Like New one. New open box is its own case
// (app/lib/open-box.ts): a real person prices it unless the owner's rule
// gives a number, and it is never the used price.
{
  const G = globalThis as { __tccOpenBoxUnder?: number | null };
  const ob = await import(at("app/lib/open-box.ts"));
  const lastAi = () => String([...W.ai].reverse().find((b: any) => String(b).includes('"tools"')) || "");
  const sysOf = () => { try { return JSON.stringify(JSON.parse(lastAi()).system ?? ""); } catch { return lastAi(); } };
  const toolResult = () => { const b = lastAi(); const i = b.lastIndexOf("tool_result"); return i < 0 ? "" : b.slice(i, i + 1400); };
  const notesOf = async (psid: string) => (await store.readChat(`fbm-${psid}`, 0, 50, 50)).msgs.filter((m: any) => m.role === "note").map((m: any) => m.text as string);
  const full = async (body: Record<string, unknown>) => {
    const res = await flow.POST(new NextRequest("https://topcashcellular.com/api/manychat/flow", { method: "POST", headers: { authorization: "Bearer test-mc-token", "content-type": "application/json", host: "topcashcellular.com" }, body: JSON.stringify(body) }));
    await drain();
    return res.json();
  };
  const obIn = { model: "iPhone 15", storage: "128", condition: "mint", carrier: "att", new_open_box: true };
  const seed = async (psid: string, carrierAsked = true) => {
    let t = Date.now() - 10_000;
    await store.appendChatMsg(`fbm-${psid}`, "user", "Un iPhone 15 de 128GB, es nuevo", t += 1000);
    if (carrierAsked) await store.appendChatMsg(`fbm-${psid}`, "bot", "¿Está bloqueado a una compañía?", t += 1000);
  };
  const done = { content: [{ type: "text", text: "listo" }], stop_reason: "end_turn" };
  const price = await ob.openBoxQuote({ model: "ip15", storage: "128", carrier: "att" });
  check(price.ok && price.sealed > 0 && price.offer === null && price.specLine === "iPhone 15 128 new open box att", "open box: as shipped the bot has no number for it", JSON.stringify(price));

  // The AI: no number, and the sealed price left for the owner.
  await seed("183000001");
  aiScript = [quoteCall(obIn, "tob1"), done];
  const sms0 = W.sms.length;
  await chatTurn("183000001", "Está bloqueado con AT&T");
  let res = toolResult();
  check(JSON.stringify(W.sms.slice(sms0)).includes(`New open-box device needs your price: iPhone 15 128 new open box att (sealed price $${price.sealed}). The seller is waiting in Messenger.`), "open box, AI: you are texted that it needs your price", JSON.stringify(W.sms.slice(sms0)).slice(0, 220));
  aiScript = [quoteCall(obIn, "tob1b"), done];
  const sms1 = W.sms.length;
  await chatTurn("183000001", "cuanto me dan?");
  check(!JSON.stringify(W.sms.slice(sms1)).includes("New open-box device"), "…once per chat, not on every message");
  check(/NEW, OPEN BOX: a real person prices/.test(res) && !/offer\W{1,4}\d/.test(res), "open box, AI: no number, a real person prices it", res.slice(0, 200));
  let notes = await notesOf("183000001");
  check(notes.includes(`new open box, price by hand: iPhone 15 128 new open box att (sealed price ${price.sealed})`) && !notes.some((n: string) => /^quote shown:/.test(n)), "…the sealed price is noted for the owner and no quote is recorded", notes.join(" | ").slice(0, 220));
  check(/NEW, OPEN BOX \(owner, 2026-12-20/.test(sysOf()) && /NEVER ASK TWICE/.test(sysOf()) && /factory film or pull-tab wrap/.test(sysOf()), "…and the rules are in the prompt: new open box, never ask twice, film in a photo");

  // The carrier was never said: asked first, and the flag is kept.
  await seed("183000002", false);
  aiScript = [quoteCall({ ...obIn, carrier: "unlocked" }, "tob2"), done];
  await chatTurn("183000002", "128GB");
  res = toolResult();
  check(/Is it locked to a carrier/.test(res) && /keep new_open_box: true/.test(res) && !/offer\W{1,4}\d/.test(res), "open box, AI: the carrier is asked before anything", res.slice(0, 200));

  // The owner's rule set to a number.
  G.__tccOpenBoxUnder = 15;
  await seed("183000003");
  aiScript = [quoteCall(obIn, "tob3"), done];
  await chatTurn("183000003", "Está bloqueado con AT&T");
  res = toolResult();
  check(new RegExp(`offer\\W{1,4}${price.sealed - 15}\\b`).test(res) && /new, open box/.test(res), "open box, AI, rule set: the sealed price less 15", res.slice(0, 200));
  notes = await notesOf("183000003");
  check(notes.includes(`quote shown: iPhone 15 128 new open box att → $${price.sealed - 15}`), "…recorded as a new open box quote", notes.join(" | ").slice(0, 200));
  let mcN = W.mc.length;
  await full({ id: "183000004", step: "lead", spec: "ip15~128~nob~att~~~~", offer: String(price.sealed - 15), phone: "512-555-0173", name: "A B" });
  let body = String((W.mc.slice(mcN).find((m: any) => String(m.body || "").startsWith("[NEW BUYBACK LEAD]")) as any)?.body || "");
  check(body.includes("Condition: New, open box (opened, never used)") && body.includes(`Quote: $${price.sealed - 15}`) && body.includes(`Sealed price for it: $${price.sealed}`) && !/price it by hand/.test(body), "…lead, rule set: the offer and the sealed price", (body.match(/Condition:[^]*?Quote:[^\n]*/) || [""])[0].replace(/\n/g, " | "));
  delete G.__tccOpenBoxUnder;

  // The lead as shipped: priced by hand, with the sealed price to work from.
  mcN = W.mc.length;
  const smsN = W.sms.length;
  await full({ id: "183000005", step: "lead", spec: "ip15~128~nob~att~~~~", offer: "", phone: "512-555-0174", name: "C D" });
  body = String((W.mc.slice(mcN).find((m: any) => String(m.body || "").startsWith("[NEW BUYBACK LEAD]")) as any)?.body || "");
  check(body.includes("Storage: 128GB") && body.includes("Carrier: AT&T") && body.includes("Condition: New, open box (opened, never used)") && body.includes(`Sealed price for it: $${price.sealed} — new open box, price it by hand`) && body.includes("Quote: TBD"), "open box lead: marked new open box, sealed price shown, no quote", body.split("\n").slice(4, 10).join(" | "));
  check(JSON.stringify(W.sms.slice(smsN)).includes(`needs manual quote (sealed price $${price.sealed})`), "…and your text says it needs your price", JSON.stringify(W.sms.slice(smsN)).slice(0, 200));

  // The button menu: the same heads-up when it holds the price back.
  const sms2 = W.sms.length;
  const menu = await full({ id: "183000010", step: "typed", text: "iPhone 15 128 new never used att" });
  check(/^It's new and never used, so a real person will price your iPhone 15/.test(String(menu.content?.messages?.[0]?.text || "")) && JSON.stringify(W.sms.slice(sms2)).includes(`New open-box device needs your price: iPhone 15 128 new open box att (sealed price $${price.sealed}). The seller is waiting in Messenger.`), "open box, menu: no number, and you are texted", JSON.stringify(W.sms.slice(sms2)).slice(0, 220));

  // "Sealed or opened?" is asked once.
  let t0 = Date.now() - 10_000;
  await store.appendChatMsg("fbm-183000006", "user", "iPhone 15 128, es nuevo", t0 += 1000);
  await store.appendChatMsg("fbm-183000006", "bot", "¿Está sellado de fábrica, sin abrir, o ya lo abriste?", t0 += 1000);
  aiScript = [quoteCall({ model: "iPhone 15", storage: "128", condition: "sealed", carrier: "att" }, "tob6"), done];
  await chatTurn("183000006", "Es nuevo, bloqueado con AT&T");
  res = toolResult();
  check(/do NOT ask again/.test(res) && /new_open_box: true/.test(res) && !/offer\W{1,4}\d/.test(res), "sealed already asked → not asked a second time", res.slice(0, 200));

  // Disbelief at a locked offer is a push for more: the IMEI ask.
  const push = async (psid: string, text: string) => {
    let t = Date.now() - 10_000;
    await store.appendChatMsg(`fbm-${psid}`, "user", "iPhone 15 128 bloqueado con AT&T", t += 1000);
    await store.appendChatMsg(`fbm-${psid}`, "note", "quote shown: iPhone 15 128 mint att → $65", t += 1000);
    await store.appendChatMsg(`fbm-${psid}`, "bot", "Te puedo ofrecer $65 por tu iPhone 15", t += 1000);
    aiScript = [done];
    await chatTurn(psid, text);
    return sysOf();
  };
  check(/LAST-MINUTE SAVE — THIS REPLY/.test(await push("183000007", "De verdad 65😂😂")) , "save: 'De verdad 65😂😂' → the IMEI ask, not 'what did you expect?'");
  check(/LAST-MINUTE SAVE — THIS REPLY/.test(await push("183000008", "that's it?")), "save: 'that's it?' → the IMEI ask");
  check(!/LAST-MINUTE SAVE — THIS REPLY/.test(await push("183000009", "ok gracias, de verdad")), "save: not on a plain thank-you");
}

// 2026-12-23, owner: "if the bot is not sure, like on cracked phones, it makes
// it manual instead of spitting out quotes" and "make it sound more personal,
// like I'm not too sure on that one". In Messenger a cracked or broken device
// gets no number (app/lib/not-sure.ts): the owner is texted with the list's
// price as his starting point. The website's chat prices as before.
{
  const G = globalThis as { __tccNotSureOff?: boolean };
  const ns = await import(at("app/lib/not-sure.ts"));
  const lastAi = () => String([...W.ai].reverse().find((b: any) => String(b).includes('"tools"')) || "");
  const sysOf = () => { try { return JSON.stringify(JSON.parse(lastAi()).system ?? ""); } catch { return lastAi(); } };
  const toolResult = () => { const b = lastAi(); const i = b.lastIndexOf("tool_result"); return i < 0 ? "" : b.slice(i, i + 1400); };
  const notesOf = async (sid: string) => (await store.readChat(sid, 0, 50, 50)).msgs.filter((m: any) => m.role === "note").map((m: any) => m.text as string);
  const full = async (body: Record<string, unknown>) => {
    const res = await flow.POST(new NextRequest("https://topcashcellular.com/api/manychat/flow", { method: "POST", headers: { authorization: "Bearer test-mc-token", "content-type": "application/json", host: "topcashcellular.com" }, body: JSON.stringify(body) }));
    await drain();
    return res.json();
  };
  const leadBody = (from: number) => String((W.mc.slice(from).find((m: any) => String(m.body || "").startsWith("[NEW BUYBACK LEAD]")) as any)?.body || "");
  const done = { content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" };
  const TEXT = "Cracked / broken device needs your price:";
  const list = await ns.listPrice({ model: "ip15p", storage: "256", condition: "broken", carrier: "tmobile" });
  check(list.ok && list.price > 0 && ns.pricedByHand("broken") && !ns.pricedByHand("fair") && !ns.pricedByHand("good") && !ns.pricedByHand("sealed"), "not sure: only cracked / broken is handed over, and the list still has its price", JSON.stringify(list));

  // The button menu: no number, his voice, and he is texted with the list's price.
  let sms0 = W.sms.length;
  const menu = await full({ id: "184000001", step: "typed", text: "iPhone 15 Pro 256 cracked tmobile" });
  const said = String(menu.content?.messages?.[0]?.text || "");
  check(said === "I'm not too sure on that one. Is it the front or the back that's cracked on the iPhone 15 Pro? The back is an easy fix, so I can pay more for that.", "not sure, menu: no number, in his voice", said);
  check(JSON.stringify(W.sms.slice(sms0)).includes(`${TEXT} ${list.specLine} (list price $${list.price}). The seller is waiting in Messenger.`), "…and you are texted, with the list's price to start from", JSON.stringify(W.sms.slice(sms0)).slice(0, 220));
  sms0 = W.sms.length;
  await full({ id: "184000001", step: "price", model: "ip15p", storage: "256", condition: "broken", carrier: "tmobile" });
  check(!JSON.stringify(W.sms.slice(sms0)).includes(TEXT), "…once an hour for a device, not on every tap");
  sms0 = W.sms.length;
  await full({ id: "184000001", step: "price", model: "ip14", storage: "128", condition: "broken", carrier: "att" });
  check(JSON.stringify(W.sms.slice(sms0)).includes(TEXT), "…a second cracked phone in the same chat is texted too");

  // Their number: the lead says price it by hand, with the list's price.
  let mcN = W.mc.length, smsN = W.sms.length;
  await full({ id: "184000001", step: "lead", spec: "ip15p~256~broken~tmobile~~~~", offer: "", phone: "512-555-0181", name: "A B" });
  let body = leadBody(mcN);
  check(body.includes(`List price for it: $${list.price} — cracked / broken, price it by hand`) && body.includes("Quote: TBD") && !/Quote: \$/.test(body), "not sure lead: no quote, the list's price shown to you", body.split("\n").slice(4, 12).join(" | "));
  check(JSON.stringify(W.sms.slice(smsN)).includes(`needs manual quote (cracked / broken, list price $${list.price})`), "…and your lead text says it needs your price", JSON.stringify(W.sms.slice(smsN)).slice(0, 220));
  mcN = W.mc.length;
  await full({ id: "184000002", step: "lead", spec: "ip15p~256~broken~tmobile~~~~", offer: String(list.price), phone: "512-555-0182", name: "C D" });
  body = leadBody(mcN);
  check(body.includes("Quote: TBD") && !/Quote: \$/.test(body), "…a cracked price on an old button is not recorded as the quote", (body.match(/Quote:[^\n]*/) || [""])[0]);
  mcN = W.mc.length;
  await full({ id: "184000003", step: "lead", spec: "bulk", items: "1*ip15p~256~broken~tmobile~~~~|1*ip14~128~good~unlocked~~~~", offer: "", phone: "512-555-0183", name: "E F" });
  body = leadBody(mcN);
  check(/Item: 1× [^\n]*needs manual quote \(cracked \/ broken, list price \$\d+\)/.test(body) && /Item: 1× [^\n]*— \$\d+ each/.test(body) && body.includes("Quote: TBD"), "not sure lead, lot: the cracked one is yours to price, the rest are priced", body.split("\n").filter((l) => /^Item|^Quote|^Priced/.test(l)).join(" | "));

  // The AI: no number for a cracked phone, the list's price left for the owner.
  const crIn = { model: "iPhone 15 Pro", storage: "256", condition: "broken", carrier: "tmobile", broken_glass: "front" };
  let t0 = Date.now() - 10_000;
  await store.appendChatMsg("fbm-184000004", "user", "iPhone 15 Pro 256, the screen is cracked, T-Mobile", t0 += 1000);
  aiScript = [quoteCall(crIn, "tns1"), done];
  sms0 = W.sms.length;
  await chatTurn("184000004", "how much can I get?");
  let res = toolResult();
  check(/CRACKED \/ BROKEN IN MESSENGER: a real person prices it/.test(res) && /not too sure on that one/.test(res) && !/offer\W{1,4}\d/.test(res), "not sure, AI: no number, a real person prices it", res.slice(0, 220));
  check(/Cracked \/ broken device needs your price: iPhone 15 Pro 256 cracked \/ broken \(screen\) tmobile \(list price \$\d+\)\. The seller is waiting in Messenger\./.test(JSON.stringify(W.sms.slice(sms0))), "not sure, AI: you are texted that it needs your price", JSON.stringify(W.sms.slice(sms0)).slice(0, 220));
  let notes = await notesOf("fbm-184000004");
  check(notes.some((n: string) => /^cracked \/ broken, price by hand: iPhone 15 Pro 256 cracked \/ broken \(screen\) tmobile \(list price \d+\)$/.test(n)) && !notes.some((n: string) => /^quote shown:/.test(n)), "…the list's price is noted for you and no quote is recorded", notes.join(" | ").slice(0, 220));
  aiScript = [quoteCall(crIn, "tns1b"), done];
  sms0 = W.sms.length;
  await chatTurn("184000004", "can you give me a ballpark?");
  check(!JSON.stringify(W.sms.slice(sms0)).includes(TEXT) && !/offer\W{1,4}\d/.test(toolResult()), "…asked again: still no number, and no second text");
  check(/NOT SURE = NO NUMBER \(owner, 2026-12-23/.test(sysOf()) && /I'm not too sure on that one/.test(sysOf()), "…and the rule is in the Messenger prompt, in his words");

  // Which glass is cracked was never said: that one question comes first.
  await store.appendChatMsg("fbm-184000005", "user", "iPhone 15 Pro 256 cracked, T-Mobile", Date.now() - 5000);
  aiScript = [quoteCall({ ...crIn, broken_glass: undefined }, "tns2"), done];
  sms0 = W.sms.length;
  await chatTurn("184000005", "what's it worth?");
  res = toolResult();
  check(/ASK which glass is cracked/.test(res) && !/offer\W{1,4}\d/.test(res) && !JSON.stringify(W.sms.slice(sms0)).includes(TEXT), "not sure, AI: which glass is asked first, nothing sent yet", res.slice(0, 200));

  // A phone that is not damaged still gets its number from the AI.
  await store.appendChatMsg("fbm-184000006", "user", "iPhone 15 Pro 256 good, T-Mobile", Date.now() - 5000);
  aiScript = [quoteCall({ model: "iPhone 15 Pro", storage: "256", condition: "good", carrier: "tmobile" }, "tns3"), done];
  await chatTurn("184000006", "how much?");
  check(/offer\W{1,4}\d/.test(toolResult()), "not sure, AI: a Good phone is still priced", toolResult().slice(0, 160));

  // The website's chat is not Messenger: it prices a cracked phone as before.
  const site = async (sid: string, text: string) => {
    const r = await chat.POST(new NextRequest("https://topcashcellular.com/api/chat", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": sid }, body: JSON.stringify({ message: text, sessionId: sid, history: [], turnId: "t" + Date.now() + Math.random() }) }));
    await drain();
    return r.json();
  };
  aiScript = [quoteCall(crIn, "tns4"), done];
  sms0 = W.sms.length;
  await site("go-nsweb0000001", "iPhone 15 Pro 256, screen cracked, T-Mobile. how much?");
  check(/offer\W{1,4}\d/.test(toolResult()) && !JSON.stringify(W.sms.slice(sms0)).includes(TEXT) && !/NOT SURE = NO NUMBER/.test(sysOf()), "website chat: a cracked phone is still priced there", toolResult().slice(0, 160));

  // The switch: with the rule off the cracked price comes back.
  G.__tccNotSureOff = true;
  await store.appendChatMsg("fbm-184000007", "user", "iPhone 15 Pro 256, the screen is cracked, T-Mobile", Date.now() - 5000);
  aiScript = [quoteCall(crIn, "tns5"), done];
  await chatTurn("184000007", "how much can I get?");
  check(/offer\W{1,4}\d/.test(toolResult()), "rule off: the AI prices a cracked phone again", toolResult().slice(0, 160));
  delete G.__tccNotSureOff;
}

// The automated-estimate line (owner, 2026-12-24: "let them know that a human
// will review it, that this is a automated estimate and it may be higher or
// lower … let's not overmessage them"). The AI's first number in a Messenger
// chat gets the line, once; the wizard and the AI share the chat's flag.
{
  const LINE = "That's an automated estimate. I'll double check it myself and it can go up or down a little.";
  const LINE_ES = "Ese es un estimado automático. Yo mismo lo reviso y puede subir o bajar un poco.";
  const CHAT: [string, string][] = [["user", "iPhone 15 Pro Max 256 unlocked"], ["bot", "what shape is it in, any cracks or clean?"]];
  const IN = { model: "iPhone 15 Pro Max", storage: "256", condition: "good", carrier: "unlocked" };
  const { resolveGoSpec, goQuote } = await import(at("app/go/spec.ts"));
  const price = async (condition: string) => { const s = resolveGoSpec({ model: "ip15pm", storage: "256", condition, carrier: "unlocked" }); return s.ok ? await goQuote(s.spec) : null; };
  const P = await price("good"), PF = await price("fair");
  check(P != null && PF != null, "estimate: the list prices the 15 Pro Max", `${P} ${PF}`);
  const seed = async (psid: string, lines: [string, string][]) => { let t = Date.now() - 10_000; for (const [role, text] of lines) await store.appendChatMsg(`fbm-${psid}`, role, text, t += 1000); };
  const count = (s: string) => (s.match(/automated estimate|estimado automático/g) || []).length;

  await seed("182400001", CHAT);
  aiScript = [quoteCall(IN, "te1"), { content: [{ type: "text", text: `I can offer $${P} for your 15 Pro Max — what's the best number to text you?` }], stop_reason: "end_turn" }];
  let out = await chatTurn("182400001", "it's clean");
  check(out.reply === `I can offer $${P} for your 15 Pro Max.\n\n${LINE}\n\nWhat's the best number to text you?`, "estimate: the AI's first number gets the line, before the question", JSON.stringify(out.reply));
  check((await store.readChat("fbm-182400001")).estimated === true, "estimate: …and the chat is marked");
  aiScript = [quoteCall({ ...IN, condition: "fair" }, "te2"), { content: [{ type: "text", text: `For fair it's $${PF}. This is an automated estimate, and a real person will review it. What's the best number to text you?` }], stop_reason: "end_turn" }];
  out = await chatTurn("182400001", "actually it has some scratches");
  check(count(String(out.reply)) === 0 && String(out.reply).includes(`$${PF}`), "estimate: said again by the AI → taken out", JSON.stringify(out.reply));

  // The wizard said it first: the AI's number doesn't repeat it.
  await seed("182400002", CHAT);
  await store.appendChatMsg("fbm-182400002", "ctl", "estimate");
  aiScript = [quoteCall(IN, "te3"), { content: [{ type: "text", text: `I can offer $${P} for your 15 Pro Max — what's the best number to text you?` }], stop_reason: "end_turn" }];
  out = await chatTurn("182400002", "it's clean");
  check(out.reply === `I can offer $${P} for your 15 Pro Max — what's the best number to text you?`, "estimate: the wizard already said it → the AI doesn't", JSON.stringify(out.reply));

  // Spanish seller, Spanish line.
  await seed("182400003", [["user", "Hola, tengo un iPhone 15 Pro Max 256 desbloqueado"], ["bot", "¿Cómo está, tiene grietas o está limpio?"]]);
  aiScript = [quoteCall(IN, "te4"), { content: [{ type: "text", text: `Te puedo ofrecer $${P} por tu 15 Pro Max. ¿Me pasas tu número?` }], stop_reason: "end_turn" }];
  out = await chatTurn("182400003", "está limpio, sin rayones");
  check(out.reply === `Te puedo ofrecer $${P} por tu 15 Pro Max.\n\n${LINE_ES}\n\n¿Me pasas tu número?`, "estimate: in Spanish for a Spanish seller", JSON.stringify(out.reply));

  // No number this turn: nothing added.
  await seed("182400004", CHAT);
  aiScript = [{ content: [{ type: "text", text: "Is it locked to a carrier?" }], stop_reason: "end_turn" }];
  out = await chatTurn("182400004", "it's clean");
  check(out.reply === "Is it locked to a carrier?", "estimate: no number → no line", JSON.stringify(out.reply));

  // Switched off (the mutation run): no line.
  const G = globalThis as { __tccEstimateOff?: boolean };
  G.__tccEstimateOff = true;
  await seed("182400005", CHAT);
  aiScript = [quoteCall(IN, "te5"), { content: [{ type: "text", text: `I can offer $${P} for your 15 Pro Max — what's the best number to text you?` }], stop_reason: "end_turn" }];
  out = await chatTurn("182400005", "it's clean");
  check(count(String(out.reply)) === 0, "estimate rule off: no line", JSON.stringify(out.reply));
  delete G.__tccEstimateOff;
}

// ---- 2026-12-26: the credit ran out mid-chat, and the seller was far from Austin ----
// "The only thing is I'm in the Victoria Texas area" got "welcome to top cash.
// what have you got to sell?", then the same ask twice more. The owner: send
// a far seller to the website's free shipping label.
{
  const lastAi = () => String([...W.ai].reverse().find((b: any) => String(b).includes('"tools"')) || "");
  const sysOf = () => { try { return JSON.stringify(JSON.parse(lastAi()).system ?? ""); } catch { return lastAi(); } };
  const seed = async (psid: string, lines: [string, string][]) => { let t = Date.now() - 20_000; for (const [role, text] of lines) await store.appendChatMsg(`fbm-${psid}`, role, text, t += 1000); };
  const CHAT: [string, string][] = [
    ["user", "Pixel8a"], ["bot", "Got it — is the 8a cracked, or clean with no damage?"],
    ["user", "No"], ["bot", "No cracks, so I'd call that good shape — do you know the storage, 128 or 256?"],
    ["user", "128"], ["bot", "Got it. Is it unlocked, or still locked to a carrier like AT&T, T-Mobile, or Verizon?"],
    ["user", "Unlock"], ["bot", "I'm not too sure on that one, so a real person will take a look and get you a real number — what's the best number to text you?"],
  ];
  await seed("182600001", CHAT);
  aiScript = [{ content: [{ type: "text", text: "No problem, we buy by mail too." }], stop_reason: "end_turn" }];
  await chatTurn("182600001", "The only thing is I'm in the Victoria Texas area");
  check(/FREE LABEL ON MESSENGER/.test(sysOf()) && /topcashcellular\.com\/go/.test(sysOf()) && /outside the Austin area — in Texas but outside the Austin area/.test(sysOf()), "far seller: the AI is told to send them to the site's free label", sysOf().slice(0, 0));
  aiScript = [{ content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" }];
  await chatTurn("182600001", "what's next");
  check(/FREE LABEL ON MESSENGER/.test(sysOf()), "…and still knows it on the next turn");
  await seed("182600002", CHAT);
  aiScript = [{ content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" }];
  await chatTurn("182600002", "what's next");
  check(!/FREE LABEL ON MESSENGER/.test(sysOf()), "a seller who said nothing of where they are: no label line");

  // The AI's credit runs out mid-chat.
  const credit = { __status: 400, __body: { type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits." } } };
  await seed("182600003", [...CHAT, ["user", "5125550190"], ["bot", "our team has your details and will text you."]]);
  const sms0 = W.sms.length;
  aiScript = [credit, credit, credit];
  let out = await chatTurn("182600003", "I just told you I have a Google pixel 8a 128 Gb good condition and unlock");
  check(/a real person on our team will read this/.test(String(out.reply)) && !/what you've got|what have you got|welcome/.test(String(out.reply)), "AI down mid-chat: no ask for what they have", JSON.stringify(out.reply));
  aiScript = [credit, credit, credit];
  out = await chatTurn("182600003", "Why do y'all keep acting me the same thing over and over again");
  check(!/welcome to top cash/.test(String(out.reply)), "AI down: 'thing' is not read as 'hi'", JSON.stringify(out.reply));
  check(/chat AI is failing/.test(JSON.stringify(W.sms.slice(sms0))) && /credit balance/.test(JSON.stringify(W.sms.slice(sms0))), "AI down: the owner is texted why", JSON.stringify(W.sms.slice(sms0)).slice(0, 200));
  aiScript = [credit, credit, credit];
  out = await chatTurn("182600001", "how do I send it");
  check(/free prepaid FedEx label/.test(String(out.reply)), "AI down, far seller: the free label", JSON.stringify(out.reply));
  aiScript = [];
}

// ---- model tiers (owner 2026-12-27: "use opus for photo or things that need and cheap one for messages") ----
{
  const parse = (b: unknown) => { try { return JSON.parse(String(b)); } catch { return {}; } };
  const turns = (from: number) => W.ai.slice(from).map(parse).filter((b: any) => b.tools);
  const background = (from: number) => W.ai.slice(from).map(parse).filter((b: any) => !b.tools && b.model);
  const OUR_IMG = "https://teststore.public.blob.vercel-storage.com/gochat-img/fbm-tier3/1700000000003-abc123.jpg";
  const cheap = (b: any) => b.model === "claude-haiku-5-5" && b.thinking?.type === "disabled" && b.max_tokens === 400 && !("output_config" in b) && !("temperature" in b);
  const smart = (b: any) => b.model === "claude-opus-5-6" && !("thinking" in b) && b.output_config?.effort === "low" && b.max_tokens === 2000 && !("temperature" in b);
  const show = (bs: any[]) => bs.map((b) => `${b.model}/${b.thinking?.type ?? "-"}/${b.output_config?.effort ?? "-"}/${b.max_tokens}`).join(",");

  // 1. An ordinary message: the cheap model, thinking off, the short cap.
  let n = W.ai.length;
  await chatTurn("tier1", "is it ok if the screen has a small scratch");
  let tb = turns(n);
  check(tb.length >= 1 && tb.every(cheap), "tiers: a plain message runs on the cheap model with thinking off", show(tb));
  const bg = background(n);
  check(bg.every((b: any) => b.model === "claude-haiku-5-5" && b.thinking?.type === "disabled"), "tiers: the background classifier runs on the cheap model", show(bg));

  // 2. An IMEI: the smart model.
  n = W.ai.length;
  await chatTurn("tier2", "my imei is 356938035643809");
  tb = turns(n);
  check(tb.length >= 1 && tb.every(smart), "tiers: an IMEI runs on the smart model", show(tb));

  // 3. The message right after a photo: still the smart model.
  await store.appendChatMsg("fbm-tier3", "user", `IMG::${OUR_IMG}`, Date.now() - 5000);
  await store.appendChatMsg("fbm-tier3", "bot", "that shows an iPhone 15 Pro. what condition is it in?", Date.now() - 4000);
  n = W.ai.length;
  await chatTurn("tier3", "good, no cracks");
  tb = turns(n);
  check(tb.length >= 1 && tb.every(smart), "tiers: the reply to a photo runs on the smart model", show(tb));

  // 4. A counter-offer once a price is on the table: the smart model. The
  //    same words with no price given yet: the cheap one.
  await store.appendChatMsg("fbm-tier4", "user", "iphone 15 pro max 256 good att", Date.now() - 5000);
  await store.appendChatMsg("fbm-tier4", "bot", "I can offer $180 for your iPhone 15 Pro Max (256GB · Good · AT&T), or $305 if it's unlocked.", Date.now() - 4000);
  n = W.ai.length;
  await chatTurn("tier4", "can you do 250?");
  tb = turns(n);
  check(tb.length >= 1 && tb.every(smart), "tiers: a counter-offer after a price runs on the smart model", show(tb));
  n = W.ai.length;
  await chatTurn("tier4", "its 256 unlocked");
  tb = turns(n);
  check(tb.length >= 1 && tb.every(cheap), "tiers: a storage size after a price is not a counter-offer", show(tb));
  n = W.ai.length;
  await chatTurn("tier5", "can you do 250?");
  tb = turns(n);
  check(tb.length >= 1 && tb.every(cheap), "tiers: money with no price given yet stays on the cheap model", show(tb));

  // 5. A long or multi-line message (a lot, a damage story): the smart model.
  n = W.ai.length;
  await chatTurn("tier6", "iPhone 13 pro 128\niPhone 12 64\nGalaxy S22 128");
  tb = turns(n);
  check(tb.length >= 1 && tb.every(smart), "tiers: a three-line lot runs on the smart model", show(tb));
  n = W.ai.length;
  await chatTurn("tier7", "so the phone fell off the counter last week and the back glass has a spider crack in the corner but the screen itself is fine, face id works, battery health says 87 percent, and it has always been in a case with a screen protector");
  tb = turns(n);
  check(tb.length >= 1 && tb.every(smart), "tiers: a long damage story runs on the smart model", show(tb));

  // 6. CHAT_AI_TIER pins every turn to one tier.
  process.env.CHAT_AI_TIER = "cheap";
  n = W.ai.length;
  await chatTurn("tier8", "my imei is 356938035643809");
  tb = turns(n);
  check(tb.length >= 1 && tb.every(cheap), "tiers: CHAT_AI_TIER=cheap pins an IMEI turn to the cheap model", show(tb));
  delete process.env.CHAT_AI_TIER;

  // 7. The wire rules themselves.
  const { wireFor, saysMoney } = await import(at("app/lib/ai-wire.ts"));
  check(JSON.stringify(wireFor("claude-sonnet-5", 400)) === JSON.stringify({ thinking: { type: "disabled" }, max_tokens: 400 }), "wire: Sonnet 5 keeps thinking off");
  check(JSON.stringify(wireFor("claude-sonnet-5-6", 400)) === JSON.stringify({ output_config: { effort: "low" }, max_tokens: 2000 }), "wire: Sonnet 5.6 is never sent a thinking switch");
  check(JSON.stringify(wireFor("claude-haiku-4-5", 300)) === JSON.stringify({ max_tokens: 300 }), "wire: Haiku 4.5 is sent neither");
  check(saysMoney("can you do 250?") && saysMoney("$200?") && saysMoney("they offered me 300 at the mall") && saysMoney("me dan 400?"), "money: counters are heard");
  check(!saysMoney("its 256 unlocked") && !saysMoney("iphone 15 pro 128") && !saysMoney("call me at 737 555 1234") && !saysMoney("2020 model"), "money: sizes, models and numbers alone are not");
}

// 8. A seller who says nobody followed up (2026-12-24, 2026-12-26): the owner is
// texted, the words reach the rail, the chat is handed off and the bot stays quiet.
{
  const Wt = "909808707";
  const smsBefore = W.sms.length, railBefore = sellerWrote();
  let m = await msgr(Wt, "Nobody ever texted me about the phones and 2 ipads", "dr");
  check(m.length === 1 && /I just flagged this to a real person/.test(m[0].text), "waiting: the seller hears it once, in his voice", JSON.stringify(m));
  check(W.sms.slice(smsBefore).some((s: string) => /nobody followed up/.test(s)), "waiting: the owner is texted at once", JSON.stringify(W.sms.slice(smsBefore)));
  check(sellerWrote() === railBefore + 1, "waiting: the words reach the team rail");
  const stw = await store.readChat(`fbm-${Wt}`);
  check(stw.takeover && stw.handedOff, "waiting: the chat is handed off");
  m = await msgr(Wt, "hello? anyone there", "dr");
  check(m.length === 0, "waiting: after that the bot stays quiet", JSON.stringify(m));
  check(sellerWrote() === railBefore + 2, "waiting: and forwards what follows");
  // The same seller again within six hours: no second text to the owner.
  const smsMid = W.sms.length;
  await store.appendChatMsg(`fbm-${Wt}`, "ctl", "takeover:off");
  m = await msgr(Wt, "still waiting on that text", "dr");
  check(m.length === 1 && !W.sms.slice(smsMid).some((s: string) => /nobody followed up/.test(s)), "waiting: no second owner text within six hours", JSON.stringify(W.sms.slice(smsMid)));
}

// 9. Older chats read 2026-12-27: an iCloud lock typed first, and markdown in a reply.
{
  const Ic = "606505404";
  aiScript = [{ content: [{ type: "text", text: "that one our team prices by hand — what's the best number to text you?" }], stop_reason: "end_turn" }];
  let n0 = W.ai.length;
  let m = await msgr(Ic, "15 and I cloud locked", "dr");
  const sent = W.ai.slice(n0).map(String).join("\n");
  check(/locked to an Apple ID/.test(sent) && /iPhone 15/.test(sent), "icloud first line: the AI is told the phone is locked and which it is", sent.slice(0, 200));
  check(m.length === 1 && /by hand/.test(m[0].text), "icloud first line: the seller hears the by-hand line, not the storage question", JSON.stringify(m));
  aiScript = [{ content: [{ type: "text", text: "Right, we'd pay **you** for it — we don't have phones for sale. Dial *#06# for the IMEI." }], stop_reason: "end_turn" }];
  const r9 = await chatTurn("606505405", "do you sell phones?");
  check(typeof r9.reply === "string" && !/\*\*/.test(r9.reply) && /pay you for it/.test(r9.reply) && /\*#06#/.test(r9.reply), "markdown: bold marks come off a Messenger reply, *#06# stays", JSON.stringify(r9.reply));
}

// 10. Chats read 2026-12-28: a quiet chat's follow-up, the language on the record, a repeated line.
{
  // A deal handed to him has gone quiet; the seller asks what became of it.
  const Q = "606505406";
  await store.appendChatMsg(`fbm-${Q}`, "user", "how much for a chromebook", Date.now() - 5000);
  await store.appendChatMsg(`fbm-${Q}`, "ctl", "takeover:handoff", Date.now() - 4000);
  const s0 = W.sms.length, w0 = sellerWrote(), a0 = W.ai.length;
  let m = await msgr(Q, "Did your team ever get together and give me a price on that laptop and the two phones please", "dr");
  const smsNow = JSON.stringify(W.sms.slice(s0));
  check(m.length === 1 && /I just flagged this to a real person/.test(m[0].text) && !/text you/.test(m[0].text), "quiet follow-up: the seller hears it was flagged, without a promised text", JSON.stringify(m));
  check(/still waiting on a deal handed to you/.test(smsNow) && sellerWrote() === w0 + 1 && W.ai.length === a0, "quiet follow-up: you get the ⏰ text and the forwarded words, the AI is not asked", smsNow.slice(0, 200));
  m = await msgr(Q, "any update?", "dr");
  check(m.length === 0 && sellerWrote() === w0 + 2, "quiet follow-up: a second ask within six hours is forwarded in silence", JSON.stringify(m));
  m = await msgr(Q, "what time do you close", "dr");
  check(m.length === 0 && sellerWrote() === w0 + 3, "quiet: any other message is still forwarded in silence", JSON.stringify(m));
  // While he is in the chat himself, the bot stays out even for a follow-up.
  const T = "606505407";
  await store.appendChatMsg(`fbm-${T}`, "user", "hello", Date.now() - 5000);
  await store.appendChatMsg(`fbm-${T}`, "ctl", "takeover:on", Date.now() - 4000);
  await store.appendChatMsg(`fbm-${T}`, "owner", "one sec", Date.now() - 3000);
  m = await msgr(T, "any update on the price?", "dr");
  check(m.length === 0, "his own takeover: a follow-up gets no bot line on top of him", JSON.stringify(m));

  // The language lives on the chat record, not only in this server's memory.
  const L = "606505408";
  aiScript = [{ content: [{ type: "text", text: "¿Está bloqueado a una compañía?" }], stop_reason: "end_turn" }];
  await msgr(L, "Está en buen estado", "dr");
  check((await store.readChat(`fbm-${L}`)).lang === "es", "language: a Spanish message is written to the chat record");
  const L2 = "606505409";
  await store.appendChatMsg(`fbm-${L2}`, "ctl", "lang:es", Date.now() - 3000);
  aiScript = [{ content: [{ type: "text", text: "¿Qué capacidad tiene?" }], stop_reason: "end_turn" }];
  await msgr(L2, "256", "dr");
  check(/reply in natural Spanish/.test(sysOf()), "language: a bare '256' from a seller the record knows as Spanish gets the AI told to answer in Spanish", sysOf().slice(0, 120));
  const L3 = "606505410";
  await store.appendChatMsg(`fbm-${L3}`, "ctl", "lang:es", Date.now() - 3000);
  aiScript = [{ content: [{ type: "text", text: "Which carrier is it on?" }], stop_reason: "end_turn" }];
  await msgr(L3, "English please", "dr");
  check((await store.readChat(`fbm-${L3}`)).lang === "en" && /reply in English/.test(sysOf()), "language: an English message switches the record back", sysOf().slice(0, 120));

  // A bare "ok" that would get the same line again gets nothing.
  const D = "606505411";
  await store.appendChatMsg(`fbm-${D}`, "user", "Ok will do just give me a few minutes", Date.now() - 5000);
  await store.appendChatMsg(`fbm-${D}`, "bot", "Take your time. Send the Chromebook photo whenever you're ready.", Date.now() - 4000);
  aiScript = [{ content: [{ type: "text", text: "Take your time. Send the Chromebook photo whenever you're ready." }], stop_reason: "end_turn" }];
  m = await msgr(D, "Ok", "dr");
  check(m.length === 0, "repeat: the same line again after a bare 'ok' is not sent", JSON.stringify(m));
  aiScript = [{ content: [{ type: "text", text: "Sounds good." }], stop_reason: "end_turn" }];
  m = await msgr(D, "Ok", "dr");
  check(m.length === 1 && /Sounds good/.test(m[0].text), "repeat: a different line still goes out", JSON.stringify(m));
  aiScript = [{ content: [{ type: "text", text: "Sounds good." }], stop_reason: "end_turn" }];
  m = await msgr(D, "is it still 180?", "dr");
  check(m.length === 1, "repeat: a real question is answered even with the same words", JSON.stringify(m));

  // The AI's own wording of the estimate line comes off once it was said.
  const el = await import(at("app/lib/estimate-line.ts"));
  const es = el.stripEstimate("Si lo envías, te pagamos ese día. Por ahora la oferta de $435 es una estimación automática y el precio final puede variar. ¿Me compartes tu número?");
  check(es === "Si lo envías, te pagamos ese día. ¿Me compartes tu número?", "estimate: the Spanish paraphrase is stripped once it was said", es);
  const en = el.stripEstimate("We pay on the spot. The final offer may end up a bit higher or lower after a real person reviews it. What's your number?");
  check(en === "We pay on the spot. What's your number?", "estimate: the English paraphrase too", en);
}


// ---- a seller he was talking to comes back after a quiet night (owner, 2026-12-29: a seller with a
// meetup set by hand said "hola amigo" the next morning; the bot asked for her phones again, then
// invented a place; she waited at a bank). His Inbox replies never reach us, so after a 6h gap a
// greeting or meetup talk is held for him instead of answered.
{
  const H7 = 7 * 3600_000;
  const HOLD = "Hey, one sec. I'm letting the person who was helping you know, and they'll answer you right here. If you want a price on something else, type MENU.";
  const C1 = "606505500";
  await store.appendChatMsg(`fbm-${C1}`, "user", "Can you meet today for the 18 pro", Date.now() - H7 - 2000);
  await store.appendChatMsg(`fbm-${C1}`, "bot", "I can offer $515 for your iPhone 18 Pro (256GB · Like New · Verizon).", Date.now() - H7 - 1000);
  const mcC = W.mc.length, smsC = W.sms.length, aiC = W.ai.length;
  aiScript = [{ content: [{ type: "text", text: "Hey! What phone do you have?" }], stop_reason: "end_turn" }];
  let c = await dr(C1, "Hey");
  check(said(c).includes(HOLD), "a seller he talked to yesterday says hey → the bot holds the chat for him", said(c).slice(0, 200));
  check(W.ai.length === aiC, "…without asking the AI (no 'what phone do you have' again)");
  let stC = await store.readChat(`fbm-${C1}`);
  check(!!stC.takeover && !!stC.handedOff, "…and the chat is handed to him");
  check(W.mc.length > mcC && JSON.stringify(W.mc.slice(mcC)).includes("Hey"), "…his words reach the team rail");
  check(W.sms.length === smsC + 1 && /↩️/.test(String(W.sms[W.sms.length - 1])), "…and you get one text that they're back", String(W.sms[W.sms.length - 1] ?? "").slice(0, 140));
  c = await dr(C1, "are we still meeting today?");
  check(!said(c).includes(HOLD) && !/what phone|best number|storage|carrier/i.test(said(c)), "…a follow-up question gets no second hold line and no bot questions", said(c).slice(0, 200));

  const C2 = "606505501"; // Spanish seller, language on the record
  await store.appendChatMsg(`fbm-${C2}`, "ctl", "lang:es", Date.now() - H7 - 3000);
  await store.appendChatMsg(`fbm-${C2}`, "user", "Podemos vernos mañana?", Date.now() - H7 - 2000);
  await store.appendChatMsg(`fbm-${C2}`, "bot", "Te puedo ofrecer $400 por tu iPhone 17 (256GB · Como nuevo · Desbloqueado).", Date.now() - H7 - 1000);
  c = await dr(C2, "Hola amigo");
  check(/Hola, un momento\. Le aviso a la persona que te estaba atendiendo/.test(said(c)), "…in Spanish for a Spanish seller", said(c).slice(0, 200));
  c = await dr(C2, "Estoy aquí en el banco");
  check(!/Le aviso a la persona|teléfonos|modelo/.test(said(c)), "…'I'm here at the bank' gets no bot questions", said(c).slice(0, 200));

  const C3 = "606505502"; // the same seller an hour later is a normal conversation
  await store.appendChatMsg(`fbm-${C3}`, "user", "iPhone 15", Date.now() - 3600_000);
  aiScript = [{ content: [{ type: "text", text: "Hey! Which iPhone 15 is it?" }], stop_reason: "end_turn" }];
  c = await dr(C3, "hey");
  check(!said(c).includes(HOLD), "an hour's gap is a normal conversation, not a return", said(c).slice(0, 160));

  aiScript = [{ content: [{ type: "text", text: "Hey! What do you have?" }], stop_reason: "end_turn" }];
  c = await dr("606505503", "Hey");
  check(!said(c).includes(HOLD), "a brand-new contact saying hey is not held", said(c).slice(0, 160));

  const C5 = "606505504"; // back after a night, but with a phone to price: the quote wins
  await store.appendChatMsg(`fbm-${C5}`, "user", "hola", Date.now() - H7);
  c = await dr(C5, "iPhone 15 128 unlocked good");
  check(/\$\d/.test(said(c)) && !said(c).includes(HOLD), "a device line after a quiet night is priced, not held", said(c).slice(0, 160));
}

console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
