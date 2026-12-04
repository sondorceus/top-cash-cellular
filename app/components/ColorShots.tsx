import type { CSSProperties } from "react";
import Pic from "./Pic";

// A model's pictures by color, stacked on top of its usual one. They all load up front
// and only their opacity changes, so picking a color fades from one to the next with no
// wait and nothing on the page moves. Put it in a `relative` box next to the usual
// <Pic>, and give that one `shotFade(!shown)`. `animation: none` because the site's
// fade-in for pictures (imgFadeIn in globals.css) would hold the opacity at 1.
export const shotFade = (on: boolean): CSSProperties => ({ animation: "none", opacity: on ? 1 : 0, transition: `opacity 0.3s ease-out ${on ? "0s" : "0.12s"}` });

export default function ColorShots({ shots, shown, className, style, size, sizes }: {
  shots: { id: string; src: string }[];
  shown?: string | null;
  className: string;
  style?: CSSProperties;
  size?: number;
  sizes?: string;
}) {
  return shots.map((s) => (
    <Pic key={s.id} src={s.src} alt="" size={size} sizes={sizes} className={`absolute object-contain pointer-events-none ${className}`} style={{ ...style, ...shotFade(s.id === shown) }} />
  ));
}
