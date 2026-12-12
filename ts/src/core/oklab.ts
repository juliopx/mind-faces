import type { Rgb } from './colour.js';

/*
 * OKLab/OKLCH maths shared by the avatar palette (`palette.ts`) and the cube's feature colour
 * (`cube/cubePalette.ts`). Internal: the public colour API is `palette.ts`'s `oklchOf`,
 * `hexFromOklch` and `oklabDistance`. Hues here are in radians. Pure: no DOM.
 */

/** OKLCH as numbers: lightness 0-1, chroma, hue in radians. */
export type OklchRad = readonly [l: number, c: number, h: number];

/** sRGB channel (0-255) → linear light (0-1). */
export const linear = (channel: number): number => {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
/** Linear light (0-1) → sRGB channel (0-255), unrounded. */
export const gamma = (v: number): number => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);

/** OKLCH of an sRGB colour (0-255), the hue in radians (the page's `oklch`). */
export function oklchRad(rgb: Rgb): OklchRad {
  const [r, g, b] = rgb.map(linear) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), Math.atan2(B, A)];
}

/** Linear sRGB (0-1, possibly out of range) of OKLCH (L, C, h radians). */
function linearFromOklch(L: number, C: number, h: number): Rgb {
  const A = C * Math.cos(h), B = C * Math.sin(h);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/** The gamut search: how far outside [0, 1] a linear channel may stray and still count as inside,
 *  and how many bisection steps the search takes. */
export const GAMUT_SEARCH = { epsilon: 1e-4, steps: 24 } as const;
/** A chroma above every sRGB colour's (the most chromatic, pure blue, is about 0.313): where the
 *  search for the largest chroma that fits starts. */
export const SRGB_CHROMA_CEILING = 0.33;

const inGamut = (v: Rgb): boolean => v.every((x) => x >= -GAMUT_SEARCH.epsilon && x <= 1 + GAMUT_SEARCH.epsilon);

/** The largest chroma up to `C` that fits sRGB at lightness `L` and hue `h` (radians): `C` itself
 *  when it fits, else found by bisection. Inside sRGB, a slice of constant L and h is one segment
 *  from the grey axis out, so the bisection finds its edge. */
export function fitChroma(L: number, C: number, h: number): number {
  if (inGamut(linearFromOklch(L, C, h))) return C;
  let lo = 0, hi = C;
  for (let i = 0; i < GAMUT_SEARCH.steps; i++) {
    const mid = (lo + hi) / 2;
    if (inGamut(linearFromOklch(L, mid, h))) lo = mid; else hi = mid;
  }
  return lo;
}

/** The sRGB colour (0-255, unrounded) at OKLCH (L, C, h radians), its chroma reduced until it fits. */
export function rgbFromOklchRad(L: number, C: number, h: number): Rgb {
  const v = linearFromOklch(L, fitChroma(L, C, h), h);
  return v.map((x) => gamma(Math.max(0, Math.min(1, x)))) as unknown as Rgb;
}
