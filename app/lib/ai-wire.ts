// Which model answers which AI turn, and what each model takes on the wire.
//
// Owner 2026-12-27: "use opus for photo or things that need and cheap one
// for messages … we have to save on cost". Ordinary text turns run on the
// cheap tier; a photo, an IMEI, a counter-offer or a long message runs on
// the smart tier. Each tier is env-overridable for instant rollback
// (CHAT_AI_MODEL, CHAT_AI_MODEL_SMART), and CHAT_AI_TIER=cheap|smart pins
// every turn to one tier.
//
// Per-model wire rules (claude-api skill, shared/model-migration.md):
// - Haiku 5.5, Sonnet 5, Opus 5, Opus 4.6-4.8: `thinking: {type:"disabled"}`
//   is accepted (Haiku 5.5: at effort high or below, and none is sent), so
//   the short cap that fits a Messenger reply stands. Haiku 4.5 has no
//   thinking unless asked for: send nothing.
// - Opus 5.6 / 5.5, Sonnet 5.6 / 5.5: thinking is always on and counts
//   toward max_tokens; `disabled` is a 400. Effort is the lever (low for a
//   chat reply inside Messenger's window) and the cap leaves room to think.
//   Text is read by block type everywhere, so a leading thinking block is
//   skipped, and a turn's own blocks go back unchanged with tool results.
// - No model here takes `temperature`; nothing sends it.

export type Tier = "cheap" | "smart";

export const cheapModel = () => process.env.CHAT_AI_MODEL || "claude-haiku-5-5";
export const smartModel = () => process.env.CHAT_AI_MODEL_SMART || "claude-opus-5-6";

export type Wire = {
  thinking?: { type: "disabled" };
  output_config?: { effort: "low" };
  max_tokens: number;
};

const CAN_DISABLE = /^claude-(haiku-5-5|sonnet-5|opus-5|opus-4-[678])(-\d{8})?$/;
const NO_THINKING = /^claude-haiku-4-5(-\d{8})?$/;

/** Request fields for `model` when the visible reply should fit in `replyTokens`. */
export function wireFor(model: string, replyTokens: number): Wire {
  if (NO_THINKING.test(model)) return { max_tokens: replyTokens };
  if (CAN_DISABLE.test(model)) return { thinking: { type: "disabled" }, max_tokens: replyTokens };
  return { output_config: { effort: "low" }, max_tokens: replyTokens + 1600 };
}

export type TierSignals = {
  /** This message is a photo, or the seller's last message was one. */
  photo: boolean;
  /** A 15-digit IMEI in the message. */
  imei: boolean;
  /** The seller names money after a price has been given. */
  counter: boolean;
  /** A long or multi-line message: a lot, a damage story. */
  long: boolean;
};

export type TierPick = { tier: Tier; model: string; why: string };

/** Which tier answers this chat turn, and why (for the `[chat] tier=` log line). */
export function pickTier(sig: TierSignals): TierPick {
  const pin = process.env.CHAT_AI_TIER;
  if (pin === "cheap" || pin === "smart") return { tier: pin, model: pin === "smart" ? smartModel() : cheapModel(), why: "pinned" };
  const why = (["photo", "imei", "counter", "long"] as const).filter((k) => sig[k]).join("+");
  return why ? { tier: "smart", model: smartModel(), why } : { tier: "cheap", model: cheapModel(), why: "text" };
}

// A seller naming money: "$250", "can you do 500", "they offered me 300",
// "¿me dan 400?". A storage size or a model number on its own is not money,
// and a bare number counts only beside a word that asks or offers.
const MONEY = /\$\s?\d{2,5}\b|(?<![\d.,$])(?!(?:128|256|512|1024)\b)\d{3,4}\b(?!\s?(?:gb|tb|g|k|pro|plus|max|mini|ultra|e)\b)/i;
const ASKS = /\b(?:do|offer\w*|give|take|pay\w*|more|better|higher|match|beat|least|want|need|looking|expect\w*|got|quoted?|lowest|best|cash|dollars?|bucks|honou?r|dan|dar|den|ofrec\w*|pag\w+|quiero|mejor|m[aá]s|menos)\b/i;

export function saysMoney(text: string): boolean {
  const t = text.replace(/,(?=\d{3}\b)/g, "");
  return MONEY.test(t) && (/\$/.test(t) || ASKS.test(t));
}
