// Pictures by color: the "What color is it?" question and the device's picture after it.
//
// For every model listed here the site asks the color on each quote, in any condition,
// and shows our own drawing of it in that color (scripts/phone-art/draw.mjs). Phones are
// asked last, before the offer; iPads and MacBooks (`first`) right after the model, so
// the picture is the right color through every question after it.
// The color is only a picture: every color gets the same offer, except on the sealed
// phones the buyer pays by color (SEALED_COLOR_ADDS in app/data/prices.ts), which ask
// with the same ids and names. A model that isn't listed asks nothing new and keeps its
// usual picture. To add one: draw it, list it below; nothing else has to change.
// The model's name must be the site's own (its label in app/page.tsx): an order only
// carries "iPhone 15 Pro" and "256 GB (Blue Titanium)", and that is how its page finds
// the picture. scripts/check-color-images.ts (prebuild) checks all of this.
import { sealedColorOptions, type SealedColor } from "./prices";

export type DeviceColor = SealedColor & { src: string };
type ColorSet = { label: string; colors: DeviceColor[]; first?: true };
const set = (label: string, file: string, colors: [id: string, name: string, hex: string][]): ColorSet =>
  ({ label, colors: colors.map(([id, name, hex]) => ({ id, label: name, hex, src: `/devices/${file}-${id}.webp` })) });

const PRO_17 = (label: string, file: string) => set(label, file, [["blue", "Blue", "#32374a"], ["orange", "Orange", "#f77e2d"], ["silver", "Silver", "#e4e4e2"]]);
const PRO_16 = (label: string, file: string) => set(label, file, [["black-titanium", "Black Titanium", "#323234"], ["white-titanium", "White Titanium", "#efeeea"], ["natural-titanium", "Natural Titanium", "#c6c0b5"], ["desert-titanium", "Desert Titanium", "#d2b598"]]);
const PRO_15 = (label: string, file: string) => set(label, file, [["black-titanium", "Black Titanium", "#343538"], ["white-titanium", "White Titanium", "#efeeeb"], ["blue-titanium", "Blue Titanium", "#4a5467"], ["natural-titanium", "Natural Titanium", "#c3bdb2"]]);
const PRO_14 = (label: string, file: string) => set(label, file, [["space-black", "Space Black", "#3c3b3a"], ["silver", "Silver", "#ecebe8"], ["gold", "Gold", "#f1e3c6"], ["deep-purple", "Deep Purple", "#5e5268"]]);

// iPads and MacBooks: the same color names Apple sells them in.
const first = (s: ColorSet): ColorSet => ({ ...s, first: true });
const MAC: Record<string, [id: string, name: string, hex: string]> = {
  "space-black": ["space-black", "Space Black", "#2f2f32"], silver: ["silver", "Silver", "#d9dadd"], "space-gray": ["space-gray", "Space Gray", "#7b7c80"],
  midnight: ["midnight", "Midnight", "#2b3340"], starlight: ["starlight", "Starlight", "#e1d9ca"], "sky-blue": ["sky-blue", "Sky Blue", "#b9cbdb"], gold: ["gold", "Gold", "#e4cab5"],
};
const mac = (label: string, file: string, colors: string[]) => first(set(label, file, colors.map((c) => MAC[c])));
const MBP = (label: string) => mac(label, "macbook-pro", ["space-black", "silver"]);
const MBP_GRAY = (label: string) => mac(label, "macbook-pro", ["space-gray", "silver"]);
const AIR_M4 = (label: string) => mac(label, "macbook-air", ["sky-blue", "silver", "starlight", "midnight"]);
const AIR_M2 = (label: string) => mac(label, "macbook-air", ["midnight", "starlight", "space-gray", "silver"]);
const IPAD_M4 = (label: string, file: string) => mac(label, file, ["space-black", "silver"]);
const IPAD_2022 = (label: string, file: string) => mac(label, file, ["space-gray", "silver"]);
// iPad Air (M2, M3) and mini (A17 Pro) share one set; the mini 6's Purple is deeper.
// Apple's own swatches (apple.com/ipad/compare).
const IPAD_AIR = (label: string, file: string) => first(set(label, file, [["space-gray", "Space Gray", "#6b696e"], ["blue", "Blue", "#d7e5e6"], ["purple", "Purple", "#e3dee9"], ["starlight", "Starlight", "#e3dcd1"]]));
const IPAD_10 = (label: string) => first(set(label, "ipad-10", [["blue", "Blue", "#6480a3"], ["pink", "Pink", "#de6274"], ["yellow", "Yellow", "#f0d95b"], ["silver", "Silver", "#e3e4e5"]]));

// Galaxy: Samsung's names for the standard colors each launched in (Samsung.com-only
// ones left out, except on the S21 Ultra, which launched in only two). Models that
// share a body and colors share the pictures.
const S26 = (label: string, file: string) => set(label, file, [["black", "Black", "#33363b"], ["white", "White", "#f1f3f5"], ["cobalt-violet", "Cobalt Violet", "#686883"], ["sky-blue", "Sky Blue", "#b2cbd9"]]);
const S25 = (label: string) => set(label, "galaxy-s25", [["navy", "Navy", "#2e3955"], ["icyblue", "Icyblue", "#c4d5e3"], ["silver-shadow", "Silver Shadow", "#acadb1"], ["mint", "Mint", "#cbe2d5"]]);
const S24 = (label: string) => set(label, "galaxy-s24", [["onyx-black", "Onyx Black", "#2e2f32"], ["marble-gray", "Marble Gray", "#cac9c6"], ["cobalt-violet", "Cobalt Violet", "#6a5c97"], ["amber-yellow", "Amber Yellow", "#efe0a8"]]);
const S23 = (label: string, file: string) => set(label, file, [["phantom-black", "Phantom Black", "#303133"], ["cream", "Cream", "#efe8da"], ["green", "Green", "#879581"], ["lavender", "Lavender", "#dcd1e8"]]);
const S22 = (label: string) => set(label, "galaxy-s22", [["phantom-black", "Phantom Black", "#2f2f31"], ["phantom-white", "Phantom White", "#efefed"], ["green", "Green", "#324c44"], ["pink-gold", "Pink Gold", "#ead2c7"]]);

// The top 20 phones by orders and chats (Dec 2026), and the 18 Pro Max that came first.
export const COLOR_IMAGES: Record<string, ColorSet> = {
  ip18pm: set("iPhone 18 Pro Max", "iphone-18-pro-max", [["black", "Black", "#2b2b2d"], ["silver", "Silver", "#e4e4e2"], ["glacier", "Glacier", "#b9d3e3"], ["burgundy", "Burgundy", "#5e1f2d"]]),
  ip17pm: PRO_17("iPhone 17 Pro Max", "iphone-17-pro-max"),
  ip17p: PRO_17("iPhone 17 Pro", "iphone-17-pro"),
  ip17air: set("iPhone 17 Air", "iphone-17-air", [["space-black", "Space Black", "#27282b"], ["cloud-white", "Cloud White", "#f3f3f1"], ["light-gold", "Light Gold", "#efe2c8"], ["sky-blue", "Sky Blue", "#d1e2ef"]]),
  ip17: set("iPhone 17", "iphone-17", [["black", "Black", "#333336"], ["white", "White", "#f4f4f2"], ["mist-blue", "Mist Blue", "#adc1d7"], ["sage", "Sage", "#b2c0a4"], ["lavender", "Lavender", "#d0c5e4"]]),
  ip17e: set("iPhone 17E", "iphone-17e", [["black", "Black", "#2f2f31"], ["white", "White", "#f5f5f3"], ["soft-pink", "Soft Pink", "#f3d7d9"]]),
  ip16pm: PRO_16("iPhone 16 Pro Max", "iphone-16-pro-max"),
  ip16p: PRO_16("iPhone 16 Pro", "iphone-16-pro"),
  ip16: set("iPhone 16", "iphone-16", [["black", "Black", "#3a3a3c"], ["white", "White", "#f6f6f4"], ["pink", "Pink", "#f2b6dc"], ["teal", "Teal", "#acd5d2"], ["ultramarine", "Ultramarine", "#93a3f5"]]),
  ip16e: set("iPhone 16E", "iphone-16e", [["black", "Black", "#2f2f31"], ["white", "White", "#f5f5f3"]]),
  ip15pm: PRO_15("iPhone 15 Pro Max", "iphone-15-pro-max"),
  ip15p: PRO_15("iPhone 15 Pro", "iphone-15-pro"),
  ip15: set("iPhone 15", "iphone-15", [["black", "Black", "#3f4042"], ["blue", "Blue", "#d6e3ec"], ["green", "Green", "#dbe8d6"], ["yellow", "Yellow", "#f6edcc"], ["pink", "Pink", "#f6dde1"]]),
  ip14pm: PRO_14("iPhone 14 Pro Max", "iphone-14-pro-max"),
  ip14p: PRO_14("iPhone 14 Pro", "iphone-14-pro"),
  ip14: set("iPhone 14", "iphone-14", [["midnight", "Midnight", "#2f353e"], ["starlight", "Starlight", "#f5f0e8"], ["purple", "Purple", "#e3d9ec"], ["blue", "Blue", "#b3c8dc"], ["yellow", "Yellow", "#f8eab3"], ["red", "Red", "#c4162f"]]),
  ip13: set("iPhone 13", "iphone-13", [["midnight", "Midnight", "#2a3139"], ["starlight", "Starlight", "#f6f2ea"], ["blue", "Blue", "#2d5f88"], ["pink", "Pink", "#f9e0dc"], ["green", "Green", "#3c5140"], ["red", "Red", "#c21026"]]),
  ip12p: set("iPhone 12 Pro", "iphone-12-pro", [["graphite", "Graphite", "#545351"], ["silver", "Silver", "#f0f0ee"], ["gold", "Gold", "#f3e6cd"], ["pacific-blue", "Pacific Blue", "#36536a"]]),
  ip11: set("iPhone 11", "iphone-11", [["black", "Black", "#1e1f20"], ["white", "White", "#f7f7f5"], ["green", "Green", "#c3e7d6"], ["yellow", "Yellow", "#fde68a"], ["purple", "Purple", "#d8d3e6"], ["red", "Red", "#c00d2e"]]),
  gs25u: set("Galaxy S25 Ultra", "galaxy-s25-ultra", [["titanium-silverblue", "Titanium Silverblue", "#b4c0d1"], ["titanium-black", "Titanium Black", "#2a2c2f"], ["titanium-gray", "Titanium Gray", "#9b9995"], ["titanium-whitesilver", "Titanium Whitesilver", "#e8e8e6"]]),
  px10a: set("Pixel 10a", "pixel-10a", [["obsidian", "Obsidian", "#2f3032"], ["fog", "Fog", "#e4e6e4"], ["lavender", "Lavender", "#cac1e4"], ["berry", "Berry", "#bd4a72"]]),
  // The rest of the Galaxy S line back to the S21, and the Z Fold and Flip 6 to 8.
  gs26u: S26("Galaxy S26 Ultra", "galaxy-s26-ultra"),
  gs24u: set("Galaxy S24 Ultra", "galaxy-s24-ultra", [["titanium-black", "Titanium Black", "#2c2d30"], ["titanium-gray", "Titanium Gray", "#a29f9a"], ["titanium-violet", "Titanium Violet", "#b0a6bf"], ["titanium-yellow", "Titanium Yellow", "#ebe2c3"]]),
  gs23u: S23("Galaxy S23 Ultra", "galaxy-s23-ultra"),
  gs22u: set("Galaxy S22 Ultra", "galaxy-s22-ultra", [["phantom-black", "Phantom Black", "#2f2f31"], ["phantom-white", "Phantom White", "#efefed"], ["burgundy", "Burgundy", "#5a2733"], ["green", "Green", "#324c44"]]),
  gs26p: S26("Galaxy S26+", "galaxy-s26"),
  gs25p: S25("Galaxy S25+"),
  gs24p: S24("Galaxy S24+"),
  gs23p: S23("Galaxy S23+", "galaxy-s23"),
  gs22p: S22("Galaxy S22+"),
  gs26: S26("Galaxy S26", "galaxy-s26"),
  gs25: S25("Galaxy S25"),
  gs24: S24("Galaxy S24"),
  gs23: S23("Galaxy S23", "galaxy-s23"),
  gs22: S22("Galaxy S22"),
  gs25edge: set("Galaxy S25 Edge", "galaxy-s25-edge", [["titanium-silver", "Titanium Silver", "#e0e1e2"], ["titanium-jetblack", "Titanium Jetblack", "#28292c"], ["titanium-icyblue", "Titanium Icyblue", "#c3d3e2"]]),
  gs21u: set("Galaxy S21 Ultra", "galaxy-s21-ultra", [["phantom-black", "Phantom Black", "#232426"], ["phantom-silver", "Phantom Silver", "#d3d4d7"], ["phantom-titanium", "Phantom Titanium", "#bdb4a6"], ["phantom-navy", "Phantom Navy", "#343f58"], ["phantom-brown", "Phantom Brown", "#6e5a4c"]]),
  gs21: set("Galaxy S21", "galaxy-s21", [["phantom-gray", "Phantom Gray", "#3e3f42"], ["phantom-white", "Phantom White", "#f0f0ee"], ["phantom-violet", "Phantom Violet", "#a597cf"], ["phantom-pink", "Phantom Pink", "#efcfcb"]]),
  gzfold6: set("Galaxy Z Fold 6", "galaxy-z-fold6", [["silver-shadow", "Silver Shadow", "#c6c7c9"], ["pink", "Pink", "#f0d3d4"], ["navy", "Navy", "#2c3650"]]),
  gzfold7: set("Galaxy Z Fold 7", "galaxy-z-fold7", [["blue-shadow", "Blue Shadow", "#3f4c63"], ["silver-shadow", "Silver Shadow", "#c3c5c8"], ["jetblack", "Jetblack", "#25262a"]]),
  gzfold8: set("Galaxy Z Fold 8", "galaxy-z-fold8", [["graphite", "Graphite", "#44474e"], ["cream", "Cream", "#eeece5"], ["lavender", "Lavender", "#bcb6ca"]]),
  gzflip6: set("Galaxy Z Flip 6", "galaxy-z-flip6", [["silver-shadow", "Silver Shadow", "#c6c7c9"], ["yellow", "Yellow", "#f3e7a7"], ["blue", "Blue", "#b4c6e6"], ["mint", "Mint", "#d0e8db"]]),
  gzflip7: set("Galaxy Z Flip 7", "galaxy-z-flip7", [["blue-shadow", "Blue Shadow", "#3f4c63"], ["jetblack", "Jetblack", "#25262a"], ["coralred", "Coralred", "#e3655c"]]),
  gzflip8: set("Galaxy Z Flip 8", "galaxy-z-flip8", [["graphite", "Graphite", "#44474e"], ["cream", "Cream", "#eeece5"], ["pink", "Pink", "#efc2e1"]]),
  // The iPads and MacBooks quoted most after phones: the iPad Pro row, the Air (M2, M3),
  // mini 6 and 7, iPad 9th to 11th gen, and every Apple-chip MacBook Pro and Air.
  ipadpro13m5: IPAD_M4("iPad Pro 13\" M5", "ipad-pro-13"),
  ipadpro11m5: IPAD_M4("iPad Pro 11\" M5", "ipad-pro-11"),
  ipadpro13m4: IPAD_M4("iPad Pro 13\" M4", "ipad-pro-13"),
  ipadpro11m4: IPAD_M4("iPad Pro 11\" M4", "ipad-pro-11"),
  ipadpro129g6: IPAD_2022("iPad Pro 12.9\" 6th Gen", "ipad-pro-12-9"),
  ipadpro11g4: IPAD_2022("iPad Pro 11\" 4th Gen", "ipad-pro-11-4g"),
  ipadair13m3: IPAD_AIR("iPad Air 13\" M3", "ipad-air-13"),
  ipadair11m3: IPAD_AIR("iPad Air 11\" M3", "ipad-air-11"),
  ipadair13m2: IPAD_AIR("iPad Air 13\" M2", "ipad-air-13"),
  ipadair11m2: IPAD_AIR("iPad Air 11\" M2", "ipad-air-11"),
  ipadmini7: IPAD_AIR("iPad Mini 7th Gen", "ipad-mini-7"),
  ipadmini6: first(set("iPad Mini 6th Gen", "ipad-mini-6", [["space-gray", "Space Gray", "#6b696e"], ["pink", "Pink", "#e8d1cf"], ["purple", "Purple", "#b9b8d1"], ["starlight", "Starlight", "#e3dcd1"]])),
  ipad11: IPAD_10("iPad 11th Gen"),
  ipad10: IPAD_10("iPad 10th Gen"),
  ipad9: first(set("iPad 9th Gen", "ipad-9", [["space-gray", "Space Gray", "#68696e"], ["silver", "Silver", "#e2e3e4"]])),
  mbp16_m5pmax_2026: MBP("MacBook Pro 16\" M5 (2026)"),
  mbp14_m5pmax_2026: MBP("MacBook Pro 14\" M5 (2026)"),
  mbp14_m5_2025: MBP("MacBook Pro 14\" M5 (2025)"),
  mbp16m4: MBP("MacBook Pro 16\" M4 (2024)"),
  mbp14m4: MBP("MacBook Pro 14\" M4 (2024)"),
  mbp16m3: MBP("MacBook Pro 16\" M3 (2023)"),
  // The plain M3 came in Space Gray, the M3 Pro and Max in Space Black.
  mbp14m3: mac("MacBook Pro 14\" M3 (2023)", "macbook-pro", ["space-black", "space-gray", "silver"]),
  mbp16m2: MBP_GRAY("MacBook Pro 16\" M2 (2023)"),
  mbp14m2: MBP_GRAY("MacBook Pro 14\" M2 (2023)"),
  mbp13m1: mac("MacBook Pro 13\" M1 (2020)", "macbook-pro-13-m1", ["space-gray", "silver"]),
  mba_m5_2026: AIR_M4("MacBook Air M5 (13\" & 15\", 2026)"),
  mba_m4_2025: AIR_M4("MacBook Air M4 (13\" & 15\", 2025)"),
  mba15m3: AIR_M2("MacBook Air 15\" M3 (2024)"),
  mba13m3: AIR_M2("MacBook Air 13\" M3 (2024)"),
  mba15m2: AIR_M2("MacBook Air 15\" M2 (2023)"),
  mba13m2: AIR_M2("MacBook Air 13\" M2 (2022)"),
  mba13m1: mac("MacBook Air 13\" M1 (2020)", "macbook-air-m1", ["space-gray", "gold", "silver"]),
};

/** iPads and MacBooks ask the color right after the model; phones ask it last. */
export const asksColorFirst = (modelId?: string | null): boolean => !!(modelId && COLOR_IMAGES[modelId]?.first);

type ColorSpec = { modelId?: string; storage?: string; condition?: string; carrier?: string; carrierLocked?: boolean };
/** The colors to ask about: the priced ones on a sealed phone that pays by color, else the
 *  picture-only ones of a listed model, else none. */
export function colorChoices(o: ColorSpec): SealedColor[] {
  if (!o.modelId) return [];
  const priced = sealedColorOptions({ ...o, modelId: o.modelId });
  return priced.length ? priced : (COLOR_IMAGES[o.modelId]?.colors ?? []);
}

export function colorImage(modelId?: string, colorId?: string | null): string | null {
  return (modelId && colorId && COLOR_IMAGES[modelId]?.colors.find((c) => c.id === colorId)?.src) || null;
}

/** The same by name, for an order that only has "iPhone 18 Pro Max" and "256 GB (Silver)". */
export function colorImageByLabel(model?: string, storage?: string): string | null {
  const name = storage?.match(/\(([^()]+)\)\s*$/)?.[1].trim().toLowerCase();
  const m = name ? Object.values(COLOR_IMAGES).find((s) => s.label === model) : undefined;
  return m?.colors.find((c) => c.label.toLowerCase() === name)?.src ?? null;
}
