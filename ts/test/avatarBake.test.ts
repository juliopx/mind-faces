import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { AVATAR_SHAPES, type AvatarShapeId } from '../src/core/avatarShapes.js';
import { AVATAR_SHAPE_TABLE } from '../src/avatar/shapes.js';
import { AVATAR_SILHOUETTES } from '../src/avatar/silhouettes.js';
import { base64FromBytes, bytesFromBase64, decodeAvatarMesh, decodeAvatarTopology, type AvatarMeshData } from '../src/avatar/meshCodec.js';
import { TOPOLOGY } from '../src/avatar/meshes/topology.js';
import {
  BAKE_TARGETS, OUTLINE_ORIENTATIONS, OUTLINE_SEED, adjacency, bakeShape, closureCheck, curvatureTensor, flipCheck,
  icosphere, meshOutline, outlineDistance, outlineError, radialBake, randomRotations, restOrientations, sdfOutline, selfHiding,
  subdivide,
  surfaceError, unitGradient,
} from '../tools/avatarBake.js';
import {
  BAKE_COMMAND, BAKE_INPUTS, C_LEVELS, OUTPUT_PATHS, PACKAGE_ROOT, type CLevel, bakeHash, bakeOne, cFloat, cHeader, cShapeTables, outputDifference, renderOutputs,
  topologyModule, webMeshModule,
} from '../tools/avatarBakeOutputs.js';

/*
 * The avatar bake (docs/design.md): the method on cases with a known answer, then every
 * committed output (the web meshes, the C tables, the silhouettes) against the plan's checks: on the
 * surface, no flip, closed, the outline within its target's limit (1 px web and desktop, 2 px watch) at
 * the 64 seeded orientations and the rest poses. Last, staleness: the outputs carry the current bake's
 * hash, and a fresh bake of three shapes (cubo, bola and the knobbed tetrakonpeito) is what is committed,
 * but for a baked value one rounding step away on another machine (`outputDifference`;
 * `AVATAR_BAKE_FULL=1` rebakes all 14, about two minutes).
 */

/** A committed output, CRLF read as LF (a Windows checkout is not stale). */
const read = (path: string): string => readFileSync(join(PACKAGE_ROOT, path), 'utf8').replace(/\r\n/g, '\n');
const SLOW = 120_000;

// ── The method ─────────────────────────────────────────────────────────────────────────────────

describe('the icosphere', () => {
  it.each([0, 1, 2, 3, 4])('level %i: 10·4^l + 2 vertices, 20·4^l triangles, closed, outward', (level) => {
    const ico = icosphere(level), n = ico.dirs.length / 3;
    expect(n).toBe(10 * 4 ** level + 2);
    expect(ico.tri.length / 3).toBe(20 * 4 ** level);
    expect(closureCheck(ico.tri, n)).toEqual({ closed: true, euler: 2, problem: null });
    // Counter-clockwise seen from outside: each triangle's normal points away from the centre.
    expect(flipCheck((x, y, z) => Math.hypot(x, y, z) - 1, ico.dirs, ico.tri).minCos).toBeGreaterThan(0.9);
  });

  it('is the prototype\'s: its first faces, and the first new vertex the midpoint of 0 and 11', () => {
    const ico = icosphere(1);
    expect(Array.from(icosphere(0).tri.slice(0, 6))).toEqual([0, 11, 5, 0, 5, 1]);
    expect(Array.from(ico.tri.slice(0, 12))).toEqual([0, 12, 14, 11, 13, 12, 5, 14, 13, 12, 13, 14]);
    const t = (1 + Math.sqrt(5)) / 2, mid = [(-1 - t) / 2, t / 2, 1 / 2], l = Math.hypot(...mid);
    expect(Array.from(ico.dirs.slice(36, 39)).map((v) => v.toFixed(12))).toEqual(mid.map((v) => (v / l).toFixed(12)));
  });

  it('subdividing baked directions gives the same triangles as the icosphere a level up', () => {
    const two = icosphere(2);
    let { dirs, tri } = { dirs: two.dirs, tri: two.tri };
    for (const level of [3, 4]) {
      ({ dirs, tri } = subdivide(dirs, tri));
      const ico = icosphere(level);
      expect(tri).toEqual(ico.tri);
      expect(Array.from(dirs).every((v, i) => Math.abs(v - ico.dirs[i]!) < 1e-12)).toBe(true);
    }
  });

  it('adjacency: the neighbour across each edge holds the same edge reversed', () => {
    const tri = icosphere(2).tri, adj = adjacency(tri);
    for (let t = 0; t < tri.length / 3; t++) {
      for (let i = 0; i < 3; i++) {
        const a = tri[3 * t + i]!, b = tri[3 * t + (i + 1) % 3]!, o = adj[3 * t + i]!;
        const edges = [0, 1, 2].map((j) => [tri[3 * o + j], tri[3 * o + (j + 1) % 3]]);
        expect(edges).toContainEqual([b, a]);
      }
    }
    expect(() => adjacency([0, 1, 2])).toThrow(/open edge/);
  });
});

describe('a ball: the known answer', () => {
  const R = 34.1, ball = (x: number, y: number, z: number) => Math.hypot(x, y, z) - R;
  const mesh = bakeShape({ sdf: ball }, 3).get(3)!;

  it('every vertex on the sphere, every normal radial', () => {
    for (let i = 0; i < mesh.pos.length; i += 3) {
      const r = Math.hypot(mesh.pos[i]!, mesh.pos[i + 1]!, mesh.pos[i + 2]!);
      expect(r).toBeCloseTo(R, 9);
      for (let c = 0; c < 3; c++) expect(mesh.nrm[i + c]!).toBeCloseTo(mesh.pos[i + c]! / r, 6);
    }
    expect(selfHiding(mesh.pos, mesh.nrm)).toEqual({ selfHiding: false, depth: 0 });
  });

  it('the exact outline is the circle of R, the mesh\'s lies inside it by at most the deepest cap', () => {
    const [R0] = randomRotations(1, 5);
    const seen = meshOutline(mesh.pos, mesh.tri, R0!, 512), exact = sdfOutline(ball, R0!, seen);
    for (let k = 0; k < 512; k++) {
      expect(exact[k]!).toBeCloseTo(R, 6);
      expect(seen.r[k]!).toBeLessThanOrEqual(R + 1e-9);
    }
    // The deepest cap: a triangle's circumradius ρ sits R − √(R² − ρ²) inside.
    let rho = 0;
    for (let t = 0; t < mesh.tri.length; t += 3) {
      const p = [0, 1, 2].map((c) => [0, 1, 2].map((k) => mesh.pos[mesh.tri[t + c]! * 3 + k]!));
      const e = [0, 1, 2].map((c) => Math.hypot(...([0, 1, 2].map((k) => p[c]![k]! - p[(c + 1) % 3]![k]!) as [number, number, number])));
      const s = (e[0]! + e[1]! + e[2]!) / 2, area = Math.sqrt(s * (s - e[0]!) * (s - e[1]!) * (s - e[2]!));
      rho = Math.max(rho, e[0]! * e[1]! * e[2]! / (4 * area));
    }
    const d = outlineDistance(seen.r, exact);
    expect(d).toBeGreaterThan(0);
    expect(d).toBeLessThanOrEqual(R - Math.sqrt(R * R - rho * rho) + 1e-6);
  });

  it('a radial bake of a ball is the icosphere times R', () => {
    const ico = icosphere(2), pos = radialBake(ball, ico.dirs);
    for (let i = 0; i < pos.length; i++) expect(pos[i]!).toBeCloseTo(ico.dirs[i]! * R, 9);
  });
});

describe('the curvature tensor: |II| in the tangent plane', () => {
  // Central differences of step 0.02 box units: off by about h²·κ³/2, 0.0125 for κ = 5.
  const TOL = 0.02;
  const expectNear = (value: number, expected: number): void => { expect(Math.abs(value - expected)).toBeLessThan(TOL); };
  const expectMatrix = (M: number[], expected: number[][]): void => {
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) expectNear(M[3 * i + j]!, expected[i]![j]!);
  };

  it('a ball of R: 1/R in every tangent direction, nothing along the normal', () => {
    const R = 0.31, { n, M, kmax } = curvatureTensor((x, y, z) => Math.hypot(x, y, z) - R, 0, R, 0);
    expect(n.map((v) => v + 0)).toEqual([0, 1, 0]);
    expectNear(kmax, 1 / R);
    expectMatrix(M, [[1 / R, 0, 0], [0, 0, 0], [0, 0, 1 / R]]);
  });

  it.each([
    ['along y', [0.2, 0, 0], [[0, 0, 0], [0, 0, 0], [0, 0, 5]]],
    ['along z', [0, 0.2, 0], [[5, 0, 0], [0, 0, 0], [0, 0, 0]]],
    // The axis (1, 1, 0)/√2, the normal there (1, −1, 0)/√2: it curves along z.
    ['along x + y', [0.2 / Math.SQRT2, -0.2 / Math.SQRT2, 0], [[0, 0, 0], [0, 0, 0], [0, 0, 5]]],
  ] as const)('a cylinder of 0.2 %s: 5 around it, 0 along its axis', (axis, p, expected) => {
    const sdf = axis === 'along z' ? (x: number, y: number) => Math.hypot(x, y) - 0.2
      : axis === 'along y' ? (x: number, _y: number, z: number) => Math.hypot(x, z) - 0.2
        : (x: number, y: number, z: number) => Math.hypot((x - y) / Math.SQRT2, z) - 0.2;
    const { M, kmax, kmin } = curvatureTensor(sdf, p[0], p[1], p[2]);
    expectNear(kmax, 5);
    expectNear(kmin, 0);
    expectMatrix(M, expected.map((row) => [...row]));
  });

  // V8's sin, cos, atan2, exp, log and pow differ in the last bit between machines (an arm64 Mac and
  // x64 Linux), and the relaxation grew that bit into a 0.4 box unit move of the cube's level 4.
  it('the bake is portable: it calls none of the Math functions whose bits differ between machines', () => {
    const banned = ['sin', 'cos', 'tan', 'atan2', 'atan', 'asin', 'acos', 'exp', 'log', 'pow', 'cbrt'] as const;
    const spies = banned.map((name) => vi.spyOn(Math, name));
    try {
      bakeShape({ sdf: (x, y, z) => Math.hypot(Math.max(Math.abs(x) - 0.137, 0), Math.max(Math.abs(y) - 0.137, 0), Math.max(Math.abs(z) - 0.137, 0)) - 0.14 }, 3);
      for (const [i, spy] of spies.entries()) expect(spy, `Math.${banned[i]}`).not.toHaveBeenCalled();
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });
});

it('random rotations are rotations', () => {
  for (const m of randomRotations(64, OUTLINE_SEED)) {
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) expect(m[i]![0] * m[j]![0] + m[i]![1] * m[j]![1] + m[i]![2] * m[j]![2]).toBeCloseTo(i === j ? 1 : 0, 12);
  }
});

// ── The committed outputs ──────────────────────────────────────────────────────────────────────

const WEB: Record<AvatarShapeId, AvatarMeshData> = Object.fromEntries(await Promise.all(AVATAR_SHAPES.map(async (id) => {
  const module = await import(`../src/avatar/meshes/${id}.ts`) as { MESH: AvatarMeshData };
  return [id, module.MESH] as const;
}))) as Record<AvatarShapeId, AvatarMeshData>;

const C_SOURCES = Object.fromEntries(C_LEVELS.map((level) => [level, read(OUTPUT_PATHS.c(level))])) as Record<CLevel, string>;
/** A table of the level's C source (`TRI_L3`, `POS_L4_BOLA`, …). */
const cTable = (name: string, level: CLevel): number[] => {
  const match = C_SOURCES[level].match(new RegExp(`static const (?:float|uint16_t) ${name}\\[(\\d+)\\] = \\{([^}]*)\\};`));
  if (!match) throw new Error(`no table ${name}`);
  const values = match[2]!.split(',').map((v) => v.trim()).filter(Boolean).map((v) => Number(v.replace(/f$/, '')));
  expect(values).toHaveLength(Number(match[1]));
  return values;
};

/** Not convex (docs/design.md): the meshes the C renderer must depth-test. */
const SELF_HIDING: readonly AvatarShapeId[] = ['cojin', 'nube', 'konpeito', 'tetrakonpeito'];

const ROTATIONS = randomRotations(OUTLINE_ORIENTATIONS, OUTLINE_SEED);
const OUTLINE_SAMPLES_IN_TESTS = 1024;

describe('the web meshes (level 4)', () => {
  const tri = decodeAvatarTopology(TOPOLOGY);

  it('share the icosphere\'s level-4 triangles, and every mesh is of that level', () => {
    expect(TOPOLOGY.level).toBe(4);
    expect(tri).toEqual(icosphere(4).tri);
    for (const id of AVATAR_SHAPES) expect(decodeAvatarTopology(TOPOLOGY, WEB[id])).toEqual(tri);
  });

  it.each(AVATAR_SHAPES)('%s: 2,562 vertices in 20,496 bytes, on the surface, no flip, normals within 0.7° (8-bit octahedral), the right self-hiding flag', (id) => {
    const data = WEB[id], { sdf } = AVATAR_SHAPE_TABLE[id];
    expect(data.id).toBe(id);
    expect(data.vertices).toBe(2562);
    const { positions, normals } = decodeAvatarMesh(data);
    expect(surfaceError(sdf, positions)).toBeLessThan(0.002);
    expect(flipCheck(sdf, positions, tri).minCos).toBeGreaterThan(0);
    let worst = 0;
    for (let i = 0; i < positions.length; i += 3) {
      const g = unitGradient(sdf, positions[i]!, positions[i + 1]!, positions[i + 2]!);
      const cos = g[0] * normals[i]! + g[1] * normals[i + 1]! + g[2] * normals[i + 2]!;
      worst = Math.max(worst, Math.acos(Math.min(1, cos)) * 180 / Math.PI);
    }
    expect(worst).toBeLessThan(0.7);
    expect(data.selfHiding).toBe(SELF_HIDING.includes(id));
  });
});

describe('the C meshes', () => {
  it('declares the tables the sources define, one row per shape in AVATAR_SHAPES order', () => {
    const header = read(OUTPUT_PATHS.cHeader);
    expect(header).toContain(`#define MC_AVATAR_SHAPE_COUNT ${AVATAR_SHAPES.length}`);
    for (const level of C_LEVELS) {
      expect(header).toContain(`extern const mc_avatar_mesh_t mc_avatar_meshes_l${level}[MC_AVATAR_SHAPE_COUNT];`);
      const rows = [...C_SOURCES[level].matchAll(new RegExp(`\\{ \\{ (\\d+), (\\d+), POS_L${level}_(\\w+), NRM_L${level}_(\\w+), TRI_L${level}, ADJ_L${level} \\}, (true|false) \\},`, 'g'))];
      expect(rows.map((row) => row[3]!.toLowerCase())).toEqual([...AVATAR_SHAPES]);
      expect(rows.map((row) => row[5] === 'true')).toEqual(AVATAR_SHAPES.map((id) => SELF_HIDING.includes(id)));
      expect(new Set(rows.map((row) => `${row[1]} ${row[2]}`))).toEqual(new Set([level === 3 ? '642 1280' : '2562 5120']));
    }
  });

  it.each(C_LEVELS)('level %i: its own source holds only its level (the watch never compiles level 4)', (level) => {
    const other = C_LEVELS.find((l) => l !== level)!;
    expect(C_SOURCES[level]).toContain(`mc_avatar_meshes_l${level}[MC_AVATAR_SHAPE_COUNT] = {`);
    expect(C_SOURCES[level]).not.toMatch(new RegExp(`_L${other}\\b|_L${other}_|meshes_l${other}\\[`));
  });

  it.each(C_LEVELS)('level %i: the shared triangles are the icosphere\'s, the adjacency complete', (level) => {
    const tri = cTable(`TRI_L${level}`, level), adj = cTable(`ADJ_L${level}`, level);
    expect(Uint16Array.from(tri)).toEqual(icosphere(level).tri);
    expect(Uint16Array.from(adj)).toEqual(adjacency(tri));
    expect(closureCheck(tri, 10 * 4 ** level + 2).closed).toBe(true);
  });

  it.each(AVATAR_SHAPES.flatMap((id) => C_LEVELS.map((level) => [id, level] as const)))('%s level %i: on the surface, no flip, unit normals along the gradient', (id, level) => {
    const { sdf } = AVATAR_SHAPE_TABLE[id], name = id.toUpperCase();
    const pos = cTable(`POS_L${level}_${name}`, level), nrm = cTable(`NRM_L${level}_${name}`, level), tri = icosphere(level).tri;
    expect(surfaceError(sdf, pos.map(Math.fround))).toBeLessThan(0.002);
    expect(flipCheck(sdf, pos, tri).minCos).toBeGreaterThan(0);
    for (let i = 0; i < pos.length; i += 3) {
      // Written to 1e-4: unit within 2e-4, and along the gradient within 0.02°.
      const length = Math.hypot(nrm[i]!, nrm[i + 1]!, nrm[i + 2]!);
      expect(Math.abs(length - 1)).toBeLessThan(2e-4);
      const g = unitGradient(sdf, pos[i]!, pos[i + 1]!, pos[i + 2]!);
      expect((g[0] * nrm[i]! + g[1] * nrm[i + 1]! + g[2] * nrm[i + 2]!) / length).toBeGreaterThan(Math.cos(0.02 * Math.PI / 180));
    }
  });
});

describe('the outline, at the plan\'s 64 orientations and the rest poses: within 1 px on the web and the desktop, 2 px on the watch', () => {
  const meshOf = (id: AvatarShapeId, level: CLevel): { pos: ArrayLike<number>; tri: ArrayLike<number> } => level === 4
    ? { pos: decodeAvatarMesh(WEB[id]).positions, tri: icosphere(4).tri }
    : { pos: cTable(`POS_L3_${id.toUpperCase()}`, 3), tri: icosphere(3).tri };

  it('the rest poses: rest, then a quarter turn about each turn axis (a roll\'s own x, y, z), all rotations', () => {
    for (const id of AVATAR_SHAPES) {
      const shape = AVATAR_SHAPE_TABLE[id], poses = restOrientations(shape);
      expect(poses[0]!.R).toBe(shape.rest);
      expect(poses).toHaveLength(1 + (shape.turns.kind === 'spin' ? shape.turns.axes.length : 3));
      for (const { R: m } of poses) {
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) expect(m[i]![0] * m[j]![0] + m[i]![1] * m[j]![1] + m[i]![2] * m[j]![2]).toBeCloseTo(i === j ? 1 : 0, 12);
      }
    }
    // A quarter turn about body y (the axis normalised): with rest = I, body x is seen at −z.
    const turned = restOrientations({ rest: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], turns: { kind: 'spin', axes: [[0, 2, 0]] } })[1]!.R;
    expect([turned[0][0], turned[1][0], turned[2][0]].map((v) => +v.toFixed(12) + 0)).toEqual([0, 0, -1]);
  });

  it.each(AVATAR_SHAPES)('%s', (id) => {
    const shape = AVATAR_SHAPE_TABLE[id], { sdf } = shape;
    const orientations = [...ROTATIONS, ...restOrientations(shape).map((o) => o.R)];
    for (const level of C_LEVELS) {
      const { pos, tri } = meshOf(id, level);
      const { worst } = outlineError(sdf, pos, tri, orientations, OUTLINE_SAMPLES_IN_TESTS);
      for (const target of BAKE_TARGETS.filter((t) => t.level === level)) {
        expect(worst * target.px / 100, `${id} ${target.name}`).toBeLessThanOrEqual(target.limitPx);
      }
    }
  }, SLOW);
});

describe('the silhouettes', () => {
  it.each(AVATAR_SHAPES)('%s: within 0.5 px at 900 px of the exact rest outline', (id) => {
    const { sdf, rest } = AVATAR_SHAPE_TABLE[id];
    const numbers = AVATAR_SILHOUETTES[id].match(/-?[\d.]+/g)!.map(Number);
    const path: Array<[number, number]> = [];
    for (let i = 0; i < numbers.length; i += 2) path.push([numbers[i]!, -numbers[i + 1]!]);   // back to y up
    const seen = meshOutline(decodeAvatarMesh(WEB[id]).positions, icosphere(4).tri, rest, 2048);
    const exact = sdfOutline(sdf, rest, seen);
    const exactPts = Array.from(exact, (r, k) => [r * Math.cos(k / 2048 * 2 * Math.PI), r * Math.sin(k / 2048 * 2 * Math.PI)] as const);
    const segDist = (p: readonly [number, number], a: readonly [number, number], b: readonly [number, number]): number => {
      const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
      const s = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
      return Math.hypot(p[0] - a[0] - s * dx, p[1] - a[1] - s * dy);
    };
    const toPolyline = (p: readonly [number, number], line: ReadonlyArray<readonly [number, number]>): number => {
      let best = Infinity;
      for (let i = 0; i < line.length; i++) best = Math.min(best, segDist(p, line[i]!, line[(i + 1) % line.length]!));
      return best;
    };
    let worst = 0;
    for (const p of exactPts) worst = Math.max(worst, toPolyline(p, path));
    for (const p of path) worst = Math.max(worst, toPolyline(p, exactPts));
    expect(worst * 900 / 100).toBeLessThanOrEqual(0.5);
  }, SLOW);
});

// ── Staleness ──────────────────────────────────────────────────────────────────────────────────

describe('comparing an output with a fresh bake: exact, but a baked value may be one rounding step away', () => {
  const web = read(OUTPUT_PATHS.web('cubo')), c = C_SOURCES[3], silhouettes = read(OUTPUT_PATHS.silhouettes);
  const unchanged = (text: string): string => text;
  /** The text with the `index`-th value of a C table moved by `by`, written to `decimals`. */
  const nudgeC = (name: string, index: number, by: number, decimals: number) => (text: string): string =>
    text.replace(new RegExp(`(${name}\\[\\d+\\] = \\{)([^}]*)`), (_, head: string, body: string) => {
      let at = -1;
      return head + body.replace(/-?[\d.]+f?/g, (v) => (++at === index ? (decimals < 0 ? String(Number(v) + by) : cFloat(Number(v.replace(/f$/, '')) + by, decimals)) : v));
    });
  /** The web module with a byte of the vertex data rewritten. */
  const nudgeWeb = (edit: (view: DataView) => void) => (text: string): string => text.replace(/data: '([^']*)'/, (_, data: string) => {
    const bytes = bytesFromBase64(data);
    edit(new DataView(bytes.buffer));
    return `data: '${base64FromBytes(bytes)}'`;
  });
  const int16 = (at: number, by: number) => nudgeWeb((view) => view.setInt16(at, view.getInt16(at, true) + by, true));
  const int8 = (at: number, by: number) => nudgeWeb((view) => view.setInt8(at, Math.max(-127, Math.min(127, view.getInt8(at) + by))));
  /** The web module with a normal of the lower half on the octahedron's fold (v = ±127, so x = 0)
   *  coded from the other side: u's sign flipped, the same direction. */
  const acrossTheFold = nudgeWeb((view) => {
    let at = 6;
    while (at < view.byteLength && !(Math.abs(view.getInt8(at + 1)) === 127 && view.getInt8(at) !== 0 && Math.abs(view.getInt8(at)) < 127)) at += 8;
    expect(at, 'a normal on the fold').toBeLessThan(view.byteLength);
    view.setInt8(at, -view.getInt8(at));
  });
  /** The web module at an extent 0.01 larger, every position quantized again. */
  const widened = (text: string): string => {
    const extent = Number(/extent: ([\d.]+)/.exec(text)![1]), wider = Math.round(extent * 100 + 1) / 100;
    return nudgeWeb((view) => {
      for (let at = 0; at < view.byteLength; at += 8) for (let k = 0; k < 3; k++) view.setInt16(at + 2 * k, Math.round(view.getInt16(at + 2 * k, true) * extent / wider), true);
    })(text).replace(`extent: ${extent},`, `extent: ${wider},`);
  };
  /** The silhouettes with cubo's second point moved, or dropped. */
  const point = (edit: (x: number) => string) => (text: string): string =>
    text.replace(/( {2}cubo: 'M[^L]*L)(-?[\d.]+)/, (_, head: string, x: string) => `${head}${edit(Number(x))}`);

  it.each([
    ['the same text', c, unchanged, true],
    ['a C position one step (0.001) away', c, nudgeC('POS_L3_BOLA', 7, 0.001, 3), true],
    ['a C position two steps away', c, nudgeC('POS_L3_BOLA', 7, 0.002, 3), false],
    ['a C normal one step (0.0001) away', c, nudgeC('NRM_L3_CUBO', 4, -0.0001, 4), true],
    ['a C normal two steps away', c, nudgeC('NRM_L3_CUBO', 4, -0.0002, 4), false],
    ['a triangle index', c, nudgeC('TRI_L3', 5, 1, -1), false],
    ['the bake\'s hash', c, (text: string) => text.replace(/\* bake [0-9a-f]{16}/, '* bake 0123456789abcdef'), false],
    ['a word of the text', c, (text: string) => text.replace('counter-clockwise', 'clockwise'), false],
    ['a web position one snorm16 step away', web, int16(8 * 100 + 2, 1), true],
    ['a web position two steps away', web, int16(8 * 100 + 2, -2), false],
    ['a web normal one snorm8 step away', web, int8(8 * 9 + 6, 1), true],
    ['a web normal two steps away', web, int8(8 * 9 + 7, 2), false],
    ['a web normal coded across the octahedron\'s fold', web, acrossTheFold, true],
    ['the extent 0.01 wider, the positions quantized again', web, widened, true],
    ['a silhouette point 0.01 away', silhouettes, point((x) => (x + 0.01).toFixed(2)), true],
    ['a silhouette point 0.02 away', silhouettes, point((x) => (x + 0.02).toFixed(2)), false],
    ['a silhouette point fewer', silhouettes, (text: string) => text.replace(/( {2}cubo: 'M[^L]*)L[^L]*/, '$1'), false],
  ] as const)('%s', (_, committed, edit, same) => {
    const fresh = edit(committed);
    if (edit !== unchanged) expect(fresh).not.toBe(committed);
    const difference = outputDifference(committed, fresh);
    if (same) expect(difference).toBeNull();
    else expect(difference).toEqual(expect.any(String));
  });
});


describe('the outputs are the bake\'s', () => {
  const hash = bakeHash();
  const outputs = [
    ...AVATAR_SHAPES.map(OUTPUT_PATHS.web), OUTPUT_PATHS.topology, OUTPUT_PATHS.silhouettes, ...C_LEVELS.map(OUTPUT_PATHS.c), OUTPUT_PATHS.cHeader,
  ];

  it.each(outputs)('%s carries the current bake\'s hash', (path) => {
    const found = read(path).match(/\* bake ([0-9a-f]{16})/)?.[1];
    expect(found, `${path} is stale: run \`${BAKE_COMMAND}\` in ts/ and commit the outputs`).toBe(hash);
  });

  it('.gitattributes keeps every input and output LF, and marks the outputs generated', () => {
    const rules = read('../.gitattributes').split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('#'))
      .map((line) => { const [pattern, ...attrs] = line.split(/\s+/); return { pattern: pattern!, attrs }; });
    const glob = (pattern: string): RegExp => {
      // `**` crosses folders, `*` stays in one: split on `**` so the two never meet.
      const body = pattern.split('**').map((part) => part.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')).join('.*');
      return new RegExp(`^${body}$`);
    };
    const attrsOf = (path: string): string[] => rules.filter((rule) => glob(rule.pattern).test(path)).flatMap((rule) => rule.attrs);
    const repoPath = (path: string): string => path.startsWith('../') ? path.slice(3) : `ts/${path}`;
    for (const path of BAKE_INPUTS) expect(attrsOf(repoPath(path)), path).toContain('eol=lf');
    for (const path of outputs) {
      expect(attrsOf(repoPath(path)), path).toContain('eol=lf');
      expect(attrsOf(repoPath(path)), path).toContain('linguist-generated=true');
    }
  });

  it('the shared parts are what a fresh bake writes', () => {
    expect(read(OUTPUT_PATHS.topology)).toBe(topologyModule(icosphere(4).tri, hash));
    expect(read(OUTPUT_PATHS.cHeader)).toBe(cHeader(hash));
  });

  /** One shape's tables at one level as the committed C source holds them. */
  const committedTables = (id: AvatarShapeId, level: CLevel): string => {
    const name = `L${level}_${id.toUpperCase()}`, source = C_SOURCES[level];
    const start = source.indexOf(`/* ${AVATAR_SHAPE_TABLE[id].label}, level ${level}:`), end = source.indexOf('};\n', source.indexOf(`NRM_${name}[`));
    expect(start, `${id} level ${level} in ${OUTPUT_PATHS.c(level)}`).toBeGreaterThanOrEqual(0);
    return source.slice(start, end + 3);
  };

  // The two cheap shapes and the knobbed tetrakonpeito (the deepest hollow; about 8 s more). What a
  // fresh bake writes, but for a baked value one rounding step away (`outputDifference`).
  const fresh: readonly AvatarShapeId[] = process.env.AVATAR_BAKE_FULL === '1' ? AVATAR_SHAPES : ['cubo', 'bola', 'tetrakonpeito'];
  it.each(fresh)('%s: a fresh bake writes the committed web module and C tables', (id) => {
    const shape = bakeOne(id);
    expect(outputDifference(read(OUTPUT_PATHS.web(id)), webMeshModule(shape, hash)), OUTPUT_PATHS.web(id)).toBeNull();
    for (const level of C_LEVELS) {
      expect(outputDifference(committedTables(id, level), cShapeTables(shape, level)), `${id} level ${level} in ${OUTPUT_PATHS.c(level)}`).toBeNull();
    }
  }, SLOW);

  it.runIf(process.env.AVATAR_BAKE_FULL === '1')('every output is what a fresh bake of all 14 writes', () => {
    const all = renderOutputs(AVATAR_SHAPES.map(bakeOne), hash);
    for (const [path, text] of all) expect(outputDifference(read(path), text), path).toBeNull();
  }, 600_000);
});
