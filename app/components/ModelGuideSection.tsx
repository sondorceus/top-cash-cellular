import Link from "next/link";
import type { Device } from "../data/sell-catalog";
import { joinAnd, type ModelGuide } from "../data/model-guides";

// The "what to know" block on a model page (SEO 2026-12-07). Every rule here repeats the
// quote screen (condition lines), the FAQ (prep, financing, the 14-day hold, the wipe) or
// the grading guide (what we check). Server-rendered, so search engines read it.
const ACCOUNT: Record<ModelGuide["brand"], { check: string; prep: string; lockName: string }> = {
  apple: {
    check: "Find My is off and the phone is signed out of iCloud",
    prep: "Sign out of iCloud and turn off Find My",
    lockName: "Find My",
  },
  samsung: {
    check: "your Google and Samsung accounts are signed out (Google FRP and Samsung Reactivation Lock off), with no Knox Guard finance lock",
    prep: "Sign out of your Google and Samsung accounts",
    lockName: "your Google or Samsung account",
  },
  google: {
    check: "your Google account is signed out (Google FRP off)",
    prep: "Sign out of your Google account",
    lockName: "your Google account",
  },
};

export function ModelGuideSection({ device, guide, storages }: { device: Device; guide: ModelGuide; storages: string[] }) {
  const a = ACCOUNT[guide.brand];
  const name = device.name;
  const unlockId = guide.brand === "apple" ? "Face ID" : "the fingerprint sensor";
  const faqs: { q: string; a: React.ReactNode }[] = [
    {
      q: `How much is my ${name} worth?`,
      a: (
        <>
          {device.customQuote ? "We give a custom quote for this model." : `Up to $${device.price}.`} The exact number depends on storage, carrier and
          condition. Once you quote, the price holds for 14 days if the phone matches what you picked.
        </>
      ),
    },
    {
      q: `Do you buy a cracked ${name}?`,
      a: <>Yes. Pick Broken when you quote if the screen or back is cracked or something doesn&apos;t work. It needs to power on; a phone with no power or serious water damage may be priced as parts.</>,
    },
    {
      q: `Can I sell my ${name} if I still owe on it?`,
      a: (
        <>
          Often yes, at a lower offer, as long as the carrier account is current and the IMEI is clean. We can&apos;t buy a phone with a past-due
          balance. More on <Link href="/sell-financed-phone" className="text-[#00c853] hover:underline">selling a financed phone</Link>.
        </>
      ),
    },
    {
      q: `What if my ${name} is locked to my carrier?`,
      a: (
        <>
          We still buy it; locked phones quote below unlocked ones. Your carrier may unlock it once it&apos;s paid off, which can raise the offer.
          {guide.brand === "apple" && (
            <> More on <Link href="/sell-locked-iphone" className="text-[#00c853] hover:underline">selling a carrier-locked iPhone</Link>.</>
          )}
        </>
      ),
    },
    {
      q: `What if ${a.lockName} is still on?`,
      a: <>We can&apos;t buy a phone that is still tied to someone&apos;s account. Turn it off before you ship, or we&apos;ll walk you through it at the meetup.</>,
    },
    ...(guide.extra ? [guide.extra] : []),
  ];

  return (
    <div className="mb-8">
      <h2 className="text-lg font-bold mb-3">Selling your {name}: what to know</h2>
      <p className="text-[#dcdcdc] text-sm leading-relaxed mb-5">{guide.intro}</p>

      <h3 className="text-base font-bold mb-2">What sets your price</h3>
      <ul className="list-disc pl-5 space-y-2 text-sm text-[#dcdcdc] leading-relaxed mb-5">
        {storages.length > 0 && (
          <li><span className="text-white font-semibold">Storage:</span> we quote the {name} in {joinAnd(storages)}.</li>
        )}
        <li>
          <span className="text-white font-semibold">Carrier:</span> unlocked pays the most. Locked to AT&amp;T, T-Mobile or Verizon? We still buy
          it; pick your carrier and lock status when you quote.
        </li>
        <li>
          <span className="text-white font-semibold">Condition:</span> Excellent means no marks at all and battery health above 90%. Good allows
          visible scratches or small dents, with battery health above 80%. Fair is heavy wear with no cracked screen; the battery may be below 80%.
          Broken covers a cracked screen or back, broken buttons or other faults, as long as it powers on and has no water damage.
        </li>
        <li>
          <span className="text-white font-semibold">Sealed / Unopened:</span> never activated, in the original box with the matching serial
          number and the accessories unopened.
        </li>
      </ul>

      <h3 className="text-base font-bold mb-2">What we check</h3>
      <ul className="list-disc pl-5 space-y-2 text-sm text-[#dcdcdc] leading-relaxed mb-5">
        <li>The IMEI, against the carrier blacklist and lost-or-stolen records. Carrier-locked is fine; blacklisted, lost or stolen phones we can&apos;t buy.</li>
        <li>That {a.check}.</li>
        <li>Battery health{guide.brand === "apple" ? ", from Settings › Battery" : ", with a diagnostic"}.</li>
        <li>The screen, speakers, microphones, cameras, charging port, Wi-Fi, Bluetooth and {unlockId}.</li>
      </ul>

      <h3 className="text-base font-bold mb-2">Before you sell</h3>
      <ol className="list-decimal pl-5 space-y-2 text-sm text-[#dcdcdc] leading-relaxed mb-2">
        <li>Back it up.</li>
        <li>{a.prep}.</li>
        <li>Remove the screen passcode.</li>
        <li>
          {guide.esimOnlyUS
            ? "US models have no SIM tray, so move your eSIM to your new phone first."
            : "Take out the SIM card, and move any eSIM to your new phone."}
        </li>
        <li>Charge it to at least 20% so we can power it on and check it.</li>
      </ol>
      <p className="text-[#9a9a9a] text-xs mb-5">You don&apos;t need to wipe it: every device gets a NIST 800-88–aligned wipe before resale or recycling.</p>

      <h3 className="text-base font-bold mb-2">Questions</h3>
      <div className="space-y-3">
        {faqs.map((f) => (
          <div key={f.q} className="bg-white/5 border border-white/10 rounded-xl px-4 py-3">
            <p className="text-white text-sm font-semibold mb-1">{f.q}</p>
            <p className="text-[#dcdcdc] text-sm leading-relaxed">{f.a}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
