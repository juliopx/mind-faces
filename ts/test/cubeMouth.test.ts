import { describe, expect, it } from 'vitest';
import { MOUTHS, MOUTH_EXTENT, type Extent, type Shape } from '../src/cube/cubeDrawings.js';
import {
  MOUTH_OPEN_DEPTH, MOUTH_PRESS, cubeMouthShapes, mouthAperture, mouthFrame, prepareMouth, samplePath,
  type Aperture,
} from '../src/cube/cubeMouth.js';
import { MOUTH_OPEN } from '../src/core/motionConstants.js';

/*
 * The cube's talking mouth (feedback after a live call: "the mouth moves little"). MindFace
 * stretched a tall mouth glyph with scaleY 0.4-1.4; on the cube the mouth is a thin stroke, often a
 * flat one (`_`, 27 of the 79 defaults), which a scaleY only thickens. The cube reads MF's opening
 * as an aperture instead: an open vowel drops the lower lip (a filled opening), a labial, i or u
 * presses the lips narrower and flatter, and the stroke width never changes.
 */

const REST: Aperture = { open: 0, press: 0 };
const OPEN: Aperture = { open: 1, press: 0 };
const PRESSED: Aperture = { open: 0, press: 1 };

/** Every drawn mouth, prepared as the cube mounts it. */
const prepared = Object.entries(MOUTHS).map(([char, shapes]) => {
  const cube = cubeMouthShapes(shapes);
  return { char, shapes: cube, mouth: prepareMouth(cube) };
});

/** The geometry a frame draws, sampled (no stroke): the shape's attrs with the frame's on top. */
function points(shape: Shape, attrs: Readonly<Record<string, string>> | null): Array<[number, number]> {
  const a = { ...shape.attrs, ...(attrs ?? {}) } as Record<string, string | number>;
  const n = (key: string) => Number(a[key]);
  if (shape.tag === 'path') return samplePath(String(a.d));
  if (shape.tag === 'ellipse') {
    return Array.from({ length: 64 }, (_, i) => {
      const t = (i / 64) * Math.PI * 2;
      return [n('cx') + n('rx') * Math.cos(t), n('cy') + n('ry') * Math.sin(t)] as [number, number];
    });
  }
  throw new Error(`unexpected ${shape.tag}`);
}

function extent(pts: ReadonlyArray<readonly [number, number]>): Extent {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/** The frame's extent, grown by each stroke as `shapeExtent` grows it (0.75 of the width). */
function inkExtent(shapes: readonly Shape[], frame: ReadonlyArray<Readonly<Record<string, string>> | null>): Extent {
  let out: Extent | null = null;
  shapes.forEach((shape, i) => {
    const e = extent(points(shape, frame[i] ?? null));
    const grow = shape.attrs.stroke === 'currentColor' ? Number(shape.attrs['stroke-width']) * 0.75 : 0;
    const g = { minX: e.minX - grow, minY: e.minY - grow, maxX: e.maxX + grow, maxY: e.maxY + grow };
    out = out === null ? g : {
      minX: Math.min(out.minX, g.minX), minY: Math.min(out.minY, g.minY),
      maxX: Math.max(out.maxX, g.maxX), maxY: Math.max(out.maxY, g.maxY),
    };
  });
  return out!;
}

const inside = (e: Extent, box: Extent) =>
  e.minX >= box.minX - 1e-9 && e.minY >= box.minY - 1e-9 && e.maxX <= box.maxX + 1e-9 && e.maxY <= box.maxY + 1e-9;

/** The vertical span of the drawn geometry on the column through x (the opening's height there). */
function columnSpan(pts: ReadonlyArray<readonly [number, number]>, x: number): number {
  const ys: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1]!, [x1, y1] = pts[i]!;
    if ((x0 - x) * (x1 - x) > 0 || x0 === x1) continue;
    ys.push(y0 + ((y1 - y0) * (x - x0)) / (x1 - x0));
  }
  return ys.length ? Math.max(...ys) - Math.min(...ys) : 0;
}

describe('mouthAperture: MF\'s opening as the cube reads it', () => {
  it('rests closed at MF\'s 1 (the drawing as it is)', () => {
    expect(mouthAperture(1, 1)).toEqual(REST);
  });

  it('opens on the open vowels, most on a, then o, then e', () => {
    const a = mouthAperture(MOUTH_OPEN.a, 1), o = mouthAperture(MOUTH_OPEN.o, 1), e = mouthAperture(MOUTH_OPEN.e, 1);
    expect(a).toEqual({ open: 1, press: 0 });
    expect(o.open).toBeCloseTo(0.75, 12);
    expect(e.open).toBeCloseTo(0.5, 12);
    expect(o.press + e.press).toBe(0);
  });

  it('presses on the labials (closed), less on i and u (narrower), least on the dentals', () => {
    const at = (s: number) => mouthAperture(s, 1);
    expect(at(MOUTH_OPEN.labial)).toEqual({ open: 0, press: 1 });
    expect(at(MOUTH_OPEN.i).press).toBeCloseTo(2 / 3, 12);
    expect(at(MOUTH_OPEN.u).press).toBeCloseTo(0.5, 12);
    expect(at(MOUTH_OPEN.dental).press).toBeCloseTo(1 / 3, 12);
  });

  it('scales with the size\'s amplitude (calmer in the header) and never past the full range', () => {
    expect(mouthAperture(MOUTH_OPEN.a, 0.6).open).toBeCloseTo(0.6, 12);
    expect(mouthAperture(MOUTH_OPEN.labial, 0.6).press).toBeCloseTo(0.6, 12);
    expect(mouthAperture(MOUTH_OPEN.a, 1.5).open).toBe(1);
    expect(mouthAperture(2, 1).open).toBe(1);
    expect(mouthAperture(0, 1).press).toBe(1);
  });

  it('is closed for a scale or an amplitude that is not a number, or no amplitude', () => {
    for (const [s, g] of [[NaN, 1], [Infinity, 1], [1.4, NaN], [1.4, 0], [0.4, -1]] as const) {
      expect(mouthAperture(s, g)).toEqual(REST);
    }
  });
});

describe('the mouth frame, on every drawn mouth', () => {
  it('draws every mouth exactly as its drawing at rest', () => {
    for (const { char, shapes, mouth } of prepared) {
      const frame = mouthFrame(mouth, REST);
      shapes.forEach((shape, i) => {
        const before = extent(points(shape, null));
        const after = extent(points(shape, frame[i] ?? null));
        for (const key of ['minX', 'minY', 'maxX', 'maxY'] as const) expect(after[key], `${char} ${key}`).toBeCloseTo(before[key], 3);
        if (frame[i]?.fill !== undefined) expect(frame[i]!.fill, char).toBe(shape.attrs.fill);
      });
    }
  });

  it('never changes a stroke width, and never writes a transform', () => {
    for (const { char, mouth } of prepared) {
      for (const aperture of [REST, OPEN, PRESSED, { open: 0.4, press: 0 }]) {
        for (const attrs of mouthFrame(mouth, aperture)) {
          expect(Object.keys(attrs ?? {}).filter((k) => /stroke|transform/.test(k)), char).toEqual([]);
        }
      }
    }
  });

  it('opens every mouth by MOUTH_OPEN_DEPTH on a, in the middle: a line mouth gets a filled opening', () => {
    for (const { char, shapes, mouth } of prepared) {
      const rest = mouthFrame(mouth, REST);
      const open = mouthFrame(mouth, OPEN);
      if (mouth.kinds.every((kind) => kind === 'line')) {
        // The lower lip drops below the drawn line, pinned at the corners: a closed, filled outline at
        // least MOUTH_OPEN_DEPTH deep in the middle, never lower than the line's lowest point plus it.
        const shape = shapes[0]!;
        expect(open[0]!.fill, char).toBe('currentColor');
        expect(open[0]!.d, char).toMatch(/Z$/);
        const pts = points(shape, open[0]!);
        const e = extent(points(shape, rest[0]!));
        const mid = (e.minX + e.maxX) / 2;
        expect(columnSpan(pts, mid) - columnSpan(points(shape, rest[0]!), mid), char).toBeGreaterThan(MOUTH_OPEN_DEPTH - 0.05);
        expect(extent(pts).maxY, char).toBeLessThanOrEqual(e.maxY + MOUTH_OPEN_DEPTH + 1e-3);
        expect(extent(pts).minY, char).toBeCloseTo(e.minY, 3);
      } else {
        // A shape (filled, closed or upright) stretches down from its top by the same depth.
        const before = extent(shapes.flatMap((shape, i) => points(shape, rest[i] ?? null)));
        const after = extent(shapes.flatMap((shape, i) => points(shape, open[i] ?? null)));
        // The drawn numbers are rounded to 3 decimals.
        expect(after.minY, char).toBeCloseTo(before.minY, 3);
        expect(after.maxY - before.maxY, char).toBeCloseTo(MOUTH_OPEN_DEPTH, 2);
      }
    }
  });

  it('presses every mouth narrower and flatter about its centre on a labial', () => {
    for (const { char, shapes, mouth } of prepared) {
      const before = extent(shapes.flatMap((shape, i) => points(shape, mouthFrame(mouth, REST)[i] ?? null)));
      const after = extent(shapes.flatMap((shape, i) => points(shape, mouthFrame(mouth, PRESSED)[i] ?? null)));
      const w0 = before.maxX - before.minX, w1 = after.maxX - after.minX;
      const h0 = before.maxY - before.minY, h1 = after.maxY - after.minY;
      expect(w1 / w0, char).toBeCloseTo(1 - MOUTH_PRESS.narrow, 2);
      if (h0 > 1e-6) expect(h1 / h0, char).toBeCloseTo(1 - MOUTH_PRESS.flat, 2);
      expect((after.minX + after.maxX) / 2, char).toBeCloseTo((before.minX + before.maxX) / 2, 2);
      expect(mouthFrame(mouth, PRESSED).every((attrs) => attrs?.fill === undefined || attrs.fill === 'none'
        || attrs.fill === 'currentColor'), char).toBe(true);
    }
  });

  it('gives a frown and a wave a round bottom, not a copy of the line (the lower hull)', () => {
    const lowestOpen = (char: string) => {
      const { shapes, mouth } = prepared.find((p) => p.char === char)!;
      return { pts: points(shapes[0]!, mouthFrame(mouth, OPEN)[0]!), rest: extent(points(shapes[0]!, null)) };
    };
    // ︵: the arch's corners are its lowest points (y 4); open, the lower lip is the chord dropped by
    // the parabola, so its middle is 4 + depth, the arch's top 4 above it.
    const frown = lowestOpen('︵');
    expect(extent(frown.pts).maxY).toBeCloseTo(frown.rest.maxY + MOUTH_OPEN_DEPTH, 1);
    expect(columnSpan(frown.pts, 0)).toBeCloseTo(4 + MOUTH_OPEN_DEPTH, 1);
    // ~: a wave from (-7,0) through a crest and a trough (y ≈ 2) to (7,0): the lower lip runs under
    // the trough, so the opening is deeper than the depth on the crest's side.
    const wave = lowestOpen('~');
    expect(columnSpan(wave.pts, -3.5)).toBeGreaterThan(MOUTH_OPEN_DEPTH);
  });

  it('opens in proportion: e half as deep as a', () => {
    const flat = prepared.find((p) => p.char === '_')!;
    const shape = flat.shapes[0]!;
    const span = (open: number) => columnSpan(points(shape, mouthFrame(flat.mouth, { open, press: 0 })[0]!), 0);
    expect(span(0.5)).toBeCloseTo(MOUTH_OPEN_DEPTH / 2, 1);
    expect(span(1)).toBeCloseTo(MOUTH_OPEN_DEPTH, 1);
  });

  it('stays inside MOUTH_EXTENT pressed, and inside it grown down by MOUTH_OPEN_DEPTH wide open', () => {
    const openBox = { ...MOUTH_EXTENT, maxY: MOUTH_EXTENT.maxY + MOUTH_OPEN_DEPTH };
    for (const { char, shapes, mouth } of prepared) {
      expect(inside(inkExtent(shapes, mouthFrame(mouth, PRESSED)), MOUTH_EXTENT), char).toBe(true);
      expect(inside(inkExtent(shapes, mouthFrame(mouth, OPEN)), openBox), char).toBe(true);
    }
  });
});

describe('prepareMouth', () => {
  it('draws the circles as ellipses, so a dot or a ring can open into an oval', () => {
    const [dot] = cubeMouthShapes(MOUTHS['.']!);
    expect(dot!.tag).toBe('ellipse');
    expect(dot!.attrs).toMatchObject({ cx: 0, cy: 0, rx: 2.8, ry: 2.8, fill: 'currentColor' });
    const [ring] = cubeMouthShapes(MOUTHS.o!);
    expect(ring!.attrs).toMatchObject({ rx: 4.2, ry: 4.2, fill: 'none', 'stroke-width': 3.4 });
  });

  it('opens a wide line mouth (the flat _, the smile, the frown, the waves) and stretches the rest', () => {
    const kind = (char: string) => prepared.find((p) => p.char === char)!.mouth.kinds;
    for (const char of ['_', 'ᴗ', '‿', '︵', '︿', '︹', '~', '﹏', 'ﻌ', '⩊', '-', '֊']) expect(kind(char), char).toEqual(['line']);
    for (const char of ['ᗜ', '▽', 'ᯅ', '₃', '、']) expect(kind(char), char).toEqual(['stretch']);
    for (const char of ['.', 'o', 'ᗝ']) expect(kind(char), char).toEqual(['ellipse']);
  });

  it('leaves a mouth set as text to the old scaleY (it has no geometry to open)', () => {
    const text: Shape = { tag: 'text', attrs: { x: 0, y: 5, 'font-size': 14 }, text: 'ω' };
    const mouth = prepareMouth([text]);
    expect(mouth.morphable).toBe(false);
    expect(mouthFrame(mouth, OPEN)).toEqual([null]);
  });
});

describe('samplePath', () => {
  it('samples M, L, Q, T, C and Z on the true curve', () => {
    const pts = samplePath('M-8,1 Q-6,-2 -4,1 T0,1');
    expect(pts[0]).toEqual([-8, 1]);
    expect(pts.at(-1)).toEqual([0, 1]);
    // The T's reflected control (-2, 4) pulls the second arch down: its midpoint is at y = 2.5.
    const second = pts.filter(([x]) => x > -4 && x < 0);
    expect(Math.max(...second.map((p) => p[1]))).toBeCloseTo(2.5, 1);
    expect(samplePath('M0,0 L4,0 L4,4 Z').at(-1)).toEqual([0, 0]);
    expect(() => samplePath('M0,0 A1,1 0 0 1 2,2')).toThrow(RangeError);
  });
});
