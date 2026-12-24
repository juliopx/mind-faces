/*
 * The body accessories' meshes (docs/design.md, "Body accessories: baked anchors and tracks"), ported
 * from the approved accessories prototype (not in this repository: `Mesh`, `lathe`, `blob`, `tube`, the
 * `build*` functions and `scarfGeo`). Pure: the bake (`accessory-bake.ts`) seats them
 * (`accessorySeat.ts`) and writes them (`accessoryBakeOutputs.ts`).
 *
 * Units: the prototype's stage units (the box is 1 across, y up, z towards the viewer), number for
 * number; the outputs scale them to box units (× 100).
 *
 * Changes from the prototype, so that every part is a closed surface a renderer can draw one-sided:
 * - the open lathes are closed: the hat band and the beanie's cuff loop back on themselves (a ring
 *   with an inside), and the beanie's crown has a floor;
 * - the sprout's stem has a cap at its foot, and its leaves are thin solids (a diamond section, sharp
 *   at the rim, `LEAF_THICKNESS` thick at the rib) instead of two-sided sheets;
 * - the hair bow's tails are slabs `RIBBON_THICKNESS` thick; the scarf's tails are capped at the knot.
 * Each mesh comes in two levels of detail: `web` (the web and the desktop library: round at the size of a phone's or a car's screen; not yet
 * the scarf, whose vertices are baked for every body and pose) and
 * `watch` (head ≤ 200 triangles, neck ≤ 250: fewer sides, coarser balls for the small blobs).
 */

export type V3 = [number, number, number];
export type Lod = 'web' | 'watch';
export const LODS: readonly Lod[] = ['web', 'watch'];

/** What colour a part takes (`accessoryColours`). */
export type PartRole = 'main' | 'dark' | 'accent';
export const PART_ROLES: readonly PartRole[] = ['main', 'dark', 'accent'];

export interface PartSpec {
  name: string;
  role: PartRole;
  /** How much of the hat's sway it takes, and a second bend about its own pivot (block 5). */
  flex?: number;
  flex2?: number;
  /** Stage units, the accessory's own frame. */
  pivot?: V3;
}

/** A built mesh: per-vertex part, each vertex in one part only (a vertex two parts share is copied). */
export interface BuiltMesh {
  /** Stage units, 3 per vertex. */
  pos: number[];
  /** Unit, 3 per vertex. */
  nrm: number[];
  /** The part of each vertex. */
  part: number[];
  /** 3 per triangle, counter-clockwise seen from outside; grouped by part, in part order. */
  tri: number[];
  parts: PartSpec[];
}

// ── Vectors ────────────────────────────────────────────────────────────────────────────────────

export const add3 = (a: readonly number[], b: readonly number[]): V3 => [a[0]! + b[0]!, a[1]! + b[1]!, a[2]! + b[2]!];
export const sub3 = (a: readonly number[], b: readonly number[]): V3 => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!];
export const scl3 = (a: readonly number[], s: number): V3 => [a[0]! * s, a[1]! * s, a[2]! * s];
export const dot3 = (a: readonly number[], b: readonly number[]): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
export const cross3 = (a: readonly number[], b: readonly number[]): V3 =>
  [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
export const lerp3 = (a: readonly number[], b: readonly number[], t: number): V3 =>
  [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t, a[2]! + (b[2]! - a[2]!) * t];
export const norm3 = (v: readonly number[]): V3 => { const n = Math.hypot(v[0]!, v[1]!, v[2]!) || 1; return [v[0]! / n, v[1]! / n, v[2]! / n]; };

/** Row-major 3×3, as `cubeMatrix.ts`. */
export type M3 = [V3, V3, V3];
export const apply3 = (M: readonly (readonly number[])[], v: readonly number[]): V3 =>
  [dot3(M[0]!, v), dot3(M[1]!, v), dot3(M[2]!, v)];
export const mul3 = (A: readonly (readonly number[])[], B: readonly (readonly number[])[]): M3 =>
  [0, 1, 2].map((i) => [0, 1, 2].map((j) => A[i]![0]! * B[0]![j]! + A[i]![1]! * B[1]![j]! + A[i]![2]! * B[2]![j]!)) as M3;
export const transpose3 = (M: readonly (readonly number[])[]): M3 =>
  [[M[0]![0]!, M[1]![0]!, M[2]![0]!], [M[0]![1]!, M[1]![1]!, M[2]![1]!], [M[0]![2]!, M[1]![2]!, M[2]![2]!]];
export function rotAxis3(axis: readonly number[], a: number): M3 {
  const [x, y, z] = axis as V3, c = Math.cos(a), s = Math.sin(a), t = 1 - c;
  return [[t * x * x + c, t * x * y - s * z, t * x * z + s * y], [t * x * y + s * z, t * y * y + c, t * y * z - s * x], [t * x * z - s * y, t * y * z + s * x, t * z * z + c]];
}
export const RX = (a: number): M3 => rotAxis3([1, 0, 0], a);
export const RY = (a: number): M3 => rotAxis3([0, 1, 0], a);
export const RZ = (a: number): M3 => rotAxis3([0, 0, 1], a);
export const colsOf = (x: V3, y: V3, z: V3): M3 => [[x[0], y[0], z[0]], [x[1], y[1], z[1]], [x[2], y[2], z[2]]];
export const deg = (d: number): number => d * Math.PI / 180;

// ── Unit balls ─────────────────────────────────────────────────────────────────────────────────

export interface Ball { V: V3[]; F: Array<[number, number, number]> }

/** The prototype's icosphere (the same vertices and faces as `avatarBake.ts`'s). */
export function icosphere(level: number): Ball {
  const t = (1 + Math.sqrt(5)) / 2;
  const V: V3[] = ([[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]] as V3[]).map(norm3);
  let F: Array<[number, number, number]> = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let l = 0; l < level; l++) {
    const mid = new Map<number, number>(), G: Array<[number, number, number]> = [];
    const m = (a: number, b: number): number => {
      const k = a < b ? a * 65536 + b : b * 65536 + a;
      if (!mid.has(k)) { mid.set(k, V.length); V.push(norm3(add3(V[a]!, V[b]!))); }
      return mid.get(k)!;
    };
    for (const [a, b, c] of F) { const ab = m(a, b), bc = m(b, c), ca = m(c, a); G.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
    F = G;
  }
  return { V, F };
}

/** A ball of `around` meridians and `rings` − 1 parallels, its poles on x (the watch's lobes). */
export function uvBall(around: number, rings: number): Ball {
  const V: V3[] = [[-1, 0, 0]], F: Array<[number, number, number]> = [];
  for (let i = 1; i < rings; i++) {
    const th = Math.PI * i / rings;
    for (let j = 0; j < around; j++) { const a = 2 * Math.PI * j / around; V.push([-Math.cos(th), Math.sin(th) * Math.cos(a), Math.sin(th) * Math.sin(a)]); }
  }
  V.push([1, 0, 0]);
  const at = (i: number, j: number): number => 1 + (i - 1) * around + ((j % around) + around) % around, last = V.length - 1;
  for (let j = 0; j < around; j++) F.push([0, at(1, j), at(1, j + 1)]);
  for (let i = 1; i + 1 < rings; i++) for (let j = 0; j < around; j++) F.push([at(i, j), at(i + 1, j), at(i + 1, j + 1)], [at(i, j), at(i + 1, j + 1), at(i, j + 1)]);
  for (let j = 0; j < around; j++) F.push([last, at(rings - 1, j + 1), at(rings - 1, j)]);
  return { V, F };
}

/** The octahedron: the watch's pearls. */
export const OCTA: Ball = {
  V: [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]],
  F: [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]],
};

const ICO0 = icosphere(0), ICO1 = icosphere(1), ICO2 = icosphere(2);

// ── The mesh builder ───────────────────────────────────────────────────────────────────────────

/** The prototype's `Mesh`: vertices shared freely while building; `build()` computes the normals as
 *  the prototype does (area-weighted face normals summed at each vertex), then gives each part its own
 *  copy of any vertex another part also uses. */
export class Mesh {
  readonly v: V3[] = [];
  readonly t: Array<[number, number, number]> = [];
  readonly parts: Array<PartSpec & { start: number }> = [];

  part(spec: PartSpec): this { this.parts.push({ ...spec, start: this.t.length }); return this; }
  vert(p: V3): number { this.v.push(p); return this.v.length - 1; }

  /** A triangle facing `out` (so every normal points outwards, whatever order the corners came in). */
  tri(a: number, b: number, c: number, out?: readonly number[]): void {
    if (out) { const n = cross3(sub3(this.v[b]!, this.v[a]!), sub3(this.v[c]!, this.v[a]!)); if (dot3(n, out) < 0) [b, c] = [c, b]; }
    this.t.push([a, b, c]);
  }

  quad(a: number, b: number, c: number, d: number, out?: readonly number[]): void { this.tri(a, b, c, out); this.tri(a, c, d, out); }

  build(): BuiltMesh {
    const n = this.v.length, acc = new Float64Array(n * 3);
    for (const [a, b, c] of this.t) {
      const fn = cross3(sub3(this.v[b]!, this.v[a]!), sub3(this.v[c]!, this.v[a]!));
      for (const i of [a, b, c]) for (let k = 0; k < 3; k++) acc[i * 3 + k] = acc[i * 3 + k]! + fn[k]!;
    }
    const nrmOf = (i: number): V3 => norm3([acc[i * 3]!, acc[i * 3 + 1]!, acc[i * 3 + 2]!]);
    const out: BuiltMesh = { pos: [], nrm: [], part: [], tri: [], parts: this.parts.map(({ start: _start, ...spec }) => spec) };
    this.parts.forEach((p, pi) => {
      const end = this.parts[pi + 1]?.start ?? this.t.length, local = new Map<number, number>();
      const take = (i: number): number => {
        let j = local.get(i);
        if (j === undefined) {
          j = out.part.length; local.set(i, j);
          out.pos.push(...this.v[i]!); out.nrm.push(...nrmOf(i)); out.part.push(pi);
        }
        return j;
      };
      for (let t = p.start; t < end; t++) { const [a, b, c] = this.t[t]!; out.tri.push(take(a), take(b), take(c)); }
    });
    return out;
  }
}

/**
 * Revolves a profile [[r, y], …] about y (the prototype's `lathe`). The profile runs out along the bottom,
 * up the outside and back in along the top; r = 0 is a single point on the axis. `loop` joins the last
 * point back to the first: a ring with an inside.
 */
export function lathe(m: Mesh, profile: ReadonlyArray<readonly [number, number]>, n: number, xf: (p: V3) => V3 = (p) => p, loop = false): void {
  const rings = profile.map(([r, y]) => r < 1e-6 ? [m.vert(xf([0, y, 0]))] :
    Array.from({ length: n }, (_, j) => { const a = 2 * Math.PI * j / n; return m.vert(xf([r * Math.cos(a), y, r * Math.sin(a)])); }));
  const segs = loop ? profile.length : profile.length - 1;
  for (let i = 0; i < segs; i++) {
    const i1 = (i + 1) % profile.length;
    const A = rings[i]!, B = rings[i1]!, [r0, y0] = profile[i]!, [r1, y1] = profile[i1]!;
    const nx = y1 - y0, ny = -(r1 - r0);                                // the profile's outward normal (outside on the right)
    for (let j = 0; j < n; j++) {
      const a = 2 * Math.PI * (j + 0.5) / n, out: V3 = [nx * Math.cos(a), ny, nx * Math.sin(a)], j1 = (j + 1) % n;
      if (A.length === 1) m.tri(A[0]!, B[j]!, B[j1]!, xfDir(xf, out));
      else if (B.length === 1) m.tri(A[j]!, B[0]!, A[j1]!, xfDir(xf, out));
      else m.quad(A[j]!, B[j]!, B[j1]!, A[j1]!, xfDir(xf, out));
    }
  }
}

/** The prototype orients lathe triangles by the profile normal before the transform; every transform
 *  the builders use keeps that orientation (none mirrors), so the direction is used as it is. */
const xfDir = (_xf: (p: V3) => V3, out: V3): V3 => out;

/** A ball pushed into another shape by fn(unit point) → point (the prototype's `blob`). */
export function blob(m: Mesh, ball: Ball, fn: (u: V3) => V3): void {
  const base = m.v.length; ball.V.forEach((u) => m.vert(fn(u)));
  const c = fn([0, 0, 0]);
  for (const [a, b, d] of ball.F) {
    const ctr = scl3(add3(add3(m.v[base + a]!, m.v[base + b]!), m.v[base + d]!), 1 / 3);
    m.tri(base + a, base + b, base + d, sub3(ctr, c));
  }
}

/** A tube along a path of points, `sides` around, closed at its end with a point and at its foot with a
 *  flat cap (the prototype's `tube`, plus the foot). */
export function tube(m: Mesh, path: readonly V3[], radii: readonly number[], sides: number): void {
  const rings = path.map((p, k) => {
    const T = norm3(sub3(path[Math.min(k + 1, path.length - 1)]!, path[Math.max(k - 1, 0)]!));
    let N = norm3(cross3(T, [0, 0, 1])); if (!Number.isFinite(N[0]) || Math.hypot(...N) < 0.5) N = [1, 0, 0];
    const B = cross3(N, T);
    return Array.from({ length: sides }, (_, j) => { const a = 2 * Math.PI * j / sides; return m.vert(add3(p, add3(scl3(N, radii[k]! * Math.cos(a)), scl3(B, radii[k]! * Math.sin(a))))); });
  });
  for (let k = 0; k + 1 < rings.length; k++) for (let j = 0; j < sides; j++) {
    const j1 = (j + 1) % sides, ctr = lerp3(path[k]!, path[k + 1]!, 0.5), q = m.v[rings[k]![j]!]!;
    m.quad(rings[k]![j]!, rings[k + 1]![j]!, rings[k + 1]![j1]!, rings[k]![j1]!, sub3(q, ctr));
  }
  const top = m.vert(path[path.length - 1]!), last = rings[rings.length - 1]!, T = sub3(path[path.length - 1]!, path[path.length - 2]!);
  for (let j = 0; j < sides; j++) m.tri(last[j]!, last[(j + 1) % sides]!, top, T);
  const foot = m.vert(path[0]!), first = rings[0]!, T0 = sub3(path[0]!, path[1]!);
  for (let j = 0; j < sides; j++) m.tri(first[j]!, first[(j + 1) % sides]!, foot, T0);
}

/** A flat outline (a closed polygon, counter-clockwise seen from +z, at depth z) as a slab `th` thick:
 *  the face as `fan` triangles (corner indices of the outline), its copy behind, and the walls. */
function slab(m: Mesh, outline: readonly (readonly [number, number])[], z: number, th: number, fan: ReadonlyArray<readonly [number, number, number]>): void {
  const front = outline.map(([x, y]) => m.vert([x, y, z + th / 2])), back = outline.map(([x, y]) => m.vert([x, y, z - th / 2]));
  for (const [a, b, c] of fan) { m.tri(front[a]!, front[b]!, front[c]!, [0, 0, 1]); m.tri(back[a]!, back[b]!, back[c]!, [0, 0, -1]); }
  const n = outline.length;
  for (let i = 0; i < n; i++) {
    // Counter-clockwise: the outside is on the right of each edge.
    const i1 = (i + 1) % n, [x0, y0] = outline[i]!, [x1, y1] = outline[i1]!, out: V3 = [y1 - y0, -(x1 - x0), 0];
    m.quad(front[i]!, front[i1]!, back[i1]!, back[i]!, out);
  }
}

// ── The accessories ────────────────────────────────────────────────────────────────────────────

/** Thin parts as solids: the hair bow's tails and the sprout's leaves (stage units). */
export const RIBBON_THICKNESS = 0.004;
export const LEAF_THICKNESS = 0.0025;

/** The pompom's wool, `k` of it: the finer ball shows every lump, so it takes less. */
const fuzz = (u: V3, k = 1): number => 1 + k * (0.07 * Math.sin(9 * u[0] + 2) * Math.sin(7 * u[1] + 1) + 0.05 * Math.sin(11 * u[2]));

/** The finer lathes' profile: a smooth curve (Catmull-Rom) through the
 *  points from index `from` on, one more point halfway along each stretch; the points before it stay corners.
 *  `loop` closes it. */
function smooth(p: ReadonlyArray<readonly [number, number]>, from: number, loop = false): Array<[number, number]> {
  const out: Array<[number, number]> = p.slice(0, from).map(([r, y]) => [r, y]), q = p.slice(from), n = q.length;
  const at = (i: number): readonly [number, number] => loop ? q[(i + n) % n]! : q[Math.min(Math.max(i, 0), n - 1)]!;
  for (let i = 0; i < n; i++) {
    out.push([q[i]![0], q[i]![1]]);
    if (i + 1 === n && !loop) break;
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    out.push([Math.max(0, (9 * (b[0] + c[0]) - a[0] - d[0]) / 16), (9 * (b[1] + c[1]) - a[1] - d[1]) / 16]);
  }
  return out;
}

/** Drops profile points by index (the watch's coarser lathes). */
const without = <T>(list: readonly T[], drop: readonly number[]): T[] => list.filter((_, i) => !drop.includes(i));

export function buildTopHat(lod: Lod): BuiltMesh {
  const m = new Mesh(), n = lod === 'web' ? 32 : 8, k = (p: V3): V3 => scl3(p, 1.1);
  const crown: Array<[number, number]> = [[0, 0.002], [0.09, 0], [0.155, 0.002], [0.166, 0.009], [0.158, 0.017], [0.1, 0.014], [0.092, 0.02], [0.093, 0.062], [0.1, 0.17], [0.094, 0.179], [0, 0.181]];
  m.part({ name: 'copa', role: 'main', flex: 0.35 });
  lathe(m, lod === 'web' ? crown : without(crown, [1, 7]), n, k);
  m.part({ name: 'cinta', role: 'accent', flex: 0.35 });
  lathe(m, [[0.0935, 0.021], [0.0965, 0.025], [0.0975, 0.056], [0.095, 0.061]], n, k, true);
  return m.build();
}

export function buildBeanie(lod: Lod): BuiltMesh {
  const m = new Mesh(), n = lod === 'web' ? 32 : 8;
  m.part({ name: 'gorro', role: 'main', flex: 0.4 });
  const crown: Array<[number, number]> = [[0, 0.044], [0.124, 0.044], [0.129, 0.078], [0.121, 0.116], [0.099, 0.15], [0.063, 0.172], [0.022, 0.181], [0, 0.182]];
  lathe(m, lod === 'web' ? smooth(crown, 1) : crown, n);
  m.part({ name: 'vuelta', role: 'dark', flex: 0.4 });
  const cuff: Array<[number, number]> = [[0.128, -0.003], [0.137, 0.002], [0.141, 0.024], [0.137, 0.046], [0.127, 0.05]];
  lathe(m, lod === 'web' ? smooth(cuff, 0, true) : cuff, n, undefined, true);
  m.part({ name: 'borla', role: 'accent', flex: 0.4, flex2: 1.3, pivot: [0, 0.18, 0] });
  blob(m, lod === 'web' ? ICO2 : ICO0, (u) => { const k = 0.042 * fuzz(u, lod === 'web' ? 0.4 : 1); return [u[0] * k, 0.205 + u[1] * k, u[2] * k]; });
  return m.build();
}

export function buildBeret(lod: Lod): BuiltMesh {
  const m = new Mesh(), n = lod === 'web' ? 36 : 9;
  // The band sits level on the head; the soft top slides over to one side and droops there.
  const flop = (q: V3): V3 => {
    const p = scl3(q, 1.15);
    return [p[0] + 0.5 * p[1] + 0.02 * Math.max(0, p[1] - 0.02) / 0.056 * (p[0] > 0 ? 1 : 0.3), p[1] - 0.16 * Math.max(0, p[0] - 0.04), p[2]];
  };
  m.part({ name: 'boina', role: 'main', flex: 0.4 });
  const top: Array<[number, number]> = [[0, 0.004], [0.098, 0], [0.104, 0.01], [0.135, 0.022], [0.16, 0.034], [0.169, 0.047], [0.159, 0.059], [0.12, 0.069], [0.06, 0.075], [0, 0.076]];
  lathe(m, lod === 'web' ? smooth(top, 2) : top, n, flop);
  m.part({ name: 'rabito', role: 'main', flex: 0.4, flex2: 1.0, pivot: flop([0, 0.074, 0]) });
  const stalk = flop([0, 0.07, 0]);
  lathe(m, [[0, 0.07], [0.009, 0.07], [0.008, 0.09], [0.004, 0.094], [0, 0.095]], lod === 'web' ? 10 : 4,
    (p) => add3(stalk, [p[0] - 0.006 * (p[1] - 0.07) / 0.025, p[1] - 0.07, p[2]]));
  return m.build();
}

export function buildCrown(lod: Lod): BuiltMesh {
  // 20 corners make five points with straight sides (valley, rise, peak, fall); the watch's pearls are
  // octahedra.
  const m = new Mesh(), n = 20, period = n / 5, r0 = 0.086, r1 = 0.1, h0 = 0.04, hp = 0.052, th = 0.009;
  const h = (j: number): number => h0 + hp * (1 - Math.abs(((j % period) + period) % period - period / 2) / (period / 2));
  const at = (r: number, y: number, j: number): V3 => { const a = 2 * Math.PI * (j - period / 2) / n + Math.PI / 2; return [r * Math.cos(a), y, r * Math.sin(a)]; };   // a point to the front
  const rAt = (y: number): number => r0 + (r1 - r0) * y / (h0 + hp);
  const ring = (dr: number, top: boolean): number[] => Array.from({ length: n }, (_, j) => { const y = top ? h(j) : 0; return m.vert(at(rAt(y) - dr, y, j)); });
  const ob = ring(0, false), ot = ring(0, true), ib = ring(th, false), it = ring(th, true);
  m.part({ name: 'fuera', role: 'main', flex: 0.3 });
  for (let j = 0; j < n; j++) { const j1 = (j + 1) % n; m.quad(ob[j]!, ot[j]!, ot[j1]!, ob[j1]!, at(1, 0, j + 0.5)); }
  m.part({ name: 'dentro', role: 'dark', flex: 0.3 });
  for (let j = 0; j < n; j++) { const j1 = (j + 1) % n; m.quad(ib[j]!, it[j]!, it[j1]!, ib[j1]!, scl3(at(1, 0, j + 0.5), -1)); }
  m.part({ name: 'canto', role: 'main', flex: 0.3 });
  for (let j = 0; j < n; j++) {
    const j1 = (j + 1) % n;
    m.quad(ot[j]!, it[j]!, it[j1]!, ot[j1]!, [0, 1, 0]); m.quad(ob[j]!, ib[j]!, ib[j1]!, ob[j1]!, [0, -1, 0]);
  }
  m.part({ name: 'perlas', role: 'accent', flex: 0.3 });
  for (let j = period / 2; j < n; j += period) {
    const c = at(rAt(h(j)) - th / 2, h(j) + 0.009, j);
    blob(m, lod === 'web' ? ICO1 : OCTA, (u) => add3(c, scl3(u, 0.014)));
  }
  return m.build();
}

/** A ribbon bow (the prototype's `buildBow`): two lobes, narrow at the knot and round at the ends, and
 *  the knot; the hair bow has two short notched tails. Local x along the wings, y up, z out of the
 *  surface it lies on. */
export function buildBow(hair: boolean, lod: Lod): BuiltMesh {
  const m = new Mesh(), L = hair ? 0.1 : 0.086, H = hair ? 0.066 : 0.054, T = hair ? 0.03 : 0.024, lift = hair ? deg(14) : deg(5);
  const lobe = (side: number) => (u: V3): V3 => {
    const s = (u[0] + 1) / 2;
    let p: V3 = [0.006 + s * L, u[1] * H * (0.3 + 0.7 * s), u[2] * T * (0.45 + 0.55 * s) + 0.004];
    p = apply3(RZ(lift), p); return side > 0 ? p : apply3(RY(Math.PI), p);
  };
  const lobeBall = lod === 'web' ? ICO2 : uvBall(8, 4);
  m.part({ name: 'alas', role: 'main', flex: hair ? 0.6 : 0.12 });
  blob(m, lobeBall, lobe(1)); blob(m, lobeBall, lobe(-1));
  if (hair) {   // two short tails with a notch, as thin slabs
    m.part({ name: 'colas', role: 'main', flex: 0.6 });
    for (const sx of [1, -1]) {
      const pts = [[0.007 * sx, -0.014], [0.027 * sx, -0.054], [0.044 * sx, -0.09]] as const, w = 0.014;
      // The outline round: down one edge, the notch, up the other (counter-clockwise for sx = 1).
      const a = pts.map(([x, y]) => [x - w, y] as const), b = pts.map(([x, y]) => [x + w, y] as const);
      const outline = [a[0]!, a[1]!, a[2]!, [0.046 * sx, -0.078] as const, b[2]!, b[1]!, b[0]!];
      slab(m, outline, 0.006, RIBBON_THICKNESS, [[0, 1, 5], [0, 5, 6], [1, 2, 3], [1, 3, 5], [3, 4, 5]]);
    }
  }
  m.part({ name: 'nudo', role: 'dark', flex: hair ? 0.6 : 0.12 });
  blob(m, lod === 'web' ? ICO2 : ICO0, (u) => [u[0] * (hair ? 0.024 : 0.02), u[1] * (hair ? 0.032 : 0.027), u[2] * (hair ? 0.022 : 0.018) + 0.008]);
  return m.build();
}

export function buildSprout(lod: Lod): BuiltMesh {
  const m = new Mesh(), C: V3 = [0.012, 0.076, 0], bends = lod === 'web' ? 8 : 4;
  const path = Array.from({ length: bends + 1 }, (_, k) => {
    const s = k / bends, a: V3 = [0, -0.004, 0], b: V3 = [0, 0.05, 0];
    return add3(add3(scl3(a, (1 - s) ** 2), scl3(b, 2 * s * (1 - s))), scl3(C, s * s));
  });
  m.part({ name: 'tallo', role: 'main', flex: 1, pivot: [0, 0, 0] });
  tube(m, path, path.map((_, k) => 0.0085 - k * 0.0024 / bends), lod === 'web' ? 12 : 6);
  m.part({ name: 'hojas', role: 'accent', flex: 1, flex2: 0.6, pivot: C });
  // A leaf: the prototype's folded sheet (its rim rises w/2 towards +z) as a thin solid, a diamond
  // section at each station, LEAF_THICKNESS thick at the rib and sharp at the rim, a point at each end.
  const leaf = (ang: number, Ln: number, W: number, tz: number): void => {
    const R = mul3(RZ(ang), RX(tz)), st = lod === 'web' ? [0.04, 0.12, 0.22, 0.33, 0.44, 0.55, 0.66, 0.77, 0.87, 0.95] : [0.25, 0.52, 0.78], w = (s: number): number => W * 0.5 * Math.sin(Math.PI * s) ** 0.75 * (1 - 0.2 * s);
    const P = (q: V3): V3 => add3(C, apply3(R, q)), th = LEAF_THICKNESS / 2;
    const base = m.vert(P([0, 0, 0])), tip = m.vert(P([Ln, 0, 0]));
    const rings = st.map((s) => [[w(s), w(s) * 0.5], [0, th], [-w(s), w(s) * 0.5], [0, -th]].map(([y, z]) => m.vert(P([Ln * s, y!, z!]))));
    // The section's corners go round counter-clockwise seen from the tip (+x): the walls, the foot's
    // fan and the tip's fan are wound so, outward.
    for (let e = 0; e < 4; e++) {
      const e1 = (e + 1) % 4;
      m.tri(base, rings[0]![e1]!, rings[0]![e]!);
      for (let k = 0; k + 1 < rings.length; k++) {
        const A = rings[k]!, B = rings[k + 1]!;
        m.tri(A[e]!, A[e1]!, B[e1]!); m.tri(A[e]!, B[e1]!, B[e]!);
      }
      const Z = rings[rings.length - 1]!;
      m.tri(Z[e]!, Z[e1]!, tip);
    }
  };
  leaf(deg(150), 0.078, 0.042, deg(-20)); leaf(deg(28), 0.062, 0.034, deg(20));
  return m.build();
}

/** The scarf's level of detail: segments round the neck (a multiple of 4: every fourth is a stripe),
 *  sides round the band, and the knot's ball. */
export const SCARF_LOD: Readonly<Record<Lod, { N: number; M: number; knot: Ball }>> = {
  web: { N: 28, M: 6, knot: ICO1 },
  watch: { N: 16, M: 4, knot: ICO0 },
};

/** A body's distance function in stage units, in the frame the accessory is built in. */
export type StageSdf = (p: V3) => number;

export const gradAt = (f: StageSdf, p: V3, h = 1e-3): V3 => norm3([
  f([p[0] + h, p[1], p[2]]) - f([p[0] - h, p[1], p[2]]), f([p[0], p[1] + h, p[2]]) - f([p[0], p[1] - h, p[2]]), f([p[0], p[1], p[2] + h]) - f([p[0], p[1], p[2] - h]),
]);

/** How far from c the outline is along d, in a plane through c (outermost crossing). */
export function outlineAt(f: StageSdf, c: V3, d: V3, from = 0.75): number {
  let t = from; while (t > 0 && f(add3(c, scl3(d, t))) > 0) t -= 0.01;
  let a = Math.max(0, t), b = t + 0.01;
  for (let i = 0; i < 10; i++) { const mm = (a + b) / 2; if (f(add3(c, scl3(d, mm))) > 0) b = mm; else a = mm; }
  return (a + b) / 2;
}

/** A right-handed frame whose y is u and whose x is as level as it can be (columns x, u, z). */
export function frameUp(u: V3): M3 {
  const x = norm3(sub3([1, 0, 0], scl3(u, u[0])));
  return colsOf(x, u, cross3(x, u));
}

/** The scarf's shape (stage units): the band's half height and thickness, how far it sinks into the
 *  body, the knit's ribs (a share of the thickness, every other segment), and the share of its height
 *  the band keeps where the knot gathers it. */
export const SCARF_SHAPE = { hh: 0.044, ht: 0.03, sink: 0.009, rib: 0.12, pinch: 0.5 } as const;

/** The convex hull of points in a plane, counter-clockwise (Andrew's monotone chain). */
export function convexHull(points: ReadonlyArray<readonly [number, number]>): Array<[number, number]> {
  const p = [...points].sort((u, v) => u[0] - v[0] || u[1] - v[1]).map(([x, y]): [number, number] => [x, y]);
  const turn = (o: readonly number[], q: readonly number[], r: readonly number[]): number => (q[0]! - o[0]!) * (r[1]! - o[1]!) - (q[1]! - o[1]!) * (r[0]! - o[0]!);
  const half = (list: Array<[number, number]>): Array<[number, number]> => {
    const h: Array<[number, number]> = [];
    for (const q of list) { while (h.length >= 2 && turn(h[h.length - 2]!, h[h.length - 1]!, q) <= 0) h.pop(); h.push(q); }
    h.pop();
    return h;
  };
  return [...half(p), ...half([...p].reverse())];
}

/** How far from the origin the ray along (cx, sy) leaves a convex polygon round the origin. */
export function rayToPolygon(poly: ReadonlyArray<readonly [number, number]>, cx: number, sy: number): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i]!, [x2, y2] = poly[(i + 1) % poly.length]!;
    const ex = x2 - x1, ey = y2 - y1, den = cx * ey - sy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = (x1 * ey - y1 * ex) / den, s2 = (x1 * sy - y1 * cx) / den;
    if (t > 0 && s2 >= -1e-9 && s2 <= 1 + 1e-9) best = Math.min(best, t);
  }
  return best;
}

/**
 * The scarf on one body: a soft knitted band laid on the body round its neck (`yN`, stage units, around
 * `cen`), following its faces, with stripes, a knot at the front right and two tails that
 * hang down along the body. Each section of the band lies on the surface under it (its out axis the
 * surface's normal there, its height along the surface), so on a slope it lies flat instead of standing
 * out; deep dents (a cloud's lobes) are bridged, as wool would. In the frame `f` is given in (view space);
 * `floor` is the lowest a tail may hang (stage units).
 */
export function buildScarf(f: StageSdf, cen: V3, yN: number, lod: Lod, floor = -0.44): BuiltMesh {
  const { N, M, knot } = SCARF_LOD[lod];
  const { hh, ht, sink, rib, pinch } = SCARF_SHAPE;
  const tl = deg(10), u: V3 = [0, Math.cos(tl), Math.sin(tl)], a: V3 = [1, 0, 0], b: V3 = [0, -Math.sin(tl), Math.cos(tl)];
  let c0: V3 = [cen[0], yN, cen[2]]; if (f(c0) > 0) c0 = [0, yN, 0];
  const phase = (i: number): number => 2 * Math.PI * i / N;
  const dirs = Array.from({ length: N }, (_, i) => add3(scl3(a, Math.cos(phase(i))), scl3(b, Math.sin(phase(i)))));
  // The body's slice at the neck, finely, and its convex hull: the band lies on every face of the body and
  // goes straight across a dent (a cloud's lobes), as wool pulled round it would. Then the hull is read
  // along the band's own directions.
  const fine = 192;
  const slice: Array<[number, number]> = Array.from({ length: fine }, (_, i) => {
    const ph = 2 * Math.PI * i / fine, r = outlineAt(f, c0, add3(scl3(a, Math.cos(ph)), scl3(b, Math.sin(ph))));
    return [r * Math.cos(ph), r * Math.sin(ph)];
  });
  const hull = convexHull(slice);
  const rho = dirs.map((_, i) => rayToPolygon(hull, Math.cos(phase(i)), Math.sin(phase(i))));
  const on = dirs.map((d, i) => add3(c0, scl3(d, rho[i]!)));
  // The section's axes: out along the surface's normal under it (the radial direction where the band
  // bridges a dent, away from the surface), up along the surface.
  const axes = on.map((p, i) => {
    const g = gradAt(f, p), d = dirs[i]!;
    const n = f(p) > 0.004 ? norm3(lerp3(d, g, 0.5)) : norm3(lerp3(d, g, 0.85));
    const up = norm3(sub3(u, scl3(n, dot3(u, n))));
    return { n, up };
  });
  const ribbed = (i: number): number => 1 + (i % 2 === 0 ? rib : -rib) * 0.5;
  // The knot, front right (the prototype's segment 5 of 28, the same angle at any N), gathers the band:
  // it narrows towards the knot on both sides, to `pinch` of its height at the knot.
  const ik = Math.round(5 * N / 28);
  const gathered = (i: number): number => {
    const away = Math.min((i - ik + N) % N, (ik - i + N) % N) * 28 / N;
    return 1 - (1 - pinch) * Math.exp(-((away / 2.2) ** 2));
  };
  const m = new Mesh();
  const ctr = (i: number): V3 => add3(on[i % N]!, scl3(axes[i % N]!.n, ht * ribbed(i % N) - sink));
  // A soft, slightly flattened section: wider along the surface than it is thick.
  const sec = (x: number): number => Math.sign(x) * Math.abs(x) ** 0.75;
  const ringV = dirs.map((_, i) => Array.from({ length: M }, (__, j) => {
    const ps = 2 * Math.PI * j / M, { n, up } = axes[i]!, t = ht * ribbed(i);
    return m.vert(add3(ctr(i), add3(scl3(n, t * sec(Math.cos(ps))), scl3(up, hh * gathered(i) * sec(Math.sin(ps))))));
  }));
  // Every fourth segment, the second of each four, is a stripe (N = 28: the prototype's, i % 4 === 1).
  const band = (stripe: boolean): void => {
    for (let i = 0; i < N; i++) {
      if ((i % 4 === 1) !== stripe) continue;
      const i1 = (i + 1) % N;
      for (let j = 0; j < M; j++) {
        const j1 = (j + 1) % M, mid = lerp3(ctr(i), ctr(i1), 0.5);
        m.quad(ringV[i]![j]!, ringV[i1]![j]!, ringV[i1]![j1]!, ringV[i]![j1]!, sub3(m.v[ringV[i]![j]!]!, mid));
      }
    }
  };
  m.part({ name: 'lana', role: 'main' }); band(false);
  m.part({ name: 'rayas', role: 'accent' }); band(true);
  const nk = axes[ik]!.n, uk = axes[ik]!.up, K = add3(ctr(ik), scl3(nk, ht * 1.2));
  const ok = norm3(cross3(uk, nk));
  m.part({ name: 'nudo', role: 'main' });
  blob(m, knot, (q) => add3(K, add3(add3(scl3(nk, q[2] * 0.046), scl3(uk, q[1] * 0.062)), scl3(ok, q[0] * 0.06))));
  // The tails: wide strips that hang from the knot, laid on the body where it is under them and free
  // below it. Each is a box section, wider at the fringe, capped at the knot and at the fringe's end;
  // the fringe (the last segment) is the accent.
  const S = 5, th = 0.016;
  // A tail ends a little under the body at most, and never under `floor` (where it would leave the box
  // once the body is framed): on a body worn low it is shorter.
  const lowest = Math.max(c0[1] - outlineAt(f, c0, [0, -1, 0]) - 0.075, floor);
  const tailRings = (dx: number, length: number, w: number): { rings: number[][]; pts: V3[] } => {
    const Ln = Math.max(0.07, Math.min(length, K[1] - 0.03 - lowest));
    const pts: V3[] = [];
    for (let k = 0; k < S; k++) {
      // The first ring is inside the knot, so a tail comes out of it; the rest hang below.
      let p = k === 0 ? add3(K, [dx * 0.5, -0.006, 0.004]) : add3(K, [dx * (1 + k * 0.3), -0.03 - Ln * k / (S - 1), 0.016]);
      for (let it = 0; it < 6; it++) { const d = f(p); if (d >= th * 0.6 + 0.003) break; p = add3(p, scl3(gradAt(f, p), th * 0.6 + 0.004 - d)); }
      pts.push(p);
    }
    const rings = pts.map((p, k) => {
      const T = norm3(sub3(pts[Math.min(k + 1, S - 1)]!, pts[Math.max(k - 1, 0)]!));
      // Facing the body where it lies on it, the viewer where it hangs free.
      const g = f(p) < th * 2 ? gradAt(f, p) : [0, 0, 1] as V3;
      // Narrow where it leaves the knot, widening to the fringe.
      const sd = norm3(cross3(T, g)), nz = cross3(sd, T), wk = w * (k === 0 ? 0.5 : 0.8 + 0.4 * k / (S - 1));
      return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([i, j]) => m.vert(add3(p, add3(scl3(sd, i * wk / 2), scl3(nz, j * th / 2)))));
    });
    return { rings, pts };
  };
  const tails = [tailRings(-0.026, 0.25, 0.078), tailRings(0.03, 0.195, 0.07)];
  const segment = (rings: number[][], pts: V3[], k: number): void => {
    for (let e = 0; e < 4; e++) {
      const e1 = (e + 1) % 4, q = m.v[rings[k]![e]!]!, q1 = m.v[rings[k]![e1]!]!;
      m.quad(rings[k]![e]!, rings[k + 1]![e]!, rings[k + 1]![e1]!, rings[k]![e1]!, sub3(lerp3(q, q1, 0.5), pts[k]!));
    }
  };
  const cap = (ring: number[], out: V3): void => m.quad(ring[0]!, ring[1]!, ring[2]!, ring[3]!, out);
  m.part({ name: 'colas', role: 'main' });
  for (const { rings, pts } of tails) {
    for (let k = 0; k < S - 2; k++) segment(rings, pts, k);
    cap(rings[0]!, sub3(pts[0]!, pts[1]!));
  }
  m.part({ name: 'flecos', role: 'accent' });
  for (const { rings, pts } of tails) {
    segment(rings, pts, S - 2);
    cap(rings[S - 1]!, sub3(pts[S - 1]!, pts[S - 2]!));
  }
  return m.build();
}

/** The builders of the accessories whose mesh is the same on every body (all but the scarf). */
export const BUILDERS = {
  copa: buildTopHat,
  gorro: buildBeanie,
  boina: buildBeret,
  corona: buildCrown,
  lazo: (lod: Lod) => buildBow(true, lod),
  brote: buildSprout,
  pajarita: (lod: Lod) => buildBow(false, lod),
} as const;
