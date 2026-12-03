// Customer-facing accept-or-decline page for a counter-offer. The
// token is HMAC-signed (app/lib/counter-token.ts) and decoded server-
// side here — no DB lookup. Renders the original quote vs the revised
// offer + the staff's reason, and lets the customer click Accept or
// Decline.
//
// After responding, the page re-renders into a confirmation state.
// Re-clicks just see the confirmation; the actual outcome lives in MC
// as [COUNTER-RESPONSE:] markers.

"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { imageForModel } from "../../lib/device-images";
import { isBonusLine } from "../../lib/counter-bonus";

type Decoded = {
  leadId: string;
  originalQuote: number;
  offer: number;
  reason: string;
  device?: string;
  deductions?: Array<{ label: string; amount: number }>;
  items?: Array<{ device?: string; storage?: string; quote: number; deductions?: Array<{ label: string; amount: number }> }>;
  iat: number;
  exp: number;
};

export default function CounterOfferPage({ params }: { params: Promise<{ token: string }> }) {
  const [token, setToken] = useState<string>("");
  const [decoded, setDecoded] = useState<Decoded | null>(null);
  const [verifyState, setVerifyState] = useState<"loading" | "valid" | "invalid">("loading");
  const [responseState, setResponseState] = useState<"idle" | "submitting" | "accepted" | "declined" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [note, setNote] = useState<string>("");

  useEffect(() => {
    let active = true;
    (async () => {
      const p = await params;
      if (!active) return;
      setToken(p.token);
      try {
        const r = await fetch("/api/counter-offer/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: p.token }),
        });
        const d = await r.json();
        if (r.ok && d.payload) {
          setDecoded(d.payload);
          setVerifyState("valid");
        } else {
          setVerifyState("invalid");
          setErrorMsg(d.error || "Offer link is invalid or expired.");
        }
      } catch {
        setVerifyState("invalid");
        setErrorMsg("Couldn't verify your offer link — please try again.");
      }
    })();
    return () => { active = false; };
  }, [params]);

  const respond = useCallback(async (response: "accept" | "decline") => {
    // Allow a retry after a failed submit: block only while a request is in
    // flight or once a terminal response has been recorded. Previously this
    // returned on any non-"idle" state, so a single transient error left
    // both Accept and Decline permanently dead with no way to recover.
    if (!token || responseState === "submitting" || responseState === "accepted" || responseState === "declined") return;
    setResponseState("submitting");
    try {
      const r = await fetch("/api/counter-offer/respond", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, response, note: note.trim() || undefined }),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        setErrorMsg(d.error || "Couldn't submit your response. Try again.");
        setResponseState("error");
        return;
      }
      setResponseState(response === "accept" ? "accepted" : "declined");
    } catch {
      setErrorMsg("Network error. Try again in a moment.");
      setResponseState("error");
    }
  }, [token, note, responseState]);

  if (verifyState === "loading") {
    return (
      <main className="min-h-screen bg-[#0a0a0a] text-white flex items-center justify-center">
        <p className="text-sm text-[#888]">Loading your offer…</p>
      </main>
    );
  }

  if (verifyState === "invalid") {
    return (
      <main className="min-h-screen bg-[#0a0a0a] text-white flex items-center justify-center px-4">
        <div className="max-w-md w-full bg-white/5 border border-white/10 rounded-2xl p-8 text-center">
          <svg className="w-9 h-9 text-[#00c853] mx-auto mb-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" /></svg>
          <h1 className="text-xl font-bold mb-2">Offer link can&apos;t be opened</h1>
          <p className="text-[#bdbdbd] text-sm mb-5">{errorMsg}</p>
          <p className="text-[11px] text-[#888] mb-4">Tokens expire after 14 days. If you need help, reach out below.</p>
          <a
            href="mailto:support@topcashcellular.com"
            className="inline-flex items-center justify-center w-full bg-[#00c853] hover:bg-[#00e676] text-[#0a0a0a] font-extrabold text-sm px-4 py-3 rounded-full transition-colors"
          >
            Email CustomerService
          </a>
          <Link href="/" className="block mt-3 text-[#00c853] text-xs hover:underline">← Top Cash Cellular home</Link>
        </div>
      </main>
    );
  }

  // Decoded + valid. Render the offer or the confirmation state.
  if (responseState === "accepted" && decoded) {
    return (
      <main className="min-h-screen bg-[#0a0a0a] text-white flex items-center justify-center px-4">
        <div className="max-w-md w-full bg-[#00c853]/5 border border-[#00c853]/30 rounded-2xl p-8 text-center">
          <svg className="w-10 h-10 text-[#00c853] mx-auto mb-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
          <h1 className="text-2xl font-bold mb-2">Offer accepted</h1>
          <p className="text-[#dcdcdc] text-sm mb-4 leading-relaxed">
            Got it. We&apos;re moving <strong className="text-white">${decoded.offer}</strong> to payout — you&apos;ll receive payment via your chosen method within 24 hours.
          </p>
          {/* What actually happens: the team is alerted and confirms the payout
              with the customer — this flow sends the customer nothing itself.
              (The old line promised an SMS / e-mail confirmation.) 2026-09-25. */}
          <p className="text-[11px] text-[#888]">Our team has been notified and will confirm your payout with you by text or email. Questions: support@topcashcellular.com</p>
          <Link href="/" className="block mt-5 text-[#00c853] text-xs hover:underline">← Top Cash Cellular home</Link>
        </div>
      </main>
    );
  }

  if (responseState === "declined" && decoded) {
    return (
      <main className="min-h-screen bg-[#0a0a0a] text-white flex items-center justify-center px-4">
        <div className="max-w-md w-full bg-white/5 border border-white/10 rounded-2xl p-8 text-center">
          <svg className="w-10 h-10 text-[#00c853] mx-auto mb-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" /></svg>
          <h1 className="text-2xl font-bold mb-2">Offer declined</h1>
          <p className="text-[#dcdcdc] text-sm mb-4 leading-relaxed">
            No problem. We&apos;ll ship your device back to you within 2 business days at no cost — our team will reach out by text or email to arrange the return.
          </p>
          <p className="text-[11px] text-[#888]">Questions: support@topcashcellular.com</p>
          <Link href="/" className="block mt-5 text-[#00c853] text-xs hover:underline">← Top Cash Cellular home</Link>
        </div>
      </main>
    );
  }

  if (!decoded) return null;
  const diff = decoded.originalQuote - decoded.offer;
  const diffPct = decoded.originalQuote > 0 ? Math.round((diff / decoded.originalQuote) * 100) : 0;
  const submitting = responseState === "submitting";
  // A final invoice is an offer at (or above) the quoted price — the device
  // matched its description, so there's nothing to "revise" and no reason to
  // show. Present it as a clean confirm-and-get-paid, not a reduction.
  const items = decoded.items ?? [];
  const isMulti = items.length > 1;
  const deviceN = items.filter((it) => !isBonusLine(it.device)).length;
  const deductions = decoded.deductions ?? [];
  const isItemized = !isMulti && deductions.length > 0;
  const dedTotal = deductions.reduce((s, d) => s + d.amount, 0);
  const isFinal = !isMulti && !isItemized && decoded.offer >= decoded.originalQuote;
  const itemTotal = (it: { quote: number; deductions?: Array<{ amount: number }> }) => Math.max(0, it.quote - (it.deductions ?? []).reduce((s, d) => s + d.amount, 0));

  return (
    <main className="min-h-screen bg-[#0a0a0a] text-white">
      <div className="max-w-2xl mx-auto px-4 py-10">
        <Link href="/" className="inline-flex items-center gap-2 text-[#00c853] text-sm font-semibold mb-6 hover:underline">
          <span>Top Cash Cellular</span>
        </Link>

        <h1 className="text-3xl font-bold mb-2">{isMulti ? `Your itemized offer — ${deviceN} devices` : isItemized ? "Your itemized offer" : isFinal ? "Your final offer" : "Your revised offer"}</h1>
        <p className="text-[#bdbdbd] text-sm mb-6">{isMulti
          ? "We inspected all the devices in your order and put together one honest, itemized offer. Here's the price on each — every deduction spelled out. One approval pays out the whole order."
          : isItemized
          ? "We inspected your device and put together an honest, itemized offer. Here's exactly how we got to the number — every deduction is spelled out below."
          : isFinal
          ? "We inspected your device and it's exactly as described — everything checks out. Approve your final offer below and we send your payout."
          : "After we inspected your device, the condition didn't quite match the original description. Here's our honest revised number."}</p>

        {isMulti && (
          <div className="bg-white/5 border border-white/10 rounded-2xl p-5 sm:p-6 mb-6 divide-y divide-white/10">
            {items.map((it, i) => (
              <div key={i} className="py-4 first:pt-0 last:pb-0">
                <div className="flex items-center gap-3">
                  {imageForModel(it.device || "") ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={imageForModel(it.device || "")!} alt={it.device || "Device"} width={44} height={44} className="w-11 h-11 object-contain rounded-lg bg-white/5 shrink-0" />
                  ) : null}
                  <div className="flex-1 min-w-0">
                    <p className="text-white font-semibold text-sm truncate">{it.device || `Device ${i + 1}`}{it.storage ? <span className="text-[#8a8a8a] font-normal"> · {it.storage}</span> : null}</p>
                  </div>
                  <span className="text-sm text-[#bdbdbd] whitespace-nowrap">${it.quote.toLocaleString()}</span>
                </div>
                {(it.deductions ?? []).map((d, j) => (
                  <div key={j} className="flex items-center justify-between pl-14 mt-1.5">
                    <span className="text-[13px] text-[#cfcfcf]">{d.label}</span>
                    <span className="text-[13px] text-[#ff8a80] font-semibold whitespace-nowrap">− ${d.amount.toLocaleString()}</span>
                  </div>
                ))}
                {!isBonusLine(it.device) && (
                  <div className="flex items-center justify-between pl-14 mt-1.5">
                    <span className="text-xs text-[#8a8a8a]">Device total</span>
                    <span className="text-[15px] text-[#00c853] font-bold">${itemTotal(it).toLocaleString()}</span>
                  </div>
                )}
              </div>
            ))}
            <div className="flex items-center justify-between pt-4">
              <span className="text-white font-extrabold">Order total <span className="text-[#8a8a8a] font-normal text-sm">· {deviceN} devices</span></span>
              <span className="text-3xl text-[#00c853] font-extrabold">${decoded.offer.toLocaleString()}</span>
            </div>
          </div>
        )}

        {!isMulti && (isItemized ? (
          <div className="bg-white/5 border border-white/10 rounded-2xl p-6 mb-6">
            {decoded.device && (
              <div className="flex items-center gap-3 pb-4 mb-2 border-b border-white/10">
                {imageForModel(decoded.device) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={imageForModel(decoded.device)!} alt={decoded.device} width={56} height={56} className="w-14 h-14 object-contain rounded-lg bg-white/5" />
                ) : null}
                <div>
                  <p className="text-[10px] uppercase tracking-[0.18em] text-[#888] font-bold">Item</p>
                  <p className="text-base text-white font-bold">{decoded.device}</p>
                </div>
              </div>
            )}
            <div className="flex items-center justify-between pb-3">
              <span className="text-sm text-[#bdbdbd]">Quoted price</span>
              <span className="text-lg text-white font-bold">${decoded.originalQuote.toLocaleString()}</span>
            </div>
            <p className="text-[10px] uppercase tracking-[0.18em] text-amber-300 font-bold pt-1 pb-1">Deductions at inspection</p>
            {deductions.map((d, i) => (
              <div key={i} className="flex items-center justify-between py-2 border-b border-white/[0.06]">
                <span className="text-sm text-[#e6e6e6] pr-3">{d.label}</span>
                <span className="text-sm text-[#ff8a80] font-bold whitespace-nowrap">− ${d.amount.toLocaleString()}</span>
              </div>
            ))}
            <div className="flex items-center justify-between pt-4">
              <span className="text-base text-white font-extrabold">Final offer</span>
              <span className="text-3xl text-[#00c853] font-extrabold">${decoded.offer.toLocaleString()}</span>
            </div>
            <p className="text-xs text-[#8a8a8a] mt-2">Total deductions: <span className="text-[#ff8a80] font-semibold">−${dedTotal.toLocaleString()}</span> off the ${decoded.originalQuote.toLocaleString()} quote.</p>
          </div>
        ) : (
          <div className="bg-white/5 border border-white/10 rounded-2xl p-6 mb-6">
            {isFinal ? (
              <>
                <p className="text-[10px] uppercase tracking-[0.18em] text-[#00c853] font-bold mb-1">Final offer</p>
                <p className="text-5xl text-[#00c853] font-extrabold mb-1">${decoded.offer.toLocaleString()}</p>
                <p className="text-xs text-[#a8a8a8]">Approve below and we pay you within 24 hours.</p>
              </>
            ) : (
              <>
                <p className="text-[10px] uppercase tracking-[0.18em] text-[#888] font-bold mb-1">Original quote</p>
                <p className="text-2xl text-[#bdbdbd] line-through mb-4">${decoded.originalQuote.toLocaleString()}</p>

                <p className="text-[10px] uppercase tracking-[0.18em] text-[#00c853] font-bold mb-1">Revised offer</p>
                <p className="text-5xl text-[#00c853] font-extrabold mb-1">${decoded.offer.toLocaleString()}</p>
                <p className="text-xs text-[#a8a8a8]">{diff > 0 ? `Reduced by $${diff.toLocaleString()} (${diffPct}%)` : "Same as original"}</p>
              </>
            )}
          </div>
        ))}

        {!isMulti && !isFinal && !isItemized && (
          <div className="bg-amber-500/10 border border-amber-500/30 border-l-4 border-l-amber-500 rounded-xl p-5 mb-6">
            <p className="text-[10px] uppercase tracking-[0.18em] text-amber-300 font-bold mb-2">Why the revision</p>
            <p className="text-[#e6e6e6] text-sm leading-relaxed whitespace-pre-wrap">{decoded.reason}</p>
          </div>
        )}

        <div className="bg-white/[0.04] border border-white/10 rounded-xl p-5 mb-6">
          <label className="block text-xs font-semibold text-[#dcdcdc] uppercase tracking-wider mb-2">Optional note for staff</label>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            maxLength={500}
            placeholder="Anything you'd like to add about your decision — totally optional."
            className="w-full px-3 py-2.5 bg-black/40 border border-white/10 rounded-lg text-sm text-white placeholder:text-[#666] focus:outline-none focus:border-[#00c853] transition"
          />
          <p className="text-[10px] text-[#666] mt-1">Goes to the team directly — not stored publicly.</p>
        </div>

        <div className="flex flex-col gap-3">
          <button
            onClick={() => respond("accept")}
            disabled={submitting}
            className="w-full bg-[#00c853] hover:bg-[#00e676] text-[#0a0a0a] font-extrabold text-base px-4 py-4 rounded-full transition-colors disabled:bg-[#00c853]/60 disabled:cursor-not-allowed cursor-pointer"
          >
            {submitting ? "Submitting…" : `Accept $${decoded.offer.toLocaleString()} →`}
          </button>
          <button
            onClick={() => respond("decline")}
            disabled={submitting}
            className="w-full bg-white/5 hover:bg-white/10 border border-white/15 text-white font-semibold text-sm px-4 py-3 rounded-full transition-colors disabled:text-white/40 disabled:cursor-not-allowed cursor-pointer"
          >
            Decline — return my device free
          </button>
        </div>

        {responseState === "error" && (
          <p className="text-red-400 text-sm mt-4 text-center">{errorMsg}</p>
        )}

        <p className="text-[11px] text-[#666] text-center mt-6 leading-relaxed">
          Accept and we pay you via your chosen method within 24 hours. Decline and we ship your device back at no cost (2 business days). Either way, no fee, no surprise.<br/>
          Need to talk first? <a href="mailto:support@topcashcellular.com" className="text-[#00c853] hover:underline">support@topcashcellular.com</a>
        </p>
      </div>
    </main>
  );
}
