// =========================================================================
// MODEL GUIDES — the "what to know" text on /sell/<model> (SEO 2026-12-07).
// =========================================================================
// The top 20 phones by orders and chats (the COLOR_IMAGES list, Dec 2026) get a short
// guide: a few model facts, what sets the price, what we check, how to get ready and a
// few questions. Every rule in the guide repeats what the quote flow, the FAQ or the
// grading guide already says; the condition lines are the quote screen's own. Model
// facts are kept to ones that matter at inspection (ports, buttons, SIM tray).
// Prices are never typed here: the page shows the catalog "up to" number.
// Add a model by adding a row; a page without a row shows no guide.
// =========================================================================

export type Brand = "apple" | "samsung" | "google";

export type ModelGuide = {
  brand: Brand;
  // Two or three sentences about this model, facts only.
  intro: string;
  // US models have no SIM tray (eSIM only).
  esimOnlyUS?: boolean;
  // A question only this model needs.
  extra?: { q: string; a: string };
};

const IPHONE_PRO_17 = "It charges over USB-C and has the Camera Control and Action buttons, which we test along with Face ID.";

export const MODEL_GUIDES: Record<string, ModelGuide> = {
  "iphone-17-pro-max": {
    brand: "apple",
    esimOnlyUS: true,
    intro: `The iPhone 17 Pro Max is Apple's largest 2025 iPhone and the only one sold with a 2 TB option. ${IPHONE_PRO_17}`,
  },
  "iphone-17-pro": {
    brand: "apple",
    esimOnlyUS: true,
    intro: `The iPhone 17 Pro is the smaller of Apple's two 2025 Pro models. ${IPHONE_PRO_17}`,
  },
  "iphone-17-air": {
    brand: "apple",
    esimOnlyUS: true,
    intro: "Apple sells this phone as the iPhone Air: its thinnest iPhone, from 2025, with a single rear camera. It charges over USB-C and has the Camera Control and Action buttons, which we test along with Face ID.",
  },
  "iphone-17": {
    brand: "apple",
    esimOnlyUS: true,
    intro: "The iPhone 17 is Apple's main 2025 model and starts at 256 GB. It charges over USB-C and has the Camera Control and Action buttons, which we test along with Face ID.",
  },
  "iphone-17e": {
    brand: "apple",
    esimOnlyUS: true,
    intro: "The iPhone 17E is the lower-priced model of Apple's iPhone 17 family. It charges over USB-C and unlocks with Face ID, which we test at inspection.",
  },
  "iphone-16-pro-max": {
    brand: "apple",
    esimOnlyUS: true,
    intro: "The iPhone 16 Pro Max is Apple's largest 2024 iPhone, with a titanium frame. It added the Camera Control button; we test it along with the Action button, Face ID and the USB-C port.",
  },
  "iphone-16-pro": {
    brand: "apple",
    esimOnlyUS: true,
    intro: "The iPhone 16 Pro is the smaller of Apple's two 2024 Pro models, with a titanium frame. We test its Camera Control and Action buttons, Face ID and the USB-C port.",
  },
  "iphone-16": {
    brand: "apple",
    esimOnlyUS: true,
    intro: "The iPhone 16 came out in 2024 with the Action button and the new Camera Control button. We test both, along with Face ID and the USB-C port.",
  },
  "iphone-16e": {
    brand: "apple",
    esimOnlyUS: true,
    intro: "The iPhone 16E is Apple's lower-priced model from early 2025. It has one rear camera, Face ID, the Action button and USB-C, but no Camera Control button.",
  },
  "iphone-15-pro-max": {
    brand: "apple",
    esimOnlyUS: true,
    intro: "The iPhone 15 Pro Max (2023) has a titanium frame, the Action button and a 5x telephoto camera, and it was among the first iPhones to charge over USB-C. It starts at 256 GB.",
  },
  "iphone-15-pro": {
    brand: "apple",
    esimOnlyUS: true,
    intro: "The iPhone 15 Pro (2023) has a titanium frame, the Action button and a USB-C port in place of Lightning. We test all of them, along with Face ID.",
  },
  "iphone-15": {
    brand: "apple",
    esimOnlyUS: true,
    intro: "The iPhone 15 (2023) brought the Dynamic Island and USB-C to Apple's main model. We test the USB-C port and Face ID at inspection.",
  },
  "iphone-14-pro-max": {
    brand: "apple",
    esimOnlyUS: true,
    intro: "The iPhone 14 Pro Max (2022) introduced the Dynamic Island and an always-on display. It still charges over Lightning.",
  },
  "iphone-14-pro": {
    brand: "apple",
    esimOnlyUS: true,
    intro: "The iPhone 14 Pro (2022) introduced the Dynamic Island and a 48 MP main camera. It still charges over Lightning.",
  },
  "iphone-14": {
    brand: "apple",
    esimOnlyUS: true,
    intro: "The iPhone 14 (2022) charges over Lightning. Its US models were the first iPhones with no SIM tray, so the phone number lives on an eSIM.",
  },
  "iphone-13": {
    brand: "apple",
    intro: "The iPhone 13 (2021) has Face ID, two rear cameras, a Lightning port and a regular SIM tray.",
  },
  "iphone-12-pro": {
    brand: "apple",
    intro: "The iPhone 12 Pro (2020) has a stainless steel frame, three rear cameras with a LiDAR scanner, and a Lightning port.",
  },
  "iphone-11": {
    brand: "apple",
    intro: "The iPhone 11 (2019) has Face ID, two rear cameras, a Lightning port and a regular SIM tray.",
    extra: {
      q: "My iPhone 11's battery is worn. Does that matter?",
      a: "It sets the grade. Excellent needs battery health above 90% and Good above 80%; below 80% it's Fair. You can see it in Settings › Battery › Battery Health.",
    },
  },
  "galaxy-s25-ultra": {
    brand: "samsung",
    intro: "The Galaxy S25 Ultra (2025) has a titanium frame and a built-in S Pen, and it charges over USB-C. We test the screen, cameras, fingerprint sensor and port at inspection.",
  },
  "pixel-10a": {
    brand: "google",
    intro: "The Pixel 10a is the lower-priced model of Google's Pixel 10 line. It charges over USB-C, and we test its screen, cameras, fingerprint sensor and port at inspection.",
  },
};

export function getModelGuide(slug: string): ModelGuide | undefined {
  return MODEL_GUIDES[slug];
}

// Storage keys as PRICE_TABLE writes them -> how a person reads them.
const STORAGE_LABEL: Record<string, string> = { "64": "64 GB", "128": "128 GB", "256": "256 GB", "512": "512 GB", "1tb": "1 TB", "2tb": "2 TB" };
const STORAGE_ORDER = Object.keys(STORAGE_LABEL);

export function storageLabels(keys: string[]): string[] {
  return keys
    .filter((k) => STORAGE_LABEL[k])
    .sort((a, b) => STORAGE_ORDER.indexOf(a) - STORAGE_ORDER.indexOf(b))
    .map((k) => STORAGE_LABEL[k]);
}

// "a, b and c"
export function joinAnd(items: string[]): string {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
