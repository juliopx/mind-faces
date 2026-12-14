import { rollEase, wobbleMatrix, type TurnVariation } from './cubeGeometry.js';
import { IDENTITY, apply, mul, rotAxis, type Mat3, type Vec3 } from './cubeMatrix.js';

/*
 * Where a body accessory is each frame (docs/design.md, "Body accessories: drawn"): the baked mount it
 * sits on (its body's rest mount, or the roll track blended at the roll's progress), the frame it rides
 * (the turn's wobble, a spin's turn, the thinking spin) and the matrices one exposure draws it with.
 * Pure: no DOM, no random numbers. The C engine's port is c/src/mc_accessory.c (mc_acc_*), and the
 * motion parity table replays both (ts/c/parity.ts, `ride` and `mount` rows).
 *
 * The bake (tools/accessory-bake.ts) seats each accessory on each body at rest and, for the bodies
 * that roll, along a track per axis of the body's rest frame (`rollTrackPhase`). Its mounts are in view
 * space at rest, box units: a point q of the accessory sits at p + R(q) · (sx qx, sy qy, sx qz).
 *
 * The frames, as the body's (avatarShading.ts `bodyMatrices`): the body is drawn with
 * S · head · spin · orientation, where the orientation is wobble · base · R(axis, angle · ease) for a
 * roll, wobble · R(axis, angle · ease) · base for a spin and wobble · base for a hop. An accessory is drawn
 * with S · head · spin · ride · mount: the ride is wobble · tip for a roll (the track re-seats it on the
 * turning body), wobble · R(axis, angle · ease) for a spin and the wobble for a hop, so it rides every
 * turn, hop, thinking spin and jiggle (S, on screen after the head) with the body.
 */

/** A track's samples per quarter turn: sample k is the mount on the body turned k/8 of a quarter. */
export const TRACK_STEPS = 8;

/**
 * Through a roll, the body accessories' frame tips with the body by this share of the turn's angle times
 * sin(πq), on top of the wobble. The prototype's `Vacc` tipped them 0.16; that swung a hat on the cube up to
 * 29° about the roll's axis, across the eyes (its top hat needed 32 box units of lift to clear them, a
 * quarter of that tip still 6). At 0 the accessories ride the wobble only and the track re-seats them on
 * the turning body, so a hat stays on its top and follows its slope (`seatHat`'s settle).
 */
export const ACCESSORY_ROLL_TIP = 0;

/** Where a roll is on its body's tracks: the track (an axis of the rest frame) and the position on it,
 *  0 ≤ at < TRACK_STEPS. */
export interface AccessoryTrackPhase {
  readonly axis: 0 | 1 | 2;
  readonly at: number;
}

/**
 * Where a roll is on its track. A roll turns the body `angle` (±π/2 or ±π) about its own `axis` (a unit
 * axis of its frame) from `base` (its rest pose times a symmetry of the body, `snapToRest`), eased:
 * `base · R(axis, angle · ease)`. The accessories ride the frame `wobble · tip`, with
 * tip = R(base · axis, ROLL_TIP · angle · sin(πq)), and in that frame the body is
 * `rest · R(e_j, ψ) · (a symmetry)` with e_j the rest frame's axis the roll's axis lands on. The body
 * repeats every quarter turn about e_j (the cube's and the cushion's symmetry), so one track per axis,
 * sampled over a quarter, serves every roll about it: ψ is taken modulo π/2 and the sample is ψ / (π/16).
 * Returns the track (`axis`: 0, 1, 2), the position on it (`at`, 0 ≤ at < TRACK_STEPS) and the tip.
 */
export function rollTrackPhase(rest: Mat3, base: Mat3, axis: Vec3, angle: number, ease: number, q: number): { axis: 0 | 1 | 2; at: number; tip: Mat3 } {
  // The axis in the rest frame: base = rest · Q, so it is Q · axis = ±e_j.
  const restT: Mat3 = [[rest[0][0], rest[1][0], rest[2][0]], [rest[0][1], rest[1][1], rest[2][1]], [rest[0][2], rest[1][2], rest[2][2]]];
  const inRest = apply(mul(restT, base), axis);
  let j: 0 | 1 | 2 = 0;
  for (const k of [1, 2] as const) if (Math.abs(inRest[k]) > Math.abs(inRest[j])) j = k;
  const sign = inRest[j] < 0 ? -1 : 1;
  const tipAngle = ACCESSORY_ROLL_TIP * angle * Math.sin(Math.PI * q);
  const psi = sign * (angle * ease - tipAngle);
  const quarter = Math.PI / 2;
  const wrapped = ((psi % quarter) + quarter) % quarter;
  const at = Math.min(TRACK_STEPS - 1e-9, wrapped / quarter * TRACK_STEPS);
  return { axis: j, at, tip: rotAxis(apply(base, axis), tipAngle) };
}

/** What the body accessories ride at a moment of a turn: the frame (on the right of the head and the
 *  thinking spin) and, for a roll, where it is on the body's tracks. */
export interface AccessoryRide {
  readonly ride: Mat3;
  readonly track: AccessoryTrackPhase | null;
}

export const RIDE_AT_REST: AccessoryRide = { ride: IDENTITY, track: null };

/** The turn a ride is worked out from (`cubeRoll.ts` Turn has these). */
export interface RiddenTurn {
  readonly kind: 'roll' | 'spin' | 'hop';
  readonly axis: Vec3;
  readonly angle: number;
  readonly variation: TurnVariation;
}

/** The ride at progress p of a turn from `base`, on a body whose rest pose is `rest`. */
export function accessoryRide(turn: RiddenTurn, base: Mat3, rest: Mat3, p: number): AccessoryRide {
  const wobble = wobbleMatrix(turn.variation, p);
  if (turn.kind === 'roll') {
    const { axis, at, tip } = rollTrackPhase(rest, base, turn.axis, turn.angle, rollEase(p), p);
    return { ride: ACCESSORY_ROLL_TIP === 0 ? wobble : mul(wobble, tip), track: { axis, at } };
  }
  if (turn.kind === 'spin') return { ride: mul(wobble, rotAxis(turn.axis, turn.angle * rollEase(p))), track: null };
  return { ride: wobble, track: null };
}

// ── Mounts ─────────────────────────────────────────────────────────────────────────────────────

/** A mount (`avatar/accessoryCodec.ts` AccessoryMount): the point (box units), the rotation as a unit
 *  quaternion w, x, y, z, and the scale across (x, z) and up (y). */
export interface AccessoryMountLike {
  readonly p: readonly [number, number, number];
  readonly q: readonly [number, number, number, number];
  readonly s: readonly [number, number];
}

/** The two samples of a body's tracks a phase lies between and how far: index i is track sample
 *  [axis][k] at axis · (TRACK_STEPS + 1) + k. */
export function trackSamples(track: AccessoryTrackPhase): { a: number; b: number; t: number } {
  const k = Math.min(TRACK_STEPS - 1, Math.max(0, Math.floor(track.at)));
  const a = track.axis * (TRACK_STEPS + 1) + k;
  return { a, b: a + 1, t: Math.min(1, Math.max(0, track.at - k)) };
}

/** A mount between two track samples, as the bake checks it (`blendMount`): the point and the scale
 *  straight, the rotation along the shorter way (a normalised linear blend of the quaternions). */
export function blendAccessoryMounts(a: AccessoryMountLike, b: AccessoryMountLike, t: number): AccessoryMountLike {
  const dot = a.q[0] * b.q[0] + a.q[1] * b.q[1] + a.q[2] * b.q[2] + a.q[3] * b.q[3];
  const sign = dot < 0 ? -1 : 1;
  const q = a.q.map((v, i) => v + (sign * b.q[i]! - v) * t);
  const n = Math.hypot(q[0]!, q[1]!, q[2]!, q[3]!) || 1;
  return {
    p: [a.p[0] + (b.p[0] - a.p[0]) * t, a.p[1] + (b.p[1] - a.p[1]) * t, a.p[2] + (b.p[2] - a.p[2]) * t],
    q: [q[0]! / n, q[1]! / n, q[2]! / n, q[3]! / n],
    s: [a.s[0] + (b.s[0] - a.s[0]) * t, a.s[1] + (b.s[1] - a.s[1]) * t],
  };
}

/** The mount now: the rest mount, or the tracks (3 × (TRACK_STEPS + 1) samples, [axis][k]) blended at
 *  the roll's phase. A body without tracks keeps its rest mount whatever the phase. */
export function accessoryMountAt(
  rest: AccessoryMountLike, tracks: readonly AccessoryMountLike[] | null, track: AccessoryTrackPhase | null,
): AccessoryMountLike {
  if (!track || !tracks) return rest;
  const { a, b, t } = trackSamples(track);
  return blendAccessoryMounts(tracks[a]!, tracks[b]!, t);
}

/** A unit quaternion's rotation matrix (row-major, applied to column vectors). */
export function quaternionMatrix(q: readonly [number, number, number, number]): Mat3 {
  const [w, x, y, z] = q;
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
    [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
  ];
}

// ── One exposure ───────────────────────────────────────────────────────────────────────────────

/** How one exposure draws an accessory: a point q of its mesh lands at matrix · q + offset (box units),
 *  its normal n at normal · n (to be normalised). */
export interface AccessoryExposure {
  readonly matrix: Mat3;
  readonly normal: Mat3;
  readonly offset: Vec3;
}

const diag = (x: number, y: number, z: number): Mat3 => [[x, 0, 0], [0, y, 0], [0, 0, z]];

/**
 * An accessory's matrices for one exposure. `frame` is head · spin · ride (a rotation), `height` the
 * body's stretch (its height scale; the width 1/√ of it, as `bodyMatrices`: on screen, after the head),
 * `mount` where it sits (null: a mesh built in place, view space at rest, as the scarf). The matrix is
 * S · frame · R · diag(sx, sy, sx), its normals' (M⁻¹)ᵀ = S⁻¹ · frame · R · diag(1/sx, 1/sy, 1/sx), the
 * offset S · frame · p. A height of 0 or less (or not a number) is 1; so is a scale that is not positive.
 *
 * `own` (a mounted head accessory, accessoryMotion.ts `hatStretch`): the accessory stretches by its own
 * height scale in its own frame instead of the body's on screen, while its place still rides the body's:
 * the matrix frame · R · diag(sx, sy, sx) · L, L = diag(1/√own, own, 1/√own), its normals' frame · R ·
 * diag(1/sx, 1/sy, 1/sx) · L⁻¹, the offset S · frame · p. Null, 0 or less, or not a number: none.
 */
export function accessoryMatrices(frame: Mat3, height: number, mount: AccessoryMountLike | null, own: number | null = null): AccessoryExposure {
  const h = height > 0 && Number.isFinite(height) ? height : 1;
  const w = 1 / Math.sqrt(h);
  const S = diag(w, h, w), Si = diag(1 / w, 1 / h, 1 / w);
  if (!mount) return { matrix: mul(S, frame), normal: mul(Si, frame), offset: [0, 0, 0] };
  const sx = mount.s[0] > 0 ? mount.s[0] : 1, sy = mount.s[1] > 0 ? mount.s[1] : 1;
  const placed = mul(frame, quaternionMatrix(mount.q));
  const offset = apply(mul(S, frame), [mount.p[0], mount.p[1], mount.p[2]]);
  if (own !== null && own > 0 && Number.isFinite(own)) {
    const lw = 1 / Math.sqrt(own);
    return {
      matrix: mul(placed, diag(sx * lw, sy * own, sx * lw)),
      normal: mul(placed, diag(1 / (sx * lw), 1 / (sy * own), 1 / (sx * lw))),
      offset,
    };
  }
  return {
    matrix: mul(mul(S, placed), diag(sx, sy, sx)),
    normal: mul(mul(Si, placed), diag(1 / sx, 1 / sy, 1 / sx)),
    offset,
  };
}
