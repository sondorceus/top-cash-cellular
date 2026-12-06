"use client";
// The site-wide chat's floating button — on every page the widget is allowed
// on. Split out of app/go/go-client.tsx (2026-09-25) so the 2,300-line chat
// client loads only on the first tap: every page used to download and
// hydrate all of it for this one button.
//
// DRAGGABLE and remembers where it was put (the legacy homepage bubble did
// this and Sonny asked for it back, 2026-09-12): a fixed corner can sit on
// top of a page's bottom bar on a phone. A press that moves < 6px is a tap
// and opens the chat; anything more is a drag. While a page's own fixed
// bottom bar (the homepage's quote / checkout CTA rows, the cookie bar) is on
// screen the pill rides above it — taps on the right half of "Lock In My
// Offer" used to open the chat instead; a pill the seller dragged somewhere
// keeps its spot.
// On a closed foldable, or an open one with a bottom bar up, the words go and
// only the icon stays: the full pill sat on the quote price, the coupon's Apply
// button and "I'm Shipping" (short: / flat: in globals.css).
// It also keeps off anything marked data-chat-clear (the big search box): while
// that is where the pill sits, the pill slides up to just above it, at every
// scroll position. On a phone it is only the icon then: with the words it sat on
// the tags above the box.
import { useEffect, useRef, useState } from "react";

export default function ChatFab({ onOpen, onPrefetch, busy = false, quiet = false }: {
  onOpen: () => void;
  // Pointer down = the tap is coming: start loading the chat client and the
  // board so the open is that much sooner.
  onPrefetch?: () => void;
  busy?: boolean;
  // The homepage (owner 2026-12-06: "in the way in the home screen ... make it less
  // intrusive"): only the round icon, dark with a green ring, tucked into the corner.
  quiet?: boolean;
}) {
  const [fabPos, setFabPos] = useState<{ x: number; y: number } | null>(null);
  const fabDrag = useRef<{ startX: number; startY: number; origX: number; origY: number; moved: boolean } | null>(null);
  const fabRef = useRef<HTMLButtonElement>(null);
  const clampFab = (x: number, y: number) => {
    const w = fabRef.current?.offsetWidth ?? 160, h = fabRef.current?.offsetHeight ?? 48;
    return { x: Math.max(6, Math.min(window.innerWidth - w - 6, x)), y: Math.max(6, Math.min(window.innerHeight - h - 6, y)) };
  };
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("tcc_chat_fab_pos") || "null");
      if (saved && typeof saved.x === "number" && typeof saved.y === "number") setFabPos(clampFab(saved.x, saved.y));
    } catch { /* default corner */ }
    const onResize = () => setFabPos((p) => (p ? clampFab(p.x, p.y) : p));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [fabLift, setFabLift] = useState(0);
  useEffect(() => {
    if (fabPos) return;
    let raf = 0;
    const measure = () => {
      raf = 0;
      const vh = window.innerHeight;
      let lift = 0;
      document.querySelectorAll<HTMLElement>(".fixed.bottom-0, [data-bottom-bar]").forEach((el) => {
        if (fabRef.current && (el === fabRef.current || el.contains(fabRef.current))) return;
        const r = el.getBoundingClientRect();
        // hidden (lg:hidden), not a bar (a tall sheet), or not at the bottom
        if (r.height <= 0 || r.height > 220 || r.bottom < vh - 4 || r.top >= vh) return;
        if (getComputedStyle(el).position !== "fixed") return; // lg:static on desktop
        lift = Math.max(lift, Math.ceil(vh - r.top));
      });
      setFabLift(lift);
    };
    // Throttled: the host page's own DOM churn (funnel steps, carousels)
    // used to force a layout measure every frame while the pill just sat there.
    let timer = 0;
    const schedule = () => {
      if (timer || document.hidden) return;
      timer = window.setTimeout(() => { timer = 0; if (!raf) raf = requestAnimationFrame(measure); }, 150);
    };
    measure();
    // Bars come and go with the funnel step (React state, no resize event).
    const mo = new MutationObserver(schedule);
    mo.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", schedule);
    return () => {
      mo.disconnect();
      window.removeEventListener("resize", schedule);
      clearTimeout(timer);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [fabPos]);
  // Scrolling moves the search box under the pill, so this one follows the scroll.
  // A transform, not `bottom`: it costs no layout and does not count as a page jump.
  const [fabDodge, setFabDodge] = useState(0);
  // On a phone the full pill (175px) sat on the right end of whatever list row
  // scrolled under it: the "Up to $…" price of a model row, a footer link
  // (2026-12-06). While its full size would cover something tappable, it is
  // only the round icon, tucked closer to the edge, clear of the prices; over
  // empty space it has its words again. Measured at the full size, so the two
  // looks can't flicker between each other.
  const [fabCrowd, setFabCrowd] = useState(false);
  const fullWidth = useRef(176);
  useEffect(() => {
    if (fabPos) return;
    let raf = 0;
    const measure = () => {
      raf = 0;
      const pill = fabRef.current;
      if (!pill) return;
      const vw = document.documentElement.clientWidth, vh = window.innerHeight, gap = 10;
      // One height for both looks, or the pill could flicker between them.
      const tall = 48;
      // Where the pill rests, so without the transform it may have now.
      const css = getComputedStyle(pill);
      const bottom = vh - (parseFloat(css.bottom) || 16), top = bottom - tall;
      const left = vw - (parseFloat(css.right) || 16) - pill.offsetWidth;
      let up = 0;
      document.querySelectorAll<HTMLElement>("[data-chat-clear]").forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.height <= 0 || r.top >= vh || r.right <= left || r.left >= vw) return;
        if (r.bottom <= top - 4 || r.top >= bottom + 4) return;
        // No room above it (a squat screen, under the header): stay put.
        if (r.top - gap - tall < 90) return;
        up = Math.max(up, Math.ceil(bottom - r.top + gap));
      });
      setFabDodge(up);
      if (up || vw >= 640) { setFabCrowd(false); return; }
      if (pill.querySelector("span")?.offsetWidth) fullWidth.current = pill.offsetWidth;
      const right = vw - 16, fullLeft = right - fullWidth.current;
      let crowd = false;
      for (const y of [top + 8, top + tall / 2, bottom - 8]) {
        for (const x of [fullLeft + 10, fullLeft + (right - fullLeft) / 3, fullLeft + (2 * (right - fullLeft)) / 3, right - 10]) {
          if (document.elementsFromPoint(x, y).some((el) => !pill.contains(el) && el.closest("a, button, input, select, textarea, [role=button]"))) { crowd = true; break; }
        }
        if (crowd) break;
      }
      setFabCrowd(crowd);
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(measure); };
    schedule();
    // The steps of the funnel swap the box in and out without a scroll.
    let timer = 0;
    const mo = new MutationObserver(() => { if (!timer) timer = window.setTimeout(() => { timer = 0; schedule(); }, 150); });
    mo.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      mo.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      clearTimeout(timer);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [fabPos, fabLift]);
  const dodge = fabPos ? 0 : fabDodge; // a pill the seller put somewhere is the full one
  const crowd = !fabPos && !dodge && fabCrowd;
  const small = crowd || (quiet && !fabPos);
  return (
    <button
      ref={fabRef}
      type="button"
      aria-label="Chat with us — get a real number and a text from our team. Drag to move."
      aria-busy={busy || undefined}
      className={`tcc-chat-fab fixed z-40 flex items-center gap-2 rounded-full ${quiet ? "bg-[#141416]/85 text-[#00c853] ring-1 ring-[#00c853]/45 backdrop-blur-sm shadow-[0_4px_14px_rgba(0,0,0,0.35)]" : "bg-[#00c853] text-[#0a0a0a] shadow-[0_6px_24px_rgba(0,0,0,0.45)]"} font-bold text-base pl-4 pr-5 py-3 ${fabLift ? "short:px-3 sm:max-md:px-3" : "max-sm:short:px-3 flat:px-3"} ${dodge ? "max-sm:p-3.5" : ""} ${small ? "p-3!" : ""} select-none`}
      style={fabPos
        ? { left: fabPos.x, top: fabPos.y, touchAction: "none", cursor: fabDrag.current?.moved ? "grabbing" : "grab" }
        : { right: small ? "max(10px, env(safe-area-inset-right))" : "max(16px, env(safe-area-inset-right))", bottom: fabLift ? `${fabLift + 12}px` : "max(16px, env(safe-area-inset-bottom))", touchAction: "none", cursor: "grab", transform: dodge ? `translateY(-${dodge}px)` : undefined, transition: "transform .18s ease-out" }}
      // Keyboard / screen-reader activation (Enter, Space) arrives as a
      // click with detail 0 — the pointer handlers below never see it.
      // A real tap opens on pointerup and its click (detail ≥ 1) is ignored.
      onClick={(e) => { if (e.detail === 0) onOpen(); }}
      onPointerDown={(e) => {
        onPrefetch?.();
        const r = e.currentTarget.getBoundingClientRect();
        fabDrag.current = { startX: e.clientX, startY: e.clientY, origX: r.left, origY: r.top, moved: false };
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* older webviews */ }
      }}
      onPointerMove={(e) => {
        const d = fabDrag.current;
        if (!d) return;
        const dx = e.clientX - d.startX, dy = e.clientY - d.startY;
        if (!d.moved && Math.abs(dx) + Math.abs(dy) < 6) return;
        d.moved = true;
        setFabPos(clampFab(d.origX + dx, d.origY + dy));
      }}
      onPointerUp={(e) => {
        const d = fabDrag.current;
        fabDrag.current = null;
        try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
        if (d?.moved) {
          const r = e.currentTarget.getBoundingClientRect();
          try { localStorage.setItem("tcc_chat_fab_pos", JSON.stringify({ x: r.left, y: r.top })); } catch { /* private mode */ }
          return;
        }
        onOpen();
      }}
      onPointerCancel={() => { fabDrag.current = null; }}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden><path strokeLinecap="round" strokeLinejoin="round" d="M4 5h16v11H8l-4 4V5z" /></svg>
      <span className={`${fabLift ? "short:hidden sm:max-md:hidden" : "max-sm:short:hidden flat:hidden"} ${dodge ? "max-sm:hidden" : ""} ${small ? "hidden" : ""}`}>{busy ? "opening…" : "get my number"}</span>
    </button>
  );
}
