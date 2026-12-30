// Local check for the Messenger wizard (/api/manychat/flow): the typed fast
// path, bulk lots and the button path. Run: npx tsx scripts/check-manychat-flow.ts
// Uses a throwaway token and no Mission Control key, so nothing is posted.
process.env.MANYCHAT_TOKEN = "local-check";
delete process.env.MC_API_KEY;

import { NextRequest } from "next/server";
import { parseLine, parseTyped } from "../app/lib/manychat-parse";
import { looksSpanish } from "../app/lib/manychat-es";
import { createRequire } from "node:module";
import path from "node:path";
// Since efbe7de the route takes each reply's hook (external_message_callback)
// off before ManyChat sees it and parks it with lib/manychat-wait, through
// next/server's after(), which only runs inside a real request. Here after()
// tasks are collected (call() waits for them) and the wait store lives in
// memory, so a check can see the hook a reply parked (r.wait) and the
// seller's next Default Reply message picks it up the way it does live.
const nodeRequire = createRequire(process.cwd() + "/package.json");
const pending: Promise<unknown>[] = [];
nodeRequire("next/server").after = (task: unknown) => {
  pending.push(Promise.resolve().then(() => (typeof task === "function" ? (task as () => unknown)() : task)).catch((e) => console.error("after() threw", e)));
};
type Wait = { payload: Record<string, string>; field: string; at: number };
const waits = new Map<string, Wait>();
const parks: Wait[] = [];
const fieldOf = (p: Record<string, unknown>) => Object.keys(p).find((k) => /\{\{\s*last_input_text/.test(String(p[k] ?? ""))) || "phone";
const waitFile = path.join(process.cwd(), "app", "lib", "manychat-wait.ts");
const Mod = nodeRequire("node:module");
const waitMod = new Mod(waitFile);
waitMod.filename = waitFile; waitMod.loaded = true;
waitMod.exports = {
  WAIT_MS: 86_400_000,
  async parkWait(psid: string, payload: Record<string, string>, now = Date.now()) {
    if (!/^\d{3,20}$/.test(psid)) return;
    const w = { payload, field: fieldOf(payload), at: now };
    waits.set(psid, w); parks.push(w);
  },
  async readWait(psid: string, now = Date.now()) {
    const w = waits.get(psid);
    return w && now - w.at <= 86_400_000 ? w : null;
  },
  async clearWait(psid: string, before = Date.now()) {
    const w = waits.get(psid);
    if (w && w.at < before) waits.delete(psid);
  },
};
nodeRequire.cache[waitFile] = waitMod;

let pass = 0, fail = 0;
function ok(name: string, cond: boolean, detail = "") {
  if (cond) pass++; else { fail++; console.log(`FAIL ${name} ${detail}`); }
}

async function main() {
  const { POST } = await import("../app/api/manychat/flow/route");
  // The list's own price for a spec, so a check follows the price list and
  // not a number typed here (the Atlas refresh moves used prices).
  const { resolveGoSpec, goQuote } = await import("../app/go/spec");
  const listOffer = async (model: string, storage: string, condition: string, carrier: string) => {
    const s = resolveGoSpec({ model, storage, condition, carrier });
    return s.ok ? await goQuote(s.spec) : null;
  };
  const n17 = await listOffer("ip17p", "256", "good", "unlocked");
  const p17 = `$${(n17 ?? 0).toLocaleString("en-US")}`;
  // The automated-estimate line is said once a chat (estimate-line.ts). Each
  // call starts afresh unless a check sets keepEst to test the "once".
  let keepEst = false;
  async function call(body: unknown, raw?: string) {
    if (!keepEst) (globalThis as { __tccEstimateTold?: Map<string, number> }).__tccEstimateTold?.clear();
    const req = new NextRequest("https://topcashcellular.com/api/manychat/flow", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer local-check", host: "topcashcellular.com" },
      body: raw ?? JSON.stringify(body),
    });
    const parked = parks.length;
    const j = await (await POST(req)).json();
    while (pending.length) await Promise.all(pending.splice(0));
    // The next message must start on a later millisecond than this one's
    // parked hook (a seller never taps twice in one ms), or clearWait(t0)
    // would keep a wait written in the same ms as the next request.
    const tick = Date.now();
    while (Date.now() <= tick) await new Promise((r) => setTimeout(r, 1));
    const c = j.content || {};
    const emc = c.external_message_callback as { payload: Record<string, string> } | undefined;
    const wait = parks.slice(parked).pop();
    return {
      text: (c.messages?.[0]?.text as string) || "",
      qrs: (c.quick_replies || []) as { caption: string; payload: Record<string, string> }[],
      // a hook left open with ManyChat (only the number asks keep one)
      emc,
      // the hook this reply parked instead (picked up by the next Default Reply)
      wait,
      // where the seller's next typed message goes, either way
      hook: emc ?? wait,
    };
  }

  // ---- parser ----
  const P = (s: string) => parseLine(s);
  const eq = (name: string, got: unknown, want: unknown) => ok(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);
  let p = P("iPhone 15 Pro 256 good unlocked");
  eq("full iphone", [p.model, p.storage, p.condition, p.carrier], ["ip15p", "256", "good", "unlocked"]);
  p = P("15 pro max 512gb cracked at&t");
  eq("no brand", [p.model, p.storage, p.condition, p.carrier], ["ip15pm", "512", "broken", "att"]);
  p = P("iphone 15pm 1tb like new t-mobile");
  eq("15pm", [p.model, p.storage, p.condition, p.carrier], ["ip15pm", "1tb", "mint", "tmobile"]);
  p = P("3x iPhone 14 128 good att");
  eq("qty", [p.qty, p.model, p.storage, p.condition, p.carrier], [3, "ip14", "128", "good", "att"]);
  p = P("s24 ultra 256 fair verizon");
  eq("galaxy", [p.model, p.storage, p.condition, p.carrier], ["gs24u", "256", "fair", "verizon"]);
  p = P("Galaxy S25+ 256 sealed unlocked");
  eq("galaxy plus", [p.model, p.condition], ["gs25p", "sealed"]);
  p = P("iphone 16e 128 good");
  eq("16e, carrier missing", [p.model, p.storage, p.carrier], ["ip16e", "128", undefined]);
  p = P("iphone 13");
  eq("model only", [p.model, p.storage, p.condition], ["ip13", undefined, undefined]);
  p = P("ipad pro 11");
  eq("ipad pro without chip is not the plain iPad", p.model, undefined);
  p = P("ipad pro 13 m5 256 good wifi");
  eq("ipad", [p.model, p.storage, p.opt], ["ipadpro13m5", "256", "wifi"]);
  p = P("ipad 11th gen 128 good cellular");
  eq("ipad 11", [p.model, p.opt], ["ipad11", "cellular"]);
  p = P("ps5 digital good");
  eq("ps5", [p.model, p.opt, p.condition], ["ps5", "digital", "good"]);
  p = P("ps5 pro good");
  eq("ps5 pro", p.model, "ps5pro");
  p = P("iphone 12 512 good unlocked");
  eq("512 is not read as the model", p.model, "ip12");
  ok("iphone 11 128", P("iphone 11 128").model === "ip11" && P("iphone 11 128").storage === "128");
  eq("hello", P("hello do you buy phones").model, undefined);
  eq("pixel", P("pixel 9 pro 128").model, undefined);
  eq("comma stays one device", parseTyped("iPhone 15, 256, good, unlocked").length, 1);
  eq("comma list splits", parseTyped("iphone 15 256 good unlocked, s24 256 good att").map((i) => i.model), ["ip15", "gs24"]);
  eq("newline list", parseTyped("3x iphone 14 128 good att\niphone 13 128 fair unlocked\nps5 disc good").map((i) => i.model), ["ip14", "ip13", "ps5"]);

  p = P("I have 3 18 pro maxes sealed");
  eq("plural + spoken count", [p.qty, p.model, p.condition], [3, "ip18pm", "sealed"]);
  p = P("2 iphone 15s 128 good unlocked");
  eq("2 iphone 15s", [p.qty, p.model, p.storage], [2, "ip15", "128"]);
  p = P("two ps5 disc good");
  eq("two ps5", [p.qty, p.model], [2, "ps5"]);
  p = P("13 64 good unlocked");
  eq("13 64 is not a count", [p.qty, p.model], [1, "ip13"]);
  p = P("13 pro max 256 good");
  eq("13 pro max is not a count", [p.qty, p.model], [1, "ip13pm"]);
  p = P("s24 ultras 256");
  eq("ultras", p.model, "gs24u");

  // ---- flow ----
  let r = await call({});
  ok("cat has the list button", r.qrs.some((q) => q.payload.step === "type") && r.qrs.length <= 11, String(r.qrs.length));
  ok("cat has no 'Type it' button, says to type", !r.qrs.some((q) => /type it/i.test(q.caption)) && /type or select your device/.test(r.text) && /Escribe o selecciona/.test(r.text) && r.text.length < 420, r.text);
  r = await call({ step: "dr", id: "7770001", text: "iphone 15 pro 256 good unlocked\niphone 14 128 good att\nipad air 64 good wifi\n2 ps5 disc good" });
  ok("typed list at the menu → lot", /for your \d+ devices:|^Got it, \d+ devices:/.test(r.text), r.text);
  r = await call({ step: "dr", id: "7770002", text: "Do you take Apple Watches" });
  ok("no 'Type it' under AI replies", !r.qrs.some((q) => /type it/i.test(q.caption)), r.qrs.map((q) => q.caption).join("|"));
  ok("captions <= 20", r.qrs.every((q) => q.caption.length <= 20), r.qrs.map((q) => q.caption).join("|"));
  r = await call({ step: "type" });
  ok("type waits for text", r.hook?.payload.step === "typed" && r.hook?.payload.text === "{{last_input_text}}");

  r = await call({ step: "typed", text: "iPhone 17 Pro 256 good unlocked", id: "1", name: "A B" });
  ok("typed full → price", (n17 ?? 0) > 0 && r.text.includes(`I can offer ${p17} for`) && r.hook?.payload.step === "lead" && r.hook?.payload.spec.startsWith("ip17p~256~good~unlocked"), r.text);

  r = await call({ step: "typed", text: "iphone 17 pro 256" });
  ok("typed partial → condition buttons", /condition/i.test(r.text) && r.qrs.some((q) => q.payload.condition === "good" && q.payload.step === "carrier" && q.payload.storage === "256"), r.text);
  r = await call({ step: "carrier", model: "ip17p", storage: "256", condition: "good" });
  ok("carrier → price", r.qrs.some((q) => q.payload.carrier === "unlocked" && q.payload.step === "price"));
  r = await call({ step: "price", model: "ip17p", storage: "256", condition: "good", carrier: "unlocked" });
  ok("button price unchanged", r.text.includes(`I can offer ${p17} for`), r.text);

  r = await call({ step: "typed", text: "3x iphone 15 pro 256 good unlocked\niphone 13 128 fair unlocked\niphone 15" });
  ok("bulk prices lines", /5 devices/.test(r.text) && /each =/.test(r.text) && /\n\nWhat storage is the iPhone 15\?$/.test(r.text) && !!r.hook?.payload.items, r.text);
  console.log("--- bulk message ---\n" + r.text + "\n--------------------");
  const items = r.hook!.payload.items;
  r = await call({ step: "lead", items, phone: "512-555-0142", id: "1", name: "A B" });
  ok("bulk lead confirms", /I'll text you shortly/.test(r.text) && !/locked/i.test(r.text), r.text);
  r = await call({ step: "lead", items, phone: "call me" });
  ok("bulk lead re-asks and keeps items", r.hook?.payload.items === items, r.text);

  // raw newlines inside the JSON string, as ManyChat may send them
  r = await call(null, '{"step":"typed","text":"2x iphone 14 128 good att\niphone 13 128 fair unlocked"}');
  ok("raw newline body", /3 devices/.test(r.text), r.text);

  r = await call({ step: "typed", text: "you buy pixels?" });
  ok("no match → retry buttons", r.qrs.some((q) => q.payload.step === "type") && !r.emc, r.text);
  r = await call({ step: "typed", text: "iphone xr" });
  ok("no match with brand → category buttons", r.qrs.some((q) => q.payload.step === "line" && q.payload.cat === "iphone"));

  r = await call({ step: "line", cat: "iphone" });
  const duo = r.qrs.find((q) => q.caption === "iPhone Duo");
  ok("single-model line skips model step", duo?.payload.model === "ipduo" && duo?.payload.step === "storage", JSON.stringify(duo?.payload));
  r = await call({ step: "model", cat: "iphone", line: "iPhone 15" });
  ok("model → storage", r.qrs.some((q) => q.payload.model === "ip15pm" && q.payload.step === "storage"));
  r = await call({ step: "storage", cat: "console", model: "xsx" });
  ok("xbox storage → condition", r.qrs.some((q) => q.payload.step === "condition"));

  // ---- taps on the static first message ----
  r = await call({ step: "menu", text: "iPhone" });
  ok("menu tap iPhone → lines", /Which iPhone/.test(r.text), r.text);
  r = await call({ step: "menu", text: "{Samsung Galaxy}" });
  ok("menu tap Galaxy (chip braces) → lines", /Which Galaxy/.test(r.text), r.text);
  r = await call({ step: "menu", text: "Type it (fastest)" });
  ok("menu tap Type it → waits for text", r.hook?.payload.step === "typed", r.text);
  r = await call({ step: "menu", text: "Several devices" });
  ok("menu tap Several → waits for text", r.hook?.payload.step === "typed", r.text);
  r = await call({ step: "menu", text: "Something else" });
  ok("menu tap Something else", r.hook?.payload.step === "lead", r.text);
  r = await call({ step: "menu", text: "sell" });
  ok("menu with stale text → category menu", r.qrs.some((q) => q.payload.step === "type"), r.text);

  // ---- AI closer plumbing (no model key here, so the chat route answers
  // with its canned fallback — this checks the hand-off, not the wording) ----
  let t0 = Date.now();
  r = await call({ step: "ai", id: "1234567", text: "do you guys buy cracked phones?" });
  console.log(`--- ai reply (${Date.now() - t0}ms) ---\n${r.text}\n--------------------`);
  ok("ai turn replies, with quote buttons for a selling question", r.text.length > 5 && r.qrs.some((q) => q.payload.step === "cat" || q.payload.step === "ai_wait"), r.text);
  ok("ai listen sends typed text", !r.emc || r.emc.payload.text === "{{last_input_text}}");
  r = await call({ step: "ai", id: "{{user_id}}", text: "hello there" });
  ok("ai without a contact id still answers", r.text.length > 5 && r.hook?.payload.step === "ai", r.text);
  r = await call({ step: "lead", spec: "ip17p~256~good~unlocked~~~~", phone: "can you do any better on that", id: "1234567" });
  ok("question at the number ask goes to the AI", !/didn't catch a phone number/.test(r.text) && (r.hook?.payload.step === "lead" || r.qrs.some((q) => q.payload.step === "ai_wait")), r.text);
  r = await call({ step: "lead", spec: "ip17p~256~good~unlocked~~~~", phone: "idk", id: "1234567" });
  ok("a stray word at the number ask is answered, offer kept", !/didn't catch a phone number/.test(r.text) && r.hook?.payload.step === "lead", r.text);
  r = await call({ step: "lead", spec: "ip17p~256~good~unlocked~~~~", phone: "12", id: "1234567" });
  ok("digits that aren't a number re-ask", /phone number/.test(r.text) && r.hook?.payload.step === "lead", r.text);
  r = await call({ step: "lead", spec: "ip17p~256~good~unlocked~~~~", phone: "512-555-0142", id: "1234567", name: "A B" });
  ok("after locking, replies go to the AI", /I'll text you shortly to go over the/.test(r.text) && r.hook?.payload.step === "ai", r.text);
  r = await call({ step: "ai_wait", psid: "1234567", since: String(Date.now()), tries: "3" });
  ok("ai_wait gives up politely", /get back to you|follow up/.test(r.text) && r.hook?.payload.step === "ai", r.text);

  // ---- Default Reply (any message nothing else was waiting for) ----
  r = await call({ step: "dr", id: "{2223334}", text: "{Galaxy S24 Ultra 256 good unlocked}" });
  ok("default reply with a whole device → price path", (/offer/i.test(r.text) || /by hand/.test(r.text)) && r.hook?.payload.step === "lead", r.text);
  r = await call({ step: "dr", id: "2223334", text: "are you guys open today" });
  ok("default reply → AI answer, no second listener", r.text.length > 5 && !r.emc, r.text);
  r = await call({ step: "dr", id: "2223334", text: "" });
  ok("default reply with nothing typed stays silent", r.text === "" && !r.emc);
  await call({ step: "ai", id: "2223334", text: "where do we meet" });
  r = await call({ step: "dr", id: "2223334", text: "Where do we meet" });
  ok("default reply stands down when the wizard already took the message", r.text === "" && !r.emc, r.text);
  r = await call({ step: "dr", id: "2223334", text: "https://scontent.xx.fbcdn.net/v/t1.15752-9/abc.jpg?x=1" });
  ok("photo link is not read out as text", !/fbcdn/.test(r.text), r.text);

  // asking for the menu while the AI is listening brings the buttons back
  for (const w of ["sell", "Give me auto select menu", "Menu", "start over"]) {
    r = await call({ step: "ai", id: "1234567", text: w });
    ok(`"${w}" to the AI → menu`, r.qrs.some((q) => q.payload.step === "type") && /to see its value/.test(r.text), r.text);
  }
  r = await call({ step: "dr", id: "1234567", text: "show me the options" });
  ok("default reply: options → menu", r.qrs.some((q) => q.payload.step === "type"), r.text);
  r = await call({ step: "ai", id: "1234567", text: "can I sell it tomorrow instead" });
  ok("a real question is not turned into the menu", !/to see its value/.test(r.text), r.text);

  // ---- buttons under AI replies ----
  r = await call({ step: "dr", id: "7778889", text: "do you guys buy iphones?" });
  ok("iphone question → AI answer with iPhone buttons", r.text.length > 5 && r.qrs.some((q) => q.payload.step === "line" && q.payload.cat === "iphone") && !r.emc, r.text);
  r = await call({ step: "ai", id: "7778889", text: "do you take apple watch?" });
  ok("apple watch → AI answer with a quote button", r.text.length > 5 && r.qrs.some((q) => q.payload.step === "cat"), r.text);
  ok("button captions <= 20", r.qrs.every((q) => q.caption.length <= 20));
  for (const w of ["Do you take Apple Watches", "Yes how much for Apple Watch", "what phones do you buy"]) {
    r = await call({ step: "dr", id: "7778889", text: w });
    ok(`"${w}" → quote button`, r.qrs.some((q) => q.payload.step === "cat" || q.payload.step === "line"), r.text);
  }
  r = await call({ step: "ai", id: "7778889", text: "18 pro max" });
  ok("model named to the AI → wizard buttons", /iPhone 18 Pro Max/.test(r.text) && r.qrs.some((q) => q.payload.model === "ip18pm"), r.text);
  r = await call({ step: "ai", id: "7778889", text: "can you do more on the 18 pro max?" });
  ok("a question about a model stays with the AI", !r.qrs.some((q) => q.payload.model === "ip18pm"), r.text);
  r = await call({ step: "ai", id: "7778889", text: "where are you located" });
  ok("plain chat has no buttons and keeps listening", !r.qrs.length && r.hook?.payload.step === "ai", r.text);

  // ---- Spanish ----
  p = P("iphone 17 pro 256 bueno desbloqueado");
  eq("spanish words parse", [p.model, p.storage, p.condition, p.carrier], ["ip17p", "256", "good", "unlocked"]);
  p = P("tengo 3 iphone 15 sellados");
  eq("spanish count", [p.qty, p.model, p.condition], [3, "ip15", "sealed"]);
  r = await call({ step: "dr", id: "9990001", text: "vender" });
  ok("one Spanish word is not enough: English buttons", r.qrs.every((q) => !q.payload.lang) && r.qrs.some((q) => q.caption === "Several devices"), r.qrs.map((q) => q.caption).join("|"));
  r = await call({ step: "cat", lang: "es" });
  ok("'vender' → Spanish menu", /para ver su valor/.test(r.text) && r.qrs.some((q) => q.caption === "Varios equipos") && /Escribe o selecciona/.test(r.text) && r.qrs.every((q) => q.payload.lang === "es"), r.text);
  ok("spanish captions <= 20", r.qrs.every((q) => q.caption.length <= 20), r.qrs.map((q) => q.caption).join("|"));
  r = await call({ step: "line", cat: "iphone", lang: "es" });
  ok("spanish line step", /¿Qué iPhone tienes\?/.test(r.text) && r.qrs.some((q) => q.caption === "Empezar de nuevo"), r.text);
  r = await call({ step: "condition", model: "ip17p", storage: "256", lang: "es" });
  ok("spanish condition buttons", /¿En qué condición está\?/.test(r.text) && r.qrs.some((q) => q.caption === "Bueno" && q.payload.condition === "good" && q.payload.lang === "es"), r.text + r.qrs.map((q) => q.caption).join("|"));
  r = await call({ step: "typed", text: "iphone 17 pro 256 bueno desbloqueado", lang: "es", id: "9990001" });
  ok("spanish price", r.text.startsWith(`Te puedo ofrecer ${p17} por tu iPhone 17 Pro (256GB · Bueno · Desbloqueado).`) && /\n\nEse es un estimado automático\. Yo mismo lo reviso y puede subir o bajar un poco\.\n\nToca Continuar para seguir\.$/.test(r.text) && r.hook?.payload.lang === "es", r.text);
  console.log("--- spanish price ---\n" + r.text + "\n--------------------");
  r = await call({ step: "lead", spec: "ip17p~256~good~unlocked~~~~", phone: "512-555-0142", id: "9990001", name: "A B", lang: "es" });
  ok("spanish lock", /revisar los \$/.test(r.text) && !/asegurado|Your price|A real person/.test(r.text), r.text);
  r = await call({ step: "typed", text: "tengo 3 iphone 15 pro 256 buenos desbloqueados\niphone 13", id: "9990001" });
  ok("spanish bulk", /por tus 4 equipos:/.test(r.text) && /¿Qué almacenamiento tiene el iPhone 13\?$/.test(r.text) && /c\/u =/.test(r.text), r.text);
  console.log("--- spanish bulk ---\n" + r.text + "\n--------------------");
  r = await call({ step: "dr", id: "9990001", text: "18 pro max" });
  ok("a bare model name after a Spanish list stays Spanish", /¿Cuánto almacenamiento tiene\?/.test(r.text), r.text);
  r = await call({ step: "dr", id: "9990055", text: "18 pro max" });
  ok("a bare model name from a new contact is English", /How much storage does it have\?/.test(r.text), r.text);
  // Spanish is remembered once chosen or plainly written.
  await call({ step: "line", cat: "iphone", lang: "es", id: "9990090" });
  r = await call({ step: "dr", id: "9990090", text: "18 pro max" });
  ok("Español chosen → remembered for a bare model name", /¿Cuánto almacenamiento tiene\?/.test(r.text), r.text);
  r = await call({ step: "dr", id: "9990090", text: "iphone 17 pro 256 good unlocked" });
  ok("…until one English word", /I can offer \$/.test(r.text), r.text);
  r = await call({ step: "dr", id: "9990090", text: "18 pro max" });
  ok("…and English is then what's remembered", /How much storage does it have\?/.test(r.text), r.text);
  await call({ step: "dr", id: "9990091", text: "hola quiero vender mi telefono" });
  r = await call({ step: "dr", id: "9990091", text: "18 pro max" });
  ok("plainly Spanish message → remembered", /¿Cuánto almacenamiento tiene\?/.test(r.text), r.text);
  await call({ step: "line", cat: "iphone", lang: "en", id: "9990091" });
  r = await call({ step: "dr", id: "9990091", text: "18 pro max" });
  ok("English button clears it", /How much storage does it have\?/.test(r.text), r.text);
  r = await call({ step: "line", cat: "iphone" });
  ok("model list offers Español", r.qrs.some((q) => q.caption === "Español" && q.payload.lang === "es" && q.payload.step === "line") && /Which iPhone do you have\?/.test(r.text) && r.qrs.length <= 13, r.qrs.map((q) => q.caption).join("|"));
  r = await call({ step: "line", cat: "iphone", lang: "es" });
  ok("Español tapped → Spanish list with a way back", /¿Qué iPhone tienes\?/.test(r.text) && r.qrs.some((q) => q.caption === "English" && q.payload.lang === "en") && r.qrs.filter((q) => q.caption !== "English").every((q) => q.payload.lang === "es"), r.qrs.map((q) => q.caption + ":" + q.payload.lang).join("|"));
  r = await call({ step: "line", cat: "iphone", lang: "en" });
  ok("English tapped → English list", /Which iPhone do you have\?/.test(r.text) && r.qrs.filter((q) => q.caption !== "Español").every((q) => !q.payload.lang), r.text);
  r = await call({ step: "dr", id: "9990001", text: "hola quiero vender mi telefono" });
  ok("plainly Spanish message → Spanish", r.qrs.length === 0 || r.qrs.every((q) => q.payload.lang === "es"), r.text);
  r = await call({ step: "dr", id: "9990001", text: "do you have a store I can visit" });
  r = await call({ step: "dr", id: "9990001", text: "menu" });
  ok("English again after an English message", /to see its value/.test(r.text), r.text);
  // English after Spanish: one English word is enough to switch back.
  for (const [es, en, want] of [
    ["vender", "iphone 17 pro 256 good unlocked", /I can offer \$/],
    ["vender", "sell", /to see its value/],
    ["hola quiero vender", "yes", /./],
    ["vender", "start over", /to see its value/],
  ] as [string, string, RegExp][]) {
    await call({ step: "dr", id: "9990077", text: es });
    r = await call({ step: "dr", id: "9990077", text: en });
    ok(`English "${en}" after Spanish → English`, want.test(r.text) && !/Te puedo ofrecer|Listo, \d+ equipos/.test(r.text) && r.qrs.every((q) => !q.payload.lang), r.text);
  }
  r = await call({ step: "dr", id: "9990078", text: "Do you take Apple Watches" });
  ok("plain English never turns Spanish", r.qrs.every((q) => !q.payload.lang), r.text);
  r = await call({ step: "dr", id: "9990078", text: "how much for a new iphone, sealed" });
  ok("'new'/'sealed' in English stay English", r.qrs.every((q) => !q.payload.lang), r.text);

  r = await call({ step: "line", cat: "iphone" });
  ok("English untouched", /Which iPhone do you have\?/.test(r.text) && r.qrs.filter((q) => q.caption !== "Español").every((q) => !q.payload.lang), r.text);

  // ---- the offer ends with "questions, or proceed" ----
  r = await call({ step: "typed", text: "iphone 17 256 good att", id: "9990101" });
  ok("offer has a Proceed button and still takes a typed reply", /^I can offer \$[\d,]+ for your [^?]+\.\n\nThat's an automated estimate\. I'll double check it myself and it can go up or down a little\.\n\nTap Proceed to move forward\.$/.test(r.text) && r.hook?.payload.step === "lead" && r.qrs.some((q) => q.caption === "Proceed" && q.payload.step === "proceed"), r.text);
  const leadSpec = String(r.hook?.payload.spec || "");
  const tap = r.qrs.find((q) => q.caption === "Proceed")!;
  r = await call(tap.payload as Record<string, unknown>);
  ok("Proceed tapped → asks for the number, same offer", /best number to text you/.test(r.text) && r.hook?.payload.step === "lead" && r.hook?.payload.spec === leadSpec, r.text);
  r = await call({ step: "lead", spec: leadSpec, phone: "Proceed", id: "9990101" });
  ok("the same Proceed tap arriving again as text says nothing", !r.text && !r.qrs.length, r.text);
  // A tap that arrives only as text still does what the button does.
  r = await call({ step: "typed", text: "iphone 16 128 good att", id: "9990102" });
  const spec2 = String(r.hook?.payload.spec || "");
  r = await call({ step: "lead", spec: spec2, phone: "Proceed", id: "9990102" });
  ok("Proceed arriving only as text → asks for the number", /best number to text you/.test(r.text) && r.hook?.payload.spec === spec2, r.text);
  for (const [w, re] of [["iPhone", /Which iPhone do you have\?/], ["Samsung Galaxy", /Which Galaxy do you have\?/], ["Game console", /Which console do you have\?/], ["Pick my iPad", /Which iPad do you have\?/]] as [string, RegExp][]) {
    r = await call({ step: "lead", spec: spec2, phone: w, id: "9990102" });
    ok(`"${w}" tapped while an offer waits → the model list, not the AI`, re.test(r.text) && r.qrs.length > 2, r.text);
    r = await call({ step: "ai", text: w, id: "9990103" });
    ok(`"${w}" tapped while the AI listens → the model list`, re.test(r.text), r.text);
    r = await call({ step: "typed", text: w, id: "9990103" });
    ok(`"${w}" tapped while a typed device is awaited → the model list`, re.test(r.text), r.text);
    r = await call({ step: "dr", text: w, id: "9990104" });
    ok(`"${w}" reaching Default Reply → the model list`, re.test(r.text), r.text);
  }
  for (const w of ["Full menu", "Start over", "Get instant quote"]) {
    r = await call({ step: "lead", spec: "ip15~128~good~att~~~~", phone: w, id: "9990105" });
    ok(`"${w}" as text at an offer → the menu`, /to see its value/.test(r.text) || (!r.text && w === "Start over"), r.text);
  }
  for (const w of ["menu", "Menu", "sell", "main menu", "new quote"]) {
    r = await call({ step: "lead", spec: leadSpec, phone: w, id: "9990101" });
    ok(`"${w}" at the offer → the menu, not the AI`, /to see its value/.test(r.text) && r.qrs.some((q) => q.payload.step === "line"), r.text);
  }
  r = await call({ step: "lead", spec: leadSpec, phone: "iphone 15 pro 256 good unlocked", id: "9990101" });
  ok("a new device at the offer → a new quote", /I can offer \$/.test(r.text) && /iPhone 15 Pro/.test(r.text), r.text);
  r = await call({ step: "lead", spec: leadSpec, phone: "yes", id: "9990101" });
  ok("'yes' → asks for the number, offer kept", /best number to text you/.test(r.text) && r.hook?.payload.step === "lead" && r.hook?.payload.spec === leadSpec, r.text);
  r = await call({ step: "lead", spec: leadSpec, phone: "why?", id: "9990101" });
  ok("a question is answered and the offer stays on the table", r.hook?.payload.step === "lead" && r.hook?.payload.spec === leadSpec && !/didn't catch/.test(r.text), r.text);
  r = await call({ step: "lead", spec: leadSpec, phone: "is that your best price", id: "9990101" });
  ok("a price question keeps the offer too (no menu buttons)", r.hook?.payload.step === "lead" && r.qrs.length === 0, r.text);
  r = await call({ step: "lead", spec: leadSpec, phone: "512-555-0142", id: "9990101", name: "A B" });
  ok("then the number locks it, with a cheer, no shipping label", /Got it\. I'll text you shortly to go over the \$[\d,]+/.test(r.text) && /quick meetup, cash on the spot/.test(r.text) && !/locked/.test(r.text) && !/fedex|label/i.test(r.text), r.text);
  r = await call({ step: "typed", text: "iphone 17 256 bueno att", id: "9990101", lang: "es" });
  ok("Spanish offer: Continuar", /Toca Continuar para seguir\./.test(r.text) && r.qrs.some((q) => q.caption === "Continuar" && q.payload.step === "proceed"), r.text);
  r = await call({ step: "lead", spec: leadSpec, phone: "512-555-0142", id: "9990101", name: "A B", lang: "es" });
  ok("Spanish lock cheers too, no label", /Listo\. Te escribo en un rato para revisar los \$/.test(r.text) && !/fedex|etiqueta/i.test(r.text), r.text);

  // ---- a real Spanish seller's messages (each must read as Spanish) ----
  {
    const { looksSpanish: LS, looksEnglish: LE } = await import("../app/lib/manychat-es");
    for (const m of ["Tengo una traelal de comida y ahi los w encontrado", "2 iPhone y un Samsung", "Tienen el password no tengo acceso", "Estan en perfectas condition", "Me parece que los iPhone son 14"])
      ok(`Spanish: "${m}"`, LS(m) && !LE(m), m);
    for (const m of ["Do you take Apple Watches", "i have 2 iphone and a samsung", "how much for iphone 14 pro", "is that your best price", "no thank you", "iPhone", "18 pro max", "Pro", "256GB", "El Paso", "y", "menu"])
      ok(`not Spanish: "${m}"`, !LS(m), m);
  }
  await call({ step: "dr", id: "9990201", text: "Me parece que los iPhone son 14" });
  r = await call({ step: "dr", id: "9990201", text: "menu" });
  ok("Spanish seller asking for the menu → Spanish buttons that stay Spanish", r.qrs.length > 3 && r.qrs.every((q) => q.payload.lang === "es") && r.qrs.some((q) => q.caption === "Varios equipos"), r.qrs.map((q) => q.caption).join("|"));

  // ---- carrier "Not sure" → the IMEI is asked for ----
  r = await call({ step: "price", model: "ip14p", storage: "256", condition: "mint", carrier: "unknown" });
  ok("Not sure carrier: offer says the IMEI is needed", /Send the IMEI \(dial \*#06#\) and I'll check\./.test(r.text) && /I can offer \$/.test(r.text), r.text);
  const unk = String(r.hook?.payload.spec || "");
  r = await call({ step: "price", model: "ip14p", storage: "256", condition: "mint", carrier: "att" });
  ok("known carrier: no IMEI line", !/IMEI/.test(r.text), r.text);
  r = await call({ step: "lead", spec: unk, phone: "356938035643809", id: "9990301" });
  ok("an IMEI at the offer is not taken as a phone number", /Got the IMEI/.test(r.text) && r.hook?.payload.imei === "356938035643809" && r.hook?.payload.step === "lead", r.text);
  r = await call({ step: "lead", spec: unk, phone: "512-555-0142", id: "9990301", name: "A B", imei: "356938035643809" });
  ok("number after the IMEI locks, no second IMEI ask", /go over the \$[\d,]+ and set up/.test(r.text) && !/IMEI/.test(r.text), r.text);
  r = await call({ step: "lead", spec: unk, phone: "512-555-0143", id: "9990302", name: "A B" });
  ok("Not sure carrier, no IMEI yet: lock asks for it", /Send your IMEI \(dial \*#06#\)/.test(r.text) && r.text.length < 230, r.text);
  r = await call({ step: "cat" });
  ok("welcome is short", r.text.length < 260, String(r.text.length));

  // ---- the offer's own model named again is not a new quote ----
  r = await call({ step: "lead", spec: "ip18pm~256~sealed~other~~~~", phone: "I did the 18 pro max", id: "9990401" });
  ok("naming the quoted device again keeps the offer", r.hook?.payload.step === "lead" && r.hook?.payload.spec === "ip18pm~256~sealed~other~~~~" && !/How much storage/.test(r.text), r.text);
  r = await call({ step: "lead", spec: "ip18pm~256~sealed~other~~~~", phone: "too low", id: "9990401" });
  ok("'too low' keeps the offer on the table", r.hook?.payload.step === "lead" && r.hook?.payload.spec === "ip18pm~256~sealed~other~~~~", r.text);
  r = await call({ step: "lead", spec: "ip18pm~256~sealed~other~~~~", phone: "iphone 17 pro 256 good unlocked", id: "9990401" });
  ok("a different device at the offer is still a new quote", /I can offer \$/.test(r.text) && /iPhone 17 Pro/.test(r.text), r.text);

  // ---- a real seller's chat, 2026-12-07 (he had a $870 quote from the owner) ----
  r = await call({ step: "lead", spec: "ip18pm~256~sealed~verizon~~~~", offer: "800", phone: "You told me 870 on the 30th of November was it not good for 14days then", id: "9990501" });
  ok("digits in a sentence are not a phone number: nothing is locked", !/locked/i.test(r.text) && r.hook?.payload.step === "lead", r.text);
  ok("a price they say we gave is honored, not denied", /If we quoted you \$870 in the last 14 days, it stands/.test(r.text) && !/no record/i.test(r.text), r.text);
  r = await call({ step: "dr", id: "9990502", text: "I want 870 like you said on the 30th" });
  ok("the same through Default Reply", /quoted you \$870/.test(r.text), r.text);
  r = await call({ step: "lead", spec: "ip18pm~256~sealed~verizon~~~~", offer: "800", phone: "Oscar Fabela \n210-633-7201", id: "9990503", name: "O F" });
  ok("name + number on two lines locks", /go over the \$[\d,]+ and set up/.test(r.text), r.text);
  r = await call({ step: "lead", spec: "ip18pm~256~sealed~verizon~~~~", offer: "800", phone: "(512) 555-0142", id: "9990504", name: "O F" });
  ok("(512) 555-0142 locks", /go over the \$[\d,]+ and set up/.test(r.text), r.text);
  r = await call({ step: "dr", id: "9990505", text: "18 pro max 256 gb burgundy - closed - Verizon" });
  ok("'closed' is sealed: straight to the price", /I can offer \$/.test(r.text) && /Sealed \/ New · Verizon/.test(r.text), r.text);
  r = await call({ step: "dr", id: "9990506", text: "Hey boss sorry could not find out chat !!! \n\nI got 2 18 pro max burgundy Verizon closed" });
  ok("greeting line + a lot line is still a quote", /^Got it, 2 devices:/.test(r.text) && /\n\nWhat storage are they\?$/.test(r.text) && (r.text.match(/\?/g) || []).length === 1 && !/These prices/.test(r.text), r.text);
  const lotItems = String(r.hook?.payload.items || "");
  r = await call({ step: "lead", items: lotItems, phone: "256GB", id: "9990506" });
  ok("typing the missing storage prices the lot", /^I can offer \$[\d,]+ for your 2 devices:/.test(r.text) && /each/.test(r.text), r.text);
  r = await call({ step: "dr", id: "9990507", text: "I have two 18 pro max sealed never open or activated" });
  ok("'never open or activated' is sealed", /2× iPhone 18 Pro Max \(Sealed \/ New\)/.test(r.text), r.text);

  // ---- two models run together on one line ----
  {
    const { parseTyped: PT } = await import("../app/lib/manychat-parse");
    let p = PT("I Have   18 pro max 2 17 pro max  Verizon financed");
    ok("two models on one line: both are read", p.length === 2 && p[0].model === "ip18pm" && p[0].qty === 1 && p[1].model === "ip17pm" && p[1].qty === 2 && p[1].carrier === "verizon", JSON.stringify(p));
    p = PT("iphone 15 pro max 256 good unlocked iphone 14 128 fair att");
    ok("two full devices on one line", p.length === 2 && p[0].storage === "256" && p[0].carrier === "unlocked" && p[1].storage === "128" && p[1].condition === "fair" && p[1].carrier === "att", JSON.stringify(p));
    for (const one of ["iPhone 15 Pro 256 good unlocked", "samsung galaxy s24 ultra 512 good unlocked", "iphone 13 pro max 256 with iphone box", "13 64 good", "ipad pro 11 256 wifi", "I got 2 18 pro max burgundy Verizon closed", "3x iPhone 14 128 good att"])
      ok(`still one device: "${one}"`, PT(one).length === 1, JSON.stringify(PT(one)));
  }
  r = await call({ step: "dr", id: "9990601", text: "I Have   18 pro max 2 17 pro max  Verizon financed" });
  ok("two models on one line → a lot of 3", / 3 devices:/.test(r.text) && /iPhone 18 Pro Max/.test(r.text) && /2× iPhone 17 Pro Max/.test(r.text), r.text);

  // ---- the Default Reply body with the text JSON-encoded (line breaks survive) ----
  r = await call(null, '{"text":"210-633-7201 \\nI\u2019m\\nIn Leander","ctx":"","psid":"9990701","step":"typed"}');
  ok("encoded multi-line text arrives whole", /Thanks\. A real person will text you an offer soon\./.test(r.text), r.text);
  r = await call(null, '{"text":zztest1,"ctx":"","psid":"9990702"}');
  ok("bare (unquoted) text is still read", /Test 1: now send one message/.test(r.text), r.text);
  r = await call({ step: "zzecho", v: "1", text: "a\nb", id: "9990702" });
  ok("the line-break test echoes what arrived", r.text === 'Test 1 received: "a\\nb"', r.text);

  // ---- a typed answer to the question the menu is waiting on (a real chat, 2026-12-07) ----
  r = await call({ step: "dr", id: "9990801", text: "Tengo un 17 promax" });
  ok("'tengo un 17 promax' → asks the storage, in Spanish", /iPhone 17 Pro Max\. ¿Cuánto almacenamiento tiene\?/.test(r.text) && r.qrs.every((q) => q.caption === "Empezar de nuevo" || q.payload.id === "9990801"), r.text);
  r = await call({ step: "dr", id: "9990801", text: "No se" });
  ok("'no se' at the storage question: help + the same buttons, the phone is not forgotten", /Capacidad/.test(r.text) && /¿Cuánto almacenamiento tiene\?/.test(r.text) && r.qrs.length > 2 && !/Qué teléfono/.test(r.text), r.text);
  r = await call({ step: "dr", id: "9990801", text: "256" });
  ok("typing the storage moves to the next question", /¿En qué condición está\?/.test(r.text) && r.qrs.some((q) => q.payload.storage === "256"), r.text);
  r = await call({ step: "dr", id: "9990801", text: "buena" });
  ok("typing the condition moves on to the carrier", /¿Está bloqueado a una compañía\?/.test(r.text), r.text);
  r = await call({ step: "dr", id: "9990801", text: "no se" });
  ok("'no se' at the carrier question = Not sure → the price, with the IMEI line", /\$[\d,]+/.test(r.text) && /IMEI/.test(r.text), r.text);
  r = await call({ step: "dr", id: "9990802", text: "18 pro max" });
  r = await call({ step: "dr", id: "9990802", text: "256GB" });
  r = await call({ step: "dr", id: "9990802", text: "Closed" });
  ok("'Closed' typed at the condition question is sealed", /Is it locked to a carrier\?/.test(r.text) && r.qrs.some((q) => q.payload.condition === "sealed"), r.text);
  r = await call({ step: "dr", id: "9990802", text: "Verizon" });
  ok("'Verizon' typed at the carrier question gives the price", /I can offer \$/.test(r.text) && /Sealed \/ New · Verizon/.test(r.text), r.text);
  r = await call({ step: "dr", id: "9990802", text: "Verizon" });
  ok("after the price nothing is waiting any more", !/I can offer \$/.test(r.text), r.text);
  // a tap carries the contact, so the next question is remembered as well
  r = await call({ step: "dr", id: "9990803", text: "iphone 15 pro" });
  const tapped = r.qrs.find((q) => q.payload.storage === "256")!;
  r = await call(tapped.payload);
  ok("a tapped answer keeps the contact on the next buttons", /What condition is it in\?/.test(r.text) && r.qrs.some((q) => q.payload.id === "9990803"), r.text);
  r = await call({ step: "dr", id: "9990803", text: "good" });
  ok("then a typed answer continues from the tap", /Is it locked to a carrier\?/.test(r.text) && r.qrs.some((q) => q.payload.condition === "good" && q.payload.storage === "256"), r.text);

  // ---- a second model named while the first is being asked about (a real chat, 2026-12-08) ----
  r = await call({ step: "dr", id: "9990901", text: "17 pro  max" });
  ok("'17 pro max' → storage question", /iPhone 17 Pro Max\. How much storage/.test(r.text), r.text);
  r = await call({ step: "dr", id: "9990901", text: "15 pro max" });
  ok("then '15 pro max' → asks whether it's both", r.text === "Do you have both, the iPhone 17 Pro Max and the iPhone 15 Pro Max?" && r.qrs.map((q) => q.caption).join("|") === "Both|Only 15 Pro Max|Only 17 Pro Max|Start over", r.text + " " + r.qrs.map((q) => q.caption).join("|"));
  const bothQ = r.qrs;
  r = await call(bothQ[0].payload);
  ok("Both → a lot of two that says how to finish", /^Got it, 2 devices:/.test(r.text) && /iPhone 17 Pro Max/.test(r.text) && /iPhone 15 Pro Max/.test(r.text) && /\n\nWhat storage are they\?$/.test(r.text), r.text);
  r = await call(bothQ[1].payload);
  ok("Only 15 Pro Max → its storage question", /How much storage does it have\?/.test(r.text) && r.qrs.some((q) => q.payload.model === "ip15pm"), r.text);
  r = await call({ step: "dr", id: "9990901", text: "256" });
  ok("then '256' answers for the 15 Pro Max", /What condition is it in\?/.test(r.text) && r.qrs.some((q) => q.payload.model === "ip15pm" && q.payload.storage === "256"), r.text);
  // ---- not sure what they have → the IMEI is asked for ----
  r = await call({ step: "dr", id: "9990902", text: "not sure what model it is" });
  ok("not sure of the model → asks for the IMEI", /Dial \*#06# on the phone and send us the IMEI/.test(r.text) && r.hook?.payload.step === "ai", r.text);
  r = await call({ step: "dr", id: "9990903", text: "No se que iphone tengo" });
  ok("the same in Spanish", /Marca \*#06# en el teléfono y envíanos el IMEI/.test(r.text), r.text);
  r = await call({ step: "dr", id: "9990904", text: "13 pro" });
  r = await call({ step: "dr", id: "9990904", text: "not sure" });
  ok("not sure at the storage question mentions the IMEI too", /Capacity/.test(r.text) && /send us the IMEI/.test(r.text) && r.qrs.length > 2, r.text);

  // ---- an IMEI typed into the chat is looked up and the menu carries on ----
  {
    const G = globalThis as { __tccImeiLookup?: unknown };
    const seenImeis: string[] = [];
    G.__tccImeiLookup = async (imei: string) => {
      seenImeis.push(imei);
      if (imei === "356938035643809") return { ok: true, imei, model: "iPhone 15 Pro Max 256GB Natural Titanium", capacity: "256GB", carrier: "AT&T", simLock: "Locked", fmiOn: true, blacklisted: false, cost: 0.14, ownerNote: `IMEI: ${imei} → iPhone 15 Pro Max · ⚠️ Find My ON` };
      if (imei === "490154203237518") return { ok: true, imei, model: "Nokia 3310", fmiOn: false, blacklisted: false, cost: 0.02, ownerNote: `IMEI: ${imei} → Nokia 3310` };
      return { ok: false, imei, fmiOn: false, blacklisted: false, cost: 0, ownerNote: "" };
    };
    r = await call({ step: "dr", id: "9991001", text: "35 693803 564380 9" });
    ok("IMEI → names the model and storage, asks the condition", /^Got it: iPhone 15 Pro Max 256GB\.\n\nWhat condition is it in\?/.test(r.text) && r.qrs.some((q) => q.payload.model === "ip15pm" && q.payload.storage === "256"), r.text);
    ok("nothing about locks or Find My reaches the seller", !/find my|lock|blacklist|at&t/i.test(r.text), r.text);
    r = await call({ step: "dr", id: "9991001", text: "good" });
    r = await call({ step: "dr", id: "9991001", text: "unlocked" });
    ok("then typed answers reach the price", /I can offer \$/.test(r.text) && /iPhone 15 Pro Max \(256GB · Good · Unlocked\)/.test(r.text), r.text);
    r = await call({ step: "dr", id: "9991002", text: "356938035643808" });
    ok("a mistyped IMEI is asked for again, no lookup", /looks off by a digit/.test(r.text) && !seenImeis.includes("356938035643808"), r.text);
    r = await call({ step: "dr", id: "9991003", text: "imei 490154203237518" });
    ok("a device off the menu goes on to the AI, no crash", !/Got it:/.test(r.text) && r.text.length > 0, r.text);
    r = await call({ step: "ai", id: "9991004", text: "356938035643809" });
    ok("the same after the bot asked for the IMEI", /^Got it: iPhone 15 Pro Max 256GB\./.test(r.text), r.text);
    delete G.__tccImeiLookup;
  }

  // ---- an IMEI written with spaces, the way the phone shows it ----
  r = await call({ step: "lead", spec: "ip14p~256~mint~unknown~~~~", phone: "35 655262 134883 8", id: "9991101" });
  ok("a spaced IMEI at the offer is taken as the IMEI", /Got the IMEI/.test(r.text) && r.hook?.payload.imei === "356552621348838", r.text);
  {
    const G = globalThis as { __tccImeiLookup?: unknown };
    G.__tccImeiLookup = async (imei: string) => ({ ok: true, imei, model: "iPhone 16 128GB Black", capacity: "128GB", fmiOn: false, blacklisted: false, cost: 0.14, ownerNote: "" });
    r = await call({ step: "dr", id: "9991102", text: "35 655262 134883 8" });
    ok("a spaced IMEI in the chat is looked up", /^Got it: iPhone 16 128GB\./.test(r.text), r.text);
    delete G.__tccImeiLookup;
  }

  // ---- the owner's own IMEI test, 2026-12-08: slow lookup, repeats, words around it ----
  {
    const G = globalThis as { __tccImeiLookup?: unknown };
    let calls = 0;
    // Names the device after 150 ms, then "runs" the slow lock calls.
    G.__tccImeiLookup = async (imei: string, onId?: (m: string) => void) => {
      calls++;
      await new Promise((res) => setTimeout(res, 150));
      onId?.("Iphone Duo,naus,256gb,swht");
      await new Promise((res) => setTimeout(res, 400));
      return { ok: true, imei, model: "Iphone Duo,naus,256gb,swht", fmiOn: false, blacklisted: false, cost: 0.14, ownerNote: `IMEI: ${imei} → IPHONE DUO,NAUS,256GB,SWHT · Find My off` };
    };
    r = await call({ step: "dr", id: "9991201", text: "Here’s the imei 35 207811 234567 3" });
    ok("IMEI with words around it is read, and answered at the first call", /^Got it: iPhone Duo 256GB\./.test(r.text), r.text);
    r = await call({ step: "dr", id: "9991201", text: "35 207811 234567 3 look it up" });
    ok("the same IMEI again is answered from memory, no second lookup", /^Got it: iPhone Duo 256GB\./.test(r.text) && calls === 1, `${calls} ${r.text}`);
    // A lookup slower than the bot can wait.
    G.__tccImeiLookup = async (imei: string, onId?: (m: string) => void) => {
      await new Promise((res) => setTimeout(res, 6200));
      onId?.("IPHONE 15 PRO MAX,NAUS,256GB,NAT");
      return { ok: true, imei, model: "IPHONE 15 PRO MAX,NAUS,256GB,NAT", fmiOn: false, blacklisted: false, cost: 0.14, ownerNote: "" };
    };
    r = await call({ step: "dr", id: "9991202", text: "353918051234561" });
    ok("a slow lookup says it is looking, with a button", r.text === "Looking up that IMEI. One moment." && r.qrs[0]?.caption === "Show the result" && r.qrs[0]?.payload.step === "imei_wait", r.text);
    const waitBtn = r.qrs[0].payload;
    await new Promise((res) => setTimeout(res, 1200));
    r = await call(waitBtn);
    ok("Show the result → the model, once the lookup lands", /^Got it: iPhone 15 Pro Max 256GB\./.test(r.text), r.text);
    delete G.__tccImeiLookup;
  }

  // ---- unsure words anywhere → the IMEI (or serial) is asked for ----
  for (const m of ["idk what device I have", "I have an iphone but I don't know which one", "honestly not sure what model it is", "no tengo idea cual es", "idk", "dunno the storage", "I got a phone from my cousin and I can't tell what model"]) {
    r = await call({ step: "dr", id: "99913" + String(m.length).padStart(2, "0"), text: m });
    ok(`asks for the IMEI: "${m}"`, /(send us the IMEI|envíanos el IMEI)/.test(r.text) && /(serial number|número de serie)/.test(r.text), r.text);
  }
  for (const m of ["not sure if I want to sell it yet", "idk if that price is worth it to me honestly", "iphone 15 pro 256 good unlocked"]) {
    r = await call({ step: "dr", id: "99914" + String(m.length).padStart(2, "0"), text: m });
    ok(`does not ask for the IMEI: "${m}"`, !/send us the IMEI/.test(r.text), r.text);
  }
  r = await call({ step: "dr", id: "9991501", text: "iphone 14" });
  r = await call({ step: "dr", id: "9991501", text: "actually idk which model it is" });
  ok("unsure of the model while a question waits → the IMEI, not that step's help", /send us the IMEI/.test(r.text) && r.hook?.payload.step === "ai", r.text);
  r = await call({ step: "dr", id: "9991502", text: "iphone 14" });
  r = await call({ step: "dr", id: "9991502", text: "idk" });
  ok("plain 'idk' at the storage question still gets that step's help + buttons", /Capacity/.test(r.text) && r.qrs.length > 2, r.text);

  // the request exactly as the page's Default Reply block sends it
  process.env.MSGR_BOT_SECRET = "local-bot";
  const drReq = (raw: string, qs: string) => POST(new NextRequest(`https://topcashcellular.com/api/manychat/flow?${qs}`, {
    method: "POST", headers: { "content-type": "application/json", host: "topcashcellular.com" }, body: raw,
  }));
  let res = await drReq('{"text":"{do you buy ipads}","ctx":"{ai_ctx}","psid":"{5556667}"}', "s=local-bot&step=dr");
  let j = await res.json();
  ok("default reply's own request shape is accepted", res.status === 200 && (j.content.messages?.[0]?.text || "").length > 5 && !j.content.external_message_callback, JSON.stringify(j).slice(0, 200));
  res = await drReq('{"text":"x","psid":"5556667"}', "s=wrong&step=dr");
  ok("wrong ?s= is refused", res.status === 401);
  res = await drReq('{"text":"he said "cash today" is that right","ctx":"","psid":"5556668"}', "s=local-bot&step=dr");
  j = await res.json();
  ok("a quote mark in the message does not lose it", (j.content.messages?.[0]?.text || "").length > 5 && !/to see its value/.test(j.content.messages?.[0]?.text || ""), JSON.stringify(j).slice(0, 200));

  // ---- the carrier question asks about the LOCK; a locked pick shows the unlocked price (2026-12-11) ----
  // A paid-off iPhone 16 128GB like new was tapped as a carrier and offered $145; the owner paid $250.
  r = await call({ step: "carrier", model: "ip16", storage: "128", condition: "mint" });
  ok("carrier question asks whether it is locked", /^(?:.*\n)*Is it locked to a carrier\?$/m.test(r.text) && !/Which carrier is it on/.test(r.text), r.text);
  const unl16 = await call({ step: "price", model: "ip16", storage: "128", condition: "mint", carrier: "unlocked" });
  const unlAmt = (unl16.text.match(/I can offer (\$[\d,]+)/) || [])[1] || "?";
  ok("unlocked pick: no unlocked line, no extra button", !/if it's unlocked/.test(unl16.text) && !unl16.qrs.some((q) => q.caption === "It's unlocked"), unl16.text);
  for (const carrier of ["att", "verizon", "unknown"]) {
    r = await call({ step: "price", model: "ip16", storage: "128", condition: "mint", carrier });
    const btn = r.qrs.find((q) => q.caption === "It's unlocked");
    ok(`${carrier} pick: offer shows the unlocked price`, r.text.includes(`, or ${unlAmt} if it's unlocked.`) && r.qrs.some((q) => q.caption === "It's unlocked"), r.text);
    ok(`${carrier} pick: It's unlocked button re-prices as unlocked`, !!btn && btn.payload.carrier === "unlocked" && btn.payload.step === "price" && btn.payload.model === "ip16" && btn.payload.storage === "128" && btn.payload.condition === "mint", JSON.stringify(r.qrs.map((q) => q.caption)));
    ok(`${carrier} pick: Proceed stays first, Start over last`, r.qrs[0]?.caption === "Proceed" && r.qrs[r.qrs.length - 1]?.caption === "Start over", JSON.stringify(r.qrs.map((q) => q.caption)));
    if (btn) {
      const r2 = await call(btn.payload);
      ok(`${carrier} pick → tap It's unlocked: the unlocked offer`, r2.text.includes(`I can offer ${unlAmt} for your`) && !/if it's unlocked/.test(r2.text), r2.text);
    }
  }
  r = await call({ step: "price", model: "ip16", storage: "128", condition: "mint", carrier: "tmobile" });
  ok("T-Mobile pick: no unlocked line", !/if it's unlocked/.test(r.text) && !r.qrs.some((q) => q.caption === "It's unlocked"), r.text);
  r = await call({ step: "price", model: "ip16", storage: "128", condition: "mint", carrier: "other" });
  ok("prepaid pick: no unlocked line", !/if it's unlocked/.test(r.text), r.text);
  r = await call({ step: "price", model: "ps5", condition: "good", opt: "disc" });
  ok("a console has no unlocked line", !/if it's unlocked/.test(r.text) && !r.qrs.some((q) => q.caption === "It's unlocked"), r.text);
  // the caption typed (or arriving as text) at the offer re-prices the same phone
  r = await call({ step: "lead", id: "9990901", spec: "ip16~128~mint~att~~~~", offer: 145, phone: "It's unlocked" });
  ok("typed It's unlocked at the offer → the unlocked offer", r.text.includes(`I can offer ${unlAmt} for your`) && /iPhone 16/.test(r.text), r.text);
  r = await call({ step: "lead", id: "9990902", spec: "ip16~128~mint~att~~~~", offer: 145, phone: "está desbloqueado", lang: "es" });
  ok("typed 'está desbloqueado' → the unlocked offer, in Spanish", r.text.includes(`Te puedo ofrecer ${unlAmt} por tu`), r.text);
  // Spanish
  r = await call({ step: "price", model: "ip16", storage: "128", condition: "mint", carrier: "att", lang: "es" });
  ok("Spanish: unlocked line and button translated", r.text.includes(`, o ${unlAmt} si está desbloqueado.`) && r.qrs.some((q) => q.caption === "Está desbloqueado" && q.payload.carrier === "unlocked"), r.text + JSON.stringify(r.qrs.map((q) => q.caption)));
  r = await call({ step: "carrier", model: "ip16", storage: "128", condition: "mint", lang: "es" });
  ok("Spanish: the lock question", /^¿Está bloqueado a una compañía\?$/.test(r.text), r.text);

  // ---- real ManyChat chats that went wrong (read 2026-12-15) ----
  // "No crack at all" was priced Broken / Cracked; the seller blocked the page.
  eq("'no crack at all' is not damage", P("iPhone 16 Pro Max 256 no crack at all unlocked").condition, undefined);
  eq("'no cracks or scratches, perfect' is mint", P("iPhone 15 Pro 128 perfect condition no scratches or dings").condition, "mint");
  eq("'sin rayones' is not damage", P("iPhone 15 128 sin rayones").condition, undefined);
  eq("a real crack still is", P("iPhone 15 128 screen is cracked").condition, "broken");
  r = await call({ step: "dr", id: "7771501", text: "16 pro max gold 256gb" });
  r = await call({ step: "dr", id: "7771501", text: "No crack at all" });
  ok("'No crack at all' at the condition question → Good, then the carrier", /Is it locked to a carrier\?/.test(r.text) && r.qrs.some((q) => q.payload.condition === "good"), r.text);
  r = await call({ step: "dr", id: "7771502", text: "iPhone 17 pro max 256" });
  r = await call({ step: "dr", id: "7771502", text: "It's clean." });
  ok("'It's clean.' at the condition question → Good", r.qrs.some((q) => q.payload.condition === "good"), r.text);
  // "15 Prax" was read as a plain iPhone 15 and offered $195 (owner paid $325).
  eq("'15 Prax' is the Pro Max", P("Iphone 15 Prax 256 gb").model, "ip15pm");
  eq("'14 promas' is the Pro Max", P("14 promas 128").model, "ip14pm");
  // An Apple Watch "Series 12" was quoted as an iPhone 12.
  eq("a watch is never an iPhone", P("I have a serious 12 apple watch with wifi/cellular it's a 46mm").model, undefined);
  eq("'Series 12' alone is not an iPhone 12", P("It's a Series 12.").model, undefined);
  // "I phone" with a space, and "phone 18" with the i left off.
  eq("'I phone 11'", P("I phone 11 64").model, "ip11");
  eq("'phone 18 pro max'", P("un phone 18 pro max").model, "ip18pm");
  // The carrier question answered in words.
  eq("'not locked and paid off' is unlocked", P("iPhone 11 no it's not locked and paid off").carrier, "unlocked");
  // "Do you have both?" answered by typing: asked four times in a row before.
  r = await call({ step: "dr", id: "7771503", text: "iPhone 14" });
  r = await call({ step: "dr", id: "7771503", text: "Actually it's a 16" });
  ok("a second model → both question", /Do you have both, the iPhone 14 and the iPhone 16\?/.test(r.text), r.text);
  r = await call({ step: "dr", id: "7771503", text: "No, just the iPhone 16." });
  ok("'No, just the iPhone 16.' → the 16's storage", /How much storage/.test(r.text) && r.qrs.some((q) => q.payload.model === "ip16"), r.text);
  r = await call({ step: "dr", id: "7771504", text: "iPhone 14" });
  r = await call({ step: "dr", id: "7771504", text: "16" });
  r = await call({ step: "dr", id: "7771504", text: "yes both" });
  ok("'yes both' → a lot of the two", / 2 devices:/.test(r.text) && /iPhone 14/.test(r.text) && /iPhone 16/.test(r.text), r.text);
  // An answer to another question ("Unlocked" when asked the condition) is kept.
  r = await call({ step: "dr", id: "7771505", text: "Iphone 15 Prax 256 gb" });
  r = await call({ step: "dr", id: "7771505", text: "Unlocked" });
  ok("'Unlocked' at the condition question: kept, condition asked again in English", /^Got it\. What condition is it in\?/.test(r.text) && r.qrs.some((q) => q.payload.carrier === "unlocked"), r.text);
  r = await call({ step: "dr", id: "7771505", text: "Very good condition" });
  ok("…then the price for the Pro Max, unlocked", /I can offer \$/.test(r.text) && /iPhone 15 Pro Max \(256GB · Good · Unlocked\)/.test(r.text), r.text);
  // A counter-offer at the number ask is talk, not a bad number.
  r = await call({ step: "lead", spec: "ip15~256~good~unlocked~~~~", phone: "$200?", id: "7771506" });
  ok("'$200?' at the number ask is not 'we didn't catch a phone number'", !/didn't catch a phone number/.test(r.text), r.text);
  // A hand-priced lead is not told its price is locked.
  r = await call({ step: "lead", spec: "ip11~64~fair~unlocked~~~~", phone: "5125550147", id: "7771507" });
  ok("hand-priced lead: no 'your price is locked'", /^Got it\. I'll text you shortly/.test(r.text) && !/price is locked/.test(r.text), r.text);
  // Lots: one device's line fills that device and keeps the rest.
  r = await call({ step: "dr", id: "7771508", text: "13 and 15 pro max" });
  ok("two models → a lot, no 'this one by hand'", /^Got it, 2 devices:/.test(r.text) && !/this one by hand/.test(r.text), r.text);
  r = await call({ step: "dr", id: "7771508", text: "iPhone 13 128GB good unlocked" });
  ok("one line of the lot → priced, the other kept", /^I can offer \$[\d,]+ so far for your 2 devices:/.test(r.text) && /\n• iPhone 15 Pro Max\n\nWhat storage is the iPhone 15 Pro Max\?$/.test(r.text) && !/automated estimate/.test(r.text), r.text);
  r = await call({ step: "dr", id: "7771509", text: "iPhone 15 plus and 15 pro max" });
  r = await call({ step: "dr", id: "7771509", text: "Both are 256GB TMobile" });
  ok("'Both are 256GB TMobile' fills both", (r.text.match(/256GB · T-Mobile/g) || []).length === 2, r.text);
  eq("'both locked to T-Mobile' is both", parseTyped("15 pro max 256 GB and 15 plus 256 GB both locked to T-Mobile").map((i) => i.carrier), ["tmobile", "tmobile"]);
  r = await call({ step: "dr", id: "7771510", text: "2 iPhone 16" });
  r = await call({ step: "dr", id: "7771510", text: "The carrier is Verizon storages I believe 126 condition is like brand new in the box except the box has been opened" });
  ok("a long message listing the specs fills the lot (like new, Verizon)", /2× iPhone 16 \(Like New · Verizon\)/.test(r.text), r.text);
  r = await call({ step: "dr", id: "7771511", text: "2 iPhone 16" });
  r = await call({ step: "dr", id: "7771511", text: "do you guys pay more if it's unlocked or does it not matter to you" });
  ok("a question naming one spec is still a question", !/ devices:/.test(r.text), r.text);


  // ---- Jose Bustos, 2026-12-15: an "iPhone 16" whose IMEI is a Galaxy S23 ----
  // He was sent to an iPhone's Settings and asked for the IMEI he had already sent.
  {
    const G = globalThis as { __tccImeiLookup?: unknown };
    const samsung = (cap?: string, slowMs = 0) => async (imei: string, onId?: (m: string) => void) => {
      await new Promise((res) => setTimeout(res, 100));
      onId?.("Galaxy S23");
      await new Promise((res) => setTimeout(res, slowMs));
      return { ok: true, imei, brand: "SAMSUNG", model: "Galaxy S23", ...(cap ? { capacity: cap } : {}), carrier: "AT&T United States", fmiOn: false, blacklisted: false, cost: 0.12, ownerNote: `IMEI: ${imei} → Galaxy S23${cap ? ` · ${cap}` : ""} · AT&T United States · blacklist clean` };
    };
    // The storage arrives after the bot has answered (slower than its wait).
    G.__tccImeiLookup = samsung("256 GB", 6000);
    r = await call({ step: "dr", id: "7771601", text: "iPhone 16" });
    r = await call({ step: "dr", id: "7771601", text: "Idk" });
    ok("Bustos: idk at an iPhone's storage → the iPhone's Settings and the IMEI", /General > About/.test(r.text) && /send us the IMEI/.test(r.text), r.text);
    r = await call({ step: "dr", id: "7771601", text: "353648110000014" });
    ok("Bustos: the IMEI says Galaxy S23 → says it is not the iPhone 16", /^That IMEI is a Galaxy S23, not the iPhone 16\.\n\nHow much storage/.test(r.text) && r.qrs.some((q) => q.payload.model === "gs23"), r.text);
    ok("Bustos: nothing about the carrier or the blacklist reaches the seller", !/at&t|blacklist|find my/i.test(r.text), r.text);
    r = await call({ step: "dr", id: "7771601", text: "Idk" });
    ok("Bustos: idk at the Galaxy's storage → the storage from his IMEI", /^Your IMEI shows 256GB\.\n\nWhat condition is it in\?/.test(r.text) && r.qrs.some((q) => q.payload.model === "gs23" && q.payload.storage === "256"), r.text);
    ok("Bustos: no iPhone menus, no second IMEI ask", !/General > About|Capacity|send us the IMEI/.test(r.text), r.text);

    r = await call({ step: "dr", id: "7771602", text: "Galaxy S23" });
    r = await call({ step: "dr", id: "7771602", text: "353648110000022" });
    r = await call({ step: "dr", id: "7771602", text: "Please look it up" });
    ok("'Please look it up' at the storage → the storage from the IMEI", /^Your IMEI shows 256GB\./.test(r.text), r.text);

    // The Samsung check did not return the storage.
    G.__tccImeiLookup = samsung(undefined, 0);
    r = await call({ step: "dr", id: "7771603", text: "353648110000030" });
    ok("Samsung IMEI, no storage in the lookup → asks the storage", /^Got it: Galaxy S23\.\n\nHow much storage/.test(r.text), r.text);
    r = await call({ step: "dr", id: "7771603", text: "idk" });
    ok("then idk → Samsung's own Settings, no iPhone menus, no IMEI ask", /Our IMEI check didn't show the storage\. Open Settings > Device care > Storage/.test(r.text) && !/General > About|send us the IMEI/.test(r.text) && r.qrs.some((q) => q.payload.model === "gs23"), r.text);

    // The storage comes back inside the bot's wait: straight to the condition.
    G.__tccImeiLookup = samsung("256 GB", 300);
    r = await call({ step: "dr", id: "7771604", text: "353648110000048" });
    ok("Samsung IMEI with the storage in time → Galaxy S23 256GB, asks the condition", /^Got it: Galaxy S23 256GB\.\n\nWhat condition is it in\?/.test(r.text), r.text);
    delete G.__tccImeiLookup;
  }
  // A Galaxy with no IMEI sent yet: Samsung's Settings, and the IMEI offer.
  r = await call({ step: "dr", id: "7771605", text: "Galaxy S23" });
  r = await call({ step: "dr", id: "7771605", text: "not sure" });
  ok("Galaxy, not sure of the storage → Samsung's Settings and the IMEI", /Device care > Storage/.test(r.text) && /send us the IMEI/.test(r.text) && !/General > About/.test(r.text), r.text);
  {
    const { esText } = await import("../app/lib/manychat-es");
    const es = esText("That IMEI is a Galaxy S23, not the iPhone 16.\n\nHow much storage does it have?");
    ok("Spanish: the IMEI's other device", /^Ese IMEI es de un Galaxy S23, no del iPhone 16\./.test(es), es);
    const es2 = esText("Our IMEI check didn't show the storage. Open Settings > Device care > Storage and look at the total, like 256 GB, then tap it below.");
    ok("Spanish: Samsung's storage help", !/[A-Za-z]{4,} (the|and|it) /.test(es2) && /Almacenamiento/.test(es2), es2);
  }


  // ---- closed ManyChat chats, read 2026-12-15 (Dec 7-12) ----
  {
    const T = (s: string) => parseTyped(s);
    let t = T("Tengo 3 iPhone 15s and 1 16 pro Max like news");
    ok("'like news' is Like New", t.some((i) => i.model === "ip16pm" && i.condition === "mint"), JSON.stringify(t));
    t = T("Two iPhone 13s one is cracked on the back");
    ok("'two iPhone 13s, one is cracked' → one cracked, one not", t.length === 2 && t[0].qty === 1 && t[0].condition === "broken" && t[1].qty === 1 && !t[1].condition && t[1].model === "ip13", JSON.stringify(t));
    ok("'3x iPhone 14 cracked' still all cracked", T("3x iPhone 14 128 cracked att").every((i) => i.qty === 3 && i.condition === "broken"));
    ok("'nuevo' alone is not sealed", !parseLine("iPhone 17 pro max 256 nuevo att").condition, JSON.stringify(parseLine("iPhone 17 pro max 256 nuevo att")));
    ok("'sellado' and 'nuevo en caja' are sealed", parseLine("iPhone 17 pro max sellado").condition === "sealed" && parseLine("iPhone 17 pro max nuevo en caja").condition === "sealed");
    ok("'como nuevo' is Like New", parseLine("iPhone 17 pro max como nuevo").condition === "mint");
  }
  r = await call({ step: "dr", id: "7771701", text: "How much you offer for iphone 15 pro 250gb Very good condition no flaws" });
  ok("'How much you offer for iphone 15 pro … very good' → the storage question, condition kept", /How much storage does it have\?/.test(r.text) && r.qrs.some((q) => q.payload.model === "ip15p" && q.payload.condition === "good"), r.text);
  r = await call({ step: "dr", id: "7771702", text: "18 pro max" });
  r = await call({ step: "dr", id: "7771702", text: "256GB" });
  r = await call({ step: "dr", id: "7771702", text: "new" });
  ok("'new' at the condition question → sealed, opened but never used, or used?", r.text === "Is it sealed in the box, opened but never used, or used?" && r.qrs.some((q) => q.payload.condition === "sealed") && r.qrs.some((q) => q.payload.condition === "nob" && q.caption === "Opened, never used") && r.qrs.some((q) => q.payload.condition === "mint"), r.text);
  r = await call({ step: "dr", id: "7771703", text: "Tengo un 17 promax" });
  r = await call({ step: "dr", id: "7771703", text: "256GB" });
  r = await call({ step: "dr", id: "7771703", text: "Está nuevo" });
  ok("'Está nuevo' → the same question in Spanish, not the carrier", r.text === "¿Está sellado en su caja, abierto pero sin usar, o usado?" && r.qrs.some((q) => q.caption === "Abierto, sin usar"), r.text);
  r = await call({ step: "dr", id: "7771704", text: "18 pro max" });
  r = await call({ step: "dr", id: "7771704", text: "256" });
  r = await call({ step: "dr", id: "7771704", text: "Bur" });
  ok("a colour at the condition question → asks it again", /^Got it\. What condition is it in\?/.test(r.text) && r.qrs.some((q) => q.payload.model === "ip18pm"), r.text);
  r = await call({ step: "dr", id: "7771705", text: "IPhone 14 pro max 1TB factory unlocked" });
  r = await call({ step: "dr", id: "7771705", text: "Back glass is cracked and so is front glass still powers on but nothing shows on the lcd" });
  ok("a long damage story at the condition question → Broken, handed to a real person", /^I'm not too sure on that one\. Is it the front or the back that's cracked on the iPhone 14 Pro Max\?/.test(r.text) && !/\$\d/.test(r.text) && /^ip14pm~1tb~broken~unlocked/.test(String(r.qrs.find((q) => q.caption === "Front")?.payload.spec)), r.text);
  r = await call({ step: "lead", spec: "ip18pm~256~mint~verizon~~~~", phone: "?", id: "7771706" });
  ok("a lone '?' at the number ask is not 'we didn't catch a phone number'", !/didn't catch a phone number/.test(r.text), r.text);

  // ---- open ManyChat chats, read 2026-12-16 ----
  // "Is it locked to a carrier?" answered "Yes": which one, not the AI asking
  // again whether it is unlocked (2026-12-15).
  r = await call({ step: "dr", id: "7771801", text: "iPhone 15 pro max good condition" });
  r = await call({ step: "dr", id: "7771801", text: "256GB" });
  ok("the carrier question is short", /^Is it locked to a carrier\?$/.test(r.text), r.text);
  r = await call({ step: "dr", id: "7771801", text: "Yes" });
  ok("'Yes' to the lock question → which carrier, no Unlocked button", /^Which carrier is it locked to\?$/.test(r.text) && r.qrs.some((q) => q.payload.carrier === "att") && !r.qrs.some((q) => q.payload.carrier === "unlocked"), r.text + JSON.stringify(r.qrs.map((q) => q.caption)));
  r = await call({ step: "dr", id: "7771801", text: "AT&T" });
  ok("then the carrier → the offer", /I can offer \$/.test(r.text) && /· AT&T/.test(r.text), r.text);
  ok("the offer is short", r.text.length <= 240 && !/type any question/.test(r.text), `${r.text.length}: ${r.text}`);
  r = await call({ step: "dr", id: "7771802", text: "iPhone 15 pro max 256 good" });
  r = await call({ step: "dr", id: "7771802", text: "no" });
  ok("'No' to the lock question → the unlocked offer", /I can offer \$/.test(r.text) && /· Unlocked/.test(r.text), r.text);
  r = await call({ step: "dr", id: "7771803", text: "iPhone 15 pro max 256 good" });
  r = await call({ step: "dr", id: "7771803", text: "Is no looked" });
  ok("'Is no looked' → unlocked", /I can offer \$/.test(r.text) && /· Unlocked/.test(r.text), r.text);
  r = await call({ step: "dr", id: "7771804", text: "iPhone 15 pro max 256 good" });
  r = await call({ step: "dr", id: "7771804", text: "Is no looked but I forget apple pasword" });
  ok("a forgotten Apple ID password is not a carrier answer: no price, no menu question", !/I can offer|Is it locked to a carrier/.test(r.text) && r.text.length > 0, r.text);
  {
    const { parseLine } = await import("../app/lib/manychat-parse");
    const p = parseLine("iPhone 16 128 good paid off but locked by carrier");
    ok("'paid off, but locked by carrier' is not unlocked", p.carrier !== "unlocked", JSON.stringify(p));
    ok("'paid off' alone is still unlocked", parseLine("iPhone 16 128 good paid off").carrier === "unlocked", JSON.stringify(parseLine("iPhone 16 128 good paid off")));
  }
  // A second device priced soon after the first: offered together (the Duo
  // was dropped and only the 17 Pro Max was locked).
  r = await call({ step: "dr", id: "7771805", text: "iPhone 16 128 good att" });
  ok("first device: no Both line", /I can offer \$/.test(r.text) && !/Tap Both/.test(r.text), r.text);
  r = await call({ step: "dr", id: "7771805", text: "iPhone 17 Pro Max 256 like new unlocked" });
  const both = r.qrs.find((q) => q.caption === "Both");
  ok("second device: its offer, plus 'Tap Both to sell it with the iPhone 16.'", /I can offer \$/.test(r.text) && /iPhone 17 Pro Max/.test(r.text) && /Tap Both to sell it with the iPhone 16\./.test(r.text) && !!both, r.text);
  if (both) {
    r = await call(both.payload);
    ok("Both → one lot with the two devices", / 2 devices:/.test(r.text) && /iPhone 16/.test(r.text) && /iPhone 17 Pro Max/.test(r.text), r.text);
  }
  r = await call({ step: "dr", id: "7771806", text: "iPhone 16 128 good att" });
  r = await call({ step: "dr", id: "7771806", text: "iPhone 16 128 like new att" });
  ok("the same model priced again: no Both", !/Tap Both/.test(r.text), r.text);
  // A size the device does not come in: the sizes, not the AI.
  r = await call({ step: "dr", id: "7771807", text: "iPhone Duo sealed" });
  r = await call({ step: "dr", id: "7771807", text: "128GB" });
  ok("a size the Duo does not come in → its sizes", /^The iPhone Duo comes in .+ or .+\. Which is yours\?$/.test(r.text) && !/128/.test(r.text) && r.qrs.some((q) => q.payload.storage), r.text);
  {
    const G = globalThis as { __tccImeiLookup?: unknown };
    G.__tccImeiLookup = async (imei: string) => imei === "356938035643916"
      ? { ok: true, imei, model: "iPhone 15 Pro Max 256GB Natural Titanium", capacity: "256GB", simLock: "Unlocked", fmiOn: false, blacklisted: false, cost: 0.14, ownerNote: `IMEI: ${imei} → iPhone 15 Pro Max 256GB Natural Titanium · SIM Unlocked · Find My off` }
      : { ok: false, imei, fmiOn: false, blacklisted: false, cost: 0, ownerNote: "" };
    // The IMEI already said unlocked: no carrier question (2026-12-15).
    r = await call({ step: "dr", id: "7771808", text: "356938035643916" });
    ok("IMEI → model and storage", /^Got it: iPhone 15 Pro Max 256GB\./.test(r.text), r.text);
    r = await call({ step: "dr", id: "7771808", text: "Clean" });
    ok("IMEI reads unlocked → straight to the unlocked offer", /I can offer \$/.test(r.text) && /· Unlocked/.test(r.text) && !/locked to a carrier/.test(r.text), r.text);
    // A different device than the one named: "an iPhone", not "a iPhone".
    r = await call({ step: "dr", id: "7771809", text: "iPhone 16" });
    r = await call({ step: "dr", id: "7771809", text: "356938035643916" });
    ok("'That IMEI is an iPhone …'", /^That IMEI is an iPhone 15 Pro Max 256GB, not the iPhone 16\./.test(r.text), r.text);
    delete G.__tccImeiLookup;
  }
  {
    const { esText } = await import("../app/lib/manychat-es");
    const es = esText("The iPhone Duo comes in 256GB, 512GB or 1TB. Which is yours?");
    ok("Spanish: the sizes", /^El iPhone Duo viene en 256GB, 512GB o 1TB\. ¿Cuál es el tuyo\?$/.test(es), es);
    const es2 = esText("I can offer $500 for your iPhone 16 (128GB · Good · AT&T).\n\nTap Both to sell it with the iPhone 15.\n\nTap Proceed to move forward.");
    ok("Spanish: the Both line", /^Te puedo ofrecer \$500 por tu iPhone 16 \(128GB · Bueno · AT&T\)\./.test(es2) && /Toca Ambos para venderlo junto con el iPhone 15\./.test(es2) && /\n\nToca Continuar para seguir\.$/.test(es2), es2);
  }
  r = await call({ step: "cat" });
  ok("the welcome is short", r.text.length <= 170, `${r.text.length}: ${r.text}`);

  // ---- 2026-12-18: "iPhone Air 256gb" went to the AI, which priced it with no carrier question ----
  eq("'iPhone Air 256gb' is the iPhone 17 Air", [P("iPhone Air 256gb").model, P("iPhone Air 256gb").storage], ["ip17air", "256"]);
  eq("'iphone air 1tb clean' too", [P("iphone air 1tb clean").model, P("iphone air 1tb clean").storage], ["ip17air", "1tb"]);
  eq("'iPhone 17 Air' still is", P("iPhone 17 Air 256 good").model, "ip17air");
  eq("an iPad Air is not an iPhone", P("ipad air 64 good wifi").model === "ip17air", false);
  r = await call({ step: "dr", id: "7771801", text: "Hello" });
  r = await call({ step: "dr", id: "7771801", text: "iPhone Air 256gb" });
  ok("'iPhone Air 256gb' → the wizard asks the condition", /What condition is it in\?/.test(r.text) && r.qrs.some((q) => q.payload.model === "ip17air" && q.payload.storage === "256"), r.text);
  r = await call({ step: "dr", id: "7771801", text: "It's in clean shape." });
  ok("'It's in clean shape.' → the carrier question, no price yet", /Is it locked to a carrier\?/.test(r.text) && !/\$\d/.test(r.text) && r.qrs.some((q) => q.payload.condition === "good"), r.text);
  {
    const { runQuote } = await import("../app/lib/sell-tools");
    const asked = await runQuote({ model: "iPhone Air", storage: "256", condition: "good" }, { askGlass: true, askCarrier: true });
    ok("the chat's quote tool asks the carrier before a number", !asked.ok && asked.offer == null && /Is it locked to a carrier\?/.test(asked.reason || ""), JSON.stringify(asked));
    const unl = await runQuote({ model: "iPhone Air", storage: "256", condition: "good", carrier: "unlocked" }, { askGlass: true, askCarrier: true });
    ok("…and prices once it has one", unl.ok && (unl.offer || 0) > 0, JSON.stringify(unl));
    const plain = await runQuote({ model: "iPhone Air", storage: "256", condition: "good" });
    ok("price lookups without askCarrier are unchanged", plain.ok && plain.offer === unl.offer, JSON.stringify(plain));
    const ipad = await runQuote({ model: "iPad Air 11 M3", storage: "128", condition: "good" }, { askGlass: true, askCarrier: true });
    ok("an iPad is not asked the carrier", !/locked to a carrier/.test(ipad.reason || ""), JSON.stringify(ipad));
  }

  // ---- 2026-12-18: the last-minute save. A seller who wants more for a locked
  // phone sends its IMEI; unlocked re-prices, locked keeps the offer. ----
  eq("'The 16 isn\u2019t sealed.' is not sealed", [P("The 16 isn\u2019t sealed.").model, P("The 16 isn\u2019t sealed.").condition], ["ip16", undefined]);
  eq("'not sealed' with a number", P("The 16 isn't sealed. 5125550100").condition, undefined);
  eq("'no está sellado' is not sealed", P("no está sellado iphone 15").condition, undefined);
  eq("sealed still is", P("iphone 16 128 sealed verizon").condition, "sealed");
  {
    const G = globalThis as { __tccImeiLookup?: unknown };
    const looks: Record<string, Record<string, unknown>> = {
      "356938035661009": { model: "iPhone 16 128GB Black", capacity: "128GB", simLock: "Unlocked" },
      "356938035661017": { model: "iPhone 16 128GB Black", capacity: "128GB", simLock: "Locked" },
      "356938035661025": { model: "iPhone 16 128GB Black", capacity: "128GB" },
      "356938035661033": { model: "iPhone 15 128GB Black", capacity: "128GB", simLock: "Unlocked" },
      "356938035661041": { model: "iPhone 16 128GB Black", capacity: "128GB", simLock: "Unlocked" },
    };
    G.__tccImeiLookup = async (imei: string) => looks[imei] ? { ok: true, imei, fmiOn: false, blacklisted: false, cost: 0.14, ownerNote: "", ...looks[imei] } : { ok: false, imei, fmiOn: false, blacklisted: false, cost: 0, ownerNote: "" };
    const verizon = (await call({ step: "dr", id: "7771810", text: "iPhone 16 128 good verizon" })).text;
    const lockedPrice = Number(verizon.match(/I can offer \$(\d+)/)?.[1] || 0);
    const unlockedPrice = Number(verizon.match(/, or \$(\d+) if it's unlocked/)?.[1] || 0);
    ok("save: the Verizon offer shows an unlocked price above it", lockedPrice > 0 && unlockedPrice > lockedPrice, verizon);
    r = await call({ step: "dr", id: "7771810", text: "356938035661009" });
    ok("save: IMEI reads unlocked → the unlocked offer", r.text.startsWith(`Good news: that IMEI shows it's unlocked.\n\nI can offer $${unlockedPrice} for your`) && /· Good · Unlocked/.test(r.text), r.text);
    await call({ step: "dr", id: "7771811", text: "iPhone 16 128 good verizon" });
    r = await call({ step: "dr", id: "7771811", text: "35693803566101 7" });
    ok("save: IMEI reads locked → the same offer, said plainly, no unlocked line", r.text.startsWith(`That IMEI shows it's still locked to Verizon, so this is our best price on it.\n\nI can offer $${lockedPrice} for your`) && !/if it's unlocked/.test(r.text), r.text);
    await call({ step: "dr", id: "7771812", text: "iPhone 16 128 good verizon" });
    r = await call({ step: "dr", id: "7771812", text: "356938035661025" });
    ok("save: no lock status in the lookup → the offer stays, with the unlocked button", r.text.startsWith(`Thanks. I couldn't read the lock status from that IMEI.\n\nI can offer $${lockedPrice} for your`) && r.qrs.some((q) => /unlocked/i.test(q.caption)), r.text);
    await call({ step: "dr", id: "7771813", text: "iPhone 16 128 good verizon" });
    r = await call({ step: "dr", id: "7771813", text: "356938035661033" });
    ok("save: an IMEI for another phone is not the save", /^Got the IMEI\./.test(r.text) && !/Good news|still locked|couldn't read the lock/.test(r.text), r.text);
    await call({ step: "dr", id: "7771814", text: "iPhone 16 128 good unlocked" });
    r = await call({ step: "dr", id: "7771814", text: "356938035661041" });
    ok("save: an offer that was already unlocked is not re-priced", !/Good news|still locked/.test(r.text), r.text);
    delete G.__tccImeiLookup;
    const { esText } = await import("../app/lib/manychat-es");
    ok("Spanish: the save lines", /^Buenas noticias: ese IMEI muestra que está desbloqueado\./.test(esText("Good news: that IMEI shows it's unlocked.\n\nYour offer: $275")) && /^Ese IMEI muestra que sigue bloqueado con Verizon, así que este es nuestro mejor precio\./.test(esText("That IMEI shows it's still locked to Verizon, so this is our best price on it.")), esText("That IMEI shows it's still locked to Verizon, so this is our best price on it."));
  }
  r = await call({ step: "lead", spec: "ip16~128~good~verizon~~~~", phone: "Where are you located? D 512-555-0177", id: "7771815", name: "D" });
  ok("'Where are you located?' with the number → the lead, and where we meet", /^Got it\. I'll text you shortly/.test(r.text) && /I'm mobile, mostly north Austin, and we meet at a public spot\./.test(r.text), r.text);
  r = await call({ step: "lead", spec: "ip16~128~good~verizon~~~~", phone: "512-555-0178", id: "7771816", name: "D" });
  ok("…and a plain number gets no location line", /^Got it\. I'll text you shortly/.test(r.text) && !/mobile, mostly north/.test(r.text), r.text);

  // ---- offers in the owner's voice, one question at a time (2026-12-19) ----
  // "stop being generic with offers … say things like i can offer 225 for your
  // device and let them know a human will check it soon if you have any
  // questions … keep it short and stop asking a million questions at once"
  {
    const qs = (t: string) => (t.match(/\?/g) || []).length;
    r = await call({ step: "dr", id: "7771901", text: "iPhone 15 Pro Max 256 good verizon" });
    ok("voice: 'I can offer $X for your …', the unlocked price on the same line", /^I can offer \$[\d,]+ for your iPhone 15 Pro Max \(256GB · Good · Verizon\), or \$[\d,]+ if it's unlocked\.\n\n/.test(r.text), r.text);
    ok("voice: the automated-estimate line, and the offer asks nothing", /\n\nThat's an automated estimate\. I'll double check it myself and it can go up or down a little\.\n\nTap Proceed to move forward\.$/.test(r.text) && qs(r.text) === 0 && r.text.length <= 240, `${r.text.length}: ${r.text}`);
    r = await call({ step: "price", model: "ip16", storage: "128", condition: "good", carrier: "unknown", id: "7771902" });
    ok("voice: a not-sure offer says send the IMEI, asks nothing", /Send the IMEI \(dial \*#06#\) and I'll check\./.test(r.text) && qs(r.text) === 0, r.text);
    r = await call({ step: "price", model: "ip11", storage: "64", condition: "fair", carrier: "unlocked", id: "7771904" });
    ok("voice: priced by hand → 'I'm not too sure on that one', one question", r.text === "I'm not too sure on that one, so a real person will price your iPhone 11 and get you the most for it. What's the best number to text you?" && qs(r.text) === 1, r.text);
    r = await call({ step: "lead", spec: "ip16~128~good~unlocked~~~~", phone: "5125550191", id: "7771905", name: "A B" });
    ok("voice: the lock-in says a real person texts them", /^Got it\. I'll text you shortly to go over the \$[\d,]+ and set up a quick meetup, cash on the spot\.$/.test(r.text), r.text);
    r = await call({ step: "lead", spec: "ip11~64~fair~unlocked~~~~", phone: "5125550192", id: "7771906" });
    ok("voice: a hand-priced lock-in says a real person texts the offer", /I'll text you shortly with your exact offer/.test(r.text) && !/price is locked/.test(r.text), r.text);
    r = await call({ step: "lead", spec: "ip16~128~good~unlocked~~~~", phone: "5125550193", id: "7771907", lang: "es" });
    ok("voz: el aviso en español", /^Listo\. Te escribo en un rato para revisar los \$[\d,]+ y coordinar/.test(r.text) && !/A real person/.test(r.text), r.text);
    r = await call({ step: "typed", text: "123 Main St 5125550194 old flip phone" });
    ok("voice: a number with no device → a real person texts an offer", /^Thanks\. A real person will text you an offer soon\.$/.test(r.text), r.text);

    // Six phones and nothing else (a real chat): one question, not three per phone.
    r = await call({ step: "dr", id: "7771908", text: "Tengo 3 Iphone 14 pro Max Y 3 IPhone 17 pro" });
    ok("lot: six phones, one question", /^Listo, 6 equipos:/.test(r.text) && /\n\n¿Qué almacenamiento tienen\?$/.test(r.text) && qs(r.text) === 1 && !/falta/.test(r.text), r.text);
    r = await call({ ...r.hook!.payload, phone: "256", id: "7771908" });
    ok("lot: '256' fills all six, then the next one question", /\n\n¿En qué condición están\?$/.test(r.text) && qs(r.text) === 1 && (r.text.match(/256GB/g) || []).length === 2, r.text);
    r = await call({ ...r.hook!.payload, phone: "buenos", id: "7771908" });
    ok("lot: then the carrier, one question", /\n\n¿Están bloqueados a una compañía\?$/.test(r.text) && qs(r.text) === 1, r.text);
    r = await call({ ...r.hook!.payload, phone: "desbloqueados", id: "7771908" });
    ok("lot: then the price for all six, in his voice", /^Te puedo ofrecer \$[\d,]+ por tus 6 equipos:/.test(r.text) && /\n\nEse es un estimado automático\. Yo mismo lo reviso y puede subir o bajar un poco\.\n\nToca Continuar para seguir\.$/.test(r.text) && qs(r.text) === 0, r.text);

    // One device known, one not: the question names the one it's about.
    r = await call({ step: "dr", id: "7771909", text: "iphone 16 128 good and iphone 13" });
    ok("lot: the question names the device that needs it", /\n\nWhat storage is the iPhone 13\?$/.test(r.text) && qs(r.text) === 1, r.text);
    r = await call({ ...r.hook!.payload, phone: "128", id: "7771909" });
    ok("lot: then 'what condition is the iPhone 13 in?'", /\n\nWhat condition is the iPhone 13 in\?$/.test(r.text), r.text);
    r = await call({ ...r.hook!.payload, phone: "good", id: "7771909" });
    ok("lot: then one carrier question for both", /\n\nAre they locked to a carrier\?$/.test(r.text) && qs(r.text) === 1, r.text);
    r = await call({ ...r.hook!.payload, phone: "unlocked", id: "7771909" });
    ok("lot: then the price", /^I can offer \$[\d,]+ for your 2 devices:/.test(r.text) && /\n\nThat's an automated estimate\. I'll double check it myself and it can go up or down a little\.\n\nTap Proceed to move forward\.$/.test(r.text), r.text);
    const { esText } = await import("../app/lib/manychat-es");
    ok("Spanish: a lot question naming two devices", esText("What storage are the iPhone 13 and the 2 iPhone 16?") === "¿Qué almacenamiento tienen el iPhone 13 y los 2 iPhone 16?", esText("What storage are the iPhone 13 and the 2 iPhone 16?"));
    ok("Spanish: a carrier question naming one device", esText("Is the iPhone 13 locked to a carrier?") === "¿El iPhone 13 está bloqueado a una compañía?", esText("Is the iPhone 13 locked to a carrier?"));
  }

  // ---- pictures, stickers, voice notes (owner 2026-12-19) ----
  // ManyChat hands them over as a Facebook CDN link in the text field. The
  // fetch-and-show path is checked with a faked AI and CDN in
  // scripts/test-handoff-quiet/run.mts; here, what a link is taken for.
  {
    const ph = await import("../app/lib/manychat-photo");
    const THUMB = "https://scontent.xx.fbcdn.net/v/t39.1997-6/39178562_1505197616293642_5411344281094848512_n.png?_nc_cat=1&oh=abc";
    const PIC = "https://scontent-dfw5-1.xx.fbcdn.net/v/t1.15752-9/614503412_1178291470_n.jpg?stp=dst-jpg&oh=abc";
    ok("media: a photo link is a photo", ph.mediaIn(PIC)?.kind === "photo" && ph.mediaIn(PIC)?.rest === "");
    ok("media: the Like button's thumbs-up", ph.mediaIn(THUMB)?.kind === "like" && ph.mediaIn("https://scontent.xx.fbcdn.net/v/t39.1997-6/851557_369239266556155_759568595_n.png?oh=a")?.kind === "like");
    ok("media: any other sticker is just a sticker", ph.mediaIn("https://scontent.xx.fbcdn.net/v/t39.1997-6/12345678_987654321098765_1234567890_n.png?oh=a")?.kind === "sticker" && ph.mediaWords("https://scontent.xx.fbcdn.net/v/t39.1997-6/12345678_987654321098765_1234567890_n.png").trim() === "(sent a sticker)");
    ok("media: a voice note", ph.mediaIn("https://cdn.fbsbx.com/v/t59.3654-21/audioclip-1734600000000-4096.mp4?oh=abc")?.kind === "voice");
    ok("media: a video", ph.mediaIn("https://video.xx.fbcdn.net/v/t42.3356-2/12345_n.mp4?oh=abc")?.kind === "video");
    ok("media: words stay with a link", ph.mediaIn(`here it is ${PIC}`)?.rest === "here it is");
    ok("media: plain text is not media", ph.mediaIn("iPhone 15 Pro 256") === null && ph.mediaIn("https://example.com/a.jpg") === null);
    ok("media: links become the words for what they are", ph.mediaWords(`ok ${THUMB}`).replace(/\s+/g, " ").trim() === "ok 👍" && /\(sent a voice message\)/.test(ph.mediaWords("https://cdn.fbsbx.com/v/audioclip-1.mp4")));
    ok("media: only https Facebook CDN hosts may be fetched", ph.fbUrlOk(PIC) && ph.fbUrlOk("https://cdn.fbsbx.com/x.jpg")
      && !ph.fbUrlOk("http://scontent.xx.fbcdn.net/x.jpg") && !ph.fbUrlOk("https://fbcdn.net.evil.test/x.jpg") && !ph.fbUrlOk("https://evilfbcdn.net/x.jpg")
      && !ph.fbUrlOk("https://user:pw@scontent.xx.fbcdn.net/x.jpg") && !ph.fbUrlOk("https://scontent.xx.fbcdn.net:8443/x.jpg") && !ph.fbUrlOk("file:///etc/passwd") && !ph.fbUrlOk("not a url"));
    ok("media: an image is known by its first bytes", ph.sniffImage("image/jpeg", new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]))
      && !ph.sniffImage("image/jpeg", new Uint8Array([0x3c, 0x73, 0x63, 0x72, 0x69, 0x70, 0x74, 0x3e, 0, 0, 0, 0])) && !ph.sniffImage("image/gif", new Uint8Array(16)) && !ph.sniffImage("image/png", new Uint8Array(4)));

    // A thumbs-up under an offer is a yes.
    let r = await call({ step: "lead", spec: "ip15pm~256~good~att~~~~", offer: "180", phone: THUMB, id: "7772001" });
    ok("thumbs-up sticker under an offer → asked for the number", r.text === "Great. What's the best number to text you?" && r.emc?.payload.step === "lead", r.text);
    r = await call({ step: "lead", spec: "ip15pm~256~good~att~~~~", offer: "180", phone: "👍🏽", id: "7772002" });
    ok("a typed 👍 (any skin tone) under an offer → asked for the number", r.text === "Great. What's the best number to text you?", r.text);
    r = await call({ step: "lead", spec: "ip15pm~256~good~att~~~~", offer: "180", phone: "512-555-0142", id: "7772002", name: "A B" });
    ok("…and the number after it still locks the offer", /^Got it\. I'll text you shortly/.test(r.text), r.text.slice(0, 80));

    // A dealer's list: three or more IMEIs in one message.
    const LIST = "iPhone Duo 256\n356938035661066\n356938035661074\n17 Pro Max 512\n356938035661082";
    r = await call({ step: "dr", text: LIST, id: "7772003" });
    ok("dealer list → a real person will go through it", r.text === "That's a big list. A real person will go through it and get back to you here soon." && r.qrs.length === 0, r.text);
    r = await call({ step: "dr", text: "tengo estos para vender\n356938035661066\n356938035661074\n356938035661082", id: "7772004" });
    ok("dealer list, in Spanish", r.text === "Es una lista grande. Una persona de nuestro equipo la revisará y te responderá aquí pronto.", r.text);
    r = await call({ step: "typed", text: "iPhone 15 Pro 256 good unlocked\niPhone 14 128 good unlocked\niPhone 13 128 good unlocked", id: "7772005" });
    ok("a typed lot with no IMEIs is still priced by the bot", /^I can offer \$[\d,]+ for your 3 devices:/.test(r.text), r.text.slice(0, 80));
  }

  // ---- 2026-12-20: a new phone out of its box, never used ----
  // A seller said "Es nuevo" twice and sent pictures of the phone in its
  // factory film; it was priced as a used Like New phone. New open box is its
  // own answer now (app/lib/open-box.ts), and a real person prices it unless
  // the owner's rule gives a number.
  {
    const G = globalThis as { __tccOpenBoxUnder?: number | null };
    const cond = (s: string) => parseLine(s).condition;
    ok("parser: 'new never used' is new open box", cond("iPhone 15 128 new never used att") === "nob", String(cond("iPhone 15 128 new never used att")));
    ok("parser: 'brand new never used' is new open box, not sealed", cond("iPhone 15 128 brand new never used att") === "nob");
    ok("parser: 'sealed never used' stays sealed", cond("iPhone 15 128 sealed never used att") === "sealed");
    ok("parser: 'never opened' stays sealed", cond("iPhone 15 128 never opened att") === "sealed");
    ok("parser: 'never used but cracked' is cracked", cond("iPhone 15 128 never used but cracked att") === "broken");
    ok("parser: 'open box' is new open box", cond("iPhone 15 128 open box att") === "nob");
    ok("parser: 'open box like new' is Like New", cond("iPhone 15 128 open box like new att") === "mint");
    ok("parser: 'never used, mint' is new open box", cond("iPhone 15 128 never used mint att") === "nob");
    ok("parser: 'nuevo sin usar' is new open box", cond("iPhone 15 128 nuevo sin usar att") === "nob");
    ok("parser: 'nuevo sellado sin usar' stays sealed", cond("iPhone 15 128 nuevo sellado sin usar") === "sealed");
    ok("parser: a used phone is untouched", cond("iPhone 15 128 good att") === "good" && cond("iPhone 15 128 like new att") === "mint");
    ok("Spanish: 'Hola' alone", looksSpanish("Hola"));
    ok("Spanish: 'Un iPhone 15'", looksSpanish("Un iPhone 15"));
    ok("Spanish: not a bare model or size", !looksSpanish("iPhone 15") && !looksSpanish("128GB"));
    ok("Spanish: not 'Hola, I have an iPhone'", !looksSpanish("Hola, I have an iPhone"));

    // His chat, on the buttons: Spanish from the first word, one question each.
    let r = await call({ step: "dr", id: "7773001", text: "Un iPhone 15" });
    ok("'Un iPhone 15' → the storage question in Spanish", r.text === "iPhone 15. ¿Cuánto almacenamiento tiene?", r.text);
    r = await call({ step: "dr", id: "7773001", text: "128GB" });
    ok("…'128GB' → the condition question in Spanish", r.text === "¿En qué condición está?", r.text);
    r = await call({ step: "dr", id: "7773001", text: "Es nuevo" });
    ok("…'Es nuevo' → sealed, opened but never used, or used?", r.text === "¿Está sellado en su caja, abierto pero sin usar, o usado?", r.text);
    const nob = r.qrs.find((q) => q.payload.condition === "nob");
    ok("…with an 'Abierto, sin usar' button", !!nob && nob.caption === "Abierto, sin usar", JSON.stringify(r.qrs.map((q) => q.caption)));
    r = await call(nob!.payload);
    ok("…tapped → the carrier question, the answer kept", r.text === "¿Está bloqueado a una compañía?" && r.qrs.every((q) => !q.payload.model || q.payload.condition === "nob"), r.text);
    r = await call({ step: "dr", id: "7773001", text: "Está bloqueado" });
    ok("…'Está bloqueado' → which carrier", r.text === "¿A qué compañía está bloqueado?", r.text);
    const att = r.qrs.find((q) => q.payload.carrier === "att");
    r = await call(att!.payload);
    ok("…AT&T → no number: a real person prices a new one", /^Es nuevo y sin usar, así que una persona de nuestro equipo cotiza tu iPhone 15 para que recibas lo máximo\./.test(r.text) && !/\$\d/.test(r.text), r.text);
    ok("…and the number ask carries 'new open box'", r.hook?.payload.step === "lead" && /^ip15~128~nob~att/.test(String(r.hook?.payload.spec)), JSON.stringify(r.hook?.payload));
    r = await call({ step: "lead", spec: r.hook!.payload.spec, offer: "", phone: "512-555-0171", id: "7773001", name: "A B" });
    ok("…their number → handed to a real person, no price called locked", /^Listo\. Te escribo/.test(r.text) && !/\$\d/.test(r.text) && !/asegurado/.test(r.text), r.text.slice(0, 140));

    // Typed, in English.
    r = await call({ step: "dr", id: "7773002", text: "iPhone 15 128" });
    r = await call({ step: "dr", id: "7773002", text: "never used" });
    ok("'never used' at the condition question → new open box, on to the carrier", r.text === "Is it locked to a carrier?" && r.qrs.some((q) => q.payload.condition === "nob"), r.text);
    r = await call({ step: "typed", id: "7773003", text: "iPhone 15 128 new never used att" });
    ok("typed in one line → no number, a real person prices it", r.text === "It's new and never used, so a real person will price your iPhone 15 to get you the most for it. What's the best number to text you?", r.text);
    r = await call({ step: "dr", id: "7773004", text: "iPhone 15 128" });
    r = await call({ step: "dr", id: "7773004", text: "new" });
    r = await call({ step: "dr", id: "7773004", text: "used" });
    ok("'used' after that question → the condition buttons, without Sealed", r.text === "Got it. What condition is it in?" && !r.qrs.some((q) => q.payload.condition === "sealed") && r.qrs.some((q) => q.payload.condition === "good"), r.text);
    r = await call({ step: "typed", id: "7773005", text: "iPhone 15 128 like new att" });
    const usedAtt = Number((r.text.match(/I can offer \$([\d,]+)/) || [])[1]?.replace(/,/g, ""));
    ok("a used Like New phone is still priced as before", usedAtt > 0 && /Like New · AT&T/.test(r.text), r.text.slice(0, 90));
    r = await call({ step: "typed", id: "7773006", text: "2 iPhone 15 128 never used att\niPhone 14 128 good unlocked" });
    ok("in a lot: the new ones are priced by hand, the rest now", /2× iPhone 15 \(128GB · New, open box · AT&T\) — priced by hand/.test(r.text) && /so far/.test(r.text), r.text.slice(0, 200));

    // The owner's rule set to a number: the sealed price less that much.
    G.__tccOpenBoxUnder = 15;
    r = await call({ step: "typed", id: "7773007", text: "iPhone 15 128 sealed att" });
    const sealedAtt = Number((r.text.match(/I can offer \$([\d,]+)/) || [])[1]?.replace(/,/g, ""));
    const sealedUnl = Number((r.text.match(/or \$([\d,]+) if it's unlocked/) || [])[1]?.replace(/,/g, ""));
    r = await call({ step: "typed", id: "7773008", text: "iPhone 15 128 new never used att" });
    ok("rule set: offered the sealed price less 15, not the used price", r.text.startsWith(`I can offer $${sealedAtt - 15} for your iPhone 15 (128GB · New, open box · AT&T), or $${sealedUnl - 15} if it's unlocked.`) && sealedAtt - 15 > usedAtt, r.text.slice(0, 120));
    const unl = r.qrs.find((q) => q.payload.carrier === "unlocked");
    const lockPayload = r.hook?.payload;
    r = await call(unl!.payload);
    ok("rule set: It's unlocked → the unlocked sealed price less 15", r.text.startsWith(`I can offer $${sealedUnl - 15} for your iPhone 15 (128GB · New, open box · Unlocked).`), r.text.slice(0, 100));
    r = await call({ step: "lead", spec: lockPayload!.spec, offer: lockPayload!.offer, phone: "512-555-0172", id: "7773008", name: "A B" });
    ok("rule set: the number locks that offer", /^Got it\. I'll text you shortly to go over the/.test(r.text) && r.text.includes(`$${sealedAtt - 15} and set up`), r.text.slice(0, 160));
    r = await call({ step: "typed", id: "7773009", text: "ipad pro 13 m5 256 never used wifi" });
    ok("rule set: an iPad is still priced by a real person", /^It's new and never used, so a real person will price your /.test(r.text) && !/\$\d/.test(r.text), r.text.slice(0, 120));
    delete G.__tccOpenBoxUnder;
    r = await call({ step: "typed", id: "7773010", text: "iPhone 15 128 new never used att" });
    ok("rule off again → no number", !/\$\d/.test(r.text), r.text.slice(0, 80));
  }

  // Owner, 2026-12-23: "if the bot is not sure, like on cracked phones, it
  // makes it manual instead of spitting out quotes", in his voice ("I'm not
  // too sure on that one"). A cracked or broken device gets no number in
  // Messenger (app/lib/not-sure.ts); everything else prices as before.
  {
    const G = globalThis as { __tccNotSureOff?: boolean };
    const NOT_SURE = (label: string) => `I'm not too sure on that one. Is it the front or the back that's cracked on the ${label}? The back is an easy fix, so I can pay more for that.`;
    const qs = (s: string) => (s.match(/\?/g) || []).length;
    let r = await call({ step: "typed", id: "7774001", text: "iPhone 15 Pro 256 cracked tmobile" });
    ok("not sure: a cracked phone typed in one line → no number, his voice", r.text === NOT_SURE("iPhone 15 Pro") && !/\$\d/.test(r.text), r.text);
    ok("…one question, Front / Back / Both buttons, no hook", qs(r.text) === 1 && !r.hook && r.qrs.map((q) => q.caption).join("|") === "Front|Back|Both", r.qrs.map((q) => q.caption).join("|"));
    ok("…no 'It's unlocked' or Proceed button under it", !r.qrs.some((q) => /unlocked|proceed/i.test(q.caption)), r.qrs.map((q) => q.caption).join("|"));
    ok("…and short", r.text.length <= 200, String(r.text.length));
    // Front tapped: his "which is cracked" answered, then the number ask.
    const frontQr = r.qrs.find((q) => q.caption === "Front") as { payload?: Record<string, unknown> } | undefined;
    const spec = String(frontQr?.payload?.spec || "ip15p~256~broken~tmobile~~~~");
    ok("…the Front button carries the cracked spec", /^ip15p~256~broken~tmobile/.test(spec) && frontQr?.payload?.where === "front", JSON.stringify(frontQr?.payload));
    r = await call({ step: "crack", spec, where: "front", id: "7774001" });
    ok("…Front → 'Got it, the front', then the number ask", r.text === "Got it, the front. Let me get you a real number on that. What's the best number to text you?" && r.hook?.payload.step === "lead" && /^ip15p~256~broken~tmobile/.test(String(r.hook?.payload.spec)) && !r.hook?.payload.offer, r.text + " " + JSON.stringify(r.hook?.payload));
    // Typed instead of tapped: "the back glass is cracked" is the same answer.
    r = await call({ step: "typed", id: "7774005", text: "iPhone 15 Pro 256 cracked tmobile" });
    r = await call({ step: "dr", id: "7774005", text: "the back glass is cracked" });
    ok("…a typed 'back glass' answer works like the button", /^Got it, the back\. Let me get you a real number on that\./.test(r.text) && r.hook?.payload.step === "lead", r.text.slice(0, 120));
    r = await call({ step: "typed", id: "7774006", text: "iPhone 15 Pro 256 cracked tmobile" });
    r = await call({ step: "dr", id: "7774006", text: "both sides" });
    ok("…'both sides' → front and back", /^Got it, the front and back\./.test(r.text), r.text.slice(0, 120));
    r = await call({ step: "lead", spec, offer: "", phone: "512-555-0181", id: "7774001", name: "A B" });
    ok("…their number → a real person texts the offer, nothing called locked", /^Got it\. I'll text you shortly with your exact offer/.test(r.text) && !/\$\d/.test(r.text) && !/locked/.test(r.text), r.text.slice(0, 160));
    r = await call({ step: "lead", spec, offer: "95", phone: "512-555-0182", id: "7774002", name: "A B" });
    ok("…a cracked price on a button from before is not locked in", !/\$\d/.test(r.text) && !/locked/.test(r.text), r.text.slice(0, 160));

    r = await call({ step: "price", model: "ip16pm", storage: "256", condition: "broken", carrier: "att", id: "7774003" });
    ok("not sure: the Broken / Cracked button → no number either", r.text === NOT_SURE("iPhone 16 Pro Max"), r.text);
    r = await call({ step: "price", model: "ip16pm", storage: "256", condition: "broken", carrier: "att", id: "7774004", lang: "es" });
    ok("not sure: in Spanish", r.text === "No estoy muy seguro con ese. ¿Lo quebrado del iPhone 16 Pro Max es el frente o la parte de atrás? La parte de atrás es fácil de arreglar, así que puedo pagar más por eso.", r.text);
    r = await call({ step: "price", model: "gs24u", storage: "256", condition: "broken", carrier: "unlocked", id: "7774005" });
    ok("not sure: a cracked Galaxy too", /^I'm not too sure on that one\. Is it the front or the back that's cracked on the Galaxy S24 Ultra\?/.test(r.text) && !/\$\d/.test(r.text), r.text);

    // Words where the number was asked: the AI answers, with no number on the table.
    r = await call({ step: "lead", spec: "ip16pm~256~broken~att~~~~", offer: "", phone: "how much is it though", id: "7774006", name: "A B" });
    ok("not sure: 'how much is it though' at the number ask → still no number", !/\$\d/.test(r.text), r.text.slice(0, 160));

    // Everything that is not damage prices as before.
    r = await call({ step: "typed", id: "7774007", text: "iPhone 15 Pro 256 fair tmobile" });
    ok("not sure: a Fair phone is still priced", /^I can offer \$[\d,]+ for your iPhone 15 Pro \(256GB · Fair · T-Mobile\)/.test(r.text), r.text.slice(0, 100));
    r = await call({ step: "typed", id: "7774008", text: "iPhone 15 Pro 256 good tmobile" });
    ok("not sure: a Good phone is still priced", /^I can offer \$[\d,]+ for your iPhone 15 Pro \(256GB · Good · T-Mobile\)/.test(r.text), r.text.slice(0, 100));

    // In a lot: the cracked one goes to a real person, the rest are priced now.
    r = await call({ step: "typed", id: "7774009", text: "iPhone 15 128 cracked att\niPhone 14 128 good unlocked" });
    ok("not sure, in a lot: the cracked one is priced by hand, the rest now", /• iPhone 15 \(128GB · Broken \/ Cracked · AT&T\) — priced by hand/.test(r.text) && /• iPhone 14 \(128GB · Good · Unlocked\) — \$[\d,]+/.test(r.text) && /so far/.test(r.text), r.text.slice(0, 260));
    r = await call({ step: "typed", id: "7774010", text: "2 iPhone 15 128 cracked att\niPhone 14 128 cracked unlocked" });
    ok("not sure, a lot of cracked phones: no number at all", !/\$\d/.test(r.text) && /priced by hand/.test(r.text), r.text.slice(0, 260));

    // The switch the tests use to show the rule is what holds the number back.
    G.__tccNotSureOff = true;
    r = await call({ step: "typed", id: "7774011", text: "iPhone 15 Pro 256 cracked tmobile" });
    ok("rule off: the cracked price comes back", /^I can offer \$[\d,]+ for your iPhone 15 Pro \(256GB · Broken \/ Cracked · T-Mobile\)/.test(r.text), r.text.slice(0, 100));
    delete G.__tccNotSureOff;
    r = await call({ step: "typed", id: "7774012", text: "iPhone 15 Pro 256 cracked tmobile" });
    ok("rule on again → no number", r.text === NOT_SURE("iPhone 15 Pro"), r.text.slice(0, 100));
  }

  // Owner, 2026-12-24: "let them know that a human will review it, that this is
  // a automated estimate and it may be higher or lower … let's not overmessage
  // them". The first number in a chat says so in one line; no later one does.
  {
    const EST_RE = /That's an automated estimate\. I'll double check it myself and it can go up or down a little\./;
    const EST_ES_RE = /Ese es un estimado automático\. Yo mismo lo reviso y puede subir o bajar un poco\./;
    const count = (t: string) => (t.match(/automated estimate|estimado automático/g) || []).length;
    const { ESTIMATE_LINE, ESTIMATE_LINE_ES, withEstimate, stripEstimate } = await import("../app/lib/estimate-line");
    const { esText } = await import("../app/lib/manychat-es");
    keepEst = true;
    (globalThis as { __tccEstimateTold?: Map<string, number> }).__tccEstimateTold?.clear();
    r = await call({ step: "dr", id: "7772401", text: "iPhone 15 Pro Max 256 good verizon" });
    ok("estimate: the first offer says it once, before the Proceed line", count(r.text) === 1 && /\.\n\nThat's an automated estimate\. [^\n]+\n\nTap Proceed to move forward\.$/.test(r.text), r.text);
    ok("estimate: the offer still asks nothing and never says locked", !/\?/.test(r.text) && !/lock (it|them) in|price is locked|locked until/i.test(r.text), r.text);
    const unl = r.qrs.find((q) => q.caption === "It's unlocked");
    ok("estimate: the It's unlocked button carries the chat and 'said'", unl?.payload.est === "1" && unl?.payload.id === "7772401", JSON.stringify(unl?.payload));
    if (unl) {
      r = await call(unl.payload);
      ok("estimate: the unlocked re-price doesn't say it again", /^I can offer \$[\d,]+ for your iPhone 15 Pro Max \(256GB · Good · Unlocked\)\.\n\nTap Proceed to move forward\.$/.test(r.text) && r.text.length <= 150, r.text);
    }
    r = await call({ step: "dr", id: "7772401", text: "iPhone 14 128 good unlocked" });
    ok("estimate: a second phone in the same chat doesn't say it again", /^I can offer \$/.test(r.text) && count(r.text) === 0, r.text);
    r = await call({ step: "dr", id: "7772401", text: "iphone 14 128 good unlocked\niphone 13 128 good unlocked" });
    ok("estimate: a lot in the same chat doesn't say it again", /^I can offer \$[\d,]+ for your 2 devices:/.test(r.text) && count(r.text) === 0, r.text);
    r = await call({ step: "dr", id: "7772402", text: "iPhone 15 Pro Max 256 good verizon" });
    ok("estimate: another chat gets it on its first offer", EST_RE.test(r.text) && count(r.text) === 1, r.text);
    r = await call({ step: "dr", id: "7772403", text: "iphone 14 128 good unlocked\niphone 13 128 good unlocked" });
    ok("estimate: a lot as the first offer says it once", /^I can offer \$[\d,]+ for your 2 devices:/.test(r.text) && count(r.text) === 1 && /\n\nThat's an automated estimate\.[^\n]+\n\nTap Proceed to move forward\.$/.test(r.text), r.text);
    r = await call({ step: "dr", id: "7772403", text: "iPhone 15 Pro 256 good unlocked" });
    ok("estimate: then a single phone in that chat doesn't", /^I can offer \$/.test(r.text) && count(r.text) === 0, r.text);
    r = await call({ step: "typed", text: "iphone 17 pro 256 bueno desbloqueado", lang: "es", id: "7772404" });
    ok("estimate: in Spanish on a Spanish first offer", /^Te puedo ofrecer \$/.test(r.text) && EST_ES_RE.test(r.text) && !/automated/.test(r.text), r.text);
    r = await call({ step: "dr", id: "7772405", text: "iPhone 15 Pro 256 cracked tmobile" });
    ok("estimate: a hand-priced phone has no number, so no line", !/estimate/i.test(r.text), r.text);
    r = await call({ step: "dr", id: "7772405", text: "iPhone 15 Pro 256 good tmobile" });
    ok("estimate: …so the first real number in that chat says it", EST_RE.test(r.text), r.text);
    r = await call({ step: "lead", spec: "ip15p~256~good~tmobile~~~~", offer: "300", phone: "5125550199", id: "7772405", name: "A B" });
    ok("estimate: the confirmation calls it an estimate, never locked", /^Got it\. I'll text you shortly to go over the \$[\d,]+/.test(r.text) && !/locked/i.test(r.text), r.text);
    keepEst = false;

    ok("estimate: the Spanish copy", esText(ESTIMATE_LINE) === ESTIMATE_LINE_ES, esText(ESTIMATE_LINE));
    const w1 = withEstimate("I can offer $430 for your 13 Pro 256 — what's the best number to text you?");
    ok("estimate (AI): goes before the question", w1 === `I can offer $430 for your 13 Pro 256.\n\n${ESTIMATE_LINE}\n\nWhat's the best number to text you?`, w1);
    const w2 = withEstimate("Para ambos te puedo ofrecer $370 cada uno, total $740. ¿Me pasas tu número?", true);
    ok("estimate (AI): Spanish, before the ¿question?", w2 === `Para ambos te puedo ofrecer $370 cada uno, total $740.\n\n${ESTIMATE_LINE_ES}\n\n¿Me pasas tu número?`, w2);
    const w3 = withEstimate("I can offer $165 for your iPhone 15.");
    ok("estimate (AI): no question → at the end", w3 === `I can offer $165 for your iPhone 15.\n\n${ESTIMATE_LINE}`, w3);
    const s1 = stripEstimate("I can offer $300 for both. This is an automated estimate, and a real person will review it. What's the best number to text you?");
    ok("estimate (AI): said again → taken out", s1 === "I can offer $300 for both. What's the best number to text you?", s1);
    ok("estimate (AI): nothing to take out → unchanged", stripEstimate("I can offer $300. What's your number?") === "I can offer $300. What's your number?", "");

    // The switch the mutation run uses: off, no line anywhere.
    const G = globalThis as { __tccEstimateOff?: boolean };
    G.__tccEstimateOff = true;
    r = await call({ step: "dr", id: "7772406", text: "iPhone 15 Pro Max 256 good verizon" });
    ok("estimate rule off: no line", /^I can offer \$/.test(r.text) && count(r.text) === 0, r.text);
    delete G.__tccEstimateOff;
  }

  // ---- ManyChat chats read 2026-12-24 (each replays a real chat) ----
  {
    const items = (x: string) => parseTyped(x).map((i) => `${i.qty}x ${i.model}`).join(" | ");
    ok("chats 12-24: '16 17 and 12' is three iPhones", items("16 17 and 12") === "1x ip16 | 1x ip17 | 1x ip12", items("16 17 and 12"));
    ok("chats 12-24: 'iphone 15 16 17' is three iPhones", items("iphone 15 16 17") === "1x ip15 | 1x ip16 | 1x ip17", items("iphone 15 16 17"));
    ok("chats 12-24: '12 17 pro max' is two devices", items("12 17 pro max") === "1x ip12 | 1x ip17pm", items("12 17 pro max"));
    ok("chats 12-24: a count still counts ('I have 3 18 pro maxes')", items("I have 3 18 pro maxes") === "3x ip18pm", items("I have 3 18 pro maxes"));
    ok("chats 12-24: '13 64 good' stays one iPhone 13", items("13 64 good") === "1x ip13", items("13 64 good"));
    ok("chats 12-24: 'Iphone17 pro max' with no space", parseLine("Iphone17 pro max it's lock to a carrier").model === "ip17pm", JSON.stringify(parseLine("Iphone17 pro max")));
    const mp = parseLine("iPhone 15 pro 128GB iCloud unlocked sim locked");
    ok("chats 12-24: 'iCloud unlocked sim locked' is not unlocked", mp.model === "ip15p" && mp.storage === "128" && !mp.carrier, JSON.stringify(mp));
    ok("chats 12-24: 'icloud unlocked' alone says nothing of the carrier", !parseLine("iphone 15 pro 128 good icloud unlocked").carrier, "");
    ok("chats 12-24: 'unlocked' still unlocked", parseLine("iphone 15 pro 128 good unlocked").carrier === "unlocked", "");

    // two phones, "one is locked and one is unlocked".
    r = await call({ step: "dr", id: "7772501", text: "I have 2 iPhone 13 Pro Max 256 GB" });
    r = await call({ step: "dr", id: "7772501", text: "Very good condition" });
    ok("chats 12-24: then the carrier", /Are they locked to a carrier\?/.test(r.text), r.text);
    r = await call({ step: "dr", id: "7772501", text: "One is locked and one is unlocked" });
    const unl13 = await listOffer("ip13pm", "256", "good", "unlocked");
    const unk13 = await listOffer("ip13pm", "256", "good", "unknown");
    ok("chats 12-24: one priced unlocked, one locked", r.text.includes("(256GB · Good · Unlocked)") && r.text.includes("(256GB · Good · Not sure)") && r.text.includes(`$${(unl13 ?? 0) + (unk13 ?? 0)}`), r.text);
    ok("chats 12-24: the locked one is asked its IMEI", /Send the IMEI \(dial \*#06#\) so I can check the carrier\./.test(r.text), r.text);
    const total = `$${(unl13 ?? 0) + (unk13 ?? 0)}`;
    r = await call({ step: "lead", items: r.hook?.payload.items ?? "", offer: "", phone: `I'll take the ${total}.`, id: "7772501" });
    ok("chats 12-24: 'I'll take the $X' at the lot's total asks the number", /^Great\. What's the best number to text you\?$/.test(r.text) && !!r.emc, r.text);
    r = await call({ step: "dr", id: "7772502", text: "I have 3 iPhone 13 Pro Max 256 good" });
    r = await call({ step: "dr", id: "7772502", text: "one unlocked the other two locked" });
    ok("chats 12-24: 'one unlocked, the other two locked' splits 1 + 2", /• iPhone 13 Pro Max \(256GB · Good · Unlocked\) —/.test(r.text) && /• 2× iPhone 13 Pro Max \(256GB · Good · Not sure\) —/.test(r.text), r.text);

    // "16 17 and 12", then "Yes" to the storage question.
    r = await call({ step: "dr", id: "7772503", text: "16 17 and 12" });
    ok("chats 12-24: three iPhones, then one question", /Got it, 3 devices:\n\n• iPhone 16\n• iPhone 17\n• iPhone 12\n\nWhat storage are they\?/.test(r.text), r.text);
    r = await call({ step: "lead", items: r.hook?.payload.items ?? "", offer: "", phone: "Yes", id: "7772503" });
    ok("chats 12-24: 'Yes' to the lot's question asks it again, no number ask", /What storage are they\?/.test(r.text) && !/best number/.test(r.text), r.text);

    // "I'll take the $165." under the offer.
    r = await call({ step: "dr", id: "7772504", text: "iPhone 15 128 good unlocked" });
    const o15 = (r.text.match(/I can offer \$([\d,]+)/) || [])[1] || "";
    r = await call({ step: "lead", spec: "ip15~128~good~unlocked~~~~", offer: o15.replace(/,/g, ""), phone: `I'll take the $${o15}.`, id: "7772504" });
    ok("chats 12-24: 'I'll take the $X' at the offer asks the number", /^Great\. What's the best number to text you\?$/.test(r.text) && !!r.emc, r.text);
    r = await call({ step: "lead", spec: "ip15~128~good~unlocked~~~~", offer: "", phone: `I'll take the $${o15}`, id: "7772504" });
    ok("chats 12-24: …also when the hook didn't carry the offer", /^Great\. What's the best number to text you\?$/.test(r.text), r.text);
    for (const yes of ["I'll take it", "Sounds good", "deal", "Let's do it", "Acepto", "I accept"]) {
      r = await call({ step: "lead", spec: "ip15~128~good~unlocked~~~~", offer: o15.replace(/,/g, ""), phone: yes, id: "7772504" });
      ok(`chats 12-24: '${yes}' at an offer asks the number`, /^Great\. What's the best number to text you\?$/.test(r.text), r.text);
    }
    r = await call({ step: "lead", spec: "ip15~128~good~unlocked~~~~", offer: o15.replace(/,/g, ""), phone: "I'll take $900", id: "7772504" });
    ok("chats 12-24: 'I'll take $900' is a counter, not a yes", !/^Great\. What's the best number/.test(r.text), r.text);
    r = await call({ step: "lead", spec: "ip15~128~good~unlocked~~~~", offer: o15.replace(/,/g, ""), phone: "ok thanks", id: "7772504" });
    ok("chats 12-24: 'ok thanks' isn't taken as a yes", !/^Great\. What's the best number/.test(r.text), r.text);

    // no phone line.
    for (const none of ["Through here", "I don't have a phone line on", "on messenger", "Por aquí"]) {
      r = await call({ step: "lead", spec: "ip15~128~good~unlocked~~~~", offer: o15.replace(/,/g, ""), phone: none, id: "7772505" });
      ok(`chats 12-24: '${none}' at the number ask hands it over on Messenger`, /A real person will message you right here on Messenger soon\.|te escribirá aquí por Messenger/.test(r.text) && !r.emc, r.text);
    }
    r = await call({ step: "lead", spec: "ip15~128~good~unlocked~~~~", offer: o15.replace(/,/g, ""), phone: "12", id: "7772506" });
    ok("chats 12-24: the number retry no longer says 'lock it in'", /^We didn't catch a phone number there\./.test(r.text) && !/lock/i.test(r.text), r.text);

    // locked said with the device → "which carrier", no Unlocked button.
    r = await call({ step: "dr", id: "7772507", text: "Iphone17 pro max it's lock to a carrier" });
    ok("chats 12-24: 'Iphone17 pro max' starts the quote", /^iPhone 17 Pro Max\. How much storage/.test(r.text), r.text);
    r = await call({ step: "dr", id: "7772507", text: "256" });
    r = await call({ step: "dr", id: "7772507", text: "Good" });
    ok("chats 12-24: the carrier question asks which one", /^Which carrier is it locked to\?/.test(r.text) && !r.qrs.some((q) => q.caption === "Unlocked"), r.text);

    // "Locked" at the storage question, "256" again at the carrier one.
    r = await call({ step: "dr", id: "7772508", text: "17 pro max" });
    r = await call({ step: "dr", id: "7772508", text: "Locked" });
    ok("chats 12-24: 'Locked' at the storage question asks it again", /^Got it\. How much storage does it have\?/.test(r.text), r.text);
    r = await call({ step: "dr", id: "7772508", text: "256" });
    r = await call({ step: "dr", id: "7772508", text: "Very good condition" });
    ok("chats 12-24: then which carrier, no Unlocked button", /^Which carrier is it locked to\?/.test(r.text) && !r.qrs.some((q) => q.caption === "Unlocked"), r.text);
    r = await call({ step: "dr", id: "7772508", text: "256" });
    ok("chats 12-24: '256' again at the carrier question asks it again", /^Got it\. Which carrier is it locked to\?/.test(r.text), r.text);
    r = await call({ step: "dr", id: "7772508", text: "Spectrum" });
    ok("chats 12-24: then the price", /^I can offer \$/.test(r.text), r.text);

    // "512GB" again at the condition question.
    r = await call({ step: "dr", id: "7772509", text: "iPhone 13" });
    r = await call({ step: "dr", id: "7772509", text: "512" });
    r = await call({ step: "dr", id: "7772509", text: "512GB" });
    ok("chats 12-24: the storage again asks the condition again", /^Got it\. What condition is it in\?/.test(r.text), r.text);

    // "iCloud unlocked sim locked".
    r = await call({ step: "dr", id: "7772510", text: "iPhone 15 pro 128GB iCloud unlocked sim locked" });
    r = await call({ step: "dr", id: "7772510", text: "Good" });
    ok("chats 12-24: 'sim locked' asks which carrier", /^Which carrier is it locked to\?/.test(r.text), r.text);

    // "Empezar".
    r = await call({ step: "dr", id: "7772511", text: "Empezar" });
    ok("chats 12-24: 'Empezar' gets the welcome in Spanish", /^Top Cash Cellular\. Escribe o selecciona tu equipo/.test(r.text) && !/type or select/.test(r.text), r.text);
  }

  // ---- AI unavailable (2026-12-26: the credit ran out) and a seller far from Austin ----
  {
    const { fallbackReply } = await import("../app/lib/chat-fallback");
    const { saysFarFromAustin } = await import("../app/lib/far-area");
    const ctx = (o: Partial<{ contactOnFile: boolean; numberCooldown: boolean; quotes: string[] }> = {}) => ({ contactOnFile: false, numberCooldown: false, quotes: [], lot: false, area: "unknown", ...o });
    for (const s of ["The only thing is I'm in the Victoria Texas area", "I'm in Houston", "i live in san antonio", "I'm too far", "estoy en Houston", "we're near the Dallas area", "I'm not in Austin"]) ok(`far: '${s}'`, saysFarFromAustin(s), "");
    for (const s of ["I'm in the area", "I'm in Austin", "im in round rock", "I'm in a hurry", "I'm in need of cash", "I'm in Texas", "I'm in your area", "it's in good condition"]) ok(`not far: '${s}'`, !saysFarFromAustin(s), "");
    let f = fallbackReply("The only thing is I'm in the Victoria Texas area", false, 14, ctx());
    ok("AI down: a far seller gets the free label and the site", /free prepaid FedEx label/.test(f) && /topcashcellular\.com\/go/.test(f) && !/welcome to top cash/.test(f), f);
    f = fallbackReply("I just told you I have a Google pixel 8a 128 Gb good condition and unlock", false, 18, ctx({ contactOnFile: true }));
    ok("AI down: mid-chat, never asks again what they have", /a real person on our team will read this/.test(f) && !/what you've got|what have you got|welcome/.test(f), f);
    f = fallbackReply("Why do y'all keep acting me the same thing over and over again", false, 20, ctx({ contactOnFile: true }));
    ok("AI down: 'thing' is not 'hi'", !/welcome to top cash/.test(f) && /a real person/.test(f), f);
    f = fallbackReply("something", false, 0, ctx());
    ok("AI down: 'something' is not a greeting", !/welcome to top cash/.test(f), f);
    f = fallbackReply("hey", false, 0, ctx());
    ok("AI down: a real greeting at the start still gets the welcome", /^welcome to top cash\./.test(f), f);
    f = fallbackReply("my email is on file", false, 0, ctx());
    ok("AI down: 'email' is not 'mail'", !/FedEx label/.test(f), f);
    f = fallbackReply("ok what now", false, 8, ctx());
    ok("AI down: mid-chat asks for the number once, if not on file", /drop your number if you'd rather get a text\./.test(f), f);
    // Through the Messenger bot, with no AI (this harness has no key).
    r = await call({ step: "dr", id: "7772601", text: "The only thing is I'm in the Victoria Texas area" });
    ok("AI down (Messenger): a far seller gets the free label and the site", /free prepaid FedEx label/.test(r.text) && /topcashcellular\.com\/go/.test(r.text), r.text);
  }

  // ---- chats read 2026-12-27 (the week the AI credit ran out) ----
  {
    const mp = parseLine("14 pro max256");
    ok("chats 12-27: '14 pro max256' is a 14 Pro Max with 256GB", mp.model === "ip14pm" && mp.storage === "256", JSON.stringify(mp));
    ok("chats 12-27: 'iPhone 15 128mb' is 128GB", parseLine("iPhone 15 128mb").storage === "128", JSON.stringify(parseLine("iPhone 15 128mb")));
    r = await call({ step: "dr", id: "7772701", text: "iPhone 15 Locked" });
    r = await call({ step: "dr", id: "7772701", text: "128mb" });
    ok("chats 12-27: '128mb' answers the storage question", /What condition is it in\?/.test(r.text), r.text);
    // "I have a 17 pro max new silver how much ?" went to the AI, which was down.
    r = await call({ step: "dr", id: "7772702", text: "I have a 17 pro max new silver how much ?" });
    ok("chats 12-27: a price question naming one phone starts the menu", /iPhone 17 Pro Max\. How much storage does it have\?/.test(r.text), r.text);
    r = await call({ step: "dr", id: "7772703", text: "is the 17 pro max worth more than the 16?" });
    ok("chats 12-27: a comparison question still goes to the AI", !/How much storage does it have\?/.test(r.text), r.text);
    // "I don't remember" at the storage question, then a broken screen.
    r = await call({ step: "dr", id: "7772704", text: "iPhone 17 pro max" });
    r = await call({ step: "dr", id: "7772704", text: "I don't remember" });
    ok("chats 12-27: 'I don't remember' gets the storage help", /Open Settings > General > About/.test(r.text), r.text);
    r = await call({ step: "dr", id: "7772704", text: "I can't look it up cause my screen is broken" });
    ok("chats 12-27: a broken screen mid-menu goes to a real person", /I'm not too sure on that one\. Is it the front or the back/.test(r.text) && /iPhone 17 Pro Max/.test(r.text), r.text);
    // Nobody followed up.
    r = await call({ step: "dr", id: "7772705", text: "Nobody ever texted me about the phones and 2 ipads" });
    ok("chats 12-27: 'nobody ever texted me' is flagged, not promised again", /I just flagged this to a real person/.test(r.text), r.text);
    ok("chats 12-27: that reply leaves no hook open (the quiet rule itself is checked in test-handoff-quiet)", !r.emc, JSON.stringify(r.emc || null));
    r = await call({ step: "dr", id: "7772706", text: "Hola, me kede esperando" });
    ok("chats 12-27: the Spanish seller hears it in Spanish", /acabo de avisarle a una persona/.test(r.text), r.text);
    // AI down: a Spanish question gets Spanish backup words (an English reply went out 2026-12-26).
    r = await call({ step: "dr", id: "7772707", text: "Hola tú puedes desbloquear un celular que esté con una compañía iPhone ?" });
    ok("chats 12-27: AI down, a Spanish question gets a Spanish backup reply", !/we buy iPhones|drop your number/.test(r.text) && /compramos|deja tu número/.test(r.text), r.text);
    // "It's unlocked" typed under an unlocked offer shows the offer again, not "no quote on the table".
    const o15u = await listOffer("ip15", "128", "good", "unlocked");
    r = await call({ step: "lead", spec: "ip15~128~good~unlocked~~~~", offer: String(o15u ?? ""), phone: "It's unlocked", id: "7772708" });
    ok("chats 12-27: 'It's unlocked' under an unlocked offer shows the offer again", /I can offer \$/.test(r.text) && /Unlocked/.test(r.text), r.text);
  }

  // ---- older chats read 2026-12-27 (Dec 15-24) ----
  {
    let mp = parseLine("two iPhone 16 e still in the box");
    ok("chats 12-27b: '16 e' is the 16e", mp.model === "ip16e" && mp.qty === 2, JSON.stringify(mp));
    mp = parseLine("Iphone 16 is brand new condition has no defects good as new with the battery over 95 percent");
    ok("chats 12-27b: 'brand new condition … good as new' is Like New, not Good", mp.model === "ip16" && mp.condition === "mint", JSON.stringify(mp));
    mp = parseLine("sealed, brand new condition iphone 16 128");
    ok("chats 12-27b: 'sealed, brand new condition' stays sealed", mp.condition === "sealed", JSON.stringify(mp));
    mp = parseLine("iPhone 17e 256");
    ok("chats 12-27b: the 17e is on the board", mp.model === "ip17e" && mp.storage === "256", JSON.stringify(mp));
    r = await call({ step: "dr", id: "7772801", text: "And a brand new 17e how much would you give me" });
    ok("chats 12-27b: 'brand new 17e how much' starts the menu", /iPhone 17e\./.test(r.text), r.text);
    // A lock the seller can't open: no menu, the team prices it by hand (the AI says so; here it is down).
    r = await call({ step: "dr", id: "7772802", text: "15 and I cloud locked" });
    ok("chats 12-27b: '15 and I cloud locked' does not start the menu", !!r.text && !/How much storage/.test(r.text), r.text);
    r = await call({ step: "dr", id: "7772803", text: "iPhone 15 great condition passcode lock" });
    ok("chats 12-27b: 'passcode lock' does not start the menu", !!r.text && !/How much storage|What condition/.test(r.text), r.text);
    r = await call({ step: "dr", id: "7772804", text: "iPhone 15 great condition unlocked" });
    ok("chats 12-27b: a plain 'unlocked' still starts the menu", /How much storage does it have\?/.test(r.text), r.text);
    // Where are you located, with the AI down.
    r = await call({ step: "dr", id: "7772805", text: "Where are you located" });
    ok("chats 12-27b: AI down, 'where are you located' still gets an answer", /austin|meet/i.test(r.text), r.text);
  }

  // ---- Bodie's chat, 2026-12-27: "Can't erase the content." at the condition question ----
  // The AI was down and the generic backup reply left him stuck. He doesn't
  // have to erase it: say so and ask the same question again.
  {
    r = await call({ step: "dr", id: "7772901", text: "iPhone 15 Locked" });
    r = await call({ step: "dr", id: "7772901", text: "128GB" });
    ok("erase: the condition question is waiting", /^What condition is it in\?$/.test(r.text), r.text);
    r = await call({ step: "dr", id: "7772901", text: "Can’t erase the content." });
    ok("erase: 'can't erase the content' → no need to, Apple ID password, the same question again", /^No need to erase it yourself — we wipe it together when we meet\. Just have your Apple ID password handy so Find My can come off\. What condition is it in\?$/.test(r.text) && r.qrs.some((q) => q.payload.condition === "good"), r.text);
    r = await call({ step: "dr", id: "7772901", text: "Good" });
    ok("erase: then the answer carries on to the carrier", /Which carrier is it locked to\?|locked to a carrier/.test(r.text), r.text);
    r = await call({ step: "dr", id: "7772902", text: "Galaxy S24" });
    r = await call({ step: "dr", id: "7772902", text: "128" });
    r = await call({ step: "dr", id: "7772902", text: "I can't factory reset it" });
    ok("erase: a Samsung hears Google account, not Apple ID", /Google account password/.test(r.text) && /What condition is it in\?$/.test(r.text), r.text);
    r = await call({ step: "dr", id: "7772903", text: "iPhone 15 pro" });
    r = await call({ step: "dr", id: "7772903", text: "256" });
    r = await call({ step: "dr", id: "7772903", text: "I already wiped it" });
    ok("erase: 'I already wiped it' is not the erase help", !/No need to erase/.test(r.text), r.text);
    r = await call({ step: "dr", id: "7772904", text: "Empezar" });
    r = await call({ step: "dr", id: "7772904", text: "iPhone 15" });
    r = await call({ step: "dr", id: "7772904", text: "128" });
    r = await call({ step: "dr", id: "7772904", text: "No puedo borrar el contenido" });
    ok("erase: in Spanish", /^No hace falta que lo borres tú/.test(r.text) && /¿En qué condición está\?$/.test(r.text), r.text);
    r = await call({ step: "dr", id: "7772905", text: "iPhone 15" });
    r = await call({ step: "dr", id: "7772905", text: "128" });
    r = await call({ step: "dr", id: "7772905", text: "I can't erase it, I forgot my Apple ID password" });
    ok("erase: 'forgot my Apple ID password' is still the lock handoff, not the erase help", !/No need to erase/.test(r.text) && !/What condition/.test(r.text), r.text);
    r = await call({ step: "dr", id: "7772906", text: "IPhone 14 pro max 1TB factory unlocked" });
    ok("erase: 'factory unlocked' is not an erase question", /What condition is it in\?$/.test(r.text) && !/No need to erase/.test(r.text), r.text);
    // AI down and no question waiting: the backup reply still says they don't have to.
    r = await call({ step: "ai", id: "7772907", text: "Can't erase the content" });
    ok("erase: AI down, the backup reply says they don't have to", /don't have to erase it first/.test(r.text), r.text);
    r = await call({ step: "dr", id: "7772908", text: "Empezar" });
    r = await call({ step: "dr", id: "7772908", text: "No puedo borrar el contenido" });
    ok("erase: AI down, the Spanish backup reply too", /no tienes que borrarlo antes/.test(r.text), r.text);
  }

  // ---- chats read 2026-12-28: smaller carriers typed at the carrier question ----
  {
    let r = await call({ step: "dr", id: "7772909", text: "iPhone 15" });
    r = await call({ step: "dr", id: "7772909", text: "128" });
    r = await call({ step: "dr", id: "7772909", text: "Good" });
    r = await call({ step: "dr", id: "7772909", text: "Consumer Cellular" });
    ok("chats 12-28: 'Consumer Cellular' at the carrier question is priced at the other-carrier tier", /^I can offer \$/.test(r.text) && /Other carrier/.test(r.text), r.text);
    r = await call({ step: "dr", id: "7772910", text: "iPhone 15" });
    r = await call({ step: "dr", id: "7772910", text: "128" });
    r = await call({ step: "dr", id: "7772910", text: "Good" });
    r = await call({ step: "dr", id: "7772910", text: "Total wireless" });
    ok("chats 12-28: 'Total wireless' too", /^I can offer \$/.test(r.text) && /Other carrier/.test(r.text), r.text);
    r = await call({ step: "dr", id: "7772911", text: "iPhone 15 128 good straight talk" });
    ok("chats 12-28: a one-line quote with 'straight talk' is priced at the other-carrier tier", /^I can offer \$/.test(r.text) && /Other carrier/.test(r.text), r.text);
  }

  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
main();
