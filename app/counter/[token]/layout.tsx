import type { Metadata } from "next";

// /counter/[token] is a client component, so it cannot export metadata
// itself. It inherited the root metadata: the homepage <title> in the tab
// and `robots: index, follow` with a canonical pointing at the token URL.
// The page shows a customer's updated offer and its link is e-mailed, so a
// crawler that ever reaches one could index a customer's trade. Same fix as
// /offer/[leadId]/layout.tsx. 2026-12-06.
export const metadata: Metadata = {
  title: "Your Updated Offer | Top Cash Cellular",
  robots: { index: false, follow: false },
};

export default function CounterLayout({ children }: { children: React.ReactNode }) {
  return children;
}
