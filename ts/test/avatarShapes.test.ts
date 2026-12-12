import { describe, expect, it } from 'vitest';
import {
  AVATAR_SHAPE_TABLE, AVATAR_SILHOUETTES, BOX_PER_STAGE, CUBE_SIZE, decodeAvatarMesh, decodeAvatarTopology, octDecode,
  octEncode, octQuantize, packAvatarTopology, packAvatarVertices, base64FromBytes, bytesFromBase64,
} from '../src/avatar/index.js';
import { AVATAR_SHAPES, DEFAULT_AVATAR_SHAPE, isAvatarShape } from '../src/core/index.js';
import { CUBE_HALF } from '../src/cube/cubeGeometry.js';
import { seededRandom } from '../src/core/random.js';

/*
 * The avatar shapes (docs/design.md): the ids the server and the watch store, each shape's
 * data as the shapes prototype has it, checked against values worked out by hand from the
 * prototype's formulas, and the web meshes' codec.
 */

describe('AVATAR_SHAPES', () => {
  it('lists the 14 approved shapes, in the picker order, the cube first; the heart and the rejected ones stay out', () => {
    expect(AVATAR_SHAPES).toEqual([
      'cubo', 'bola', 'cojin', 'malvavisco', 'gominola', 'gota', 'nube', 'konpeito', 'tetra', 'piramide',
      'prismatri', 'prismahex', 'octaedro', 'tetrakonpeito',
    ]);
    expect(DEFAULT_AVATAR_SHAPE).toBe('cubo');
    for (const out of ['corazon', 'canto', 'fragmento', '', 'CUBO', 0, null]) expect(isAvatarShape(out)).toBe(false);
    for (const id of AVATAR_SHAPES) expect(isAvatarShape(id)).toBe(true);
  });

  it('has one table row per id, in the same order', () => {
    expect(Object.keys(AVATAR_SHAPE_TABLE)).toEqual([...AVATAR_SHAPES]);
    for (const id of AVATAR_SHAPES) expect(AVATAR_SHAPE_TABLE[id].id).toBe(id);
  });
});

const det = (m: readonly (readonly number[])[]): number =>
  m[0]![0]! * (m[1]![1]! * m[2]![2]! - m[1]![2]! * m[2]![1]!) - m[0]![1]! * (m[1]![0]! * m[2]![2]! - m[1]![2]! * m[2]![0]!)
  + m[0]![2]! * (m[1]![0]! * m[2]![1]! - m[1]![1]! * m[2]![0]!);

describe('each shape', () => {
  it.each(AVATAR_SHAPES)('%s: a rotation at rest, unit spin axes, a finite layout', (id) => {
    const shape = AVATAR_SHAPE_TABLE[id];
    const r = shape.rest;
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        const dot = r[i]![0] * r[j]![0] + r[i]![1] * r[j]![1] + r[i]![2] * r[j]![2];
        expect(dot).toBeCloseTo(i === j ? 1 : 0, 12);
      }
    }
    expect(det(r)).toBeCloseTo(1, 12);
    if (shape.turns.kind === 'spin') for (const a of shape.turns.axes) expect(Math.hypot(...a)).toBeCloseTo(1, 12);
    for (const v of [shape.face.s, shape.face.y, shape.face.d, shape.size]) expect(Number.isFinite(v)).toBe(true);
    // The centre is inside, and a point 80 box units out is outside (the bake starts there).
    expect(shape.sdf(0, 0, 0)).toBeLessThan(0);
    for (const d of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [-1, -1, -1]] as const) expect(shape.sdf(80 * d[0], 80 * d[1], 80 * d[2])).toBeGreaterThan(0);
  });

  it('the cube and cojín roll; the others go round their axes', () => {
    const rolls = AVATAR_SHAPES.filter((id) => AVATAR_SHAPE_TABLE[id].turns.kind === 'roll');
    expect(rolls).toEqual(['cubo', 'cojin']);
    const axes = (id: (typeof AVATAR_SHAPES)[number]) => {
      const t = AVATAR_SHAPE_TABLE[id].turns;
      return t.kind === 'spin' ? t.axes.map((a) => a.map((v) => Math.round(v * 1e6) / 1e6)) : null;
    };
    expect(axes('bola')).toEqual([[1, 0, 0]]);
    expect(axes('gominola')).toEqual([[1, 0, 0]]);
    expect(axes('gota')).toEqual([[0, 1, 0]]);
    const diag = [1 / Math.hypot(1, 0.35), 0.35 / Math.hypot(1, 0.35), 0].map((v) => Math.round(v * 1e6) / 1e6);
    expect(axes('nube')).toEqual([[1, 0, 0], [0, 1, 0], diag]);
    for (const id of ['malvavisco', 'konpeito', 'tetra', 'piramide', 'prismatri', 'prismahex', 'octaedro', 'tetrakonpeito'] as const) {
      expect(axes(id)).toEqual([[0, 1, 0], [1, 0, 0]]);
    }
  });

  it('takes the prototype\'s size factors, and its face layouts times them (box units)', () => {
    const sizes = Object.fromEntries(AVATAR_SHAPES.map((id) => [id, AVATAR_SHAPE_TABLE[id].size]));
    expect(sizes).toEqual({
      cubo: CUBE_SIZE, bola: 1.1, cojin: 1.12, malvavisco: 1.263, gominola: 1.16, gota: 1.12, nube: 1.1, konpeito: 1.1,
      tetra: 1.1, piramide: 1.1, prismatri: 1.1, prismahex: 1.1, octaedro: 1.1, tetrakonpeito: 1.22,
    });
    const face = (id: (typeof AVATAR_SHAPES)[number]) => AVATAR_SHAPE_TABLE[id].face;
    expect(face('bola').s).toBeCloseTo(0.95 * 1.1, 12);
    expect(face('bola').d).toBeCloseTo(0.31 * 1.1 * 100, 10);
    expect(face('gominola').y).toBeCloseTo(0.08 * 1.16 * 100, 10);
    expect(face('tetrakonpeito').s).toBeCloseTo(0.76 * 1.22, 12);
    // The cube's face is not scaled: it stays the drawn cube's (the motion design).
    expect(face('cubo').s).toBe(1);
    expect(face('cubo').y).toBe(0);
    expect(face('cubo').d).toBeCloseTo(28, 10);
  });
});

describe('the distance functions, against hand-worked prototype values', () => {
  const S = AVATAR_SHAPE_TABLE;
  it('bola is a ball of 0.31 stage times 1.1: 34.1 box units', () => {
    expect(S.bola.sdf(34.1, 0, 0)).toBeCloseTo(0, 10);
    expect(S.bola.sdf(0, 0, 0)).toBeCloseTo(-34.1, 10);
    expect(S.bola.sdf(0, 50, 0)).toBeCloseTo(50 - 34.1, 10);
  });

  it('cubo: the rounded box 0.137 + 0.14, as wide at rest as the drawn cube (inradius CUBE_HALF·√2)', () => {
    const face = (0.137 + 0.14) * 100 * CUBE_SIZE;
    expect(S.cubo.sdf(face, 0, 0)).toBeCloseTo(0, 10);
    // Seen corner-on, the hexagon's inradius is the core's edge distance (core·√2) plus the rounding.
    expect((0.137 * Math.SQRT2 + 0.14) * 100 * CUBE_SIZE).toBeCloseTo(CUBE_HALF * Math.SQRT2, 10);
    expect(CUBE_SIZE).toBeCloseTo(1.03816, 5);
  });

  it('malvavisco: a cylinder r 0.15 + 0.12, half-height 0.08 + 0.12, times 1.263', () => {
    expect(S.malvavisco.sdf(0, (0.08 + 0.12) * 126.3, 0)).toBeCloseTo(0, 10);
    expect(S.malvavisco.sdf((0.15 + 0.12) * 126.3, 0, 0)).toBeCloseTo(0, 10);
  });

  it('gota: the tip ball of 0.035 at y 0.27, the bottom ball of 0.25 at y −0.06, times 1.12', () => {
    expect(S.gota.sdf(0, (0.27 + 0.035) * 112, 0)).toBeCloseTo(0, 10);
    expect(S.gota.sdf(0, (-0.06 - 0.25) * 112, 0)).toBeCloseTo(0, 10);
  });

  it('gominola: the cone with rounding 0.095, its base at y 0.01 − 0.155 stage', () => {
    // The flat base, under its centre: −h − r below the shifted centre.
    expect(S.gominola.sdf(0, (0.01 - 0.155 - 0.095) * 116, 0)).toBeCloseTo(0, 10);
  });

  it('nube and konpeito: their biggest balls reach where the prototype puts them', () => {
    // Konpeito's knob straight towards the viewer: centre 0.22, radius 0.085 (the core's smooth union
    // only adds there), times 1.1.
    expect(S.konpeito.sdf(0, 0, (0.22 + 0.085) * 110)).toBeLessThanOrEqual(1e-9);
    expect(S.konpeito.sdf(0, 0, (0.22 + 0.085) * 110 + 0.5)).toBeGreaterThan(0);
    // Nube's right ball: centre x 0.21, radius 0.16.
    expect(S.nube.sdf((0.21 + 0.16) * 110, -0.07 * 110, 0)).toBeLessThanOrEqual(1e-9);
  });

  it('the soft polyhedra are 1-Lipschitz and never above the plane they round', () => {
    // The log-sum-exp of planes is at least the largest plane: the octahedron's face plane at 0.29.
    const n = 1 / Math.sqrt(3), at = 0.29 * 110;
    expect(S.octaedro.sdf(at * n, at * n, at * n)).toBeGreaterThanOrEqual(-1e-9);
    // The prism's cap at z 0.26 (hexagonal, thick).
    expect(S.prismahex.sdf(0, 0, 0.26 * 110)).toBeGreaterThanOrEqual(-1e-9);
    const random = seededRandom(7);
    for (const id of AVATAR_SHAPES) {
      const f = S[id].sdf;
      for (let i = 0; i < 200; i++) {
        const p = [0, 0, 0].map(() => (random() - 0.5) * 100) as [number, number, number];
        const q = p.map((v) => v + (random() - 0.5) * 2) as [number, number, number];
        const gap = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
        expect(Math.abs(f(...p) - f(...q))).toBeLessThanOrEqual(gap * (1 + 1e-9));
      }
    }
  });
});

describe('the web mesh codec', () => {
  it('base64 round-trips every byte', () => {
    const bytes = Uint8Array.from({ length: 70000 }, (_, i) => (i * 37 + 11) & 255);
    expect(bytesFromBase64(base64FromBytes(bytes))).toEqual(bytes);
  });

  it('octahedral normals: exact at the axes, within 0.7° anywhere at 8 bits', () => {
    const axes: ReadonlyArray<readonly [number, number, number]> = [[1, 0, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    for (const v of axes) {
      const [u, w] = octQuantize(v[0], v[1], v[2]);
      const d = octDecode(u / 127, w / 127);
      expect(d[0] * v[0] + d[1] * v[1] + d[2] * v[2]).toBeCloseTo(1, 12);
    }
    const random = seededRandom(3);
    let worst = 0;
    for (let i = 0; i < 20000; i++) {
      const z = random() * 2 - 1, a = random() * 2 * Math.PI, r = Math.sqrt(1 - z * z);
      const v = [r * Math.cos(a), r * Math.sin(a), z] as const;
      const [eu, ev] = octEncode(...v);
      const back = octDecode(eu, ev);
      expect(back[0] * v[0] + back[1] * v[1] + back[2] * v[2]).toBeCloseTo(1, 12);
      const [u, w] = octQuantize(...v);
      const d = octDecode(u / 127, w / 127);
      worst = Math.max(worst, Math.acos(Math.min(1, d[0] * v[0] + d[1] * v[1] + d[2] * v[2])) * 180 / Math.PI);
    }
    // The 8-bit octahedral grid's worst case, measured: about 0.63°.
    expect(worst).toBeLessThan(0.7);
    expect(worst).toBeGreaterThan(0.3);
  });

  it('packs 8 bytes a vertex and decodes positions within half a step of the extent', () => {
    const pos = [10, -20.5, 33.999, 0, 0, 0, -34, 34, 1e-4];
    const nrm = [0, 0, 1, 1, 0, 0, 0.6, 0.8, 0];
    const bytes = packAvatarVertices(pos, nrm, 34);
    expect(bytes.length).toBe(24);
    const back = decodeAvatarMesh({ id: 'bola', level: 0, vertices: 3, extent: 34, selfHiding: false, data: base64FromBytes(bytes) });
    for (let i = 0; i < 9; i++) expect(Math.abs(back.positions[i]! - pos[i]!)).toBeLessThanOrEqual(34 / 32767 / 2 + 1e-6);
    expect(() => packAvatarVertices([35, 0, 0], [0, 0, 1], 34)).toThrow(RangeError);
  });

  it('the topology: round-trips, and refuses a corner past its vertices or a mesh of another level', () => {
    const tri = [0, 1, 2, 0, 2, 3, 0, 3, 1, 1, 3, 2];
    const topology = { level: 0, vertices: 4, triangles: 4, data: base64FromBytes(packAvatarTopology(tri)) };
    expect(Array.from(decodeAvatarTopology(topology))).toEqual(tri);
    const mesh = { id: 'bola', level: 0, vertices: 4, extent: 1, selfHiding: false, data: '' } as const;
    expect(Array.from(decodeAvatarTopology(topology, mesh))).toEqual(tri);
    expect(() => decodeAvatarTopology({ ...topology, data: base64FromBytes(packAvatarTopology([0, 1, 2, 0, 2, 4, 0, 3, 1, 1, 3, 2])) })).toThrow(/vertex 4 of 4/);
    expect(() => decodeAvatarTopology(topology, { ...mesh, level: 1 })).toThrow(RangeError);
    expect(() => decodeAvatarTopology(topology, { ...mesh, vertices: 5 })).toThrow(RangeError);
  });
});

describe('the silhouettes', () => {
  it('has one closed path per shape, inside the box', () => {
    expect(Object.keys(AVATAR_SILHOUETTES)).toEqual([...AVATAR_SHAPES]);
    for (const id of AVATAR_SHAPES) {
      const path = AVATAR_SILHOUETTES[id];
      expect(path).toMatch(/^M-?[\d.]+ -?[\d.]+(L-?[\d.]+ -?[\d.]+)+Z$/);
      const numbers = path.match(/-?[\d.]+/g)!.map(Number);
      for (const v of numbers) expect(Math.abs(v)).toBeLessThan(50);
    }
  });

  it('the cube\'s is the drawn cube\'s hexagon at rest: as wide (2·√2·CUBE_HALF), corner up', () => {
    const numbers = AVATAR_SILHOUETTES.cubo.match(/-?[\d.]+/g)!.map(Number);
    const xs = numbers.filter((_, i) => i % 2 === 0), ys = numbers.filter((_, i) => i % 2 === 1);
    expect(Math.max(...xs)).toBeCloseTo(CUBE_HALF * Math.SQRT2, 1);
    expect(Math.min(...xs)).toBeCloseTo(-CUBE_HALF * Math.SQRT2, 1);
    expect(-Math.min(...ys)).toBeGreaterThan(CUBE_HALF * Math.SQRT2);   // the corner on top reaches higher
  });

  it('bola\'s is a circle of 34.1', () => {
    const numbers = AVATAR_SILHOUETTES.bola.match(/-?[\d.]+/g)!.map(Number);
    for (let i = 0; i < numbers.length; i += 2) expect(Math.hypot(numbers[i]!, numbers[i + 1]!)).toBeCloseTo(0.31 * 1.1 * BOX_PER_STAGE, 1);
  });
});
