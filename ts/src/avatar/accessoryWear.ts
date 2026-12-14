import type { AvatarAccessoryId } from '../core/avatarAccessories.js';
import { AVATAR_SHAPES, type AvatarShapeId } from '../core/avatarShapes.js';
import { REST, apply, mul, rotAxis, type Mat3, type Vec3 } from '../cube/cubeMatrix.js';

/*
 * How each body wears the body accessories (docs/design.md, "Body accessories: baked anchors and
 * tracks"): where "up" is for a hat on it, and the few shapes that need more. Ported number for number
 * from the approved accessories prototype (not in this repository: the `sh.up` lines under `SHAPES`,
 * `anchorZ` and `settle`). The accessory bake (`tools/accessory-bake.ts`) seats every accessory on every
 * body with this table and the bodies' distance functions; nothing here runs at draw time but the roll
 * tracks' convention (`rollTrackPhase`), which the renderer and the bake share.
 *
 * Spaces: view space at rest, box units, y up, z towards the viewer (`shapes.ts`).
 */

/** The body accessories, in `AVATAR_ACCESSORIES` order: the ones the bake seats on a body. */
export const BODY_ACCESSORIES = ['copa', 'gorro', 'boina', 'corona', 'lazo', 'brote', 'pajarita', 'bufanda'] as const satisfies readonly AvatarAccessoryId[];
export type BodyAccessoryId = (typeof BODY_ACCESSORIES)[number];

/** A placement the bow may take instead of its own (its angle from up towards the wearer's right, its
 *  lean towards the viewer, both radians). The bake tries them in order when the bow's own placement
 *  faces the viewer flat-on, and keeps the first that passes every check. */
export interface BowPlacement {
  readonly name: string;
  readonly ang: number;
  readonly front: number;
}

export interface AccessoryWear {
  /** Where up is for a hat (unit, view space at rest): the axis it is lowered along. */
  readonly up: Vec3;
  /** Head accessories aim from this depth (box units) instead of the body's centre: the pyramid's top is
   *  its front ridge, well in front of its centre. */
  readonly anchorZ?: number;
  /** How much of a hat's own settle (tilting to follow the surface under its rim) this body allows. */
  readonly settle?: number;
  /** Where the bow goes instead when its own placement faces the viewer flat-on. */
  readonly bow?: readonly BowPlacement[];
}

const deg = (d: number): number => d * Math.PI / 180;
const norm = (v: Vec3): Vec3 => { const n = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / n, v[1] / n, v[2] / n]; };
const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const Y: Vec3 = [0, 1, 0];

/** Most bodies wear a hat straight up, leant this far towards the viewer so its top shows a little. */
export const ACCESSORY_LEAN_DEG = 8;
const FORWARD: Vec3 = norm([0, Math.cos(deg(ACCESSORY_LEAN_DEG)), Math.sin(deg(ACCESSORY_LEAN_DEG))]);

/** The cube is seen from above: its hat leans three quarters of the way to its own top face. */
export const CUBE_UP_LERP = 0.75;
/** The drop wears its hat on its leaning point, a little towards the viewer. */
export const GOTA_UP_FORWARD = 0.14;

const COJIN_REST: Mat3 = mul(rotAxis([0, 0, 1], deg(-5)), mul(rotAxis([1, 0, 0], deg(13)), rotAxis(Y, deg(-19))));
const GOTA_REST: Mat3 = rotAxis([0, 0, 1], deg(-17));

/** Per shape. The rest poses repeated here are `shapes.ts`'s (a test holds them equal). */
export const ACCESSORY_WEAR: Readonly<Record<AvatarShapeId, AccessoryWear>> = {
  ...(Object.fromEntries(AVATAR_SHAPES.map((id) => [id, { up: FORWARD }])) as Record<AvatarShapeId, AccessoryWear>),
  // The cube's up leans to the viewer, so the bow's own place lands on its front faces, over the left eye:
  // it sits further back on the top face.
  cubo: { up: norm(lerp(Y, apply(REST, Y), CUBE_UP_LERP)), bow: [{ name: 'top', ang: deg(27), front: deg(8) }] },
  // The cushion is seen from above: its hat sits on its own top face and leans with it.
  cojin: { up: apply(COJIN_REST, Y) },
  gota: { up: (() => { const u = apply(GOTA_REST, Y); return norm([u[0], u[1], u[2] + GOTA_UP_FORWARD]); })() },
  // The pyramid shows its square base: its top is the front ridge. Its flat base faces the viewer, so the
  // bow moves off it: onto the upper side ridge, or else up near the top.
  piramide: {
    up: FORWARD, anchorZ: 11, settle: 0.25,
    bow: [
      { name: 'side ridge', ang: deg(40), front: deg(-10) },
      { name: 'top ridge', ang: deg(8), front: deg(-20) },
    ],
  },
};

// ── The eyes (the eye-clearance check) ─────────────────────────────────────────────────────────

/**
 * Where the eyes are, in face units (the face is 100 across, y down): `FACE_LAYOUT`'s eyes (a test holds
 * them equal), each in a square of half side `half`: the eye proper (the ring eyes reach 11 eye units
 * with their stroke) at `FACE_LAYOUT.eyeScale`, without the brows and the tears. A body accessory's
 * outline must stay out of both squares wherever the viewer can see it: the face is drawn over the body
 * and its accessories, so a hat brim behind an eye would show through it.
 */
export const ACCESSORY_EYE_BOX = { eyeX: 24, eyeY: -12, half: 11 * 1.08 } as const;

/** Box units per face unit at face scale 1 (`FACE_WIDTH` / 100). */
export const BOX_PER_FACE_UNIT = 0.693;

// ── The roll tracks ────────────────────────────────────────────────────────────────────────────

/** The bodies that roll (their turn set is `roll`) and so have tracks. */
export const TRACK_SHAPES = ['cubo', 'cojin'] as const satisfies readonly AvatarShapeId[];
export type TrackShapeId = (typeof TRACK_SHAPES)[number];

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
