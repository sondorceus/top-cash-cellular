"use client";

// A store outage on a product page throws on purpose (a 500, not a 404 that
// search engines drop) — without this file Next showed its white
// "Application error" page to a buyer opening a texted listing link.
export default function ShopError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="min-h-screen bg-[#0a0a0a] text-white flex items-center justify-center px-4">
      <div className="max-w-md text-center bg-white/5 border border-white/10 rounded-2xl p-8">
        <p className="text-xs font-bold text-[#00c853] tracking-widest uppercase mb-3">One moment</p>
        <h1 className="text-2xl font-bold mb-3">We couldn&apos;t reach our inventory</h1>
        <p className="text-sm text-[#dcdcdc] mb-6">The listing is still there — give it a few seconds and try again.</p>
        <button type="button" onClick={reset} className="bg-[#00c853] text-[#0a0a0a] px-6 py-3 rounded-2xl font-bold hover:bg-[#00e676] transition cursor-pointer">
          Try again
        </button>
      </div>
    </main>
  );
}
