// Search and share facts in one place (2026-12-07). Everything here repeats what the site
// already tells customers: the phone from constants.ts, the hours from the footer, meetups in
// the Austin area and mail-in from anywhere in the US. Add a profile to SAME_AS only once it
// is live and run by the business.
import { BRAND, EMAIL, MARKETING_DOMAIN, PHONE } from "./constants";

export const SITE_URL = `https://${MARKETING_DOMAIN}`;
// Every page's business record carries this id, so Google reads them as one business
// (the /reviews rating included).
export const BUSINESS_ID = `${SITE_URL}/#business`;
export const WEBSITE_ID = `${SITE_URL}/#website`;

// The share picture for link previews (Messenger, Marketplace, texts). A page that sets its
// own openGraph replaces the root one whole, so it has to name the picture again.
export const SHARE_IMAGE = {
  url: `${SITE_URL}/logo.jpg`,
  width: 1376,
  height: 768,
  alt: "Top Cash Cellular — sell your phone for top dollar in Austin, TX",
};

export const SAME_AS = ["https://www.trustpilot.com/review/topcashcellular.com"];

// The business record. Pages add their own description.
export const BUSINESS = {
  "@type": "LocalBusiness",
  "@id": BUSINESS_ID,
  name: BRAND,
  url: `${SITE_URL}/`,
  email: EMAIL,
  telephone: `+1-${PHONE.slice(0, 3)}-${PHONE.slice(3, 6)}-${PHONE.slice(6)}`,
  logo: `${SITE_URL}/icon-512.png`,
  image: SHARE_IMAGE.url,
  priceRange: "$$",
  address: { "@type": "PostalAddress", addressLocality: "Austin", addressRegion: "TX", addressCountry: "US" },
  // Meetups in the Austin area; mail-in from anywhere in the US.
  areaServed: [
    { "@type": "City", name: "Austin", "@id": "https://www.wikidata.org/wiki/Q16559" },
    { "@type": "Country", name: "United States" },
  ],
  openingHoursSpecification: [
    {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
      opens: "08:00",
      closes: "20:00",
    },
  ],
  sameAs: SAME_AS,
} as const;

// An offer to BUY the item (we pay the seller), not to sell it.
export const BUY = "http://purl.org/goodrelations/v1#Buy";

// Home › … breadcrumbs for search results. Paths start with "/".
export function breadcrumbs(items: [name: string, path: string][]) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: [["Home", "/"] as [string, string], ...items].map(([name, path], i) => ({
      "@type": "ListItem",
      position: i + 1,
      name,
      item: `${SITE_URL}${path === "/" ? "/" : path}`,
    })),
  };
}
