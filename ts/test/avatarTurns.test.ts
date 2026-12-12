import { describe, expect, it } from 'vitest';
import { AVATAR_SHAPES } from '../src/core/avatarShapes.js';
import {
  HOP_MOTION, HOP_SQUASH, HOP_WOBBLE_RAD, SPIN_TURN_BULGE, SPIN_TURN_JITTER, SPIN_TURN_MIN_MS, TURN_LENGTH_JITTER,
  TURN_WOBBLE_HARMONIC,
} from '../src/core/motionConstants.js';
import { seededRandom } from '../src/core/random.js';
import { avatarShape } from '../src/avatar/shapes.js';
import {
  ROLL_STATE_MS, SPIN_TURN_DRAWS, TURN_VARIATION_DRAWS, hopMotion, hopStretch, jiggleStretch, jitterAxis, mul,
  rollEase, rotAxis, sphereDirection, spinTurnStretch, transpose, wobbleMatrix, type Mat3, type Vec3,
} from '../src/cube/cubeGeometry.js';
import { CubeRoll, snapToRest, type RollFrame, type Turn } from '../src/cube/cubeRoll.js';
import { FRAME_MS } from '../src/core/motionConstants.js';

/*
 * The avatar shapes' turns on the motion design's turn (docs/design.md): the CubeRoll
 * takes a shape's rest pose and turn set. Cojín rolls like the cube from its own rest pose; every other
 * shape goes once round about one of its axes (jittered) on a state change and hops on a face change.
 * The C engine replays the same draws (c/host/motion_parity.txt, the `shape` runs).
 */

const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) <= eps;
const matNear = (a: Mat3, b: Mat3, eps = 1e-9) => a.every((row, i) => row.every((v, j) => near(v, b[i]![j]!, eps)));
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** A seeded source that counts its draws. */
function counted(seed: number) {
  const random = seededRandom(seed);
  const box = { n: 0, random: () => { box.n++; return random(); } };
  return box;
}

const turnOf = (roll: CubeRoll): Turn => roll.rolling!;

function stepUntilLanded(roll: CubeRoll, limit = 400): RollFrame[] {
  const frames: RollFrame[] = [];
  for (let i = 0; i < limit && (i === 0 || roll.rolling); i++) frames.push(roll.step(FRAME_MS));
  return frames;
}

describe('a spinning shape (every shape but the cube and cojín)', () => {
  const spinners = AVATAR_SHAPES.filter((id) => avatarShape(id).turns.kind === 'spin');

  it('is every shape but the cube and cojín', () => {
    expect(AVATAR_SHAPES.filter((id) => !spinners.includes(id))).toEqual(['cubo', 'cojin']);
  });

  it.each(spinners)('%s: a state change goes once round about a jittered axis of its own and lands exactly at rest', (id) => {
    const shape = avatarShape(id);
    if (shape.turns.kind !== 'spin') throw new Error('not a spinner');
    for (let seed = 1; seed <= 12; seed++) {
      const src = counted(seed);
      const roll = new CubeRoll({ state: 'idle', glyph: '•ᴗ•', random: src.random, rest: shape.rest, turns: shape.turns });
      roll.setTarget('listening', '•ᴗ•');
      roll.step(0);
      const turn = turnOf(roll);
      expect(turn.kind).toBe('spin');
      expect(Math.abs(turn.angle)).toBe(2 * Math.PI);
      expect(src.n).toBe(SPIN_TURN_DRAWS + TURN_VARIATION_DRAWS);
      // The axis is unit, within the jitter's cone about one of the shape's axes: sin θ ≤ 0.6.
      expect(near(Math.hypot(...turn.axis), 1, 1e-12)).toBe(true);
      const best = Math.max(...shape.turns.axes.map((a) => dot(a, turn.axis)));
      expect(best).toBeGreaterThanOrEqual(Math.sqrt(1 - SPIN_TURN_JITTER ** 2) - 1e-12);
      // At least SPIN_TURN_MIN_MS, else the state roll's length × its jitter: a state change's longest
      // (1150 × 1.2 = 1380 ms) is under it, so every state spin takes exactly the minimum.
      expect(turn.ms).toBe(Math.max(SPIN_TURN_MIN_MS, ROLL_STATE_MS * turn.variation.length));
      expect(ROLL_STATE_MS * TURN_LENGTH_JITTER[1]).toBeLessThan(SPIN_TURN_MIN_MS);
      expect(turn.ms).toBe(SPIN_TURN_MIN_MS);
      const frames = stepUntilLanded(roll);
      // Mid-turn: the wobble on the left of the turn about the world axis, on the left of the rest pose.
      const mid = frames[Math.floor(frames.length / 2)]!;
      const p = (Math.floor(frames.length / 2) + 1) * FRAME_MS / turn.ms;
      const want = mul(wobbleMatrix(turn.variation, p), mul(rotAxis(turn.axis, turn.angle * rollEase(p)), shape.rest));
      expect(matNear(mid.orientation, want, 1e-9)).toBe(true);
      expect(near(mid.stretch, jiggleStretch(turn.variation, p) * spinTurnStretch(p), 1e-12)).toBe(true);
      // Landed: exactly the rest pose, no stretch, the state's colour.
      const last = frames[frames.length - 1]!;
      expect(last.orientation).toEqual(shape.rest);
      expect(last.stretch).toBe(1);
      expect(last.progress).toBeNull();
    }
  });

  it('a face change only hops: no turn, a squash, a small wobble, the face dipping and swapped halfway', () => {
    const shape = avatarShape('nube');
    for (let seed = 1; seed <= 20; seed++) {
      const src = counted(seed);
      const roll = new CubeRoll({ state: 'idle', glyph: '•ᴗ•', random: src.random, rest: shape.rest, turns: shape.turns });
      roll.setTarget('idle', 'ᵔᗜᵔ');
      roll.step(0);
      const turn = turnOf(roll);
      expect(turn.kind).toBe('hop');
      expect(turn.angle).toBe(0);
      expect(src.n).toBe(SPIN_TURN_DRAWS + TURN_VARIATION_DRAWS);
      expect(Math.abs(turn.variation.wobble)).toBeGreaterThanOrEqual(HOP_WOBBLE_RAD[0]);
      expect(Math.abs(turn.variation.wobble)).toBeLessThan(HOP_WOBBLE_RAD[1]);
      // No minimum: a hop takes the emotion roll's length × its jitter.
      expect(turn.ms).toBeLessThan(SPIN_TURN_MIN_MS);
      const frames = stepUntilLanded(roll);
      let swapped = -1;
      frames.forEach((f, i) => {
        if (f.progress === null) return;
        const p = f.progress;
        expect(matNear(f.orientation, mul(wobbleMatrix(turn.variation, p), shape.rest), 1e-12)).toBe(true);
        expect(near(f.stretch, jiggleStretch(turn.variation, p) * hopStretch(p), 1e-12)).toBe(true);
        expect(near(f.motion, hopMotion(p), 1e-12)).toBe(true);
        expect(f.faceOpacity).toBeLessThan(1);
        if (swapped < 0 && f.glyph === 'ᵔᗜᵔ') swapped = i;
      });
      expect(frames[swapped]!.progress!).toBeGreaterThanOrEqual(0.5);
      expect(frames[swapped - 1]!.progress!).toBeLessThan(0.5);
      expect(frames[frames.length - 1]!.orientation).toEqual(shape.rest);
    }
  });

  it('the spin and hop helpers are 1 (or 0) at both ends and outside, and bounded between', () => {
    for (const p of [-1, 0, 1, 2, Number.NaN]) {
      expect(spinTurnStretch(p)).toBe(1);
      expect(hopStretch(p)).toBe(1);
      expect(hopMotion(p)).toBe(0);
    }
    for (let i = 1; i < 100; i++) {
      const p = i / 100;
      expect(spinTurnStretch(p)).toBeGreaterThan(1);
      expect(spinTurnStretch(p)).toBeLessThanOrEqual(1 + SPIN_TURN_BULGE);
      expect(Math.abs(hopStretch(p) - 1)).toBeLessThanOrEqual(HOP_SQUASH);
      expect(hopMotion(p)).toBeLessThanOrEqual(HOP_MOTION);
    }
    expect(spinTurnStretch(0.5)).toBe(1 + SPIN_TURN_BULGE);
  });

  it('sphereDirection is unit and jitterAxis never degenerates (the worst jitter points against the axis)', () => {
    for (let i = 0; i <= 20; i++) for (let j = 0; j <= 20; j++) {
      const d = sphereDirection(i / 20, j / 20);
      expect(near(Math.hypot(...d), 1, 1e-12)).toBe(true);
    }
    const a: Vec3 = [0, 1, 0];
    const flipped = jitterAxis(a, [0, -1, 0]);
    expect(flipped).toEqual([0, 1, 0]); // 1 − 0.6 = 0.4 left, normalised
    expect(near(Math.hypot(...jitterAxis(a, [1, 0, 0])), 1, 1e-12)).toBe(true);
  });

  it('the wobble harmonic keeps a hop within |a|·(1 + |h|)', () => {
    expect(HOP_WOBBLE_RAD[1] * (1 + TURN_WOBBLE_HARMONIC)).toBeLessThan(0.18);
  });
});

describe('a rolling shape other than the cube (cojín)', () => {
  it('rolls a quarter or a half about its own axes and lands exactly on a rest pose of its own', () => {
    const shape = avatarShape('cojin');
    const roll = new CubeRoll({ state: 'idle', glyph: '•ᴗ•', random: seededRandom(7), rest: shape.rest, turns: shape.turns });
    const states = ['listening', 'thinking', 'idle', 'error', 'idle', 'listening'] as const;
    for (const state of states) {
      roll.setTarget(state, '•ᴗ•');
      roll.step(0);
      expect(turnOf(roll).kind).toBe('roll');
      const frames = stepUntilLanded(roll);
      const landed = frames[frames.length - 1]!.orientation;
      // restᵀ · M is a signed permutation with det 1: the cushion's box lands on its own faces.
      const q = mul(transpose(shape.rest), landed);
      for (const row of q) {
        expect(row.filter((v) => near(Math.abs(v), 1, 1e-9)).length).toBe(1);
        expect(row.filter((v) => !near(v, 0, 1e-9)).length).toBe(1);
      }
      expect(snapToRest(shape.rest, landed)).toEqual(landed);
    }
  });
});
