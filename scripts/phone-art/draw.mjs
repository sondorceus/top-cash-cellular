// Our own phone pictures, one per color, drawn from one master.
//
//   node scripts/phone-art/draw.mjs            writes public/devices/<file>-<color>.webp
//
// Everything is drawn here in code: no photo and no maker's render goes in. A phone is
// a SHAPE (sizes of the body, camera bar, lenses) plus a list of COLORS, and the light
// always comes from the top left, so every phone made this way looks like one set.
//
// To add a color: add it to COLORS and to the phone's list, run this, and add the
// picture to app/data/color-images.ts. To add a phone: add a SHAPE next to the 18 Pro Max.
import sharp from "sharp";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const W = 615, H = 743; // same canvas as the pictures already in public/devices
const SCALE = 1.5;

// The maker's mark, untouched, from the one place the site keeps it.
const APPLE = readFileSync(join(ROOT, "app/components/brand-icons.tsx"), "utf8").match(/apple: mark\("[^"]+", \d+, "([^"]+)"\)/)[1];

// ── color helpers ────────────────────────────────────────────────────────────
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (c) => "#" + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * t)); };
const lighter = (c, t) => mix(c, "#ffffff", t);
const darker = (c, t) => mix(c, "#000000", t);

// body = the metal, glass = the back panel, rim = the bright edge the light catches,
// wall = the picture on the screen, dark to light.
const COLORS = {
  black:    { body: "#38383b", glass: "#2c2c2f", rim: "#a3a3aa", logo: "#5b5b61", wall: ["#0c0c0f", "#26262c", "#5a5a66", "#b9b9c8"] },
  silver:   { body: "#d3d4d6", glass: "#e2e2e1", rim: "#ffffff", logo: "#b4b5b8", wall: ["#8d9198", "#bfc3ca", "#e2e5ea", "#ffffff"] },
  glacier:  { body: "#b0bfd1", glass: "#b3c3d6", rim: "#f0f7ff", logo: "#dbe7f5", wall: ["#6f8aa8", "#a3bad3", "#cfdff0", "#ffffff"] },
  burgundy: { body: "#5c2f39", glass: "#4b2a32", rim: "#cf8f9c", logo: "#734450", wall: ["#22090f", "#4f1f2a", "#85434f", "#eeb0bb"] },
};

// ── drawing helpers ──────────────────────────────────────────────────────────
// A rounded rectangle with the soft corners phones have, not circle corners.
function soft(x, y, w, h, r) {
  const X = x + w, Y = y + h, n = (v) => +v.toFixed(2), k = Math.min(1, w / 2 / (1.5287 * r), h / 2 / (1.5287 * r)), a = 1.5287 * r * k, b = 1.0885 * r * k, c = 0.8684 * r * k, d = 0.6315 * r, e = 0.0749 * r, f = 0.3728 * r, g = 0.1691 * r;
  const P = (...v) => v.map(n).join(" ");
  return `M${P(x + a, y)}L${P(X - a, y)}C${P(X - b, y, X - c, y, X - d, y + e)}C${P(X - f, y + g, X - g, y + f, X - e, y + d)}C${P(X, y + c, X, y + b, X, y + a)}` +
    `L${P(X, Y - a)}C${P(X, Y - b, X, Y - c, X - e, Y - d)}C${P(X - g, Y - f, X - f, Y - g, X - d, Y - e)}C${P(X - c, Y, X - b, Y, X - a, Y)}` +
    `L${P(x + a, Y)}C${P(x + b, Y, x + c, Y, x + d, Y - e)}C${P(x + f, Y - g, x + g, Y - f, x + e, Y - d)}C${P(x, Y - c, x, Y - b, x, Y - a)}` +
    `L${P(x, y + a)}C${P(x, y + b, x, y + c, x + e, y + d)}C${P(x + g, y + f, x + f, y + g, x + d, y + e)}C${P(x + c, y, x + b, y, x + a, y)}Z`;
}
const stops = (l) => l.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}"${a === undefined ? "" : ` stop-opacity="${a}"`}/>`).join("");
const lin = (id, x1, y1, x2, y2, l) => `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops(l)}</linearGradient>`;
const rad = (id, cx, cy, r, l) => `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${r}">${stops(l)}</radialGradient>`;
const blur = (id, s) => `<filter id="${id}" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="${s}"/></filter>`;

// ── iPhone 18 Pro Max ────────────────────────────────────────────────────────
const IP18PM = {
  file: "iphone-18-pro-max", colors: ["black", "silver", "glacier", "burgundy"],
  back: { x: 26, y: 22, w: 332, h: 698, r: 56 },
  front: { x: 256, y: 25, w: 333, h: 693, r: 56 },
  bar: { x: 45, y: 41, w: 294, h: 167, r: 46 },
  panel: { x: 42, y: 232, w: 300, h: 473, r: 44 },
  lenses: [[88, 85], [88, 166], [165, 125.5]], lensR: 33,
  flash: [299, 82], mic: [299, 125], lidar: [299, 168],
  logo: { cx: 192, cy: 452, h: 84 },
};

function lens([cx, cy], R, c, i) {
  const ring = (r, f, x = "") => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${f}" ${x}/>`;
  return `
  <circle cx="${cx + 3}" cy="${cy + 6}" r="${R + 1}" fill="#000" opacity="${c.dim}" filter="url(#b5)"/>
  ${ring(R, "url(#ringOut)")}${ring(R - 1.6, "url(#ringIn)")}${ring(R - 4, "#050506")}
  <circle cx="${cx}" cy="${cy}" r="${R - 5}" fill="url(#glassRim)"/>
  ${ring(R - 8.5, "#08080a")}<circle cx="${cx}" cy="${cy}" r="${R - 9.5}" fill="none" stroke="#3b3b44" stroke-width=".7"/>
  ${ring(R - 13, "url(#iris)")}${ring(R - 19, "url(#eye)")}
  <ellipse cx="${cx - 5.5}" cy="${cy - 6.5}" rx="4.2" ry="3" transform="rotate(-38 ${cx - 5.5} ${cy - 6.5})" fill="#dfe6ff" opacity=".62" filter="url(#b08)"/>
  <circle cx="${cx + 5}" cy="${cy + 6}" r="1.7" fill="${["#8fa0ff", "#b79cff", "#7fc4ff"][i]}" opacity=".55" filter="url(#b08)"/>
  <path d="M${cx - R + 10} ${cy - 5}A${R - 9} ${R - 9} 0 0 1 ${cx + 3} ${cy - R + 9.4}" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity=".2" filter="url(#b08)"/>`;
}

function draw(s, name) {
  const c = { ...COLORS[name] }, B = s.back, F = s.front, K = s.bar, G = s.panel; const L = (rgb(c.body)[0] * 3 + rgb(c.body)[1] * 6 + rgb(c.body)[2]) / 2550; c.dim = L > 0.5 ? 0.38 : 0.62;
  const back = soft(B.x, B.y, B.w, B.h, B.r), front = soft(F.x, F.y, F.w, F.h, F.r), screen = soft(F.x + 9, F.y + 9, F.w - 18, F.h - 18, F.r - 9), bar = soft(K.x, K.y, K.w, K.h, K.r), panel = soft(G.x, G.y, G.w, G.h, G.r);
  const edge = darker(c.body, 0.55), lo = darker(c.body, 0.24), hi = lighter(c.body, L > 0.5 ? 0.5 : 0.2);
  const sx = F.x + 9, sy = F.y + 9, sw = F.w - 18, sh = F.h - 18, [w0, w1, w2, w3] = c.wall;
  const wave = (y, a, fill, o = 1) => {
    const d = `M${sx - 20} ${y}C${sx + 80} ${y - a} ${sx + 150} ${y + a * 0.55} ${sx + 215} ${y - a * 0.5}S${sx + sw - 10} ${y - a * 1.75} ${sx + sw + 24} ${y - a * 1.5}`;
    return `<path d="${d}V${sy + sh + 20}H${sx - 20}Z" fill="${fill}" opacity="${o}"/><path d="${d}" fill="none" stroke="${w3}" stroke-width="5" opacity=".3" filter="url(#b3)"/><path d="${d}" fill="none" stroke="${w3}" stroke-width="1.1" opacity=".75"/>`;
  };
  const btn = (x, y, h) => `<rect x="${x}" y="${y}" width="5" height="${h}" rx="2" fill="url(#btn)"/>`;
  const seam = (x, y, w) => `<rect x="${x}" y="${y}" width="${w}" height="5" fill="${darker(c.body, 0.35)}" opacity=".75"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W * SCALE}" height="${H * SCALE}">
<defs>
  ${lin("metal", 0, 0, 1, 1, [[0, hi], [0.28, lighter(c.body, 0.06)], [0.62, c.body], [1, lo]])}
  ${lin("rimG", 0, 0, 1, 1, [[0, c.rim], [0.22, lighter(c.body, 0.35)], [0.5, lighter(c.body, 0.12)], [0.8, lighter(c.body, 0.2)], [1, c.rim, 0.85]])}
  ${lin("barG", 0, 0, 1, 1, [[0, lighter(c.body, L > 0.5 ? 0.38 : 0.13)], [0.5, c.body], [1, darker(c.body, 0.16)]])}
  ${lin("barRim", 0, 0, 0, 1, [[0, c.rim, 0.75], [0.35, c.rim, 0.22], [0.8, darker(c.body, 0.4), 0.5], [1, darker(c.body, 0.55), 0.85]])}
  ${lin("glassG", 0, 0, 0.75, 1, [[0, lighter(c.glass, L > 0.5 ? 0.22 : 0.09)], [0.45, c.glass], [1, darker(c.glass, L > 0.5 ? 0.15 : 0.22)]])}
  ${lin("sheen", 0, 0, 1, 1, [[0, "#fff", 0], [0.3, "#fff", 0], [0.42, "#fff", L > 0.5 ? 0.3 : 0.07], [0.55, "#fff", L > 0.5 ? 0.1 : 0.025], [0.56, "#fff", 0], [1, "#fff", 0]])}
  ${lin("logoG", 0, 0, 1, 1, [[0, lighter(c.logo, 0.16)], [1, darker(c.logo, 0.08)]])}
  ${lin("btn", 0, 0, 1, 0, [[0, lighter(c.body, 0.3)], [0.5, c.body], [1, darker(c.body, 0.4)]])}
  ${lin("wallG", 0.2, 0, 0.8, 1, [[0, w2], [0.45, w1], [1, w0]])}
  ${lin("wA", 0, 0, 1, 1, [[0, w2], [0.5, w1], [1, w0]])}${lin("wB", 0, 0, 1, 0.9, [[0, w1], [0.55, mix(w1, w2, 0.6)], [1, w0]])}${lin("wC", 0, 0, 0.9, 1, [[0, mix(w2, w3, 0.2)], [0.5, w1], [1, w0]])}
  ${lin("ringOut", 0, 0, 1, 1, [[0, c.rim], [0.45, c.body], [1, darker(c.body, 0.5)]])}
  ${lin("ringIn", 0, 0, 1, 1, [[0, darker(c.body, 0.25)], [1, lighter(c.body, 0.18)]])}
  ${lin("glassRim", 0, 0, 1, 1, [[0, "#3a3a42"], [0.4, "#141418"], [1, "#24242b"]])}
  ${rad("iris", 0.42, 0.4, 0.62, [[0, "#343847"], [0.5, "#191a22"], [1, "#09090c"]])}
  ${rad("eye", 0.4, 0.38, 0.7, [[0, "#5f688a"], [0.45, "#1b1d29"], [1, "#050507"]])}
  ${rad("flash", 0.45, 0.42, 0.6, [[0, "#fffdf6"], [0.45, "#ece9df"], [0.8, "#cfcbc0"], [1, "#a7a399"]])}
  ${blur("b08", 0.8)}${blur("b2", 2)}${blur("b3", 3)}${blur("b5", 5)}${blur("b9", 9)}
  <clipPath id="cBack"><path d="${back}"/></clipPath><clipPath id="cFront"><path d="${front}"/></clipPath><clipPath id="cScreen"><path d="${screen}"/></clipPath><clipPath id="cPanel"><path d="${panel}"/></clipPath><clipPath id="cBar"><path d="${bar}"/></clipPath>
</defs>
<!-- front: buttons, frame, screen -->
${btn(F.x + F.w - 2, 222, 74)}
<path d="${front}" fill="url(#rimG)"/><path d="${soft(F.x + 2.6, F.y + 2.6, F.w - 5.2, F.h - 5.2, F.r - 2.6)}" fill="${darker(c.body, 0.45)}"/><path d="${soft(F.x + 3.6, F.y + 3.6, F.w - 7.2, F.h - 7.2, F.r - 3.6)}" fill="#020203"/>
<g clip-path="url(#cScreen)">
  <rect x="${sx}" y="${sy}" width="${sw}" height="${sh}" fill="url(#wallG)"/>
  ${wave(sy + 168, 46, "url(#wB)")}${wave(sy + 300, 52, "url(#wA)")}${wave(sy + 440, 48, "url(#wC)")}${wave(sy + 575, 44, "url(#wB)")}
  <rect x="${sx}" y="${sy}" width="${sw}" height="${sh}" fill="url(#sheen)" opacity=".5"/>
</g>
<rect x="${F.x + F.w / 2 - 34}" y="${F.y + 20}" width="68" height="25" rx="12.5" fill="#000"/><circle cx="${F.x + F.w / 2 + 22}" cy="${F.y + 32.5}" r="5.2" fill="#0d0f1c"/><circle cx="${F.x + F.w / 2 + 21}" cy="${F.y + 31.5}" r="2" fill="#2c3566"/>
<!-- the shade the back throws on the front -->
<g clip-path="url(#cFront)"><path d="${soft(B.x + 10, B.y + 6, B.w, B.h, B.r)}" fill="#000" opacity="${c.dim}" filter="url(#b9)"/></g>
<!-- back: buttons, body -->
${btn(B.x - 3, 222, 74)}${btn(B.x + B.w - 2, 154, 28)}${btn(B.x + B.w - 2, 204, 46)}${btn(B.x + B.w - 2, 264, 46)}
<path d="${back}" fill="${edge}"/><path d="${soft(B.x + 0.7, B.y + 0.7, B.w - 1.4, B.h - 1.4, B.r - 0.7)}" fill="url(#metal)"/>
<g clip-path="url(#cBack)">
  <path d="${soft(B.x + 4, B.y + 4, B.w - 8, B.h - 8, B.r - 4)}" fill="none" stroke="url(#rimG)" stroke-width="5" opacity=".85" filter="url(#b2)"/>
  <path d="${soft(B.x + 11, B.y + 11, B.w - 22, B.h - 22, B.r - 11)}" fill="none" stroke="${darker(c.body, 0.5)}" stroke-width="3" opacity=".28" filter="url(#b2)"/>
  ${seam(B.x, 90, 17)}${seam(B.x + B.w - 17, 90, 17)}${seam(B.x, 650, 12)}${seam(B.x + B.w - 12, 650, 12)}
</g>
<!-- back panel and logo -->
<path d="${panel}" fill="url(#glassG)"/><g clip-path="url(#cPanel)"><rect x="${G.x}" y="${G.y}" width="${G.w}" height="${G.h}" fill="url(#sheen)"/></g>
<path d="${panel}" fill="none" stroke="${darker(c.glass, 0.4)}" stroke-width="1.2" opacity=".55"/><path d="${soft(G.x + 1, G.y + 1.2, G.w - 2, G.h - 2, G.r - 1)}" fill="none" stroke="${lighter(c.glass, 0.5)}" stroke-width=".8" opacity=".35"/>
<g transform="translate(${s.logo.cx} ${s.logo.cy}) scale(${s.logo.h / 24}) translate(-12 -12)"><path d="${APPLE}" fill="url(#logoG)"/></g>
<!-- camera bar -->
<g clip-path="url(#cBack)"><path d="${soft(K.x + 2, K.y + 8, K.w, K.h, K.r)}" fill="#000" opacity="${c.dim * 0.75}" filter="url(#b5)"/></g>
<path d="${soft(K.x - 1.6, K.y - 1.6, K.w + 3.2, K.h + 3.2, K.r + 1.6)}" fill="url(#barRim)"/><path d="${bar}" fill="url(#barG)"/>
<g clip-path="url(#cBar)"><path d="${bar}" fill="none" stroke="${c.rim}" stroke-width="3" opacity=".4" filter="url(#b2)"/></g>
${s.lenses.map((p, i) => lens(p, s.lensR, c, i)).join("")}
<circle cx="${s.flash[0]}" cy="${s.flash[1]}" r="14.6" fill="${darker(c.body, 0.45)}"/><circle cx="${s.flash[0]}" cy="${s.flash[1]}" r="13.6" fill="url(#flash)"/><circle cx="${s.flash[0]}" cy="${s.flash[1]}" r="8" fill="none" stroke="#fff" stroke-width="1" opacity=".7"/>
<circle cx="${s.mic[0]}" cy="${s.mic[1]}" r="2" fill="#0b0b0d" opacity=".85"/>
<circle cx="${s.lidar[0]}" cy="${s.lidar[1]}" r="14.6" fill="${darker(c.body, 0.45)}"/><circle cx="${s.lidar[0]}" cy="${s.lidar[1]}" r="13.6" fill="#111114"/><circle cx="${s.lidar[0] - 3}" cy="${s.lidar[1] - 4}" r="7" fill="#33333c" opacity=".5" filter="url(#b3)"/>
</svg>`;
}

for (const s of [IP18PM])
  for (const name of s.colors) {
    const out = join(process.argv[2] ?? join(ROOT, "public/devices"), `${s.file}-${name}.webp`);
    const i = await sharp(Buffer.from(draw(s, name))).webp({ quality: 84, alphaQuality: 90, effort: 6 }).toFile(out);
    console.log(out, `${i.width}x${i.height}`, `${(i.size / 1024).toFixed(1)} KB`);
  }
