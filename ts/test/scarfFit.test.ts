import { describe, expect, it } from 'vitest';
import { AVATAR_SHAPES, type AvatarShapeId } from '../src/core/avatarShapes.js';
import { AVATAR_FRAMING } from '../src/core/avatarFraming.js';
import { ACCESSORY_SILHOUETTES } from '../src/avatar/accessorySilhouettes.js';
import { LODS, SCARF_SHAPE, convexHull, rayToPolygon, type BuiltMesh, type V3 } from '../tools/accessoryBuild.js';
import { bodies } from '../tools/accessoryBakeOutputs.js';
import { mountFor, sdfUnder } from '../tools/accessorySeat.js';

/*
 * The scarf on each body (tools/accessoryBuild.ts buildScarf): the band lies on the body's own faces
 * (square on a cube, not a ring), the knot gathers it, the tails come out of the knot, and nothing hangs
 * out of the box once the body is framed. Known answers: a square's hull and rays, the wool's thickness,
 * the ball's round neck.
 */

const all = bodies();
const scarfOn = (id: AvatarShapeId, lod: 'web' | 'watch' = 'web'): BuiltMesh =>
  (mountFor('bufanda', all.get(id)!, all.get(id)!.rest, lod) as { geo: BuiltMesh }).geo;
const at = (geo: BuiltMesh, i: number): V3 => [geo.pos[3 * i]!, geo.pos[3 * i + 1]!, geo.pos[3 * i + 2]!];
const of = (geo: BuiltMesh, ...names: string[]): number[] =>
  geo.part.flatMap((p, i) => (names.includes(geo.parts[p]!.name) ? [i] : []));

describe('the hull the band follows', () => {
  it('drops the points inside, keeps the corners, counter-clockwise', () => {
    const hull = convexHull([[1, 1], [0, 0], [-1, 1], [0.2, -0.3], [-1, -1], [1, -1], [0, 0.99]]);
    expect(hull).toHaveLength(4);
    expect(new Set(hull.map(([x, y]) => `${x},${y}`))).toEqual(new Set(['1,1', '-1,1', '-1,-1', '1,-1']));
    const area = hull.reduce((s, [x, y], i) => { const [nx, ny] = hull[(i + 1) % hull.length]!; return s + x * ny - nx * y; }, 0) / 2;
    expect(area).toBeCloseTo(4, 12);
  });

  it('reads a polygon along a direction: a square is 1 away at its faces, √2 at its corners', () => {
    const square: Array<[number, number]> = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
    expect(rayToPolygon(square, 1, 0)).toBeCloseTo(1, 12);
    expect(rayToPolygon(square, 0, -1)).toBeCloseTo(1, 12);
    expect(rayToPolygon(square, Math.SQRT1_2, Math.SQRT1_2)).toBeCloseTo(Math.SQRT2, 12);
  });
});

describe('the scarf on each body', () => {
  // The bodies whose neck has no dent to bridge: there the band touches the body all the way round.
  const CONVEX: readonly AvatarShapeId[] = ['cubo', 'bola', 'cojin', 'malvavisco', 'gominola', 'gota', 'tetra', 'piramide', 'prismatri', 'prismahex', 'octaedro'];
  const { ht, sink, rib } = SCARF_SHAPE;

  it.each(CONVEX)('%s: no point of the band is further from the body than the wool is thick', (id) => {
    const body = all.get(id)!, f = sdfUnder(body, body.rest);
    for (const lod of LODS) {
      const geo = scarfOn(id, lod);
      const far = Math.max(...of(geo, 'lana', 'rayas').map((i) => f(at(geo, i))));
      expect(far, lod).toBeLessThanOrEqual(2 * ht * (1 + rib / 2) - sink + 0.005);
    }
  });

  it('is square on the cube and round on the ball', () => {
    const spread = (id: AvatarShapeId): number => {
      const geo = scarfOn(id), band = of(geo, 'lana', 'rayas');
      const cx = band.reduce((s, i) => s + at(geo, i)[0], 0) / band.length, cz = band.reduce((s, i) => s + at(geo, i)[2], 0) / band.length;
      const r = band.map((i) => Math.hypot(at(geo, i)[0] - cx, at(geo, i)[2] - cz));
      return Math.max(...r) / Math.min(...r);
    };
    // furthest over nearest point of the band from its axis: the wool's thickness alone on the ball, the
    // corners against the faces on the cube
    expect(spread('bola')).toBeLessThan(1.4);
    expect(spread('cubo')).toBeGreaterThan(1.2 * spread('bola'));
  });

  it('is gathered by the knot: the band is lower there than on the far side', () => {
    const geo = scarfOn('bola'), band = of(geo, 'lana', 'rayas');
    const height = (degrees: number): number => {
      const ys = band.filter((i) => {
        const azimuth = Math.atan2(at(geo, i)[2], at(geo, i)[0]) * 180 / Math.PI;
        return Math.abs(((azimuth - degrees + 540) % 360) - 180) < 5;
      }).map((i) => at(geo, i)[1]);
      return Math.max(...ys) - Math.min(...ys);
    };
    const knot = 360 * 5 / 28; // the knot's segment, front right
    expect(height(knot)).toBeLessThan(0.7 * height(knot + 180));
    expect(height(knot + 90)).toBeCloseTo(height(knot + 180), 2);
  });

  it.each(AVATAR_SHAPES)('%s: each tail comes out of the knot', (id) => {
    for (const lod of LODS) {
      const geo = scarfOn(id, lod), knot = of(geo, 'nudo'), tails = of(geo, 'colas');
      const centre = [0, 1, 2].map((c) => knot.reduce((s, i) => s + at(geo, i)[c]!, 0) / knot.length);
      const away = (i: number): number => Math.hypot(...at(geo, i).map((v, c) => v - centre[c]!));
      const inside = Math.min(...knot.map(away));
      // the two tails: what the part's triangles join
      const root = new Map(tails.map((i) => [i, i]));
      const find = (i: number): number => { while (root.get(i) !== i) i = root.get(i)!; return i; };
      for (let t = 0; t < geo.tri.length; t += 3) {
        const [a, b, c] = [geo.tri[t]!, geo.tri[t + 1]!, geo.tri[t + 2]!];
        if (root.has(a)) { root.set(find(a), find(b)); root.set(find(b), find(c)); }
      }
      const each = new Map<number, number[]>();
      for (const i of tails) each.set(find(i), [...(each.get(find(i)) ?? []), i]);
      expect(each.size, lod).toBe(2);
      for (const tail of each.values()) expect(tail.filter((i) => away(i) < inside).length, lod).toBe(4); // its first ring
    }
  });

  it('hangs inside the box on every body once it is framed', () => {
    const lowest = (paths: readonly string[]): number =>
      Math.max(...paths.flatMap((d) => [...d.matchAll(/(-?[\d.]+)[ ,](-?[\d.]+)/g)].map((m) => Number(m[2]))));
    for (const id of AVATAR_SHAPES) expect(lowest(ACCESSORY_SILHOUETTES[id].bufanda) * AVATAR_FRAMING[id].zoom, id).toBeLessThan(48);
  });

  it('has tails as long as the body leaves room for', () => {
    const drop = (id: AvatarShapeId): number => {
      const geo = scarfOn(id), knot = of(geo, 'nudo'), tails = of(geo, 'colas');
      return knot.reduce((s, i) => s + at(geo, i)[1], 0) / knot.length - Math.min(...tails.map((i) => at(geo, i)[1]));
    };
    expect(drop('cubo')).toBeGreaterThan(0.16);                // room under the neck: a long tail
    expect(drop('tetra')).toBeLessThan(0.7 * drop('cubo'));    // worn low: shorter
    expect(drop('tetra')).toBeGreaterThan(0.08);               // but still a tail
  });
});
