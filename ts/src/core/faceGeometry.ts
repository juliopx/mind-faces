import {
  BREATH_MAX_EM, DRIFT_MAX_DEG, EYE_DIVERGENCE, HEAD_ENVELOPE_DEG, MOTION_FLOOR_PX, MOUTH_MAX_OPEN,
  SACCADE_RANGE_EM, SIZE_CALIBRATION, type FaceSize, type SizeCalibration,
} from './motionConstants.js';
import type { MotionFloor } from './faceMotion.js';

/*
 * The face's 3D geometry: the same math the browser applies to the head,
 * so a test (and the rig, for an unusually wide glyph) can prove the face never leaves its box.
 *
 * The head (`.face-head`, a box W em wide and 1em tall, origin at its top-left, y down) carries
 *   transform-origin: 50% pivotY -pivotDepth
 *   transform: translateY(b) translateZ(D) perspective(P) translateZ(-D)
 *              rotateX(x) rotateY(y) rotateZ(z)
 * so its matrix is T(o)·Ty(b)·Tz(D)·Persp(P)·Tz(-D)·Rx·Ry·Rz·T(-o), o = (W/2, pivotY, -D). The
 * rotation turns about o (behind the glyph: the middle of the skull), and the perspective sees the
 * glyph's own plane (z = 0) at scale 1, so at rest the matrix is the identity: the face never jumps
 * between the loop's transforms and none. `.face` is not preserve-3d, so the result is flattened
 * (z dropped after the perspective divide).
 *
 * Domain: angles in degrees well under 90°, P > every z the pose reaches (z ≤ W/2·sin + D, far
 * below P for every calibration), so the divisor w = 1 - z/P stays positive. Not a general 3D
 * library: it models exactly this transform list.
 */

/** `parts`: eye, mouth, eye (every MindEmotion). `plain`: the defensive fallback for a glyph
 *  that is not 3 graphemes, static text in the same box (only the head moves). */
export type FaceLayout = 'parts' | 'plain';

export interface HeadPose {
  /** rotateX/Y/Z, degrees. */
  rotX: number;
  rotY: number;
  rotZ: number;
  /** The breath's translateY, em. */
  breathEm: number;
}

export interface Pivot {
  /** Fraction of the head's height, down from its top. */
  y: number;
  depthEm: number;
  perspectiveEm: number;
}

export interface Rect { minX: number; minY: number; maxX: number; maxY: number }

const RAD = Math.PI / 180;

/** Where a point of the head's plane (em, head-local) lands on screen (em, head-local). */
export function projectPoint(
  x: number, y: number, widthEm: number, pose: HeadPose, pivot: Pivot,
): [number, number] {
  const ox = widthEm / 2;
  const oy = pivot.y;
  // p - o: the glyph's plane is D in front of the pivot.
  let vx = x - ox;
  let vy = y - oy;
  let vz = pivot.depthEm;
  // rotateX·rotateY·rotateZ applied to a column vector: Z first, then Y, then X.
  const cz = Math.cos(pose.rotZ * RAD), sz = Math.sin(pose.rotZ * RAD);
  [vx, vy] = [vx * cz - vy * sz, vx * sz + vy * cz];
  const cy = Math.cos(pose.rotY * RAD), sy = Math.sin(pose.rotY * RAD);
  [vx, vz] = [vx * cy + vz * sy, -vx * sy + vz * cy];
  const cx = Math.cos(pose.rotX * RAD), sx = Math.sin(pose.rotX * RAD);
  [vy, vz] = [vy * cx - vz * sx, vy * sx + vz * cx];
  // translateZ(-D) puts the glyph's plane back at z = 0, where the perspective is 1:1.
  const z = vz - pivot.depthEm;
  const w = 1 - z / pivot.perspectiveEm;
  if (!(w > 0)) throw new RangeError('face pose behind the perspective eye');
  return [ox + vx / w, oy + pose.breathEm + vy / w];
}

/** The screen bounds (em, head-local) of the content rectangle under one pose. */
export function projectedBounds(
  content: Rect, widthEm: number, pose: HeadPose, pivot: Pivot,
): Rect {
  const out: Rect = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const [x, y] of [[content.minX, content.minY], [content.maxX, content.minY],
    [content.minX, content.maxY], [content.maxX, content.maxY]] as const) {
    const [px, py] = projectPoint(x, y, widthEm, pose, pivot);
    out.minX = Math.min(out.minX, px); out.maxX = Math.max(out.maxX, px);
    out.minY = Math.min(out.minY, py); out.maxY = Math.max(out.maxY, py);
  }
  return out;
}

/**
 * What the head draws before it turns (em, head-local), at an amplitude: the glyph's box, the eyes
 * at their widest saccade (the outward eye goes 1.15×), and the mouth at its widest opening
 * (scaleY 1.4 about its centre; the mouth keeps its full range at every size, for legibility).
 * The plain fallback (a glyph that is not 3 graphemes) is only its own box: no part moves.
 */
export function contentRect(widthEm: number, layout: FaceLayout, amplitude: number): Rect {
  if (layout === 'plain') return { minX: 0, minY: 0, maxX: widthEm, maxY: 1 };
  const ex = SACCADE_RANGE_EM.x * EYE_DIVERGENCE.out * amplitude;
  const ey = SACCADE_RANGE_EM.y * amplitude;
  const mouth = (MOUTH_MAX_OPEN - 1) / 2;
  const ry = Math.max(ey, mouth);
  return { minX: -ex, minY: -ry, maxX: widthEm + ex, maxY: 1 + ry };
}

/** The rotation grid the bounds are taken over: 9 × 9 × 5 points across the envelope. A face's
 *  extent is NOT monotone in the angles (a level head keeps its full width while a nod magnifies
 *  it, so the widest pose can have rotateY near 0), so the corners alone are not enough. */
export const POSE_GRID = { x: 9, y: 9, z: 5 } as const;
/** What the grid can miss between its points, em: the extent is smooth (C²), so near an interior
 *  maximum the miss is quadratic in the grid step; a 41 × 41 × 11 sweep never exceeds the grid by
 *  more than 6e-4em at any calibrated size and width (containment test), and this is 3× that. */
export const POSE_GRID_MARGIN_EM = 0.002;

const spread = (count: number): number[] =>
  Array.from({ length: count }, (_, i) => (count === 1 ? 0 : -1 + (2 * i) / (count - 1)));

/** The rotations of the envelope at an amplitude, on the grid (no breath: it only adds ±b to y). */
export function envelopePoses(
  amplitude: number, grid: { x: number; y: number; z: number } = POSE_GRID,
): HeadPose[] {
  const x = (HEAD_ENVELOPE_DEG.x + DRIFT_MAX_DEG.x) * amplitude;
  const y = (HEAD_ENVELOPE_DEG.y + DRIFT_MAX_DEG.y) * amplitude;
  const z = HEAD_ENVELOPE_DEG.z * amplitude;
  const poses: HeadPose[] = [];
  for (const fx of spread(grid.x)) {
    for (const fy of spread(grid.y)) {
      for (const fz of spread(grid.z)) {
        poses.push({ rotX: fx * x, rotY: fy * y, rotZ: fz * z, breathEm: 0 });
      }
    }
  }
  return poses;
}

/**
 * The bounds of every pose the motion can reach at an amplitude (em, head-local): the union over
 * the rotation grid, then the breath (a pure vertical offset, so exactly ±b on y), then the grid's
 * margin on every side. An upper bound on the true extent (containment test).
 */
export function extremeBounds(
  widthEm: number, layout: FaceLayout, amplitude: number, pivot: Pivot,
): Rect {
  const content = contentRect(widthEm, layout, amplitude);
  const out: Rect = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const pose of envelopePoses(amplitude)) {
    const b = projectedBounds(content, widthEm, pose, pivot);
    out.minX = Math.min(out.minX, b.minX); out.maxX = Math.max(out.maxX, b.maxX);
    out.minY = Math.min(out.minY, b.minY); out.maxY = Math.max(out.maxY, b.maxY);
  }
  const breath = BREATH_MAX_EM * amplitude;
  const m = POSE_GRID_MARGIN_EM;
  return {
    minX: out.minX - m, maxX: out.maxX + m,
    minY: out.minY - breath - m, maxY: out.maxY + breath + m,
  };
}

/** Whether the motion at an amplitude stays in the head's box grown by the room (em). */
export function fits(
  widthEm: number, layout: FaceLayout, amplitude: number, cal: SizeCalibration,
): boolean {
  const b = extremeBounds(widthEm, layout, amplitude, pivotOf(cal));
  const eps = 1e-9;
  return b.minX >= -cal.roomEm.x - eps && b.maxX <= widthEm + cal.roomEm.x + eps
    && b.minY >= -cal.roomEm.y - eps && b.maxY <= 1 + cal.roomEm.y + eps;
}

/** The largest amplitude in [0, 1] whose extreme pose fits the room (bisection to 1e-3), or 0
 *  when not even the still glyph fits (a mouth wider than the room). Containment is monotone in
 *  the amplitude, so bisection is exact to its tolerance. */
export function fitAmplitude(widthEm: number, layout: FaceLayout, cal: SizeCalibration): number {
  const key = [widthEm.toFixed(3), layout, cal.roomEm.x, cal.roomEm.y, cal.pivotY, cal.pivotDepthEm,
    cal.perspectiveEm].join('|');
  const cached = fitCache.get(key);
  if (cached !== undefined) return cached;
  let result: number;
  if (fits(widthEm, layout, 1, cal)) result = 1;
  else if (!fits(widthEm, layout, 0, cal)) result = 0;
  else {
    let lo = 0, hi = 1;
    while (hi - lo > 1e-3) {
      const mid = (lo + hi) / 2;
      if (fits(widthEm, layout, mid, cal)) lo = mid; else hi = mid;
    }
    result = lo;
  }
  if (fitCache.size > 256) fitCache.clear();
  fitCache.set(key, result);
  return result;
}

/** Glyph widths repeat (a few emotions, a few sizes): the bisection runs once per width. */
const fitCache = new Map<string, number>();

export const pivotOf = (cal: SizeCalibration): Pivot =>
  ({ y: cal.pivotY, depthEm: cal.pivotDepthEm, perspectiveEm: cal.perspectiveEm });

export interface MotionScale {
  /** Multiplier of every MF amplitude: head angles, eye travel, breath (not the mouth or blink). */
  amplitude: number;
  /** The smallest motion kept, em of this face: 0.5 CSS px. */
  floorEm: number;
  /** Whether the eyes' whole saccade range clears the floor (else the eyes keep still). */
  saccades: boolean;
  /** Whether the micro-drift moves the glyph's edge by at least the floor (else it is dropped). */
  drift: boolean;
  /** Whether the breath clears the floor. */
  breath: boolean;
}

/** The amplitude anchors (font px → amplitude), linear in between, flat outside: the full
 *  MindFace from 64px up (the call face), a calmer face as it shrinks. Each size's own
 *  room is calibrated to hold its anchor (containment test). */
export const AMPLITUDE_ANCHORS: ReadonlyArray<readonly [fontPx: number, amplitude: number]> = [
  [SIZE_CALIBRATION.md.fontPx, 0.6],
  [SIZE_CALIBRATION.lg.fontPx, 0.75],
  [SIZE_CALIBRATION.xl.fontPx, 1],
];

/** A typical parts glyph: three 0.6em monospace cells and MF's two gaps. */
export const PARTS_WIDTH_EM = 3 * 0.6 + 2 * (0.5 / 15);

/** The amplitude MF's motion gets at a rendered font size: the anchors above, linear in
 *  between and flat outside; 0 for a size that is not laid out (non-finite or not positive). */
export function amplitudeAt(fontPx: number): number {
  if (!Number.isFinite(fontPx) || fontPx <= 0) return 0;
  const anchors = AMPLITUDE_ANCHORS;
  if (fontPx <= anchors[0]![0]) return anchors[0]![1];
  for (let i = 1; i < anchors.length; i++) {
    const [f0, a0] = anchors[i - 1]!;
    const [f1, a1] = anchors[i]!;
    if (fontPx <= f1) return a0 + (a1 - a0) * (fontPx - f0) / (f1 - f0);
  }
  return anchors[anchors.length - 1]![1];
}

/** What survives the 0.5 CSS px floor at a font size and amplitude: the eyes' saccades (each
 *  one under the floor is dropped; all of them when the whole range is), the micro-drift (its
 *  reach at a typical glyph's edge) and the breath. */
export function motionFloors(fontPx: number, amplitude: number): MotionFloor {
  if (!Number.isFinite(fontPx) || fontPx <= 0 || !(amplitude > 0)) {
    return { saccadeFloorEm: Infinity, saccades: false, drift: false, breath: false };
  }
  const floorEm = MOTION_FLOOR_PX / fontPx;
  // Tuning note: for a renderer rig (the cube) `fontPx` is its design px, and the drift's edge
  // is still taken at a glyph's half-width (0.93 MF em) where the cube's silhouette reaches 1.44 MF
  // em, so the drift is dropped a little early on the cube. Revisit with the drift's visibility.
  const driftEdgeEm = (PARTS_WIDTH_EM / 2) * Math.sin(DRIFT_MAX_DEG.y * amplitude * Math.PI / 180);
  return {
    saccadeFloorEm: floorEm / amplitude,
    saccades: SACCADE_RANGE_EM.x * amplitude >= floorEm,
    drift: driftEdgeEm >= floorEm,
    breath: BREATH_MAX_EM * amplitude >= floorEm,
  };
}

/** The motion a face of this rendered font size gets: MF's amplitudes scaled down at small
 *  sizes, and every motion under 0.5 CSS px dropped. */
export function motionScale(fontPx: number): MotionScale {
  const amplitude = amplitudeAt(fontPx);
  const floors = motionFloors(fontPx, amplitude);
  return {
    amplitude,
    floorEm: Number.isFinite(fontPx) && fontPx > 0 ? MOTION_FLOOR_PX / fontPx : Infinity,
    saccades: floors.saccades,
    drift: floors.drift,
    breath: floors.breath,
  };
}

/** The calibration of a size. */
export const calibrationOf = (size: FaceSize): SizeCalibration => SIZE_CALIBRATION[size];
