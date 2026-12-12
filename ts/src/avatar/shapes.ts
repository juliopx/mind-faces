import { AVATAR_SHAPES, type AvatarShapeId } from '../core/avatarShapes.js';
import { REST, mul, rotAxis, type Mat3, type Vec3 } from '../cube/cubeMatrix.js';

/*
 * The avatar shapes (docs/design.md): each body as a signed distance function, with its
 * rest pose, its turn set, its face layout and its size factor. Ported number for number from the
 * the original shapes prototype (not in this repository: `SHAPES`, the size loop under it
 * and the distance helpers above it). The bake (`tools/avatar-bake.ts`) turns each SDF into meshes;
 * nothing evaluates an SDF at run time.
 *
 * Spaces. The prototype works in fractions of its square stage, y up, z towards the viewer. The
 * library's box is that stage at 100 box units across (`cubeGeometry.ts`), so a shape's `sdf` takes
 * and returns box units: `sdf(p) = 100 · k · f(p / (100 · k))`, with `f` the prototype's function in
 * stage units and `k` the shape's size factor (the prototype's `f0(p / k) · k`). The mesh is drawn
 * as `head · stretch · orientation · p` and the orientation at rest is `rest` (the prototype's `base`).
 *
 * Domain. Every function is finite everywhere; the soft polyhedra (log-sum-exp of planes) underflow
 * to −∞ only for points millions of units inside, never reached. They are 1-Lipschitz but not exact
 * distances away from the surface (smooth unions and log-sum-exp underestimate the distance), so a
 * small |sdf| means close to the surface, not a measured distance. Each is a solid star-shaped about
 * the origin along the bake's rays (the bake checks it: no flipped triangle).
 */

export type { AvatarShapeId } from '../core/avatarShapes.js';

/** How a body turns (the motion design's turn, this table only picks the axes):
 *  - `roll`: a quarter (or half) turn about one of its own axes, as the cube does (`CubeRoll`: the
 *    prototype's `CUBE_ROLLS`, ±90° twice as likely as 180°), landing on its rest pose again;
 *  - `spin`: once round about one of `axes` (body space, jittered as the motion design says) on a state
 *    change, a hop when only the face changes. */
export type AvatarTurns =
  | { readonly kind: 'roll' }
  | { readonly kind: 'spin'; readonly axes: readonly Vec3[] };

/** Where the face plane sits on the body: its scale `s` (1 = the cube's face, 69.3 box units
 *  across), how far it drops `y` (box units, down) and how far in front of the centre it floats `d`
 *  (box units). The prototype's `face` times its size factor, in box units. */
export interface AvatarFaceLayout {
  readonly s: number;
  readonly y: number;
  readonly d: number;
}

export interface AvatarShape {
  readonly id: AvatarShapeId;
  /** The name a person sees (Spanish, as the app). */
  readonly label: string;
  /** The size factor baked into `sdf` and `face` (the prototype's loop under `SHAPES`). */
  readonly size: number;
  /** Signed distance, box units in and out, negative inside. */
  readonly sdf: (x: number, y: number, z: number) => number;
  /** The orientation at rest (row-major rotation applied to column vectors). */
  readonly rest: Mat3;
  readonly turns: AvatarTurns;
  readonly face: AvatarFaceLayout;
}

// ── The prototype's distance helpers, in stage units ───────────────────────────────────────────

const len = Math.hypot;

function sdSphere(x: number, y: number, z: number, cx: number, cy: number, cz: number, r: number): number {
  return len(x - cx, y - cy, z - cz) - r;
}

/** A box of half-side `b` with every edge rounded by `r`. */
function sdBox(x: number, y: number, z: number, b: number, r: number): number {
  const qx = Math.abs(x) - b, qy = Math.abs(y) - b, qz = Math.abs(z) - b;
  return len(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
}

/** A cylinder along y, radius `ra`, half-height `h`, rounded by `r`. */
function sdCyl(x: number, y: number, z: number, ra: number, h: number, r: number): number {
  const dx = len(x, z) - ra, dy = Math.abs(y) - h;
  return Math.min(Math.max(dx, dy), 0) + len(Math.max(dx, 0), Math.max(dy, 0)) - r;
}

/** A cone along y, radius r1 at −h and r2 at +h, with every edge rounded by r. */
function sdCone(x: number, y: number, z: number, h: number, r1: number, r2: number, r: number): number {
  const qx = len(x, z), qy = y, kx = r2 - r1, ky = 2 * h;
  const cax = qx - Math.min(qx, qy < 0 ? r1 : r2), cay = Math.abs(qy) - h;
  const t = Math.min(1, Math.max(0, ((r2 - qx) * kx + (h - qy) * ky) / (kx * kx + ky * ky)));
  const cbx = qx - r2 + kx * t, cby = qy - h + ky * t;
  return ((cbx < 0 && cay < 0) ? -1 : 1) * Math.sqrt(Math.min(cax * cax + cay * cay, cbx * cbx + cby * cby)) - r;
}

/** Two balls of different size and everything between them (iq's round cone, any axis). */
function sdRoundCone(x: number, y: number, z: number, A: Vec3, r1: number, B: Vec3, r2: number): number {
  const bx = B[0] - A[0], by = B[1] - A[1], bz = B[2] - A[2];
  const l2 = bx * bx + by * by + bz * bz, rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1 / l2;
  const px = x - A[0], py = y - A[1], pz = z - A[2];
  const yy = px * bx + py * by + pz * bz, zz = yy - l2;
  const vx = px * l2 - bx * yy, vy = py * l2 - by * yy, vz = pz * l2 - bz * yy;
  const x2 = vx * vx + vy * vy + vz * vz, y2 = yy * yy * l2, z2 = zz * zz * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
  if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
  return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - r1;
}

/** The polynomial smooth minimum of radius k. */
function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** Planes joined by a smooth max (log-sum-exp): every edge and corner rounded by about k. */
function softPlanes(ds: readonly number[], k: number): number {
  let sum = 0;
  for (const v of ds) sum += Math.exp(v / k);
  return k * Math.log(sum);
}

/** An n-sided prism along z: side planes at distance c (the first at angle `turn`), caps at ±L. */
function prismSdf(n: number, c: number, L: number, k: number, turn = 0) {
  const dirs = Array.from({ length: n }, (_, i) => [Math.cos(turn + i * 2 * Math.PI / n), Math.sin(turn + i * 2 * Math.PI / n)] as const);
  return (x: number, y: number, z: number): number =>
    softPlanes([...dirs.map(([cx, sy]) => x * cx + y * sy - c), z - L, -z - L], k);
}

/** Konpeito's twelve knobs: an icosahedron's corners, one five-fold axis towards the viewer. */
const KONPEITO: readonly Vec3[] = (() => {
  const z = 1 / Math.sqrt(5), r = 2 / Math.sqrt(5);
  const v: Vec3[] = [[0, 0, 1], [0, 0, -1]];
  for (let i = 0; i < 5; i++) {
    const a = Math.PI / 2 + i * 2 * Math.PI / 5, b = a + Math.PI / 5;
    v.push([r * Math.cos(a), r * Math.sin(a), z], [r * Math.cos(b), r * Math.sin(b), -z]);
  }
  return v.map((c) => [c[0] * 0.22, c[1] * 0.22, c[2] * 0.22] as const);
})();

/** Nube's seven balls: centre x, y, z and radius. */
const CLOUD: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, -0.03, 0, 0.2], [-0.2, -0.08, 0, 0.15], [0.21, -0.07, 0, 0.16], [-0.08, 0.12, 0, 0.165],
  [0.11, 0.09, 0, 0.15], [0, -0.05, 0.11, 0.17], [0, -0.02, -0.11, 0.17],
];

/** Tetra konpeito's four knobs: a tetrahedron's corners. */
const TETRA_KNOBS: readonly Vec3[] = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]];

const SQRT3 = Math.sqrt(3);
const OCTA_SIGNS: readonly Vec3[] = [1, -1].flatMap((a) => [1, -1].flatMap((b) => [1, -1].map((c) => [a, b, c] as const)));

// ── The shapes in stage units, at the prototype's own size (factor 1) ──────────────────────────

type StageSdf = (x: number, y: number, z: number) => number;

const STAGE_SDF: Record<AvatarShapeId, StageSdf> = {
  // Design decision: the rounder cube (was core 0.167, radius 0.11).
  cubo: (x, y, z) => sdBox(x, y, z, 0.137, 0.14),
  bola: (x, y, z) => sdSphere(x, y, z, 0, 0, 0, 0.31),
  cojin: (x, y, z) => smin(sdBox(x, y, z, 0.125, 0.15), sdSphere(x, y, z, 0, 0, 0, 0.31), 0.05),
  malvavisco: (x, y, z) => sdCyl(x, y, z, 0.15, 0.08, 0.12),
  gominola: (x, y, z) => sdCone(x, y - 0.01, z, 0.155, 0.2, 0.03, 0.095),
  gota: (x, y, z) => sdRoundCone(x, y, z, [0, -0.06, 0], 0.25, [0, 0.27, 0], 0.035),
  nube: (x, y, z) => {
    let d = 1;
    for (const [cx, cy, cz, r] of CLOUD) d = smin(d, sdSphere(x, y, z, cx, cy, cz, r), 0.05);
    return d;
  },
  konpeito: (x, y, z) => {
    let d = sdSphere(x, y, z, 0, 0, 0, 0.23);
    for (const [cx, cy, cz] of KONPEITO) d = smin(d, sdSphere(x, y, z, cx, cy, cz, 0.085), 0.045);
    return d;
  },
  tetra: (x, y, z) => {
    const k = 0.09, c = 0.23;
    return softPlanes([-x - y - z, -x + y + z, x - y + z, x + y - z].map((d) => d / SQRT3 - c), k);
  },
  piramide: (x, y0, z) => {
    const y = y0 + 0.17, a = 0.4, H = 0.68, k = 0.07, L = Math.hypot(H, a);
    return softPlanes([
      -y, (H * x + a * y - a * H) / L, (-H * x + a * y - a * H) / L, (H * z + a * y - a * H) / L, (-H * z + a * y - a * H) / L,
    ], k);
  },
  prismatri: prismSdf(3, 0.2, 0.26, 0.07, -Math.PI / 2),
  prismahex: prismSdf(6, 0.3, 0.26, 0.045),
  octaedro: (x, y, z) => softPlanes(OCTA_SIGNS.map(([a, b, c]) => (a * x + b * y + c * z) / SQRT3 - 0.29), 0.06),
  tetrakonpeito: (x, y, z) => {
    let d = sdSphere(x, y, z, 0, 0, 0, 0.19);
    for (const [cx, cy, cz] of TETRA_KNOBS) d = smin(d, sdSphere(x, y, z, cx * 0.13, cy * 0.13, cz * 0.13, 0.13), 0.07);
    return d;
  },
};

// ── Poses, turns and faces ─────────────────────────────────────────────────────────────────────

const X: Vec3 = [1, 0, 0], Y: Vec3 = [0, 1, 0], Z: Vec3 = [0, 0, 1];
const deg = (d: number): number => d * Math.PI / 180;
const RX = (a: number): Mat3 => rotAxis(X, a), RY = (a: number): Mat3 => rotAxis(Y, a), RZ = (a: number): Mat3 => rotAxis(Z, a);
const IDENT: Mat3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
/** The prototype's `DIAG`: norm(1, 0.35, 0). */
const DIAG: Vec3 = (() => { const n = Math.hypot(1, 0.35); return [1 / n, 0.35 / n, 0] as const; })();
/** Corner-on turned upside down: a tip down, a face's centre towards the viewer (tetra, tetra konpeito). */
const REST_FLIPPED: Mat3 = mul(RZ(Math.PI), REST);

const ROLL: AvatarTurns = { kind: 'roll' };
const spin = (...axes: Vec3[]): AvatarTurns => ({ kind: 'spin', axes });

/**
 * The cube's size factor: the motion design keeps the rounder cube as wide at rest as the drawn cube
 * (the face layout depends on it), so the prototype's rounded box (core 0.137, radius 0.14, an
 * inradius at rest of 0.137·√2 + 0.14 stage) grows until that inradius is the drawn cube's
 * CUBE_HALF·√2 = 24.5·√2 box units: k = 0.245·√2 / (0.137·√2 + 0.14) ≈ 1.03816. The same cube as the
 * C engine's hand-built mesh (`host/make_cube_mesh.py`). Its face layout is not scaled.
 */
export const CUBE_SIZE = (0.245 * Math.SQRT2) / (0.137 * Math.SQRT2 + 0.14);

interface Spec {
  label: string;
  size: number;
  rest: Mat3;
  turns: AvatarTurns;
  /** The prototype's face (stage units, before the size factor). */
  face: AvatarFaceLayout;
  /** Whether the face layout takes the size factor (every shape but the cube, see CUBE_SIZE). */
  faceScales?: false;
}

const SPECS: Record<AvatarShapeId, Spec> = {
  cubo: { label: 'Cubo', size: CUBE_SIZE, rest: REST, turns: ROLL, face: { s: 1, y: 0, d: 0.28 }, faceScales: false },
  bola: { label: 'Bola', size: 1.1, rest: IDENT, turns: spin(X), face: { s: 0.95, y: 0, d: 0.31 } },
  cojin: { label: 'Cojín', size: 1.12, rest: mul(RZ(deg(-5)), mul(RX(deg(13)), RY(deg(-19)))), turns: ROLL, face: { s: 0.9, y: 0, d: 0.3 } },
  malvavisco: { label: 'Malvavisco', size: 1.263, rest: RX(Math.PI / 2), turns: spin(Y, X), face: { s: 0.827, y: 0, d: 0.2 } },
  gominola: { label: 'Gominola', size: 1.16, rest: RX(deg(17)), turns: spin(X), face: { s: 0.77, y: 0.08, d: 0.26 } },
  gota: { label: 'Gota', size: 1.12, rest: RZ(deg(-17)), turns: spin(Y), face: { s: 0.78, y: 0.06, d: 0.25 } },
  nube: { label: 'Nube', size: 1.1, rest: RY(deg(-10)), turns: spin(X, Y, DIAG), face: { s: 0.8, y: 0.035, d: 0.29 } },
  konpeito: { label: 'Konpeito', size: 1.1, rest: IDENT, turns: spin(Y, X), face: { s: 0.78, y: 0, d: 0.3 } },
  tetra: { label: 'Tetraedro', size: 1.1, rest: REST_FLIPPED, turns: spin(Y, X), face: { s: 0.78, y: 0.06, d: 0.3 } },
  piramide: { label: 'Pirámide', size: 1.1, rest: RX(-Math.PI / 2), turns: spin(Y, X), face: { s: 0.9, y: 0.03, d: 0.3 } },
  prismatri: { label: 'Prisma triangular', size: 1.1, rest: IDENT, turns: spin(Y, X), face: { s: 0.75, y: 0.05, d: 0.3 } },
  prismahex: { label: 'Prisma hexagonal', size: 1.1, rest: IDENT, turns: spin(Y, X), face: { s: 0.95, y: 0, d: 0.28 } },
  octaedro: { label: 'Octaedro', size: 1.1, rest: IDENT, turns: spin(Y, X), face: { s: 0.95, y: 0.05, d: 0.3 } },
  tetrakonpeito: { label: 'Tetra konpeito', size: 1.22, rest: REST_FLIPPED, turns: spin(Y, X), face: { s: 0.76, y: 0.07, d: 0.3 } },
};

/** Box units per stage. */
export const BOX_PER_STAGE = 100;

function build(id: AvatarShapeId): AvatarShape {
  const spec = SPECS[id], f = STAGE_SDF[id], scale = BOX_PER_STAGE * spec.size, inv = 1 / scale;
  const k = spec.faceScales === false ? 1 : spec.size;
  return {
    id,
    label: spec.label,
    size: spec.size,
    sdf: (x, y, z) => f(x * inv, y * inv, z * inv) * scale,
    rest: spec.rest,
    turns: spec.turns,
    face: { s: spec.face.s * k, y: spec.face.y * k * BOX_PER_STAGE, d: spec.face.d * k * BOX_PER_STAGE },
  };
}

/** Every avatar shape, by id, in `AVATAR_SHAPES` order. */
export const AVATAR_SHAPE_TABLE: Readonly<Record<AvatarShapeId, AvatarShape>> = Object.fromEntries(
  AVATAR_SHAPES.map((id) => [id, build(id)]),
) as Record<AvatarShapeId, AvatarShape>;

export function avatarShape(id: AvatarShapeId): AvatarShape {
  return AVATAR_SHAPE_TABLE[id];
}
