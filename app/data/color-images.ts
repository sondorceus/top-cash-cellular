// Pictures by color: what the phone's picture changes to once its color is picked.
//
// A model or color that isn't here keeps its usual picture. To add one, draw it with
// scripts/phone-art/draw.mjs and list it below; nothing else has to change. The ids
// are the model ids of app/page.tsx and the color ids of SEALED_COLORS. Only pictures
// live here: what a color pays is in app/data/prices.ts.
export const COLOR_IMAGES: Record<string, { label: string; colors: Record<string, string> }> = {
  ip18pm: {
    label: "iPhone 18 Pro Max",
    colors: {
      black: "/devices/iphone-18-pro-max-black.webp",
      silver: "/devices/iphone-18-pro-max-silver.webp",
      glacier: "/devices/iphone-18-pro-max-glacier.webp",
      burgundy: "/devices/iphone-18-pro-max-burgundy.webp",
    },
  },
};

export function colorImage(modelId?: string, colorId?: string | null): string | null {
  return (modelId && colorId && COLOR_IMAGES[modelId]?.colors[colorId]) || null;
}

/** The same by name, for an order that only has "iPhone 18 Pro Max" and "256 GB (Silver)". */
export function colorImageByLabel(model?: string, storage?: string): string | null {
  const color = storage?.match(/\(([^()]+)\)\s*$/)?.[1].toLowerCase();
  return (color && Object.values(COLOR_IMAGES).find((m) => m.label === model)?.colors[color]) || null;
}
