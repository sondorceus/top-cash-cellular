import type { MetadataRoute } from "next";
import { DEVICES } from "./data/sell-catalog";
import { LANDING_PAGES } from "./data/landing-pages";
import { SHOP_CATEGORIES } from "./shop/categories";
import { SHOP_ENABLED } from "./lib/shop-flag";
import { SITE_URL } from "./lib/seo";

// /sitemap.xml, built from the device list and the landing pages (2026-12-07; it was a
// hand-kept public/sitemap.xml whose dates stopped at May). A new model or landing page is
// listed by itself. No dates: Google only trusts them when they are always right.
// Customer pages (/offer, /track, /account, /reviews/new) stay out, as before.
const PAGES = [
  "/", "/faq", "/how-it-works", "/bulk", "/reviews", "/privacy", "/grading-guide",
  "/best-price-guarantee", "/it-asset-disposition", "/shipping-returns", "/terms",
  "/accessibility", "/sms-policy", "/sell",
];

export default function sitemap(): MetadataRoute.Sitemap {
  const paths = [
    ...PAGES,
    ...LANDING_PAGES.map((p) => `/${p.slug}`),
    ...(SHOP_ENABLED ? ["/shop", ...SHOP_CATEGORIES.map((c) => `/shop/c/${c.slug}`)] : []),
    ...DEVICES.map((d) => `/sell/${d.slug}`),
  ];
  return [...new Set(paths)].map((p) => ({ url: p === "/" ? `${SITE_URL}/` : `${SITE_URL}${p}` }));
}
