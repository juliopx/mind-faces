import { describe, expect, it } from 'vitest';
import { AVATAR_SHAPES } from '../src/core/avatarShapes.js';
import { avatarView } from '../src/core/avatarFraming.js';
import { seededRandom } from '../src/core/random.js';
import { avatarShape } from '../src/avatar/shapes.js';
import { bytesFromBase64 } from '../src/avatar/meshCodec.js';
import { mountMatrix, unpackAccessoryMounts, type AccessoryBakeData } from '../src/avatar/accessoryCodec.js';
import { ACCESSORY as COPA } from '../src/avatar/accessories/copa.js';
import { ACCESSORY as CORONA } from '../src/avatar/accessories/corona.js';
import {
  RIDE_AT_REST, TRACK_STEPS, accessoryMatrices, accessoryMountAt, accessoryRide, blendAccessoryMounts, quaternionMatrix,
  rollTrackPhase, trackSamples, type AccessoryMountLike,
} from '../src/cube/accessoryMount.js';
import { CubeRoll, CubeSpin } from '../src/cube/cubeRoll.js';
import { IDENTITY, apply, mul, rotAxis, transpose, type Mat3, type Vec3 } from '../src/cube/cubeMatrix.js';
import { drawTurnVariation, rollEase, wobbleMatrix } from '../src/cube/cubeGeometry.js';

/*
 * Where a body accessory is each frame (cube/accessoryMount.ts): the mount it sits on (rest, or the roll
 * track blended at the roll's phase), the frame it rides and one exposure's matrices. Known answers: the
 * format's own placement rule, the tracks' ends at the rest mount, the inverse transpose, and a hat that
 * stays on the cube's top through every roll.
 */

const close = (a: number, b: number, eps = 1e-9): boolean => Math.abs(a - b) <= eps;
const matClose = (a: Mat3, b: Mat3, eps = 1e-9): boolean => a.every((row, i) => row.every((v, j) => close(v, b[i]![j]!, eps)));

function mountsOf(data: AccessoryBakeData): { rest: AccessoryMountLike[]; tracks: Record<'cubo' | 'cojin', AccessoryMountLike[]> } {
  if (data.placement !== 'mount') throw new Error('a mounted accessory');
  return {
    rest: unpackAccessoryMounts(bytesFromBase64(data.mounts)),
    tracks: { cubo: unpackAccessoryMounts(bytesFromBase64(data.tracks.cubo)), cojin: unpackAccessoryMounts(bytesFromBase64(data.tracks.cojin)) },
  };
}

describe('the view while a hat is worn', () => {
  it('makes room only for a head accessory, keeping the shape\'s own size otherwise', () => {
    expect(avatarView('cubo', { head: { id: 'copa' } })).toEqual({ zoom: 1, drop: 2 });
    for (const worn of [null, undefined, {}, { neck: { id: 'bufanda' as const } }, { eyes: { id: 'gafas' as const } }]) {
      expect(avatarView('cubo', worn)).toEqual({ zoom: 1, drop: 0 });
      expect(avatarView('bola', worn)).toEqual(avatarView('bola'));
    }
    expect(avatarView('bola', { head: { id: 'copa' } }, false)).toEqual(avatarView('bola'));
    // over a scarf the hat's room is a little smaller (the tails hang under the body); over a bow tie it is the hat's own
    expect(avatarView('cubo', { head: { id: 'copa' }, neck: { id: 'bufanda' } })).toEqual({ zoom: 0.983, drop: 1.16 });
    expect(avatarView('cubo', { head: { id: 'copa' }, neck: { id: 'pajarita' } })).toEqual({ zoom: 1, drop: 2 });
  });
});

describe('the track samples', () => {
  it('picks the two samples around the phase and how far between', () => {
    expect(trackSamples({ axis: 0, at: 0 })).toEqual({ a: 0, b: 1, t: 0 });
    expect(trackSamples({ axis: 1, at: 2.25 })).toEqual({ a: 11, b: 12, t: 0.25 });
    const end = trackSamples({ axis: 2, at: TRACK_STEPS - 1e-9 });
    expect(end.a).toBe(2 * (TRACK_STEPS + 1) + TRACK_STEPS - 1);
    expect(end.b).toBe(2 * (TRACK_STEPS + 1) + TRACK_STEPS);
    expect(end.t).toBeCloseTo(1, 6);
  });

  it('keeps the rest mount without a track or tracks', () => {
    const { rest, tracks } = mountsOf(COPA);
    expect(accessoryMountAt(rest[0]!, tracks.cubo, null)).toBe(rest[0]);
    expect(accessoryMountAt(rest[1]!, null, { axis: 0, at: 3.5 })).toBe(rest[1]);
  });

  it('is the sample itself at a whole step, and the rest mount at both ends of every track', () => {
    const { rest, tracks } = mountsOf(COPA);
    const at = accessoryMountAt(rest[0]!, tracks.cubo, { axis: 1, at: 3 });
    expect(at.p).toEqual(tracks.cubo[1 * 9 + 3]!.p);
    for (const axis of [0, 1, 2] as const) {
      const start = accessoryMountAt(rest[0]!, tracks.cubo, { axis, at: 0 });
      const end = accessoryMountAt(rest[0]!, tracks.cubo, { axis, at: TRACK_STEPS - 1e-12 });
      for (const m of [start, end]) {
        for (let i = 0; i < 3; i++) expect(m.p[i]).toBeCloseTo(rest[0]!.p[i]!, 6);
        expect(matClose(quaternionMatrix(m.q), mountMatrix(rest[0]!), 1e-6)).toBe(true);
      }
    }
  });
});

describe('blending two mounts', () => {
  const a: AccessoryMountLike = { p: [1, 2, 3], q: [1, 0, 0, 0], s: [1, 1] };
  const half = Math.SQRT1_2;
  const b: AccessoryMountLike = { p: [3, 2, 1], q: [half, 0, half, 0], s: [2, 0.5] };

  it('is a at 0 and b at 1, the point and scale straight between', () => {
    expect(blendAccessoryMounts(a, b, 0)).toEqual({ p: [1, 2, 3], q: [1, 0, 0, 0], s: [1, 1] });
    const one = blendAccessoryMounts(a, b, 1);
    expect(one.p).toEqual([3, 2, 1]);
    one.q.forEach((v, i) => expect(v).toBeCloseTo(b.q[i]!, 12));
    const mid = blendAccessoryMounts(a, b, 0.5);
    expect(mid.p).toEqual([2, 2, 2]);
    expect(mid.s).toEqual([1.5, 0.75]);
  });

  it('keeps the quaternion unit and turns the shorter way (the bake check\'s nlerp)', () => {
    const flipped: AccessoryMountLike = { ...b, q: [-half, 0, -half, 0] };
    for (const t of [0.1, 0.5, 0.9]) {
      const m = blendAccessoryMounts(a, flipped, t), n = blendAccessoryMounts(a, b, t);
      expect(Math.hypot(...m.q)).toBeCloseTo(1, 12);
      // −q is the same rotation: the blend must be the same rotation either way.
      expect(matClose(quaternionMatrix(m.q), quaternionMatrix(n.q), 1e-12)).toBe(true);
    }
    // Halfway along 90° about y is 45° about y.
    expect(matClose(quaternionMatrix(blendAccessoryMounts(a, b, 0.5).q), rotAxis([0, 1, 0], Math.PI / 4), 1e-12)).toBe(true);
  });
});

describe('one exposure\'s matrices', () => {
  const mount: AccessoryMountLike = { p: [3, 21, 6], q: [0.9, 0.1, -0.3, 0.2].map((v, _, q) => v / Math.hypot(...q)) as [number, number, number, number], s: [1.2, 0.8] };

  it('places a point as the format says at rest: p + R · (sx qx, sy qy, sx qz)', () => {
    const { matrix, offset } = accessoryMatrices(IDENTITY, 1, mount);
    const R = mountMatrix(mount);
    for (const q of [[1, 0, 0], [0, 1, 0], [0.3, -2, 5]] as Vec3[]) {
      const got = apply(matrix, q).map((v, i) => v + offset[i]!);
      const want = apply(R, [q[0] * 1.2, q[1] * 0.8, q[2] * 1.2]).map((v, i) => v + mount.p[i]!);
      got.forEach((v, i) => expect(v).toBeCloseTo(want[i]!, 12));
    }
  });

  it('rides the frame and the stretch as the body does, the normals the inverse transpose', () => {
    const frame = mul(rotAxis([0, 1, 0], 0.7), rotAxis([1, 0, 0], -0.3)), height = 1.12;
    const { matrix, normal, offset } = accessoryMatrices(frame, height, mount);
    // The mount's point goes where the body's own frame takes it: S · frame · p.
    const S: Mat3 = [[1 / Math.sqrt(height), 0, 0], [0, height, 0], [0, 0, 1 / Math.sqrt(height)]];
    apply(mul(S, frame), [...mount.p] as unknown as Vec3).forEach((v, i) => expect(offset[i]).toBeCloseTo(v, 12));
    // N · Mᵀ = I.
    expect(matClose(mul(normal, transpose(matrix)), IDENTITY, 1e-12)).toBe(true);
    // The stretch keeps the volume: det M = sx² · sy.
    const det = (m: Mat3): number => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
      + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    expect(det(matrix)).toBeCloseTo(1.2 * 1.2 * 0.8, 12);
  });

  it('draws a mesh built in place (the scarf) with the frame and stretch alone; a bad height or scale is 1', () => {
    const frame = rotAxis([0, 0, 1], 0.4);
    expect(accessoryMatrices(frame, 1, null)).toEqual({ matrix: mul([[1, 0, 0], [0, 1, 0], [0, 0, 1]], frame), normal: mul(IDENTITY, frame), offset: [0, 0, 0] });
    for (const bad of [0, -1, Number.NaN, Infinity]) expect(accessoryMatrices(frame, bad, null).matrix).toEqual(accessoryMatrices(frame, 1, null).matrix);
    const flat = accessoryMatrices(IDENTITY, 1, { ...mount, s: [0, -2] });
    expect(flat.matrix).toEqual(accessoryMatrices(IDENTITY, 1, { ...mount, s: [1, 1] }).matrix);
  });
});

describe('the ride', () => {
  const cube = avatarShape('cubo'), bola = avatarShape('bola');

  it('is nothing at rest and at both ends of a turn', () => {
    expect(RIDE_AT_REST.ride).toBe(IDENTITY);
    const variation = drawTurnVariation(seededRandom(7));
    for (const kind of ['roll', 'spin', 'hop'] as const) {
      const turn = { kind, axis: [0, 1, 0] as Vec3, angle: kind === 'spin' ? 2 * Math.PI : kind === 'roll' ? Math.PI / 2 : 0, variation };
      for (const p of [0, 1]) expect(matClose(accessoryRide(turn, cube.rest, cube.rest, p).ride, IDENTITY, 1e-12)).toBe(true);
    }
  });

  it('keeps an accessory where it sits on a spinning body: the body seen from the ride is its rest pose', () => {
    const variation = drawTurnVariation(seededRandom(11));
    const turn = { kind: 'spin' as const, axis: [0.3, 0.9, 0.3].map((v) => v / Math.hypot(0.3, 0.9, 0.3)) as unknown as Vec3, angle: -2 * Math.PI, variation };
    for (const p of [0.1, 0.37, 0.5, 0.81]) {
      const body = mul(wobbleMatrix(variation, p), mul(rotAxis(turn.axis, turn.angle * rollEase(p)), bola.rest));
      const { ride, track } = accessoryRide(turn, bola.rest, bola.rest, p);
      expect(track).toBeNull();
      expect(matClose(mul(transpose(ride), body), bola.rest, 1e-12)).toBe(true);
    }
  });

  it('rides the wobble alone on a hop', () => {
    const variation = drawTurnVariation(seededRandom(3), true);
    const { ride, track } = accessoryRide({ kind: 'hop', axis: [1, 0, 0], angle: 0, variation }, bola.rest, bola.rest, 0.4);
    expect(track).toBeNull();
    expect(matClose(ride, wobbleMatrix(variation, 0.4), 0)).toBe(true);
  });

  it('puts a roll on the track of the rest axis it turns about, whatever the base', () => {
    const variation = drawTurnVariation(seededRandom(5));
    // A base a quarter turn on from rest: the roll's own x axis is then another axis of the rest frame.
    const base = mul(cube.rest, rotAxis([0, 0, 1], Math.PI / 2));
    const turn = { kind: 'roll' as const, axis: [1, 0, 0] as Vec3, angle: Math.PI / 2, variation };
    const { ride, track } = accessoryRide(turn, base, cube.rest, 0.5);
    expect(matClose(ride, wobbleMatrix(variation, 0.5), 0)).toBe(true);
    expect(track).toEqual({ axis: rollTrackPhase(cube.rest, base, turn.axis, turn.angle, rollEase(0.5), 0.5).axis, at: expect.any(Number) });
    expect(track!.axis).toBe(1);
    expect(track!.at).toBeCloseTo(4, 9);
  });

  it('keeps the top hat on the cube\'s top through every roll: its seat stays on the turning body', () => {
    const { rest, tracks } = mountsOf(COPA);
    const sdf = cube.sdf, restMount = rest[AVATAR_SHAPES.indexOf('cubo')]!;
    let worst = 0;
    for (const axis of [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec3[]) {
      for (const angle of [Math.PI / 2, -Math.PI / 2, Math.PI, -Math.PI]) {
        for (let i = 0; i <= 32; i++) {
          const p = i / 32, turn = { kind: 'roll' as const, axis, angle, variation: drawTurnVariation(seededRandom(1)) };
          const { track } = accessoryRide(turn, cube.rest, cube.rest, p);
          const m = accessoryMountAt(restMount, tracks.cubo, track);
          // In the ride's frame the body is base · R(axis, angle · ease): the seat's point, back in the
          // body's own frame, is on its surface (sunk by less than the hat's sink plus its lift).
          const body = mul(cube.rest, rotAxis(axis, angle * rollEase(p)));
          const own = apply(transpose(body), [m.p[0], m.p[1], m.p[2]]);
          worst = Math.max(worst, Math.abs(sdf(own[0], own[1], own[2])));
        }
      }
    }
    expect(worst).toBeLessThan(2.5);
  });

  it('turns a crown with the cube smoothly: no jump in its seat between two moments of a roll', () => {
    const { rest, tracks } = mountsOf(CORONA);
    const restMount = rest[0]!;
    for (const axis of [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec3[]) {
      for (const angle of [Math.PI / 2, -Math.PI]) {
        let last: AccessoryMountLike | null = null;
        for (let i = 0; i <= 128; i++) {
          const p = i / 128, turn = { kind: 'roll' as const, axis, angle, variation: drawTurnVariation(seededRandom(2)) };
          const m = accessoryMountAt(restMount, tracks.cubo, accessoryRide(turn, cube.rest, cube.rest, p).track);
          if (last) {
            const up = apply(quaternionMatrix(m.q), [0, 1, 0]), was = apply(quaternionMatrix(last.q), [0, 1, 0]);
            expect(Math.acos(Math.min(1, up[0] * was[0] + up[1] * was[1] + up[2] * was[2])) * 180 / Math.PI).toBeLessThan(6);
            expect(Math.hypot(m.p[0] - last.p[0], m.p[1] - last.p[1], m.p[2] - last.p[2])).toBeLessThan(2);
          }
          last = m;
        }
      }
    }
  });
});

describe('the roll and the spin hand the ride to the renderer', () => {
  it('a cube\'s roll: the frame and the blur\'s samples carry the ride, the rest frame none', () => {
    const roll = new CubeRoll({ state: 'idle', glyph: '•ᴗ•', random: seededRandom(42) });
    expect(roll.step(16).ride).toBe(RIDE_AT_REST);
    roll.setTarget('listening', '•ᴗ•');
    let frame = roll.step(16);
    let tracked = 0;
    while (frame.progress !== null) {
      expect(frame.ride.track).not.toBeNull();
      const sampled = roll.sample(frame.progress)!;
      expect(sampled.ride.track!.axis).toBe(frame.ride.track!.axis);
      expect(sampled.ride.track!.at).toBeCloseTo(frame.ride.track!.at, 12);
      tracked++;
      frame = roll.step(16);
    }
    expect(tracked).toBeGreaterThan(20);
    expect(frame.ride).toBe(RIDE_AT_REST);
  });

  it('the thinking spin multiplies on the left: the hat sees the body\'s orientation it saw at rest', () => {
    const spin = new CubeSpin();
    spin.set(true);
    const s = spin.step(1234);
    const cube = avatarShape('cubo');
    // body = spin · rest, accessory frame = spin · ride (ride = I at rest): body relative to it is rest.
    expect(matClose(mul(transpose(mul(s.matrix, RIDE_AT_REST.ride)), mul(s.matrix, cube.rest)), cube.rest, 1e-12)).toBe(true);
  });
});
