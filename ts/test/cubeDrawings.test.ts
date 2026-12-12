// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { DEFAULT_EXPRESSIONS, faceParts } from '../src/catalogue/index.js';
import {
  EYES, EYE_EXTENT, MOUTHS, MOUTH_EXTENT, buildShapes, eyeDrawing, faceDrawing, mouthDrawing,
  shapeExtent, shapesExtent, type Extent,
} from '../src/cube/cubeDrawings.js';
import {
  CUBE_PASTEL, CUBE_STATES, FEATURE_RULE, featureOf, hexToRgb, mixRgb, pastelOf, type Rgb,
} from '../src/cube/cubePalette.js';
import { PASTELS, contrastRatio, oklabDistance } from '../src/core/palette.js';
import { SRGB_CHROMA_CEILING, fitChroma, oklchRad } from '../src/core/oklab.js';

/*
 * The MindEmotions as soft SVG: every one of the 79 defaults has a drawing
 * for each of its three graphemes, a character without one falls back to text in the same box (as
 * text, never markup), and every drawing lies inside the extents the containment proof uses.
 */

const inside = (e: Extent, box: Extent) =>
  e.minX >= box.minX && e.minY >= box.minY && e.maxX <= box.maxX && e.maxY <= box.maxY;

describe('drawing coverage', () => {
  it('draws all three graphemes of every one of the 79 default MindEmotions', () => {
    expect(DEFAULT_EXPRESSIONS).toHaveLength(79);
    const missing: string[] = [];
    for (const { name, glyph } of DEFAULT_EXPRESSIONS) {
      const parts = faceParts(glyph.normalize('NFC'));
      expect(parts, name).not.toBeNull();
      if (!eyeDrawing(parts!.left)) missing.push(`${name} left ${parts!.left}`);
      if (!mouthDrawing(parts!.mouth)) missing.push(`${name} mouth ${parts!.mouth}`);
      if (!eyeDrawing(parts!.right)) missing.push(`${name} right ${parts!.right}`);
      const drawing = faceDrawing(glyph);
      expect(drawing.kind, name).toBe('parts');
      if (drawing.kind === 'parts') {
        for (const shape of [...drawing.left.shapes, ...drawing.mouth, ...drawing.right.shapes]) {
          expect(shape.tag, name).not.toBe('text');
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('draws •̀ and •́ as a round eye under a brow angled the accent\'s way', () => {
    const grave = eyeDrawing('•̀')!;
    const acute = eyeDrawing('•́')!;
    expect(grave.shapes.map((s) => s.tag)).toEqual(['circle', 'path']);
    expect(grave.shapes[1]!.attrs.d).not.toBe(acute.shapes[1]!.attrs.d);
    expect(grave.blinks).toBe(true);
  });

  it('draws ò and ó (precomposed) as fixed here: an open oval and a short accent', () => {
    for (const char of ['ò', 'ó', 'ò'.normalize('NFC')]) {
      expect(eyeDrawing(char)!.shapes.map((s) => s.tag)).toEqual(['ellipse', 'path']);
    }
  });

  it('closes open eyes in a blink and leaves line eyes alone', () => {
    expect(EYES['•']!.blinks).toBe(true);
    expect(EYES['○']!.blinks).toBe(true);
    expect(EYES['ᵔ']!.blinks).toBe(false);
    expect(EYES['-']!.blinks).toBe(false);
  });
});

describe('fallback', () => {
  it('sets a character without a drawing as text in its own slot', () => {
    const drawing = faceDrawing('Ж_Ж');
    expect(drawing.kind).toBe('parts');
    if (drawing.kind !== 'parts') return;
    expect(drawing.left.shapes).toEqual([expect.objectContaining({ tag: 'text', text: 'Ж' })]);
    expect(drawing.left.blinks).toBe(false);
    expect(drawing.mouth[0]!.tag).toBe('path');
    const odd = faceDrawing('•ʬ•');
    expect(odd.kind === 'parts' && odd.mouth[0]).toMatchObject({ tag: 'text', text: 'ʬ' });
  });

  it('sets a glyph that is not 3 graphemes as one centred line of text', () => {
    const drawing = faceDrawing('(◕‿◕)');
    expect(drawing).toMatchObject({ kind: 'plain', shapes: [{ tag: 'text', text: '(◕‿◕)' }] });
  });

  it('builds text as a text node, never as markup', () => {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    const drawing = faceDrawing('<b>x</b>');
    buildShapes(g, drawing.kind === 'plain' ? drawing.shapes : []);
    expect(g.querySelector('b')).toBeNull();
    expect(g.textContent).toBe('<b>x</b>');
    expect(g.firstElementChild!.tagName).toBe('text');
  });

  it('builds shapes as SVG nodes with their attributes, and scales only the stroke', () => {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    buildShapes(g, EYES['ಠ']!.shapes, 2);
    expect([...g.children].map((c) => c.tagName)).toEqual(['path', 'circle', 'circle']);
    expect(g.children[0]!.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(g.children[0]!.getAttribute('stroke-width')).toBe('7.6');
    expect(g.children[1]!.getAttribute('r')).toBe('8');
  });
});

describe('extents (for the containment proof)', () => {
  it('bounds a path by its points and control points, a T\'s reflected one included', () => {
    expect(shapeExtent({ tag: 'path', attrs: { d: 'M-9,0 Q-4.5,-6 0,0 T9,0' } }))
      .toEqual({ minX: -9, minY: -6, maxX: 9, maxY: 6 });
    expect(shapeExtent({ tag: 'circle', attrs: { cx: 1, cy: 2, r: 3, fill: 'none', stroke: 'currentColor', 'stroke-width': 2 } }))
      .toEqual({ minX: -3.5, minY: -2.5, maxX: 5.5, maxY: 6.5 });
    expect(() => shapeExtent({ tag: 'path', attrs: { d: 'M0,0 A1,1 0 0 1 2,2' } })).toThrow(RangeError);
  });

  it('keeps every eye drawing inside EYE_EXTENT and every mouth inside MOUTH_EXTENT', () => {
    for (const [char, drawing] of Object.entries(EYES)) {
      expect(inside(shapesExtent(drawing.shapes)!, EYE_EXTENT), char).toBe(true);
    }
    for (const accent of ['•̀', '•́']) {
      expect(inside(shapesExtent(eyeDrawing(accent)!.shapes)!, EYE_EXTENT), accent).toBe(true);
    }
    for (const [char, shapes] of Object.entries(MOUTHS)) {
      expect(inside(shapesExtent(shapes)!, MOUTH_EXTENT), char).toBe(true);
    }
  });
});

describe('palette', () => {
  it('is the default pastels, one per state', () => {
    expect(CUBE_PASTEL).toEqual({
      idle: '#a698dd', listening: '#eebf5e', thinking: '#5fb4f2', speaking: '#8ec479',
      sleeping: '#a7a2c0', error: '#ec6f5c',
    });
    expect(CUBE_STATES).toHaveLength(6);
    expect(pastelOf('listening')).toEqual([0xee, 0xbf, 0x5e]);
    expect(() => hexToRgb('#abc')).toThrow(RangeError);
  });

  // The features' colour (featureOf): the body's colour, deeper, the same for every body. The
  // the old HSL rule was found inconsistent: on the picker's pastels it gave neon or
  // near-navy features on some hues (#a9b0fd → #0416d6) and soft ones on others.
  const hex = (rgb: Rgb): string =>
    '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  const hueGap = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  const CUSTOM = ['#ff3366', '#b6f25a', '#40e0f0', '#3a4a8a', '#f0f0fa', '#c0a060'];
  const BODIES = [...PASTELS, ...Object.values(CUBE_PASTEL), ...CUSTOM];

  it('darkens every body by the same OKLab lightness and keeps its hue', () => {
    for (const body of BODIES) {
      const [L, C, h] = oklchRad(hexToRgb(body));
      const [fL, fC, fh] = oklchRad(featureOf(hexToRgb(body)));
      expect(L - fL, body).toBeCloseTo(FEATURE_RULE.darkenL, 4);
      if (C > 0.02 && fC > 0.01) expect(hueGap(fh, h), body).toBeLessThan(0.002);
    }
  });

  it('keeps the chroma muted: under the cap and inside the gamut share, the body\'s gain at most', () => {
    for (const body of BODIES) {
      const [, C, h] = oklchRad(hexToRgb(body));
      const [fL, fC] = oklchRad(featureOf(hexToRgb(body)));
      expect(fC, body).toBeLessThanOrEqual(FEATURE_RULE.maxChroma + 1e-4);
      expect(fC, body).toBeLessThanOrEqual(C * FEATURE_RULE.chromaGain + 1e-4);
      expect(fC, body).toBeLessThanOrEqual(FEATURE_RULE.gamutShare * fitChroma(fL, SRGB_CHROMA_CEILING, h) + 1e-4);
    }
  });

  it('gives the 16 pastels features of one depth and a similar chroma', () => {
    const features = PASTELS.map((body) => oklchRad(featureOf(hexToRgb(body))));
    const lightness = features.map(([L]) => L), chroma = features.map(([, C]) => C);
    expect(Math.max(...lightness) - Math.min(...lightness)).toBeLessThan(0.005);
    // Teal and cyan have the least room in sRGB at this lightness; blue, violet and pink the most.
    expect(Math.min(...chroma)).toBeGreaterThan(0.075);
    expect(Math.max(...chroma)).toBeLessThanOrEqual(FEATURE_RULE.maxChroma + 1e-4);
  });

  it('never draws the features near black or navy on a pastel, and they read on the body', () => {
    for (const body of [...PASTELS, ...Object.values(CUBE_PASTEL)]) {
      const feature = featureOf(hexToRgb(body));
      expect(oklchRad(feature)[0], body).toBeGreaterThan(0.48);
      expect(contrastRatio(body, hex(feature)), body).toBeGreaterThanOrEqual(1.9);
    }
  });

  it('keeps Mind\'s classic features close to the old ones (idle, the reference, nearly unchanged)', () => {
    // The old HSL rule's features for the six states.
    const OLD: Record<string, string> = {
      idle: '#6954bb', listening: '#c28e24', thinking: '#2183ca', speaking: '#5c8f48',
      sleeping: '#706993', error: '#bd3925',
    };
    for (const state of CUBE_STATES) {
      const moved = oklabDistance(OLD[state]!, hex(featureOf(pastelOf(state))));
      expect(moved, state).toBeLessThan(state === 'idle' || state === 'sleeping' ? 0.025 : 0.045);
    }
  });

  it('keeps grey grey and black black', () => {
    const grey = featureOf([128, 128, 128]);
    // OKLab's published matrices put grey a hair off the axis: far under a level of 0-255.
    expect(Math.max(...grey) - Math.min(...grey)).toBeLessThan(1e-3);
    expect(oklchRad([128, 128, 128])[0] - oklchRad(grey)[0]).toBeCloseTo(FEATURE_RULE.darkenL, 6);
    expect(featureOf([0, 0, 0])).toEqual([0, 0, 0]);
  });

  it('mixes linearly in sRGB', () => {
    expect(mixRgb([0, 0, 0], [200, 100, 50], 0.5)).toEqual([100, 50, 25]);
  });
});
