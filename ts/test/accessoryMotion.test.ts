import { describe, expect, it } from 'vitest';
import {
  AccessorySway, HAT_LAG, HAT_LAG_GAIN, NO_FLEX, SWAY_ANCHOR_UP, SWAY_GAIN, SWAY_LAND, SWAY_MAX, SWAY_MIN_DT, SWAY_SPRING,
  hatLagProgress, hatStretch, partFlex, swayAnchor, swayFrame,
} from '../src/cube/accessoryMotion.js';
import { accessoryMatrices } from '../src/cube/accessoryMount.js';
import { springStep } from '../src/cube/accessoryFace.js';
import { IDENTITY, apply, mul, rotAxis, transpose, type Mat3, type Vec3 } from '../src/cube/cubeMatrix.js';

/*
 * The body accessories' secondary motion (cube/accessoryMotion.ts): the sway's springs driven by the
 * anchor's acceleration, the parts' bends about their pivots and the hat's lagging jiggle, against
 * hand-worked cases and the prototype's own formulas.
 */

const close = (a: Mat3, b: Mat3, digits = 12) => a.forEach((row, i) => row.forEach((v, j) => expect(v).toBeCloseTo(b[i]![j]!, digits)));
const RX = (a: number) => rotAxis([1, 0, 0], a), RZ = (a: number) => rotAxis([0, 0, 1], a);

/** Feeds a sway anchors along `x(t)` (seconds) in a fixed frame, every `dt` ms. */
function drive(sway: AccessorySway, at: (t: number) => Vec3, frames: number, dt = 16, frame: Mat3 = IDENTITY, quiet = false) {
  let pose = sway.pose;
  for (let f = 0; f < frames; f++) pose = sway.step(at((f * dt) / 1000), frame, dt, quiet);
  return pose;
}

describe('the sway', () => {
  it('is the prototype\'s numbers, a box unit being 1/100 of its unit', () => {
    expect(SWAY_SPRING).toEqual({ k: 160, c: 9 });
    expect(SWAY_GAIN * 100).toBeCloseTo(0.0035, 15);
    expect(SWAY_MAX).toBe(0.5);
    expect(SWAY_ANCHOR_UP).toBe(12);
    expect(SWAY_MIN_DT).toBe(8);
    expect([HAT_LAG, HAT_LAG_GAIN]).toEqual([0.07, 1.4]);
  });

  it('puts its anchor up the mount\'s axis and reads it in the mount\'s frame', () => {
    const q = [Math.cos(0.3), 0, 0, Math.sin(0.3)] as const; // 0.6 rad about z
    const mount = { p: [1, 40, -2] as const, q, s: [1.2, 0.9] as const };
    const carry = rotAxis([0, 1, 0], 0.4);
    const up = apply(RZ(0.6), [0, SWAY_ANCHOR_UP, 0]);
    const expected = apply(carry, [1 + up[0], 40 + up[1], -2 + up[2]]);
    swayAnchor(carry, mount).forEach((v, i) => expect(v).toBeCloseTo(expected[i]!, 12));
    close(swayFrame(carry, mount), mul(carry, RZ(0.6)));
  });

  it('stays at rest while the anchor is still or moves at a steady speed', () => {
    const s = new AccessorySway();
    expect(drive(s, () => [3, 50, 1], 60)).toEqual({ x: 0, z: 0 });
    // A steady speed from the first anchor: no acceleration (but the rounding's).
    const steady = drive(new AccessorySway(), (t) => [3 + 40 * t, 50 - 10 * t, 1], 60, 16);
    expect(Math.abs(steady.x) + Math.abs(steady.z)).toBeLessThan(1e-9);
  });

  it('settles on the steady acceleration times the gain: across it swings about z, front to back about x', () => {
    // x(t) = a t² / 2: the three-point difference is a exactly. a = 1000 box units/s² across: 0.035 rad.
    const across = drive(new AccessorySway(), (t) => [500 * t * t, 0, 0], 300);
    expect(across.z).toBeCloseTo(1000 * SWAY_GAIN, 6);
    expect(across.x).toBeCloseTo(0, 9);
    // Towards the viewer (+z) the top is left behind: it tips back, about −x.
    const front = drive(new AccessorySway(), (t) => [0, 0, 500 * t * t], 300);
    expect(front.x).toBeCloseTo(-1000 * SWAY_GAIN, 6);
    expect(front.z).toBeCloseTo(0, 9);
  });

  it('reads the acceleration in the accessory\'s own axes', () => {
    // The accessory turned a quarter about y: its x is the view's −z. An acceleration along view −z is
    // across it.
    const frame = rotAxis([0, 1, 0], Math.PI / 2);
    expect(apply(transpose(frame), [0, 0, -1])[0]).toBeCloseTo(1, 12);
    const s = drive(new AccessorySway(), (t) => [0, 0, -500 * t * t], 300, 16, frame);
    expect(s.z).toBeCloseTo(1000 * SWAY_GAIN, 6);
    expect(s.x).toBeCloseTo(0, 9);
  });

  it('holds its target within ±SWAY_MAX', () => {
    const s = drive(new AccessorySway(), (t) => [5e6 * t * t, 0, -5e6 * t * t], 400);
    expect(s.z).toBeCloseTo(SWAY_MAX, 6);
    expect(s.x).toBeCloseTo(SWAY_MAX, 6);
  });

  it('steps its springs as springStep does, z then x, once three anchors are in', () => {
    const s = new AccessorySway();
    const anchors: Vec3[] = [[0, 0, 0], [0.1, 0, 0.05], [0.5, 0, 0.1], [0.6, 0, 0.3]];
    const ref = { x: { x: 0, v: 0 }, z: { x: 0, v: 0 } };
    anchors.forEach((a, i) => {
      const dt = i === 3 ? 5 : 16; // a short frame: the step is SWAY_MIN_DT
      s.step(a, IDENTITY, dt);
      if (i < 2) { expect(s.pose).toEqual({ x: 0, z: 0 }); return; }
      const h = Math.max(dt, SWAY_MIN_DT) / 1000;
      const acc = [0, 1, 2].map((c) => (a[c]! - 2 * anchors[i - 1]![c]! + anchors[i - 2]![c]!) / (h * h));
      const clamp = (v: number) => Math.max(-SWAY_MAX, Math.min(SWAY_MAX, v));
      springStep(ref.z, clamp(acc[0]! * SWAY_GAIN), dt, SWAY_SPRING.k, SWAY_SPRING.c);
      springStep(ref.x, clamp(-acc[2]! * SWAY_GAIN), dt, SWAY_SPRING.k, SWAY_SPRING.c);
      expect(s.pose.z).toBeCloseTo(ref.z.x, 14);
      expect(s.pose.x).toBeCloseTo(ref.x.x, 14);
    });
  });

  it('rings out after a kick: under 1e-4 rad within two seconds, and exactly 0 in quiet mode', () => {
    // A push for 0.2 s, then the anchor stops dead (a still head: the same point every frame).
    const kick = (t: number): Vec3 => [t < 0.2 ? 2000 * t * t : 80, 0, 0];
    const loud = new AccessorySway(), quiet = new AccessorySway();
    let peak = 0;
    for (let f = 0; f < 40; f++) {
      peak = Math.max(peak, Math.abs(loud.step(kick(f * 0.016), IDENTITY, 16).z));
      quiet.step(kick(f * 0.016), IDENTITY, 16, true);
    }
    expect(peak).toBeGreaterThan(0.05);
    const still = kick(40 * 0.016);
    let landed = -1;
    for (let f = 0; f < 125; f++) {
      const steady = kick((40 + f) * 0.016);
      loud.step(steady, IDENTITY, 16);
      const q = quiet.step(steady, IDENTITY, 16, true);
      if (landed < 0 && q.x === 0 && q.z === 0) landed = f;
    }
    expect(still[0]).toBeGreaterThan(0);
    expect(Math.abs(loud.pose.z)).toBeLessThan(SWAY_LAND.x);
    expect(loud.pose.z).not.toBe(0);
    expect(landed).toBeGreaterThan(0);
    expect(quiet.pose).toEqual({ x: 0, z: 0 });
  });

  it('moves nothing on a frame of no time, and starts over on an anchor that is not a number', () => {
    const s = new AccessorySway();
    drive(s, (t) => [500 * t * t, 0, 0], 20);
    const before = s.pose;
    expect(s.step([1e3, 0, 0], IDENTITY, 0)).toEqual(before);
    expect(s.step([Number.NaN, 0, 0], IDENTITY, 16)).toEqual({ x: 0, z: 0 });
    expect(s.step([1, 2, 3], IDENTITY, 16)).toEqual({ x: 0, z: 0 });
    s.reset();
    expect(s.pose).toEqual({ x: 0, z: 0 });
  });
});

describe('the parts\' bends', () => {
  const sway = { x: 0.21, z: -0.33 };

  it('is the prototype\'s rotPart and pivot rule', () => {
    // The prototype: F = RX(x·flex) RZ(z·flex); with flex2, A = F F2 and b = F (pv − F2 pv); else b = pv − F pv.
    const part = { flex: 0.4, flex2: 1.3, pivot: [0, 18, 0] as const };
    const F = mul(RX(sway.x * 0.4), RZ(sway.z * 0.4)), F2 = mul(RX(sway.x * 1.3), RZ(sway.z * 1.3));
    const got = partFlex(sway, part);
    close(got.matrix, mul(F, F2));
    const pv: Vec3 = [0, 18, 0], r = apply(F2, pv), b = apply(F, [pv[0] - r[0], pv[1] - r[1], pv[2] - r[2]]);
    got.offset.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 12));
  });

  it('bends a part about its base, or about its pivot, which stays put', () => {
    const base = partFlex(sway, { flex: 0.35, flex2: 0, pivot: [0, 0, 0] });
    expect(base.offset).toEqual([0, 0, 0]);
    const about = partFlex(sway, { flex: 1, flex2: 0, pivot: [1.2, 7.6, 0] });
    const moved = apply(about.matrix, [1.2, 7.6, 0]).map((v, i) => v + about.offset[i]!);
    moved.forEach((v, i) => expect(v).toBeCloseTo([1.2, 7.6, 0][i]!, 12));
    // With a flex2, the pivot goes where the whole bend takes it: the tip swings about the moved pivot.
    const tip = partFlex(sway, { flex: 0.4, flex2: 1.3, pivot: [0, 18, 0] });
    const F = mul(RX(sway.x * 0.4), RZ(sway.z * 0.4));
    const pivotNow = apply(tip.matrix, [0, 18, 0]).map((v, i) => v + tip.offset[i]!);
    pivotNow.forEach((v, i) => expect(v).toBeCloseTo(apply(F, [0, 18, 0])[i]!, 12));
  });

  it('is a rotation: its normals need no other matrix', () => {
    const { matrix } = partFlex(sway, { flex: 0.6, flex2: 1, pivot: [3, 2, 1] });
    close(mul(matrix, transpose(matrix)), IDENTITY);
    const det = matrix[0][0] * (matrix[1][1] * matrix[2][2] - matrix[1][2] * matrix[2][1])
      - matrix[0][1] * (matrix[1][0] * matrix[2][2] - matrix[1][2] * matrix[2][0])
      + matrix[0][2] * (matrix[1][0] * matrix[2][1] - matrix[1][1] * matrix[2][0]);
    expect(det).toBeCloseTo(1, 12);
  });

  it('leaves a part with no flex, or no sway, as it is', () => {
    expect(partFlex(sway, { flex: 0, flex2: 1, pivot: [1, 2, 3] })).toBe(NO_FLEX);
    expect(partFlex({ x: 0, z: 0 }, { flex: 0.4, flex2: 1.3, pivot: [0, 18, 0] })).toBe(NO_FLEX);
  });
});

describe('the lagging hat', () => {
  it('reads the turn 0.07 back, never before its start, and stretches 1.4 times as far', () => {
    expect(hatLagProgress(0.5)).toBeCloseTo(0.43, 12);
    expect(hatLagProgress(0.03)).toBe(0);
    expect(hatStretch(1)).toBe(1);
    expect(hatStretch(1.1)).toBeCloseTo(1.14, 12);
    expect(hatStretch(0.95, 1.035)).toBeCloseTo(0.93 * 1.035, 12);
    expect(hatStretch(Number.NaN, 1.02)).toBeCloseTo(1.02, 12);
  });

  it('stretches the hat in its own frame, its place on the body\'s stretch', () => {
    const frame = rotAxis([0.6, 0.8, 0], 0.5), mount = { p: [2, 45, 3] as const, q: [Math.cos(0.1), Math.sin(0.1), 0, 0] as const, s: [1.1, 0.9] as const };
    const body = 1.12, own = 0.93;
    const e = accessoryMatrices(frame, body, mount, own);
    const placed = mul(frame, rotAxis([1, 0, 0], 0.2));
    close(e.matrix, mul(placed, [[1.1 / Math.sqrt(own), 0, 0], [0, 0.9 * own, 0], [0, 0, 1.1 / Math.sqrt(own)]]));
    // The normals' matrix is the inverse transpose.
    close(mul(e.matrix, transpose(e.normal)), IDENTITY);
    // The offset is the body's: S · frame · p.
    const plain = accessoryMatrices(frame, body, mount);
    expect(e.offset).toEqual(plain.offset);
    // Without its own (or a bad one) it is the body's stretch on screen, as before.
    expect(accessoryMatrices(frame, body, mount, null)).toEqual(plain);
    expect(accessoryMatrices(frame, body, mount, Number.NaN)).toEqual(plain);
    expect(accessoryMatrices(frame, body, mount, 0)).toEqual(plain);
  });
});
