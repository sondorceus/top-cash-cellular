// Pictures a Messenger seller sends (owner 2026-12-19: "reading pictures").
//
// ManyChat hands a photo, sticker, voice note or video over as its Facebook
// CDN link in the typed-text field. Every one of them used to become the text
// "(sent a photo)", and the AI told the seller that pictures don't open on
// its end ("Pictures don't open on my end — what storage is the phone?",
// while the owner, reading the same chat, wrote "I see it").
//
// Here a photo is fetched (Facebook's CDN hosts only, every redirect hop
// re-checked), proven to be a real image by its first bytes, and stored in
// OUR blob store under gochat-img/fbm-<contact>/…: the same place and the
// same `IMG::<url>` convention as the website chat's upload route. The chat
// route then shows it to the model through the vision path it already has,
// which only accepts images on our own store. Nothing else about a link is
// trusted: no other host is ever fetched, and nothing but a jpeg/png/webp
// is stored.
import { put } from "@vercel/blob";
import { rateLimit } from "./rate-limit";

export type MediaKind = "photo" | "like" | "sticker" | "voice" | "video" | "gif" | "file";
export type Media = { url: string; kind: MediaKind; rest: string };

const LINK = /https?:\/\/(?:[a-z0-9.-]+\.)?(?:fbcdn\.net|fbsbx\.com)\/\S+/gi;

// What kind of thing a Facebook CDN link is, by its path.
export function mediaKind(url: string): MediaKind {
  let p = "";
  try { p = new URL(url).pathname.toLowerCase(); } catch { return "photo"; }
  // Messenger's sticker set. The Like button's thumbs-up (three sizes, two
  // generations of file) is the seller saying OK; any other sticker is not.
  return /\/t39\.1997-6\//.test(p) ? (/_(?:369239\d{9}|1505197616293642)_/.test(p) ? "like" : "sticker")
    : /audioclip|\.(aac|m4a|ogg|mp3|wav|opus)$/.test(p) ? "voice"
    : /\.(mp4|mov|webm)$/.test(p) ? "video"
    : /\.gif$/.test(p) ? "gif"
    : /\.(pdf|docx?|xlsx?|txt|zip)$/.test(p) ? "file"
    : "photo";
}
// The first Facebook CDN link in what the seller "typed", its kind, and
// whatever words came with it.
export function mediaIn(raw: string): Media | null {
  const links = String(raw || "").match(LINK);
  if (!links) return null;
  return { url: links[0], kind: mediaKind(links[0]), rest: String(raw).replace(LINK, " ").replace(/\s+/g, " ").trim() };
}
// The same text with each link replaced by the words for what it is.
export function mediaWords(raw: string): string {
  return String(raw || "").replace(LINK, (u) => ` ${MEDIA_WORDS[mediaKind(u)]} `);
}

// What the AI is told when the thing itself can't be shown to it.
export const MEDIA_WORDS: Record<MediaKind, string> = {
  photo: "(sent a photo)",
  like: "👍",
  sticker: "(sent a sticker)",
  voice: "(sent a voice message)",
  video: "(sent a video)",
  gif: "(sent a GIF)",
  file: "(sent a file)",
};

const FB_HOST = /(?:^|\.)(?:fbcdn\.net|fbsbx\.com)$/i;
export function fbUrlOk(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && FB_HOST.test(u.hostname) && !u.username && !u.password && (u.port === "" || u.port === "443");
  } catch { return false; }
}

// The first bytes must be the image type the server claimed: JPEG FF D8 FF,
// PNG 89 50 4E 47, WEBP "RIFF"…"WEBP" (same test as the site's upload route).
export function sniffImage(type: string, b: Uint8Array): boolean {
  if (b.length < 12) return false;
  if (type === "image/jpeg") return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (type === "image/png") return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  if (type === "image/webp") return b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;
  return false;
}

const MAX_BYTES = 4 * 1024 * 1024;
const FETCH_MS = 3_500;
const PUT_MS = 4_000;
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

// The seller's photo, copied into our store. Returns our blob's address, or
// null when it isn't a photo we can keep (then the AI is told a photo was
// sent that didn't load, as before). Bounded in time: ManyChat gives a reply
// about ten seconds in all.
export async function storeMessengerPhoto(psid: string, url: string): Promise<string | null> {
  const hook = (globalThis as { __tccStorePhoto?: (psid: string, url: string) => Promise<string | null> }).__tccStorePhoto;
  if (hook) return hook(psid, url);
  if (!/^\d{3,20}$/.test(psid) || !fbUrlOk(url)) return null;
  if (!rateLimit(`mcf-photo:${psid}`, 8, 10 * 60_000).ok || !rateLimit("mcf-photo:global", 80, 10 * 60_000).ok) return null;
  try {
    let at = url;
    let res: Response | null = null;
    for (let hop = 0; hop < 3; hop++) {
      const r = await fetch(at, { redirect: "manual", signal: AbortSignal.timeout(FETCH_MS), headers: { accept: "image/*" } });
      if (r.status >= 300 && r.status < 400) {
        const next = r.headers.get("location");
        if (!next) return null;
        at = new URL(next, at).href;
        if (!fbUrlOk(at)) return null; // a redirect off Facebook's CDN is refused
        continue;
      }
      res = r;
      break;
    }
    if (!res || !res.ok) return null;
    const type = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const ext = EXT[type];
    if (!ext || Number(res.headers.get("content-length") || 0) > MAX_BYTES) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_BYTES || !sniffImage(type, bytes)) return null;
    // A unique path (nothing here is ever overwritten) that can't be guessed
    // from the contact id alone.
    const rand = `${Math.random().toString(36).slice(2, 8)}${Math.random().toString(36).slice(2, 8)}`;
    const blob = await put(`gochat-img/fbm-${psid}/${Date.now()}-${rand}.${ext}`, Buffer.from(bytes), {
      access: "public",
      contentType: type,
      addRandomSuffix: false,
      abortSignal: AbortSignal.timeout(PUT_MS),
    });
    return blob.url;
  } catch (e) {
    console.error("[manychat-photo] photo not stored:", e instanceof Error ? e.message : e);
    return null;
  }
}
