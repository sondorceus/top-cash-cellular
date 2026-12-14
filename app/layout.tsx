import type { Metadata, Viewport } from "next";
import { Figtree } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import Script from "next/script";
import MetaPixel from "./components/MetaPixel";
import SiteChat from "./components/SiteChat";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { DEVICES } from "./data/sell-catalog";
import { BUSINESS, BUY, SHARE_IMAGE, SITE_URL, WEBSITE_ID } from "./lib/seo";
import "./globals.css";

// Figtree, the one font of the whole site (2026-12-04, was Cabinet Grotesk). next/font
// downloads it at build time and serves it from our own domain, and its stand-in font
// is sized to match, so text doesn't jump when it loads.
const figtree = Figtree({ subsets: ["latin"], variable: "--font-figtree", display: "swap" });

export const viewport: Viewport = {
  themeColor: "#00c853",
  // Without these, Next.js drops the default viewport meta when you
  // declare any viewport export — which makes mobile Safari render the
  // page at desktop width and zoom in, cropping the content. Lock the
  // page to device width at 1.0 scale so the funnel actually fits.
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // On Android Chrome the on-screen keyboard OVERLAYS the layout viewport by
  // default, hiding whatever the user is typing into (the /go composer, the
  // chat widget, checkout fields). This makes the keyboard resize the page
  // instead, so focused inputs stay visible. No-op on iOS.
  interactiveWidget: "resizes-content",
};

export const metadata: Metadata = {
  title: "Sell Your Phone for Cash in Austin TX | Top Cash Cellular — iPhone, Samsung, MacBook Buyback",
  description: "Sell your iPhone, Samsung Galaxy, MacBook, or game console for top dollar in Austin TX. Instant quote, same-day cash payout. Any condition — even cracked. Cash, Cash App, Zelle, BTC. Free shipping available.",
  keywords: "sell iPhone Austin, sell phone for cash Austin TX, phone buyback near me, sell Samsung Galaxy, sell MacBook, trade in iPhone, sell used phone, Top Cash Cellular, sell PS5, sell Xbox, device buyback Austin, cash for phones",
  // Inherited by every page that sets no openGraph of its own (FAQ, how it works, the policy
  // pages...). So no title, description or fixed address here (2026-12-07): those pages shared
  // as the homepage, and a link card falls back to the page's own title and description.
  // "./" is the page being rendered, like the canonical below.
  openGraph: {
    type: "website",
    locale: "en_US",
    siteName: "Top Cash Cellular",
    url: "./",
    images: [SHARE_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    images: [SHARE_IMAGE.url],
  },
  robots: { index: true, follow: true },
  // metadataBase makes every page-level relative canonical absolute.
  // A hardcoded canonical HERE is inherited by every route that does not
  // set its own — which pointed all 167 /sell/[slug] pages and /bulk at
  // the homepage, telling Google the whole programmatic surface was
  // duplicate content. Canonicals belong on the pages. 2026-08-20.
  // "./" is not that: it resolves to the route being rendered, so a page with
  // none of its own (the homepage is a client component and can't have one)
  // points at itself, without the ad and ?q= variants.
  metadataBase: new URL("https://topcashcellular.com"),
  alternates: { canonical: "./" },
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    title: "Top Cash",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icon-192.png" }],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // JSON-LD buyback offers — generated from the sell-catalog SoT (top device
  // per category), never hardcoded, so the structured-data prices can't drift
  // from the real headline prices the site shows.
  const buybackOffers = ["iPhone", "Samsung", "MacBook", "iPad", "Console"]
    .map((cat) => DEVICES.filter((d) => d.category === cat).sort((a, b) => b.price - a.price)[0])
    .filter(Boolean)
    .map((d) => ({
      "@type": "Offer",
      "businessFunction": BUY,
      "itemOffered": { "@type": "Product", "name": d.name },
      "price": String(d.price),
      "priceCurrency": "USD",
      "description": `Sell your ${d.name} for up to $${d.price}`,
    }));
  return (
    <html lang="en" className={`h-full antialiased ${figtree.variable}`} suppressHydrationWarning>
      <head>
        {/* Theme init — set data-theme BEFORE paint so there's no flash.
            Indigo glass ('light') is now the default everyone sees; dark
            only when explicitly chosen via the backend switch (/admin). */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(()=>{try{var t=localStorage.getItem('tcc-theme');document.documentElement.setAttribute('data-theme',t==='dark'?'dark':'light');}catch(e){document.documentElement.setAttribute('data-theme','light');}})();`
          }}
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `(()=>{if(typeof IntersectionObserver==='undefined')return;const o=new IntersectionObserver((es,ob)=>{es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('is-visible');ob.unobserve(e.target);}});},{threshold:0.12,rootMargin:'0px 0px -8% 0px'});let p=false;const arm=()=>{p=false;document.querySelectorAll('.reveal:not(.is-visible)').forEach(el=>o.observe(el));};const sched=()=>{if(p)return;p=true;requestAnimationFrame(arm);};if(document.readyState==='complete')arm();else window.addEventListener('load',arm);try{new MutationObserver(sched).observe(document.documentElement,{childList:true,subtree:true});}catch(e){}})();`
          }}
        />
        {/* Nav shadow at top-of-page. This runs in <head>, where
            document.body does NOT exist yet — the old version read
            document.body.classList immediately, threw "Cannot read properties
            of null" on EVERY page load, and died before it could attach the
            scroll listener. So 'at-top' was never set, and since the rule is
            `body:not(.at-top) nav.sticky { box-shadow }` the sticky nav wore
            its scrolled shadow permanently, including at the very top.
            Wait for the body, then behave exactly as intended. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(()=>{const u=()=>{if(document.body)document.body.classList.toggle('at-top',window.scrollY<8);};const start=()=>{u();window.addEventListener('scroll',u,{passive:true});};if(document.body)start();else document.addEventListener('DOMContentLoaded',start,{once:true});})();`
          }}
        />
        {/* Google Consent Mode v2 — denied by default so GA4 + Google
            Ads run in cookieless/modeled mode until the visitor accepts
            in the cookie banner. The banner's Accept handler then calls
            gtag('consent','update',{...granted}). A prior 'full' choice
            is restored here on load so returning visitors aren't gated. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('consent','default',{ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'denied'});try{if(localStorage.getItem('cookie-consent')==='full'){gtag('consent','update',{ad_storage:'granted',ad_user_data:'granted',ad_personalization:'granted',analytics_storage:'granted'});}}catch(e){}`,
          }}
        />
        {/* gtag.js loads after the page is interactive (next/script): as a
            raw <script async> in <head> the browser's preload scanner fetched
            GA + the Ads library ahead of the app bundle on every page. The
            config calls below queue in dataLayer and run when it lands, so
            nothing is lost. The Google sign-in loader that also lived here
            is injected by GoogleSignInButton on the pages that have one. */}
        <Script src="https://www.googletagmanager.com/gtag/js?id=G-8H5VGFLJ71" strategy="afterInteractive" />
        <script dangerouslySetInnerHTML={{ __html: `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','G-8H5VGFLJ71');gtag('config','AW-18099653912');` }} />
        {/* Microsoft Clarity — heatmaps + session recordings. Gated on
            cookie consent: window.tccLoadClarity() injects the tag and
            only runs now if the visitor already accepted. The cookie
            banner's Accept handler calls it on opt-in. Project
            wtgnj60bjp; NEXT_PUBLIC_CLARITY_ID overrides if rotated. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `window.tccLoadClarity=function(){if(window.__tccClarityLoaded)return;window.__tccClarityLoaded=1;(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y)})(window,document,"clarity","script","${process.env.NEXT_PUBLIC_CLARITY_ID || "wtgnj60bjp"}");};try{if(localStorage.getItem('cookie-consent')==='full')window.tccLoadClarity();}catch(e){}`,
          }}
        />
        {/* First-party visitor ID — generates on first visit, persists in
            cookie + localStorage across sessions. Attached to every GA4
            event via dataLayer + sent to /api/lead so we can correlate
            multi-visit funnels for the same person. Skywalker 2026-05-19. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var c=document.cookie.split('; ').find(function(r){return r.indexOf('tcc_visitor_id=')===0});var v=c?c.substring(15):null;if(!v){try{v=localStorage.getItem('tcc_visitor_id')||null}catch(e){}}if(!v){v='v'+Date.now().toString(36)+Math.random().toString(36).slice(2,10);}document.cookie='tcc_visitor_id='+v+'; path=/; max-age=63072000; samesite=lax';try{localStorage.setItem('tcc_visitor_id',v)}catch(e){}window.__tccVid=v;window.dataLayer=window.dataLayer||[];window.dataLayer.push({visitor_id:v});}catch(e){}})();`,
          }}
        />
        <meta name="google-site-verification" content="BZt20XeVKiVl8Pb0tnXR0LwGJnweRfDtDUdInz1O2tU" />
        <meta name="trustpilot-one-time-domain-verification-id" content="bb9ae689-f93e-4f7a-b089-a9ca8f8c4bd5" />
        <meta name="twilio-domain-verification" content="b135ecca36c4a3585b1b75b5cab927a6" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            // The business (same id on every page, see app/lib/seo.ts) and the site's name,
            // which Google shows above the result.
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@graph": [
                {
                  ...BUSINESS,
                  "description": "Austin's trusted phone and device buyback service. Sell your iPhone, Samsung, MacBook, or game console for top dollar.",
                  "hasOfferCatalog": {
                    "@type": "OfferCatalog",
                    "name": "Device Buyback Prices",
                    "itemListElement": buybackOffers
                  }
                },
                {
                  "@type": "WebSite",
                  "@id": WEBSITE_ID,
                  "name": "Top Cash Cellular",
                  "url": `${SITE_URL}/`,
                  "publisher": { "@id": BUSINESS["@id"] },
                },
              ],
            }),
          }}
        />
      </head>
      {/* suppressHydrationWarning: the inline script above adds "at-top"
          before React hydrates, which React 19 logged as a mismatch. */}
      <body className="min-h-full flex flex-col" suppressHydrationWarning>
        {children}
        {/* Site-wide chat: the /go overlay behind a floating button (see components/SiteChat) */}
        <SiteChat />
        {/* Vercel Analytics — Skywalker 2026-05-19 "ready to go live"
            visitor dashboard. Auto-enables in the Vercel project's
            Analytics tab; pageviews + path metrics for free, no config.
            Custom events fire via track() inside the funnel — see
            app/page.tsx funnel_step / funnel_submit / funnel_abandon.  */}
        <Analytics />
        {/* Meta Pixel (dataset "TCC Web") — no-op unless NEXT_PUBLIC_META_PIXEL_ID is set. */}
        <MetaPixel />
        {/* Vercel Speed Insights — Core Web Vitals (LCP / CLS / INP /
            TTFB) reported to vercel.com → project → Speed Insights.
            Lets us catch perf regressions on the funnel without
            running lighthouse manually. */}
        <SpeedInsights />
      </body>
    </html>
  );
}
