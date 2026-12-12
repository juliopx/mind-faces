import { seededRandom } from '../src/core/random.js';
import { mul, rotAxis, type Mat3, type Vec3 } from '../src/cube/cubeMatrix.js';
import type { AvatarShape } from '../src/avatar/shapes.js';

/*
 * The avatar bake (docs/design.md), pure: from a shape's signed distance function
 * to a mesh on the shared icosphere topology, and the checks every output must pass. The CLI that
 * writes the outputs is `avatar-bake.ts`.
 *
 * The method:
 * 1. The icosphere is the prototype's (`icosphere()`): the same 12 vertices and 20 faces and the same
 *    midpoint subdivision, so vertex i and triangle t mean the same at a level for every shape.
 * 2. Each vertex is a unit direction d, baked onto the surface along its ray: the prototype's sphere
 *    march in from t = 80 box units (the outermost crossing), then Newton's method on f(t·d) to
 *    |f| < 1e-10.
 * 3. Relaxation (`relax`), coarse to fine: the directions of level 2 are relaxed, subdivided into
 *    level 3 (new directions at edge midpoints, the icosphere's order), relaxed again, and so on up.
 *    The vertices move on the unit sphere and are re-baked radially, so none can leave the outermost
 *    surface or jump between parts of the body. The weights come from the surface's curvature tensor
 *    (the SDF's Hessian), so at equilibrium every edge has about the same curvature-weighted length:
 *    vertices gather in the tight rounded edges, tips and knobs, and spread over flat faces, and the
 *    chord error is about even. A move that turns a triangle inside out or tilts it far from the
 *    surface's normal is undone.
 * 4. Each normal is the SDF's gradient at the vertex (central differences, h = 1e-4 box units),
 *    normalised.
 *
 * Why the relaxation: the plain radial bake leaves few vertices where the surface turns fast and
 * the ray meets it at a slant (the prisms' rims, the pyramid's apex, gota's tip); its outline error at
 * level 4 is 1–2.8 px at 900 px, the relaxed one 0.26–0.94 px. An inscribed mesh cannot do better than
 * about ∫κ dA / (2.6 · triangles) (isotropic triangles with even error): for the knobbed shapes that
 * floor is about the error measured.
 *
 * Portable: steps 1–4 use only + − × ÷, Math.sqrt and Math.hypot, which give the same bits on every
 * machine. V8's Math.sin, cos, tan, atan2, exp, log and pow do not: they differ in the last bit between
 * an arm64 Mac and x64 Linux, and the relaxation grows that bit (the cube's level 4 moved up to 0.4 box
 * units when the curvature tensor used atan2, cos and sin). So 9 of the 14 shapes bake to the same bits
 * on every machine. The shapes built from planes (`softPlanes` in `shapes.ts`: tetra, piramide, the
 * prisms, octaedro) use exp and log in their distance function: their vertices differ by up to 2e-9
 * box units and their normals by 1e-10 between machines, far under the outputs' rounding, and the
 * staleness check allows one rounding step (`outputDifference` in `avatarBakeOutputs.ts`).
 *
 * Units: box units throughout (`shapes.ts`). The checks (plan): every vertex on the surface
 * (|f| < 0.002), no flipped triangle (its normal against the gradient at its centroid), a closed
 * two-manifold with complete adjacency (Euler characteristic 2), and the outline error at 64 seeded
 * random orientations and at the shape's rest poses (`restOrientations`) within the target's limit at its
 * largest box (`BAKE_TARGETS`).
 */

export type Sdf = (x: number, y: number, z: number) => number;

// ── The icosphere ──────────────────────────────────────────────────────────────────────────────

export interface Icosphere {
  level: number;
  /** Unit directions, 3 per vertex. */
  dirs: Float64Array;
  /** Triangles, 3 vertex indices each, counter-clockwise seen from outside. */
  tri: Uint16Array;
}

/** The prototype's `icosphere(level)`, exactly: 10·4^level + 2 vertices, 20·4^level triangles. */
export function icosphere(level: number): Icosphere {
  const t = (1 + Math.sqrt(5)) / 2;
  const norm = (v: number[]): number[] => { const n = Math.hypot(v[0]!, v[1]!, v[2]!); return v.map((x) => x / n); };
  const V: number[][] = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(norm);
  let F: number[][] = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6],
    [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let l = 0; l < level; l++) {
    const mid = new Map<number, number>(), G: number[][] = [];
    const m = (a: number, b: number): number => {
      const k = a < b ? a * 65536 + b : b * 65536 + a;
      let at = mid.get(k);
      if (at === undefined) {
        at = V.length; mid.set(k, at);
        V.push(norm([0, 1, 2].map((i) => V[a]![i]! + V[b]![i]!)));
      }
      return at;
    };
    for (const [a, b, c] of F as Array<[number, number, number]>) {
      const ab = m(a, b), bc = m(b, c), ca = m(c, a);
      G.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    F = G;
  }
  return { level, dirs: Float64Array.from(V.flat()), tri: Uint16Array.from(F.flat()) };
}

/** adj[3t + i]: the triangle across the edge from corner i to corner i + 1 of triangle t (the C
 *  engine's `adj`). Throws unless every directed edge is used once and its reverse once. */
export function adjacency(tri: ArrayLike<number>): Uint16Array {
  const ntris = tri.length / 3, owner = new Map<number, number>();
  const key = (a: number, b: number): number => a * 65536 + b;
  for (let t = 0; t < ntris; t++) {
    for (let i = 0; i < 3; i++) {
      const k = key(tri[3 * t + i]!, tri[3 * t + (i + 1) % 3]!);
      if (owner.has(k)) throw new Error(`edge used twice in the same direction (triangle ${t})`);
      owner.set(k, t);
    }
  }
  const adj = new Uint16Array(tri.length);
  for (let t = 0; t < ntris; t++) {
    for (let i = 0; i < 3; i++) {
      const other = owner.get(key(tri[3 * t + (i + 1) % 3]!, tri[3 * t + i]!));
      if (other === undefined) throw new Error(`open edge at triangle ${t}, corner ${i}`);
      adj[3 * t + i] = other;
    }
  }
  return adj;
}

// ── Differential helpers ───────────────────────────────────────────────────────────────────────

const H_GRAD = 1e-4;

/** The SDF's gradient (central differences), not normalised. */
export function gradient(f: Sdf, x: number, y: number, z: number, h = H_GRAD): [number, number, number] {
  return [
    (f(x + h, y, z) - f(x - h, y, z)) / (2 * h),
    (f(x, y + h, z) - f(x, y - h, z)) / (2 * h),
    (f(x, y, z + h) - f(x, y, z - h)) / (2 * h),
  ];
}

export function unitGradient(f: Sdf, x: number, y: number, z: number): [number, number, number] {
  const g = gradient(f, x, y, z), n = Math.hypot(g[0], g[1], g[2]);
  if (!(n > 0)) throw new Error(`no gradient at (${x}, ${y}, ${z})`);
  return [g[0] / n, g[1] / n, g[2] / n];
}

/** Newton along the gradient until |f| < tol: p ← p − f·∇f/|∇f|². */
export function projectToSurface(f: Sdf, p: [number, number, number], tol = 1e-9): [number, number, number] {
  let [x, y, z] = p;
  for (let it = 0; it < 50; it++) {
    const d = f(x, y, z);
    if (Math.abs(d) < tol) break;
    const g = gradient(f, x, y, z), g2 = g[0] * g[0] + g[1] * g[1] + g[2] * g[2];
    if (!(g2 > 1e-12)) throw new Error('projection reached a point with no gradient');
    // Damped when far: never a step longer than the distance bound itself plus a little.
    const s = d / g2;
    x -= s * g[0]; y -= s * g[1]; z -= s * g[2];
  }
  return [x, y, z];
}

/**
 * The curvature tensor of the level set through p: the unit normal n and the 3×3 matrix
 * |II| = |κ1|·v1v1ᵀ + |κ2|·v2v2ᵀ (row-major), the absolute second fundamental form in the tangent plane
 * (κi the principal curvatures, 1 / box units, vi their unit directions), from the SDF's Hessian by
 * central differences of step h. For an exact SDF |∇f| = 1; for the soft ones the Hessian is divided
 * by |∇f|, the curvature of the level set.
 */
export function curvatureTensor(f: Sdf, x: number, y: number, z: number, h = 0.02, concave = 1): { n: [number, number, number]; M: number[]; kmax: number; kmin: number } {
  const f0 = f(x, y, z);
  const fxp = f(x + h, y, z), fxm = f(x - h, y, z), fyp = f(x, y + h, z), fym = f(x, y - h, z), fzp = f(x, y, z + h), fzm = f(x, y, z - h);
  const gx = (fxp - fxm) / (2 * h), gy = (fyp - fym) / (2 * h), gz = (fzp - fzm) / (2 * h);
  const hxx = (fxp - 2 * f0 + fxm) / (h * h), hyy = (fyp - 2 * f0 + fym) / (h * h), hzz = (fzp - 2 * f0 + fzm) / (h * h);
  const hxy = (f(x + h, y + h, z) - f(x + h, y - h, z) - f(x - h, y + h, z) + f(x - h, y - h, z)) / (4 * h * h);
  const hxz = (f(x + h, y, z + h) - f(x + h, y, z - h) - f(x - h, y, z + h) + f(x - h, y, z - h)) / (4 * h * h);
  const hyz = (f(x, y + h, z + h) - f(x, y + h, z - h) - f(x, y - h, z + h) + f(x, y - h, z - h)) / (4 * h * h);
  const gn = Math.hypot(gx, gy, gz);
  if (!(gn > 1e-9)) throw new Error(`no gradient at (${x}, ${y}, ${z})`);
  const n: [number, number, number] = [gx / gn, gy / gn, gz / gn];
  // A tangent basis t1, t2.
  const a = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  let t1 = [n[1] * a[2]! - n[2] * a[1]!, n[2] * a[0]! - n[0] * a[2]!, n[0] * a[1]! - n[1] * a[0]!];
  const l1 = Math.hypot(t1[0]!, t1[1]!, t1[2]!);
  t1 = t1.map((v) => v / l1);
  const t2 = [n[1] * t1[2]! - n[2] * t1[1]!, n[2] * t1[0]! - n[0] * t1[2]!, n[0] * t1[1]! - n[1] * t1[0]!];
  const Hm = [[hxx, hxy, hxz], [hxy, hyy, hyz], [hxz, hyz, hzz]];
  const quad = (u: number[], v: number[]): number => {
    let s = 0;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) s += u[i]! * Hm[i]![j]! * v[j]!;
    return s;
  };
  // The tangent 2×2 [[A, B], [B, C]] and its eigen-decomposition. With φ the angle of k1's direction
  // v1 = cos φ·t1 + sin φ·t2 and v2 its quarter turn, v1v1ᵀ and v2v2ᵀ need only cos 2φ and sin 2φ,
  // which are the matrix's own ratios: no trigonometry (the header, «Portable»).
  const A = quad(t1, t1) / gn, B = quad(t1, t2) / gn, C = quad(t2, t2) / gn;
  const mean = (A + C) / 2, dev = Math.hypot((A - C) / 2, B);
  const k1 = mean + dev, k2 = mean - dev;
  const cos2 = dev > 0 ? (A - C) / (2 * dev) : 1, sin2 = dev > 0 ? B / dev : 0;
  const cc = (1 + cos2) / 2, ss = (1 - cos2) / 2, cs = sin2 / 2;   // cos²φ, sin²φ, cos φ·sin φ
  const w1 = k1 < 0 ? -k1 * concave : k1, w2 = k2 < 0 ? -k2 * concave : k2;
  // M = w1·v1v1ᵀ + w2·v2v2ᵀ, written in the (t1, t2) basis.
  const m11 = w1 * cc + w2 * ss, m12 = (w1 - w2) * cs, m22 = w1 * ss + w2 * cc;
  const M: number[] = [];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) M.push(m11 * t1[i]! * t1[j]! + m12 * (t1[i]! * t2[j]! + t2[i]! * t1[j]!) + m22 * t2[i]! * t2[j]!);
  }
  return { n, M, kmax: Math.max(Math.abs(k1), Math.abs(k2)), kmin: k2 };
}

/** The larger absolute principal curvature (1 / box units). */
export const maxCurvature = (f: Sdf, x: number, y: number, z: number): number => curvatureTensor(f, x, y, z).kmax;

// ── The bake ───────────────────────────────────────────────────────────────────────────────────

export interface BakeOptions {
  /** The level the relaxation starts at, with the plain radial bake (the prototype's). */
  startLevel: number;
  /** Relaxation sweeps at each level from `startLevel` up, the last entry for every level after it
   *  (0: the plain radial bake). */
  iterations: readonly number[];
  /** The metric's floor κ0 (1 / box units): what flat parts get. */
  kappa0: number;
  /** The share of the way to the weighted mean a vertex moves per sweep. */
  step: number;
  /** How much a concave curvature counts in the metric next to a convex one: a concave part (the
   *  saddles where knobs join) shows on the outline only in its notches. */
  concave: number;
}

export const BAKE_OPTIONS: BakeOptions = { startLevel: 2, iterations: [20, 150, 300], kappa0: 0.001, step: 0.5, concave: 1 };

export interface BakedMesh {
  level: number;
  /** Positions (box units) and unit normals, 3 per vertex. */
  pos: Float64Array;
  nrm: Float64Array;
  tri: Uint16Array;
}

/** The outermost crossing of the ray t·d (t > 0, d unit) with the surface: the prototype's sphere
 *  march in from t = 80 box units, then Newton's method on f(t·d) to |f| < 1e-10. */
export function radialHit(f: Sdf, dx: number, dy: number, dz: number): number {
  let t = 80;
  for (let k = 0; k < 400; k++) {
    const s = f(dx * t, dy * t, dz * t);
    if (s < 2e-3) break;
    t -= s * 0.9;
    if (t <= 0.4) { t = 0.4; break; }
  }
  return newtonAlongRay(f, dx, dy, dz, t) ?? (() => { throw new Error(`the ray (${dx}, ${dy}, ${dz}) grazes the surface`); })();
}

/** Newton's method on f(t·d) = 0 from t; null when the ray grazes (slope under 1e-3) or it does not
 *  converge. */
function newtonAlongRay(f: Sdf, dx: number, dy: number, dz: number, t0: number): number | null {
  let t = t0;
  for (let k = 0; k < 60; k++) {
    const s = f(dx * t, dy * t, dz * t);
    if (Math.abs(s) < 1e-10) return t;
    const g = gradient(f, dx * t, dy * t, dz * t), slope = g[0] * dx + g[1] * dy + g[2] * dz;
    if (!(slope > 1e-3)) return null;
    t -= s / slope;
    if (!(t > 0)) return null;
  }
  return null;
}

/** Step 2: the prototype's radial bake of unit directions, 3 per vertex. */
export function radialBake(f: Sdf, dirs: ArrayLike<number>): Float64Array {
  const pos = new Float64Array(dirs.length);
  for (let i = 0; i < dirs.length; i += 3) {
    const t = radialHit(f, dirs[i]!, dirs[i + 1]!, dirs[i + 2]!);
    pos[i] = dirs[i]! * t; pos[i + 1] = dirs[i + 1]! * t; pos[i + 2] = dirs[i + 2]! * t;
  }
  return pos;
}

/** One step of the icosphere's subdivision: the same new vertices in the same order as
 *  `icosphere()`, so the triangles come out identical; a new vertex's direction is the normalised
 *  mean of its edge's two directions (exactly the icosphere's while nothing has moved). */
export function subdivide(dirs: Float64Array, tri: Uint16Array): { dirs: Float64Array; tri: Uint16Array } {
  const V: number[] = Array.from(dirs), mid = new Map<number, number>(), G: number[] = [];
  const m = (a: number, b: number): number => {
    const k = a < b ? a * 65536 + b : b * 65536 + a;
    let at = mid.get(k);
    if (at === undefined) {
      at = V.length / 3; mid.set(k, at);
      const x = V[3 * a]! + V[3 * b]!, y = V[3 * a + 1]! + V[3 * b + 1]!, z = V[3 * a + 2]! + V[3 * b + 2]!, l = Math.hypot(x, y, z);
      V.push(x / l, y / l, z / l);
    }
    return at;
  };
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t]!, b = tri[t + 1]!, c = tri[t + 2]!;
    const ab = m(a, b), bc = m(b, c), ca = m(c, a);
    G.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca);
  }
  return { dirs: Float64Array.from(V), tri: Uint16Array.from(G) };
}

/** Each vertex's neighbours (the one-ring), from the triangles. */
export function neighbours(tri: ArrayLike<number>, nverts: number): number[][] {
  const sets = Array.from({ length: nverts }, () => new Set<number>());
  for (let t = 0; t < tri.length; t += 3) {
    for (let i = 0; i < 3; i++) {
      const a = tri[t + i]!, b = tri[t + (i + 1) % 3]!;
      sets[a]!.add(b); sets[b]!.add(a);
    }
  }
  return sets.map((s) => [...s].sort((p, q) => p - q));
}

/** The cosine between a triangle's normal and the mean of its corners' unit normals. */
function triangleAgreement(pos: ArrayLike<number>, nrm: ArrayLike<number>, tri: ArrayLike<number>, t: number): number {
  const a = tri[3 * t]! * 3, b = tri[3 * t + 1]! * 3, c = tri[3 * t + 2]! * 3;
  const ux = pos[b]! - pos[a]!, uy = pos[b + 1]! - pos[a + 1]!, uz = pos[b + 2]! - pos[a + 2]!;
  const vx = pos[c]! - pos[a]!, vy = pos[c + 1]! - pos[a + 1]!, vz = pos[c + 2]! - pos[a + 2]!;
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, nl = Math.hypot(nx, ny, nz);
  const mx = nrm[a]! + nrm[b]! + nrm[c]!, my = nrm[a + 1]! + nrm[b + 1]! + nrm[c + 1]!, mz = nrm[a + 2]! + nrm[b + 2]! + nrm[c + 2]!;
  const ml = Math.hypot(mx, my, mz);
  if (!(nl > 0) || !(ml > 0)) return -1;
  return (nx * mx + ny * my + nz * mz) / (nl * ml);
}

/** A relaxation move is undone for the corners of a triangle whose normal it tilts this far from the
 *  surface's (cosine), or whose directions it turns inside out. */
const MIN_AGREEMENT = 0.3;

function normalsAt(f: Sdf, pos: ArrayLike<number>): Float64Array {
  const nrm = new Float64Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) nrm.set(unitGradient(f, pos[i]!, pos[i + 1]!, pos[i + 2]!), i);
  return nrm;
}

/** det(a, b, c) of three directions: positive while the spherical triangle keeps its orientation. */
function orientation(d: ArrayLike<number>, tri: ArrayLike<number>, t: number): number {
  const a = tri[3 * t]! * 3, b = tri[3 * t + 1]! * 3, c = tri[3 * t + 2]! * 3;
  return d[a]! * (d[b + 1]! * d[c + 2]! - d[b + 2]! * d[c + 1]!)
    - d[a + 1]! * (d[b]! * d[c + 2]! - d[b + 2]! * d[c]!)
    + d[a + 2]! * (d[b]! * d[c + 1]! - d[b + 1]! * d[c]!);
}

/**
 * Step 3: the relaxation, in the directions (see the header). The vertices move on the unit sphere and
 * are baked radially after every sweep, so a vertex can never leave the outermost surface or jump to
 * another part of the body. The metric at a surface point is M = |II| + κ0·(I − nnᵀ); an edge's
 * weight is its metric length per unit of direction, √(eᵀ·M̄·e) / |Δd| (e the surface edge, Δd the
 * direction edge, M̄ the mean of its ends' metrics). A vertex moves `step` of the way to the weighted
 * mean of its neighbours' directions: at equilibrium neighbouring edges have equal metric lengths,
 * and the chord error, which goes as the metric length squared, is about even over the surface.
 */
export function relax(f: Sdf, start: Float64Array, tri: Uint16Array, sweeps: number, options: BakeOptions): Float64Array {
  const n = start.length / 3, ring = neighbours(tri, n), ntris = tri.length / 3;
  let dirs = Float64Array.from(start);
  let pos = radialBake(f, dirs);
  let nrm = normalsAt(f, pos);
  const metric = new Float64Array(n * 9);
  for (let sweep = 0; sweep < sweeps; sweep++) {
    for (let i = 0; i < n; i++) {
      const { M, n: nn } = curvatureTensor(f, pos[3 * i]!, pos[3 * i + 1]!, pos[3 * i + 2]!, 0.02, options.concave);
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) metric[9 * i + 3 * r + c] = M[3 * r + c]! + options.kappa0 * ((r === c ? 1 : 0) - nn[r]! * nn[c]!);
      }
    }
    const nextDirs = new Float64Array(dirs.length), nextPos = new Float64Array(pos.length);
    for (let i = 0; i < n; i++) {
      const dx = dirs[3 * i]!, dy = dirs[3 * i + 1]!, dz = dirs[3 * i + 2]!;
      let sx = 0, sy = 0, sz = 0, sw = 0, shortest = Infinity;
      for (const j of ring[i]!) {
        const ax = dirs[3 * j]! - dx, ay = dirs[3 * j + 1]! - dy, az = dirs[3 * j + 2]! - dz, a2 = ax * ax + ay * ay + az * az;
        const e = [pos[3 * j]! - pos[3 * i]!, pos[3 * j + 1]! - pos[3 * i + 1]!, pos[3 * j + 2]! - pos[3 * i + 2]!];
        let q = 0;
        for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) q += e[r]! * (metric[9 * i + 3 * r + c]! + metric[9 * j + 3 * r + c]!) * e[c]!;
        const w = Math.sqrt(Math.max(q / 2, 1e-12) / a2);
        sx += w * ax; sy += w * ay; sz += w * az; sw += w;
        shortest = Math.min(shortest, a2);
      }
      let mx = sx / sw * options.step, my = sy / sw * options.step, mz = sz / sw * options.step;
      const along = mx * dx + my * dy + mz * dz;
      mx -= along * dx; my -= along * dy; mz -= along * dz;
      const reach = Math.sqrt(shortest) / 3, moved = Math.hypot(mx, my, mz);
      if (moved > reach) { mx *= reach / moved; my *= reach / moved; mz *= reach / moved; }
      let x = dx + mx, y = dy + my, z = dz + mz;
      const l = Math.hypot(x, y, z);
      x /= l; y /= l; z /= l;
      const t = newtonAlongRay(f, x, y, z, Math.hypot(pos[3 * i]!, pos[3 * i + 1]!, pos[3 * i + 2]!));
      if (t === null) {
        nextDirs.set([dx, dy, dz], 3 * i); nextPos.set([pos[3 * i]!, pos[3 * i + 1]!, pos[3 * i + 2]!], 3 * i);
      } else {
        nextDirs.set([x, y, z], 3 * i); nextPos.set([x * t, y * t, z * t], 3 * i);
      }
    }
    const nextNrm = normalsAt(f, nextPos);
    for (let guard = 0; guard < 50; guard++) {
      const undo = new Set<number>();
      for (let t = 0; t < ntris; t++) {
        if (orientation(nextDirs, tri, t) <= 0 || triangleAgreement(nextPos, nextNrm, tri, t) < MIN_AGREEMENT) {
          for (let c = 0; c < 3; c++) undo.add(tri[3 * t + c]!);
        }
      }
      if (undo.size === 0) break;
      for (const v of undo) {
        for (let c = 0; c < 3; c++) {
          nextDirs[3 * v + c] = dirs[3 * v + c]!; nextPos[3 * v + c] = pos[3 * v + c]!; nextNrm[3 * v + c] = nrm[3 * v + c]!;
        }
      }
    }
    dirs = nextDirs; pos = nextPos; nrm = nextNrm;
  }
  return dirs;
}

/** Steps 1–4 for one shape, at every level from `startLevel` to `maxLevel`: the relaxed directions
 *  of each level are subdivided into the next and relaxed again (coarse to fine, so a vertex never
 *  has far to travel). Each level's mesh is the full radial bake of its directions (the sphere march
 *  from outside, so the outermost surface). Returns the meshes by level. */
export function bakeShape(shape: Pick<AvatarShape, 'sdf'>, maxLevel: number, options: BakeOptions = BAKE_OPTIONS): Map<number, BakedMesh> {
  const f = shape.sdf, out = new Map<number, BakedMesh>();
  const startLevel = Math.min(options.startLevel, maxLevel);
  const ico = icosphere(startLevel);
  let dirs = ico.dirs, tri = ico.tri;
  for (let level = startLevel; level <= maxLevel; level++) {
    if (level > startLevel) ({ dirs, tri } = subdivide(dirs, tri));
    const sweeps = options.iterations[Math.min(level - startLevel, options.iterations.length - 1)] ?? 0;
    if (sweeps > 0) dirs = relax(f, dirs, tri, sweeps, options);
    const pos = radialBake(f, dirs);
    out.set(level, { level, pos, nrm: normalsAt(f, pos), tri });
  }
  return out;
}

// ── Checks ─────────────────────────────────────────────────────────────────────────────────────

/** The largest |f| over the vertices (box units). */
export function surfaceError(f: Sdf, pos: ArrayLike<number>): number {
  let worst = 0;
  for (let i = 0; i < pos.length; i += 3) worst = Math.max(worst, Math.abs(f(pos[i]!, pos[i + 1]!, pos[i + 2]!)));
  return worst;
}

/** The smallest cosine between a triangle's normal and the SDF's gradient at its centroid; a flip is
 *  ≤ 0. Also the smallest triangle area (box units²), so a collapsed triangle shows. */
export function flipCheck(f: Sdf, pos: ArrayLike<number>, tri: ArrayLike<number>): { minCos: number; minArea: number } {
  let minCos = Infinity, minArea = Infinity;
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t]! * 3, b = tri[t + 1]! * 3, c = tri[t + 2]! * 3;
    const ux = pos[b]! - pos[a]!, uy = pos[b + 1]! - pos[a + 1]!, uz = pos[b + 2]! - pos[a + 2]!;
    const vx = pos[c]! - pos[a]!, vy = pos[c + 1]! - pos[a + 1]!, vz = pos[c + 2]! - pos[a + 2]!;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, nl = Math.hypot(nx, ny, nz);
    const g = unitGradient(f, (pos[a]! + pos[b]! + pos[c]!) / 3, (pos[a + 1]! + pos[b + 1]! + pos[c + 1]!) / 3, (pos[a + 2]! + pos[b + 2]! + pos[c + 2]!) / 3);
    minArea = Math.min(minArea, nl / 2);
    minCos = Math.min(minCos, nl > 0 ? (nx * g[0] + ny * g[1] + nz * g[2]) / nl : -1);
  }
  return { minCos, minArea };
}

/** A closed two-manifold: complete adjacency (each edge has one triangle on each side, never the
 *  same one twice), every vertex used, Euler characteristic V − E + F = 2. */
export function closureCheck(tri: ArrayLike<number>, nverts: number): { closed: boolean; euler: number; problem: string | null } {
  try {
    const adj = adjacency(tri);
    const used = new Uint8Array(nverts);
    for (let i = 0; i < tri.length; i++) used[tri[i]!] = 1;
    if (used.includes(0)) return { closed: false, euler: NaN, problem: 'a vertex no triangle uses' };
    for (let t = 0; t < adj.length / 3; t++) {
      for (let i = 0; i < 3; i++) {
        const o = adj[3 * t + i]!;
        if (o === t) return { closed: false, euler: NaN, problem: `triangle ${t} is its own neighbour` };
        if (![0, 1, 2].some((j) => adj[3 * o + j] === t)) return { closed: false, euler: NaN, problem: `adjacency not symmetric at ${t}` };
      }
    }
    const F = tri.length / 3, E = (tri.length) / 2;
    const euler = nverts - E + F;
    return { closed: euler === 2, euler, problem: euler === 2 ? null : `Euler characteristic ${euler}` };
  } catch (error) {
    return { closed: false, euler: NaN, problem: (error as Error).message };
  }
}

/** Whether parts of the body can hide other parts when it turns: the body is not convex. Measured as
 *  the greatest height of any vertex above another vertex's tangent plane (box units): 0 for a convex
 *  body (every tangent plane supports it), the depth of its deepest hollow otherwise. */
export function selfHiding(pos: ArrayLike<number>, nrm: ArrayLike<number>, tol = SELF_HIDING_DEPTH): { selfHiding: boolean; depth: number } {
  const n = pos.length / 3;
  let depth = 0;
  for (let i = 0; i < n; i++) {
    const nx = nrm[3 * i]!, ny = nrm[3 * i + 1]!, nz = nrm[3 * i + 2]!, px = pos[3 * i]!, py = pos[3 * i + 1]!, pz = pos[3 * i + 2]!;
    for (let j = 0; j < n; j++) {
      const d = nx * (pos[3 * j]! - px) + ny * (pos[3 * j + 1]! - py) + nz * (pos[3 * j + 2]! - pz);
      if (d > depth) depth = d;
    }
  }
  return { selfHiding: depth > tol, depth };
}

/** A hollow shallower than this (box units, 0.09 px at the web's largest face) is rounding. */
export const SELF_HIDING_DEPTH = 0.01;

// ── The outline ────────────────────────────────────────────────────────────────────────────────

/** Uniform random rotations (unit quaternions from a seeded source, Shoemake's method). */
export function randomRotations(count: number, seed: number): Mat3[] {
  const random = seededRandom(seed), out: Mat3[] = [];
  for (let i = 0; i < count; i++) {
    const u1 = random(), u2 = random() * 2 * Math.PI, u3 = random() * 2 * Math.PI;
    const a = Math.sqrt(1 - u1), b = Math.sqrt(u1);
    const [w, x, y, z] = [a * Math.sin(u2), a * Math.cos(u2), b * Math.sin(u3), b * Math.cos(u3)];
    out.push([
      [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
      [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
      [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
    ]);
  }
  return out;
}

/** The outer outline of a mesh seen along −z after the rotation R (view = R · p): for each of `count`
 *  directions θ from the projected centre, the farthest crossing r of the projected contour edges and
 *  the depth z there. Assumes the projection contains the origin (true for every shape: the centre
 *  is inside the body). */
/**
 * The orientations a shape is seen in most, checked on top of the random ones: its rest pose, and the
 * rest pose after a quarter turn about each axis it turns about (body space, `orientation = rest · R`:
 * a spin's `axes`; a roll's own x, y and z). Normalised axes; names for the report.
 */
export function restOrientations(shape: Pick<AvatarShape, 'rest' | 'turns'>): Array<{ name: string; R: Mat3 }> {
  const axes: readonly Vec3[] = shape.turns.kind === 'spin' ? shape.turns.axes : [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const out = [{ name: 'rest', R: shape.rest }];
  for (const a of axes) {
    const l = Math.hypot(a[0], a[1], a[2]);
    const unit: Vec3 = [a[0] / l, a[1] / l, a[2] / l];
    out.push({ name: `rest + 90° about (${a.map((v) => +v.toFixed(3)).join(', ')})`, R: mul(shape.rest, rotAxis(unit, Math.PI / 2)) });
  }
  return out;
}

export function meshOutline(pos: ArrayLike<number>, tri: ArrayLike<number>, R: Mat3, count: number): { r: Float64Array; z: Float64Array } {
  const n = pos.length / 3, q = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) {
    const x = pos[3 * i]!, y = pos[3 * i + 1]!, z = pos[3 * i + 2]!;
    for (let c = 0; c < 3; c++) q[3 * i + c] = R[c]![0] * x + R[c]![1] * y + R[c]![2] * z;
  }
  const facing = new Int8Array(tri.length / 3);
  for (let t = 0; t < tri.length / 3; t++) {
    const a = tri[3 * t]! * 3, b = tri[3 * t + 1]! * 3, c = tri[3 * t + 2]! * 3;
    const cz = (q[b]! - q[a]!) * (q[c + 1]! - q[a + 1]!) - (q[b + 1]! - q[a + 1]!) * (q[c]! - q[a]!);
    facing[t] = cz > 0 ? 1 : -1;
  }
  const adj = adjacency(tri);
  const r = new Float64Array(count).fill(-1), zs = new Float64Array(count);
  const TAU = 2 * Math.PI;
  for (let t = 0; t < tri.length / 3; t++) {
    for (let i = 0; i < 3; i++) {
      const o = adj[3 * t + i]!;
      if (o < t || facing[o] === facing[t]) continue;   // each contour edge once
      const A = tri[3 * t + i]! * 3, B = tri[3 * t + (i + 1) % 3]! * 3;
      const ax = q[A]!, ay = q[A + 1]!, bx = q[B]!, by = q[B + 1]!;
      let ta = Math.atan2(ay, ax), tb = Math.atan2(by, bx);
      if (tb - ta > Math.PI) ta += TAU; else if (ta - tb > Math.PI) tb += TAU;
      const lo = Math.min(ta, tb), hi = Math.max(ta, tb);
      const dx = bx - ax, dy = by - ay;
      for (let k = Math.ceil(lo / TAU * count); k <= Math.floor(hi / TAU * count); k++) {
        const th = k / count * TAU, ux = Math.cos(th), uy = Math.sin(th);
        const den = ux * dy - uy * dx;
        if (Math.abs(den) < 1e-15) continue;
        const rr = (ax * dy - ay * dx) / den, s = (ax * uy - ay * ux) / den;
        if (s < -1e-9 || s > 1 + 1e-9 || rr <= 0) continue;
        const kk = ((k % count) + count) % count;
        if (rr > r[kk]!) { r[kk] = rr; zs[kk] = q[A + 2]! + s * (q[B + 2]! - q[A + 2]!); }
      }
    }
  }
  for (let k = 0; k < count; k++) if (!(r[k]! > 0)) throw new Error(`the outline has no crossing at direction ${k}`);
  return { r, z: zs };
}

/** The SDF's own outline along the same directions, seeded by the mesh's: the r where the view line
 *  (x, y) = r·(cos θ, sin θ) just touches the solid, min over z of f = 0. The min over z is Newton's
 *  method from the mesh's depth there, so it finds the part of the body the mesh's outline shows. */
export function sdfOutline(f: Sdf, R: Mat3, seed: { r: Float64Array; z: Float64Array }): Float64Array {
  const count = seed.r.length, out = new Float64Array(count);
  // Model point of a view point: Rᵀ · (x, y, z).
  const at = (x: number, y: number, z: number): number =>
    f(R[0]![0] * x + R[1]![0] * y + R[2]![0] * z, R[0]![1] * x + R[1]![1] * y + R[2]![1] * z, R[0]![2] * x + R[1]![2] * y + R[2]![2] * z);
  for (let k = 0; k < count; k++) {
    const th = k / count * 2 * Math.PI, ux = Math.cos(th), uy = Math.sin(th);
    let z = seed.z[k]!;
    const minZ = (rr: number): number => {
      const x = rr * ux, y = rr * uy, h = 1e-3;
      let value = at(x, y, z);
      for (let it = 0; it < 40; it++) {
        const fm = at(x, y, z - h), fp = at(x, y, z + h);
        const d1 = (fp - fm) / (2 * h), d2 = (fp - 2 * value + fm) / (h * h);
        let step = d2 > 1e-9 ? -d1 / d2 : -Math.sign(d1) * 0.5;
        step = Math.max(-2, Math.min(2, step));
        const nz = z + step, nv = at(x, y, nz);
        if (nv > value && Math.abs(step) > 1e-6) {
          // Newton overshot: halve until it descends.
          let s = step / 2, ok = false;
          for (let j = 0; j < 30; j++) { const v = at(x, y, z + s); if (v <= value) { z += s; value = v; ok = true; break; } s /= 2; }
          if (!ok) break;
        } else { z = nz; value = nv; }
        if (Math.abs(step) < 1e-8) break;
      }
      return value;
    };
    let r0 = seed.r[k]!, h0 = minZ(r0), r1 = r0 + 0.01, h1 = minZ(r1);
    for (let it = 0; it < 40 && Math.abs(r1 - r0) > 1e-9; it++) {
      if (h1 === h0) break;
      const r2 = r1 - h1 * (r1 - r0) / (h1 - h0);
      r0 = r1; h0 = h1; r1 = Math.max(0, Math.min(r2, seed.r[k]! + 5)); h1 = minZ(r1);
    }
    out[k] = r1;
  }
  return out;
}

function pointToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const s = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - ax - s * dx, py - ay - s * dy);
}

/** The symmetric Hausdorff distance between two closed outlines sampled along the same directions
 *  (each point against the other's polyline near the same direction). */
export function outlineDistance(a: Float64Array, b: Float64Array, window = 12): number {
  const count = a.length, TAU = 2 * Math.PI;
  const xy = (r: Float64Array, k: number): [number, number] => {
    const kk = ((k % count) + count) % count, th = kk / count * TAU;
    return [r[kk]! * Math.cos(th), r[kk]! * Math.sin(th)];
  };
  let worst = 0;
  for (const [from, to] of [[a, b], [b, a]] as const) {
    for (let k = 0; k < count; k++) {
      const [px, py] = xy(from, k);
      let best = Infinity;
      for (let j = k - window; j < k + window; j++) {
        const [ax, ay] = xy(to, j), [bx, by] = xy(to, j + 1);
        best = Math.min(best, pointToSegment(px, py, ax, ay, bx, by));
      }
      worst = Math.max(worst, best);
    }
  }
  return worst;
}

/** Where each level is drawn, and its largest box (px): the outline check's scale. The web's call
 *  face (xl, about 900 device px), the desktop library's mesh body (up to 640 px), the watch's box. */
export const BAKE_TARGETS = [
  { name: 'web', level: 4, px: 900, limitPx: 1 },
  { name: 'desktop', level: 4, px: 640, limitPx: 1 },
  { name: 'watch', level: 3, px: 404, limitPx: 2 },
] as const;
/*
 * `limitPx`: the outline error allowed at the target's largest box (docs/design.md; a design
 * decision over the first draft's 0.5 px). With every vertex on the surface the error cannot go much
 * under ∫κ dA / (2.6 · triangles): at level 3 on 404 px a plain ball is already at 0.52 px, and the
 * knobbed shapes (nube, konpeito, tetra konpeito) reach 0.95 px on the web and 1.79 px on the watch.
 * Today's hand-built watch cube is about 2 px off.
 */

export const OUTLINE_SAMPLES = 2048;
export const OUTLINE_ORIENTATIONS = 64;
export const OUTLINE_SEED = 20261210;

/** The worst outline error (box units) of a mesh over the orientations, and where. */
export function outlineError(f: Sdf, pos: ArrayLike<number>, tri: ArrayLike<number>, rotations: readonly Mat3[], samples = OUTLINE_SAMPLES): { worst: number; at: number } {
  let worst = 0, at = -1;
  rotations.forEach((R, i) => {
    const mesh = meshOutline(pos, tri, R, samples);
    const exact = sdfOutline(f, R, mesh);
    const d = outlineDistance(mesh.r, exact);
    if (d > worst) { worst = d; at = i; }
  });
  return { worst, at };
}

// ── The rest silhouette ────────────────────────────────────────────────────────────────────────

/** Douglas–Peucker on a closed polyline: the points kept so no dropped point is farther than tol. */
export function simplifyClosed(points: ReadonlyArray<readonly [number, number]>, tol: number): Array<readonly [number, number]> {
  const n = points.length;
  // Split at the point farthest from the first, so both halves are open polylines.
  let far = 0, farD = -1;
  for (let i = 0; i < n; i++) {
    const d = Math.hypot(points[i]![0] - points[0]![0], points[i]![1] - points[0]![1]);
    if (d > farD) { farD = d; far = i; }
  }
  const keep = new Uint8Array(n);
  keep[0] = 1; keep[far] = 1;
  const stack: Array<[number, number]> = [[0, far], [far, n]];
  while (stack.length > 0) {
    const [s, e] = stack.pop()!;
    if (e - s < 2) continue;
    const A = points[s]!, B = points[e % n]!;
    let idx = -1, dmax = 0;
    for (let i = s + 1; i < e; i++) {
      const d = pointToSegment(points[i]![0], points[i]![1], A[0], A[1], B[0], B[1]);
      if (d > dmax) { dmax = d; idx = i; }
    }
    if (dmax > tol) { keep[idx] = 1; stack.push([s, idx], [idx, e]); }
  }
  return points.filter((_, i) => keep[i] === 1);
}

/** The rest outline as an SVG path in the face's box (box units, origin at the centre, y down),
 *  from the SDF's exact outline, simplified within `tol` and written to 0.01. */
export function restSilhouette(f: Sdf, rest: Mat3, seedMesh: BakedMesh, samples = OUTLINE_SAMPLES, tol = 0.02): { path: string; points: Array<readonly [number, number]>; exact: Float64Array } {
  const mesh = meshOutline(seedMesh.pos, seedMesh.tri, rest, samples);
  const exact = sdfOutline(f, rest, mesh);
  const pts = Array.from(exact, (r, k) => {
    const th = k / samples * 2 * Math.PI;
    return [r * Math.cos(th), -r * Math.sin(th)] as const;
  });
  const kept = simplifyClosed(pts, tol);
  const fmt = (v: number): string => { const s = (Math.round(v * 100) / 100).toFixed(2).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };
  const path = kept.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${fmt(x)} ${fmt(y)}`).join('') + 'Z';
  return { path, points: kept, exact };
}
