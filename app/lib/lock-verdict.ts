// Sellers are never told lock, Find My or blacklist status. A reply that
// says a serial or IMEI "looks clean", "checks out" or "isn't stolen" is that
// verdict in other words (2026-12-09: a Messenger seller's serial photo got
// "that looks clean"). These statements are cut before a reply is sent;
// questions stay, so "any cracks, or clean?" still asks about condition.

const VERDICT = new RegExp(
  [
    String.raw`\b(?:looks?|looking|seems?|is|it'?s|that'?s|came back|comes back|coming back|showing|shows|all|totally|completely|pretty|nice and|100%)\s+(?:clean|clear)\b`,
    String.raw`\bclean\s+(?:imei|serial|esn|record|history|status|check|report)\b`,
    String.raw`\b(?:imei|serial|esn)(?:\s+(?:number|#))?\s+(?:is|looks?|seems?|came back|comes back)\s+(?:clean|good|fine|ok(?:ay)?|legit)\b`,
    String.raw`\b(?:isn'?t|is not|not|wasn'?t|was not|ain'?t)\s+(?:stolen|lost|reported|flagged|blacklisted)\b`,
    String.raw`\bchecks?\s+out\b`,
    String.raw`\bno\s+(?:red\s+)?flags?\b`,
  ].join("|"),
  "i",
);

export function isLockVerdict(sentence: string): boolean {
  const s = sentence.trim();
  if (!s || /\?\s*$/.test(s)) return false;
  return VERDICT.test(s);
}

// One sentence: whole if it carries no verdict, else its clauses (split on
// dashes) that don't, still dash-joined.
function keepOf(sentence: string): string {
  if (!isLockVerdict(sentence)) return sentence;
  const kept = sentence.split(/\s+[—–]\s+|\s+-\s+/).filter((c) => !isLockVerdict(c)).join(" — ").trim();
  return kept && !/[.!?…]$/.test(kept) ? `${kept}.` : kept;
}

/** The reply with every lock-verdict statement removed (line breaks kept);
 *  "" when nothing is left. */
export function stripLockVerdicts(reply: string): string {
  return reply
    .split("\n")
    .map((line) => {
      const parts = line.split(/(?<=[.!?…])\s+/);
      const kept = parts.map(keepOf);
      return kept.every((k, i) => k === parts[i]) ? line : kept.filter(Boolean).join(" ").trim();
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
