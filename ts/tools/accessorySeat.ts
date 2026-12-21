import { AVATAR_FRAMING } from '../src/core/avatarFraming.js';
import { AVATAR_ACCESSORY_TABLE } from '../src/core/avatarAccessories.js';
import type { AvatarShapeId } from '../src/core/avatarShapes.js';
import { AVATAR_SHAPE_TABLE } from '../src/avatar/shapes.js';
import {
  ACCESSORY_EYE_BOX, ACCESSORY_WEAR, BOX_PER_FACE_UNIT, TRACK_STEPS, rollTrackPhase, type AccessoryWear, type BodyAccessoryId,
} from '../src/avatar/accessoryWear.js';
import { rollEase } from '../src/cube/cubeGeometry.js';
import {
  type BuiltMesh, type Lod, type M3, type StageSdf, type V3, RX, RZ, add3, apply3, buildScarf, colsOf, cross3, deg, dot3, frameUp,
  gradAt, icosphere, lerp3, mul3, norm3, outlineAt, rotAxis3, scl3, sub3, transpose3,
} from './accessoryBuild.js';

/*
 * Seating the body accessories on the bodies (docs/design.md, "Body accessories: baked anchors and
 * tracks"), ported from the approved accessories prototype (not in this repository: `seatHat`,
 * `seatFlat`, `mountFor` and the helpers above them), and the bake's checks. Everything is placed by
 * asking the body's own distance function (`shapes.ts`, exact, in box units; read here in the
 * prototype's stage units, `stageSdf`), so it works on any shape and at any moment of a roll: a hat is
 * lowered along its axis until its rim touches, a bow is pushed out until nothing of it is inside, a
 * scarf follows the body's outline at the neck.
 *
 * A mount is where and how an accessory sits: a point `p`, a frame `O` (a rotation, columns x, y, z) and a
 * scale `s` (x, y, z), so a point q of the accessory is at p + O · diag(s) · q. The scarf has no mount: it
 * is built on each body in place.
 *
 * Beyond the prototype:
 * - **The eyes.** The face is drawn over the body and its accessories, so an accessory under an eye
 *   would show through it. `eyeOverlap` tests the accessory's projected triangles against the eyes'
 *   boxes (`ACCESSORY_EYE_BOX`); a hat or the sprout is lifted along its axis until it clears, at rest
 *   and wherever a roll takes it (the cube's top-hat brim crossed the eyes mid-roll in the prototype).
 * - **The bow** must not face the viewer flat-on (`BOW_FLAT_ON_DEG`): on a body where its own place does
 *   (the pyramid's square base), the bake tries the body's other places (`AccessoryWear.bow`) and keeps
 *   the first that passes every check.
 */

/** The prototype's stage units per box unit. */
export const STAGE = 0.01;

// ── The bodies ─────────────────────────────────────────────────────────────────────────────────

export interface Body {
  id: AvatarShapeId;
  /** The distance function in stage units, the body's own frame. */
  sdf: StageSdf;
  rest: M3;
  /** The face layout in stage units (`s` as it is). */
  face: { s: number; y: number; d: number };
  wear: AccessoryWear;
  /** The body's bounding-box centre (own frame) and its lowest point at rest (stage units). */
  cen0: V3;
  bottom: number;
}

const BAKE_ICO = icosphere(5);

/** The shape in stage units, with the prototype's `bake` for its centre and its lowest point. */
export function bodyOf(id: AvatarShapeId): Body {
  const shape = AVATAR_SHAPE_TABLE[id], box = 1 / STAGE;
  const sdf: StageSdf = (p) => shape.sdf(p[0] * box, p[1] * box, p[2] * box) * STAGE;
  const rest = shape.rest.map((row) => [...row]) as M3;
  const lo: V3 = [1, 1, 1], hi: V3 = [-1, -1, -1];
  let bottom = 1;
  for (const d of BAKE_ICO.V) {
    let t = 0.8;
    for (let k = 0; k < 120; k++) { const s = sdf(scl3(d, t)); if (s < 2e-5) break; t -= s * 0.9; if (t <= 0.004) { t = 0.004; break; } }
    const p = scl3(d, t);
    for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a]!, p[a]!); hi[a] = Math.max(hi[a]!, p[a]!); }
    bottom = Math.min(bottom, apply3(rest, p)[1]);
  }
  const wear = ACCESSORY_WEAR[id];
  return {
    id, sdf, rest, wear,
    face: { s: shape.face.s, y: shape.face.y * STAGE, d: shape.face.d * STAGE },
    cen0: lerp3(lo, hi, 0.5), bottom,
  };
}

/** The body's distance under the orientation B (view space). */
export const sdfUnder = (body: Body, B: M3): StageSdf => { const Bt = transpose3(B); return (p) => body.sdf(apply3(Bt, p)); };

// ── Seating (the prototype's) ──────────────────────────────────────────────────────────────────

export interface Mount { p: V3; O: M3; s: V3 }

/** Distance along d from o to the first surface (sphere tracing), or null. */
function hitAlong(f: StageSdf, o: V3, d: V3, maxT = 1.6): number | null {
  let t = 0;
  for (let i = 0; i < 200; i++) { const s = f(add3(o, scl3(d, t))); if (s < 2e-4) return t; t += Math.max(s * 0.85, 3e-4); if (t > maxT) return null; }
  return t;
}

/** The surface point along a ray from the centre `c` in direction `d`, found from outside. */
export const surfaceFrom = (f: StageSdf, c: V3, d: V3): V3 => { const t = hitAlong(f, add3(c, scl3(d, 0.9)), scl3(d, -1)); return add3(c, scl3(d, 0.9 - (t ?? 0.9))); };

const colOf = (O: M3, j: number): V3 => [O[0][j]!, O[1][j]!, O[2][j]!];

export interface HatSpec {
  r: number;
  contacts: ReadonlyArray<readonly [number, number]>;
  depth: number;
  fit: readonly [number, number];
  hIn: number;
  tilt: number;
  settle: number;
  sink: number;
  soft: boolean;
}

/** A hat: rings of (radius, height) on the hat that may touch the body; the lowest place where none of
 *  them is inside is where it sits. */
export function seatHat(f: StageSdf, cen: V3, up: V3, spec: HatSpec): Mount {
  let u = up;
  const p0 = surfaceFrom(f, cen, u);                                    // where its axis meets the body
  // Soft hats fit the head they sit on: the size of the body a little below its top.
  let s = 1;
  if (spec.fit[0] !== spec.fit[1]) {
    const O = frameUp(u), ax = colOf(O, 0), az = colOf(O, 2), c = sub3(p0, scl3(u, spec.depth));
    let rho = 0;
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; rho += outlineAt(f, c, add3(scl3(ax, Math.cos(a)), scl3(az, Math.sin(a))), 0.5); }
    s = Math.min(spec.fit[1], Math.max(spec.fit[0], rho / 8 / spec.r));
  }
  // Settle: tilt the hat until its rim follows the surface under it, as a hat on a slope sits on the slope.
  const r = spec.r * s, NS = 12;
  for (let k = 0; k < 3 && spec.settle; k++) {
    const O = frameUp(u), ax = colOf(O, 0), az = colOf(O, 2), ts: number[] = [];
    for (let i = 0; i < NS; i++) {
      const a = 2 * Math.PI * i / NS, q = add3(scl3(ax, r * Math.cos(a)), scl3(az, r * Math.sin(a)));
      let t = 0.3; while (t > -0.5 && f(add3(add3(p0, scl3(u, t)), q)) > -spec.sink) t -= 0.01;
      ts.push(t);
    }
    const top = Math.max(...ts), cl = ts.map((t) => Math.max(t, top - 0.06));   // a rim hanging past an edge does not pull it over
    let A = 0, B = 0;
    cl.forEach((t, i) => { const a = 2 * Math.PI * i / NS; A += t * Math.cos(a) * 2 / NS; B += t * Math.sin(a) * 2 / NS; });
    u = norm3(sub3(u, add3(scl3(ax, A / r * spec.settle), scl3(az, B / r * spec.settle))));
  }
  const maxDev = deg(38), dev = Math.acos(Math.min(1, dot3(u, up)));
  if (dev > maxDev) { const ax = norm3(cross3(up, u)); u = apply3(rotAxis3(ax, maxDev), up); }
  if (spec.tilt) u = apply3(RZ(spec.tilt), u);
  const O = frameUp(u), ax = colOf(O, 0), az = colOf(O, 2);
  const ringPts: V3[] = [];
  for (const [rr, h] of spec.contacts) {
    for (let i = 0; i < 16; i++) {
      const a = i * Math.PI / 8;
      ringPts.push(add3(add3(scl3(ax, rr * s * Math.cos(a)), scl3(az, rr * s * Math.sin(a))), scl3(u, h * s)));
    }
  }
  const touch = (t: number): number => { let m = 1; const c = add3(p0, scl3(u, t)); for (const q of ringPts) m = Math.min(m, f(add3(c, q))); return m; };
  let t = 0.3; while (t > -0.5 && touch(t) > -spec.sink) t -= 0.01;
  let lo = t, hi = t + 0.01;
  for (let i = 0; i < 8; i++) { const m = (lo + hi) / 2; if (touch(m) > -spec.sink) hi = m; else lo = m; }
  t = (lo + hi) / 2;
  // What of the body is under the hat must fit inside it: a soft hat stretches, a stiff one rides higher.
  let sy = s; const need = -t;                                          // the top of the body is at t = 0
  if (need > spec.hIn * s) { if (spec.soft) sy = need / spec.hIn * 1.06; else t = -spec.hIn * s; }
  return { p: add3(p0, scl3(u, t)), O, s: [s, sy, s] };
}

/** Something lying on the surface (a bow, a bow tie): its back on the body, pushed out until no part of
 *  it is inside. */
export function seatFlat(f: StageSdf, at: V3, outHint: V3, roll: number, samples: readonly V3[], face = 0.35): Mount {
  const n = gradAt(f, at), z = norm3(lerp3(n, outHint, face)), up0 = apply3(RZ(roll), [0, 1, 0]);
  const y = norm3(sub3(up0, scl3(z, dot3(up0, z))));
  const x = cross3(y, z), O = colsOf(x, y, z);
  let p = at;
  for (let k = 0; k < 6; k++) {
    let worst = 0;
    for (const q of samples) worst = Math.max(worst, -f(add3(p, apply3(O, q))));
    if (worst < 1e-4) break;
    p = add3(p, scl3(z, worst + 0.001));
  }
  return { p, O, s: [1, 1, 1] };
}

// ── The accessories' seating specs (the prototype's `ACC`) ─────────────────────────────────────

export type SeatSpec =
  | { kind: 'hat'; hat: HatSpec }
  | { kind: 'bow'; ang: number; front: number; roll: number; samples: readonly V3[] }
  | { kind: 'sprout'; tilt: number; size: number }
  | { kind: 'bowtie'; samples: readonly V3[] }
  | { kind: 'scarf' };

export const SEAT_SPECS: Readonly<Record<BodyAccessoryId, SeatSpec>> = {
  copa: { kind: 'hat', hat: { r: 0.099, contacts: [[0.099, 0], [0.183, 0.01]], depth: 0.05, fit: [1, 1], hIn: 0.18, tilt: deg(-4), settle: 0.7, sink: 0.006, soft: false } },
  gorro: { kind: 'hat', hat: { r: 0.13, contacts: [[0.13, 0]], depth: 0.075, fit: [0.7, 1.2], hIn: 0.15, tilt: deg(4), settle: 1, sink: 0.012, soft: true } },
  boina: { kind: 'hat', hat: { r: 0.115, contacts: [[0.115, 0], [0.18, 0.012]], depth: 0.05, fit: [0.85, 1.12], hIn: 0.06, tilt: deg(-4), settle: 1, sink: 0.01, soft: true } },
  corona: { kind: 'hat', hat: { r: 0.086, contacts: [[0.086, 0]], depth: 0.04, fit: [0.8, 1.05], hIn: 0.08, tilt: deg(7), settle: 0.8, sink: 0.006, soft: false } },
  lazo: {
    kind: 'bow', ang: deg(27), front: deg(18), roll: deg(24),
    samples: [[0, 0, -0.012], [0.07, 0.014, -0.012], [-0.07, 0.014, -0.012], [0.095, 0.024, -0.004], [-0.095, 0.024, -0.004], [0.05, -0.024, -0.012], [-0.05, -0.024, -0.012]],
  },
  brote: { kind: 'sprout', tilt: deg(-6), size: 1.5 },
  pajarita: {
    kind: 'bowtie',
    samples: [[0, 0, -0.008], [0.062, 0.015, -0.013], [-0.062, 0.015, -0.013], [0.062, -0.015, -0.013], [-0.062, -0.015, -0.013], [0.088, 0, -0.006], [-0.088, 0, -0.006]],
  },
  bufanda: { kind: 'scarf' },
};

/** How far the sprout's foot goes into the body. */
export const SINK_STEM = 0.016;

/** The lowest a scarf's tail may hang once the body is framed (box units below the box's centre). */
export const SCARF_FLOOR = 45;

/** The neck: where neckwear sits on a body (the prototype's `yN`). */
export const neckOf = (body: Body): number => Math.max(-body.face.y - 0.152 * body.face.s, body.bottom + 0.11);

/** Where the eyes' centres are (stage units, view space at rest, y up) and how far a box reaches round each. */
export function eyeBoxes(body: Body, grow = 0): Array<{ x0: number; x1: number; y0: number; y1: number }> {
  const e = ACCESSORY_EYE_BOX, u = BOX_PER_FACE_UNIT * STAGE * body.face.s;
  const cy = -body.face.y - e.eyeY * u, hx = (e.half + grow) * u, hy = (e.half + grow) * u;
  return [-1, 1].map((side) => ({ x0: side * e.eyeX * u - hx, x1: side * e.eyeX * u + hx, y0: cy - hy, y1: cy + hy }));
}

/** The bow's place on a body: its own, or one of the body's (`AccessoryWear.bow`). */
export interface BowPlace { name: string; ang: number; front: number }
export const OWN_BOW: BowPlace = { name: 'own', ang: deg(27), front: deg(18) };

/** One body's mount for one accessory, the body under the orientation B in the accessory's frame (the
 *  prototype's `mountFor`). The scarf comes back as its mesh, in place. */
export function mountFor(
  acc: BodyAccessoryId, body: Body, B: M3, lod: Lod, bow: BowPlace = OWN_BOW, clears?: (m: Mount, f: StageSdf) => boolean,
): { mount: Mount } | { geo: BuiltMesh } {
  const spec = SEAT_SPECS[acc], f = sdfUnder(body, B), lay = body.face, yN = neckOf(body);
  let cen = apply3(B, body.cen0);
  if (body.wear.anchorZ !== undefined && AVATAR_ACCESSORY_TABLE[acc].slot === 'head') cen = [cen[0], cen[1], body.wear.anchorZ * STAGE];
  const up = body.wear.up as V3;
  switch (spec.kind) {
    case 'hat': {
      const settle = body.wear.settle;
      return { mount: seatHat(f, cen, up, settle !== undefined ? { ...spec.hat, settle: spec.hat.settle * settle } : spec.hat) };
    }
    case 'sprout': {
      const u = apply3(RZ(spec.tilt), up), p0 = surfaceFrom(f, cen, u), k = spec.size;
      return { mount: { p: sub3(p0, scl3(u, SINK_STEM)), O: frameUp(u), s: [k, k, k] } };
    }
    case 'bow': {
      // Up the side of the head, but never under an eye (the face is drawn over it): slide it up until it
      // clears (the prototype's circle round the eye), then on until its outline clears the eyes' boxes.
      const u = 0.00693 * lay.s, eye: [number, number] = [-24 * u, -lay.y + 12 * u], clear = 15 * u + 0.075;
      const seatAt = (ang: number): { at: V3; mount: Mount } => {
        const d = norm3(apply3(RZ(ang), apply3(RX(bow.front), up))), at = surfaceFrom(f, cen, d);
        return { at, mount: seatFlat(f, at, [0, 0, 1], spec.roll, spec.samples, 0.6) };
      };
      let ang = bow.ang, seated = seatAt(ang);
      for (let k = 0; k < 8; k++) {
        if (Math.hypot(seated.at[0] - eye[0], seated.at[1] - eye[1]) > clear || ang < deg(6)) break;
        ang -= deg(4); seated = seatAt(ang);
      }
      while (clears && !clears(seated.mount, f) && ang >= deg(6)) { ang -= deg(4); seated = seatAt(ang); }
      return { mount: seated.mount };
    }
    case 'bowtie': {
      const at = surfaceFrom(f, [cen[0], yN, cen[2]], [0, 0, 1]);
      return { mount: seatFlat(f, at, [0, 0, 1], 0, spec.samples) };
    }
    case 'scarf': return { geo: buildScarf(f, cen, yN, lod, -SCARF_FLOOR * STAGE / AVATAR_FRAMING[body.id].zoom) };
  }
}

/** The body turned ψ about its rest frame's axis j: a track's sample (`rollTrackPhase`). */
export const trackPose = (body: Body, j: number, psi: number): M3 => {
  const e: V3 = [0, 0, 0]; e[j] = 1;
  return mul3(body.rest, rotAxis3(e, psi));
};
export const trackPsi = (k: number): number => k * (Math.PI / 2) / TRACK_STEPS;

// ── Mounts as quaternions, and between track samples ───────────────────────────────────────────

/** A rotation matrix's unit quaternion [w, x, y, z], w ≥ 0. */
export function quatOf(O: M3): [number, number, number, number] {
  const [[m00, m01, m02], [m10, m11, m12], [m20, m21, m22]] = O, tr = m00 + m11 + m22;
  let q: [number, number, number, number];
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [s / 4, (m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s]; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [(m21 - m12) / s, s / 4, (m01 + m10) / s, (m02 + m20) / s]; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m02 - m20) / s, (m01 + m10) / s, s / 4, (m12 + m21) / s]; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m10 - m01) / s, (m02 + m20) / s, (m12 + m21) / s, s / 4]; }
  const n = Math.hypot(...q) * (q[0] < 0 ? -1 : 1);
  return q.map((v) => v / n) as [number, number, number, number];
}

export function matOf(q: readonly number[]): M3 {
  const n = Math.hypot(q[0]!, q[1]!, q[2]!, q[3]!) || 1, [w, x, y, z] = q.map((v) => v / n) as [number, number, number, number];
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
    [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
  ];
}

/** A mount between two track samples: the point and the scale straight, the rotation along the shorter
 *  way (normalised linear blend of the quaternions). */
export function blendMount(a: Mount, b: Mount, t: number): Mount {
  const qa = quatOf(a.O), qb = quatOf(b.O), sign = qa.reduce((s, v, i) => s + v * qb[i]!, 0) < 0 ? -1 : 1;
  return { p: lerp3(a.p, b.p, t), O: matOf(qa.map((v, i) => v + (sign * qb[i]! - v) * t)), s: lerp3(a.s, b.s, t) };
}

// ── Checks ─────────────────────────────────────────────────────────────────────────────────────

/** A mesh placed by a mount (or in place), as view-space points. */
export function placed(mesh: BuiltMesh, m: Mount | null, frame: M3 | null = null): V3[] {
  const out: V3[] = [];
  for (let i = 0; i < mesh.pos.length; i += 3) {
    const q: V3 = [mesh.pos[i]!, mesh.pos[i + 1]!, mesh.pos[i + 2]!];
    let v = m ? add3(m.p, apply3(m.O, [q[0] * m.s[0], q[1] * m.s[1], q[2] * m.s[2]])) : q;
    if (frame) v = apply3(frame, v);
    out.push(v);
  }
  return out;
}

/** Whether a triangle's xy projection meets an axis-aligned box (separating axes). */
function triMeetsBox(a: V3, b: V3, c: V3, box: { x0: number; x1: number; y0: number; y1: number }): boolean {
  const xs = [a[0], b[0], c[0]], ys = [a[1], b[1], c[1]];
  if (Math.max(...xs) < box.x0 || Math.min(...xs) > box.x1 || Math.max(...ys) < box.y0 || Math.min(...ys) > box.y1) return false;
  const corners: Array<[number, number]> = [[box.x0, box.y0], [box.x1, box.y0], [box.x1, box.y1], [box.x0, box.y1]];
  const pts = [a, b, c];
  for (let i = 0; i < 3; i++) {
    const p = pts[i]!, q = pts[(i + 1) % 3]!, nx = q[1] - p[1], ny = p[0] - q[0];
    const tri = pts.map((r) => r[0] * nx + r[1] * ny), bx = corners.map(([x, y]) => x * nx + y * ny);
    if (Math.max(...tri) < Math.min(...bx) || Math.min(...tri) > Math.max(...bx)) return false;
  }
  return true;
}

/** Whether a point is hidden from the viewer by the body (`f`, in the same frame): the line of sight
 *  from it towards +z meets the body. */
export function hiddenByBody(p: V3, f: StageSdf): boolean {
  let t = 0.004;
  for (let i = 0; i < 160 && t < 1; i++) {
    const s = f([p[0], p[1], p[2] + t]);
    if (s < 1e-4) return true;
    t += Math.max(s * 0.9, 5e-4);
  }
  return false;
}

/** How many of the placed mesh's triangles meet an eye box (0: clear). A triangle the body hides from
 *  the viewer (its centre behind the body, `f` in the same frame) does not count: the back of a scarf.
 *  `grow`: the boxes grow by this many face units each way. */
export function eyeOverlap(points: readonly V3[], tri: readonly number[], body: Body, f: StageSdf, grow = 0): number {
  const boxes = eyeBoxes(body, grow);
  let hits = 0;
  for (let t = 0; t < tri.length; t += 3) {
    const a = points[tri[t]!]!, b = points[tri[t + 1]!]!, c = points[tri[t + 2]!]!;
    if (boxes.some((box) => triMeetsBox(a, b, c, box)) && !hiddenByBody(scl3(add3(add3(a, b), c), 1 / 3), f)) hits++;
  }
  return hits;
}

/**
 * How deep the accessory's outside goes into the body (stage units, 0 when not at all): the deepest
 * vertex whose normal faces out of the body (it would show if it were not inside). An accessory's
 * underside and the floor of a hat sit inside the head on purpose; they face into it and do not count.
 */
export function penetration(mesh: BuiltMesh, m: Mount | null, f: StageSdf): number {
  const pts = placed(mesh, m);
  let deepest = 0;
  for (let i = 0; i < pts.length; i++) {
    const d = -f(pts[i]!);
    if (d <= deepest) continue;
    const n: V3 = [mesh.nrm[i * 3]!, mesh.nrm[i * 3 + 1]!, mesh.nrm[i * 3 + 2]!];
    const nv = m ? norm3(apply3(m.O, [n[0] / m.s[0], n[1] / m.s[1], n[2] / m.s[2]])) : n;
    if (dot3(nv, gradAt(f, pts[i]!)) > PENETRATION_FACING) deepest = d;
  }
  return deepest;
}

/** A vertex faces out of the body when its normal and the body's are closer than about 72°. */
export const PENETRATION_FACING = 0.3;

/** The bow faces the viewer flat-on when its face turns less than this from the line of sight. */
export const BOW_FLAT_ON_DEG = 12;
export const bowFacing = (m: Mount): number => Math.acos(Math.min(1, Math.max(-1, m.O[2][2]))) * 180 / Math.PI;

/** Whether the bow's centre can be seen: nothing of the body between it and the viewer. */
export function bowVisible(m: Mount, f: StageSdf): boolean {
  for (let t = 0.02; t < 1; t += 0.005) if (f(add3(m.p, [0, 0, t])) < 0) return false;
  return true;
}

/** The rolls a body's tracks serve, per rest-frame axis: a quarter or half turn either way. */
export const TRACK_ANGLES = [Math.PI / 2, -Math.PI / 2, Math.PI, -Math.PI] as const;
/** How finely the eye check walks each roll. */
export const ROLL_CHECK_STEPS = 64;

/** One moment of a roll on a track: which samples it lies between, and the tip. */
export interface RollMoment { j: 0 | 1 | 2; at: number; tip: M3; angle: number; q: number }

/** Every moment the eye check looks at, for a body whose tracks serve its rolls (base = rest, the axis
 *  e_j itself: by `rollTrackPhase` every other base and axis sign lands on one of these). */
export function rollMoments(body: Body): RollMoment[] {
  const out: RollMoment[] = [];
  for (const j of [0, 1, 2] as const) {
    const axis: V3 = [0, 0, 0]; axis[j] = 1;
    for (const angle of TRACK_ANGLES) {
      for (let i = 0; i <= ROLL_CHECK_STEPS; i++) {
        const q = i / ROLL_CHECK_STEPS, phase = rollTrackPhase(body.rest, body.rest, axis, angle, rollEase(q), q);
        out.push({ j: phase.axis, at: phase.at, tip: phase.tip.map((row) => [...row]) as M3, angle, q });
      }
    }
  }
  return out;
}

/**
 * Whether a mesh is closed: welded by position (a part's copy of a vertex another part also uses is the
 * same point), every edge has exactly two triangles, running it in opposite directions, no triangle is
 * degenerate, and every connected piece encloses a positive volume (its triangles face out). So the
 * accessory can be drawn one-sided, and a renderer's back-face cull never opens a hole in it.
 */
export function closedCheck(mesh: BuiltMesh): { closed: boolean; pieces: number; problem: string | null } {
  const key = new Map<string, number>(), weld: number[] = [];
  for (let i = 0; i < mesh.pos.length / 3; i++) {
    const k = [0, 1, 2].map((c) => Math.round(mesh.pos[i * 3 + c]! * 1e7)).join(',');
    if (!key.has(k)) key.set(k, key.size);
    weld.push(key.get(k)!);
  }
  const edges = new Map<string, number>(), n = key.size, parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]!]!; i = parent[i]!; } return i; };
  for (let t = 0; t < mesh.tri.length; t += 3) {
    const c = [0, 1, 2].map((k) => weld[mesh.tri[t + k]!]!);
    if (c[0] === c[1] || c[1] === c[2] || c[0] === c[2]) return { closed: false, pieces: 0, problem: `triangle ${t / 3} has two corners at one point` };
    const p = c.map((v) => [0, 1, 2].map((k) => mesh.pos[mesh.tri[t + c.indexOf(v)]! * 3 + k]!));
    if (Math.hypot(...cross3(sub3(p[1]!, p[0]!), sub3(p[2]!, p[0]!))) < 1e-12) return { closed: false, pieces: 0, problem: `triangle ${t / 3} has no area` };
    for (let k = 0; k < 3; k++) {
      const a = c[k]!, b = c[(k + 1) % 3]!, e = `${a}>${b}`;
      edges.set(e, (edges.get(e) ?? 0) + 1);
      parent[find(a)] = find(b);
    }
  }
  for (const [e, count] of edges) {
    const [a, b] = e.split('>');
    if (count !== 1) return { closed: false, pieces: 0, problem: `edge ${e} is used ${count} times one way` };
    if (edges.get(`${b}>${a}`) !== 1) return { closed: false, pieces: 0, problem: `edge ${e} has no triangle the other way (open)` };
  }
  // Each piece's signed volume (the divergence theorem over its triangles).
  const volume = new Map<number, number>();
  for (let t = 0; t < mesh.tri.length; t += 3) {
    const p = [0, 1, 2].map((k) => [0, 1, 2].map((c) => mesh.pos[mesh.tri[t + k]! * 3 + c]!));
    const root = find(weld[mesh.tri[t]!]!);
    volume.set(root, (volume.get(root) ?? 0) + dot3(p[0]!, cross3(p[1]!, p[2]!)) / 6);
  }
  for (const [root, v] of volume) if (!(v > 0)) return { closed: false, pieces: volume.size, problem: `a piece (vertex ${root}) faces inwards (volume ${v})` };
  return { closed: true, pieces: volume.size, problem: null };
}
