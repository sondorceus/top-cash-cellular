// Our own phone, iPad and MacBook pictures, one per color, drawn from one master.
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

function lens([cx, cy], R, c, i, rings = "ring") {
  const ring = (r, f, x = "") => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${f}" ${x}/>`;
  return `
  <circle cx="${cx + 3}" cy="${cy + 6}" r="${R + 1}" fill="#000" opacity="${c.dim}" filter="url(#b5)"/>
  ${ring(R, `url(#${rings}Out)`)}${ring(R - 1.6, `url(#${rings}In)`)}${ring(R - 4, "#050506")}
  <circle cx="${cx}" cy="${cy}" r="${R - 5}" fill="url(#glassRim)"/>
  ${ring(R - 8.5, "#08080a")}<circle cx="${cx}" cy="${cy}" r="${R - 9.5}" fill="none" stroke="#3b3b44" stroke-width=".7"/>
  ${ring(R - 13, "url(#iris)")}${ring(R - 19, "url(#eye)")}
  <ellipse cx="${cx - 5.5}" cy="${cy - 6.5}" rx="4.2" ry="3" transform="rotate(-38 ${cx - 5.5} ${cy - 6.5})" fill="#dfe6ff" opacity=".62" filter="url(#b08)"/>
  <circle cx="${cx + 5}" cy="${cy + 6}" r="1.7" fill="${["#8fa0ff", "#b79cff", "#7fc4ff"][i]}" opacity=".55" filter="url(#b08)"/>
  <path d="M${cx - R + 10} ${cy - 5}A${R - 9} ${R - 9} 0 0 1 ${cx + 3} ${cy - R + 9.4}" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity=".2" filter="url(#b08)"/>`;
}

function draw(s, name) {
  const c = fill((s.palette ?? COLORS)[name]), B = s.back, F = s.front, K = s.bar, G = s.panel; const L = (rgb(c.body)[0] * 3 + rgb(c.body)[1] * 6 + rgb(c.body)[2]) / 2550; c.dim = L > 0.5 ? 0.38 : 0.62;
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
${s.lidar ? `<circle cx="${s.lidar[0]}" cy="${s.lidar[1]}" r="14.6" fill="${darker(c.body, 0.45)}"/><circle cx="${s.lidar[0]}" cy="${s.lidar[1]}" r="13.6" fill="#111114"/><circle cx="${s.lidar[0] - 3}" cy="${s.lidar[1] - 4}" r="7" fill="#33333c" opacity=".5" filter="url(#b3)"/>` : ""}
</svg>`;
}

// ── glass-back phones ────────────────────────────────────────────────────────
// iPhone 11 to 17 (not the Pro plateau), Galaxy and Pixel: one sheet of glass in a
// metal frame. The cameras sit in a square bump, a pill, one raised ring, a column of
// rings (Galaxy) or a flush bar (Pixel a). Same light, lens and screen as above.
const ICONS = readFileSync(join(ROOT, "app/components/brand-icons.tsx"), "utf8");
const SAMSUNG = ICONS.match(/samsung: mark\("([^"]+)", \d+, "([^"]+)"\)/);
const SAMSUNG_VB = SAMSUNG[1].split(" ").map(Number), SAMSUNG_D = SAMSUNG[2];
const G_AT = ICONS.indexOf("google: (");
const GOOGLE = [...ICONS.slice(G_AT, ICONS.indexOf("</svg>", G_AT)).matchAll(/ d="([^"]+)"/g)].map((m) => m[1]);

const lum = (h) => { const [r, g, b] = rgb(h); return (r * 3 + g * 6 + b) / 2550; };
// A palette needs only body (the frame) and glass (the back); the rest follows.
function fill(c0) {
  const c = { ...c0 }, L = lum(c.glass);
  c.rim ??= lighter(c.body, lum(c.body) > 0.5 ? 0.75 : 0.45);
  c.logo ??= L > 0.5 ? darker(c.glass, 0.1) : lighter(c.glass, 0.16);
  c.wall ??= L < 0.3
    ? [darker(c.glass, 0.72), mix(c.glass, "#000000", 0.25), lighter(c.glass, 0.3), lighter(c.glass, 0.75)]
    : [darker(c.glass, 0.5), darker(c.glass, 0.2), lighter(c.glass, 0.35), "#ffffff"];
  return c;
}
// A capsule: round ends on the short sides (the 16's camera pill, the Pixel's bar).
function capsule(x, y, w, h) {
  const r = Math.min(w, h) / 2, n = (v) => +v.toFixed(2);
  return w < h ? `M${n(x)} ${n(y + r)}a${n(r)} ${n(r)} 0 0 1 ${n(w)} 0v${n(h - 2 * r)}a${n(r)} ${n(r)} 0 0 1 ${n(-w)} 0Z`
    : `M${n(x + r)} ${n(y)}h${n(w - 2 * r)}a${n(r)} ${n(r)} 0 0 1 0 ${n(h)}h${n(-(w - 2 * r))}a${n(r)} ${n(r)} 0 0 1 0 ${n(-h)}Z`;
}
const disc = (x, y, R) => `M${x - R} ${y}a${R} ${R} 0 1 0 ${2 * R} 0a${R} ${R} 0 1 0 ${-2 * R} 0Z`;

function drawG(s, name) {
  const c = fill(s.palette[name]), B = s.back, F = s.front, K = s.cam, Lb = lum(c.body), Lg = lum(c.glass); c.dim = Lg > 0.5 ? 0.38 : 0.62;
  const back = soft(B.x, B.y, B.w, B.h, B.r), front = soft(F.x, F.y, F.w, F.h, F.r);
  const bz = s.bezel ?? 9, sx = F.x + bz, sy = F.y + bz, sw = F.w - 2 * bz, sh = F.h - 2 * bz, screen = soft(sx, sy, sw, sh, Math.max(10, F.r - bz));
  const gi = 4.5, glass = soft(B.x + gi, B.y + gi, B.w - 2 * gi, B.h - 2 * gi, B.r - gi);
  const edge = darker(c.body, 0.55), lo = darker(c.body, 0.24), hi = lighter(c.body, Lb > 0.5 ? 0.5 : 0.22), [w0, w1, w2, w3] = c.wall;
  const wave = (y, a, f) => {
    const d = `M${sx - 20} ${y}C${sx + 80} ${y - a} ${sx + 150} ${y + a * 0.55} ${sx + 215} ${y - a * 0.5}S${sx + sw - 10} ${y - a * 1.75} ${sx + sw + 24} ${y - a * 1.5}`;
    return `<path d="${d}V${sy + sh + 20}H${sx - 20}Z" fill="${f}"/><path d="${d}" fill="none" stroke="${w3}" stroke-width="5" opacity=".3" filter="url(#b3)"/><path d="${d}" fill="none" stroke="${w3}" stroke-width="1.1" opacity=".75"/>`;
  };
  const btn = (x, y, h) => `<rect x="${x}" y="${y}" width="5" height="${h}" rx="2" fill="url(#btn)"/>`;
  const flash = ([x, y], r = 11) => `<circle cx="${x}" cy="${y}" r="${r + 1.2}" fill="${darker(c.glass, 0.45)}"/><circle cx="${x}" cy="${y}" r="${r}" fill="url(#flash)"/><circle cx="${x}" cy="${y}" r="${(r * 0.58).toFixed(1)}" fill="none" stroke="#fff" stroke-width="1" opacity=".7"/>`;
  const sensor = ([x, y], r = 11) => `<circle cx="${x}" cy="${y}" r="${r + 1.2}" fill="${darker(c.glass, 0.45)}"/><circle cx="${x}" cy="${y}" r="${r}" fill="#111114"/><circle cx="${x - r * 0.2}" cy="${y - r * 0.28}" r="${(r * 0.5).toFixed(1)}" fill="#33333c" opacity=".5" filter="url(#b3)"/>`;
  const mic = ([x, y]) => `<circle cx="${x}" cy="${y}" r="2" fill="#0b0b0d" opacity=".85"/>`;
  const at = (fx, fy) => [+(K.x + fx * K.w).toFixed(2), +(K.y + fy * K.h).toFixed(2)];
  // Raised glass (a bump, a pill or the ring round one lens): its shade, a lit rim, the glass.
  const raised = (d, under, rim) => `<g clip-path="url(#cBack)"><path d="${under}" fill="#000" opacity="${(c.dim * 0.7).toFixed(3)}" filter="url(#b5)"/></g><path d="${rim}" fill="url(#bumpRim)"/><path d="${d}" fill="url(#bumpG)"/><g clip-path="url(#cCam)"><path d="${d}" fill="none" stroke="${c.rim}" stroke-width="3" opacity=".4" filter="url(#b2)"/></g>`;
  let camD = "", cam = "";
  if (K.type === "bump" || K.type === "pill") {
    const shape = K.type === "pill" ? (x, y, w, h) => capsule(x, y, w, h) : (x, y, w, h, r) => soft(x, y, w, h, r); camD = shape(K.x, K.y, K.w, K.h, K.r);
    cam = raised(camD, shape(K.x + 2, K.y + 7, K.w, K.h, K.r), shape(K.x - 1.6, K.y - 1.6, K.w + 3.2, K.h + 3.2, K.r + 1.6)) + K.lenses.map((p, i) => lens(at(...p), K.lensR, c, i)).join("");
  } else if (K.type === "ring") {
    const [x, y] = K.lens, R = K.lensR + 9; camD = disc(x, y, R);
    cam = raised(camD, disc(x + 2, y + 7, R), disc(x, y, R + 1.6)) + lens([x, y], K.lensR, c, 0);
  } else if (K.type === "column") {
    camD = disc(0, 0, 1); cam = K.lenses.map(([x, y, R], i) => lens([x, y], R, c, i)).join("");
  } else if (K.type === "bar") {
    camD = capsule(K.x, K.y, K.w, K.h);
    cam = `<path d="${capsule(K.x - 1.5, K.y - 1.5, K.w + 3, K.h + 3)}" fill="${darker(c.glass, Lg > 0.5 ? 0.18 : 0.35)}"/><path d="${camD}" fill="url(#barG)"/>` + K.lenses.map((p, i) => lens(at(...p), K.lensR, c, i, "dark")).join("");
  }
  cam += (K.flash ? flash(K.flash, K.flashR) : "") + (K.lidar ? sensor(K.lidar, K.lidarR) : "") + (K.mic ? mic(K.mic) : "");
  const L0 = s.logo, cx = F.x + F.w / 2;
  const logo = L0.kind === "apple" ? `<g transform="translate(${L0.cx} ${L0.cy}) scale(${L0.h / 24}) translate(-12 -12)"><path d="${APPLE}" fill="url(#logoG)"/></g>`
    : L0.kind === "samsung" ? `<g transform="translate(${L0.cx - L0.w / 2} ${(L0.cy - (SAMSUNG_VB[3] * L0.w) / SAMSUNG_VB[2] / 2).toFixed(2)}) scale(${(L0.w / SAMSUNG_VB[2]).toFixed(4)}) translate(${-SAMSUNG_VB[0]} ${-SAMSUNG_VB[1]})"><path d="${SAMSUNG_D}" fill="url(#logoG)"/></g>`
    : `<g transform="translate(${L0.cx - L0.h / 2} ${L0.cy - L0.h / 2}) scale(${(L0.h / 18).toFixed(4)})">${GOOGLE.map((d) => `<path d="${d}" fill="url(#logoG)"/>`).join("")}</g>`;
  const nw = s.notchW ?? 150, nx = cx - nw / 2, nh = 31;
  const cut = s.cut === "island" ? `<rect x="${cx - 34}" y="${F.y + 20}" width="68" height="25" rx="12.5" fill="#000"/><circle cx="${cx + 22}" cy="${F.y + 32.5}" r="5.2" fill="#0d0f1c"/><circle cx="${cx + 21}" cy="${F.y + 31.5}" r="2" fill="#2c3566"/>`
    : s.cut === "notch" ? `<path d="M${nx - 8} ${sy}h${nw + 16}c-5 0-8 3-8 8v${nh - 22}a14 14 0 0 1-14 14h${-(nw - 28)}a14 14 0 0 1-14-14v${-(nh - 22)}c0-5-3-8-8-8Z" fill="#000"/><rect x="${cx - 24}" y="${sy + 7}" width="48" height="4.5" rx="2.25" fill="#1d1d22"/><circle cx="${cx + 40}" cy="${sy + 13}" r="5" fill="#0d0f1c"/><circle cx="${cx + 39}" cy="${sy + 12}" r="1.8" fill="#2c3566"/>`
    : `<circle cx="${cx}" cy="${sy + 21}" r="8.5" fill="#000"/><circle cx="${cx - 1}" cy="${sy + 20}" r="2.6" fill="#232a4d"/>`;
  // Buttons: an iPhone has power on the right (left, seen from the back) and its volume on
  // the other side; Galaxy and Pixel keep power and volume together on the right.
  const side = s.android ? [[170, 92], [292, 50]] : [[222, 74]], other = s.android ? [] : [[154, 28], [204, 46], [264, 46]];
  if (s.cameraControl) side.push([428, 44]);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W * SCALE}" height="${H * SCALE}">
<defs>
  ${lin("metal", 0, 0, 1, 1, [[0, hi], [0.3, lighter(c.body, 0.06)], [0.62, c.body], [1, lo]])}
  ${lin("rimG", 0, 0, 1, 1, [[0, c.rim], [0.22, lighter(c.body, 0.35)], [0.5, lighter(c.body, 0.12)], [0.8, lighter(c.body, 0.2)], [1, c.rim, 0.85]])}
  ${lin("glassG", 0, 0, 0.75, 1, [[0, lighter(c.glass, Lg > 0.5 ? 0.24 : 0.1)], [0.45, c.glass], [1, darker(c.glass, Lg > 0.5 ? 0.13 : 0.24)]])}
  ${lin("bumpG", 0, 0, 1, 1, [[0, lighter(c.glass, Lg > 0.5 ? 0.38 : 0.16)], [0.5, mix(c.glass, c.body, 0.35)], [1, darker(c.glass, Lg > 0.5 ? 0.12 : 0.26)]])}
  ${lin("bumpRim", 0, 0, 0, 1, [[0, c.rim, 0.85], [0.35, c.rim, 0.25], [0.8, darker(c.glass, 0.4), 0.5], [1, darker(c.glass, 0.55), 0.85]])}
  ${lin("barG", 0, 0, 1, 1, [[0, "#2a2b30"], [0.5, "#141417"], [1, "#0b0b0d"]])}
  ${lin("sheen", 0, 0, 1, 1, [[0, "#fff", 0], [0.3, "#fff", 0], [0.42, "#fff", (Lg > 0.5 ? 0.3 : 0.08) * (s.gloss ?? 1)], [0.55, "#fff", (Lg > 0.5 ? 0.1 : 0.03) * (s.gloss ?? 1)], [0.56, "#fff", 0], [1, "#fff", 0]])}
  ${lin("logoG", 0, 0, 1, 1, [[0, lighter(c.logo, 0.16)], [1, darker(c.logo, 0.08)]])}
  ${lin("btn", 0, 0, 1, 0, [[0, lighter(c.body, 0.3)], [0.5, c.body], [1, darker(c.body, 0.4)]])}
  ${lin("wallG", 0.2, 0, 0.8, 1, [[0, w2], [0.45, w1], [1, w0]])}
  ${lin("wA", 0, 0, 1, 1, [[0, w2], [0.5, w1], [1, w0]])}${lin("wB", 0, 0, 1, 0.9, [[0, w1], [0.55, mix(w1, w2, 0.6)], [1, w0]])}${lin("wC", 0, 0, 0.9, 1, [[0, mix(w2, w3, 0.2)], [0.5, w1], [1, w0]])}
  ${lin("ringOut", 0, 0, 1, 1, [[0, c.rim], [0.45, c.body], [1, darker(c.body, 0.5)]])}
  ${lin("ringIn", 0, 0, 1, 1, [[0, darker(c.body, 0.25)], [1, lighter(c.body, 0.18)]])}
  ${lin("darkOut", 0, 0, 1, 1, [[0, "#5a5b63"], [0.45, "#1c1c20"], [1, "#050506"]])}
  ${lin("darkIn", 0, 0, 1, 1, [[0, "#101013"], [1, "#2b2c32"]])}
  ${lin("glassRim", 0, 0, 1, 1, [[0, "#3a3a42"], [0.4, "#141418"], [1, "#24242b"]])}
  ${rad("iris", 0.42, 0.4, 0.62, [[0, "#343847"], [0.5, "#191a22"], [1, "#09090c"]])}
  ${rad("eye", 0.4, 0.38, 0.7, [[0, "#5f688a"], [0.45, "#1b1d29"], [1, "#050507"]])}
  ${rad("flash", 0.45, 0.42, 0.6, [[0, "#fffdf6"], [0.45, "#ece9df"], [0.8, "#cfcbc0"], [1, "#a7a399"]])}
  ${blur("b08", 0.8)}${blur("b2", 2)}${blur("b3", 3)}${blur("b5", 5)}${blur("b9", 9)}
  <clipPath id="cBack"><path d="${back}"/></clipPath><clipPath id="cFront"><path d="${front}"/></clipPath><clipPath id="cScreen"><path d="${screen}"/></clipPath><clipPath id="cGlass"><path d="${glass}"/></clipPath><clipPath id="cCam"><path d="${camD}"/></clipPath>
</defs>
<!-- front: buttons, frame, screen -->
${side.map(([y, h]) => btn(F.x + F.w - 2, y, h)).join("")}
<path d="${front}" fill="url(#rimG)"/><path d="${soft(F.x + 2.6, F.y + 2.6, F.w - 5.2, F.h - 5.2, F.r - 2.6)}" fill="${darker(c.body, 0.45)}"/><path d="${soft(F.x + 3.6, F.y + 3.6, F.w - 7.2, F.h - 7.2, F.r - 3.6)}" fill="#020203"/>
<g clip-path="url(#cScreen)">
  <rect x="${sx}" y="${sy}" width="${sw}" height="${sh}" fill="url(#wallG)"/>
  ${wave(sy + 168, 46, "url(#wB)")}${wave(sy + 300, 52, "url(#wA)")}${wave(sy + 440, 48, "url(#wC)")}${wave(sy + 575, 44, "url(#wB)")}
  <rect x="${sx}" y="${sy}" width="${sw}" height="${sh}" fill="url(#sheen)" opacity=".5"/>
</g>
${cut}
<!-- the shade the back throws on the front -->
<g clip-path="url(#cFront)"><path d="${soft(B.x + 10, B.y + 6, B.w, B.h, B.r)}" fill="#000" opacity="${c.dim}" filter="url(#b9)"/></g>
<!-- back: buttons, frame, glass -->
${side.map(([y, h]) => btn(B.x - 3, y, h)).join("")}${other.map(([y, h]) => btn(B.x + B.w - 2, y, h)).join("")}
<path d="${back}" fill="${edge}"/><path d="${soft(B.x + 0.7, B.y + 0.7, B.w - 1.4, B.h - 1.4, B.r - 0.7)}" fill="url(#metal)"/>
<path d="${glass}" fill="url(#glassG)"/><g clip-path="url(#cGlass)"><rect x="${B.x}" y="${B.y}" width="${B.w}" height="${B.h}" fill="url(#sheen)"/></g>
<g clip-path="url(#cBack)"><path d="${soft(B.x + 3, B.y + 3, B.w - 6, B.h - 6, B.r - 3)}" fill="none" stroke="url(#rimG)" stroke-width="4" opacity=".8" filter="url(#b2)"/></g>
<path d="${glass}" fill="none" stroke="${darker(c.glass, 0.4)}" stroke-width="1.2" opacity=".5"/><path d="${soft(B.x + gi + 1, B.y + gi + 1.2, B.w - 2 * gi - 2, B.h - 2 * gi - 2, B.r - gi - 1)}" fill="none" stroke="${lighter(c.glass, 0.5)}" stroke-width=".8" opacity=".35"/>
${logo}
<!-- cameras -->
${cam}
</svg>`;
}

// ── the phones ───────────────────────────────────────────────────────────────
// Colors are the maker's own names (ids are those names in lower case); the site's
// labels for them are in app/data/color-images.ts.
const BODY = { x: 26, y: 22, w: 332, h: 698 }, FACE = { x: 256, y: 25, w: 333, h: 693 };
const glassPhone = (o) => ({ kind: "glass", ...o, back: { ...BODY, r: o.r ?? 56 }, front: { ...FACE, r: o.r ?? 56 }, colors: Object.keys(o.palette) });
const appleLogo = (h = 74) => ({ kind: "apple", cx: 192, cy: 371, h });
// Pro: two lenses down the left, one on the right, flash over it and LiDAR under it.
const proBump = (size, lensR) => ({
  type: "bump", x: 42, y: 38, w: size, h: size, r: +(size * 0.26).toFixed(1), lensR, lenses: [[0.265, 0.255], [0.265, 0.745], [0.735, 0.5]],
  flash: [+(42 + 0.735 * size).toFixed(1), +(38 + 0.16 * size).toFixed(1)], lidar: [+(42 + 0.735 * size).toFixed(1), +(38 + 0.84 * size).toFixed(1)], mic: [+(42 + 0.5 * size).toFixed(1), +(38 + 0.07 * size).toFixed(1)],
});
const P15PRO = {
  "black-titanium": { body: "#3f4043", glass: "#343538" }, "white-titanium": { body: "#dddcd8", glass: "#efeeeb", rim: "#ffffff" },
  "blue-titanium": { body: "#3f4859", glass: "#4a5467", rim: "#a7b2c6" }, "natural-titanium": { body: "#b6b0a5", glass: "#c3bdb2", rim: "#efebe3" },
};
const P16PRO = {
  "black-titanium": { body: "#3d3d3f", glass: "#323234" }, "white-titanium": { body: "#dcdad5", glass: "#efeeea", rim: "#ffffff" },
  "natural-titanium": { body: "#b9b3a8", glass: "#c6c0b5", rim: "#efebe3" }, "desert-titanium": { body: "#c4a487", glass: "#d2b598", rim: "#f6e4d4" },
};
const P14PRO = {
  "space-black": { body: "#2f2f31", glass: "#3c3b3a", rim: "#a0a0a5" }, silver: { body: "#dfe0e1", glass: "#ecebe8", rim: "#ffffff" },
  gold: { body: "#e3c99b", glass: "#f1e3c6", rim: "#fff6e2" }, "deep-purple": { body: "#574a60", glass: "#5e5268", rim: "#b8abc2" },
};
const P12PRO = {
  graphite: { body: "#4a4a48", glass: "#545351", rim: "#aaaaa7" }, silver: { body: "#dcdcdc", glass: "#f0f0ee", rim: "#ffffff" },
  gold: { body: "#e6cb9c", glass: "#f3e6cd", rim: "#fff6e4" }, "pacific-blue": { body: "#2c4658", glass: "#36536a", rim: "#97b1c6" },
};
const GLASS = [
  glassPhone({ file: "iphone-16-pro-max", palette: P16PRO, cam: proBump(178, 37), cut: "island", logo: appleLogo(), cameraControl: true, gloss: 0.6 }),
  glassPhone({ file: "iphone-16-pro", palette: P16PRO, cam: proBump(182, 38), cut: "island", logo: appleLogo(), cameraControl: true, gloss: 0.6 }),
  glassPhone({ file: "iphone-15-pro-max", palette: P15PRO, cam: proBump(178, 37), cut: "island", logo: appleLogo(), gloss: 0.6 }),
  glassPhone({ file: "iphone-15-pro", palette: P15PRO, cam: proBump(182, 38), cut: "island", logo: appleLogo(), gloss: 0.6 }),
  glassPhone({ file: "iphone-14-pro-max", palette: P14PRO, cam: proBump(184, 39), cut: "island", logo: appleLogo(), gloss: 0.6 }),
  glassPhone({ file: "iphone-14-pro", palette: P14PRO, cam: proBump(188, 40), cut: "island", logo: appleLogo(), gloss: 0.6 }),
  glassPhone({ file: "iphone-12-pro", palette: P12PRO, cam: proBump(166, 33), cut: "notch", notchW: 156, bezel: 11, logo: appleLogo(), gloss: 0.6 }),
  glassPhone({
    file: "iphone-17", palette: {
      black: { body: "#2d2d30", glass: "#333336" }, white: { body: "#e6e6e3", glass: "#f4f4f2", rim: "#ffffff" }, "mist-blue": { body: "#9fb4cc", glass: "#adc1d7" },
      sage: { body: "#a2b193", glass: "#b2c0a4" }, lavender: { body: "#c3b6da", glass: "#d0c5e4" },
    }, cam: { type: "pill", x: 46, y: 42, w: 84, h: 180, lensR: 33, lenses: [[0.5, 0.26], [0.5, 0.74]], flash: [156, 88], mic: [156, 122] }, cut: "island", logo: appleLogo(), cameraControl: true, gloss: 0.5,
  }),
  glassPhone({
    file: "iphone-16", palette: {
      black: { body: "#2f2f31", glass: "#3a3a3c" }, white: { body: "#e8e8e6", glass: "#f6f6f4", rim: "#ffffff" }, pink: { body: "#ea9ccd", glass: "#f2b6dc" },
      teal: { body: "#97c6c3", glass: "#acd5d2" }, ultramarine: { body: "#7a8bef", glass: "#93a3f5" },
    }, cam: { type: "pill", x: 46, y: 42, w: 84, h: 180, lensR: 33, lenses: [[0.5, 0.26], [0.5, 0.74]], flash: [156, 88], mic: [156, 122] }, cut: "island", logo: appleLogo(), cameraControl: true, gloss: 0.5,
  }),
  glassPhone({
    file: "iphone-15", palette: {
      black: { body: "#3a3b3d", glass: "#3f4042" }, blue: { body: "#c5d5e1", glass: "#d6e3ec" }, green: { body: "#cadcc4", glass: "#dbe8d6" },
      yellow: { body: "#eee0b2", glass: "#f6edcc" }, pink: { body: "#eecbd2", glass: "#f6dde1" },
    }, cam: { type: "bump", x: 42, y: 38, w: 150, h: 150, r: 38, lensR: 30, lenses: [[0.29, 0.29], [0.71, 0.71]], flash: [151.5, 78.5], mic: [82.5, 147.5] }, cut: "island", logo: appleLogo(), gloss: 0.5,
  }),
  glassPhone({
    file: "iphone-14", palette: {
      midnight: { body: "#2a2f37", glass: "#2f353e" }, starlight: { body: "#e6dfd2", glass: "#f5f0e8", rim: "#ffffff" }, purple: { body: "#d3c5df", glass: "#e3d9ec" },
      blue: { body: "#a1b8cf", glass: "#b3c8dc" }, yellow: { body: "#f1dc8c", glass: "#f8eab3" }, red: { body: "#b8102a", glass: "#c4162f" },
    }, cam: { type: "bump", x: 42, y: 38, w: 150, h: 150, r: 38, lensR: 30, lenses: [[0.29, 0.29], [0.71, 0.71]], flash: [151.5, 78.5], mic: [82.5, 147.5] }, cut: "notch", notchW: 140, bezel: 11, logo: appleLogo(), gloss: 1.1,
  }),
  glassPhone({
    file: "iphone-13", palette: {
      midnight: { body: "#232a32", glass: "#2a3139" }, starlight: { body: "#e6dfd3", glass: "#f6f2ea", rim: "#ffffff" }, blue: { body: "#24507a", glass: "#2d5f88" },
      pink: { body: "#f0c9c4", glass: "#f9e0dc" }, green: { body: "#354737", glass: "#3c5140" }, red: { body: "#b50c20", glass: "#c21026" },
    }, cam: { type: "bump", x: 42, y: 38, w: 150, h: 150, r: 38, lensR: 30, lenses: [[0.29, 0.29], [0.71, 0.71]], flash: [151.5, 78.5], mic: [82.5, 147.5] }, cut: "notch", notchW: 140, bezel: 11, logo: appleLogo(), gloss: 1.1,
  }),
  glassPhone({
    file: "iphone-11", r: 62, palette: {
      black: { body: "#232324", glass: "#1e1f20" }, white: { body: "#e6e6e4", glass: "#f7f7f5", rim: "#ffffff" }, green: { body: "#a9d6c2", glass: "#c3e7d6" },
      yellow: { body: "#f5d96a", glass: "#fde68a" }, purple: { body: "#c4bdd6", glass: "#d8d3e6" }, red: { body: "#b20a28", glass: "#c00d2e" },
    }, cam: { type: "bump", x: 42, y: 38, w: 152, h: 152, r: 40, lensR: 30, lenses: [[0.29, 0.28], [0.29, 0.72]], flash: [151.4, 80.6], mic: [151.4, 114] }, cut: "notch", notchW: 160, bezel: 17, logo: appleLogo(), gloss: 1.2,
  }),
  glassPhone({
    file: "iphone-16e", palette: { black: { body: "#2b2b2d", glass: "#2f2f31" }, white: { body: "#e6e6e4", glass: "#f5f5f3", rim: "#ffffff" } },
    cam: { type: "ring", lens: [90, 86], lensR: 31, flash: [160, 72], flashR: 10, mic: [160, 102] }, cut: "notch", notchW: 140, bezel: 11, logo: appleLogo(), gloss: 0.5,
  }),
  glassPhone({
    file: "iphone-17e", palette: { black: { body: "#2b2b2d", glass: "#2f2f31" }, white: { body: "#e6e6e4", glass: "#f5f5f3", rim: "#ffffff" }, "soft-pink": { body: "#e8c2c6", glass: "#f3d7d9" } },
    cam: { type: "ring", lens: [90, 86], lensR: 31, flash: [160, 72], flashR: 10, mic: [160, 102] }, cut: "notch", notchW: 140, bezel: 11, logo: appleLogo(), gloss: 0.5,
  }),
  glassPhone({
    file: "galaxy-s25-ultra", r: 40, bezel: 6, android: true, gloss: 0.7, palette: {
      "titanium-silverblue": { body: "#a3b0c2", glass: "#b4c0d1", rim: "#eef3fa" }, "titanium-black": { body: "#36383c", glass: "#2a2c2f" },
      "titanium-gray": { body: "#8e8c88", glass: "#9b9995" }, "titanium-whitesilver": { body: "#d6d6d4", glass: "#e8e8e6", rim: "#ffffff" },
    }, cam: { type: "column", lenses: [[90, 90, 32], [90, 172, 32], [90, 254, 32], [160, 90, 21]], lidar: [160, 172], lidarR: 9, flash: [160, 131], flashR: 7 }, cut: "punch", logo: { kind: "samsung", cx: 192, cy: 656, w: 112 },
  }),
  glassPhone({
    file: "pixel-10a", r: 60, bezel: 15, android: true, gloss: 0.4, palette: {
      obsidian: { body: "#2b2c2e", glass: "#2f3032" }, fog: { body: "#d6d9d7", glass: "#e4e6e4", rim: "#ffffff" },
      lavender: { body: "#b9afd8", glass: "#cac1e4" }, berry: { body: "#a93a60", glass: "#bd4a72" },
    }, cam: { type: "bar", x: 52, y: 56, w: 152, h: 78, lensR: 27, lenses: [[0.27, 0.5], [0.73, 0.5]], flash: [236, 95], flashR: 10 }, cut: "punch", logo: { kind: "google", cx: 192, cy: 390, h: 46 },
  }),
];

// iPhone 17 Pro and Pro Max: the 18 Pro Max's plateau, in their own three colors.
const P17PRO = {
  blue: { body: "#30384f", glass: "#363f57", rim: "#a4b0d0", logo: "#4a5472" },
  orange: { body: "#e3732f", glass: "#ea8547", rim: "#ffd0ad", logo: "#f19a68" },
  silver: COLORS.silver,
};
const PLATEAU = [
  { ...IP18PM, file: "iphone-17-pro-max", palette: P17PRO, colors: Object.keys(P17PRO) },
  { ...IP18PM, file: "iphone-17-pro", palette: P17PRO, colors: Object.keys(P17PRO) },
  // iPhone Air: one lens, a slimmer plateau, no LiDAR.
  {
    ...IP18PM, file: "iphone-17-air", bar: { x: 40, y: 38, w: 304, h: 100, r: 50 }, panel: { x: 42, y: 158, w: 300, h: 547, r: 44 },
    lenses: [[92, 88]], lensR: 35, flash: [262, 88], mic: [298, 88], lidar: null, logo: { cx: 192, cy: 430, h: 84 },
    palette: {
      "space-black": { body: "#323336", glass: "#27282b", rim: "#a6a7ae", logo: "#46474c" }, "cloud-white": { body: "#e9e9e7", glass: "#f3f3f1", rim: "#ffffff", logo: "#d6d6d3" },
      "light-gold": { body: "#e6d6b8", glass: "#efe2c8", rim: "#fff7e8", logo: "#dac8a4" }, "sky-blue": { body: "#c3d6e6", glass: "#d1e2ef", rim: "#f4faff", logo: "#b5cbde" },
    },
  },
];
PLATEAU[2].colors = Object.keys(PLATEAU[2].palette);

// ── iPad Pro ─────────────────────────────────────────────────────────────────
// The phones' back-and-face pair at a tablet's size: one sheet of aluminium with the
// camera in a square bump and the logo in the middle, the screen in an even black edge.
const TAB = { W: 905, H: 743, scale: 1.2 };
const f2 = (v) => +v.toFixed(2);
// The phones' lens, drawn at its own size (32) and scaled, so its rings keep their look.
const scaledLens = ([x, y], R, c, i) => `<g transform="translate(${f2(x)} ${f2(y)}) scale(${(R / 32).toFixed(4)}) translate(${f2(-x)} ${f2(-y)})">${lens([x, y], 32, c, i)}</g>`;
// A waved screen picture, like the phones', stretched to any screen.
function waves(sx, sy, sw, sh, wall, rows) {
  const [w0, w1, w2, w3] = wall, k = sw / 315;
  const one = (y, a, f) => {
    const d = `M${f2(sx - 20)} ${f2(y)}C${f2(sx + 80 * k)} ${f2(y - a)} ${f2(sx + 150 * k)} ${f2(y + a * 0.55)} ${f2(sx + 215 * k)} ${f2(y - a * 0.5)}S${f2(sx + sw - 10 * k)} ${f2(y - a * 1.75)} ${f2(sx + sw + 24)} ${f2(y - a * 1.5)}`;
    return `<path d="${d}V${f2(sy + sh + 20)}H${f2(sx - 20)}Z" fill="${f}"/><path d="${d}" fill="none" stroke="${w3}" stroke-width="5" opacity=".3" filter="url(#b3)"/><path d="${d}" fill="none" stroke="${w3}" stroke-width="1.1" opacity=".75"/>`;
  };
  return `<rect x="${sx}" y="${sy}" width="${sw}" height="${sh}" fill="url(#wallG)"/>` +
    rows.map(([t, a], i) => one(sy + sh * t, a * Math.min(k, 1.6), ["url(#wB)", "url(#wA)", "url(#wC)", "url(#wB)"][i % 4])).join("") +
    `<rect x="${sx}" y="${sy}" width="${sw}" height="${sh}" fill="url(#sheen)" opacity=".5"/>`;
}
const wallDefs = ([w0, w1, w2, w3]) =>
  lin("wallG", 0.2, 0, 0.8, 1, [[0, w2], [0.45, w1], [1, w0]]) + lin("wA", 0, 0, 1, 1, [[0, w2], [0.5, w1], [1, w0]]) +
  lin("wB", 0, 0, 1, 0.9, [[0, w1], [0.55, mix(w1, w2, 0.6)], [1, w0]]) + lin("wC", 0, 0, 0.9, 1, [[0, mix(w2, w3, 0.2)], [0.5, w1], [1, w0]]);
const lensDefs = (c) =>
  lin("ringOut", 0, 0, 1, 1, [[0, c.rim], [0.45, c.body], [1, darker(c.body, 0.5)]]) + lin("ringIn", 0, 0, 1, 1, [[0, darker(c.body, 0.25)], [1, lighter(c.body, 0.18)]]) +
  lin("glassRim", 0, 0, 1, 1, [[0, "#3a3a42"], [0.4, "#141418"], [1, "#24242b"]]) +
  rad("iris", 0.42, 0.4, 0.62, [[0, "#343847"], [0.5, "#191a22"], [1, "#09090c"]]) + rad("eye", 0.4, 0.38, 0.7, [[0, "#5f688a"], [0.45, "#1b1d29"], [1, "#050507"]]) +
  rad("flash", 0.45, 0.42, 0.6, [[0, "#fffdf6"], [0.45, "#ece9df"], [0.8, "#cfcbc0"], [1, "#a7a399"]]) +
  blur("b08", 0.8) + blur("b2", 2) + blur("b3", 3) + blur("b5", 5) + blur("b9", 9);

function drawTab(s, name) {
  const c = fill(s.palette[name]), Lb = lum(c.body); c.dim = Lb > 0.5 ? 0.38 : 0.62;
  const w = s.w, r = s.r, x0 = f2((TAB.W - 1.6 * w) / 2);
  const B = { x: x0, y: 22, w, h: 698 }, F = { x: f2(x0 + 0.6 * w), y: 25, w, h: 692 };
  const back = soft(B.x, B.y, B.w, B.h, r), front = soft(F.x, F.y, F.w, F.h, r);
  const bz = s.bezel, sx = f2(F.x + bz), sy = F.y + bz, sw = f2(F.w - 2 * bz), sh = F.h - 2 * bz, screen = soft(sx, sy, sw, sh, r - bz);
  const edge = darker(c.body, 0.55), lo = darker(c.body, 0.22), hi = lighter(c.body, Lb > 0.5 ? 0.5 : 0.2);
  // The camera: a square bump in the top corner, its parts placed as parts of its size.
  const z = f2(0.165 * w), K = { x: f2(B.x + 0.055 * w), y: f2(B.y + 0.055 * w) }, kr = f2(0.27 * z), P = ([u, v]) => [f2(K.x + u * z), f2(K.y + v * z)];
  const bump = soft(K.x, K.y, z, z, kr);
  const flash = ([x, y], q) => `<circle cx="${x}" cy="${y}" r="${f2(q + 1.2)}" fill="${darker(c.body, 0.45)}"/><circle cx="${x}" cy="${y}" r="${q}" fill="url(#flash)"/><circle cx="${x}" cy="${y}" r="${f2(q * 0.58)}" fill="none" stroke="#fff" stroke-width="1" opacity=".7"/>`;
  const sensor = ([x, y], q) => `<circle cx="${x}" cy="${y}" r="${f2(q + 1.2)}" fill="${darker(c.body, 0.45)}"/><circle cx="${x}" cy="${y}" r="${q}" fill="#111114"/><circle cx="${f2(x - q * 0.2)}" cy="${f2(y - q * 0.28)}" r="${f2(q * 0.5)}" fill="#33333c" opacity=".5" filter="url(#b3)"/>`;
  const mic = ([x, y]) => `<circle cx="${x}" cy="${y}" r="1.6" fill="#0b0b0d" opacity=".85"/>`;
  const cam = s.cam === "m4"
    ? scaledLens(P([0.3, 0.3]), 0.2 * z, c, 0) + sensor(P([0.3, 0.72]), f2(0.14 * z)) + flash(P([0.72, 0.5]), f2(0.085 * z)) + mic(P([0.72, 0.2])) + mic(P([0.72, 0.8]))
    : scaledLens(P([0.29, 0.29]), 0.19 * z, c, 0) + scaledLens(P([0.29, 0.71]), 0.19 * z, c, 1) + flash(P([0.71, 0.29]), f2(0.085 * z)) + sensor(P([0.71, 0.71]), f2(0.12 * z)) + mic(P([0.5, 0.5]));
  const bumpTop = s.darkBump ? "#2c2c31" : lighter(c.body, Lb > 0.5 ? 0.38 : 0.14), bumpMid = s.darkBump ? "#17171a" : c.body, bumpLow = s.darkBump ? "#0c0c0e" : darker(c.body, 0.18);
  const btn = (x, y, w2, h) => `<rect x="${f2(x)}" y="${f2(y)}" width="${w2}" height="${h}" rx="2" fill="url(#btn)"/>`;
  const fc = s.frontCam === "side" ? [f2(F.x + F.w - bz / 2), f2(F.y + F.h / 2)] : [f2(F.x + F.w / 2), f2(F.y + bz / 2)];
  const lh = f2(0.15 * w);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${TAB.W} ${TAB.H}" width="${Math.round(TAB.W * TAB.scale)}" height="${Math.round(TAB.H * TAB.scale)}">
<defs>
  ${lin("metal", 0, 0, 1, 1, [[0, hi], [0.3, lighter(c.body, 0.06)], [0.62, c.body], [1, lo]])}
  ${lin("rimG", 0, 0, 1, 1, [[0, c.rim], [0.22, lighter(c.body, 0.35)], [0.5, lighter(c.body, 0.12)], [0.8, lighter(c.body, 0.2)], [1, c.rim, 0.85]])}
  ${lin("bumpG", 0, 0, 1, 1, [[0, bumpTop], [0.5, bumpMid], [1, bumpLow]])}
  ${lin("bumpRim", 0, 0, 0, 1, [[0, c.rim, 0.85], [0.35, c.rim, 0.25], [0.8, darker(c.body, 0.4), 0.5], [1, darker(c.body, 0.55), 0.85]])}
  ${lin("sheen", 0, 0, 1, 1, [[0, "#fff", 0], [0.3, "#fff", 0], [0.42, "#fff", Lb > 0.5 ? 0.18 : 0.05], [0.55, "#fff", Lb > 0.5 ? 0.06 : 0.02], [0.56, "#fff", 0], [1, "#fff", 0]])}
  ${lin("logoG", 0, 0, 1, 1, [[0, lighter(c.logo, 0.2)], [1, darker(c.logo, 0.06)]])}
  ${lin("btn", 0, 0, 1, 0, [[0, lighter(c.body, 0.3)], [0.5, c.body], [1, darker(c.body, 0.4)]])}
  ${wallDefs(c.wall)}${lensDefs(c)}
  <clipPath id="cBack"><path d="${back}"/></clipPath><clipPath id="cFront"><path d="${front}"/></clipPath><clipPath id="cScreen"><path d="${screen}"/></clipPath><clipPath id="cCam"><path d="${bump}"/></clipPath>
</defs>
<!-- face: buttons, frame, screen -->
${btn(F.x + F.w - 2, F.y + 70, 5, 40)}${btn(F.x + F.w - 2, F.y + 122, 5, 40)}${btn(F.x + F.w - 100, F.y - 3, 52, 5)}
<path d="${front}" fill="url(#rimG)"/><path d="${soft(F.x + 2.6, F.y + 2.6, F.w - 5.2, F.h - 5.2, r - 2.6)}" fill="${darker(c.body, 0.45)}"/><path d="${soft(F.x + 3.6, F.y + 3.6, F.w - 7.2, F.h - 7.2, r - 3.6)}" fill="#020203"/>
<g clip-path="url(#cScreen)">${waves(sx, sy, sw, sh, c.wall, [[0.24, 46], [0.43, 52], [0.63, 48], [0.83, 44]])}</g>
<circle cx="${fc[0]}" cy="${fc[1]}" r="3.4" fill="#0d0f1c"/><circle cx="${f2(fc[0] - 0.8)}" cy="${f2(fc[1] - 0.8)}" r="1.3" fill="#2c3566"/>
<!-- the shade the back throws on the face -->
<g clip-path="url(#cFront)"><path d="${soft(B.x + 12, B.y + 6, B.w, B.h, r)}" fill="#000" opacity="${c.dim}" filter="url(#b9)"/></g>
<!-- back: buttons, aluminium, logo -->
${btn(B.x - 3, B.y + 70, 5, 40)}${btn(B.x - 3, B.y + 122, 5, 40)}${btn(B.x + 48, B.y - 3, 52, 5)}
<path d="${back}" fill="${edge}"/><path d="${soft(B.x + 0.7, B.y + 0.7, B.w - 1.4, B.h - 1.4, r - 0.7)}" fill="url(#metal)"/>
<g clip-path="url(#cBack)">
  <rect x="${B.x}" y="${B.y}" width="${B.w}" height="${B.h}" fill="url(#sheen)"/>
  <path d="${soft(B.x + 3, B.y + 3, B.w - 6, B.h - 6, r - 3)}" fill="none" stroke="url(#rimG)" stroke-width="4" opacity=".8" filter="url(#b2)"/>
  <path d="${soft(B.x + 10, B.y + 10, B.w - 20, B.h - 20, r - 10)}" fill="none" stroke="${darker(c.body, 0.5)}" stroke-width="3" opacity=".2" filter="url(#b2)"/>
</g>
<g transform="translate(${f2(B.x + w / 2)} ${f2(B.y + 698 / 2)}) scale(${(lh / 24).toFixed(4)}) translate(-12 -12)"><path d="${APPLE}" fill="url(#logoG)"/></g>
${[-11, 0, 11].map((d) => `<circle cx="${f2(B.x + w / 2 + d)}" cy="${B.y + 698 - 30}" r="2.6" fill="${darker(c.body, 0.3)}"/>`).join("")}
<!-- camera -->
<g clip-path="url(#cBack)"><path d="${soft(K.x + 2, K.y + 6, z, z, kr)}" fill="#000" opacity="${f2(c.dim * 0.7)}" filter="url(#b5)"/></g>
<path d="${soft(K.x - 1.6, K.y - 1.6, z + 3.2, z + 3.2, kr + 1.6)}" fill="url(#bumpRim)"/><path d="${bump}" fill="url(#bumpG)"/>
<g clip-path="url(#cCam)"><path d="${bump}" fill="none" stroke="${c.rim}" stroke-width="3" opacity="${s.darkBump ? 0.15 : 0.4}" filter="url(#b2)"/></g>
${cam}
</svg>`;
}

// ── MacBook ──────────────────────────────────────────────────────────────────
// Open, seen from the front and a little above, so the deck shows its color: the lid
// and its screen, the hinge, the deck with the keyboard and trackpad drawn in the same
// perspective, and the front edge. A Pro's keys sit in a black well between two grilles.
const MAC = { W: 900, H: 660, scale: 1.25 };
// A polygon with rounded corners (r per corner or one for all).
function roundPoly(pts, r) {
  const n = pts.length, go = (P, Q, d) => { const dx = Q[0] - P[0], dy = Q[1] - P[1], L = Math.hypot(dx, dy) || 1, k = Math.min(d, L / 2) / L; return [P[0] + dx * k, P[1] + dy * k]; };
  return pts.map((P, i) => {
    const rr = Array.isArray(r) ? r[i] : r, a = go(P, pts[(i + n - 1) % n], rr), b = go(P, pts[(i + 1) % n], rr);
    return `${i ? "L" : "M"}${f2(a[0])} ${f2(a[1])}Q${f2(P[0])} ${f2(P[1])} ${f2(b[0])} ${f2(b[1])}`;
  }).join("") + "Z";
}
// The keys, row by row, in units of one letter key (each row adds up to 14.5).
const KEY_ROWS = [
  [1.5, ...Array(12).fill(1), 1],
  [...Array(13).fill(1), 1.5],
  [1.5, ...Array(13).fill(1)],
  [1.8, ...Array(11).fill(1), 1.7],
  [2.3, ...Array(10).fill(1), 2.2],
  [1, 1, 1, 1.25, 5, 1.25, 1, "arrows"],
];

function drawMac(s, name) {
  const c = fill(s.palette[name]), Lb = lum(c.body);
  const cx = MAC.W / 2, lw = 610, lx = cx - lw / 2, lt = 24, lh = 396, lb = lt + lh;
  const dt = lb + 9, db = 606, wT = lw, wB = 800, t = s.thick;
  const at = (u, y) => cx + (u - 0.5) * (wT + ((wB - wT) * (y - dt)) / (db - dt));
  const quad = (u0, u1, y0, y1) => [[at(u0, y0), y0], [at(u1, y0), y0], [at(u1, y1), y1], [at(u0, y1), y1]];
  const deck = roundPoly(quad(0, 1, dt, db), [3, 3, 26, 26]);
  const face = roundPoly([[at(0, db - 30), db - 30], [at(1, db - 30), db - 30], [at(1, db) - 10, db + t], [at(0, db) + 10, db + t]], [0, 0, 22, 22]);
  // Lid: rounded on top, square where it meets the hinge.
  const [bs, bt, bb] = s.bezel, lr = s.lidR, rim = 4;
  const lid = `${soft(lx, lt, lw, lh, lr)}M${lx} ${lb - 30}H${lx + lw}V${lb}H${lx}Z`;
  const inner = `${soft(lx + rim, lt + rim, lw - 2 * rim, lh - rim, lr - rim)}M${lx + rim} ${lb - 30}H${lx + lw - rim}V${lb}H${lx + rim}Z`;
  const sx = lx + rim + bs, sy = lt + rim + bt, sw = lw - 2 * rim - 2 * bs, sh = lh - rim - bt - bb;
  // Keyboard: rows between kt and kb, across [k0, k1] of the deck.
  const [k0, k1] = s.pro ? [0.155, 0.845] : [0.075, 0.925], kt = dt + 16, kb = dt + 104, gap = 0.17;
  const unit = (k1 - k0) / 14.5, rowH = (kb - kt) / (s.fnRow === "half" ? 5.5 : 6);
  const keys = [];
  let y = kt;
  KEY_ROWS.forEach((row, ri) => {
    const h = ri === 0 && s.fnRow === "half" ? rowH / 2 : rowH, y0 = y + 1.3, y1 = y + h - 1.3;
    let u = k0;
    if (ri === 0 && s.fnRow === "touchbar") {
      keys.push(`<path d="${roundPoly(quad(u + unit * gap / 2, k1 - unit * (1 + gap / 2), y0, y1), 2.5)}" fill="url(#touchBar)"/>`);
      keys.push(`<path d="${roundPoly(quad(k1 - unit * (1 - gap / 2), k1 - unit * gap / 2, y0, y1), 2.2)}" fill="url(#keyG)"/>`);
    } else for (const kw of row) {
      if (kw === "arrows") {
        const ym = (y0 + y1) / 2;
        for (const [a, b, p, q] of [[0, 1, ym + 0.6, y1], [1, 2, y0, ym - 0.6], [1, 2, ym + 0.6, y1], [2, 3, ym + 0.6, y1]])
          keys.push(`<path d="${roundPoly(quad(u + unit * (a + gap / 2), u + unit * (b - gap / 2), p, q), 1.6)}" fill="url(#keyG)"/>`);
        u += unit * 3; continue;
      }
      keys.push(`<path d="${roundPoly(quad(u + unit * gap / 2, u + unit * (kw - gap / 2), y0, y1), 2.2)}" fill="url(#keyG)"/>`);
      u += unit * kw;
    }
    y += h;
  });
  const tpT = kb + 13, tpB = db - 11, tpW = s.pro ? 0.215 : 0.2;
  const pad = roundPoly(quad(0.5 - tpW, 0.5 + tpW, tpT, tpB), 9);
  const deckHi = lighter(c.body, Lb > 0.5 ? 0.1 : 0.07), deckLo = darker(c.body, Lb > 0.5 ? 0.1 : 0.16);
  const grille = (u0, u1) => `<path d="${roundPoly(quad(u0, u1, kt - 2, kb + 2), 3)}" fill="url(#grille)"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${MAC.W} ${MAC.H}" width="${Math.round(MAC.W * MAC.scale)}" height="${Math.round(MAC.H * MAC.scale)}">
<defs>
  ${lin("rimG", 0, 0, 1, 1, [[0, c.rim], [0.22, lighter(c.body, 0.35)], [0.5, lighter(c.body, 0.12)], [0.8, lighter(c.body, 0.2)], [1, c.rim, 0.85]])}
  ${lin("deckG", 0, 0, 0, 1, [[0, darker(c.body, Lb > 0.5 ? 0.09 : 0.2)], [0.22, c.body], [1, deckHi]])}
  ${lin("deckSheen", 0, 0, 1, 0.35, [[0, "#fff", 0], [0.18, "#fff", Lb > 0.5 ? 0.22 : 0.07], [0.42, "#fff", 0], [1, "#fff", 0]])}
  ${lin("faceG", 0, 0, 1, 0, [[0, darker(c.body, 0.42)], [0.25, darker(c.body, Lb > 0.5 ? 0.2 : 0.28)], [0.55, darker(c.body, Lb > 0.5 ? 0.16 : 0.24)], [1, darker(c.body, 0.45)]])}
  ${lin("hingeG", 0, 0, 0, 1, [[0, "#26262a"], [0.5, "#0c0c0e"], [1, "#18181b"]])}
  ${lin("keyG", 0, 0, 0, 1, [[0, "#2a2a2e"], [0.25, "#1b1b1e"], [1, "#121214"]])}
  ${lin("touchBar", 0, 0, 1, 0, [[0, "#141418"], [0.5, "#24242a"], [1, "#101013"]])}
  ${lin("padG", 0, 0, 0, 1, [[0, Lb > 0.5 ? darker(c.body, 0.04) : lighter(c.body, 0.05)], [1, Lb > 0.5 ? lighter(c.body, 0.12) : c.body]])}
  ${lin("sheen", 0, 0, 1, 1, [[0, "#fff", 0], [0.3, "#fff", 0], [0.42, "#fff", 0.07], [0.55, "#fff", 0.02], [0.56, "#fff", 0], [1, "#fff", 0]])}
  ${wallDefs(c.wall)}${blur("b3", 3)}${blur("b6", 6)}${blur("b10", 10)}
  <pattern id="grille" width="4.6" height="4.6" patternUnits="userSpaceOnUse"><circle cx="2.3" cy="2.3" r="1.05" fill="#000" opacity="${Lb > 0.5 ? 0.42 : 0.6}"/></pattern>
  <clipPath id="cScreen"><path d="${soft(sx, sy, sw, sh, s.notch ? 9 : 3)}"/></clipPath><clipPath id="cDeck"><path d="${deck}"/></clipPath>
</defs>
<!-- shadow on the table -->
<ellipse cx="${cx}" cy="${db + t + 2}" rx="${wB / 2 + 14}" ry="11" fill="#000" opacity=".55" filter="url(#b10)"/>
<!-- lid -->
<path d="${lid}" fill="url(#rimG)" fill-rule="evenodd"/><path d="${soft(lx + 1.5, lt + 1.5, lw - 3, lh - 1.5, lr - 1.5)}M${lx + 1.5} ${lb - 30}H${lx + lw - 1.5}V${lb}H${lx + 1.5}Z" fill="${darker(c.body, 0.45)}"/>
<path d="${inner}" fill="#050506"/>
<g clip-path="url(#cScreen)">${waves(sx, sy, sw, sh, c.wall, [[0.2, 30], [0.42, 36], [0.64, 32], [0.86, 30]])}</g>
${s.notch ? `<path d="M${cx - 34} ${sy - 1}h68v9a6 6 0 0 1-6 6h-56a6 6 0 0 1-6-6Z" fill="#050506"/><circle cx="${cx}" cy="${sy + 6}" r="2.6" fill="#0d0f1c"/><circle cx="${cx - 0.6}" cy="${sy + 5.4}" r="1" fill="#2c3566"/>`
    : `<circle cx="${cx}" cy="${lt + rim + bt / 2}" r="2.8" fill="#0d0f1c"/><circle cx="${cx - 0.6}" cy="${lt + rim + bt / 2 - 0.6}" r="1.1" fill="#2c3566"/>`}
<!-- hinge -->
<path d="${roundPoly([[lx + 14, lb - 2], [lx + lw - 14, lb - 2], [lx + lw - 8, dt + 3], [lx + 8, dt + 3]], 3)}" fill="url(#hingeG)"/>
<!-- front edge, then the deck over it -->
<path d="${face}" fill="url(#faceG)"/>
<path d="${deck}" fill="url(#deckG)"/>
<g clip-path="url(#cDeck)">
  <path d="${deck}" fill="url(#deckSheen)"/>
  <rect x="0" y="${dt - 4}" width="${MAC.W}" height="16" fill="#000" opacity="${Lb > 0.5 ? 0.18 : 0.3}" filter="url(#b6)"/>
  <path d="${roundPoly(quad(0, 1, db - 2.2, db + 6), [0, 0, 20, 20])}" fill="${lighter(c.body, Lb > 0.5 ? 0.6 : 0.3)}" opacity=".55"/>
</g>
<path d="M${cx - 46} ${db + 0.5}Q${cx} ${db + 10} ${cx + 46} ${db + 0.5}Z" fill="${darker(c.body, 0.5)}" opacity=".55"/>
${s.pro ? grille(0.045, 0.125) + grille(0.875, 0.955) + `<path d="${roundPoly(quad(k0 - 0.008, k1 + 0.008, kt - 5, kb + 4), 6)}" fill="#09090a"/>` : ""}
${keys.join("")}
<path d="${pad}" fill="url(#padG)" stroke="${darker(c.body, Lb > 0.5 ? 0.22 : 0.4)}" stroke-width="1.1"/>
</svg>`;
}

const MAC_COLORS = {
  "space-black": { body: "#2f2f32", glass: "#2f2f32", rim: "#8f9096" }, silver: { body: "#d9dadd", glass: "#dcdde0", rim: "#ffffff" },
  "space-gray": { body: "#7b7c80", glass: "#7f8084", rim: "#c9cace" }, midnight: { body: "#2b3340", glass: "#2e3644", rim: "#8792a5" },
  starlight: { body: "#e1d9ca", glass: "#e6dfd1", rim: "#fffaf0" }, "sky-blue": { body: "#b9cbdb", glass: "#c0d1e0", rim: "#f1f7ff" },
  gold: { body: "#e4cab5", glass: "#e8d0bd", rim: "#fff4ea" },
};
const pick = (...names) => Object.fromEntries(names.map((n) => [n, MAC_COLORS[n]]));
const TAB_COLORS = {
  "space-black": { body: "#2f2f31", glass: "#2f2f31", rim: "#9a9aa0" }, silver: { body: "#dcdde0", glass: "#e1e2e4", rim: "#ffffff" },
  "space-gray": { body: "#6d6e72", glass: "#717276", rim: "#c2c3c7" },
};
const tabs = (names) => Object.fromEntries(names.map((n) => [n, TAB_COLORS[n]]));
const DEVICES = [
  // iPad Pro M4 and M5 (2024, 2025): one lens and LiDAR in the bump, front camera on the long side.
  { kind: "tab", file: "ipad-pro-13", w: 534, r: 34, bezel: 16, cam: "m4", frontCam: "side", palette: tabs(["space-black", "silver"]) },
  { kind: "tab", file: "ipad-pro-11", w: 496, r: 34, bezel: 16, cam: "m4", frontCam: "side", palette: tabs(["space-black", "silver"]) },
  // iPad Pro 11" 4th gen and 12.9" 6th gen (2022): two lenses in a black glass bump.
  { kind: "tab", file: "ipad-pro-12-9", w: 534, r: 36, bezel: 19, cam: "dual", darkBump: true, frontCam: "top", palette: tabs(["space-gray", "silver"]) },
  { kind: "tab", file: "ipad-pro-11-4g", w: 503, r: 36, bezel: 19, cam: "dual", darkBump: true, frontCam: "top", palette: tabs(["space-gray", "silver"]) },
  // MacBook Pro 14" and 16" (2021 on): notch, keys in a black well between the speakers.
  { kind: "mac", file: "macbook-pro", pro: true, notch: true, bezel: [12, 12, 15], lidR: 20, thick: 17, fnRow: "full", palette: pick("space-black", "space-gray", "silver") },
  // MacBook Pro 13" M1 (2020): wider edges round the screen and the Touch Bar.
  { kind: "mac", file: "macbook-pro-13-m1", pro: true, notch: false, bezel: [22, 24, 34], lidR: 18, thick: 14, fnRow: "touchbar", palette: pick("space-gray", "silver") },
  // MacBook Air M2 to M5 (2022 on): notch, flat, thin.
  { kind: "mac", file: "macbook-air", pro: false, notch: true, bezel: [13, 13, 16], lidR: 18, thick: 10, fnRow: "full", palette: pick("sky-blue", "silver", "starlight", "midnight", "space-gray") },
  // MacBook Air M1 (2020): the old wedge, half-height top row.
  { kind: "mac", file: "macbook-air-m1", pro: false, notch: false, bezel: [22, 24, 34], lidR: 16, thick: 6, fnRow: "half", palette: pick("space-gray", "gold", "silver") },
].map((d) => ({ ...d, colors: Object.keys(d.palette) }));

//   node scripts/phone-art/draw.mjs [folder] [part of a file name]
const only = process.argv[3];
for (const s of [IP18PM, ...PLATEAU, ...GLASS, ...DEVICES])
  for (const name of s.colors) {
    if (only && !s.file.includes(only)) continue;
    const out = join(process.argv[2] || join(ROOT, "public/devices"), `${s.file}-${name}.webp`);
    const i = await sharp(Buffer.from(s.kind === "glass" ? drawG(s, name) : s.kind === "tab" ? drawTab(s, name) : s.kind === "mac" ? drawMac(s, name) : draw(s, name))).webp({ quality: 84, alphaQuality: 90, effort: 6 }).toFile(out);
    console.log(out, `${i.width}x${i.height}`, `${(i.size / 1024).toFixed(1)} KB`);
  }
