import { springStep } from './accessoryFace.js';
import { quaternionMatrix, type AccessoryMountLike } from './accessoryMount.js';
import { IDENTITY, apply, mul, rotAxis, transpose, type Mat3, type Vec3 } from './cubeMatrix.js';

/*
 * The body accessories' secondary motion (docs/design.md, "Motion": "Secondary motion"), ported from the
 * accessories prototype's `Avatar.step` and its parts' `flex`, `flex2` and `pivot`:
 *
 * - **The sway.** A point up the head accessory's axis (its anchor) is followed frame to frame; its
 *   acceleration (a three-point difference over the last two frames' dts), turned into the accessory's own frame,
 *   is the target of two springs: across (about its z axis) and front to back (about its x axis). A
 *   turn, a hop, the thinking spin or a quick move of the head swings it, and the springs ring it out.
 * - **The flex.** Each part takes a share of the sway (`flex`): the whole accessory bends about its base,
 *   and a part with a `flex2` (the pompom, the beret's stalk, the sprout's leaves) bends again about its
 *   own `pivot`, so the tip swings more than the root. The bow tie takes a little of the hat's sway.
 * - **The lag.** The head accessory answers the body's jiggle a beat late and a little more: its own
 *   stretch, in its own frame, is the turn's at progress − HAT_LAG, its change × HAT_LAG_GAIN, while its
 *   place rides the body's stretch now. A turn that lands (or is cut short) leaves the lag it had, which
 *   eases out over HAT_LAG of the turn's length (`hatLagLeft`) instead of snapping.
 *
 * Pure: no DOM, no random numbers. The C engine's port is c/src/mc_accessory.c (mc_acc_sway_*,
 * mc_acc_part_flex, mc_acc_hat_stretch), replayed by the motion parity table (ts/c/parity.ts, `sway`
 * and `flex` rows). Units: box units, ms, radians.
 */

/** The sway's springs (the prototype's 160, 9: a lighter, livelier ring than the face accessories'). */
export const SWAY_SPRING = { k: 160, c: 9 } as const;
/** Radians of sway per box unit/s² of the anchor's acceleration (the prototype's 0.0035 per its own unit,
 *  which is 100 box units). */
export const SWAY_GAIN = 3.5e-5;
/** The sway's target is held within ± this (rad). */
export const SWAY_MAX = 0.5;
/** The anchor: this far up the head accessory's own axis from its mount point (box units, unscaled). */
export const SWAY_ANCHOR_UP = 12;
/** Each of the acceleration's two steps is its frame's dt, at least this (ms): a burst of short frames
 *  does not blow it up. */
export const SWAY_MIN_DT = 8;
/** Quiet mode (the C engine's mind_cubo_anim_set_quiet): a sway spring this close to its target (rad),
 *  and this slow (rad/s), lands on it, so a still dressed face's frames repeat. */
export const SWAY_LAND = { x: 1e-4, v: 1e-3 } as const;
/** The head accessory's stretch is the turn's this far back in its progress (0-1), its change × HAT_LAG_GAIN. */
export const HAT_LAG = 0.07;
export const HAT_LAG_GAIN = 1.4;

/** The sway now: about the accessory's x axis (front to back) and its z axis (across), rad. */
export interface AccessorySwayPose {
  readonly x: number;
  readonly z: number;
}

export const NO_SWAY: AccessorySwayPose = Object.freeze({ x: 0, z: 0 });

interface Spring { x: number; v: number }

/** A point `SWAY_ANCHOR_UP` up a mounted accessory's axis, where `carry` (head · spin · ride) puts it:
 *  carry · (p + R(q) · (0, SWAY_ANCHOR_UP, 0)). The body's stretch is left out, as in the prototype. */
export function swayAnchor(carry: Mat3, mount: AccessoryMountLike): Vec3 {
  const up = apply(quaternionMatrix(mount.q), [0, SWAY_ANCHOR_UP, 0]);
  return apply(carry, [mount.p[0] + up[0], mount.p[1] + up[1], mount.p[2] + up[2]]);
}

/** The frame the anchor's acceleration is read in: carry · R(q), the accessory's own axes in view space. */
export function swayFrame(carry: Mat3, mount: AccessoryMountLike): Mat3 {
  return mul(carry, quaternionMatrix(mount.q));
}

/** Held within ±SWAY_MAX, and +0 for −0 (a still anchor's target is the same bits every frame). */
const clampSway = (v: number): number => Math.max(-SWAY_MAX, Math.min(SWAY_MAX, v)) + 0;

/**
 * The head accessory's sway (the prototype's `sway`): its anchor's last three places and two springs.
 * Step it once a frame while a head accessory is drawn; `reset` it when none is (or another is put on,
 * or the body is reduced to its silhouette): the sway is then 0.
 */
export class AccessorySway {
  private sx: Spring = { x: 0, v: 0 };
  private sz: Spring = { x: 0, v: 0 };
  private readonly history: Vec3[] = [];
  /** The ms between history[0] and history[1], and between history[1] and history[2]. */
  private readonly gaps: number[] = [];

  /** The sway now. */
  get pose(): AccessorySwayPose {
    return { x: this.sx.x, z: this.sz.x };
  }

  /** How far the springs still swing (rad, both axes summed): each one's amplitude, hypot(x, v / ω),
   *  ω = √k, so a hat crossing its rest at speed still counts. 0 at rest. */
  get swing(): number {
    const w = Math.sqrt(SWAY_SPRING.k);
    return Math.hypot(this.sx.x, this.sx.v / w) + Math.hypot(this.sz.x, this.sz.v / w);
  }

  /**
   * One frame: `anchor` is `swayAnchor` now, `frame` `swayFrame` now, `dt` the ms since the last frame.
   * Once three anchors are known (p0, p1, p2, d1 and d2 ms apart, each at least SWAY_MIN_DT), the
   * acceleration is the second difference on that uneven grid, a = 2 · ((p2 − p1)/d2 − (p1 − p0)/d1) /
   * (d1 + d2) (box units/s²; (p2 − 2 p1 + p0)/d² at a steady rate, exact for any anchor moving at a
   * steady speed or acceleration); in the accessory's frame (frameᵀ · a), its x drives the sway about z
   * and its −z the sway about x, each × SWAY_GAIN and held within ±SWAY_MAX, through SWAY_SPRING.
   * `quiet` lands each spring once within SWAY_LAND. A frame with no time (dt not positive) is skipped:
   * nothing is recorded and nothing moves. An anchor that is not finite starts over.
   */
  step(anchor: Vec3, frame: Mat3, dt: number, quiet = false): AccessorySwayPose {
    if (!anchor.every(Number.isFinite)) { this.reset(); return NO_SWAY; }
    if (!(dt > 0)) return this.pose;
    const h3 = this.history, gaps = this.gaps;
    if (h3.length === 3) { h3.shift(); gaps.shift(); }
    if (h3.length > 0) gaps.push(dt);
    h3.push(anchor);
    if (h3.length === 3) {
      const d1 = Math.max(gaps[0]!, SWAY_MIN_DT) / 1000, d2 = Math.max(gaps[1]!, SWAY_MIN_DT) / 1000, k = 2 / (d1 + d2);
      const second = (i: 0 | 1 | 2): number => ((h3[2]![i] - h3[1]![i]) / d2 - (h3[1]![i] - h3[0]![i]) / d1) * k;
      const a: Vec3 = [second(0), second(1), second(2)];
      const local = apply(transpose(frame), a);
      const tz = clampSway(local[0] * SWAY_GAIN), tx = clampSway(-local[2] * SWAY_GAIN);
      springStep(this.sz, tz, dt, SWAY_SPRING.k, SWAY_SPRING.c);
      springStep(this.sx, tx, dt, SWAY_SPRING.k, SWAY_SPRING.c);
      if (quiet) { land(this.sz, tz); land(this.sx, tx); }
    }
    return this.pose;
  }

  /** At rest, with no history: no sway until three new anchors are in. */
  reset(): void {
    this.sx = { x: 0, v: 0 };
    this.sz = { x: 0, v: 0 };
    this.history.length = 0;
    this.gaps.length = 0;
  }
}

function land(s: Spring, target: number): void {
  if (Math.abs(target - s.x) < SWAY_LAND.x && Math.abs(s.v) < SWAY_LAND.v) { s.x = target; s.v = 0; }
}

// ── The flex ───────────────────────────────────────────────────────────────────────────────────

/** How a part bends: a share of the sway about the accessory's base, and a second share about its own
 *  pivot (box units, the accessory's frame); `accessoryCodec.ts` AccessoryPartData has these. */
export interface FlexingPart {
  readonly flex: number;
  readonly flex2: number;
  readonly pivot: readonly [number, number, number];
}

/** A part's bend: a point q of it (the accessory's frame, box units) is drawn at matrix · q + offset,
 *  before the accessory's own matrix; its normal at matrix · n (a rotation). */
export interface PartFlex {
  readonly matrix: Mat3;
  readonly offset: Vec3;
}

export const NO_FLEX: PartFlex = Object.freeze({ matrix: IDENTITY, offset: [0, 0, 0] as Vec3 });

/** The prototype's rotPart: R(x, sway.x · gain) · R(z, sway.z · gain). */
function bend(sway: AccessorySwayPose, gain: number): Mat3 {
  return mul(rotAxis([1, 0, 0], sway.x * gain), rotAxis([0, 0, 1], sway.z * gain));
}

/**
 * A part's bend at a sway (the prototype's draw loop): F = bend(flex); with a flex2, F · F2 about the
 * part's pivot (offset F · (pivot − F2 · pivot)), else F about the pivot (offset pivot − F · pivot; the
 * base when the pivot is 0). A part with no flex does not bend (NO_FLEX), whatever its flex2; nor does
 * any part at no sway, or at a sway that is not a number.
 */
export function partFlex(sway: AccessorySwayPose, part: FlexingPart): PartFlex {
  if (!part.flex || (sway.x === 0 && sway.z === 0) || !Number.isFinite(sway.x) || !Number.isFinite(sway.z)) return NO_FLEX;
  const f = bend(sway, part.flex), pv: Vec3 = [part.pivot[0], part.pivot[1], part.pivot[2]];
  if (part.flex2) {
    const f2 = bend(sway, part.flex2), r = apply(f2, pv);
    return { matrix: mul(f, f2), offset: apply(f, [pv[0] - r[0], pv[1] - r[1], pv[2] - r[2]]) };
  }
  const r = apply(f, pv);
  return { matrix: f, offset: [pv[0] - r[0], pv[1] - r[1], pv[2] - r[2]] };
}

// ── The lag ────────────────────────────────────────────────────────────────────────────────────

/** Where in a turn the head accessory's stretch is read: HAT_LAG back, never before the start. */
export function hatLagProgress(p: number): number {
  return Math.max(0, p - HAT_LAG);
}

/**
 * What is left of the head accessory's lag after a turn lands (or is cut short), as a height scale:
 * `lagged` is the turn's stretch at `hatLagProgress` of the progress it landed at (`CubeRoll.sample`,
 * 1 at rest), `since` the ms since it landed and `turnMs` its length. It eases from `lagged` to 1 over
 * HAT_LAG × turnMs, as (1 − u)², u = since / (HAT_LAG × turnMs): the hat finishes its lagging jiggle
 * instead of snapping when the body lands. 1 once that is over, and for numbers that are not.
 */
export function hatLagLeft(lagged: number, since: number, turnMs: number): number {
  const span = HAT_LAG * turnMs;
  if (!(span > 0) || !Number.isFinite(lagged) || !(since < span)) return 1;
  const w = 1 - Math.max(0, since) / span;
  return 1 + (lagged - 1) * w * w;
}

/**
 * The head accessory's own height scale from the turn's at its lagged progress (`CubeRoll.sample(
 * hatLagProgress(p)).stretch`, 1 at rest) and the thinking spin's now: 1 + (lagged − 1) · HAT_LAG_GAIN,
 * times the spin's. A value that is not a number is 1.
 */
export function hatStretch(lagged: number, spin = 1): number {
  const turn = Number.isFinite(lagged) ? 1 + (lagged - 1) * HAT_LAG_GAIN : 1;
  return turn * (Number.isFinite(spin) ? spin : 1);
}
