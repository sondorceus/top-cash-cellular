"use client";

import { useState } from "react";
import { track } from "@vercel/analytics";

// Email capture for the coming-soon states. Rides the existing newsletter
// list (/api/newsletter) rather than inventing a second list — Skywalker
// already emails that list when something worth saying happens, and "first
// devices just dropped" is exactly that email.
export default function StockAlert({ context }: { context: string }) {
  const [email, setEmail] = useState("");
  // "confirm" (2026-09-27): the address opted out before, so the server sent a
  // confirmation link instead of enrolling it — not on the list yet.
  const [state, setState] = useState<"idle" | "busy" | "done" | "confirm" | "error">("idle");
  // The server's own reason when it has one (2026-09-27): a 429 or a
  // rejected address read as "check the address" before.
  const [errMsg, setErrMsg] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || state === "busy") return;
    setState("busy");
    setErrMsg("");
    try {
      const r = await fetch("/api/newsletter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.ok && d.confirm) {
        setState("confirm");
      } else if (r.ok && d.ok) {
        setState("done");
        track("shop_stock_alert_signup", { context });
      } else {
        if (typeof d.error === "string" && d.error) setErrMsg(d.error);
        setState("error");
      }
    } catch {
      setState("error");
    }
  };

  if (state === "done") {
    return (
      <p className="text-sm font-semibold text-[#00c853] mt-5">
        You&apos;re on the list — first to know when stock lands.
      </p>
    );
  }
  if (state === "confirm") {
    return (
      <p className="text-sm font-semibold text-[#00c853] mt-5">
        Check your inbox to confirm — this address unsubscribed before, so tap the link we just sent and you&apos;re on the list.
      </p>
    );
  }

  return (
    <form onSubmit={submit} className="mt-5 max-w-sm mx-auto">
      <div className="flex gap-2">
        <input
          type="email"
          required
          placeholder="you@email.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          maxLength={120}
          className="flex-1 min-w-0 bg-white/5 border border-white/15 rounded-full px-4 py-2.5 text-sm text-white placeholder-[#8a8a8a] focus:outline-none focus:border-[#00c853]/60"
        />
        <button
          type="submit"
          disabled={state === "busy"}
          className="bg-white/10 border border-white/15 text-white px-5 py-2.5 rounded-full text-sm font-semibold hover:border-[#00c853]/60 hover:text-[#00c853] transition disabled:opacity-60 whitespace-nowrap"
        >
          {state === "busy" ? "…" : "Notify me"}
        </button>
      </div>
      {/* Visible AND announced — the old sr-only span left sighted users
          watching the button reset with no clue the signup failed. */}
      <p role="status" aria-live="polite" className={`text-xs text-[#ff6b6b] ${state === "error" ? "mt-2" : ""}`}>
        {state === "error" ? errMsg || "Couldn't sign you up — check the address and try again." : ""}
      </p>
    </form>
  );
}
