import { W } from "./state.mjs";
// Offline check of the Messenger quiet-after-handoff rule (owner 2026-12-09).
// Real route code; Blob, Mission Control, owner texts and the AI are faked in
// memory, so nothing leaves this machine. Run: npx tsx scripts/test-handoff-quiet/run.mts
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
const REPO = path.resolve(fileURLToPath(new URL("../../", import.meta.url)));
const at = (rel: string) => pathToFileURL(path.join(REPO, rel)).href;
process.env.MC_API_KEY = "test-mc"; process.env.MANYCHAT_TOKEN = "test-mc-token"; process.env.ANTHROPIC_API_KEY = "test-ai";

// ---- fake network ----
let aiScript: any[] = [];
globalThis.fetch = (async (input: any, init: any = {}) => {
  const url = typeof input === "string" ? input : input.url;
  const body = init.body ?? (input instanceof Request ? await input.clone().text() : undefined);
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
  if (url.startsWith("mem://")) { const v = W.blobs.get(url.slice(6)); return v ? new Response(v) : new Response("", { status: 404 }); }
  if (url.includes("missioncontrolsdjg")) { try { W.mc.push(JSON.parse(String(body))); } catch { W.mc.push(body); } return json({ ok: true, message: { id: "m" + W.mc.length } }); }
  if (url.includes("anthropic.com")) {
    W.ai.push(body);
    const next = (String(body).includes('"tools"') ? aiScript.shift() : null) ?? { content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" };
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
check(/You did it/i.test(said(c11)) && !c11.external_message_callback, "the number then sent through Default Reply still records the lead (hand-priced: no price to lock)");
check(W.mc.length > mcH && JSON.stringify(W.mc.slice(mcH)).includes("555"), "…and the lead reaches Mission Control");
st = await store.readChat(`fbm-${H}`);
check(st.takeover && st.handedOff, "…and the chat is handed to you");

const I = "707070707";
await raw({ id: I, step: "proceed", spec: "other~~~~~~~", items: "", offer: "" });
c11 = await raw({ id: I, name: "Sam", phone: "5125550124", step: "lead", spec: "other~~~~~~~", items: "", offer: "" });
check(/You did it/i.test(said(c11)), "a number through the open number-ask hook records the lead");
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
check(/still factory sealed in the plastic/.test(tr) && !/offer\W{1,4}\d/.test(tr), "sealed: 'never been used' → asked sealed or opened, no number", tr.slice(0, 160));
tr = await sealedCase("181800022", "I've got a iPhone 16, still sealed in the plastic, locked to Verizon");
check(/offer\W{1,4}\d/.test(tr), "sealed: 'still sealed in the plastic' → priced", tr.slice(0, 160));
tr = await sealedCase("181800023", "The 16 isn\u2019t sealed, locked to Verizon");
check(/still factory sealed in the plastic/.test(tr), "sealed: 'isn\u2019t sealed' never counts as sealed", tr.slice(0, 160));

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
  check(/'I can offer \$430 for your 13 Pro 256/.test(p) && /SMALL DAMAGE AFTER A CRACKED PRICE/.test(p) && /a real person will check in soon/.test(p), "voice: the prompt has 'I can offer', the real-person line and the small-damage rule");
}

console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
