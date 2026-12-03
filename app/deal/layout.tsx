import type { Metadata } from "next";

// A hand-off page for links we send sellers: it forwards to the homepage and
// carried the homepage's own title, so search engines saw two of it.
export const metadata: Metadata = { robots: { index: false, follow: true } };

export default function DealLayout({ children }: { children: React.ReactNode }) {
  return children;
}
