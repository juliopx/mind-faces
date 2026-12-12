import { describe, expect, it } from 'vitest';
import { avatarShape } from '../src/avatar/shapes.js';
import { AVATAR_SHAPES } from '../src/core/avatarShapes.js';
import { hexToRgb } from '../src/core/colour.js';
import { FRAME_MS } from '../src/core/motionConstants.js';
import { RED_PALETTE } from './fixtures/avatarPalette.js';
import { seededRandom } from '../src/core/random.js';
import { stateColoursOf } from '../src/avatar/avatarView.js';
import { pastelOf } from '../src/cube/cubePalette.js';
import { CubeRoll } from '../src/cube/cubeRoll.js';

/*
 * What the web renderer reads of the roll on top of the turn sets (avatarTurns.test.ts): the pose at
 * any moment of a running turn (the motion blur's exposures, `sample`) and an avatar's own state
 * colours in place of the cube's pastels.
 */

const maxDiff = (a: readonly (readonly number[])[], b: readonly (readonly number[])[]) => Math.max(...a.flatMap((row, i) => row.map((v, j) => Math.abs(v - b[i]![j]!))));

describe('sampling a running turn', () => {
  it('gives the pose `step` draws at that progress, for a roll, a spin and a hop', () => {
    for (const id of AVATAR_SHAPES) {
      const shape = avatarShape(id);
      for (const [state, glyph] of [['thinking', '•ᴗ•'], ['idle', '^_^']] as const) {
        const roll = new CubeRoll({ state: 'idle', glyph: '•ᴗ•', random: seededRandom(9), rest: shape.rest, turns: shape.turns });
        roll.setTarget(state, glyph);
        let frame = roll.step(FRAME_MS);
        for (let i = 0; i < 17; i++) frame = roll.step(FRAME_MS);
        const pose = roll.sample(frame.progress!)!;
        expect(maxDiff(pose.orientation, frame.orientation)).toBeLessThan(1e-12);
        expect(pose.stretch).toBeCloseTo(frame.stretch, 12);
      }
    }
  });

  it('is null at rest', () => {
    const roll = new CubeRoll({ state: 'idle', glyph: '•ᴗ•' });
    expect(roll.sample(0.5)).toBeNull();
  });
});

describe('an avatar\'s state colours', () => {
  const colours = stateColoursOf(RED_PALETTE);
  const body = (state: keyof typeof RED_PALETTE) => hexToRgb(RED_PALETTE[state].body);

  it('start in the palette\'s state colour, and a state turn heads for the next one through the mix', () => {
    const roll = new CubeRoll({ state: 'idle', glyph: '•ᴗ•', random: seededRandom(2), colours });
    expect(roll.colour).toEqual(body('idle'));
    roll.setTarget('listening', '•ᴗ•');
    const first = roll.step(FRAME_MS);
    expect(roll.rolling!.from).toEqual(body('idle'));
    expect(roll.rolling!.to).toEqual(body('listening'));
    // Mid-turn the frame's colour lies between the two palette colours, not near the pastels.
    let frame = first;
    while (frame.progress !== null && frame.progress < 0.5) frame = roll.step(FRAME_MS);
    frame.colour.forEach((v, i) => {
      expect(v).toBeGreaterThanOrEqual(Math.min(body('idle')[i]!, body('listening')[i]!) - 1e-9);
      expect(v).toBeLessThanOrEqual(Math.max(body('idle')[i]!, body('listening')[i]!) + 1e-9);
    });
    roll.jump();
    expect(roll.colour).toEqual(body('listening'));
  });

  it('change at once at rest, and redirect a running turn', () => {
    const roll = new CubeRoll({ state: 'idle', glyph: '•ᴗ•', random: seededRandom(2) });
    expect(roll.colour).toEqual(pastelOf('idle'));
    roll.setColours(colours);
    expect(roll.colour).toEqual(body('idle'));
    roll.setTarget('thinking', '•ᴗ•');
    roll.step(FRAME_MS);
    expect(roll.rolling!.to).toEqual(body('thinking'));
    roll.setColours(null);
    expect(roll.rolling!.to).toEqual(pastelOf('thinking'));
  });
});
