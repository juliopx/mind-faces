import { faceParts } from '../catalogue/index.js';

/*
 * The MindEmotions as soft SVG: one drawing per eye character
 * and per mouth character, in the style of the Blender render (big round filled eyes, thick
 * round strokes, a small smile). Ported from the approved prototype
 * (not in this repository: `EYES`, `MOUTHS`, `eyeOf`, `mouthOf`, `faceSvg`) with
 * local fixes (ò/ó, ᯅ, ⩌, ︿, ꩜) and the proportions measured on the render.
 *
 * A drawing is data (`Shape[]`), turned into SVG nodes by `buildShapes`, never into markup: a glyph
 * comes from the entity's faces.json, so a character without a drawing is set as text content,
 * never parsed. Eyes live in a 24-unit box, the mouth in 18, centred on (0, 0).
 */

export interface Shape {
  tag: 'path' | 'circle' | 'ellipse' | 'rect' | 'text';
  attrs: Readonly<Record<string, string | number>>;
  /** For `text`: its content, set as a text node. */
  text?: string;
  /** An eye's brow (the accent of •̀, •́, ò and ó): it shows over sunglasses, which hide the rest of the
   *  eye (cube/accessoryFace.ts). */
  brow?: true;
}

/** The stroke width of the line-drawn features. */
export const STROKE = 3.8;

const ln = (d: string, width = STROKE): Shape => ({
  tag: 'path',
  attrs: {
    d, fill: 'none', stroke: 'currentColor', 'stroke-width': width,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round',
  },
});
const fl = (d: string): Shape => ({ tag: 'path', attrs: { d, fill: 'currentColor' } });
const dot = (r: number, x = 0, y = 0): Shape => ({ tag: 'circle', attrs: { cx: x, cy: y, r, fill: 'currentColor' } });
const ring = (r: number, w = STROKE, x = 0, y = 0): Shape =>
  ({ tag: 'circle', attrs: { cx: x, cy: y, r, fill: 'none', stroke: 'currentColor', 'stroke-width': w } });
const outline = (d: string, width: number, cap = false): Shape => ({
  tag: 'path',
  attrs: {
    d, fill: 'none', stroke: 'currentColor', 'stroke-width': width, 'stroke-linejoin': 'round',
    ...(cap ? { 'stroke-linecap': 'round' } : {}),
  },
});

const star = (n: number, ro: number, ri: number, rot = -90): string => {
  const pts: string[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = (rot + (i * 180) / n) * Math.PI / 180;
    const r = i % 2 ? ri : ro;
    pts.push(`${(r * Math.cos(a)).toFixed(2)},${(r * Math.sin(a)).toFixed(2)}`);
  }
  return `M${pts.join('L')}Z`;
};
const sparkle = (r: number): string =>
  `M0,${-r} Q${r * 0.16},${-r * 0.16} ${r},0 Q${r * 0.16},${r * 0.16} 0,${r} `
  + `Q${-r * 0.16},${r * 0.16} ${-r},0 Q${-r * 0.16},${-r * 0.16} 0,${-r}Z`;
const asBrow = (shape: Shape): Shape => ({ ...shape, brow: true });
const brow = (acute: boolean): Shape => asBrow(ln(acute ? 'M-4,-15 L6,-19' : 'M-6,-19 L4,-15'));
/** ò / ó as the glyph draws them: a tall open oval with a short accent right above it. */
const accented = (acute: boolean): Shape[] => [
  { tag: 'ellipse', attrs: { cx: 0, cy: 2, rx: 5.6, ry: 7.4, fill: 'none', stroke: 'currentColor', 'stroke-width': STROKE } },
  asBrow(ln(acute ? 'M-1.5,-9.5 L3,-14.5' : 'M-3,-14.5 L1.5,-9.5')),
];
const spiral = (() => {
  const pts: string[] = [];
  for (let a = 0; a <= Math.PI * 5; a += 0.2) {
    const r = 1 + a * 0.6;
    pts.push(`${(r * Math.cos(a)).toFixed(2)},${(r * Math.sin(a)).toFixed(2)}`);
  }
  return `M${pts.join('L')}`;
})();
const HAPPY = 'M-8,3 Q0,-9 8,3';
const CLOSED = 'M-8,-3 Q0,8 8,-3';

export interface EyeDrawing {
  shapes: readonly Shape[];
  /** An open eye closes in a blink; a line eye (ᵔ, -, ^) has nothing to close. */
  blinks: boolean;
}

const eye = (shapes: Shape | Shape[], blinks: boolean): EyeDrawing =>
  ({ shapes: Array.isArray(shapes) ? shapes : [shapes], blinks });

/** One drawing per eye character (the prototype's `EYES`). */
export const EYES: Readonly<Record<string, EyeDrawing>> = {
  '•': eye(dot(9), true), '・': eye(dot(6.5), true), '.': eye(dot(5, 0, 3), true),
  '°': eye(ring(6, 3.6, 0, -3), true), 'o': eye(ring(6.5, 3.8), true),
  'O': eye(ring(9, 3.8), true), '○': eye(ring(9.5, 3.6), true),
  '⊙': eye([ring(9.5, 3.4), dot(4)], true), 'ʘ': eye([ring(9.5, 3.4), dot(3.2)], true),
  '◉': eye([ring(10, 3), dot(6.2)], true),
  '◔': eye([ring(9.5, 3.2), dot(4.6, 3, -3.4)], true), '⚆': eye([ring(9.5, 3.2), dot(3.8, -4.4, 0)], true),
  'ᵔ': eye(ln(HAPPY), false), '^': eye(ln('M-8,4 L0,-5 L8,4'), false),
  'ᵕ': eye(ln(CLOSED), false), '◡': eye(ln(CLOSED), false), 'ᴗ': eye(ln(CLOSED), false),
  'u': eye(ln('M-8,-5 Q-8,7 0,7 Q8,7 8,-5'), false), '˘': eye(ln('M-6,-6 Q0,1 6,-6'), false),
  '-': eye(ln('M-8,0 L8,0'), false), '~': eye(ln('M-9,0 Q-4.5,-6 0,0 T9,0'), false),
  '˃': eye(ln('M-6,-7 L6,0 L-6,7'), false), '>': eye(ln('M-6,-7 L6,0 L-6,7'), false),
  '˂': eye(ln('M6,-7 L-6,0 L6,7'), false), '<': eye(ln('M6,-7 L-6,0 L6,7'), false),
  'ᗒ': eye(ln('M-8,-8 L7,0 L-8,8 M-8,0 L2,0'), false), 'ᗕ': eye(ln('M8,-8 L-7,0 L8,8 M8,0 L-2,0'), false),
  '✧': eye(outline(sparkle(11), 3.2), false),
  '✦': eye(fl(sparkle(11.5)), false),
  '☆': eye(outline(star(5, 11, 4.8), 3.2), false),
  '♡': eye(fl('M0,9 C-14,0 -10,-12 0,-5 C10,-12 14,0 0,9Z'), false),
  'ò': eye(accented(false), true), 'ó': eye(accented(true), true),
  '¬': eye(ln('M-9,-2 L7,-2 L7,6'), false),
  'ꈍ': eye([ln(CLOSED), ln('M-6,4 L-8,8 M0,5.5 L0,10 M6,4 L8,8')], false),
  'ㆆ': eye([ln('M-10,-6 L10,-6'), dot(6, 0, 2)], true),
  'ಠ': eye([ln('M-10,-11 L10,-11'), ring(8, 3.4, 0, 1), dot(3.4, 0, 1)], true),
  'ಥ': eye([ring(8, 3.4, 0, -1), dot(3.2, 0, -1), ln('M-4,9 L-4,15 M4,9 L4,15')], true),
  'T': eye(ln('M-9,-6 L9,-6 M0,-6 L0,10'), false),
  'ㅠ': eye(ln('M-9,-5 L9,-5 M-4,-5 L-4,9 M4,-5 L4,9'), false),
  'x': eye(ln('M-7,-7 L7,7 M7,-7 L-7,7'), false),
  // Port: Mind's own knocked face is X_X; the same cross, a little larger.
  'X': eye(ln('M-8,-8 L8,8 M8,-8 L-8,8'), false),
  '+': eye(ln('M-8,0 L8,0 M0,-8 L0,8'), false),
  '*': eye(ln('M0,-9 L0,9 M-7.8,-4.5 L7.8,4.5 M-7.8,4.5 L7.8,-4.5'), false),
  '$': eye(ln('M6,-6 Q6,-9 0,-9 Q-7,-9 -7,-4 Q-7,0 0,0 Q7,0 7,4 Q7,9 0,9 Q-6,9 -6,6 M0,-12 L0,12'), false),
  '◣': eye(fl('M-9,-8 L-9,8 L9,8Z'), false), '◢': eye(fl('M9,-8 L9,8 L-9,8Z'), false),
  '▣': eye([
    { tag: 'rect', attrs: { x: -9, y: -9, width: 18, height: 18, rx: 3, fill: 'none', stroke: 'currentColor', 'stroke-width': 3.4 } },
    { tag: 'rect', attrs: { x: -4, y: -4, width: 8, height: 8, rx: 1.5, fill: 'currentColor' } },
  ], true),
  '꩜': eye(outline(spiral, 3, true), false),
  '⩌': eye(ln('M-9,-7 L9,-7 M-5,-7 L-5,1 Q-5,7.5 0,7.5 Q5,7.5 5,1 L5,-7'), false),
};

/** One drawing per mouth character (the prototype's `MOUTHS`). */
export const MOUTHS: Readonly<Record<string, readonly Shape[]>> = {
  'ᴗ': [ln('M-7,-1 Q0,5 7,-1')], '‿': [ln('M-8,-1 Q0,6 8,-1')],
  'ᗜ': [fl('M-8,-4 L8,-4 Q8,8 0,8 Q-8,8 -8,-4Z')], '▽': [fl('M-7,-4 L7,-4 Q1,7 0,7 Q-1,7 -7,-4Z')],
  '_': [ln('M-5,2 L5,2')], '.': [dot(2.8)], 'o': [ring(4.2, 3.4)], '-': [ln('M-4,0 L4,0')],
  '~': [ln('M-7,0 Q-3.5,-4 0,0 T7,0')], '︵': [ln('M-7,4 Q0,-4 7,4')], '︿': [ln('M-9,4 L0,-1 L9,4')],
  '︹': [ln('M-7,4 L-5,-1 L5,-1 L7,4')], '﹏': [ln('M-8,1 Q-6,-2 -4,1 T0,1 T4,1 T8,1')],
  'ﻌ': [ln('M-7,-2 Q-3.5,5 0,-1 Q3.5,5 7,-2')], '⩊': [ln('M-8,-2 Q-4,6 0,-1 Q4,6 8,-2')],
  '₃': [ln('M-1,-5 Q4,-4 0,0 Q4,4 -1,5')], '֊': [ln('M-4,0 L4,0')],
  'ᯅ': [ln('M-8,3 C-9,-3 -3,-5 0,-1 C3,-5 9,-3 8,3 C7,6.5 -7,6.5 -8,3Z')],
  '、': [ln('M-1,-3 L2,3')], '､': [ln('M-1,-3 L2,3')],
  'ᗝ': [{ tag: 'ellipse', attrs: { cx: 0, cy: 1, rx: 4.6, ry: 6.2, fill: 'currentColor' } }],
};

const GRAVE = '̀';
const ACUTE = '́';

/** The eye's drawing, with its accent: •̀ and •́ are a round eye under an angled brow. `null` when
 *  the character has none (the caller falls back to text). */
export function eyeDrawing(grapheme: string): EyeDrawing | null {
  const [base = '', ...marks] = Array.from(grapheme.normalize('NFC'));
  const accent = marks.join('');
  if (accent.includes(GRAVE)) return eye([dot(8.5, 0, 2), brow(false)], true);
  if (accent.includes(ACUTE)) return eye([dot(8.5, 0, 2), brow(true)], true);
  return EYES[base] ?? null;
}

export function mouthDrawing(grapheme: string): readonly Shape[] | null {
  return MOUTHS[grapheme.normalize('NFC')] ?? null;
}

/** A character with no drawing, as text in the same box. */
const eyeText = (g: string): Shape =>
  ({ tag: 'text', attrs: { x: 0, y: 6, 'font-size': 20, 'text-anchor': 'middle', fill: 'currentColor' }, text: g });
const mouthText = (g: string): Shape =>
  ({ tag: 'text', attrs: { x: 0, y: 5, 'font-size': 14, 'text-anchor': 'middle', fill: 'currentColor' }, text: g });

export interface FaceDrawing {
  kind: 'parts';
  left: EyeDrawing;
  mouth: readonly Shape[];
  right: EyeDrawing;
}

export interface PlainDrawing {
  /** A glyph that is not 3 graphemes (defensive): the whole glyph as text, centred. */
  kind: 'plain';
  shapes: readonly Shape[];
}

/** The face for a glyph: eye, mouth, eye, each drawn or set as text; a glyph that is not 3
 *  graphemes as one centred line of text. */
export function faceDrawing(glyph: string): FaceDrawing | PlainDrawing {
  const parts = faceParts(glyph.normalize('NFC'));
  if (!parts) {
    const length = Math.max(1, Array.from(glyph).length);
    return {
      kind: 'plain',
      shapes: [{
        tag: 'text',
        attrs: { x: 0, y: 8, 'font-size': Math.min(28, 150 / length), 'text-anchor': 'middle', fill: 'currentColor' },
        text: glyph,
      }],
    };
  }
  return {
    kind: 'parts',
    left: eyeDrawing(parts.left) ?? eye(eyeText(parts.left), false),
    mouth: mouthDrawing(parts.mouth) ?? [mouthText(parts.mouth)],
    right: eyeDrawing(parts.right) ?? eye(eyeText(parts.right), false),
  };
}

/** Where the parts sit on the face (100 units across, centred), measured on the Blender frame in
 *  hundredths of the hexagon's width: eyes 48 apart and 12 above the centre, scaled 1.08; the mouth
 *  4 above the centre, scaled 1.12. */
export const FACE_LAYOUT = {
  eyeX: 24, eyeY: -12, eyeScale: 1.08, mouthY: -4, mouthScale: 1.12,
} as const;

export const SVG_NS = 'http://www.w3.org/2000/svg';

/** Replaces `parent`'s children with the shapes. Text goes in as a text node, never as markup. */
export function buildShapes(parent: Element, shapes: readonly Shape[], strokeScale = 1): void {
  parent.replaceChildren(...shapes.map((shape) => {
    const node = parent.ownerDocument.createElementNS(SVG_NS, shape.tag);
    for (const [name, value] of Object.entries(shape.attrs)) {
      const scaled = name === 'stroke-width' && typeof value === 'number' ? value * strokeScale : value;
      node.setAttribute(name, String(scaled));
    }
    if (shape.text !== undefined) node.textContent = shape.text;
    return node;
  }));
}

// ── Extents (the containment proof) ────────────────────────────────────────────────────────────

export interface Extent { minX: number; minY: number; maxX: number; maxY: number }

/**
 * An upper bound of a shape's ink (its own units): a path's points and Bézier control points (the
 * curve lies in their convex hull; a T's reflected control point included), grown by its stroke.
 * Absolute M, L, Q, T, C and Z only, which is all the drawings use; anything else throws. A text
 * shape has no bound (`null`): its size is the font's.
 */
export function shapeExtent(shape: Shape): Extent | null {
  const a = shape.attrs;
  const n = (key: string) => Number(a[key] ?? 0);
  const grow = a.stroke === 'currentColor' ? n('stroke-width') * 0.75 : 0;
  const box = (minX: number, minY: number, maxX: number, maxY: number): Extent =>
    ({ minX: minX - grow, minY: minY - grow, maxX: maxX + grow, maxY: maxY + grow });
  switch (shape.tag) {
    case 'circle': return box(n('cx') - n('r'), n('cy') - n('r'), n('cx') + n('r'), n('cy') + n('r'));
    case 'ellipse': return box(n('cx') - n('rx'), n('cy') - n('ry'), n('cx') + n('rx'), n('cy') + n('ry'));
    case 'rect': return box(n('x'), n('y'), n('x') + n('width'), n('y') + n('height'));
    case 'text': return null;
    case 'path': {
      const points: Array<[number, number]> = [];
      const tokens = String(a.d).match(/[A-Za-z]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
      let i = 0, command = '', cur: [number, number] = [0, 0], lastQ: [number, number] | null = null;
      const take = (): [number, number] => [Number(tokens[i++]), Number(tokens[i++])];
      while (i < tokens.length) {
        if (/[A-Za-z]/.test(tokens[i]!)) command = tokens[i++]!;
        if (command === 'Z') { lastQ = null; continue; }
        if (command === 'M' || command === 'L') { cur = take(); points.push(cur); lastQ = null; }
        else if (command === 'Q') { const c = take(); cur = take(); points.push(c, cur); lastQ = c; }
        else if (command === 'T') {
          const c: [number, number] = lastQ ? [2 * cur[0] - lastQ[0], 2 * cur[1] - lastQ[1]] : cur;
          cur = take(); points.push(c, cur); lastQ = c;
        } else if (command === 'C') { const c1 = take(); const c2 = take(); cur = take(); points.push(c1, c2, cur); lastQ = null; }
        else throw new RangeError(`unsupported path command ${command}`);
      }
      const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
      return box(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
    }
  }
}

/** The union of shapes' extents; `null` if any has none. */
export function shapesExtent(shapes: readonly Shape[]): Extent | null {
  let out: Extent | null = null;
  for (const shape of shapes) {
    const e = shapeExtent(shape);
    if (!e) return null;
    out = out ? {
      minX: Math.min(out.minX, e.minX), minY: Math.min(out.minY, e.minY),
      maxX: Math.max(out.maxX, e.maxX), maxY: Math.max(out.maxY, e.maxY),
    } : e;
  }
  return out;
}

/** Every eye drawing lies in this box (eye units, centred), and every mouth in the next one
 *  (cubeDrawings test): the containment proof takes them, not the font. */
export const EYE_EXTENT: Extent = { minX: -14, minY: -22, maxX: 14, maxY: 18 };
export const MOUTH_EXTENT: Extent = { minX: -12, minY: -8, maxX: 12, maxY: 10 };
