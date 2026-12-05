// Pictures by color: the "What color is it?" question and the phone's picture after it.
//
// For every model listed here the site asks the color on each quote, in any condition,
// and shows our own drawing of that phone in that color (scripts/phone-art/draw.mjs).
// The color is only a picture: every color gets the same offer, except on the sealed
// phones the buyer pays by color (SEALED_COLOR_ADDS in app/data/prices.ts), which ask
// with the same ids and names. A model that isn't listed asks nothing new and keeps its
// usual picture. To add one: draw it, list it below; nothing else has to change.
// The model's name must be the site's own (its label in app/page.tsx): an order only
// carries "iPhone 15 Pro" and "256 GB (Blue Titanium)", and that is how its page finds
// the picture. scripts/check-color-images.ts (prebuild) checks all of this.
import { sealedColorOptions, type SealedColor } from "./prices";

export type DeviceColor = SealedColor & { src: string };
type ColorSet = { label: string; colors: DeviceColor[] };
const set = (label: string, file: string, colors: [id: string, name: string, hex: string][]): ColorSet =>
  ({ label, colors: colors.map(([id, name, hex]) => ({ id, label: name, hex, src: `/devices/${file}-${id}.webp` })) });

const PRO_17 = (label: string, file: string) => set(label, file, [["blue", "Blue", "#32374a"], ["orange", "Orange", "#f77e2d"], ["silver", "Silver", "#e4e4e2"]]);
const PRO_16 = (label: string, file: string) => set(label, file, [["black-titanium", "Black Titanium", "#323234"], ["white-titanium", "White Titanium", "#efeeea"], ["natural-titanium", "Natural Titanium", "#c6c0b5"], ["desert-titanium", "Desert Titanium", "#d2b598"]]);
const PRO_15 = (label: string, file: string) => set(label, file, [["black-titanium", "Black Titanium", "#343538"], ["white-titanium", "White Titanium", "#efeeeb"], ["blue-titanium", "Blue Titanium", "#4a5467"], ["natural-titanium", "Natural Titanium", "#c3bdb2"]]);
const PRO_14 = (label: string, file: string) => set(label, file, [["space-black", "Space Black", "#3c3b3a"], ["silver", "Silver", "#ecebe8"], ["gold", "Gold", "#f1e3c6"], ["deep-purple", "Deep Purple", "#5e5268"]]);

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
};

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
