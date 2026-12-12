import type { AvatarShapeId } from '../core/avatarShapes.js';
import { ANGULAR_MOTION_MAX, apply, mul, type Mat3, type Vec3 } from '../cube/cubeGeometry.js';
import type { Rgb } from '../cube/cubePalette.js';

/*
 * How the GPU draws an avatar's body (docs/design.md), the
 * part that is plain numbers: the shading rule, the motion it scales with, the exposures of the motion
 * blur and the matrices a frame hands the GPU. The two backends (webgpuBackend.ts, webgl2Backend.ts)
 * run the same rule in their shaders; `sheenColour` is it on the CPU, for the tests.
 *
 * Spaces. A body is drawn in box units (100 across the face's box, y up, z towards the viewer), with
 * an orthographic projection: clip x = x / 50, clip y = y / 50. A frame's matrix maps the baked mesh
 * (box units, the shape at its own size) to the box: the stretch (screen space, the volume kept) ·
 * the head · the thinking spin · the turn's orientation (the cube's convention, cubeGeometry.ts).
 */

// ── The shading ────────────────────────────────────────────────────────────────────────────────

/** The pale surrounding the sheen mirrors: the prototype's #e0e0e0. */
export const SHEEN_GREY = 224 / 255;
/** The sheen's share at a surface facing the viewer, its power towards the rim and its cap. */
export const SHEEN_FLOOR = 0.04;
export const SHEEN_POWER = 3;
export const SHEEN_MAX = 0.92;
/** A turn's speed (rollMotion, 0-1) × this is its motion for the sheen (the prototype's 2.2). */
export const TURN_SHADE_GAIN = 2.2;

/**
 * The body's colour at a surface whose unit normal has depth `nz` (towards the viewer), at a motion
 * in [0, 1]: mix(colour, #e0e0e0, clamp(0.04 + (1 − clamp(nz, 0, 1))³, 0, 0.92) · motion). At motion
 * 0 it is the colour itself: at rest the body is flat. Colours in [0, 1].
 */
export function sheenColour(rgb: readonly [number, number, number], nz: number, motion: number): [number, number, number] {
  const fresnel = Math.pow(1 - Math.min(1, Math.max(0, nz)), SHEEN_POWER);
  const k = Math.min(SHEEN_MAX, Math.max(0, SHEEN_FLOOR + fresnel)) * motion;
  return [rgb[0] + (SHEEN_GREY - rgb[0]) * k, rgb[1] + (SHEEN_GREY - rgb[1]) * k, rgb[2] + (SHEEN_GREY - rgb[2]) * k];
}

/** The motion the sheen scales with: the larger of the thinking spin's (0.17), the turn's speed × 2.2
 *  (at most 1) and the head's (already × 2.4, at most 0.5). */
export function avatarMotion(turn: number, spin: number, head: number): number {
  return Math.max(spin, Math.min(1, turn * TURN_SHADE_GAIN), Math.min(ANGULAR_MOTION_MAX, head));
}

// ── The edge and the motion blur ───────────────────────────────────────────────────────────────

/**
 * A camera's shutter: the exposures of a frame spread over the last SHUTTER_MS of the motion (the turn
 * and the thinking spin). Design decision: the prototype's 1/48 s barely showed, a quarter roll at its
 * fastest smearing the edge of a 200 px face by ≈ 6 px; 1/20 s (three 60 Hz frames) smears it ≈ 14 px,
 * a fast emotion roll ≈ 24 px. A host may ask for its own (`AvatarView`'s `shutterMs`, `Face`'s), 0 for
 * no blur, at most MAX_SHUTTER_MS: past it the trail reads as lag.
 */
export const SHUTTER_MS = 1000 / 20;
export const MAX_SHUTTER_MS = 100;
/** At least this many exposures in every frame, at rest too (the prototype's 8: together their
 *  sub-pixel jitters are the edge's antialiasing, so no MSAA target is needed); at most PHONE or
 *  DESKTOP while the body turns. Each exposure is a depth pass and a colour pass of the body. */
export const MIN_EXPOSURES = 8;
export const MAX_EXPOSURES_PHONE = 16;
export const MAX_EXPOSURES_DESKTOP = 32;
/** One exposure per this many CSS px a point at RADIUS of the box travels: copies this close blend into
 *  one smear; farther apart they show as separate copies. The prototype counted device px; CSS px keep
 *  the look on a 3× phone with a third of the exposures. */
export const EXPOSURE_STEP_PX = 1.5;
export const EXPOSURE_RADIUS = 0.35;
/** How finely `fitShutter` looks for the longest shutter the cap covers: halvings of the shutter. */
const FIT_HALVINGS = 16;
/** How many pieces the smear's path is followed in (`edgeTravel`'s poses less one): a turn's arc, not
 *  its chord. */
export const TRAVEL_PIECES = 4;

const INV_SQRT3 = 1 / Math.sqrt(3);
/** The directions from the body's centre whose points the smear is measured at: the six axes and the
 *  eight corners. */
const PROBES: readonly Vec3[] = [
  [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
  ...[-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z): Vec3 => [x * INV_SQRT3, y * INV_SQRT3, z * INV_SQRT3]))),
];

/** A host's shutter: SHUTTER_MS when none (or not a number), else within [0, MAX_SHUTTER_MS]. */
export function shutterMsOf(ms: number | undefined): number {
  if (ms === undefined || Number.isNaN(ms)) return SHUTTER_MS;
  return Math.min(MAX_SHUTTER_MS, Math.max(0, ms));
}

/**
 * How far, in CSS px, the body's edge travels through `poses` (its matrices, box units, in time order):
 * the longest path a point at EXPOSURE_RADIUS of the box, in one of the PROBES directions, draws on the
 * screen (x and y: depth does not smear). Everything that moves the body counts: the turn, the spin, the
 * wobble and the jiggle. A box of `sizePx` CSS px is 100 box units across.
 */
export function edgeTravel(poses: readonly Mat3[], sizePx: number): number {
  let longest = 0;
  for (const probe of PROBES) {
    let path = 0;
    for (let k = 1; k < poses.length; k++) {
      const [ax, ay] = apply(poses[k - 1]!, probe);
      const [bx, by] = apply(poses[k]!, probe);
      path += Math.hypot(bx - ax, by - ay);
    }
    longest = Math.max(longest, path);
  }
  const travel = longest * EXPOSURE_RADIUS * Math.max(0, sizePx);
  return Number.isFinite(travel) ? travel : 0;
}

/** A turn of `turnMs`'s progress `ago` ms before progress p (never before it began). */
export const turnProgressAt = (p: number, turnMs: number, ago: number): number => Math.max(0, p - ago / Math.max(1, turnMs));

/** How many exposures a smear of `travelPx` at the edge takes: one per EXPOSURE_STEP_PX, within
 *  [MIN_EXPOSURES, max]. A body that does not move takes the minimum, as a still body does
 *  (`stillExposures`). */
export function exposureCount(travelPx: number, max: number): number {
  const cap = Math.max(MIN_EXPOSURES, Math.floor(max));
  const want = Math.ceil(Math.max(0, travelPx) / EXPOSURE_STEP_PX);
  return Number.isFinite(want) ? Math.min(cap, Math.max(MIN_EXPOSURES, want)) : MIN_EXPOSURES;
}

/** The shutter a frame uses: how long it stays open (ms) and how many exposures it takes. */
export interface Shutter {
  readonly ms: number;
  readonly count: number;
}

/**
 * The frame's shutter. `travel(ms)` is how far the edge moved in the last ms (CSS px, growing with ms).
 * Open for `shutterMs`, its exposures are `exposureCount` of that travel. When the cap cannot cover it
 * at one exposure per step, the shutter closes early instead, at the longest time the cap still covers:
 * a very fast turn smears a little less than a camera would rather than break into separate copies.
 */
export function fitShutter(travel: (ms: number) => number, shutterMs: number, max: number): Shutter {
  const open = Math.max(0, shutterMs);
  const count = exposureCount(travel(open), max);
  const covered = count * EXPOSURE_STEP_PX;
  if (!(travel(open) > covered)) return { ms: open, count };
  let short = 0, long = open;
  for (let i = 0; i < FIT_HALVINGS; i++) {
    const mid = (short + long) / 2;
    if (travel(mid) > covered) long = mid; else short = mid;
  }
  return { ms: short, count };
}

/** The moments of n exposures through a shutter open for `ms`, as ms before now: evenly, at the middle
 *  of each slot, oldest first: ms · (1 − (i + ½)/n). */
export function exposureAges(ms: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => Math.max(0, ms) * (1 - (i + 0.5) / n));
}

/** The radical inverse of i in base b (Halton), in [0, 1). */
function halton(i: number, base: number): number {
  let r = 0, f = 1, n = i;
  while (n > 0) { f /= base; r += f * (n % base); n = Math.floor(n / base); }
  return r;
}

/** Exposure i's sub-pixel offset (device px, each in [−½, ½)): the Halton (2, 3) point i + 1, as the
 *  prototype jitters its exposures, so together they also smooth the edge. */
export function exposureJitter(i: number): [number, number] {
  return [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5];
}

// ── A frame for the GPU ────────────────────────────────────────────────────────────────────────

/** One exposure: the body's matrix (mesh → box units), its normals' matrix, its jitter (device px). */
export interface BodyExposure {
  readonly matrix: Mat3;
  readonly normal: Mat3;
  readonly jitter: readonly [number, number];
}

/** What a face asks the GPU to draw: exposures averaged, each a hair off-centre (the edge's
 *  antialiasing) and, while it turns or spins, at its own moment (the motion blur). */
export interface BodyFrame {
  readonly shape: AvatarShapeId;
  /** The canvas in device px. */
  readonly width: number;
  readonly height: number;
  /** The body's colour (sRGB, 0-255) and the motion its sheen scales with. */
  readonly colour: Rgb;
  readonly motion: number;
  readonly exposures: readonly BodyExposure[];
}

const diag = (x: number, y: number, z: number): Mat3 => [[x, 0, 0], [0, y, 0], [0, 0, z]];

/**
 * The matrices of one pose: M = S · W, with W = head · spin · orientation (a rotation) and S the stretch
 * diag(1/√h, h, 1/√h) (height h, the width and depth answering so the volume holds), and its normals'
 * N = (M⁻¹)ᵀ = S⁻¹ · W (W orthonormal, S diagonal). A height of 0 or less (or not a number) is 1.
 */
export function bodyMatrices(world: Mat3, height: number, jitter: readonly [number, number] = [0, 0]): BodyExposure {
  const h = height > 0 && Number.isFinite(height) ? height : 1;
  const w = 1 / Math.sqrt(h);
  return { matrix: mul(diag(w, h, w), world), normal: mul(diag(1 / w, 1 / h, 1 / w), world), jitter };
}

/** A body that is not turning: MIN_EXPOSURES copies of its pose, each at its own jitter, averaged:
 *  the prototype's antialiased edge at rest. */
export function stillExposures(world: Mat3, height: number): BodyExposure[] {
  return Array.from({ length: MIN_EXPOSURES }, (_, i) => bodyMatrices(world, height, exposureJitter(i)));
}

/** A 3×3 row-major matrix as WGSL / GLSL std140 wants it: three columns, each padded to a vec4. */
export function packMat3(m: Mat3, out: Float32Array, at: number): void {
  const [r0, r1, r2] = m;
  out.set([r0[0], r1[0], r2[0], 0, r0[1], r1[1], r2[1], 0, r0[2], r1[2], r2[2], 0], at);
}

/** Floats per exposure in the uniform block: M (12), N (12), colour + motion (4), jitter in clip,
 *  the mesh's extent and the exposure's weight (4). */
export const EXPOSURE_FLOATS = 32;

/**
 * Exposure e of a frame as the shaders' uniform block (`Body` in both backends), at `out[at…]`:
 * M's and N's columns, the colour (0-1) and the motion, the jitter in clip units, the mesh's extent
 * (box units at snorm 1) and the weight 1/n each exposure adds.
 */
export function packExposure(frame: BodyFrame, e: number, extent: number, out: Float32Array, at: number): void {
  const exposure = frame.exposures[e]!;
  packMat3(exposure.matrix, out, at);
  packMat3(exposure.normal, out, at + 12);
  out[at + 24] = frame.colour[0] / 255;
  out[at + 25] = frame.colour[1] / 255;
  out[at + 26] = frame.colour[2] / 255;
  out[at + 27] = frame.motion;
  out[at + 28] = (2 * exposure.jitter[0]) / Math.max(1, frame.width);
  out[at + 29] = (2 * exposure.jitter[1]) / Math.max(1, frame.height);
  out[at + 30] = extent;
  out[at + 31] = 1 / frame.exposures.length;
}

/** Bytes of the targets one face size takes: the exposures' sum (RGBA16F, 8 bytes a pixel) and its
 *  depth (16 bits). 7.7 MiB for a 900 × 900 call face, within the plan's 8 MB. */
export function targetBytes(width: number, height: number): number {
  return width * height * (8 + 2);
}
