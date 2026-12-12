import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CUBE_SPIN_PERIOD_MS, IDENTITY, REST, ROLL_EMOTION_FAST_MS, ROLL_EMOTION_MS, ROLL_STATE_MS, cubeHull,
  drawTurnVariation, faceTurnOf, isCornerOn, jiggleStretch, mul, rollEase, rotAxis, snapCornerOn,
  spinMatrix, spinMotion, spinPhase, spinStretch, stretchScale, wobbleAngle, wobbleMatrix, type Mat3,
  type TurnVariation,
} from '../src/cube/cubeGeometry.js';
import { mixRgb, pastelOf, type Rgb } from '../src/cube/cubePalette.js';
import { CubeRoll, CubeSpin, type RollFrame } from '../src/cube/cubeRoll.js';
import { FACE_AT_REST, faceSpinPose } from '../src/cube/cubeRig.js';
import {
  FACE_WOBBLE_SHARE, FRAME_MS, TURN_JIGGLE, TURN_LENGTH_JITTER, TURN_WOBBLE_HARMONIC, TURN_WOBBLE_RAD,
} from '../src/core/motionConstants.js';
import { PARITY_FRAMES, PARITY_SHAPES, PARITY_SHAPE_FRAMES, renderMotionParity } from '../c/parity.js';
import { seededRandom } from '../src/core/random.js';
import { STATE_DWELL_MS } from '../src/core/faceState.js';

/*
 * The cube's rolls: a state change rolls into the state's colour, a glyph
 * change rolls and swaps the face halfway, an emotion in the first half of a turn rides it, leaving
 * speaking waits the dwell, and the reduced-motion path lands at once. Every roll lands corner-on.
 */

const run = (roll: CubeRoll, ms: number): RollFrame[] => {
  const frames: RollFrame[] = [];
  for (let t = 0; t < ms - 1e-9; t += FRAME_MS) frames.push(roll.step(FRAME_MS));
  return frames;
};
const sameRgb = (a: Rgb, b: Rgb) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 9));
const make = (seed = 1) => new CubeRoll({ state: 'idle', glyph: '•ᴗ•', random: seededRandom(seed) });
/** A turn of `ms` lasts at most this long (motion v2: its length × up to 1.2). */
const longest = (ms: number) => ms * TURN_LENGTH_JITTER[1];
const sameMatrix = (a: Mat3, b: Mat3, eps = 1e-12) => a.forEach((row, i) => row.forEach((v, j) => expect(Math.abs(v - b[i]![j]!)).toBeLessThanOrEqual(eps)));
const close = (a: number, b: number, eps = 1e-9) => expect(Math.abs(a - b)).toBeLessThanOrEqual(eps);

describe('a state change', () => {
  it('rolls into the state\'s colour and lands corner-on, with the rest silhouette', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const roll = make(seed);
      roll.setTarget('thinking', '•ᴗ•');
      const frames = run(roll, longest(ROLL_STATE_MS) + 100);
      // The turn starts on the first frame (progress 0) and is under way on the next.
      expect(frames[0]!.progress).toBe(0);
      expect(isCornerOn(frames[2]!.orientation)).toBe(false);
      const last = frames.at(-1)!;
      expect(last.progress).toBeNull();
      expect(last.motion).toBe(0);
      expect(isCornerOn(last.orientation, 1e-12)).toBe(true);
      expect(cubeHull(last.orientation)).toHaveLength(6);
      sameRgb(last.colour, pastelOf('thinking'));
      expect(roll.state).toBe('thinking');
      // The face did not change, so it never dipped.
      expect(frames.every((f) => f.faceOpacity === 1)).toBe(true);
    }
  });

  it('turns a quarter or a half about one of the cube\'s own axes, and takes ROLL_STATE_MS × its length (0.85-1.2)', () => {
    const angles = new Set<number>();
    for (let seed = 1; seed <= 60; seed++) {
      const roll = make(seed);
      roll.setTarget('speaking', '•ᴗ•');
      roll.step(FRAME_MS);
      const turn = roll.rolling!;
      expect(turn.ms).toBeCloseTo(ROLL_STATE_MS * turn.variation.length, 9);
      expect(turn.ms).toBeGreaterThanOrEqual(ROLL_STATE_MS * TURN_LENGTH_JITTER[0]);
      expect(turn.ms).toBeLessThan(ROLL_STATE_MS * TURN_LENGTH_JITTER[1]);
      expect(turn.axis.filter((v) => v === 0)).toHaveLength(2);
      angles.add(Math.round(Math.abs(turn.angle) / (Math.PI / 2)));
    }
    expect([...angles].sort()).toEqual([1, 2]);
  });

  it('mixes the colour along the ease, and moves the cube most mid-turn', () => {
    const roll = make();
    roll.setTarget('listening', '•ᴗ•');
    const frames = run(roll, ROLL_STATE_MS);
    const mid = frames.reduce((best, f) => (Math.abs((f.progress ?? 2) - 0.5) < Math.abs((best.progress ?? 2) - 0.5) ? f : best));
    expect(Math.abs(mid.progress! - 0.5)).toBeLessThan(FRAME_MS / ROLL_STATE_MS);
    sameRgb(mid.colour, mixRgb(pastelOf('idle'), pastelOf('listening'), rollEase(mid.progress!)));
    expect(Math.max(...frames.map((f) => f.motion))).toBeGreaterThan(0.8);
    expect(frames[0]!.motion).toBeLessThan(0.05);
  });

  it('a second state change lands the running turn at once and starts its own from the landed colour', () => {
    const roll = make();
    roll.setTarget('thinking', '•ᴗ•');
    run(roll, 300);
    roll.setTarget('listening', '•ᴗ•');
    roll.step(FRAME_MS);
    expect(roll.rolling!.from).toEqual(pastelOf('thinking'));
    expect(isCornerOn(roll.orientation, 1e-12)).toBe(true);
    const last = run(roll, longest(ROLL_STATE_MS) + 50).at(-1)!;
    sameRgb(last.colour, pastelOf('listening'));
  });
});

describe('a glyph change', () => {
  it('rolls and swaps the face halfway, dipping it while it turns', () => {
    const roll = make();
    roll.setTarget('idle', 'ᵔᗜᵔ');
    const frames = run(roll, longest(ROLL_EMOTION_MS) + 50);
    expect(roll.rolling).toBeNull();
    const before = frames.filter((f) => f.progress !== null && f.progress < 0.5);
    const after = frames.filter((f) => f.progress !== null && f.progress >= 0.5);
    expect(before.length).toBeGreaterThan(5);
    expect(before.every((f) => f.glyph === '•ᴗ•')).toBe(true);
    expect(after.every((f) => f.glyph === 'ᵔᗜᵔ')).toBe(true);
    expect(Math.min(...frames.map((f) => f.faceOpacity))).toBeCloseTo(0.15, 1);
    expect(frames.at(-1)!.faceOpacity).toBe(1);
    sameRgb(frames.at(-1)!.colour, pastelOf('idle'));
    expect(isCornerOn(frames.at(-1)!.orientation, 1e-12)).toBe(true);
  });

  it('rolls quicker while Mind speaks (the same draws: 650 against 1000 ms, × the same length)', () => {
    const roll = new CubeRoll({ state: 'speaking', glyph: '•ᴗ•', random: seededRandom(2) });
    roll.setTarget('speaking', '✧ᴗ✧');
    roll.step(FRAME_MS);
    const idle = new CubeRoll({ state: 'idle', glyph: '•ᴗ•', random: seededRandom(2) });
    idle.setTarget('idle', '✧ᴗ✧');
    idle.step(FRAME_MS);
    expect(roll.rolling!.ms).toBeCloseTo(ROLL_EMOTION_FAST_MS * roll.rolling!.variation.length, 9);
    expect(idle.rolling!.ms).toBeCloseTo(ROLL_EMOTION_MS * idle.rolling!.variation.length, 9);
    expect(roll.rolling!.ms / idle.rolling!.ms).toBeCloseTo(ROLL_EMOTION_FAST_MS / ROLL_EMOTION_MS, 12);
  });

  it('an emotion in the first half of a turn rides it: one turn, the newest face swapped halfway', () => {
    const roll = make();
    roll.setTarget('thinking', '•ᴗ•');
    run(roll, 200); // under half of 1150 ms
    const turn = roll.rolling!;
    roll.setTarget('thinking', 'ᵔᗜᵔ');
    roll.step(FRAME_MS);
    roll.setTarget('thinking', '°ᴗ°');
    roll.step(FRAME_MS);
    expect(roll.rolling).toBe(turn);
    expect(turn.face).toBe('°ᴗ°');
    const frames = run(roll, longest(ROLL_STATE_MS));
    expect(frames.some((f) => f.glyph === 'ᵔᗜᵔ')).toBe(false);
    expect(roll.glyph).toBe('°ᴗ°');
    sameRgb(roll.colour, pastelOf('thinking'));
  });

  it('an emotion after the swap starts its own turn once the running one lands at once', () => {
    const roll = make();
    roll.setTarget('idle', 'ᵔᗜᵔ');
    run(roll, ROLL_EMOTION_MS * 0.7);
    const first = roll.rolling!;
    expect(first.swapped).toBe(true);
    roll.setTarget('idle', '°ᴗ°');
    roll.step(FRAME_MS);
    expect(roll.rolling).not.toBe(first);
    expect(roll.glyph).toBe('ᵔᗜᵔ');
    expect(isCornerOn(roll.orientation, 1e-12)).toBe(true);
    run(roll, longest(ROLL_EMOTION_MS));
    expect(roll.glyph).toBe('°ᴗ°');
  });

  it('an emotion after the halfway point of a colour-only roll starts its own turn: no instant swap, no flash', () => {
    const roll = make();
    roll.setTarget('thinking', '•ᴗ•');
    run(roll, longest(ROLL_STATE_MS) * 0.6); // past half of the state roll, which carries no face
    const colourTurn = roll.rolling!;
    expect(colourTurn.face).toBeNull();
    roll.setTarget('thinking', 'ᵔᗜᵔ');
    const first = roll.step(FRAME_MS);
    const own = roll.rolling!;
    expect(own).not.toBe(colourTurn);
    expect(own.face).toBe('ᵔᗜᵔ');
    // The colour roll landed at once: the new turn starts from the state's colour.
    expect(own.from).toEqual(pastelOf('thinking'));
    // The old glyph shows, at full opacity, until the new turn's own halfway point.
    expect(first.glyph).toBe('•ᴗ•');
    expect(first.faceOpacity).toBeGreaterThan(0.95);
    const frames = run(roll, longest(ROLL_EMOTION_MS) + 50);
    for (const f of frames) {
      if (f.progress !== null && f.progress < 0.5) expect(f.glyph).toBe('•ᴗ•');
      if (f.progress !== null && f.progress >= 0.5) expect(f.glyph).toBe('ᵔᗜᵔ');
    }
    expect(roll.glyph).toBe('ᵔᗜᵔ');
  });

  it('eases the dip in when an emotion rides a turn already under way (no pop)', () => {
    const roll = make();
    roll.setTarget('thinking', '•ᴗ•');
    run(roll, ROLL_STATE_MS * 0.3);
    roll.setTarget('thinking', 'ᵔᗜᵔ');
    const joined = roll.step(FRAME_MS);
    expect(roll.rolling!.face).toBe('ᵔᗜᵔ');
    // Without the ease the opacity would drop to 1 - 0.85·sin(0.3π) ≈ 0.31 at once.
    expect(joined.faceOpacity).toBeGreaterThan(0.95);
    const frames = [joined, ...run(roll, longest(ROLL_STATE_MS))];
    for (let i = 1; i < frames.length; i++) {
      expect(Math.abs(frames[i]!.faceOpacity - frames[i - 1]!.faceOpacity)).toBeLessThan(0.12);
    }
    // It still dips fully at the swap.
    expect(Math.min(...frames.map((f) => f.faceOpacity))).toBeLessThan(0.2);
  });

  it('a state and a glyph that change together make one turn that does both', () => {
    const roll = make();
    roll.setTarget('error', 'x_x');
    roll.step(FRAME_MS);
    const turn = roll.rolling!;
    expect(turn.face).toBe('x_x');
    expect(turn.to).toEqual(pastelOf('error'));
    run(roll, longest(ROLL_STATE_MS) + 50);
    expect(roll.rolling).toBeNull();
    expect(roll.glyph).toBe('x_x');
  });
});

describe('leaving speaking waits the dwell', () => {
  it('a speaking → thinking → speaking flip within STATE_DWELL_MS rolls nothing', () => {
    const roll = new CubeRoll({ state: 'speaking', glyph: '•ᴗ•', random: seededRandom(4) });
    roll.setTarget('thinking', '•ᴗ•');
    run(roll, STATE_DWELL_MS - 100);
    expect(roll.rolling).toBeNull();
    roll.setTarget('speaking', '•ᴗ•');
    run(roll, STATE_DWELL_MS + 100);
    expect(roll.rolling).toBeNull();
    expect(roll.state).toBe('speaking');
  });

  it('a lasting exit rolls once the dwell has passed', () => {
    const roll = new CubeRoll({ state: 'speaking', glyph: '•ᴗ•', random: seededRandom(4) });
    roll.setTarget('idle', '•ᴗ•');
    run(roll, STATE_DWELL_MS - 50);
    expect(roll.state).toBe('speaking');
    run(roll, 100);
    expect(roll.state).toBe('idle');
    expect(roll.rolling).not.toBeNull();
  });

  it('a knock while speaking rolls at once into the error colour (no dwell)', () => {
    const roll = new CubeRoll({ state: 'speaking', glyph: '•ᴗ•', random: seededRandom(4) });
    roll.setTarget('error', 'x_x');
    roll.step(FRAME_MS);
    expect(roll.state).toBe('error');
    expect(roll.rolling!.to).toEqual(pastelOf('error'));
    expect(roll.rolling!.face).toBe('x_x');
  });

  it('entering speaking rolls at once', () => {
    const roll = make();
    roll.setTarget('speaking', '•ᴗ•');
    roll.step(FRAME_MS);
    expect(roll.rolling).not.toBeNull();
  });
});

describe('waking (the wake blink)', () => {
  it('reports the wake once, on the frame the roll back from sleep lands', () => {
    const roll = new CubeRoll({ state: 'sleeping', glyph: '-.-', random: seededRandom(6) });
    roll.setTarget('idle', '•ᴗ•');
    const frames = run(roll, longest(ROLL_STATE_MS) + 100);
    const woke = frames.map((f, i) => (f.woke ? i : -1)).filter((i) => i >= 0);
    expect(woke).toHaveLength(1);
    const landed = frames.findIndex((f, i) => i > 0 && f.progress === null);
    expect(woke[0]).toBe(landed);
    // The face it woke to is on show by then (it swapped halfway).
    expect(frames[landed]!.glyph).toBe('•ᴗ•');
  });

  it('reports no wake for other rolls, nor for falling asleep', () => {
    const roll = make();
    roll.setTarget('thinking', 'ᵔᗜᵔ');
    expect(run(roll, longest(ROLL_STATE_MS) + 100).some((f) => f.woke)).toBe(false);
    roll.setTarget('sleeping', '-.-');
    expect(run(roll, longest(ROLL_STATE_MS) + 100).some((f) => f.woke)).toBe(false);
  });

  it('counts a wake roll that a new state lands early', () => {
    const roll = new CubeRoll({ state: 'sleeping', glyph: '-.-', random: seededRandom(6) });
    roll.setTarget('idle', '•ᴗ•');
    run(roll, 300);
    roll.setTarget('thinking', '•ᴗ•');
    expect(roll.step(FRAME_MS).woke).toBe(true);
  });

  it('never reports a wake on the reduced-motion path', () => {
    const roll = new CubeRoll({ state: 'sleeping', glyph: '-.-' });
    roll.setTarget('idle', '•ᴗ•');
    roll.jump();
    expect(roll.step(FRAME_MS).woke).toBe(false);
  });
});

describe('the reduced-motion path (jump)', () => {
  it('swaps the colour and the face at once, turning nothing', () => {
    const roll = make();
    roll.setTarget('thinking', 'ᵔᗜᵔ');
    roll.jump();
    expect(roll.rolling).toBeNull();
    expect(roll.state).toBe('thinking');
    expect(roll.glyph).toBe('ᵔᗜᵔ');
    sameRgb(roll.colour, pastelOf('thinking'));
    expect(isCornerOn(roll.orientation, 1e-12)).toBe(true);
    // Nothing is left to do: the next frame is at rest.
    const frame = roll.step(FRAME_MS);
    expect(frame).toMatchObject({ motion: 0, progress: null, faceOpacity: 1, glyph: 'ᵔᗜᵔ' });
  });

  it('lands a running turn corner-on', () => {
    const roll = make();
    roll.setTarget('thinking', 'ᵔᗜᵔ');
    run(roll, 400);
    roll.jump();
    expect(isCornerOn(roll.orientation, 1e-12)).toBe(true);
    expect(roll.glyph).toBe('ᵔᗜᵔ');
  });

  it('skips the dwell too', () => {
    const roll = new CubeRoll({ state: 'speaking', glyph: '•ᴗ•' });
    roll.setTarget('idle', '•ᴗ•');
    roll.jump();
    expect(roll.state).toBe('idle');
  });
});

describe('motion v2: every turn a little different', () => {
  /** The first turn of a seeded roll, and its frames to the landing. */
  const firstTurn = (seed: number, glyph = '•ᴗ•', state: 'idle' | 'listening' = 'listening') => {
    const roll = make(seed);
    roll.setTarget(state, glyph);
    const frames = [roll.step(FRAME_MS)];
    const turn = roll.rolling!;
    while (roll.rolling) frames.push(roll.step(FRAME_MS));
    return { roll, turn, frames };
  };
  const sample: TurnVariation[] = Array.from({ length: 200 }, (_, i) => drawTurnVariation(seededRandom(i + 1)));

  it('draws nine numbers, always, in a fixed order, and keeps each in its range', () => {
    for (let seed = 1; seed <= 50; seed++) {
      let n = 0;
      const counted = seededRandom(seed);
      drawTurnVariation(() => { n++; return counted(); });
      expect(n).toBe(9);
    }
    // The order: jiggle size, sign, waves; axis z, φ; wobble size, sign; harmonic; length.
    const u = [0.5, 0.7, 0.99, 0.5, 0.25, 0, 0.2, 1 - 1e-12, 0];
    let i = 0;
    const v = drawTurnVariation(() => u[i++]!);
    close(v.jiggle, (TURN_JIGGLE[0] + TURN_JIGGLE[1]) / 2);
    expect(v.waves).toBe(6);
    close(v.wobbleAxis[0], 0, 1e-12); close(v.wobbleAxis[1], 1, 1e-12); close(v.wobbleAxis[2], 0, 1e-12);
    close(v.wobble, -TURN_WOBBLE_RAD[0]);
    close(v.harmonic, TURN_WOBBLE_HARMONIC, 1e-9);
    close(v.length, TURN_LENGTH_JITTER[0]);
    for (const s of sample) {
      expect(Math.abs(s.jiggle)).toBeGreaterThanOrEqual(TURN_JIGGLE[0]);
      expect(Math.abs(s.jiggle)).toBeLessThan(TURN_JIGGLE[1]);
      expect([4, 5, 6]).toContain(s.waves);
      close(Math.hypot(...s.wobbleAxis), 1, 1e-12);
      expect(Math.abs(s.wobble)).toBeGreaterThanOrEqual(TURN_WOBBLE_RAD[0]);
      expect(Math.abs(s.wobble)).toBeLessThan(TURN_WOBBLE_RAD[1]);
      expect(Math.abs(s.harmonic)).toBeLessThanOrEqual(TURN_WOBBLE_HARMONIC);
      expect(s.length).toBeGreaterThanOrEqual(TURN_LENGTH_JITTER[0]);
      expect(s.length).toBeLessThan(TURN_LENGTH_JITTER[1]);
    }
    // Both signs, all three wave counts, axes all round the sphere.
    expect(new Set(sample.map((s) => Math.sign(s.jiggle))).size).toBe(2);
    expect(new Set(sample.map((s) => Math.sign(s.wobble))).size).toBe(2);
    expect(new Set(sample.map((s) => s.waves)).size).toBe(3);
    expect(Math.abs(sample.reduce((sum, s) => sum + s.wobbleAxis[2], 0) / sample.length)).toBeLessThan(0.15);
  });

  it('the wobble is exactly 0 at q = 0 and q = 1 (and outside), at most |a|·(1 + |h|) between', () => {
    for (const v of sample) {
      expect(wobbleAngle(v, 0)).toBe(0);
      expect(wobbleAngle(v, 1)).toBe(0);
      expect(wobbleAngle(v, -0.1)).toBe(0);
      expect(wobbleAngle(v, 1.3)).toBe(0);
      expect(wobbleMatrix(v, 0)).toBe(IDENTITY);
      expect(wobbleMatrix(v, 1)).toBe(IDENTITY);
      // Continuous into the ends: small next to them.
      expect(Math.abs(wobbleAngle(v, 1e-4))).toBeLessThan(1e-3);
      expect(Math.abs(wobbleAngle(v, 1 - 1e-4))).toBeLessThan(1e-3);
      for (let q = 0.05; q < 1; q += 0.05) expect(Math.abs(wobbleAngle(v, q))).toBeLessThanOrEqual(Math.abs(v.wobble) * (1 + Math.abs(v.harmonic)) + 1e-12);
      close(wobbleAngle(v, 0.5), v.wobble * (1 - v.harmonic), 1e-12);
    }
  });

  it('the jiggle is exactly 1 at both ends, keeps the volume (width² × height = 1) and dies out', () => {
    for (const v of sample) {
      expect(jiggleStretch(v, 0)).toBe(1);
      expect(jiggleStretch(v, 1)).toBe(1);
      expect(stretchScale(jiggleStretch(v, 0))).toEqual([1, 1]);
      for (let q = 0.01; q < 1; q += 0.01) {
        const h = jiggleStretch(v, q);
        expect(Math.abs(h - 1)).toBeLessThanOrEqual(Math.abs(v.jiggle) + 1e-12);
        const [w, hh] = stretchScale(h);
        close(w * w * hh, 1, 1e-12);
      }
      // Its envelope (1 − q)^1.1: the last tenth of the turn moves under 9 % of e.
      for (let q = 0.9; q < 1; q += 0.01) expect(Math.abs(jiggleStretch(v, q) - 1)).toBeLessThan(0.09 * Math.abs(v.jiggle));
    }
    expect(stretchScale(0)).toEqual([1, 1]);
    expect(stretchScale(Number.NaN)).toEqual([1, 1]);
  });

  it('the face rides 60 % of the wobble, about the wobble\'s axis, and none off a turn', () => {
    expect(FACE_WOBBLE_SHARE).toBe(0.6);
    for (const v of sample.slice(0, 40)) {
      for (const q of [0.1, 0.37, 0.5, 0.81]) {
        const face = faceTurnOf(v, q);
        close(face.angle, 0.6 * wobbleAngle(v, q), 1e-12);
        expect(face.axis).toBe(v.wobbleAxis);
      }
      expect(faceTurnOf(v, 0).angle).toBe(0);
      expect(faceTurnOf(v, 1).angle).toBe(0);
    }
  });

  it('a roll with its wobble still turns a quarter or a half about the cube\'s own axis and lands exactly corner-on', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const { roll, turn, frames } = firstTurn(seed);
      const last = frames.at(-1)!;
      expect(isCornerOn(last.orientation, 1e-12)).toBe(true);
      sameMatrix(last.orientation, roll.orientation, 0);
      sameMatrix(last.orientation, snapCornerOn(last.orientation), 1e-12);
      expect(last.stretch).toBe(1);
      expect(last.faceTurn.angle).toBe(0);
      // Each frame: wobble × base × the turn about the cube's own axis (the axis is one of x, y, z).
      expect(turn.axis.filter((c) => c !== 0)).toHaveLength(1);
      expect(Math.abs(turn.angle) === Math.PI / 2 || Math.abs(turn.angle) === Math.PI).toBe(true);
      const mid = frames[Math.floor(frames.length / 2)]!;
      expect(isCornerOn(mid.orientation)).toBe(false);
    }
  });

  it('a turn\'s frames carry its jiggle and face turn, and the turn lasts its length', () => {
    const { turn, frames } = firstTurn(7);
    const v = turn.variation;
    // The turn starts on the frame that asks for it (q = 0) and lands on the first frame at or past
    // ms·length, none before.
    expect(frames.length).toBe(Math.ceil(turn.ms / FRAME_MS) + 1);
    let t = -FRAME_MS;
    for (const f of frames.slice(0, -1)) {
      t += FRAME_MS;
      const q = t / turn.ms;
      close(f.stretch, jiggleStretch(v, q), 1e-12);
      close(f.faceTurn.angle, 0.6 * wobbleAngle(v, q), 1e-12);
      const plain = mul(REST, rotAxis(turn.axis, turn.angle * rollEase(q)));
      sameMatrix(f.orientation, mul(wobbleMatrix(v, q), plain), 1e-12);
    }
  });

  it('turns differ: lengths, wobbles and jiggles vary from roll to roll of one seed', () => {
    const roll = make(11);
    const turns = [];
    for (const glyph of ['ᵔᗜᵔ', '°ᴗ°', '•ᴗ•', 'ᵔᗜᵔ', '✧ᴗ✧']) {
      roll.setTarget('idle', glyph);
      roll.step(FRAME_MS);
      turns.push(roll.rolling!);
      while (roll.rolling) roll.step(FRAME_MS);
    }
    expect(new Set(turns.map((t) => t.ms.toFixed(3))).size).toBe(5);
    expect(new Set(turns.map((t) => t.variation.wobble.toFixed(6))).size).toBe(5);
  });

  it('the thinking spin finishes its turn after set(false) and stops exactly at rest; on again it goes on', () => {
    for (const offAt of [100, 1850, 2400, 4950]) {
      const spin = new CubeSpin();
      spin.set(true);
      let t = 0;
      while (t < offAt) { spin.step(FRAME_MS); t += FRAME_MS; }
      spin.set(false);
      expect(spin.turning).toBe(true);
      const before = spin.time;
      let frames = 0, last = spin.step(FRAME_MS);
      while (spin.turning) { last = spin.step(FRAME_MS); frames++; }
      // It ran to the whole turn, no further: under a frame past CUBE_SPIN_PERIOD_MS.
      expect(before + (frames + 1) * FRAME_MS).toBeGreaterThanOrEqual(CUBE_SPIN_PERIOD_MS);
      expect(before + frames * FRAME_MS).toBeLessThan(CUBE_SPIN_PERIOD_MS + FRAME_MS);
      expect(last.matrix).toBe(IDENTITY);
      expect(last.stretch).toBe(1);
      expect(last.face).toBe(FACE_AT_REST);
      expect(last.motion).toBe(0);
      expect(spin.time).toBe(0);
    }
    // Off and on again mid-turn: the clock simply runs on (no jump).
    const spin = new CubeSpin();
    spin.set(true);
    for (let i = 0; i < 50; i++) spin.step(FRAME_MS);
    spin.set(false);
    spin.step(FRAME_MS);
    spin.set(true);
    const f = spin.step(FRAME_MS);
    close(spin.time, 52 * FRAME_MS, 1e-9);
    sameMatrix(f.matrix, spinMatrix(52 * FRAME_MS), 1e-12);
    // On, it does not stop at the whole turn.
    for (let i = 0; i < 400; i++) spin.step(FRAME_MS);
    expect(spin.turning).toBe(true);
    expect(spin.time).toBeGreaterThan(CUBE_SPIN_PERIOD_MS);
    // Its frames: the turn, the stretch, the face's pose and the motion of that moment.
    const g = spin.step(FRAME_MS);
    sameMatrix(g.matrix, spinMatrix(spin.time), 0);
    expect(g.stretch).toBe(spinStretch(spin.time));
    expect(g.face).toEqual(faceSpinPose(spinPhase(spin.time)));
    expect(g.motion).toBe(spinMotion());
  });

  it('the thinking spin gives its pose a moment ago, for the blur: the rest pose before it began', () => {
    const spin = new CubeSpin();
    expect(spin.sample(10)).toEqual({ matrix: IDENTITY, stretch: 1 });
    spin.set(true);
    for (let i = 0; i < 90; i++) spin.step(FRAME_MS);
    sameMatrix(spin.sample(0).matrix, spinMatrix(spin.time), 0);
    sameMatrix(spin.sample(40).matrix, spinMatrix(spin.time - 40), 0);
    expect(spin.sample(40).stretch).toBe(spinStretch(spin.time - 40));
    // Further back than it has spun: where it started, at rest.
    sameMatrix(spin.sample(spin.time + 30).matrix, IDENTITY, 0);
    expect(spin.sample(spin.time + 30).stretch).toBe(1);
  });

  it('reduced motion has none of it: jump() lands at once, with no wobble, jiggle or face turn', () => {
    const roll = make(3);
    roll.setTarget('thinking', 'ᵔᗜᵔ');
    roll.jump();
    const f = roll.step(FRAME_MS);
    expect(roll.rolling).toBeNull();
    expect(f.stretch).toBe(1);
    expect(f.faceTurn.angle).toBe(0);
    expect(isCornerOn(f.orientation, 1e-12)).toBe(true);
  });

  it('the C engine\'s parity table is this library\'s (pnpm generate:parity, sync_faces.sh)', () => {
    const table = readFileSync(fileURLToPath(new URL('../../c/host/motion_parity.txt', import.meta.url)), 'utf8');
    expect(table).toBe(renderMotionParity());
    // It covers a roll, the spin turned off part way and finishing, and is deterministic.
    expect(renderMotionParity()).toBe(table);
    expect(table).toContain('spin off');
    expect(table.split('\n').filter((l) => /^\d+ /.test(l))).toHaveLength(PARITY_FRAMES + PARITY_SHAPES.length * PARITY_SHAPE_FRAMES);
    expect(table.split('\n').filter((l) => l.startsWith('shape '))).toEqual(['shape cojin 2', 'shape bola 1', 'shape nube 6', 'shape tetrakonpeito 13']);
  });

  it('the jiggle stays under 1.15 and the spin\'s stretch under 1.035: the tallest body is below 1.15 × 1.035', () => {
    let tallest = 1;
    for (const v of sample) for (let q = 0; q <= 1; q += 0.01) tallest = Math.max(tallest, jiggleStretch(v, q));
    expect(tallest * (1 + 0.035)).toBeLessThan(1.15 * 1.035 + 1e-12);
  });
});
