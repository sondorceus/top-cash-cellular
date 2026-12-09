#!/usr/bin/env python3
"""Write app/data/tablet-iwm.ts: the most the homepage pays for a base-priced
Galaxy Tab or Surface, per storage and condition, = ItsWorthMore x 0.90 (the
owner's rule), plus the Type Cover / Pen / LTE / no-charger / poor-battery amounts at the same rule.

The homepage's base price for these came from ItsWorthMore's CELLULAR price on its
smallest config, then multiplied by our storage step and condition ladder and added
LTE again, so most configs paid more than ItsWorthMore itself (2026-12-08 check).

Input: iwm-tablet-adjustments.json (scripts/scrape-iwm-tablets.py). The cap is for the
Wi-Fi model with its charger, no Type Cover or Pen, on the cheapest ItsWorthMore
config with that storage. Never pays more for a worse condition or a smaller size.

Refresh: re-scrape, then  python scripts/gen-tablet-iwm.py
(.github/workflows/refresh-comps.yml does both every Monday and opens a PR; nothing goes
live until that PR is merged). Exits 1 when a priced model has no ItsWorthMore data, so a
failed scrape can't quietly drop a cap and let the old, higher math through.
"""
from __future__ import annotations
import json, re, sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).parent.parent
ADJ = json.loads((ROOT / "iwm-tablet-adjustments.json").read_text(encoding="utf-8"))
PAGE = (ROOT / "app" / "page.tsx").read_text(encoding="utf-8")
OUT = ROOT / "app" / "data" / "tablet-iwm.ts"
RULE = 0.90
LADDER = ["broken", "fair", "good", "mint", "sealed"]  # worst to best

# homepage variant id -> ItsWorthMore page (same keys as apply-tablet-prices.py / gen-tablet-specs.py)
MAP = {
    "stabs11u": "samsung-tablet/galaxy-tab-s11-ultra", "stabs11": "samsung-tablet/galaxy-tab-s11",
    "stabs10u": "samsung-tablet/galaxy-tab-s10-ultra", "stabs10p": "samsung-tablet/galaxy-tab-s10-plus",
    "stabs10fep": "samsung-tablet/galaxy-tab-s10-fe-plus", "stabs10fe": "samsung-tablet/galaxy-tab-s10-fe",
    "stabs10l": "samsung-tablet/galaxy-tab-s10-lite", "stabs9u": "samsung-tablet/galaxy-tab-s9-ultra",
    "stabs9p": "samsung-tablet/galaxy-tab-s9-plus", "stabs9": "samsung-tablet/galaxy-tab-s9",
    "stabs9fep": "samsung-tablet/galaxy-tab-s9-fe-plus", "stabs9fe": "samsung-tablet/galaxy-tab-s9-fe",
    "stabs8u": "samsung-tablet/galaxy-tab-s8-ultra", "stabs8p": "samsung-tablet/galaxy-tab-s8-plus",
    "stabs8": "samsung-tablet/galaxy-tab-s8", "stabs7p": "samsung-tablet/galaxy-tab-s7-plus",
    "stabs7fe": "samsung-tablet/galaxy-tab-s7-fe", "stabs7": "samsung-tablet/galaxy-tab-s7",
    "stabs6l": "samsung-tablet/galaxy-tab-s6-lite", "stabs6": "samsung-tablet/galaxy-tab-s6",
    "stabs5e": "samsung-tablet/galaxy-tab-s5e", "stabs4": "samsung-tablet/galaxy-tab-s4-105",
    "surfpro11": "microsoft-surface-pro/microsoft-surface-pro-11", "surfpro10biz": "microsoft-surface-pro/microsoft-surface-pro-10",
    "surfpro9": "microsoft-surface-pro/microsoft-surface-pro-9", "surfpro8": "microsoft-surface-pro/microsoft-surface-pro-8",
    "surfpro7p": "microsoft-surface-pro/microsoft-surface-pro-7-plus", "surfpro7": "microsoft-surface-pro/microsoft-surface-pro-7",
    "surfpro6": "microsoft-surface-pro/microsoft-surface-pro-6", "surfgo4": "microsoft-surface-go/microsoft-surface-go-4",
    "surfgo3": "microsoft-surface-go/microsoft-surface-go-3", "surfgo2": "microsoft-surface-go/microsoft-surface-go-2",
    "surfprox2020": "microsoft-surface-pro-x/microsoft-surface-pro-x", "surfprox2019": "microsoft-surface-pro-x/microsoft-surface-pro-x",
}
ORDER = {"64": 64, "128": 128, "256": 256, "512": 512, "1tb": 1024, "2tb": 2048}

# Priced (not hand-quote) variants and the storage tiers the homepage offers them.
priced = {m[1] for m in re.finditer(r'\{ id: "((?:stab|surf)[a-z0-9_]+)", label: "[^"]+", base: (\d+), inquiryOnly: false', PAGE) if int(m[2]) > 0}
smap_src = PAGE[PAGE.index("const STORAGE_MAP"):]
smap_src = smap_src[:smap_src.index("\n};")]
tiers_shown = {m[1]: re.findall(r'"([^"]+)"', m[2]) for m in re.finditer(r'\n  ((?:stab|surf)[a-z0-9_]+):\s*\[([^\]]*)\]', smap_src)}


def ssd(config: str) -> str | None:
    sizes = re.findall(r"(\d+)\s*(GB|TB)", config)
    if not sizes:
        return None
    n, u = sizes[-1]  # "16GB RAM 256GB SSD": the last size is the storage
    return n + "tb" if u == "TB" else n


def r(x: float) -> int:
    return max(0, int(round(x * RULE)))


out = {}
scraped: list[str] = []
for vid in sorted(priced):
    e = ADJ.get(MAP.get(vid, ""), {})
    ca = e.get("condition_adj") or {}
    if not ca or e.get("error"):
        continue
    base = e.get("base_price", 0)
    scraped.append(e.get("scraped_at", "")[:10])
    relative = ca.get("mint", 0) == 0  # Surfaces: amounts off the base; Galaxy Tabs: the price itself
    conn = e.get("connectivity_adj") or {}
    wifi = min(conn.values()) if conn else 0
    iwm_tiers: dict[str, int] = {}
    for k, v in (e.get("storage_adj") or {}).items():
        t = ssd(k)
        if t in ORDER:
            iwm_tiers[t] = min(iwm_tiers.get(t, 10**9), v)
    shown = sorted(tiers_shown.get(vid) or iwm_tiers or ["-"], key=lambda t: ORDER.get(t, 0))
    caps: dict[str, dict[str, int]] = {}
    prev: dict[str, int] = {}
    for st in shown:
        below = [t for t in iwm_tiers if ORDER[t] <= ORDER.get(st, 0)]
        tier = iwm_tiers[max(below, key=ORDER.get)] if below else (min(iwm_tiers.values()) if iwm_tiers else 0)
        row = {}
        for c in LADDER:
            if c not in ca:
                continue
            # Off the base, except a broken one listed above zero: that is the broken price itself
            # (Surface Go / Pro X list broken at +$33..+$57 next to fair at -$25..-$115).
            cond = base + ca[c] if relative and not (c == "broken" and ca[c] > 0) else ca[c]
            row[c] = r(cond + tier + wifi)
        # A broken one never pays more than a fair one (the Go 2 lists broken over working).
        if "broken" in row and "fair" in row:
            row["broken"] = min(row["broken"], row["fair"])
        for i, c in enumerate(LADDER):
            if c not in row:
                continue
            row[c] = max([row[c], prev.get(c, 0)] + [row[w] for w in LADDER[1:i] if w in row])  # nor a smaller size or worse condition
        caps[st] = row
        prev = row
    ch = e.get("charger_adj") or {}
    pick = lambda *names: next((ch[n] for n in names if n in ch), None)
    entry = {"caps": caps}
    if conn:
        entry["cellular"] = r(max(conn.values()) - wifi)
    tc, pen, no = pick("type cover", "surface type cover"), pick("pen", "surface pen"), ch.get("no")
    if tc is not None: entry["typeCover"] = r(tc)
    if pen is not None: entry["pen"] = r(pen)
    if no is not None: entry["chargerNo"] = -r(-no)
    poor = (e.get("battery_adj") or {}).get("poor")  # Surfaces only: ItsWorthMore asks battery health
    if poor is not None and poor < 0: entry["batteryPoor"] = -r(-poor)
    out[vid] = entry

missing = sorted(v for v in priced if v in MAP and v not in out)
if missing:
    sys.exit(f"no ItsWorthMore data for {', '.join(missing)} (scrape failed?): tablet-iwm.ts left as it was")

lines = [
    "// GENERATED by scripts/gen-tablet-iwm.py from iwm-tablet-adjustments.json. Do not edit by hand.",
    "// The most the homepage pays for a base-priced Galaxy Tab or Surface: ItsWorthMore x 0.90",
    "// (the owner's rule) per storage and condition, for the Wi-Fi model with its charger and",
    "// no Type Cover or Pen, on ItsWorthMore's cheapest config with that storage. The extras",
    "// (LTE, Type Cover, Pen, no charger, poor battery) go on top at the same rule.",
    f'export const TABLET_IWM_SCRAPED = "{max(scraped) or date.today().isoformat()}";',
    'export type TabletCond = "sealed" | "mint" | "good" | "fair" | "broken";',
    "export type TabletIwm = { caps: Record<string, Partial<Record<TabletCond, number>>>; cellular?: number; typeCover?: number; pen?: number; chargerNo?: number; batteryPoor?: number };",
    "export const TABLET_IWM: Record<string, TabletIwm> = {",
]
for vid, e in out.items():
    caps = ", ".join(f'"{st}": {{ ' + ", ".join(f"{c}: {v}" for c, v in reversed(list(row.items()))) + " }" for st, row in e["caps"].items())
    extra = "".join(f", {k}: {e[k]}" for k in ("cellular", "typeCover", "pen", "chargerNo", "batteryPoor") if k in e)
    lines.append(f"  {vid}: {{ caps: {{ {caps} }}{extra} }},")
lines += [
    "};",
    "/** The cap for this model, storage and condition, or null (no ItsWorthMore price). A storage",
    " *  the table lacks goes by the biggest one it has. */",
    "export function tabletIwmCap(modelId: string | null | undefined, storage: string | null | undefined, condition: string | null | undefined): number | null {",
    "  const caps = modelId ? TABLET_IWM[modelId]?.caps : undefined;",
    "  if (!caps || !condition) return null;",
    "  const row = (storage && caps[storage]) || Object.values(caps).at(-1);",
    "  return row?.[condition as TabletCond] ?? null;",
    "}",
    "/** The best cap the model has (the 'up to' on its card), or null. */",
    "export function tabletIwmTop(modelId: string): number | null {",
    "  const caps = TABLET_IWM[modelId]?.caps;",
    "  if (!caps) return null;",
    "  return Math.max(...Object.values(caps).flatMap((row) => Object.values(row) as number[]));",
    "}",
    "",
]
OUT.write_text("\n".join(lines), encoding="utf-8", newline="\n")
print(f"wrote {OUT.relative_to(ROOT)}: {len(out)} models")
