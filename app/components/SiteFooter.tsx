"use client";

import { useState } from "react";
import Link from "next/link";
import { BRAND, EMAIL, EMAIL_HREF, LOCATION_DISPLAY } from "../lib/constants";
import { SHOP_ENABLED } from "../lib/shop-flag";

// Site-wide footer for the standalone route pages (/faq, /how-it-works,
// /track, etc.). The homepage has its own copy wired to in-page state;
// this one uses real links. Sections that only exist inside the homepage
// (About, Affiliate, Blog, Cookies) are reached via /?page=<id>, which
// page.tsx honors on mount — a client transition from any of these pages
// mounts it fresh, so that still holds. Sections with a route of their own
// (Grading, Shipping, Terms, Accessibility) link straight to it: /?page=<id>
// for those loaded the whole homepage bundle and then hard-redirected
// (page.tsx REAL_ROUTE → window.location.replace) — two page loads for one
// footer tap (2026-09-25).
// Internal links are next/link: a raw <a> was a full document reload on
// every footer tap (layout JS re-run, head scripts re-run).

const A = ({ href, className, children }: { href: string; className: string; children: React.ReactNode }) => (
  <Link href={href} className={className}>{children}</Link>
);

export default function SiteFooter() {
  const [sent, setSent] = useState(false);
  // Wait for the server before saying "You're on the list" (2026-09-27): the
  // fire-and-forget form showed success on a 429 and on a rejected address.
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // The address opted out before: the server sent a confirmation link instead
  // of enrolling it, so the success copy must say "confirm" (2026-09-27).
  const [confirm, setConfirm] = useState(false);

  return (
    <footer className="mt-auto bg-gradient-to-b from-[#0d1f15] via-[#0a1812] to-[#070d0a] text-[#cfcfcf] py-10 relative">
      <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-transparent via-[#00c853]/60 to-transparent" />
      <div className="max-w-lg md:max-w-3xl lg:max-w-7xl mx-auto px-4">
        <div className="mb-8 text-center">
          <p className="text-white font-semibold text-sm mb-1">Smart tech. Smarter savings.</p>
          <p className="text-xs text-[#9a9a9a] mb-3">Sign up for deals & sustainability tips.</p>
          {sent ? (
            <div className="bg-[#00c853]/10 border border-[#00c853]/30 rounded-xl px-4 py-3 max-w-sm mx-auto">
              <p className="text-[#00c853] text-sm font-bold">{confirm ? "Check your inbox to confirm." : "You’re on the list. Check your inbox."}</p>
              <p className="text-[#9a9a9a] text-2xs mt-1">
                {confirm
                  ? "This address unsubscribed before, so we sent a confirmation link — tap it and you’re back on the list."
                  : "If it isn’t there in a minute, peek in spam — first emails from new senders sometimes land there."}
              </p>
            </div>
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const name = (form.elements.namedItem("footerNlName") as HTMLInputElement | null)?.value.trim();
                const email = (form.elements.namedItem("footerNlEmail") as HTMLInputElement | null)?.value.trim();
                if (!email || busy) return;
                setBusy(true);
                setError("");
                try {
                  const r = await fetch("/api/newsletter", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ email, name: name || undefined }),
                  });
                  const d = await r.json().catch(() => ({}));
                  if (r.ok && d.ok) { setConfirm(!!d.confirm); setSent(true); }
                  else setError(typeof d.error === "string" && d.error ? d.error : "Couldn't sign you up — check the address and try again.");
                } catch {
                  setError("Couldn't sign you up — check your connection and try again.");
                } finally {
                  setBusy(false);
                }
              }}
              className="flex flex-col items-stretch gap-2 max-w-sm mx-auto"
            >
              <input
                type="text"
                name="footerNlName"
                placeholder="First name (optional)"
                maxLength={60}
                aria-label="First name (optional)"
                className="px-3 py-2 rounded-full bg-white/5 border border-white/10 text-white text-xs placeholder:text-[#888] focus:outline-none focus:border-[#00c853]/50"
              />
              <div className="flex items-center gap-2">
                <input
                  type="email"
                  name="footerNlEmail"
                  required
                  placeholder="Email address"
                  aria-label="Email address"
                  className="flex-1 px-3 py-2 rounded-full bg-white/5 border border-white/10 text-white text-xs placeholder:text-[#888] focus:outline-none focus:border-[#00c853]/50"
                />
                <button type="submit" disabled={busy} className="px-4 py-2 rounded-full bg-[#00c853] text-[#0a0a0a] text-xs font-extrabold hover:bg-[#00e676] transition disabled:opacity-60">{busy ? "…" : "Sign up"}</button>
              </div>
              {error && <p role="status" aria-live="polite" className="text-xs text-[#ff6b6b] mt-1">{error}</p>}
            </form>
          )}
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 gap-6 mb-6">
          <div>
            <p className="text-white font-semibold text-xs uppercase tracking-wider mb-3">Quick Navigation</p>
            <div className="space-y-0.5">
              <A href="/" className="block text-xs py-1.5 hover:text-[#00c853] transition">Get Custom Quote</A>
              {SHOP_ENABLED && <A href="/shop" className="block text-xs py-1.5 hover:text-[#00c853] transition">Shop Devices</A>}
              <A href="/how-it-works" className="block text-xs py-1.5 hover:text-[#00c853] transition">How It Works</A>
              <A href="/grading-guide" className="block text-xs py-1.5 hover:text-[#00c853] transition">Grading Guide</A>
              <A href="/shipping-returns" className="block text-xs py-1.5 hover:text-[#00c853] transition">Shipping &amp; Returns</A>
              <A href="/faq" className="block text-xs py-1.5 hover:text-[#00c853] transition">FAQ</A>
            </div>
          </div>
          <div>
            <p className="text-white font-semibold text-xs uppercase tracking-wider mb-3">About Us</p>
            <div className="space-y-0.5">
              <A href="/?page=about" className="block text-xs py-1.5 hover:text-[#00c853] transition">About Us</A>
              <A href="/?page=affiliate" className="block text-xs py-1.5 hover:text-[#00c853] transition">Become an Affiliate</A>
              <A href="/it-asset-disposition" className="block text-xs py-1.5 hover:text-[#00c853] transition">IT Asset Disposition</A>
              <A href="/?page=blog" className="block text-xs py-1.5 hover:text-[#00c853] transition">Blog</A>
              <A href="/reviews" className="block text-xs py-1.5 hover:text-[#00c853] transition">Reviews</A>
              <a href={EMAIL_HREF} className="block text-xs py-1.5 hover:text-[#00c853] transition">Contact Us</a>
            </div>
          </div>
          <div className="col-span-2 md:col-span-1">
            <p className="text-white font-semibold text-xs uppercase tracking-wider mb-3">Legal</p>
            <div className="space-y-0.5">
              <A href="/privacy" className="block text-xs py-1.5 hover:text-[#00c853] transition">Privacy Policy</A>
              <A href="/terms" className="block text-xs py-1.5 hover:text-[#00c853] transition">Terms &amp; Conditions</A>
              <A href="/?page=cookies" className="block text-xs py-1.5 hover:text-[#00c853] transition">Cookie Policy</A>
              <button
                onClick={() => {
                  try { localStorage.removeItem("cookie-consent"); } catch {}
                  window.location.href = "/";
                }}
                className="block text-xs hover:text-[#00c853] transition cursor-pointer text-left"
              >
                Cookie Settings
              </button>
              <A href="/accessibility" className="block text-xs py-1.5 hover:text-[#00c853] transition">Accessibility Statement</A>
              <p className="text-xs text-[#9a9a9a] pt-2">{LOCATION_DISPLAY} · Mon–Sat 8 AM–8 PM</p>
            </div>
          </div>
        </div>

        <div className="border-t border-[#00c853]/15 pt-6 mb-6">
          <p className="text-white font-semibold text-xs uppercase tracking-wider mb-3 text-center">Sell in Austin</p>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
            <A href="/sell-iphone-austin" className="text-xs hover:text-[#00c853] transition">Sell iPhone</A>
            <A href="/sell-samsung-austin" className="text-xs hover:text-[#00c853] transition">Sell Samsung</A>
            <A href="/sell-macbook-austin" className="text-xs hover:text-[#00c853] transition">Sell MacBook</A>
            <A href="/sell-ipad-austin" className="text-xs hover:text-[#00c853] transition">Sell iPad</A>
            <A href="/sell-locked-iphone" className="text-xs hover:text-[#00c853] transition">Carrier-Locked iPhone</A>
            <A href="/sell-financed-phone" className="text-xs hover:text-[#00c853] transition">Financed Phone</A>
            <A href="/sell" className="text-xs hover:text-[#00c853] transition">All Devices</A>
          </div>
        </div>

        <div className="border-t border-[#00c853]/15 pt-6 mb-6 text-center">
          <p className="text-2xs uppercase tracking-[0.18em] text-[#00c853] font-bold mb-2">Customer Service</p>
          <a href={EMAIL_HREF} className="inline-flex items-center gap-2 text-sm text-white hover:text-[#00c853] transition font-semibold bg-white/[0.12] border border-white/10 rounded-full px-4 py-2">
            <svg className="w-4 h-4 shrink-0 text-[#00c853]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" /></svg>
            {EMAIL}
          </a>
          <p className="text-2xs text-[#9a9a9a] mt-2">We usually reply within 1 business hour · Mon–Sat 8 AM–8 PM CT · next business day after hours</p>
        </div>

        <div className="border-t border-[#00c853]/15 pt-6 text-center">
          <p className="text-2xs text-[#cfcfcf]/70 mb-3">© 2026 {BRAND}</p>
          <div className="flex items-center justify-center gap-4 flex-wrap">
            <a href="https://atxgadgetfix.com" target="_blank" rel="noopener noreferrer" className="text-2xs text-[#cfcfcf] hover:text-[#00c853] transition">
              Need a repair? ATX Gadget Fix →
            </a>
            <span className="text-[#cfcfcf]/30 text-2xs">·</span>
            <a href="/admin" className="text-2xs text-[#cfcfcf]/70 hover:text-[#00c853] transition py-2 inline-block">Staff</a>
          </div>
        </div>
      </div>
    </footer>
  );
}
