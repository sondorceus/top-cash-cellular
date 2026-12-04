// The device search (header box and the box on the home, brand and model steps).
//
// It used to show only names that contain exactly what was typed, so "S24 Plus" missed
// "Galaxy S24+", and "samsung s24", "iphone16", "ps5" and "macbook air m2" found nothing.
//
// What was found before is still found, in the same order: the looser steps below run
// only when the exact text finds nothing. Checked by scripts/check-search.ts (prebuild).

type Item = { label: string; deviceType: string | null };

// Words a seller types that are not in the model's own name.
const ALSO: Record<string, string> = {
  iphone: "apple phone", android: "samsung phone", pixel: "google phone",
  ipad: "apple tablet", samsung_tab: "samsung tablet", surface: "microsoft tablet laptop", lenovo_tab: "lenovo tablet", oneplus_tab: "oneplus tablet", google_tab: "google tablet",
  macbook: "apple laptop", samsung_pc: "samsung laptop", lenovo: "lenovo laptop", dell: "dell laptop", alienware: "dell alienware laptop", hp: "hp laptop", acer: "acer laptop", lg_pc: "lg laptop", asus_pc: "asus laptop",
  apple_desktop: "apple desktop", dell_desktop: "dell desktop", lenovo_desktop: "lenovo desktop", hp_desktop: "hp desktop", asus_desktop: "asus desktop", alienware_desktop: "dell alienware desktop", msi_desktop: "msi desktop",
  sony: "sony playstation console", microsoft: "microsoft xbox console", nintendo: "nintendo console",
  applewatch: "apple smartwatch", pixelwatch: "google smartwatch", garmin: "garmin watch smartwatch", samsungwatch: "samsung smartwatch",
  dji: "dji drone", apple_vr: "apple vr headset", meta_vr: "meta oculus vr headset", valve_vr: "valve steam vr headset", psvr: "sony playstation vr headset",
};

/** Lower case, with a "+" that follows a name or number spelled out: "S24+" is "s24 plus". */
export const plain = (s: string) => s.toLowerCase().replace(/([a-z0-9])\s*\+/g, "$1 plus ").replace(/\s+/g, " ").trim();
const squash = (s: string) => plain(s).replace(/[^a-z0-9]/g, "");
const words = (s: string) => plain(s).split(/[^a-z0-9.]+/).filter(Boolean);

export function searchCatalog<T extends Item>(items: T[], query: string): T[] {
  const raw = query.toLowerCase().trim();
  if (!raw) return [];
  const first = (hits: T[], exact: (i: T) => boolean) => [...hits.filter(exact), ...hits.filter((i) => !exact(i))];

  // 1. The name contains what was typed ("+" and "plus" are the same thing). The exact
  //    name goes first: only 12 show, and "Galaxy Book" sat behind a dozen longer names.
  const typed = plain(raw);
  const same = items.filter((i) => i.label.toLowerCase().includes(raw) || plain(i.label).includes(typed));
  if (same.length) return first(same, (i) => plain(i.label) === typed);

  // 2. The same, with the spaces left out: "iphone16", "s24ultra", "16 promax", "ps5".
  const q = typed.replace(/\bps ?([1-5])\b/g, "playstation $1");
  const sq = squash(q);
  if (sq.length >= 3) {
    const close = items.filter((i) => squash(i.label).includes(sq));
    if (close.length) return first(close, (i) => squash(i.label) === sq);
  }

  // 3. Every typed word is in the name or is its maker, in any order: "samsung s24",
  //    "google pixel 9 pro", "macbook air m2". Then without the storage, then with a
  //    number that is still being typed ("apple iphone 1").
  const all = words(q);
  const bare = words(q.replace(/\b(64|128|256|512|1024)\b(?! ?(gb|tb))|\b\d+ ?(gb|tb)\b|\bunlocked\b/g, " "));
  // "samsung s8" is an old phone, not the Tab S8.
  const noTabs = all.some((w) => /^s\d/.test(w)) && !all.some((w) => w.startsWith("tab"));
  for (const [tokens, loose] of [[all, false], [bare, false], [bare, true]] as const) {
    if (!tokens.length) continue;
    const hits = items.filter((i) => {
      const name = words(i.label);
      if (noTabs && name.includes("tab")) return false;
      const have = [...name, ...words(ALSO[i.deviceType ?? ""] ?? "")], run = squash(i.label);
      return tokens.every((t) => /^\d+$/.test(t)
        ? have.some((w) => w.startsWith(t) && (loose || !/^[\d.]/.test(w.slice(t.length))))
        : have.some((w) => w.startsWith(t)) || (t.length >= 4 && run.includes(squash(t))));
    });
    if (hits.length) return first(hits, (i) => words(i.label).every((w) => w === "galaxy" || tokens.includes(w)));
  }
  return [];
}
