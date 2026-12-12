import { derivePalette } from '../../src/core/palette.js';
import { hexToRgb } from '../../src/core/colour.js';
import { CUBE_STATES, pastelOf } from '../../src/cube/cubePalette.js';

/** A palette whose every body colour differs from the cube's pastels (the default palette's bodies
 *  equal them, so a test using it passes with the palette ignored). */
export const RED_PALETTE = derivePalette({ idle: '#d04040', listening: '#40a0d0', thinking: '#40c080', speaking: '#d0a040', error: '#8040d0' });

for (const state of CUBE_STATES) {
  const body = hexToRgb(RED_PALETTE[state].body);
  if (body.every((v, i) => Math.abs(v - pastelOf(state)[i]!) < 1)) throw new Error(`RED_PALETTE.${state} is the cube's pastel`);
}
