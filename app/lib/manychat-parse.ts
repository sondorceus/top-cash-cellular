// =========================================================================
// Typed-device parser for the Messenger wizard's fast path.
// =========================================================================
// A seller who doesn't want to tap seven buttons types the whole thing in one
// message — "iPhone 15 Pro 256 good unlocked" — or a list, one device per
// line, for a bulk lot ("3x iPhone 14 128 good att"). This turns each line
// into the same answers the buttons would have collected. It only ever fills
// in what the seller actually said: anything missing stays undefined and the
// wizard asks for it with buttons (single device) or flags it (bulk). It never
// guesses a storage, condition or carrier, so it can never quote a price the
// seller's own words don't support.
// =========================================================================
import { BOARD_MODELS, storageKeysFor, type BoardModel, type GoStep } from "../go/board";
import { OPEN_BOX } from "./open-box";

export type ParsedItem = {
  qty: number;
  raw: string;
  model?: string;
  storage?: string; condition?: string; carrier?: string; opt?: string;
};

// Words that pick a variant inside a line. If the seller typed one that the
// candidate model's name doesn't have, it's a different model — reject it
// ("ipad pro 11" must not land on the plain iPad 11th Gen).
const VARIANT = new Set(["pro", "max", "plus", "ultra", "fe", "edge", "air", "mini", "duo", "slim", "lite", "oled"]);
// Name words a seller routinely leaves out.
const OPTIONAL = new Set(["iphone", "galaxy", "samsung", "apple", "gen", "nintendo"]);

function norm(text: string): string {
  return text
    .toLowerCase()
    // Accents off, so Spanish words match however they're typed.
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[“”″"]/g, " ")
    .replace(/\(.*?\)/g, " ")
    .replace(/at\s*&\s*t/g, "att")
    .replace(/t[\s-]?mobile/g, "tmobile")
    .replace(/wi[\s-]?fi/g, "wifi")
    // A used phone "like brand new" is Like New, not sealed.
    .replace(/like\s+brand\s+new/g, "like new")
    .replace(/brand\s+new/g, "sealed")
    // Damage that is NOT there: "no crack at all", "no cracks or scratches",
    // "isn't cracked", "sin rayones". A seller who said "No crack at all" was
    // priced as Broken / Cracked and blocked the page (2026-12-12).
    .replace(/\b(?:no|not|zero|without|w\/o|never(?:\s+been)?|isn['’]?t|is\s+not|sin|no\s+tiene)\s+(?:any\s+|a\s+single\s+|one\s+|ningun[oa]?s?\s+)?(?:cracks?|cracked|scratch(?:es|ed)?|scuffs?|scuffed|dents?|dented|dings?|chips?|chipped|marks?|damages?|damaged|broken|rayones|rayaduras?|golpes|quebraduras?|danos)(?:\s*(?:,|or|and|nor|\/|ni|o|y)\s*(?:no\s+|any\s+|sin\s+)?(?:cracks?|cracked|scratch(?:es|ed)?|scuffs?|scuffed|dents?|dented|dings?|chips?|chipped|marks?|damages?|damaged|broken|rayones|rayaduras?|golpes|quebraduras?|danos))*(?:\s+(?:at\s+all|anywhere|on\s+it|whatsoever))?/g, " clean ")
    .replace(/\bnothing\s+(?:is\s+)?wrong(?:\s+with\s+it)?/g, " clean ")
    // "not locked", "no it's not locked and paid off": the carrier question
    // says "Paid off and unlocked: tap Unlocked", so both mean Unlocked.
    .replace(/\b(?:not|isn['’]?t|is\s+not|no\s+longer|never)\s+(?:carrier[\s-]+)?locked\b/g, " unlocked ")
    // "Is no looked" (2026-12-15): "locked" mistyped.
    .replace(/\b(?:not?|isn['’]?t|is\s+not?)\s+look(?:ed)?\b/g, " unlocked ")
    // "Paid off, but locked by carrier" is locked, not unlocked (2026-12-15).
    .replace(/\bpaid\s*off\b[^.;\n]{0,25}?\b(?:but|yet|still)\s+(?:it['’]?s\s+|is\s+)?(?:still\s+)?(?:carrier[\s-]+)?locked\b/g, " locked ")
    .replace(/\bpaid\s*off\b/g, " unlocked ")
    // A sealed box, the way sellers say it: "closed", "never opened",
    // "not opened", "never activated", "BNIB".
    .replace(/\b(never|not|un)[\s-]*(been\s+)?open(ed)?(\s+(or|nor|and)\s+(activated|used))?\b/g, "sealed")
    .replace(/\b(never|not)\s+(been\s+)?activated\b/g, "sealed")
    .replace(/\b(closed|bnib|nib|unactivated|factory\s+sealed|shrink\s*wrapped|in\s+(the\s+)?plastic)\b/g, "sealed")
    .replace(/like\s+news?\b/g, "mint")
    // "brand new condition has no defects good as new" was read as Good, the
    // lowest word winning (2026-12-16). Said of a used phone, both mean Like New.
    .replace(/\bgood\s+as\s+new\b/g, "mint")
    .replace(/\b(?<!sealed[\s,]+)(?:brand\s+)?new\s+condition\b/g, "mint")
    // Spanish, in the seller's own words.
    .replace(/como\s+nuev[oa]s?/g, "mint")
    // "Nuevo" alone is not "sealed": "Está nuevo" came from a seller who had used
    // the phone two months, and it was priced sealed (2026-12-10). It reads as
    // "new", and the condition question then asks sealed or opened.
    // "The 16 isn't sealed" was read as sealed (2026-12-18). Negated, it is
    // an opened phone: no condition, so the condition question is asked.
    .replace(/\b(?:is\s*n['’]?t|isnt|is\s+not|not|no\s+longer|was\s*n['’]?t|wasnt|was\s+not|no\s+est[aá])\s+(?:sealed|sellad[oa])\b/g, "opened")
    .replace(/\bnuev[oa]s?\s+en\s+(?:su\s+)?caja\b/g, "sealed")
    .replace(/\b(sellad[oa]s?|sin\s+abrir)\b/g, "sealed")
    .replace(/\bnuev[oa]s?\b/g, "new")
    .replace(/\b(buen[oa]s?|buen\s+estado)\b/g, "good")
    .replace(/\b(regular|rayad[oa]s?|usad[oa]s?)\b/g, "fair")
    .replace(/\b(rot[oa]s?|quebrad[oa]s?|estrellad[oa]s?|danad[oa]s?)\b/g, "broken")
    .replace(/\b(desbloquead[oa]s?|liberad[oa]s?|libres?)\b/g, "unlocked")
    .replace(/play\s*station\s*(\d)/g, "playstation $1")
    .replace(/\bps\s*(\d)/g, "playstation $1")
    // Plurals, as people say them for a lot: "pro maxes", "iphones", "15s".
    .replace(/\b(max|plus)es\b/g, "$1")
    .replace(/\b(pro|max|ultra|mini|air|iphone|ipad|macbook|phone|fold|flip|watch)s\b/g, "$1")
    // "I phone 11", and "phone 18 pro max" with the i left off.
    .replace(/\bi\s+phone\b/g, "iphone")
    // "Iphone17 pro max" with no space went to the AI (2026-12-21).
    .replace(/\b(iphone|ipad|pixel|galaxy)(\d{1,2})/g, "$1 $2")
    // "two iPhone 16 e still in the box" was read as two iPhone 16s (2026-12-23).
    .replace(/\b(1[5-9])\s+e\b/g, "$1e")
    // Apple calls it the "iPhone Air"; the board says "iPhone 17 Air".
    // "iPhone Air 256gb" was not read, went to the AI, and was priced with
    // no carrier question (2026-12-18).
    .replace(/\biphone\s+air\b/g, "iphone 17 air")
    .replace(/\bphone\s+(1[1-9]|[6-9]|se)\b/g, "iphone $1")
    .replace(/\b(s?\d{2})s\b/g, "$1")
    .replace(/pro\s*max/g, "pro max")
    // Pro Max as it gets mistyped: "15 Prax" was read as a plain iPhone 15 (2026-12-13).
    .replace(/\b(\d{2})\s*(?:prax|promx|promac|promaz|promas|pormax|por\s+max|pro\s+(?:mx|maz|mas|mac))\b/g, "$1 pro max")
    .replace(/\b(\d{2})\s*pm\b/g, "$1 pro max")
    // "14 pro max256" was read as a 14 Pro with no storage (2026-12-26): a
    // size glued to the model word is split off it.
    .replace(/\b(max|pro|plus|mini|air|ultra|fe|xl|fold|flip)(\d{2,4})\b/g, "$1 $2")
    // "128mb" is 128GB mistyped: no phone comes in megabytes (2026-12-26).
    .replace(/\b(64|128|256|512)\s*mb\b/g, "$1gb")
    .replace(/\b(s\d{2})\s*u\b/g, "$1 ultra")
    .replace(/\b(s\d{2})\s*\+/g, "$1 plus")
    .replace(/\+/g, " plus ")
    .replace(/\b(\d+)\s*(?:gb|gig|gigs)\b/g, "$1gb")
    .replace(/\b(\d{2,4})\s*g\b/g, "$1gb")
    .replace(/\b(\d)\s*(?:tb|tera|t)\b/g, "$1tb")
    .replace(/\b(\d+)(?:st|nd|rd|th)\b/g, "$1")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const MODEL_TOKENS: { m: BoardModel; need: string[]; all: Set<string> }[] = BOARD_MODELS.map((m) => {
  const all = norm(m.label).split(" ").filter(Boolean);
  return { m, need: all.filter((t) => !OPTIONAL.has(t)), all: new Set(all) };
});

function matchModel(tokens: Set<string>): { m: BoardModel; used: Set<string> } | null {
  let best: { m: BoardModel; used: Set<string>; n: number } | null = null;
  // A watch is never a phone: "series 12 apple watch, 46mm" was quoted as an
  // iPhone 12 (2026-12-14).
  const watch = tokens.has("watch") || tokens.has("series") || [...tokens].some((t) => /^\d{2}mm$/.test(t));
  for (const c of MODEL_TOKENS) {
    if (!c.need.length || !c.need.every((t) => tokens.has(t))) continue;
    // A variant word the seller typed that this model lacks → not this model.
    let clash = false;
    for (const t of tokens) if (VARIANT.has(t) && !c.all.has(t)) { clash = true; break; }
    if (clash) continue;
    // Brand sanity: "iphone" typed can't be a Galaxy/iPad and vice versa.
    if (tokens.has("iphone") && !c.all.has("iphone")) continue;
    if (tokens.has("ipad") && !c.all.has("ipad")) continue;
    if (watch && !c.all.has("watch")) continue;
    if ((tokens.has("galaxy") || tokens.has("samsung")) && !c.all.has("galaxy")) continue;
    if (!best || c.need.length > best.n) best = { m: c.m, used: new Set(c.need), n: c.need.length };
  }
  return best;
}

// Lowest tier first: "new screen, cracked back" is broken, "clean but
// scratched" is fair. "new"/"clean" alone are not a condition ("new to
// selling" priced a used phone as sealed).
const CONDITION_WORDS: [string, string[]][] = [
  ["broken", ["broken", "cracked", "crack", "shattered", "damaged", "bad"]],
  ["fair", ["fair", "scratched", "scratches", "worn", "rough"]],
  ["good", ["good", "great"]],
  ["mint", ["mint", "excellent", "perfect", "flawless", "pristine", "like new"]],
  ["sealed", ["sealed", "unopened", "brand new", "new in box", "bnib"]],
];
// New, out of its box and never used: its own condition (open-box.ts), not
// Like New and not sealed. "Never used" about a phone the seller also calls
// sealed stays sealed; "open box" always means it was opened. A wear word
// (good, fair, cracked) wins over both.
const NEVER_USED = /\b(?:never\s+(?:been\s+)?used|unused|not\s+(?:been\s+)?used|have\s*n['’]?t\s+used|sin\s+usar|sin\s+uso|sin\s+estrenar|nunca\s+(?:lo\s+|la\s+|se\s+)?(?:he\s+|ha\s+)?usad[oa]|no\s+(?:lo\s+|la\s+|se\s+)?(?:he\s+|ha\s+)usad[oa])\b/;
const BOX_OPEN = /\b(?:open(?:ed)?[\s-]+box|box\s+(?:is\s+|was\s+|has\s+been\s+|got\s+)?open(?:ed)?|caja\s+abierta|abri\s+la\s+caja)\b/;
const SEALED_WORD = /\b(?:sealed|unopened|(?:never|not)\s+(?:been\s+)?opened|shrink\s*wrap\w*|in\s+(?:the\s+)?plastic|bnib|nib|sellad[oa]s?|sin\s+abrir)\b/;
const NOT_SEALED_WORD = /\b(?:is\s*n['’]?t|isnt|is\s+not|not|no\s+longer|was\s*n['’]?t|wasnt|was\s+not|no\s+esta)\s+(?:sealed|sellad[oa])\b/g;
// `condition`: what the same words read as on the normal ladder, if anything.
export function openBoxSaid(text: string, condition?: string): boolean {
  if (condition === "good" || condition === "fair" || condition === "broken") return false;
  const t = String(text || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (NEVER_USED.test(t)) return !SEALED_WORD.test(t.replace(NOT_SEALED_WORD, " "));
  return BOX_OPEN.test(t) && condition !== "mint";
}
// The same reading as the quote engine's canonicalCarrier: "t mobile",
// "at&t" and "at t" used to fall through to "other" (the prepaid tier).
const CARRIER_WORDS: [string, RegExp][] = [
  ["unlocked", /\bunlock/],
  ["tmobile", /\bt[\s_-]?mobile\b|\btmo\b|\bmetro\b/],
  ["att", /\bat\s*&\s*t\b|\bat\s+t\b|\batt\b|\bcricket\b/],
  ["verizon", /\bverizon\b|\bvzw\b|\bvisible\b/],
  ["other", /\b(boost|sprint|xfinity|spectrum|tracfone|straight ?talk|mint(?: mobile)?|google fi|total (?:wireless|by verizon)|consumer cellular|us cellular|simple mobile|ultra mobile|lyca(?:mobile)?|red pocket|tello|us mobile|h2o|page plus|assurance|safelink|q ?link)\b/],
];

const ICLOUD_WORDS = /\b(?:not\s+)?(?:icloud|i\s+cloud|apple\s+id|activation)\s+(?:is\s+)?(?:un)?lock(?:ed)?\b/g;
const SIM_LOCKED = /\b(?:sim|carrier|network)\s+lock(?:ed)?\b|\block(?:ed)?\s+(?:to|by|with)\s+(?:a\s+|the\s+)?carrier\b/;
// Locked to a carrier, which one not said: "it's lock to a carrier",
// "sim locked", "carrier locked". The wizard then asks which carrier.
export function saysCarrierLocked(text: string): boolean {
  const t = ` ${norm(text).replace(ICLOUD_WORDS, " ")} `;
  if (/ unlock/.test(t)) return false;
  return SIM_LOCKED.test(t) || / (?:it s|its|it is|phone is|is) lock(?:ed)? / .test(t) || / bloquead[oa] /.test(t);
}

const COUNT_WORDS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6 };

export function parseLine(line: string): ParsedItem {
  let raw = line.trim();
  // Quantity: "3x …", "3 x …", "… x3", "qty 3".
  let qty = 1;
  const q = raw.match(/^\s*(\d{1,3})\s*[x×]\s+/i) || raw.match(/\s[x×]\s*(\d{1,3})\s*$/i) || raw.match(/\bqty:?\s*(\d{1,3})\b/i);
  if (q) { qty = Math.max(1, Math.min(999, parseInt(q[1], 10))); raw = raw.replace(q[0], " "); }

  let tokens = new Set(norm(raw).split(" ").filter(Boolean));
  let hit = matchModel(tokens);
  // A count said in words: "I have 3 18 pro maxes", "2 iphone 15", "two ps5".
  // Only taken when what's left still names a model, so "13 64 good" stays an iPhone 13.
  if (!q) {
    const c = raw.match(/(?:^|\b(?:have|got|selling|sell|with|tengo|vendo|son)\s+)(\d{1,2}|two|three|four|five|six|seven|eight|nine|ten|dos|tres|cuatro|cinco|seis)\s+(?=(?:iphones?|galaxy|samsung|ipads?|macbooks?|xbox|switch|playstation|ps\s?\d|s?\d{2}s?\b))/i);
    if (c) {
      const n = COUNT_WORDS[c[1].toLowerCase()] ?? parseInt(c[1], 10);
      const t2 = new Set(norm(raw.replace(c[0], " ")).split(" ").filter(Boolean));
      const h2 = matchModel(t2);
      // "16 17" answering "what model?" is two iPhones, not sixteen
      // iPhone 17s (2026-12-21): an iPhone number with no word before it,
      // right before another bare number, is a model, not a count.
      const modelNumber = /^\d+$/.test(c[1]) && n >= 11 && n <= 18 && /^\s*\d/.test(c[0]) && /^\s*\d{1,2}\s+\d{2}\b/.test(raw);
      if (n >= 1 && h2 && !modelNumber) { qty = n; tokens = t2; hit = h2; }
    }
  }
  const item: ParsedItem = { qty, raw: line.trim() };
  if (!hit) return item;
  const entry = hit.m;
  item.model = entry.id;
  const steps = entry.steps as GoStep[];
  const rest = [...tokens].filter((t) => !hit.used.has(t));
  const restText = ` ${rest.join(" ")} `; // the leftover words as a phrase, for "t mobile" / "like new"

  if (steps.includes("storage") && entry.cat !== "macbook") {
    const keys = storageKeysFor(entry.id);
    for (const t of rest) {
      const m = t.match(/^(\d+)(gb|tb)?$/);
      if (!m) continue;
      const key = m[2] === "tb" ? `${m[1]}tb` : m[1] === "1024" ? "1tb" : m[1];
      if (keys.includes(key)) { item.storage = key; break; }
    }
  }
  if (steps.includes("condition")) {
    const allowMint = entry.conditions !== 4;
    for (const [key, words] of CONDITION_WORDS) {
      if (key === "mint" && !allowMint) continue;
      if (words.some((w) => restText.includes(` ${w} `))) { item.condition = key; break; }
    }
    if (openBoxSaid(raw, item.condition)) item.condition = OPEN_BOX;
  }
  if (steps.includes("carrier")) {
    // "iCloud unlocked sim locked" was priced as unlocked (2026-12-16):
    // the iCloud words say nothing about the carrier, and "sim locked"
    // means locked to one (which, the wizard asks).
    const carrierText = restText.replace(ICLOUD_WORDS, " ");
    const simLocked = SIM_LOCKED.test(carrierText);
    for (const [key, re] of CARRIER_WORDS) {
      if (key === "unlocked" && simLocked) continue;
      if (re.test(carrierText)) { item.carrier = key; break; }
    }
  }
  if (steps.includes("connectivity")) {
    if (rest.some((t) => ["cellular", "lte", "5g", "sim"].includes(t))) item.opt = "cellular";
    else if (rest.includes("wifi")) item.opt = "wifi";
  }
  if (steps.includes("disc")) {
    if (rest.includes("digital")) item.opt = "digital";
    else if (rest.includes("disc") || rest.includes("disk")) item.opt = "disc";
  }
  return item;
}

// Several models run together on one line with nothing between them:
// "I have 18 pro max 2 17 pro max verizon". A new device starts where a count,
// a brand word, or a model number with its variant ("17 pro") begins — and
// only if what came before it already names a model, so "iPhone 15 Pro 256"
// and "iPhone 13 with iPhone box" stay one device.
const STARTS_DEVICE = /^(?:(?:\d{1,2}|two|three|four|five|six|seven|eight|nine|ten|dos|tres|cuatro|cinco|seis)\s*x?\s+)?(?:(?:i\s?phones?|ipads?|galaxy|samsung|macbooks?|playstation|ps\s?\d|xbox|switch|pixel)\b|s?\d{2}s?\s+(?:pro|max|plus|mini|ultra|fe|e)\b)/i;
function splitModels(line: string): ParsedItem[] {
  const words = line.split(/\s+/).filter(Boolean);
  const cuts: number[] = [0];
  for (let k = 1; k < words.length; k++) {
    if (!STARTS_DEVICE.test(words.slice(k).join(" "))) continue;
    const last = cuts[cuts.length - 1];
    if (parseLine(words.slice(last, k).join(" ")).model) cuts.push(k);
  }
  // The tail has to name a model too; if it doesn't, it belongs to the one before.
  while (cuts.length > 1 && !parseLine(words.slice(cuts[cuts.length - 1]).join(" ")).model) cuts.pop();
  if (cuts.length < 2) return [];
  return cuts.map((c, i) => parseLine(words.slice(c, cuts[i + 1] ?? words.length).join(" ")));
}

// "15 pro max 256 and 15 plus 256, both locked to T-Mobile": a spec said once
// for "both" / "all" belongs to every device on the line, not only the last
// one (2026-12-12). Only a value nobody on the line contradicts is shared.
function shareBoth(line: string, parts: ParsedItem[]): ParsedItem[] {
  if (!/\b(both|all|each|ambos|todos|los\s+dos|las\s+dos)\b/i.test(line)) return parts;
  for (const k of ["storage", "condition", "carrier"] as const) {
    const vals = new Set(parts.map((p) => p[k]).filter(Boolean));
    if (vals.size !== 1) continue;
    const v = [...vals][0]!;
    for (const p of parts) {
      if (p[k] || !p.model) continue;
      if (k === "storage" && !storageKeysFor(p.model).includes(v)) continue;
      p[k] = v;
    }
  }
  return parts;
}

const MODEL_NUMBER_LIST = /^\s*(?:i\s?phones?\s+)?((?:1[1-8])(?:\s*(?:,|\/|&|\band\b|\by\b)?\s*(?:i\s?phone\s+)?1[1-8])+)\s*[.!]*\s*$/i;
// Split a typed message into device lines. Newlines and semicolons always
// split; commas / "and" split only when every piece names a model (so
// "iPhone 15, 256, good" stays one device).
export function parseTyped(text: string): ParsedItem[] {
  const hard = text.split(/[\r\n;]+|\\n/).map((s) => s.trim()).filter(Boolean);
  const out: ParsedItem[] = [];
  for (const line of hard) {
    // "16 17 and 12" answering "what model?": three iPhones (2026-12-21,
    // it was read as sixteen iPhone 17s and an iPhone 12).
    const bare = line.match(MODEL_NUMBER_LIST);
    if (bare) {
      const nums = bare[1].match(/\d{2}/g) || [];
      const parts = nums.map((n) => parseLine(`iphone ${n}`));
      if (nums.length > 1 && parts.every((p) => p.model)) { out.push(...parts); continue; }
    }
    const soft = line.split(/,|\s+and\s+|\s+&\s+/i).map((s) => s.trim()).filter(Boolean);
    if (soft.length > 1) {
      const parts = soft.map(parseLine);
      if (parts.every((p) => p.model)) { out.push(...shareBoth(line, parts)); continue; }
    }
    const run = splitModels(line);
    if (run.length > 1) { out.push(...shareBoth(line, run)); continue; }
    const p = parseLine(line);
    // "Two iPhone 13s one is cracked on the back": the condition is ONE of
    // them; both were priced cracked (2026-12-10).
    if (p.model && p.qty > 1 && p.condition && /\b(?:one|1|uno|una)\s+(?:of\s+(?:them|the\s+two|those)\s+|de\s+ellos\s+)?(?:is|has|got|was|tiene|est[aá])\b/i.test(line)) {
      out.push({ ...p, qty: 1 }, { ...p, qty: p.qty - 1, condition: undefined });
      continue;
    }
    out.push(p);
  }
  return out.slice(0, 40);
}

// "It's clean", "no cracks at all", "nothing wrong with it": no damage named,
// and no other condition word. Not a condition in a typed line ("new"/"clean"
// alone aren't), but it answers the condition QUESTION: Good.
export function saysClean(text: string): boolean {
  const t = ` ${norm(text)} `;
  if (!/ clean /.test(t)) return false;
  return !CONDITION_WORDS.some(([, words]) => words.some((w) => t.includes(` ${w} `)));
}

// Which category the seller seems to mean when no exact model matched —
// lets the wizard jump to that category's buttons instead of starting over.
export function guessCategory(text: string): "iphone" | "galaxy" | "ipad" | "console" | "macbook" | null {
  const t = norm(text);
  if (/\biphone\b/.test(t)) return "iphone";
  if (/\b(galaxy|samsung|s2\d)\b/.test(t)) return "galaxy";
  if (/\bipad\b/.test(t)) return "ipad";
  if (/\b(macbook|mac)\b/.test(t)) return "macbook";
  if (/\b(playstation|xbox|switch|nintendo)\b/.test(t)) return "console";
  return null;
}
