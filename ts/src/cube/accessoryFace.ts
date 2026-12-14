import { faceParts } from '../catalogue/index.js';
import type { AvatarAccessoryId } from '../core/avatarAccessories.js';
import { HEAD_GAIN } from './cubeRig.js';
import { FACE_LAYOUT, type Shape } from './cubeDrawings.js';

/*
 * The face accessories (docs/design.md, "The face layer"): the glasses, the sunglasses and the monocle
 * worn in the `eyes` slot, the three moustaches in the `face` slot. They are drawn in the face layer, in
 * face units (the face is 100 across, the eyes 48 apart at y = -12), crisp and always in front, and they
 * react to the face: the glasses ride the eyes and the brows, the moustache curls with the mouth and
 * moves when it talks, the monocle's cord swings when the head turns. Ported from the approved prototype
 * (not in this repository: `MOUSTACHE`, `LENS_SUN`, `LENS_ROUND`, `drawFaceAcc`, `faceTraits` and the
 * springs of `Avatar.step`), with the sunglasses hiding every eye shape but the brows and the cord's dots
 * a fixed number, evenly spaced.
 *
 * Everything here is data and pure functions: `faceTraits` reads a glyph, `FaceAccessoryMotion` springs
 * towards it, and `faceAccessoryParts` turns the result into parts (a matrix and its shapes), which the
 * web's face plane writes as SVG (facePlane.ts) and the C engine builds the same way (c/src/mc_accface.c,
 * its geometry from the generated header). No random numbers.
 */

/** The face accessories, in catalogue order: the three of the `eyes` slot, then the three of `face`. */
export const FACE_ACCESSORIES = ['gafas', 'gafasdesol', 'monoculo', 'manillar', 'morsa', 'bigotito'] as const;
export type FaceAccessoryId = (typeof FACE_ACCESSORIES)[number];
export type EyewearId = 'gafas' | 'gafasdesol' | 'monoculo';
export type MoustacheId = 'manillar' | 'morsa' | 'bigotito';

export function isFaceAccessory(id: AvatarAccessoryId | string): id is FaceAccessoryId {
  return (FACE_ACCESSORIES as readonly string[]).includes(id);
}

/** Where the mouth sits (face units): its own place, and lower under a moustache, to make room for it. */
export const MOUTH_Y_MOUSTACHE = 7;

// ── The drawings ───────────────────────────────────────────────────────────────────────────────

/** A moustache: one half (the right one, from the middle out), filled, mirrored for the other half.
 *  Drawn at MOUSTACHE_Y below the face's centre, scaled by MOUSTACHE_SCALE. */
export const MOUSTACHE_PATHS: Readonly<Record<MoustacheId, string>> = {
  manillar: 'M0,-3.6 C3.2,-5 7.4,-4.6 10.2,-2.9 C11.9,-1.9 13.2,-2.4 13.6,-3.8 C13.9,-4.9 13.2,-5.7 12.4,-5.6 C12.6,-7.3 14.6,-8 15.9,-6.8 C17.4,-5.3 16.8,-2.3 14.8,-0.4 C12.9,1.4 10.4,2 7.8,2.4 C4.8,2.9 2,2.6 0,1.6 Z',
  morsa: 'M0,-4.4 C5,-5 10.6,-4.2 13.6,-1.6 C15.4,0 15.6,2.8 14.3,4.8 Q12.9,2.9 11.3,4.6 Q9.9,2.5 8.3,4.2 Q6.9,2.3 5.3,3.8 Q3.7,1.9 2.1,3.4 Q1,2.3 0,2.8 Z',
  bigotito: 'M1.4,-0.9 C3,-3.1 7.4,-3.6 11.2,-3 C13.4,-2.7 15,-3.3 16.4,-5.2 C16.3,-2.4 14.2,-1.1 11.2,-1 C7.4,-0.9 3.8,0.5 1.4,0.9 Z',
};
export const MOUSTACHE_Y = 0.6;
export const MOUSTACHE_SCALE = 1.2;

/** The sunglasses' lens, about its centre (the eye's), filled and rimmed in the frame's colour. */
export const LENS_SUN_PATH =
  'M-15,-7.5 L15,-7.5 Q16.4,-7.5 15.7,-4.4 L13.6,3.6 Q12.3,8.6 6.8,8.6 L-6.8,8.6 Q-12.3,8.6 -13.6,3.6 L-15.7,-4.4 Q-16.4,-7.5 -15,-7.5 Z';
/** The two highlights across a sunglasses lens. */
export const SUN_SHINE_PATH = 'M7.5,-4.6 L1.5,6.5 M11.6,-4.6 L9,0.4';
/** The round lens (glasses and monocle): its radius. */
export const LENS_ROUND_R = 14.2;
/** A round lens's glare: an arc of this radius between these angles (deg, clockwise from +x, y down). */
export const GLARE = { r: 10.5, from: -75, to: -35 } as const;

/** One cubic Bézier through the glare's arc (the classic 4/3 tan(θ/4) handles: under 0.001 units off
 *  for 40°), so the web and the C engine draw the same curve from the same segments. */
export const GLARE_PATH = ((): string => {
  const { r, from, to } = GLARE;
  const a0 = (from * Math.PI) / 180, a1 = (to * Math.PI) / 180;
  const k = (4 / 3) * Math.tan((a1 - a0) / 4) * r;
  const p = (x: number) => Number(x.toFixed(4));
  const x0 = r * Math.cos(a0), y0 = r * Math.sin(a0), x3 = r * Math.cos(a1), y3 = r * Math.sin(a1);
  return `M${p(x0)},${p(y0)} C${p(x0 - k * Math.sin(a0))},${p(y0 + k * Math.cos(a0))} `
    + `${p(x3 + k * Math.sin(a1))},${p(y3 - k * Math.cos(a1))} ${p(x3)},${p(y3)}`;
})();

/** The stroke widths (face units). */
export const ACCESSORY_STROKES = {
  /** The round lenses' rims: the glasses', the monocle's; the sunglasses' (over their fill). */
  gafasRim: 2.7, monoculoRim: 2.6, sunRim: 1.6,
  glare: 1.7, shine: 2.4,
  /** The bridge and the temples. */
  gafasFrame: 2.6, sunFrame: 2.8,
} as const;

/** What a shape is painted with: the accessory's main colour, or white at one of these alphas (a round
 *  lens's tint, its glare, the sunglasses' highlights). */
export type AccessoryPaint = 'main' | 'lens' | 'glare' | 'shine';
export const ACCESSORY_PAINT_ALPHA: Readonly<Record<Exclude<AccessoryPaint, 'main'>, number>> = {
  lens: 0.13, glare: 0.55, shine: 0.34,
};

/**
 * The bridge and the temples of a pair, from the lenses' centres L and R (glasses units) and the bridge
 * reaction b: the bridge from (L.x + x, L.y + y + b·rise) through (0, L.y + arch + b·archRise) to
 * (R.x − x, R.y + y + b·rise); each temple from (∓x0, y0) to (∓x1, y1) off its lens. The prototype's
 * numbers.
 */
export interface FrameGeometry {
  x: number; y: number; rise: number; arch: number; archRise: number;
  x0: number; y0: number; x1: number; y1: number;
}
export const GLASSES_FRAMES: Readonly<Record<'gafas' | 'gafasdesol', FrameGeometry>> = {
  gafas: { x: 13.6, y: -3.5, rise: 0, arch: -8, archRise: 6, x0: 14, y0: -2, x1: 22.5, y1: -4.5 },
  gafasdesol: { x: 12, y: -6.2, rise: 2.5, arch: -7.6, archRise: 4, x0: 15.4, y0: -6, x1: 23, y1: -7.5 },
};

/**
 * The monocle's cord, in glasses units from the right lens's centre R and the swing w: a quadratic from
 * the rim at `rimDeg` through (R.x + ctlX + w·ctlSwing, R.y + ctlY) to (R.x + endX + w·endSwing,
 * R.y + endY − |w|·endLift), drawn as `dots` dots of radius `dotR` evenly spaced along it from the rim
 * (its length measured over `samples` chords), and a bead of radius `beadR` `beadDrop` below its end.
 */
export const MONOCLE_CORD = {
  rimDeg: 52, ctlX: 17, ctlY: 24, ctlSwing: 3, endX: 13, endY: 33, endSwing: 9, endLift: 2,
  dots: 7, dotR: 0.95, samples: 16, beadR: 2.1, beadDrop: 1.6,
} as const;

/** How far the glasses follow the eyes' look: a share of the eye's translate. */
export const GLASSES_LOOK = 0.3;

// ── What a face does to them ───────────────────────────────────────────────────────────────────

/** The eye and mouth characters that move the accessories (each list a string of characters, one per
 *  base character of a grapheme). */
export const FACE_TRAIT_EYES = {
  dazed: 'x+꩜▣', sleepy: '-u.~', big: 'O○⊙ʘ◉◔⚆°✦*', happy: 'ᵔ^˃˂ᵕ◡ᴗꈍ˘✧☆♡', low: 'ಠㆆ¬⩌Tㅠಥ',
} as const;
export const FACE_TRAIT_MOUTHS = { smile: 'ᴗ‿ᗜ▽ﻌ⩊₃', frown: '︵︿︹﹏ᯅ~', open: 'oᗝ.' } as const;
/** Brows: a grave accent (or ò) frowns the left eye's brow down, an acute (or ó) the right's; these
 *  whole eyes do the same, and the opposite (`up`). */
export const FACE_TRAIT_BROWS = { leftDown: '◣>', leftUp: 'ᗒ', rightDown: '◢<', rightUp: 'ᗕ' } as const;

/** What each trait does to the glasses (the first that holds, in this order: dazed, sleepy, big, happy,
 *  low): their drop (face units), scale, turn (rad) and shift; and each brow's tilt of its lens (rad). */
export const GLASSES_REACTION = {
  dazed: { dy: 2.2, rot: 0.17, dx: 2.4 },
  sleepy: { dy: 2.8 }, big: { dy: -2.6, s: 1.06 }, happy: { dy: -2.2 }, low: { dy: 1.4 },
  browTilt: 0.14,
} as const;
/** What the mouth does to the moustache: its curl (rad) for a smile, a frown or dazed eyes, and an open
 *  mouth's lift (face units, up) and narrowing; and while it talks (`mouth` MF's scaleY, 1 at rest): its
 *  drop, wiggle (rad) and narrowing per unit of (mouth − 1). */
export const MOUSTACHE_REACTION = {
  smileCurl: 0.2, frownCurl: -0.22, dazedCurl: -0.12, openLift: -1.2, openWide: 0.9,
  talkDrop: 2.4, talkWiggle: 0.16, talkNarrow: 0.06,
} as const;

export interface GlassesPose {
  /** The drop (face units, down), the scale, the turn (rad) and the shift (right). */
  dy: number; s: number; rot: number; dx: number;
  /** Each lens's tilt (rad), and the bridge's rise with the brows (−1 .. 1). */
  tl: number; tr: number; bridge: number;
}
export interface FaceTraits {
  glasses: GlassesPose;
  moustache: { curl: number; lift: number; wide: number };
}

export const NEUTRAL_GLASSES: Readonly<GlassesPose> = Object.freeze({ dy: 0, s: 1, rot: 0, dx: 0, tl: 0, tr: 0, bridge: 0 });
const NEUTRAL_TRAITS: FaceTraits = { glasses: { ...NEUTRAL_GLASSES }, moustache: { curl: 0, lift: 0, wide: 1 } };

const has = (list: string, grapheme: string): boolean => {
  const base = Array.from(grapheme)[0];
  return base !== undefined && Array.from(list).includes(base);
};
const GRAVE = '̀';
const ACUTE = '́';

function browOf(eye: string, left: boolean): number {
  const grave = eye.includes(GRAVE) || eye === 'ò', acute = eye.includes(ACUTE) || eye === 'ó';
  const b = FACE_TRAIT_BROWS, is = (list: string) => Array.from(list).includes(eye);
  if (left) return grave || is(b.leftDown) ? 1 : acute || is(b.leftUp) ? -1 : 0;
  return acute || is(b.rightDown) ? 1 : grave || is(b.rightUp) ? -1 : 0;
}

/** What a glyph's eyes and mouth do to the glasses and the moustache (the prototype's `faceTraits`);
 *  neutral for a glyph that is not three graphemes. */
export function faceTraits(glyph: string): FaceTraits {
  const parts = faceParts(glyph.normalize('NFC'));
  if (!parts) return { glasses: { ...NEUTRAL_TRAITS.glasses }, moustache: { ...NEUTRAL_TRAITS.moustache } };
  const { left, mouth, right } = parts;
  const any = (list: string) => has(list, left) || has(list, right);
  const e = FACE_TRAIT_EYES, g = GLASSES_REACTION, m = MOUSTACHE_REACTION;
  const bl = browOf(left, true), br = browOf(right, false), dazed = any(e.dazed);
  const big = any(e.big);
  const whole = (list: string) => Array.from(list).includes(mouth);
  const open = whole(FACE_TRAIT_MOUTHS.open);
  return {
    glasses: {
      dy: dazed ? g.dazed.dy : any(e.sleepy) ? g.sleepy.dy : big ? g.big.dy : any(e.happy) ? g.happy.dy : any(e.low) ? g.low.dy : 0,
      s: big ? g.big.s : 1, rot: dazed ? g.dazed.rot : 0, dx: dazed ? g.dazed.dx : 0,
      tl: bl * g.browTilt, tr: (0 - br) * g.browTilt, bridge: (bl + br) / 2,
    },
    moustache: {
      curl: whole(FACE_TRAIT_MOUTHS.smile) ? m.smileCurl : whole(FACE_TRAIT_MOUTHS.frown) ? m.frownCurl : dazed ? m.dazedCurl : 0,
      lift: open ? m.openLift : 0,
      wide: open ? m.openWide : 1,
    },
  };
}

// ── The springs ────────────────────────────────────────────────────────────────────────────────

/** A damped spring that overshoots a little: the reactions' (stiffness, damping), and the cord's. */
export const FACE_ACCESSORY_SPRING = { k: 240, c: 17 } as const;
export const CORD_SPRING = { k: 60, c: 4 } as const;
/** The spring's step: dt clamped to this (ms), in this many half steps. */
export const ACCESSORY_SPRING_MAX_DT = 50;
export const ACCESSORY_SPRING_SUBSTEPS = 2;
/** The cord's kick per unit of the face's turn speed (its rotY in MindFace's design degrees per ms: the
 *  drawn face's over HEAD_GAIN), and how far it swings at most. */
export const CORD_KICK = 18;
export const CORD_SWING_MAX = 1.2;

interface Spring { x: number; v: number }

/** One step of a spring towards `target`: semi-implicit Euler in ACCESSORY_SPRING_SUBSTEPS half steps. */
export function springStep(s: Spring, target: number, dt: number, k: number = FACE_ACCESSORY_SPRING.k, c: number = FACE_ACCESSORY_SPRING.c): number {
  const h = Math.min(dt, ACCESSORY_SPRING_MAX_DT) / 1000 / ACCESSORY_SPRING_SUBSTEPS;
  for (let i = 0; i < ACCESSORY_SPRING_SUBSTEPS; i++) {
    s.v += (k * (target - s.x) - c * s.v) * h;
    s.x += s.v * h;
  }
  return s.x;
}

/** Quiet mode (the C engine's mind_cubo_anim_set_quiet): a spring this close to its target, and this
 *  slow (units/s), lands on it, so the frames repeat. */
export const ACCESSORY_LAND = { x: 1e-4, v: 1e-3 } as const;
/** The cord lands sooner: it rings for seconds after each turn of the head, and at this swing its end
 *  moves by under 0.02 face units (MONOCLE_CORD.endSwing of it). */
export const CORD_LAND = { x: 2e-3, v: 2e-2 } as const;

function land(s: Spring, target: number, near: { x: number; v: number } = ACCESSORY_LAND): number {
  if (Math.abs(target - s.x) < near.x && Math.abs(s.v) < near.v) { s.x = target; s.v = 0; }
  return s.x;
}

/** One frame of the face accessories: the glasses' pose, the moustache's and the cord's swing. */
export interface FaceAccessoryPose {
  glasses: GlassesPose;
  /** Its drop (face units, down), its turn (rad, the curl and the talking wiggle) and its width. */
  moustache: { dy: number; angle: number; wide: number };
  sway: number;
}

/** The accessories' pose from the traits' and the mouth (MF's scaleY), with a swing. */
function poseOf(glasses: GlassesPose, curl: number, lift: number, wide: number, mouth: number, sway: number): FaceAccessoryPose {
  const m = MOUSTACHE_REACTION, talk = mouth - 1;
  return {
    glasses,
    moustache: { dy: lift - talk * m.talkDrop, angle: curl + talk * m.talkWiggle, wide: wide * (1 - talk * m.talkNarrow) },
    sway,
  };
}

/** At rest: the glyph's traits, reached, the mouth as drawn, the cord hanging still. */
export function restAccessoryPose(traits: FaceTraits): FaceAccessoryPose {
  return poseOf({ ...traits.glasses }, traits.moustache.curl, traits.moustache.lift, traits.moustache.wide, 1, 0);
}

const GLASSES_KEYS = ['dy', 's', 'rot', 'dx', 'tl', 'tr', 'bridge'] as const;

/** The springs of the face accessories (the prototype's `fx`): each reaction eases to the face's traits
 *  with a little overshoot, and the cord swings when the face turns. Step it only while one is worn. */
export class FaceAccessoryMotion {
  private glasses: Record<keyof GlassesPose, Spring> = FaceAccessoryMotion.neutralGlasses();
  private curl: Spring = { x: 0, v: 0 };
  private lift: Spring = { x: 0, v: 0 };
  private wide: Spring = { x: 1, v: 0 };
  private cord: Spring = { x: 0, v: 0 };
  private lastRotY: number | null = null;

  private static neutralGlasses(): Record<keyof GlassesPose, Spring> {
    return Object.fromEntries(GLASSES_KEYS.map((key) => [key, { x: NEUTRAL_GLASSES[key], v: 0 }])) as Record<keyof GlassesPose, Spring>;
  }

  /** One frame: `faceRotY` is the face plane's turn (deg, as drawn: the lagging copy of the head),
   *  `mouth` MF's scaleY (1 at rest). `quiet`: each spring lands on its target once within
   *  ACCESSORY_LAND (the web never asks for it; the C engine's quiet mode does). */
  step(traits: FaceTraits, dt: number, faceRotY: number, mouth: number, quiet = false): FaceAccessoryPose {
    const ease = (s: Spring, target: number): number => {
      springStep(s, target, dt);
      return quiet ? land(s, target) : s.x;
    };
    const glasses = {} as GlassesPose;
    for (const key of GLASSES_KEYS) glasses[key] = ease(this.glasses[key], traits.glasses[key]);
    const curl = ease(this.curl, traits.moustache.curl);
    const lift = ease(this.lift, traits.moustache.lift);
    const wide = ease(this.wide, traits.moustache.wide);
    const turn = this.lastRotY === null || !(dt > 0) ? 0 : (faceRotY - this.lastRotY) / HEAD_GAIN / dt;
    this.lastRotY = faceRotY;
    this.cord.v -= turn * CORD_KICK;
    springStep(this.cord, 0, dt, CORD_SPRING.k, CORD_SPRING.c);
    if (quiet) land(this.cord, 0, CORD_LAND);
    this.cord.x = Math.max(-CORD_SWING_MAX, Math.min(CORD_SWING_MAX, this.cord.x));
    return poseOf(glasses, curl, lift, wide, mouth, this.cord.x);
  }

  /** Back to neutral, the cord still (a new face, or nothing worn). */
  reset(): void {
    this.glasses = FaceAccessoryMotion.neutralGlasses();
    this.curl = { x: 0, v: 0 };
    this.lift = { x: 0, v: 0 };
    this.wide = { x: 1, v: 0 };
    this.cord = { x: 0, v: 0 };
    this.lastRotY = null;
  }
}

// ── The parts ──────────────────────────────────────────────────────────────────────────────────

/** A 2-D affine map as SVG's matrix(a, b, c, d, e, f): x' = a x + c y + e, y' = b x + d y + f. */
export type Affine = readonly [number, number, number, number, number, number];
export const IDENTITY_AFFINE: Affine = [1, 0, 0, 1, 0, 0];

export function affineMul(m: Affine, n: Affine): Affine {
  return [
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}
const translate = (x: number, y: number): Affine => [1, 0, 0, 1, x, y];
const scale = (x: number, y: number): Affine => [x, 0, 0, y, 0, 0];
const rotate = (rad: number): Affine => [Math.cos(rad), Math.sin(rad), -Math.sin(rad), Math.cos(rad), 0, 0];
export const applyAffine = (m: Affine, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** A shape of an accessory, and what it is painted with. */
export interface AccessoryShape {
  shape: Shape;
  paint: AccessoryPaint;
}
/** A part: its shapes, in part units, and the map to face units. */
export interface AccessoryPart {
  matrix: Affine;
  shapes: readonly AccessoryShape[];
}

/** Where the eyes look: each eye's translate (eye units, as the face plane draws it) and their drop. */
export interface EyeLook { lx: number; rx: number; ey: number }
export const NO_LOOK: Readonly<EyeLook> = Object.freeze({ lx: 0, rx: 0, ey: 0 });

const PAINT_ATTRS: Readonly<Record<AccessoryPaint, string>> = {
  main: 'currentColor', lens: '#ffffff', glare: '#ffffff', shine: '#ffffff',
};
const fillShape = (d: string, paint: AccessoryPaint): AccessoryShape =>
  ({ shape: { tag: 'path', attrs: { d, fill: PAINT_ATTRS[paint], ...alphaOf(paint, 'fill') } }, paint });
const strokeShape = (d: string, width: number, paint: AccessoryPaint): AccessoryShape => ({
  shape: {
    tag: 'path',
    attrs: {
      d, fill: 'none', stroke: PAINT_ATTRS[paint], 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
      ...alphaOf(paint, 'stroke'),
    },
  },
  paint,
});
const circleShape = (x: number, y: number, r: number, paint: AccessoryPaint, rim = 0): AccessoryShape => ({
  shape: {
    tag: 'circle',
    attrs: rim > 0
      ? { cx: x, cy: y, r, fill: 'none', stroke: PAINT_ATTRS[paint], 'stroke-width': rim, ...alphaOf(paint, 'stroke') }
      : { cx: x, cy: y, r, fill: PAINT_ATTRS[paint], ...alphaOf(paint, 'fill') },
  },
  paint,
});
function alphaOf(paint: AccessoryPaint, what: 'fill' | 'stroke'): Record<string, number> {
  return paint === 'main' ? {} : { [`${what}-opacity`]: ACCESSORY_PAINT_ALPHA[paint] };
}

const round = (v: number): number => Math.round(v * 1000) / 1000;
const pt = (x: number, y: number): string => `${round(x)},${round(y)}`;

/** The bridge and the temples of a pair, as one path (glasses units). */
export function framePath(id: 'gafas' | 'gafasdesol', L: readonly [number, number], R: readonly [number, number], bridge: number): string {
  const f = GLASSES_FRAMES[id];
  return `M${pt(L[0] + f.x, L[1] + f.y + bridge * f.rise)} Q${pt(0, L[1] + f.arch + bridge * f.archRise)} ${pt(R[0] - f.x, R[1] + f.y + bridge * f.rise)}`
    + ` M${pt(L[0] - f.x0, L[1] + f.y0)} L${pt(L[0] - f.x1, L[1] + f.y1)}`
    + ` M${pt(R[0] + f.x0, R[1] + f.y0)} L${pt(R[0] + f.x1, R[1] + f.y1)}`;
}

/** The monocle cord's dots and its bead's centre (glasses units), from the right lens's centre and the
 *  swing. The dots are evenly spaced by length along the curve, the first on the rim. */
export function cordPoints(R: readonly [number, number], sway: number): { dots: Array<[number, number]>; bead: [number, number] } {
  const c = MONOCLE_CORD, rim = (c.rimDeg * Math.PI) / 180;
  const p0: [number, number] = [R[0] + LENS_ROUND_R * Math.cos(rim), R[1] + LENS_ROUND_R * Math.sin(rim)];
  const p1: [number, number] = [R[0] + c.ctlX + sway * c.ctlSwing, R[1] + c.ctlY];
  const p2: [number, number] = [R[0] + c.endX + sway * c.endSwing, R[1] + c.endY - Math.abs(sway) * c.endLift];
  const at = (t: number): [number, number] => {
    const u = 1 - t;
    return [u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]];
  };
  const pts = Array.from({ length: c.samples + 1 }, (_, i) => at(i / c.samples));
  const lengths = [0];
  for (let i = 1; i <= c.samples; i++) {
    lengths.push(lengths[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  }
  const total = lengths[c.samples]!;
  const dots: Array<[number, number]> = [];
  let seg = 0;
  for (let j = 0; j < c.dots; j++) {
    const s = (total * j) / c.dots;
    while (seg < c.samples - 1 && lengths[seg + 1]! < s) seg++;
    const span = lengths[seg + 1]! - lengths[seg]!;
    const t = span > 0 ? (s - lengths[seg]!) / span : 0;
    const a = pts[seg]!, b = pts[seg + 1]!;
    dots.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return { dots, bead: [p2[0], p2[1] + c.beadDrop] };
}

const ROUND_LENS = (rim: number): AccessoryShape[] => [
  circleShape(0, 0, LENS_ROUND_R, 'lens'),
  circleShape(0, 0, LENS_ROUND_R, 'main', rim),
  strokeShape(GLARE_PATH, ACCESSORY_STROKES.glare, 'glare'),
];
const SUN_LENS: AccessoryShape[] = [
  {
    shape: {
      tag: 'path',
      attrs: { d: LENS_SUN_PATH, fill: 'currentColor', stroke: 'currentColor', 'stroke-width': ACCESSORY_STROKES.sunRim, 'stroke-linejoin': 'round' },
    },
    paint: 'main',
  },
  strokeShape(SUN_SHINE_PATH, ACCESSORY_STROKES.shine, 'shine'),
];

/** Where the lenses sit (face units): on the eyes, moved by GLASSES_LOOK of their look; both at the eyes'
 *  shared height, as the eyes look up and down together. */
export function lensCentres(look: EyeLook): { L: [number, number]; R: [number, number] } {
  const y = FACE_LAYOUT.eyeY + look.ey * GLASSES_LOOK;
  return { L: [-FACE_LAYOUT.eyeX + look.lx * GLASSES_LOOK, y], R: [FACE_LAYOUT.eyeX + look.rx * GLASSES_LOOK, y] };
}

/**
 * An accessory's parts in drawing order, in face units (before the face's own layout): a moustache's
 * two halves; a pair's left lens, right lens and frame; the monocle's lens and its cord. The moustache
 * hangs from the face's middle, scaled and curled by its pose; the glasses ride the eyes (GLASSES_LOOK of
 * their look) under the glasses' pose, each lens tilted by its brow.
 */
export function faceAccessoryParts(id: FaceAccessoryId, pose: FaceAccessoryPose, look: EyeLook = NO_LOOK): AccessoryPart[] {
  if (id === 'manillar' || id === 'morsa' || id === 'bigotito') {
    const m = pose.moustache;
    const base = affineMul(translate(0, MOUSTACHE_Y + m.dy), scale(m.wide * MOUSTACHE_SCALE, MOUSTACHE_SCALE));
    const shapes = [fillShape(MOUSTACHE_PATHS[id], 'main')];
    return [1, -1].map((side) => ({ matrix: affineMul(base, affineMul(scale(side, 1), rotate(-m.angle))), shapes }));
  }
  const g = pose.glasses;
  const G = affineMul(affineMul(translate(g.dx, g.dy), rotate(g.rot)), scale(g.s, g.s));
  const { L, R } = lensCentres(look);
  const lens = (at: readonly [number, number], tilt: number, shapes: readonly AccessoryShape[]): AccessoryPart =>
    ({ matrix: affineMul(G, affineMul(translate(at[0], at[1]), rotate(tilt))), shapes });
  if (id === 'monoculo') {
    const { dots, bead } = cordPoints(R, pose.sway);
    return [
      lens(R, g.tr, ROUND_LENS(ACCESSORY_STROKES.monoculoRim)),
      {
        matrix: G,
        shapes: [
          ...dots.map(([x, y]) => circleShape(round(x), round(y), MONOCLE_CORD.dotR, 'main')),
          circleShape(round(bead[0]), round(bead[1]), MONOCLE_CORD.beadR, 'main'),
        ],
      },
    ];
  }
  const sun = id === 'gafasdesol';
  const lensShapes = sun ? SUN_LENS : ROUND_LENS(ACCESSORY_STROKES.gafasRim);
  return [
    lens(L, g.tl, lensShapes),
    lens(R, g.tr, lensShapes),
    { matrix: G, shapes: [strokeShape(framePath(id, L, R, g.bridge), sun ? ACCESSORY_STROKES.sunFrame : ACCESSORY_STROKES.gafasFrame, 'main')] },
  ];
}

/** Whether an eye accessory hides the eyes (all but their brows): the sunglasses. */
export const hidesEyes = (eyes: FaceAccessoryId | null | undefined): boolean => eyes === 'gafasdesol';
