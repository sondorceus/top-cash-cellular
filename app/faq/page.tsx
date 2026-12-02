import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { SlideOnScrollNav } from "../components/SlideOnScrollNav";
import { HeaderSearch } from "../components/HeaderSearch";
import SiteFooter from "../components/SiteFooter";
import FaqList from "./FaqList";
import { PHONE_DISPLAY } from "../lib/constants";

export const metadata: Metadata = {
  title: "FAQ — Top Cash Cellular | Trade-In Questions Answered",
  description: "Common questions about trading in your phone, tablet, laptop, or console with Top Cash Cellular. Payment timing, condition checks, shipping, and more.",
  alternates: { canonical: "https://topcashcellular.com/faq" },
};

// `aText` is a plain-text mirror of `a` for entries whose answer is JSX
// (links can't go into JSON-LD). String answers feed the schema directly.
const FAQ: { q: string; a: ReactNode; aText?: string }[] = [
  {
    q: "What devices do you accept?",
    a: "Phones (iPhone, Samsung Galaxy, Google Pixel), tablets (iPad, Galaxy Tab), MacBooks + PC laptops (HP, Lenovo, Dell, ASUS, Acer, Alienware), game consoles (PS5, Xbox, Nintendo Switch), smartwatches (Apple Watch, Galaxy Watch, Pixel Watch, Garmin), drones (DJI), VR headsets (Meta Quest, Valve Index, Apple Vision Pro), and Mac desktops (iMac, Mac mini, Mac Studio). If you have something unusual and don't see it on the picker, hit \"Other\" — we'll give you a manual quote within an hour.",
  },
  {
    q: "How fast do I get paid?",
    a: "Most payouts go out the same business day we receive and verify your device (typically within 24 hours of arrival; weekends and after-hours arrivals process on the next business day). Cash App and Zelle land within minutes of being sent. Bitcoin (BTC) sends on-chain within ~30 minutes. Local Austin pickups get cash on the spot after a quick ~15-minute inspection.",
  },
  {
    q: "What if my device arrives in worse condition than I quoted?",
    a: "We send you a revised offer with photos and a written explanation. You can accept the new offer, or have the device shipped back to you free of charge. No surprise deductions.",
  },
  {
    q: "Is the price you quote on the website actually what I'll get?",
    a: "Yes — provided your device matches the condition tier you selected (Sealed, Excellent, Good, Fair, Broken), isn't activation-locked (iCloud/Find My, Google FRP, or a Samsung Knox Guard / finance lock — also called KG-lock), and isn't reported lost or stolen. Carrier-locked is fine — we buy locked phones, and the quote just reflects your carrier/lock status. Phones still on an installment plan are eligible too — we buy them at a reduced rate, as long as the account is current and the IMEI is clean. Read the condition tier descriptions on the quote page carefully.",
  },
  {
    q: "Do you cover shipping?",
    a: "Yes. We email a pre-paid FedEx label as soon as you submit. You drop the box off at any FedEx location.",
  },
  {
    q: "Step-by-step — how does shipping actually work?",
    a: "1. Submit your trade-in on our site and pick \"Ship It.\" 2. Within seconds we email you a prepaid FedEx label (PDF) along with packing instructions. 3. Pack it in a sturdy box with padding on all sides so the device can't shift or rattle — phones can go in a well-padded mailer, but laptops and tablets must ship in a real box, never a loose mailer. Selling several devices? They all go in the same box on the same label — wrap each one separately. 4. Tape the label flat on top, barcode visible. 5. Drop at any FedEx location or self-service drop box — no appointment, no waiting. 6. FedEx scans it, we get a tracking ping, and you can watch it on our /track page or in FedEx's app.",
  },
  // 2026-09-30: one label = one box, several devices per box. A seller with
  // two phones on one label was told the second needed its own label.
  {
    q: "Can I ship more than one device in the same box?",
    a: "Yes. One free prepaid FedEx label covers one box, and one box can hold several devices — roughly up to 15 phones, 5 tablets or 2 laptops fit in a medium box. Each device keeps its own locked offer. Lock each device in the chat (or quote them together on the homepage) before you ship so we know what's in the box, then pack them together and drop the box at any FedEx location.",
  },
  {
    // 2026-09-30 (review): only a label printed in our chat can take a device
    // later, only phones, and only while the label has room for one.
    q: "I already have a label — can I add another phone to the box?",
    a: `Usually, as long as you haven't dropped the box off yet. If your label came from our chat, reopen that chat (the link we texted you), lock the new phone and tap "put it in my box — same label" — it rides in the same box on the same label, so there's nothing new to print. That works for phones while the label has room for another (the chat tells you); a tablet, laptop or console gets its own label. If your box already went out, tap "my box already shipped — new label" and the chat prints a new free label right away. If your label came by e-mail, text us at ${PHONE_DISPLAY} and we'll add the new phone or send another label.`,
  },
  {
    q: "How should I pack several phones in one box?",
    // 2026-09-30 (review): opening a sealed box to sign out forfeits the
    // Sealed grade the seller locked.
    a: "1. On each device you've used (leave a sealed device sealed — don't open it), sign out of iCloud, Google and Samsung accounts, and take out the SIM and the case. 2. Wrap each device separately so the screens don't touch. 3. Fill the gaps so nothing shifts or rattles. 4. Use a plain box — a sealed device's retail box goes inside the plain box. 5. Tape the label flat on top and drop the box at any FedEx location (labels are drop-off, not pickup).",
  },
  {
    q: "How do I track my package?",
    a: <>Two ways. (1) Use the FedEx tracking number we email you at fedex.com/track. (2) Visit our <Link href="/track" className="text-[#00c853] hover:underline">/track page</Link>, enter your phone or email, and see the live status of every device you've sent us — from \"label minted\" to \"received\" to \"paid.\" No password, identity is the contact info itself.</>,
    aText: "Two ways. (1) Use the FedEx tracking number we email you at fedex.com/track. (2) Visit our /track page, enter your phone or email, and see the live status of every device you've sent us — from \"label minted\" to \"received\" to \"paid.\" No password, identity is the contact info itself.",
  },
  {
    q: "What if I don't have a printer?",
    a: "Two options. (1) FedEx Office: forward the label email to your phone, show the QR code at any FedEx Office counter, and they'll print + ship it free. (2) Reply to the label email asking for a paper label — we'll USPS one to you within a day. Most customers use FedEx Office because it's faster.",
  },
  {
    q: "What about insurance during shipping?",
    // 2026-09-30 (review): "still carries $100" contradicted "the value on
    // the label, capped at $100" (fedex.ts declaredAmount).
    a: "Our prepaid FedEx label includes up to $100 of base shipping coverage per box — that's what we cover if a package is lost or damaged in transit. It's per box, not per device, so a box with several phones in it carries up to $100 of base coverage in total — the value of what was on the label when it printed, capped at $100 — so adding a phone to a box that already has its label doesn't raise it. We do not cover the full device value. If what's in your box is worth more and you want it fully protected, you're responsible for declaring and paying for the additional insurance at the FedEx counter when you drop it off. By choosing to ship, you agree to the $100-per-box coverage limit. Want to skip carrier-shipping risk entirely? Pick a local Austin meetup instead — paid on the spot.",
  },
  {
    q: "Can I change my mind after shipping?",
    a: "Yes. If you reject the final offer for any reason, we ship the device back to you at our cost — no questions asked.",
  },
  {
    q: "How does your price compare to Apple Trade-In or my carrier?",
    a: "The quote page shows a side-by-side with Apple Trade-In and major carriers — pulled from each company's own published values — so you can sanity-check before you sell. On current-generation flagships that Apple/Samsung don't accept yet, we say so directly. And if your quote shows the \"Got a higher offer?\" pill and you find a higher legitimate offer elsewhere, click it and we'll beat it by $25.",
  },
  {
    q: "What if my package weighs more than the prepaid label says?",
    a: "The prepaid label runs on our shipping account, so if your box comes in heavier than the label estimated, FedEx bills us — never you. Just make sure everything in the box is a device you quoted — several in one box is fine.",
  },
  {
    q: "What happens to my data?",
    a: "Every device gets a full factory wipe before resale or recycling, following NIST 800-88 data-sanitization guidelines. You can also wipe the device yourself before shipping — recommended.",
  },
  {
    q: "Do you buy broken or cracked devices?",
    a: "Yes — most of them. Pick the 'Broken' tier when getting your quote. Some catastrophic damage (severe water, motherboard failure with no power) may be priced as parts.",
  },
  {
    q: "What if my device still has a balance on it?",
    a: "We can still buy devices that aren't fully paid off — but the offer may be lower. Carriers can blacklist a device for unpaid balance, which makes it unsellable on the secondary market. We adjust the offer to account for that risk. Stolen or fraud-reported devices are different — those we do not buy.",
  },
  {
    q: "What about my SIM card?",
    a: "Pull it before you ship. We discard SIMs at the wipe stage regardless, so leaving yours in just means you're losing a piece of plastic that's still tied to your number. Same goes for SD cards on Androids.",
  },
  {
    q: "Do I need to include the charger, cable, or original box?",
    a: "Only if you picked Sealed condition — that requires the original box + all unopened accessories. For Excellent / Good / Fair / Broken, just send the device. Power cable is optional but appreciated for laptops + consoles (we'll knock the offer down a little if missing on those specifically).",
  },
  {
    q: "How do I find my exact model?",
    a: "iPhone: Settings → General → About → look for \"Model Name\" (e.g. \"iPhone 16 Pro Max\"). Android: Settings → About phone → Model number. MacBook: Apple menu → About This Mac. Most laptops have a sticker on the bottom. Game consoles: model is printed on the back near the serial. If you're not sure, pick the closest match in our picker and our intake team will adjust the offer if it turns out to be a different SKU.",
  },
  {
    q: "What does \"unlocked\" mean and why does it matter?",
    a: "An unlocked phone works on any carrier (AT&T, T-Mobile, Verizon, prepaid). A carrier-locked phone only works with the carrier that originally sold it. Unlocked phones resell at a premium — we pay $50-300 more for unlocked depending on model. Most phones bought outright (paid in full) are unlocked. Phones bought on carrier installment plans are usually locked until paid off. Check by inserting a different carrier's SIM — if it works, you're unlocked.",
  },
  {
    q: "How long is my quote locked in?",
    a: "14 days. Your quoted price is locked for 14 days from the quote — to keep it, drop off (or meet us locally) within that window and have the device match the model, storage, condition, lock, and financing status you selected. Past 14 days we re-quote at current market — sometimes higher, sometimes lower.",
  },
  {
    q: "I didn't get my confirmation email — what now?",
    a: <>Check spam / promotions first (Gmail loves to filter us). If still missing, email <a href="mailto:support@topcashcellular.com" className="text-[#00c853] hover:underline">support@topcashcellular.com</a> with the name + device you submitted and we'll resend within an hour. You can also use our <Link href="/track" className="text-[#00c853] hover:underline">/track page</Link> to confirm the lead landed — it shows every submission tied to your phone or email.</>,
    aText: "Check spam / promotions first (Gmail loves to filter us). If still missing, email support@topcashcellular.com with the name + device you submitted and we'll resend within an hour. You can also use our /track page to confirm the lead landed — it shows every submission tied to your phone or email.",
  },
  {
    q: "I picked the wrong payout method — can I change it?",
    a: "Yes — as long as we haven't sent payment yet. Reply to your confirmation email (or email support@topcashcellular.com) with your offer number + the new method. Once Cash App / Zelle / BTC has fired, it's irreversible from our end, but we'll work with you on next steps if you catch it after.",
  },
  {
    q: "I disagree with your inspection — what now?",
    a: "We'll send you photos + the specific issue we found. You have three options: (1) Accept the revised offer. (2) Submit a counter-offer — tell us what you think it's worth and we'll either agree or explain why we can't. (3) Request a free return — we ship the device back at our cost. No hard feelings, no restocking fee.",
  },
  {
    q: "How do coupon codes work?",
    a: "Enter the code on the quote page before adding to cart. Active codes apply a percentage bonus on top of your quote. Codes can be combined with promotions.",
  },
  {
    q: "Is there a minimum age to trade in?",
    a: "You must be 18 or older. Anyone under 18 needs a parent or guardian to complete the trade.",
  },
  {
    q: "I have 5+ devices to trade — is there a faster path?",
    a: <>Yes — visit our <Link href="/bulk" className="text-[#00c853] hover:underline">bulk trade-in page</Link> for a dedicated quote and pickup option.</>,
    aText: "Yes — visit our bulk trade-in page for a dedicated quote and pickup option.",
  },
  {
    q: "What won't you buy?",
    a: "To keep every sale clean, we don't buy: lost or stolen devices, fraud-reported devices, devices tied to an active theft claim, iCloud/Find My–locked or Google FRP–locked devices, Samsung Knox Guard / finance-locked (KG-locked) devices, blacklisted IMEIs, or any device you can't confirm you legally own. Carrier-locked (SIM-locked) phones are fine — those we do buy. We check each IMEI/serial against blacklist and lost/stolen databases before paying.",
  },
  {
    q: "How do I prep my device before selling?",
    a: "Quick checklist before your meetup or shipment: 1. Back up your device. 2. Sign out of iCloud / Find My, Google / FRP, and any Samsung account — this is required, we can't buy a locked device. 3. Remove your screen passcode. 4. Take out your SIM and any SD card. 5. Charge to at least 20% so we can power it on and inspect. 6. Only bring the original box if you're claiming Sealed / Like-new. You don't need to wipe it yourself — we run a NIST 800-88–aligned wipe — but signing out of your accounts is the one step only you can do.",
  },
  {
    q: "How does a local Austin meetup work?",
    a: "We meet at a safe public spot in the Austin area and inspect the device together, right in front of you — 10–15 minutes. You sign out of any iCloud / Google / Samsung lock on the spot if you haven't already, we agree on the final number, and you're paid before you leave (cash, Cash App, or Zelle). You get a receipt by email or text showing the device, serial/IMEI, final price, payout method, and time. No shipping, no waiting.",
  },
];

// Groups the flat FAQ list above into sections for display. Each entry
// lists the exact `q` strings that belong to the section; the render
// filters FAQ by these. Keeps answer copy untouched in one place.
// The match is character-for-character and a miss is silent: the entry
// simply appears in no section (the Apple Trade-In answer was unreachable
// that way until 2026-09-25). Copy the `q` rather than retyping it.
const FAQ_CATEGORIES: { name: string; questions: string[] }[] = [
  {
    name: "Payments & pricing",
    questions: [
      "How fast do I get paid?",
      "What if my device arrives in worse condition than I quoted?",
      "Is the price you quote on the website actually what I'll get?",
      "How does your price compare to Apple Trade-In or my carrier?",
      "How long is my quote locked in?",
      "I picked the wrong payout method — can I change it?",
      "How do coupon codes work?",
    ],
  },
  {
    name: "Shipping & tracking",
    questions: [
      "Do you cover shipping?",
      "Step-by-step — how does shipping actually work?",
      "Can I ship more than one device in the same box?",
      "I already have a label — can I add another phone to the box?",
      "How should I pack several phones in one box?",
      "How do I track my package?",
      "What if I don't have a printer?",
      "What about insurance during shipping?",
      "Can I change my mind after shipping?",
      "What if my package weighs more than the prepaid label says?",
    ],
  },
  {
    name: "Your device",
    questions: [
      "What devices do you accept?",
      "Do you buy broken or cracked devices?",
      "What if my device still has a balance on it?",
      "What about my SIM card?",
      "Do I need to include the charger, cable, or original box?",
      "How do I find my exact model?",
      "What does \"unlocked\" mean and why does it matter?",
      "What won't you buy?",
      "How do I prep my device before selling?",
    ],
  },
  {
    name: "Trust & support",
    questions: [
      "What happens to my data?",
      "I didn't get my confirmation email — what now?",
      "I disagree with your inspection — what now?",
      "Is there a minimum age to trade in?",
      "I have 5+ devices to trade — is there a faster path?",
      "How does a local Austin meetup work?",
    ],
  },
];

const faqJsonLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQ.map((item) => ({
    "@type": "Question",
    name: item.q,
    acceptedAnswer: {
      "@type": "Answer",
      text: typeof item.a === "string" ? item.a : (item.aText ?? ""),
    },
  })),
};

export default function FAQPage() {
  return (
    <main className="min-h-screen flex flex-col bg-[#0a0a0a] text-white">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }} />
      <SlideOnScrollNav className="sticky top-0 z-40 bg-[#0a0a0a]/95 backdrop-blur-xl border-b border-white/10">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <span className="w-9 h-9 rounded-xl bg-black border border-white/15 flex items-center justify-center">
              <span className="w-6 h-6 rounded-lg bg-[#00c853] flex items-center justify-center">
                <svg viewBox="0 0 24 24" className="w-3.5 h-5" fill="none" stroke="#fff" strokeWidth="2">
                  <rect x="6" y="2" width="12" height="20" rx="2.5" />
                  <line x1="10" y1="19" x2="14" y2="19" strokeLinecap="round" />
                </svg>
              </span>
            </span>
            <div className="flex flex-col leading-none">
              <span className="text-[14px] font-extrabold tracking-tight text-white">TOP CASH</span>
              <span className="text-[10px] font-bold tracking-[0.2em] text-[#00c853] uppercase">Cellular</span>
            </div>
          </Link>
          <div className="flex items-center gap-3">
            <HeaderSearch className="flex w-40 sm:w-56 md:w-64" />
            <Link href="/?ask=handoff" className="text-xs text-[#dcdcdc] hover:text-white whitespace-nowrap">← Sell now</Link>
          </div>
        </div>
      </SlideOnScrollNav>

      <div className="max-w-3xl mx-auto px-4 pt-10 pb-16">
        <h1 className="text-4xl font-bold mb-3">Frequently Asked Questions</h1>
        <p className="text-[#dcdcdc] mb-10">Everything you need to know before trading in.</p>

        <FaqList faq={FAQ} categories={FAQ_CATEGORIES} />

        <div className="mt-12 bg-[#00c853]/10 border border-[#00c853]/30 rounded-2xl p-6 text-center">
          <p className="text-white font-semibold mb-2">Didn&apos;t see your question?</p>
          <p className="text-[#e5e5e5] text-sm mb-4">Email us — we usually reply within 1 business hour, Mon–Sat 8 AM–8 PM CT (next business day after hours).</p>
          <a href="mailto:support@topcashcellular.com" className="inline-block bg-[#00c853] text-[#0a0a0a] px-6 py-3 rounded-full font-semibold hover:bg-[#00e676] transition">Get help →</a>
        </div>
      </div>

      <SiteFooter />
    </main>
  );
}
