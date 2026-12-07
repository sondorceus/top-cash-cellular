import type { Metadata } from "next";
import Link from "next/link";
import { SlideOnScrollNav } from "../components/SlideOnScrollNav";
import { HeaderSearch } from "../components/HeaderSearch";
import SiteFooter from "../components/SiteFooter";
import { DEVICES, devicesByCategory } from "../data/sell-catalog";
import { LANDING_PAGES } from "../data/landing-pages";
import { SHARE_IMAGE, breadcrumbs } from "../lib/seo";

// Every model we have a page for, one link each (SEO 2026-12-07): before this, most
// /sell/<model> pages had no link pointing at them, so Google only found them through
// the sitemap. Prices are the same catalog "up to" numbers the model pages show.
const HEADINGS: Record<string, string> = {
  iPhone: "iPhone",
  Samsung: "Samsung Galaxy",
  Pixel: "Google Pixel",
  iPad: "iPad",
  MacBook: "MacBook",
  Watch: "Smartwatches",
  Console: "Game Consoles",
  Dell: "Dell Laptops",
  Desktop: "Desktops",
};
// The order above first; a category added to the catalog later still shows, at the end.
const CATEGORIES = [...new Set([...Object.keys(HEADINGS), ...DEVICES.map((d) => d.category)])].filter(
  (c) => devicesByCategory(c).length > 0,
);

export const metadata: Metadata = {
  title: "Sell Your Phone, iPad or MacBook in Austin TX | Every Model We Buy | Top Cash Cellular",
  description:
    "Every phone, iPad, MacBook, watch, console and computer we buy, with the top price for each. Local Austin meetup or free shipping, same-day payout. Cash, Cash App, Zelle, or BTC.",
  alternates: { canonical: "/sell" },
  openGraph: {
    title: "Every Model We Buy — Top Cash Cellular",
    description: "Pick your model to see its top price. Local Austin meetup or free shipping, same-day payout.",
    type: "website",
    url: "https://topcashcellular.com/sell",
    images: [SHARE_IMAGE],
  },
};

export default function SellIndexPage() {
  return (
    <main className="min-h-screen bg-[#0a0a0a] text-white">
      <SlideOnScrollNav className="sticky top-0 z-40 bg-[#0a0a0a]/95 backdrop-blur-xl border-b border-white/10">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <div className="flex flex-col leading-none">
              <span className="text-sm font-extrabold tracking-tight text-white">TOP CASH</span>
              <span className="text-2xs font-semibold tracking-[0.15em] text-[#00c853] uppercase">Cellular</span>
            </div>
          </Link>
          <div className="flex items-center gap-3">
            <HeaderSearch className="flex w-40 sm:w-56 md:w-64" />
            <Link href="/?ask=handoff" className="bg-[#00c853] text-[#0a0a0a] px-4 py-2 rounded-full text-xs font-semibold hover:bg-[#00e676] transition whitespace-nowrap">
              Get Quote
            </Link>
          </div>
        </div>
      </SlideOnScrollNav>

      <section className="max-w-3xl mx-auto px-4 pt-10 pb-8">
        <h1 className="text-3xl font-bold tracking-tight mb-2">Every Model We Buy</h1>
        <p className="text-[#dcdcdc] text-base mb-6">
          Pick your model to see its top price. Local Austin meetup or free shipping, same-day payout.
        </p>

        <Link href="/?ask=handoff" className="block w-full sm:w-auto sm:inline-block bg-[#00c853] text-[#0a0a0a] px-8 py-4 rounded-2xl text-base font-bold text-center hover:bg-[#00e676] transition shadow-lg mb-8">
          Get My Quote Now
        </Link>

        <nav aria-label="Sell in Austin" className="flex flex-wrap gap-2 mb-10">
          {LANDING_PAGES.map((p) => (
            <Link key={p.slug} href={`/${p.slug}`} className="text-xs font-medium bg-white/5 border border-white/10 rounded-full px-3 py-1.5 hover:bg-white/10 transition">
              {p.h1}
            </Link>
          ))}
        </nav>

        {CATEGORIES.map((c) => (
          <div key={c} className="mb-10">
            <h2 className="text-lg font-bold mb-3">{HEADINGS[c] ?? c}</h2>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
              {devicesByCategory(c).map((d) => (
                <Link key={d.slug} href={`/sell/${d.slug}`} className="flex items-center justify-between gap-2 bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 hover:bg-white/10 transition">
                  <span className="text-white text-xs font-medium">{d.name}</span>
                  <span className="text-[#00c853] text-xs font-bold whitespace-nowrap">{d.customQuote ? "Quote" : `$${d.price}`}</span>
                </Link>
              ))}
            </div>
          </div>
        ))}

        <p className="text-[#9a9a9a] text-xs">
          Each price is the most we pay for that model. Your quote depends on storage, carrier and condition.
        </p>
      </section>

      <SiteFooter />

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({ "@context": "https://schema.org", ...breadcrumbs([["All devices", "/sell"]]) }),
        }}
      />
    </main>
  );
}
