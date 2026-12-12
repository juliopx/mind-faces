import { hexToRgb, type Rgb } from '../core/colour.js';
import { SRGB_CHROMA_CEILING, fitChroma, oklchRad, rgbFromOklchRad } from '../core/oklab.js';
import type { FaceState } from '../core/faceState.js';

// The sRGB and HSL helpers live in core (shared with the avatar palette); the cube's API keeps them.
export { hexToRgb, hslToRgb, mixRgb, rgbToHsl, type Hsl, type Rgb } from '../core/colour.js';

/*
 * The cube's colours: one pastel per state, the chosen
 * defaults, and the features in the same hue, deeper (`featureOf`). The cube mixes
 * these in sRGB while it rolls, so they live here as numbers, not as CSS tokens.
 */

/** What the cube shows: the page's own states, plus sleeping (a siesta or a consolidation)
 *  and error (knocked out). */
export type CubeState = FaceState | 'sleeping' | 'error';

export const CUBE_STATES: readonly CubeState[] = [
  'idle', 'listening', 'thinking', 'speaking', 'sleeping', 'error',
];

/** The default pastels. */
export const CUBE_PASTEL: Readonly<Record<CubeState, string>> = Object.freeze({
  idle: '#a698dd',
  listening: '#eebf5e',
  thinking: '#5fb4f2',
  speaking: '#8ec479',
  sleeping: '#a7a2c0',
  error: '#ec6f5c',
});

/** `rgba(r,g,b,a)` with the channels rounded. */
export function rgbCss(c: Rgb, alpha = 1): string {
  return `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${alpha})`;
}

/**
 * `featureOf`'s numbers, in OKLab/OKLCH: how much lower the features' lightness is than the body's
 * (Mind's idle, #a698dd → #6954bb under the old rule, was 0.198; a little lighter, as asked), the chroma gain over the body's (idle's 1.56), the most chroma a feature has (about idle's
 * features), and the share of the chroma sRGB holds at that lightness and hue the features keep at
 * most, so that no hue sits at the edge of the gamut (the neon look).
 */
export const FEATURE_RULE = {
  darkenL: 0.18, chromaGain: 1.56, maxChroma: 0.16, gamutShare: 0.8,
} as const;

/**
 * The features' colour for a cube colour: the body's colour, deeper, by the same amount for every
 * body. In OKLCH: the same hue, the lightness `darkenL` lower (floored at 0), and the chroma the
 * body's × `chromaGain`, at most `maxChroma` and at most `gamutShare` of what sRGB holds there.
 * 0-255, unrounded. (It replaced the prototype's HSL rule, which gave neon or near-navy features on
 * some of the picker's pastels and soft ones on others.)
 */
export function featureOf(rgb: Rgb): Rgb {
  const [L, C, h] = oklchRad(rgb);
  const lightness = Math.max(0, L - FEATURE_RULE.darkenL);
  const room = fitChroma(lightness, SRGB_CHROMA_CEILING, h);
  const chroma = Math.min(C * FEATURE_RULE.chromaGain, FEATURE_RULE.maxChroma, room * FEATURE_RULE.gamutShare);
  return rgbFromOklchRad(lightness, chroma, h);
}

/** The cube colour of a state, as numbers. */
export const pastelOf = (state: CubeState): Rgb => hexToRgb(CUBE_PASTEL[state]);

/** Features are drawn at this opacity over the cube (the prototype's 0.92). */
export const FEATURE_ALPHA = 0.92;
