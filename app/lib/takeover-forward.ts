// While the bot is quiet on a Messenger chat (the owner took it over, or the
// deal was handed to him), what the seller writes reaches nobody unless it is
// passed on: the console does not buzz, and the owner answers from Facebook's
// own app. Owner 2026-12-09: the bot was talking over closed deals; now it
// stays quiet and this forwards the seller's words instead.
//
// Every message posts to the team rail (high, no buzz). The owner's phone gets
// at most one text per chat every 30 minutes, so a seller typing ten short
// lines does not mean ten texts.
import { notifyOwnerSms } from "./owner-sms";
import { rateLimit } from "./rate-limit";

const MC_API = "https://missioncontrolsdjg-production.up.railway.app";
const MC_KEY = process.env.MC_API_KEY || "";

// Seller-typed text: no brackets (the lead parser acts on bracketed tags), no
// line breaks, no outside links, bounded.
export function cleanSellerText(s: string): string {
  return String(s || "")
    .replace(/https?:\/\/\S+/gi, (u) => (/^https?:\/\/(www\.)?topcashcellular\.com(\/|$)/i.test(u) ? u : "(link removed)"))
    .replace(/[\[\]]|[^\S ]/g, " ")
    .replace(/ {2,}/g, " ")
    .trim()
    .slice(0, 400);
}

export async function forwardSellerMessage(sid: string, text: string, why: "handoff" | "takeover" | "back"): Promise<void> {
  const said = cleanSellerText(text);
  if (!said || !sid.startsWith("fbm-")) return;
  const link = `https://topcashcellular.com/admin/chats?session=${sid}`;
  // "back": a seller he was talking to hours ago came back with a greeting or
  // meetup talk; the bot held the chat for him (flow route, continuationTurn).
  const lead = why === "handoff" ? "deal already handed to you, bot is quiet" : why === "back" ? "a seller you were talking to is back, the bot is holding the chat for you" : "you have this chat, bot is quiet";
  const jobs: Promise<unknown>[] = [];
  if (MC_KEY) {
    jobs.push(fetch(`${MC_API}/api/comms`, {
      method: "POST",
      headers: { "x-api-key": MC_KEY, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(5000),
      body: JSON.stringify({
        from: "topcash-web",
        fromName: "Top Cash Cellular Chat",
        role: "system",
        body: `[CHAT SELLER WROTE] sess:${sid} · ${lead} · seller: "${said}"\nopen chat: ${link}`,
        tags: ["chat-seller-wrote", `sess-${sid}`],
        priority: "high",
      }),
    }).catch(() => {}));
  }
  if (rateLimit(`takeover-fwd:${sid}`, 1, 30 * 60_000).ok && rateLimit("takeover-fwd:global", 20, 10 * 60_000).ok) {
    jobs.push(notifyOwnerSms(`${why === "back" ? "↩️" : "💬"} Messenger seller wrote (${lead}): "${said.slice(0, 200)}"\nOpen chat: ${link}`).catch(() => false));
  }
  await Promise.all(jobs);
}
