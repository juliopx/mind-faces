import {
  FACE_WOBBLE_SHARE, HOP_MOTION, HOP_SQUASH, HOP_SQUASH_FADE, HOP_WOBBLE_RAD, SPIN_AXIS_DRIFT,
  SPIN_AXIS_TILT, SPIN_DRIFT_MS, SPIN_STRETCH, SPIN_TURN_BULGE, SPIN_TURN_JITTER, TURN_JIGGLE,
  TURN_JIGGLE_DECAY, TURN_JIGGLE_WAVES, TURN_LENGTH_JITTER, TURN_WOBBLE_HARMONIC, TURN_WOBBLE_RAD,
} from '../core/motionConstants.js';
import { randomRange } from '../core/random.js';
import { IDENTITY, REST, apply, mul, rotAxis, transpose, type Mat3, type Vec3 } from './cubeMatrix.js';

export { IDENTITY, REST, apply, mul, rotAxis, transpose, type Mat3, type Vec3 } from './cubeMatrix.js';

/*
 * The cube's geometry: the rounded cube seen corner-on, ported
 * from the approved prototype (not in this repository: `drawCube`, `hull`,
 * `roundedPath`, `REST`, `rotAxis`). The motion (the roll, the spin, the head) turns every avatar with
 * it; the outline and the shading are the C engine's hand-built cube (`mind_cubo`), which reads these
 * numbers from c/mind_faces.h, and the containment test's model of it.
 *
 * Spaces. The cube lives in its own space: an axis-aligned cube with vertices (±1, ±1, ±1), y up,
 * z towards the viewer. An orientation is a 3×3 rotation matrix M (row-major) applied to column
 * vectors. The screen is the face's box: 100 "box units" across, origin at its centre, x right,
 * y DOWN (a cube point w = M·v lands at (w.x · half, -w.y · half)). The projection is orthographic,
 * as in the prototype (only the painted face gets MindFace's perspective).
 *
 * Corner-on (the rest pose): the view down a body diagonal with a vertex at the top, so the
 * silhouette is a regular pointy-top hexagon of circumradius √(8/3)·half and the front and back
 * corners project onto its centre. A roll turns the cube by a multiple of 90° about one of its OWN
 * axes (M ← M·R), which maps the vertex set onto itself, so it always lands corner-on again
 * (`isCornerOn`, test).
 *
 * Domain: matrices are rotations (orthonormal, det 1) up to floating-point drift; `snapCornerOn`
 * removes the drift a long run of rolls accumulates by rounding REST⁻¹·M to the exact signed
 * permutation it must be.
 */

export type Point = readonly [number, number];

// ── Box constants (box units: the face's box is 100 across) ────────────────────────────────────

/** Half the cube's edge: the prototype's `size * 0.245`. At rest the hexagon is 80 tall and 69.3
 *  wide; at any orientation every vertex stays within √3·half = 42.4 of the centre. */
export const CUBE_HALF = 24.5;
/** The hull's corner radius: the prototype's `size * 0.11`. */
export const CUBE_CORNER_RADIUS = 11;
/** The painted face: 69.3% of the box across (the prototype's `.face { width: 69.3% }`). */
export const FACE_WIDTH = 69.3;
/** How far the face's centre sits in front of the cube's centre: the prototype's `half * 1.15`
 *  (the front corner is at √3·half; the face reads as painted on the front, a little inset). */
export const FACE_DEPTH = CUBE_HALF * 1.15;

/** The light, normalised: from the upper left, towards the viewer (the prototype's `LIGHT`). */
export const LIGHT: Vec3 = (() => {
  const l = [-0.45, 0.75, 0.6] as const;
  const n = Math.hypot(...l);
  return [l[0] / n, l[1] / n, l[2] / n] as const;
})();

const RAD = Math.PI / 180;

/**
 * The head's turn as a cube rotation: MindFace's CSS `rotateX(x) rotateY(y) rotateZ(z)` (degrees,
 * the browser's y-down convention) in the cube's y-up space (the prototype's `R`). The cube is
 * drawn with `head · orientation`, so the head turns the whole cube, face included.
 */
export function headMatrix(rotX: number, rotY: number, rotZ: number): Mat3 {
  return mul(rotAxis([0, 0, 1], -rotZ * RAD), mul(rotAxis([1, 0, 0], -rotX * RAD), rotAxis([0, 1, 0], rotY * RAD)));
}

// ── The cube ───────────────────────────────────────────────────────────────────────────────────

/** The 8 vertices, index = 4·[x>0] + 2·[y>0] + [z>0]. */
export const CUBE_VERTICES: readonly Vec3[] = (() => {
  const out: Vec3[] = [];
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) out.push([x, y, z]);
  return out;
})();

/** The 6 faces: vertex indices (a cycle around the face) and the outward normal. */
export const CUBE_FACES: ReadonlyArray<{ idx: readonly [number, number, number, number]; normal: Vec3 }> = [
  { idx: [4, 6, 7, 5], normal: [1, 0, 0] }, { idx: [0, 1, 3, 2], normal: [-1, 0, 0] },
  { idx: [2, 3, 7, 6], normal: [0, 1, 0] }, { idx: [0, 4, 5, 1], normal: [0, -1, 0] },
  { idx: [1, 5, 7, 3], normal: [0, 0, 1] }, { idx: [0, 2, 6, 4], normal: [0, 0, -1] },
];

/** The 8 vertices on screen (box units, centred, y down), with their depth (z, towards the
 *  viewer, in units of `half`). */
export function projectCube(m: Mat3, half = CUBE_HALF): Array<readonly [number, number, number]> {
  return CUBE_VERTICES.map((v) => {
    const w = apply(m, v);
    return [w[0] * half, -w[1] * half, w[2]] as const;
  });
}

/** Andrew's monotone chain: the convex hull, without collinear or repeated points, in increasing
 *  angle on the y-down screen (visually clockwise). Fewer than 3 distinct points come back as is. */
export function convexHull(points: readonly Point[]): Point[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Point[] = [];
  for (const q of p) {
    while (lower.length > 1 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, q) <= 1e-9) lower.pop();
    lower.push(q);
  }
  const upper: Point[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i]!;
    while (upper.length > 1 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, q) <= 1e-9) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** The silhouette: the hull of the projected vertices. */
export const cubeHull = (m: Mat3, half = CUBE_HALF): Point[] =>
  convexHull(projectCube(m, half).map(([x, y]) => [x, y] as const));

export interface RoundedCorner {
  /** Where the arc leaves the incoming edge and joins the outgoing one. */
  from: Point;
  to: Point;
  /** The radius actually used (smaller than asked where the edges are short). */
  radius: number;
  /** SVG sweep flag: 1 turns clockwise on the y-down screen. */
  sweep: 0 | 1;
}

/**
 * The rounded corners of a convex polygon: each vertex replaced by a circular arc tangent to both
 * edges (what canvas `arcTo` draws, the prototype's `roundedPath`). The tangent points sit
 * d = r / tan(θ/2) from the vertex (θ the interior angle); where d would pass the middle of an
 * edge, the radius shrinks so the arc ends there (canvas would overshoot and fold back; at rest the
 * two agree exactly: d = 0.577·r on the hexagon's 120° corners, far from the edges' middles). A
 * vertex on a straight line (θ = π) has d = 0 and no arc.
 */
export function roundedCorners(pts: readonly Point[], r: number): RoundedCorner[] {
  const n = pts.length;
  const out: RoundedCorner[] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i]!, prev = pts[(i + n - 1) % n]!, next = pts[(i + 1) % n]!;
    const ax = prev[0] - p[0], ay = prev[1] - p[1], bx = next[0] - p[0], by = next[1] - p[1];
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    if (la < 1e-9 || lb < 1e-9) { out.push({ from: p, to: p, radius: 0, sweep: 1 }); continue; }
    const cosT = Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb)));
    const tanHalf = Math.tan(Math.acos(cosT) / 2);
    let d = tanHalf > 1e-9 ? r / tanHalf : 0;
    d = Math.min(d, la / 2, lb / 2);
    const radius = d > 1e-9 ? d * tanHalf : 0;
    // Incoming edge direction (prev → p) crossed with the outgoing one (p → next).
    const turn = (-ax) * by - (-ay) * bx;
    out.push({
      from: [p[0] + (ax / la) * d, p[1] + (ay / la) * d],
      to: [p[0] + (bx / lb) * d, p[1] + (by / lb) * d],
      radius,
      sweep: turn >= 0 ? 1 : 0,
    });
  }
  return out;
}

// ── Corner-on ──────────────────────────────────────────────────────────────────────────────────

/** Whether an orientation is corner-on: REST⁻¹·M is a rotation of the cube onto itself (a signed
 *  permutation matrix with det 1), within `eps` per entry. */
export function isCornerOn(m: Mat3, eps = 1e-6): boolean {
  const q = mul(transpose(REST), m);
  for (const row of q) {
    let ones = 0;
    for (const v of row) {
      if (Math.abs(Math.abs(v) - 1) < eps) ones++;
      else if (Math.abs(v) >= eps) return false;
    }
    if (ones !== 1) return false;
  }
  return Math.abs(det(q) - 1) < eps * 10;
}

function det(m: Mat3): number {
  return m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
    - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
    + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
}

/** An orientation that has just landed, made exactly a rest pose of its body: rest · round(restᵀ·M),
 *  restᵀ·M rounded to the signed permutation it is near (the body's own symmetry of a quarter turn).
 *  Call only on a matrix within ~0.3 per entry of one (a landed roll, with drift); `rest` a rotation. */
export function snapToRest(rest: Mat3, m: Mat3): Mat3 {
  const q = mul(transpose(rest), m).map((row) => row.map((v) => Math.round(v) + 0) as unknown as Vec3) as unknown as Mat3;
  return mul(rest, q);
}

/** An orientation that has just landed, made exactly corner-on: the cube's snapToRest. */
export const snapCornerOn = (m: Mat3): Mat3 => snapToRest(REST, m);

// ── The roll ───────────────────────────────────────────────────────────────────────────────────

/** The roll's ease (the prototype's `ease`): cubic in-out. */
export function rollEase(p: number): number {
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
}

/** What the ease's derivative is divided by: its peak, 3 at the middle of the turn, becomes 2. */
export const ROLL_SPEED_SCALE = 1.5;

/** The ease's speed, normalised so the middle of the turn is 2 (the prototype's `easeSpeed`). */
export function rollSpeed(p: number): number {
  return (p < 0.5 ? 12 * p * p : 3 * Math.pow(-2 * p + 2, 2)) / ROLL_SPEED_SCALE;
}

/** A state roll's length, ms; an emotion roll's, and a quick one while Mind speaks. */
export const ROLL_STATE_MS = 1150;
export const ROLL_EMOTION_MS = 1000;
export const ROLL_EMOTION_FAST_MS = 650;

/** A turn of more than this many radians is a half turn (π); a smaller one a quarter (π/2). */
export const ROLL_HALF_TURN_RAD = 2;
/** A quarter turn moves the cube this share of what a half turn does. */
export const ROLL_QUARTER_MOTION = 0.85;

/** How much a roll moves the cube at progress p (0 at rest, 1 at its fastest): the ease's speed,
 *  a little less for a quarter turn than a half, and faster for a shorter roll. */
export function rollMotion(p: number, angle: number, ms: number): number {
  if (!(p > 0 && p < 1)) return 0;
  const turn = Math.abs(angle) > ROLL_HALF_TURN_RAD ? 1 : ROLL_QUARTER_MOTION;
  return Math.min(1, rollSpeed(p) * turn * Math.sqrt(ROLL_STATE_MS / ms));
}

// ── Motion v2: every turn a little different ─────────────────────────────────

/** What makes one turn unlike the last: drawn once when it starts (`drawTurnVariation`). */
export interface TurnVariation {
  /** The jiggle's size e (signed) and its waves n (4, 5 or 6). */
  jiggle: number;
  waves: number;
  /** The wobble's axis (unit, world space), its amplitude a (rad, signed) and third harmonic h. */
  wobbleAxis: Vec3;
  wobble: number;
  harmonic: number;
  /** The factor on the turn's length. */
  length: number;
}

/** How many numbers `drawTurnVariation` takes from the random source, always (the C engine takes the
 *  same, in the same order, from its own seed). */
export const TURN_VARIATION_DRAWS = 9;

/** A unit vector uniform on the sphere from two uniform draws in [0, 1): z = 2u − 1, φ = 2πv, the
 *  vector (√(1−z²)·cos φ, √(1−z²)·sin φ, z). Unit by construction (normalising a random vector of the
 *  cube, as the prototype does, is neither, and divides by ~0 when the draw lands near the centre). */
export function sphereDirection(u: number, v: number): Vec3 {
  const z = 2 * u - 1;
  const phi = 2 * Math.PI * v;
  const ring = Math.sqrt(Math.max(0, 1 - z * z));
  return [ring * Math.cos(phi), ring * Math.sin(phi), z];
}

/**
 * A turn's variation from nine uniform draws in [0, 1), in this order: the jiggle's size, its sign,
 * its waves; the wobble axis's height z and azimuth φ (`sphereDirection`); the wobble's size, its sign;
 * the harmonic; the length. A hop (an avatar shape's face change, `hop`) draws the same nine, its
 * wobble from HOP_WOBBLE_RAD instead of TURN_WOBBLE_RAD.
 */
export function drawTurnVariation(random: () => number, hop = false): TurnVariation {
  const sign = () => (random() < 0.5 ? -1 : 1);
  const jiggle = randomRange(random, TURN_JIGGLE[0], TURN_JIGGLE[1]) * sign();
  const span = TURN_JIGGLE_WAVES[1] - TURN_JIGGLE_WAVES[0] + 1;
  const waves = TURN_JIGGLE_WAVES[0] + Math.min(span - 1, Math.floor(random() * span));
  const u = random();
  const wobbleAxis = sphereDirection(u, random());
  const range = hop ? HOP_WOBBLE_RAD : TURN_WOBBLE_RAD;
  const wobble = randomRange(random, range[0], range[1]) * sign();
  const harmonic = randomRange(random, -TURN_WOBBLE_HARMONIC, TURN_WOBBLE_HARMONIC);
  const length = randomRange(random, TURN_LENGTH_JITTER[0], TURN_LENGTH_JITTER[1]);
  return { jiggle, waves, wobbleAxis, wobble, harmonic, length };
}

/** How many numbers a spin or a hop takes before its variation (`drawTurnVariation`), always: its
 *  direction, its axis among the shape's, and the axis's jitter (two, `sphereDirection`). A roll takes
 *  three (its direction, its axis, half or quarter). */
export const SPIN_TURN_DRAWS = 4;

/** A full turn's axis: the shape's `axis` (unit) jittered, norm(axis + SPIN_TURN_JITTER · j), j unit
 *  (the motion design). Never degenerate: |axis + 0.6 j| ≥ 1 − 0.6. */
export function jitterAxis(axis: Vec3, j: Vec3): Vec3 {
  const x = axis[0] + SPIN_TURN_JITTER * j[0], y = axis[1] + SPIN_TURN_JITTER * j[1], z = axis[2] + SPIN_TURN_JITTER * j[2];
  const n = Math.hypot(x, y, z);
  return [x / n, y / n, z / n];
}

/** A full turn's swell at progress p: 1 + SPIN_TURN_BULGE · sin πp (1 at both ends and outside). */
export function spinTurnStretch(p: number): number {
  if (!(p > 0 && p < 1)) return 1;
  return 1 + SPIN_TURN_BULGE * Math.sin(Math.PI * p);
}

/** A hop's squash at progress p: 1 − HOP_SQUASH · sin 2πp · (1 − HOP_SQUASH_FADE · p) (1 at both ends
 *  and outside). */
export function hopStretch(p: number): number {
  if (!(p > 0 && p < 1)) return 1;
  return 1 - HOP_SQUASH * Math.sin(2 * Math.PI * p) * (1 - HOP_SQUASH_FADE * p);
}

/** A hop's motion at progress p: HOP_MOTION · sin πp (0 at both ends and outside). */
export function hopMotion(p: number): number {
  if (!(p > 0 && p < 1)) return 0;
  return HOP_MOTION * Math.sin(Math.PI * p);
}

/** The wobble's angle (rad) at progress p: a · (sin πp + h · sin 3πp). Zero at p = 0 and p = 1, at
 *  most |a|·(1 + |h|) in between. Outside [0, 1] it is 0. */
export function wobbleAngle(v: TurnVariation, p: number): number {
  if (!(p > 0 && p < 1)) return 0;
  return v.wobble * (Math.sin(Math.PI * p) + v.harmonic * Math.sin(3 * Math.PI * p));
}

/** The wobble at progress p as a rotation (world space: it goes on the left of the orientation). */
export const wobbleMatrix = (v: TurnVariation, p: number): Mat3 => {
  const a = wobbleAngle(v, p);
  return a === 0 ? IDENTITY : rotAxis(v.wobbleAxis, a);
};

/** The face's share of the wobble: an axis and an angle (rad), 0 off a turn. */
export interface FaceTurn { axis: Vec3; angle: number }
export const NO_FACE_TURN: FaceTurn = { axis: [0, 1, 0], angle: 0 };
export const faceTurnOf = (v: TurnVariation, p: number): FaceTurn => {
  const angle = FACE_WOBBLE_SHARE * wobbleAngle(v, p);
  return angle === 0 ? NO_FACE_TURN : { axis: v.wobbleAxis, angle };
};

/** The jiggle's height scale at progress p: 1 + e · sin(nπp) · (1 − p)^1.1. Exactly 1 at p = 0 and
 *  p = 1 (and outside), within 1 ± |e| in between. */
export function jiggleStretch(v: TurnVariation, p: number): number {
  if (!(p > 0 && p < 1)) return 1;
  return 1 + v.jiggle * Math.sin(v.waves * Math.PI * p) * Math.pow(1 - p, TURN_JIGGLE_DECAY);
}

/** A height scale as the body's (width, height) scale: the width (and the depth) 1/√height, so the
 *  volume width · height · depth is 1. A height of 0 or less (or not a number) is 1. */
export function stretchScale(height: number): [number, number] {
  if (!(height > 0) || !Number.isFinite(height)) return [1, 1];
  return [1 / Math.sqrt(height), height];
}

// ── The loader's spin ──────────────────────────────────────────────────────────────────────────

/** While Mind thinks, the cube tumbles steadily instead of rolling: one whole turn every 5 s about a
 *  world axis tilted from the vertical (right and towards the viewer), so it reads as a solid turning
 *  in space, not as a flat hexagon turning in the plane. Motion v2: the axis drifts slowly
 *  (`spinAxis`) and the body stretches softly twice a turn (`spinStretch`). */
export const CUBE_SPIN_PERIOD_MS = 5000;

/** The spin's axis after `t` ms of spin: (0.35 + 0.2·sin(t/1900), 1, 0.3 + 0.2·cos(t/2700)),
 *  normalised. Its y is never under 1 of a vector at most 1.17 long, so it never degenerates. */
export function spinAxis(t: number): Vec3 {
  const x = SPIN_AXIS_TILT.x + SPIN_AXIS_DRIFT * Math.sin(t / SPIN_DRIFT_MS.x);
  const z = SPIN_AXIS_TILT.z + SPIN_AXIS_DRIFT * Math.cos(t / SPIN_DRIFT_MS.z);
  const n = Math.hypot(x, 1, z);
  return [x / n, 1 / n, z / n];
}

/** The share of the current turn after `t` ms of spin, in [0, 1). */
export const spinPhase = (t: number): number => (t / CUBE_SPIN_PERIOD_MS) % 1;

/** The spin after `t` ms (applied on the left, in world space: H · spin · orientation): the turn's
 *  angle about the axis of that moment. Exactly the identity at every whole turn, whatever the axis. */
export function spinMatrix(t: number): Mat3 {
  const turns = spinPhase(t);
  return turns === 0 ? IDENTITY : rotAxis(spinAxis(t), 2 * Math.PI * turns);
}

/** The spinning body's height scale after `t` ms: 1 + 0.035 · sin 2x, x = 2π · phase (1 at every
 *  whole and half turn). */
export const spinStretch = (t: number): number => 1 + SPIN_STRETCH * Math.sin(4 * Math.PI * spinPhase(t));

/** An angular speed (deg/ms) as motion for the light, shade and blur: × this gain, at most the max.
 *  The spin and the head's turn (avatarView.ts, the C engine) share the scale. */
export const ANGULAR_MOTION_GAIN = 2.4;
export const ANGULAR_MOTION_MAX = 0.5;

/** The spin's motion for the light, shade and blur: its angular speed (deg/ms) on the same scale as
 *  the head's (× 2.4, at most 0.5), so a slow steady spin shows soft, constant volume. */
export const spinMotion = (): number =>
  Math.min(ANGULAR_MOTION_MAX, (360 / CUBE_SPIN_PERIOD_MS) * ANGULAR_MOTION_GAIN);

// ── Light and shade ────────────────────────────────────────────────────────────────────────────
// The hand-built cube's shading, drawn by the C engine (`mind_cubo`, through c/mind_faces.h); the web
// draws its bodies with the avatar engine's own (avatar/avatarShading.ts).

/** The deep violet of the shade (the prototype's `rgb(40, 30, 70)`). */
export const SHADE_RGB = [40, 30, 70] as const;
/** The strongest light and shade. */
export const MAX_LIGHT = 0.32;
export const MAX_SHADE = 0.24;
/** A face's tone is its brightness against the mean × this × the motion. */
export const SHADE_CONTRAST = 0.9;
/** The white sheen's alpha on a face turned fully to the viewer at full motion. */
export const SHEEN_ALPHA = 0.06;
/** Below this motion the cube is flat: no shading at all. */
export const SHADING_THRESHOLD = 0.01;
