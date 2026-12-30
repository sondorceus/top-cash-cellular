// =========================================================================
// The automated-estimate line (Messenger).
// =========================================================================
// Owner, 2026-12-24: "let them know that a human will review it, that this is
// an automated estimate and it may be higher or lower depending on the
// review, and let's keep it short … let's not overmessage them". He had been
// typing it himself ("esta es una oferta automática basada en la condición
// que nos indicaste", "This is an automated chat").
//
// So the first number a Messenger chat gets carries one short line saying so,
// and no later one does. The wizard and the AI share one flag on the chat
// record (ctl "estimate", gochat-store.ts), so whichever speaks first says it.
// =========================================================================

export const ESTIMATE_LINE = "That's an automated estimate. I'll double check it myself and it can go up or down a little.";
export const ESTIMATE_LINE_ES = "Ese es un estimado automático. Yo mismo lo reviso y puede subir o bajar un poco.";
// The chat-record flag (a ctl record, so reading it costs no fetch).
export const ESTIMATE_CTL = "estimate";

// Tests set globalThis.__tccEstimateOff to leave the line out.
export function estimateOff(): boolean {
  return !!(globalThis as { __tccEstimateOff?: boolean }).__tccEstimateOff;
}

// The AI wrote its own version of the line.
export const ESTIMATE_SAID = /automated (?:estimate|quote|number)|estimado autom[aá]tico|estimaci[oó]n autom[aá]tica/i;
// Any sentence of it, to take out of a reply when it was already said.
const ESTIMATE_BITS = /automated (?:estimate|quote|number)|real person (?:will|is going to|who will) review|final (?:price|offer|number) (?:may|might|could|can) (?:be|go|end up|come out) (?:a (?:bit|little) |slightly )?(?:higher or lower|lower or higher|different)|estimado autom[aá]tico|estimaci[oó]n autom[aá]tica|l[oa] revisar[aá]|(?:precio|oferta|n[uú]mero) final puede (?:ser|variar|cambiar)|puede ser (?:mayor o menor|menor o mayor)|double.check(?:ed)? (?:it |that )?myself|(?:go|be|end up|come out) (?:a (?:bit|little) )?(?:up or down|down or up)|puede subir o bajar|lo reviso yo/i;

// The line goes after the offer and before the seller's one question, so the
// question stays the last thing they read.
export function withEstimate(reply: string, es = false): string {
  const line = es ? ESTIMATE_LINE_ES : ESTIMATE_LINE;
  const t = reply.trim();
  if (!t) return line;
  const m = t.match(/^([\s\S]*?\S)\s*(?:[.!]|\s—|\s–|\s-)\s+(¿?[^.!?¿—–\n]*\?)$/);
  if (m) {
    const head = m[1].replace(/[\s,;:—–-]+$/, "");
    const q = m[2].trim();
    return `${head}${/[.!?]$/.test(head) ? "" : "."}\n\n${line}\n\n${q.charAt(0).toUpperCase()}${q.slice(1)}`;
  }
  return `${t}\n\n${line}`;
}

// A reply that says it again after it was already said: those sentences go.
export function stripEstimate(reply: string): string {
  if (!ESTIMATE_BITS.test(reply)) return reply;
  const out = reply.split("\n").map((ln) =>
    ln.split(/(?<=[.!?])\s+/).filter((s) => !ESTIMATE_BITS.test(s)).join(" "),
  ).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return out || reply;
}
