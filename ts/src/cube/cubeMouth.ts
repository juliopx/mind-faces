import { MOUTH_MAX_OPEN, MOUTH_OPEN } from '../core/motionConstants.js';
import type { Shape } from './cubeDrawings.js';
import { formatNumber as num } from './cubeRig.js';

/*
 * The cube's talking mouth (feedback after a live call: "the mouth moves little").
 *
 * MindFace's phoneme mouth (mouth.ts, exact) gives a scale per character, 0.4 (b, p, m, f, v) to 1.4
 * (a), that MF applied as `scaleY` to the mouth GRAPHEME of a big text face: a tall glyph, stretched
 * about its line box, so the mouth visibly dropped and closed. On the cube the mouth is a thin SVG
 * stroke, often a flat one (`_` is 27 of the 79 defaults), and a scaleY of a flat stroke only makes it
 * thicker or thinner. So the cube ports the intent, not the transform: it reads MF's scale as an
 * aperture (`mouthAperture`):
 *
 * - open (scale above 1: a, o, e): the lower lip drops by up to MOUTH_OPEN_DEPTH in the middle, pinned
 *   at the corners. A line mouth (the flat `_`, the smile, the frown, the waves) becomes a closed,
 *   filled outline between the drawn line (the upper lip) and a lower lip, as the open-mouth glyph ᗜ
 *   is drawn: the lower lip leaves the line, smooths towards its lower hull (a wave or a frown gets a
 *   round bottom, not a copy of its wiggles) and drops. A shape (a filled ᗜ or ▽, a closed ᯅ, an
 *   upright ₃ or 、) stretches down from its top by the same depth; a dot or a ring opens into an oval.
 * - press (scale under 1: labials, i, u, dentals): the lips press, narrower and flatter about the
 *   mouth's centre: the labials most, i and u less, the dentals least.
 *
 * The geometry changes, never a transform, so the stroke width stays the drawing's at every opening.
 * Pure: the renderer writes what `mouthFrame` returns; the containment test bounds what it can draw.
 *
 * Domain: the mouth drawings of cubeDrawings.ts (absolute M, L, Q, T, C, Z paths; circles, ellipses);
 * a text mouth (a character with no drawing) is not morphable and keeps MF's scaleY (facePlane.ts).
 */

/** How far the lower lip drops on an a at full amplitude, mouth units (the mouth box is 18 tall; the
 *  stroke is 3.8): about 15 CSS px on a phone's call cube, 1.3 px on the header's 20px face. */
export const MOUTH_OPEN_DEPTH = 8;
/** A full press (a labial at full amplitude): 30% narrower and half as tall. */
export const MOUTH_PRESS = { narrow: 0.3, flat: 0.5 } as const;
/** An open dot or ring widens by this share of the depth on each side (an O, not a slit). */
export const MOUTH_OVAL_WIDEN = 0.25;

/** The mouth's aperture: `open` and `press` in [0, 1], at most one of them non-zero. */
export interface Aperture { open: number; press: number }

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

/**
 * MF's mouth scale (1 at rest, MOUTH_OPEN's table) as an aperture, at the size's amplitude (`gain`,
 * the rig's: 0.6 in the header, 1 in the call), capped at 1 so the mouth never passes its full range.
 * a 1, o 0.75, e 0.5 open; labial 1, i 2/3, u 1/2, dental 1/3 press. A scale or gain that is not a
 * finite number, or a gain of 0 or less, is closed.
 */
export function mouthAperture(scale: number, gain: number): Aperture {
  if (!Number.isFinite(scale) || !Number.isFinite(gain) || gain <= 0) return { open: 0, press: 0 };
  const g = Math.min(1, gain);
  return {
    open: clamp01((scale - 1) / (MOUTH_MAX_OPEN - 1)) * g,
    press: clamp01((1 - scale) / (1 - MOUTH_OPEN.labial)) * g,
  };
}

// ── Paths ──────────────────────────────────────────────────────────────────────────────────────

type Pt = readonly [number, number];
type Segment =
  | { c: 'M' | 'L'; p: Pt }
  | { c: 'Q'; c1: Pt; p: Pt }
  | { c: 'C'; c1: Pt; c2: Pt; p: Pt }
  | { c: 'Z' };

/** An absolute M, L, Q, T, C, Z path as segments, a T as the Q it stands for. Anything else throws. */
function parsePath(d: string): Segment[] {
  const tokens = d.match(/[A-Za-z]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
  const out: Segment[] = [];
  let i = 0, command = '', cur: Pt = [0, 0], lastQ: Pt | null = null;
  const take = (): Pt => [Number(tokens[i++]), Number(tokens[i++])];
  while (i < tokens.length) {
    if (/[A-Za-z]/.test(tokens[i]!)) command = tokens[i++]!;
    if (command === 'Z') { out.push({ c: 'Z' }); lastQ = null; continue; }
    if (command === 'M' || command === 'L') { cur = take(); out.push({ c: command, p: cur }); lastQ = null; }
    else if (command === 'Q') { const c1 = take(); cur = take(); out.push({ c: 'Q', c1, p: cur }); lastQ = c1; }
    else if (command === 'T') {
      const c1: Pt = lastQ ? [2 * cur[0] - lastQ[0], 2 * cur[1] - lastQ[1]] : cur;
      cur = take(); out.push({ c: 'Q', c1, p: cur }); lastQ = c1;
    } else if (command === 'C') {
      const c1 = take(); const c2 = take(); cur = take(); out.push({ c: 'C', c1, c2, p: cur }); lastQ = null;
    } else throw new RangeError(`unsupported path command ${command}`);
  }
  return out;
}

/** Points along the segments: every segment (a straight one too) at `perSegment` steps. */
function sampleSegments(segments: readonly Segment[], perSegment: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let cur: Pt = [0, 0], start: Pt = [0, 0];
  const line = (a: Pt, b: Pt) => {
    for (let k = 1; k <= perSegment; k++) {
      const t = k / perSegment;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  };
  for (const s of segments) {
    switch (s.c) {
      case 'M': start = s.p; out.push([s.p[0], s.p[1]]); break;
      case 'Z': line(cur, start); cur = start; continue;
      case 'L': line(cur, s.p); break;
      case 'Q':
        for (let k = 1; k <= perSegment; k++) {
          const t = k / perSegment, u = 1 - t;
          out.push([u * u * cur[0] + 2 * u * t * s.c1[0] + t * t * s.p[0], u * u * cur[1] + 2 * u * t * s.c1[1] + t * t * s.p[1]]);
        }
        break;
      case 'C':
        for (let k = 1; k <= perSegment; k++) {
          const t = k / perSegment, u = 1 - t;
          const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, e = t * t * t;
          out.push([a * cur[0] + b * s.c1[0] + c * s.c2[0] + e * s.p[0], a * cur[1] + b * s.c1[1] + c * s.c2[1] + e * s.p[1]]);
        }
        break;
    }
    cur = s.p;
  }
  return out;
}

/** Steps per segment: dense enough that the dropped lip's polyline reads as a curve at the call's
 *  size (a 14-unit smile is ~25 CSS px there: 1.5 px a step) and peaks within 0.05 units. */
export const MOUTH_SAMPLES_PER_SEGMENT = 16;

/** Points on the true curve of an absolute M, L, Q, T, C, Z path (the tests and the extents). */
export function samplePath(d: string, perSegment = MOUTH_SAMPLES_PER_SEGMENT): Array<[number, number]> {
  return sampleSegments(parsePath(d), perSegment);
}

const mapSegments = (segments: readonly Segment[], f: (p: Pt) => Pt): Segment[] => segments.map((s) => {
  switch (s.c) {
    case 'Z': return s;
    case 'M': case 'L': return { c: s.c, p: f(s.p) };
    case 'Q': return { c: 'Q', c1: f(s.c1), p: f(s.p) };
    case 'C': return { c: 'C', c1: f(s.c1), c2: f(s.c2), p: f(s.p) };
  }
});

const pt = (p: Pt) => `${num(p[0])},${num(p[1])}`;
const formatPath = (segments: readonly Segment[]): string => segments.map((s) => {
  switch (s.c) {
    case 'Z': return 'Z';
    case 'M': case 'L': return `${s.c}${pt(s.p)}`;
    case 'Q': return `Q${pt(s.c1)} ${pt(s.p)}`;
    case 'C': return `C${pt(s.c1)} ${pt(s.c2)} ${pt(s.p)}`;
  }
}).join(' ');

interface Box { minX: number; minY: number; maxX: number; maxY: number }
const boxOf = (pts: ReadonlyArray<Pt>): Box => {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const [x, y] of pts) {
    box.minX = Math.min(box.minX, x); box.maxX = Math.max(box.maxX, x);
    box.minY = Math.min(box.minY, y); box.maxY = Math.max(box.maxY, y);
  }
  return box;
};

/** The press about a box's centre: an affine map, so a Bézier's control points carry it exactly. */
function pressMap(box: Box, press: number): (p: Pt) => Pt {
  const cx = (box.minX + box.maxX) / 2, cy = (box.minY + box.maxY) / 2;
  const sx = 1 - MOUTH_PRESS.narrow * press, sy = 1 - MOUTH_PRESS.flat * press;
  return ([x, y]) => [cx + (x - cx) * sx, cy + (y - cy) * sy];
}

// ── The mouth ──────────────────────────────────────────────────────────────────────────────────

/** How a mouth shape opens: `line` drops a filled lower lip, `stretch` and `ellipse` grow down from
 *  their top, `static` (text, anything undrawn) does not move. */
export type MouthKind = 'line' | 'stretch' | 'ellipse' | 'static';

type Part =
  | { kind: 'line' | 'stretch'; segments: Segment[]; box: Box; fill: string }
  | { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number }
  | { kind: 'static' };

export interface PreparedMouth {
  /** Per shape, in drawing order. */
  readonly kinds: readonly MouthKind[];
  /** False when a shape is text: the renderer keeps MF's scaleY on the whole mouth. */
  readonly morphable: boolean;
  readonly parts: readonly Part[];
}

/** The mouth's shapes as the cube draws them: a circle as the ellipse it is, so it can open into an
 *  oval. Every other shape as it is. */
export function cubeMouthShapes(shapes: readonly Shape[]): Shape[] {
  return shapes.map((shape) => {
    if (shape.tag !== 'circle') return shape;
    const { r, ...attrs } = shape.attrs;
    return { tag: 'ellipse', attrs: { ...attrs, rx: r ?? 0, ry: r ?? 0 } };
  });
}

/** What a mouth's frames need, read once when the face mounts the glyph. */
export function prepareMouth(shapes: readonly Shape[]): PreparedMouth {
  const parts: Part[] = shapes.map((shape): Part => {
    const a = shape.attrs;
    if (shape.tag === 'ellipse') {
      return { kind: 'ellipse', cx: Number(a.cx ?? 0), cy: Number(a.cy ?? 0), rx: Number(a.rx ?? 0), ry: Number(a.ry ?? 0) };
    }
    if (shape.tag !== 'path') return { kind: 'static' };
    const segments = parsePath(String(a.d));
    const box = boxOf(sampleSegments(segments, MOUTH_SAMPLES_PER_SEGMENT));
    const w = box.maxX - box.minX, h = box.maxY - box.minY;
    if (!(w > 0) && !(h > 0)) return { kind: 'static' };
    const fill = String(a.fill ?? 'none');
    // A wide open stroke (one subpath, not closed, not filled) is a pair of lips that can part; an
    // upright stroke (₃, 、) or any closed or filled shape stretches instead.
    const lips = fill === 'none' && !segments.some((s) => s.c === 'Z')
      && segments.filter((s) => s.c === 'M').length === 1 && segments[0]?.c === 'M' && w >= h;
    return { kind: lips ? 'line' : 'stretch', segments, box, fill };
  });
  return {
    kinds: parts.map((part) => part.kind),
    morphable: !shapes.some((shape) => shape.tag === 'text'),
    parts,
  };
}

/**
 * The lower hull of a line's points (y down: the hull seen from below), as a function of x: the
 * smallest function bulging downwards that is nowhere above the points. It equals a smile or a flat
 * line and spans an arch or a wave's crests with straight runs. Andrew's monotone chain over the
 * points sorted by x; x outside the points takes the end values. Never above max y.
 */
function lowerHull(points: ReadonlyArray<Pt>): (x: number) => number {
  const sorted = [...points].sort((p, q) => p[0] - q[0] || q[1] - p[1]);
  const hull: Pt[] = [];
  for (const p of sorted) {
    if (hull.length && hull.at(-1)![0] === p[0]) continue; // the lowest point per x came first
    // Keep the turn convex towards +y: pop while the last two and p turn the other way.
    while (hull.length >= 2) {
      const [a, b] = [hull.at(-2)!, hull.at(-1)!];
      const cross = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
      if (cross >= 0) hull.pop(); else break;
    }
    hull.push(p);
  }
  return (x) => {
    if (x <= hull[0]![0]) return hull[0]![1];
    for (let i = 1; i < hull.length; i++) {
      const [x0, y0] = hull[i - 1]!, [x1, y1] = hull[i]!;
      if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
    return hull.at(-1)![1];
  };
}

/** Below this an opening is closed: the line keeps its plain, unfilled drawing. */
const OPEN_EPSILON = 1e-3;

/**
 * The attributes each mouth shape takes at an aperture (null: write nothing), in drawing order. At
 * rest every shape is its drawing; never a stroke width or a transform.
 */
export function mouthFrame(mouth: PreparedMouth, { open, press }: Aperture): Array<Record<string, string> | null> {
  const depth = MOUTH_OPEN_DEPTH * open;
  return mouth.parts.map((part): Record<string, string> | null => {
    switch (part.kind) {
      case 'static': return null;
      case 'ellipse': {
        const rx = part.rx * (1 - MOUTH_PRESS.narrow * press) + depth * MOUTH_OVAL_WIDEN;
        const ry = part.ry * (1 - MOUTH_PRESS.flat * press) + depth / 2;
        return { cx: num(part.cx), cy: num(part.cy + depth / 2), rx: num(rx), ry: num(ry) };
      }
      case 'stretch': {
        const pressed = press > 0 ? mapSegments(part.segments, pressMap(part.box, press)) : part.segments;
        if (depth <= 0) return { d: formatPath(pressed) };
        const top = part.box.minY, h = part.box.maxY - part.box.minY;
        const k = h > 0 ? 1 + depth / h : 1;
        return { d: formatPath(mapSegments(pressed, ([x, y]) => [x, top + (y - top) * k])) };
      }
      case 'line': {
        const upper = press > 0 ? mapSegments(part.segments, pressMap(part.box, press)) : part.segments;
        const d = formatPath(upper);
        if (open < OPEN_EPSILON) return { d, fill: part.fill };
        // The lower lip: the upper one, sampled, moved `open` of the way to its lower hull (a smooth
        // bottom under a wave or an arch) and dropped by a parabola that is 0 at the corners and the
        // full depth in the middle; the outline goes along the upper lip and back along the lower.
        const samples = sampleSegments(upper, MOUTH_SAMPLES_PER_SEGMENT);
        const { minX, maxX } = boxOf(samples);
        const cx = (minX + maxX) / 2, hw = (maxX - minX) / 2;
        const hull = lowerHull(samples);
        const lower = samples.map(([x, y]): Pt =>
          [x, y + Math.min(1, open) * (hull(x) - y) + depth * Math.max(0, 1 - ((x - cx) / hw) ** 2)]);
        return { d: `${d} L${lower.reverse().map(pt).join(' L')} Z`, fill: 'currentColor' };
      }
    }
  });
}
