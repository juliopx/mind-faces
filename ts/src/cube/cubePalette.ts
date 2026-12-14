import { hexToRgb, type Rgb } from '../core/colour.js';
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

// `featureOf` and its numbers live in core (the avatar accessories tint with it); the cube's API keeps them.
export { FEATURE_RULE, featureOf } from '../core/oklab.js';

/** The cube colour of a state, as numbers. */
export const pastelOf = (state: CubeState): Rgb => hexToRgb(CUBE_PASTEL[state]);

/** Features are drawn at this opacity over the cube (the prototype's 0.92). */
export const FEATURE_ALPHA = 0.92;
