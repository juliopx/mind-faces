import { describe, expect, it } from 'vitest';
import {
  CUBE_CORNER_RADIUS, CUBE_FACES, CUBE_HALF, CUBE_SPIN_PERIOD_MS, CUBE_VERTICES,
  IDENTITY, LIGHT, REST, ROLL_STATE_MS, SHADING_THRESHOLD, apply, convexHull,
  cubeHull, headMatrix, isCornerOn, mul, projectCube, rollEase, rollMotion, rollSpeed,
  rotAxis, roundedCorners, snapCornerOn, spinAxis, spinMatrix,
  spinMotion, spinStretch, transpose, type Mat3, type Point, type Vec3,
} from '../src/cube/cubeGeometry.js';
import { seededRandom } from '../src/core/random.js';

/*
 * The cube's geometry: against cases with a known answer. A cube seen
 * down a body diagonal is a regular hexagon of circumradius √(8/3)·half with a vertex at the top;
 * a quarter or half turn about one of the cube's own axes maps the cube onto itself, so a roll
 * always lands corner-on. The outline and the shading are the C engine's hand-built cube's
 * (`mind_cubo`, through c/mind_faces.h); the motion turns every avatar.
 */

const close = (a: number, b: number, eps = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(eps);
const AXES: readonly Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const sameMatrix = (a: Mat3, b: Mat3, eps = 1e-9) => {
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) close(a[i]![j]!, b[i]![j]!, eps);
};
const sortPoints = (pts: readonly Point[]) => [...pts].sort((p, q) => p[0] - q[0] || p[1] - q[1]);

describe('matrices', () => {
  it('rotAxis is a rotation (orthonormal, det 1) and turns x to y a quarter turn about z', () => {
    const r = rotAxis([0, 0, 1], Math.PI / 2);
    const x = apply(r, [1, 0, 0]);
    close(x[0], 0); close(x[1], 1); close(x[2], 0);
    sameMatrix(mul(r, transpose(r)), IDENTITY);
  });

  it('headMatrix is the identity for a level head and turns the cube by the head\'s angles', () => {
    sameMatrix(headMatrix(0, 0, 0), IDENTITY);
    // A 30° rotateY brings the front (0, 0, 1) to x = sin 30°.
    close(apply(headMatrix(0, 30, 0), [0, 0, 1])[0], 0.5);
    // A rotateX nods the front vertically, a rotateZ tilts in the screen plane.
    close(Math.abs(apply(headMatrix(30, 0, 0), [0, 0, 1])[1]), 0.5);
    close(Math.abs(apply(headMatrix(0, 0, 30), [1, 0, 0])[1]), 0.5);
  });
});

describe('corner-on (the rest pose)', () => {
  it('puts the corner (−1, 1, 1) at the centre, facing the viewer, and a vertex at the top', () => {
    const front = apply(REST, [-1, 1, 1]);
    close(front[0], 0); close(front[1], 0); close(front[2], Math.sqrt(3));
    const top = apply(REST, [1, 1, -1]);
    close(top[0], 0); close(top[1], Math.sqrt(8 / 3));
  });

  it('is a regular pointy-top hexagon of circumradius √(8/3)·half: 80 tall and 69.3 wide in a box of 100', () => {
    const hull = cubeHull(REST);
    expect(hull).toHaveLength(6);
    const R = Math.sqrt(8 / 3) * CUBE_HALF;
    for (const [x, y] of hull) close(Math.hypot(x, y), R, 1e-9);
    const ys = hull.map((p) => p[1]), xs = hull.map((p) => p[0]);
    close(Math.max(...ys) - Math.min(...ys), 2 * R);
    close(Math.max(...xs) - Math.min(...xs), Math.sqrt(3) * R);
    close(2 * R, 80.02, 0.01);
    // The top vertex is on the vertical axis (pointy-top), y down on screen.
    expect(hull.some(([x, y]) => Math.abs(x) < 1e-9 && Math.abs(y + R) < 1e-9)).toBe(true);
  });

  it('isCornerOn holds at rest and for all 24 rotations of the cube, and fails part-way', () => {
    expect(isCornerOn(REST)).toBe(true);
    const seen = new Set<string>();
    const queue: Mat3[] = [IDENTITY];
    while (queue.length) {
      const q = queue.shift()!;
      const key = q.flat().map((v) => Math.round(v)).join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      expect(isCornerOn(mul(REST, q))).toBe(true);
      for (const axis of AXES) queue.push(mul(q, rotAxis(axis, Math.PI / 2)).map((r) => r.map((v) => Math.round(v))) as unknown as Mat3);
    }
    expect(seen.size).toBe(24);
    expect(isCornerOn(mul(REST, rotAxis([0, 1, 0], Math.PI / 4)))).toBe(false);
    expect(isCornerOn(mul(REST, rotAxis([1, 0, 0], 0.01)))).toBe(false);
    // A mirror image is not a rotation of the cube.
    expect(isCornerOn(mul(REST, [[-1, 0, 0], [0, 1, 0], [0, 0, 1]]))).toBe(false);
  });
});

describe('the roll lands corner-on (orientation equivalence)', () => {
  it('any sequence of quarter and half turns about the cube\'s own axes lands corner-on, with the rest silhouette', () => {
    const random = seededRandom(7);
    const restHull = sortPoints(cubeHull(REST));
    let base = REST;
    for (let i = 0; i < 500; i++) {
      const axis = AXES[Math.floor(random() * 3)]!;
      const angle = (random() < 0.5 ? -1 : 1) * (random() < 0.2 ? Math.PI : Math.PI / 2);
      base = snapCornerOn(mul(base, rotAxis(axis, angle)));
      expect(isCornerOn(base, 1e-12)).toBe(true);
      const hull = sortPoints(cubeHull(base));
      expect(hull).toHaveLength(6);
      hull.forEach(([x, y], k) => { close(x, restHull[k]![0], 1e-9); close(y, restHull[k]![1], 1e-9); });
      // The vertex set itself lands on the rest one (the same 8 screen points).
      const pts = sortPoints(projectCube(base).map(([x, y]) => [x, y] as const));
      const rest = sortPoints(projectCube(REST).map(([x, y]) => [x, y] as const));
      pts.forEach(([x, y], k) => { close(x, rest[k]![0], 1e-9); close(y, rest[k]![1], 1e-9); });
    }
  });

  it('without the snap, 10 000 rolls drift by under 1e-9 (the snap only removes rounding)', () => {
    const random = seededRandom(3);
    let raw: Mat3 = REST;
    let snapped: Mat3 = REST;
    for (let i = 0; i < 10_000; i++) {
      const r = rotAxis(AXES[Math.floor(random() * 3)]!, (random() < 0.5 ? -1 : 1) * Math.PI / 2);
      raw = mul(raw, r);
      snapped = snapCornerOn(mul(snapped, r));
    }
    expect(isCornerOn(raw, 1e-9)).toBe(true);
    sameMatrix(raw, snapped, 1e-9);
  });

  it('is mid-turn at half of a quarter turn: a hexagon no longer, never wider than √3·half', () => {
    const mid = mul(REST, rotAxis([0, 1, 0], Math.PI / 4));
    expect(isCornerOn(mid)).toBe(false);
    for (let t = 0; t <= 1; t += 0.05) {
      for (const axis of AXES) {
        for (const [x, y] of cubeHull(mul(REST, rotAxis(axis, t * Math.PI)))) {
          expect(Math.hypot(x, y)).toBeLessThanOrEqual(Math.sqrt(3) * CUBE_HALF + 1e-9);
        }
      }
    }
  });
});

describe('the rounded silhouette', () => {
  it('rounds the rest hexagon like canvas arcTo: tangent points 0.577·r from each 120° corner', () => {
    const hull = cubeHull(REST);
    const corners = roundedCorners(hull, CUBE_CORNER_RADIUS);
    corners.forEach((c, i) => {
      close(c.radius, CUBE_CORNER_RADIUS, 1e-9);
      const p = hull[i]!;
      close(Math.hypot(c.from[0] - p[0], c.from[1] - p[1]), CUBE_CORNER_RADIUS / Math.tan(Math.PI / 3), 1e-9);
      close(Math.hypot(c.to[0] - p[0], c.to[1] - p[1]), CUBE_CORNER_RADIUS / Math.tan(Math.PI / 3), 1e-9);
      expect(c.sweep).toBe(corners[0]!.sweep);
    });
  });

  it('turns the arcs the polygon\'s way round (the same sweep for either winding, flipped)', () => {
    const square: Point[] = [[-10, -10], [10, -10], [10, 10], [-10, 10]];
    const cw = roundedCorners(square, 2).map((c) => c.sweep);
    const ccw = roundedCorners([...square].reverse(), 2).map((c) => c.sweep);
    expect(new Set(cw).size).toBe(1);
    expect(new Set(ccw).size).toBe(1);
    expect(cw[0]).not.toBe(ccw[0]);
    // On the y-down screen, right then down is clockwise: sweep 1.
    expect(cw[0]).toBe(1);
  });

  it('shrinks the radius where an edge is short, so the arcs never pass an edge\'s middle', () => {
    const thin: Point[] = [[-20, -1], [20, -1], [20, 1], [-20, 1]];
    for (const c of roundedCorners(thin, 11)) {
      expect(c.radius).toBeLessThanOrEqual(1 + 1e-9);
      expect(c.radius).toBeGreaterThan(0);
    }
  });

  it('degenerates gracefully: a straight vertex has no arc, a repeated point no NaN', () => {
    const corners = roundedCorners([[0, 0], [10, 0], [20, 0], [10, 10]], 3);
    close(corners[1]!.radius, 0);
    const repeated = roundedCorners([[0, 0], [0, 0], [10, 0], [10, 10]], 3);
    expect(JSON.stringify(repeated)).not.toMatch(/NaN|null/);
  });

  it('convexHull drops collinear and repeated points', () => {
    const hull = convexHull([[0, 0], [5, 0], [10, 0], [10, 10], [0, 10], [0, 0], [5, 5]]);
    expect(sortPoints(hull)).toEqual(sortPoints([[0, 0], [10, 0], [10, 10], [0, 10]]));
  });
});

describe('light and shade', () => {
  it('lights the top of the 3 faces that show at rest the most: the light comes from the upper left', () => {
    const shown = CUBE_FACES.filter((f) => apply(REST, f.normal)[2] > 0.001);
    expect(shown).toHaveLength(3);
    const top = CUBE_FACES.find((f) => f.normal[1] === 1)!;
    const brightness = (n: Vec3) => { const w = apply(REST, n); return w[0] * LIGHT[0] + w[1] * LIGHT[1] + w[2] * LIGHT[2]; };
    const brightest = [...shown].sort((a, b) => brightness(b.normal) - brightness(a.normal))[0]!;
    expect(brightest).toBe(top);
  });

  it('every face of the cube is a unit square on its normal\'s side', () => {
    for (const { idx, normal } of CUBE_FACES) {
      for (const i of idx) {
        const v = CUBE_VERTICES[i]!;
        expect(v[0] * normal[0] + v[1] * normal[1] + v[2] * normal[2]).toBe(1);
      }
    }
  });
});

describe('the loader\'s spin (a steady tumble)', () => {
  it('turns about a tilted unit axis, a full turn every CUBE_SPIN_PERIOD_MS (4-6 s), exactly the identity at every whole turn', () => {
    expect(CUBE_SPIN_PERIOD_MS).toBeGreaterThanOrEqual(4000);
    expect(CUBE_SPIN_PERIOD_MS).toBeLessThanOrEqual(6000);
    for (const t of [0, 1234, 2500, 4999, 7777, 60_000]) {
      const axis = spinAxis(t);
      close(Math.hypot(...axis), 1);
      // Tilted: neither the view axis (a flat in-plane turn) nor a pure screen axis.
      expect(Math.abs(axis[2])).toBeLessThan(0.9);
      expect(axis.filter((v) => Math.abs(v) > 0.1).length).toBeGreaterThanOrEqual(2);
      // The turn of that moment is about that axis: it leaves it where it is.
      const turned = apply(spinMatrix(t), axis);
      for (let i = 0; i < 3; i++) close(turned[i]!, axis[i]!);
    }
    sameMatrix(spinMatrix(0), IDENTITY);
    // Whatever the axis has drifted to, a whole turn is the identity.
    for (const n of [1, 2, 3, 7]) sameMatrix(spinMatrix(n * CUBE_SPIN_PERIOD_MS), IDENTITY, 1e-9);
  });

  it('motion v2: the axis drifts slowly, (0.35 + 0.2·sin(t/1900), 1, 0.3 + 0.2·cos(t/2700)) normalised', () => {
    const raw = (t: number) => [0.35 + 0.2 * Math.sin(t / 1900), 1, 0.3 + 0.2 * Math.cos(t / 2700)] as const;
    for (const t of [0, 500, 3000, 9000]) {
      const r = raw(t), n = Math.hypot(...r), a = spinAxis(t);
      for (let i = 0; i < 3; i++) close(a[i]!, r[i]! / n, 1e-12);
    }
    // It moves: well apart over a few seconds…
    const gap = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    expect(gap(spinAxis(0), spinAxis(3000))).toBeGreaterThan(0.1);
    // …but slowly: under 1.2e-4 per ms (its derivative is at most 0.2·√(1/1900² + 1/2700²)).
    let fastest = 0;
    for (let t = 0; t < 20_000; t += 10) fastest = Math.max(fastest, gap(spinAxis(t), spinAxis(t + 10)) / 10);
    expect(fastest).toBeLessThan(1.2e-4);
  });

  it('turns at about 360°/period: the drift adds or takes at most a quarter of the speed, never stops it', () => {
    const want = (2 * Math.PI) / CUBE_SPIN_PERIOD_MS;
    let lo = Infinity, hi = 0;
    for (let t = 0; t < 3 * CUBE_SPIN_PERIOD_MS; t += 10) {
      const r = mul(transpose(spinMatrix(t)), spinMatrix(t + 10));
      const angle = Math.acos(Math.max(-1, Math.min(1, (r[0][0] + r[1][1] + r[2][2] - 1) / 2)));
      lo = Math.min(lo, angle / 10 / want); hi = Math.max(hi, angle / 10 / want);
    }
    expect(lo).toBeGreaterThan(0.75);
    expect(hi).toBeLessThan(1.25);
    close(spinMotion(), Math.min(0.5, (360 / CUBE_SPIN_PERIOD_MS) * 2.4), 1e-12);
    expect(spinMotion()).toBeGreaterThan(SHADING_THRESHOLD);
  });

  it('motion v2: the body stretches 3.5 % twice a turn, 1 at every whole and half turn', () => {
    close(spinStretch(0), 1, 1e-12);
    close(spinStretch(CUBE_SPIN_PERIOD_MS / 2), 1, 1e-12);
    close(spinStretch(CUBE_SPIN_PERIOD_MS), 1, 1e-12);
    close(spinStretch(CUBE_SPIN_PERIOD_MS / 8), 1.035, 1e-12);
    close(spinStretch((3 * CUBE_SPIN_PERIOD_MS) / 8), 0.965, 1e-12);
    for (let t = 0; t < CUBE_SPIN_PERIOD_MS; t += 37) {
      expect(spinStretch(t)).toBeGreaterThanOrEqual(0.965 - 1e-12);
      expect(spinStretch(t)).toBeLessThanOrEqual(1.035 + 1e-12);
    }
  });

  it('a spun cube is no longer corner-on mid-turn, and is again after a whole turn', () => {
    expect(isCornerOn(mul(spinMatrix(CUBE_SPIN_PERIOD_MS / 3), REST))).toBe(false);
    expect(isCornerOn(mul(spinMatrix(CUBE_SPIN_PERIOD_MS), REST), 1e-9)).toBe(true);
  });
});

describe('the roll\'s ease and motion', () => {
  it('eases from 0 to 1 through ½, and its speed is 0 at both ends and 2 in the middle', () => {
    close(rollEase(0), 0); close(rollEase(0.5), 0.5); close(rollEase(1), 1);
    close(rollSpeed(0), 0); close(rollSpeed(1), 0); close(rollSpeed(0.5), 2);
    // rollSpeed is the ease's derivative over 1.5.
    for (const p of [0.1, 0.3, 0.7, 0.9]) close((rollEase(p + 1e-6) - rollEase(p - 1e-6)) / 2e-6 / 1.5, rollSpeed(p), 1e-5);
  });

  it('moves the cube only while it turns: 0 at rest and at landing, at most 1', () => {
    expect(rollMotion(0, Math.PI / 2, ROLL_STATE_MS)).toBe(0);
    expect(rollMotion(1, Math.PI / 2, ROLL_STATE_MS)).toBe(0);
    expect(rollMotion(0.5, Math.PI, ROLL_STATE_MS)).toBe(1);
    expect(rollMotion(0.5, Math.PI / 2, ROLL_STATE_MS)).toBe(1);
    expect(rollMotion(0.2, Math.PI / 2, ROLL_STATE_MS)).toBeCloseTo(12 * 0.04 / 1.5 * 0.85);
  });
});
