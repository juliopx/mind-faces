import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_EXPRESSIONS, faceParts } from '../src/catalogue/index.js';
import { AVATAR_ACCESSORY_TABLE, accessorySlot } from '../src/core/avatarAccessories.js';
import {
  ACCESSORY_PAINT_ALPHA, CORD_SWING_MAX, FACE_ACCESSORIES, FaceAccessoryMotion, GLARE, GLARE_PATH,
  LENS_ROUND_R, MONOCLE_CORD, MOUSTACHE_Y, MOUSTACHE_SCALE, NEUTRAL_GLASSES, NO_LOOK, affineMul, applyAffine,
  cordPoints, faceAccessoryParts, faceTraits, framePath, hidesEyes, isFaceAccessory, restAccessoryPose,
  springStep, type FaceAccessoryPose,
} from '../src/cube/accessoryFace.js';
import { eyeDrawing, faceDrawing, samplePath } from '../src/cube/index.js';

/*
 * The face accessories (cube/accessoryFace.ts): what each face does to them, the springs that ease
 * them there, and the parts they are drawn with. The C engine builds the same parts (mc_accface.c) and
 * the parity table (ts/c/parity.ts) holds both halves to the same springs and geometry.
 */

const rest = (glyph: string): FaceAccessoryPose => restAccessoryPose(faceTraits(glyph));

describe('the face accessories', () => {
  it('are the catalogue\'s eyes and face slots, in its order', () => {
    expect(FACE_ACCESSORIES).toEqual(['gafas', 'gafasdesol', 'monoculo', 'manillar', 'morsa', 'bigotito']);
    for (const id of FACE_ACCESSORIES) {
      expect(['eyes', 'face']).toContain(accessorySlot(id));
      expect(['eyewear', 'moustache']).toContain(AVATAR_ACCESSORY_TABLE[id].kind);
    }
    expect(isFaceAccessory('gafas')).toBe(true);
    expect(isFaceAccessory('copa')).toBe(false);
    expect(hidesEyes('gafasdesol')).toBe(true);
    expect(hidesEyes('gafas')).toBe(false);
    expect(hidesEyes(null)).toBe(false);
  });
});

describe('faceTraits', () => {
  it('leaves a calm face and a glyph that is not three graphemes neutral', () => {
    for (const glyph of ['•ᴗ•'.replace('ᴗ', '_'), 'hola', '']) {
      const t = faceTraits(glyph);
      expect(t.glasses).toEqual(NEUTRAL_GLASSES);
      expect(t.moustache).toEqual({ curl: 0, lift: 0, wide: 1 });
    }
  });

  it('lifts the glasses for happy and big eyes, drops them for sleepy and low ones, knocks them askew', () => {
    expect(faceTraits('ᵔᗜᵔ').glasses.dy).toBe(-2.2);
    expect(faceTraits('O_O').glasses).toMatchObject({ dy: -2.6, s: 1.06 });
    expect(faceTraits('-.-').glasses.dy).toBe(2.8);
    expect(faceTraits('ಠ_ಠ').glasses.dy).toBe(1.4);
    expect(faceTraits('x_x').glasses).toMatchObject({ dy: 2.2, rot: 0.17, dx: 2.4 });
  });

  it('tilts each lens with its brow and lifts the bridge', () => {
    const angry = faceTraits('•̀ᴗ•́').glasses;
    expect(angry.tl).toBeCloseTo(0.14);
    expect(angry.tr).toBeCloseTo(-0.14);
    expect(angry.bridge).toBe(1);
    const sad = faceTraits('ᗒ_ᗕ').glasses;
    expect(sad.tl).toBeCloseTo(-0.14);
    expect(sad.bridge).toBe(-1);
    expect(faceTraits('◣_◢').glasses.bridge).toBe(1);
    expect(faceTraits('ò_ó').glasses.bridge).toBe(1);
  });

  it('curls the moustache with the mouth, lifts and narrows it for an open one', () => {
    expect(faceTraits('•ᴗ•').moustache.curl).toBe(0.2);
    expect(faceTraits('•︵•').moustache.curl).toBe(-0.22);
    expect(faceTraits('x_x').moustache.curl).toBe(-0.12);
    expect(faceTraits('•o•').moustache).toEqual({ curl: 0, lift: -1.2, wide: 0.9 });
  });

  it('reads every default expression without throwing, with finite values', () => {
    for (const { glyph } of DEFAULT_EXPRESSIONS) {
      const t = faceTraits(glyph);
      for (const v of [...Object.values(t.glasses), ...Object.values(t.moustache)]) expect(Number.isFinite(v)).toBe(true);
    }
  });
});

describe('the springs', () => {
  it('ease to the target with a little overshoot and settle', () => {
    const s = { x: 0, v: 0 };
    let peak = 0;
    for (let i = 0; i < 200; i++) peak = Math.max(peak, springStep(s, 1, 16));
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThan(1.15);
    expect(s.x).toBeCloseTo(1, 4);
  });

  it('clamp a long frame to 50 ms', () => {
    const a = { x: 0, v: 0 }, b = { x: 0, v: 0 };
    springStep(a, 1, 50);
    springStep(b, 1, 500);
    expect(b).toEqual(a);
  });

  it('settle at the face\'s traits, and the moustache follows the talking mouth', () => {
    const motion = new FaceAccessoryMotion();
    const traits = faceTraits('x_x');
    let pose = motion.step(traits, 16, 0, 1);
    for (let i = 0; i < 300; i++) pose = motion.step(traits, 16, 0, 1);
    expect(pose.glasses.dy).toBeCloseTo(2.2, 4);
    expect(pose.glasses.rot).toBeCloseTo(0.17, 4);
    expect(pose.moustache.angle).toBeCloseTo(-0.12, 4);
    const open = motion.step(traits, 16, 0, 1.5);
    expect(open.moustache.dy).toBeCloseTo(-0.5 * 2.4, 3);
    expect(open.moustache.wide).toBeCloseTo(1 - 0.5 * 0.06, 3);
  });

  it('swing the cord when the face turns, within its reach, and back to still', () => {
    const motion = new FaceAccessoryMotion();
    const traits = faceTraits('•ᴗ•');
    let most = 0;
    for (let i = 0; i < 40; i++) most = Math.max(most, Math.abs(motion.step(traits, 16, i * 1.5, 1).sway));
    expect(most).toBeGreaterThan(0.2);
    expect(most).toBeLessThanOrEqual(CORD_SWING_MAX);
    let pose = motion.step(traits, 16, 60, 1);
    for (let i = 0; i < 600; i++) pose = motion.step(traits, 16, 60, 1);
    expect(Math.abs(pose.sway)).toBeLessThan(1e-3);
    motion.reset();
    expect(motion.step(faceTraits('•_•'), 16, 0, 1).glasses).toEqual(NEUTRAL_GLASSES);
  });

  it('land exactly in quiet mode (the C engine\'s), and only creep without it', () => {
    const traits = faceTraits('ᵔᗜᵔ');
    const quiet = new FaceAccessoryMotion(), web = new FaceAccessoryMotion();
    let q = quiet.step(traits, 16, 0, 1, true), w = web.step(traits, 16, 0, 1);
    for (let i = 0; i < 400; i++) { q = quiet.step(traits, 16, 0, 1, true); w = web.step(traits, 16, 0, 1); }
    expect(q.glasses.dy).toBe(traits.glasses.dy);
    expect(q.moustache.angle).toBe(traits.moustache.curl);
    expect(q.sway).toBe(0);
    expect(w.glasses.dy).not.toBe(traits.glasses.dy);
    expect(w.glasses.dy).toBeCloseTo(traits.glasses.dy, 6);
  });

  it('draw no random numbers', () => {
    const random = vi.spyOn(Math, 'random');
    const motion = new FaceAccessoryMotion();
    for (let i = 0; i < 20; i++) {
      const pose = motion.step(faceTraits('ᵔᗜᵔ'), 16, i, 1.2);
      for (const id of FACE_ACCESSORIES) faceAccessoryParts(id, pose, { lx: 1, rx: 1, ey: 0.5 });
    }
    expect(random).not.toHaveBeenCalled();
    random.mockRestore();
  });
});

describe('the parts', () => {
  const calm = rest('•_•');

  it('a moustache: two mirrored halves under the nose, filled in the main colour', () => {
    const parts = faceAccessoryParts('manillar', calm);
    expect(parts).toHaveLength(2);
    const [right, left] = parts;
    expect(right!.matrix).toEqual([MOUSTACHE_SCALE, 0, 0, MOUSTACHE_SCALE, 0, MOUSTACHE_Y]);
    expect(left!.matrix[0]).toBeCloseTo(-MOUSTACHE_SCALE);
    expect(right!.shapes).toHaveLength(1);
    expect(right!.shapes[0]!.paint).toBe('main');
    expect(right!.shapes[0]!.shape.attrs.fill).toBe('currentColor');
  });

  it('round glasses: two lenses over the eyes, each tinted, rimmed and glared, then the frame', () => {
    const parts = faceAccessoryParts('gafas', calm);
    expect(parts).toHaveLength(3);
    expect(applyAffine(parts[0]!.matrix, 0, 0)).toEqual([-24, -12]);
    expect(applyAffine(parts[1]!.matrix, 0, 0)).toEqual([24, -12]);
    expect(parts[0]!.shapes.map((s) => s.paint)).toEqual(['lens', 'main', 'glare']);
    expect(parts[0]!.shapes[0]!.shape.attrs['fill-opacity']).toBe(ACCESSORY_PAINT_ALPHA.lens);
    expect(parts[2]!.shapes[0]!.shape.attrs.d).toBe(framePath('gafas', [-24, -12], [24, -12], 0));
  });

  it('the glasses ride the eyes and their reaction', () => {
    const happy = rest('ᵔᗜᵔ');
    const parts = faceAccessoryParts('gafas', happy, { lx: 10, rx: -10, ey: 5 });
    const [x, y] = applyAffine(parts[0]!.matrix, 0, 0);
    expect(x).toBeCloseTo(-24 + 3);
    expect(y).toBeCloseTo(-12 + 1.5 - 2.2);
  });

  it('sunglasses: a filled lens with its highlights per eye, then the frame', () => {
    const parts = faceAccessoryParts('gafasdesol', calm);
    expect(parts.map((p) => p.shapes.map((s) => s.paint))).toEqual([['main', 'shine'], ['main', 'shine'], ['main']]);
  });

  it('a monocle: one lens on the right eye and its cord of evenly spaced dots and a bead', () => {
    const parts = faceAccessoryParts('monoculo', calm);
    expect(parts).toHaveLength(2);
    expect(applyAffine(parts[0]!.matrix, 0, 0)).toEqual([24, -12]);
    expect(parts[1]!.shapes).toHaveLength(MONOCLE_CORD.dots + 1);
    const { dots, bead } = cordPoints([24, -12], 0);
    const rim = (MONOCLE_CORD.rimDeg * Math.PI) / 180;
    expect(dots[0]![0]).toBeCloseTo(24 + LENS_ROUND_R * Math.cos(rim));
    const gaps = dots.slice(1).map((d, i) => Math.hypot(d[0] - dots[i]![0], d[1] - dots[i]![1]));
    for (const gap of gaps) expect(gap).toBeCloseTo(gaps[0]!, 1);
    expect(gaps[0]).toBeGreaterThan(2.5);
    expect(gaps[0]).toBeLessThan(4);
    expect(bead).toEqual([24 + MONOCLE_CORD.endX, -12 + MONOCLE_CORD.endY + MONOCLE_CORD.beadDrop]);
    const swung = cordPoints([24, -12], 1);
    expect(swung.bead[0]).toBeGreaterThan(bead[0]);
  });

  it('the glare is the arc it stands for', () => {
    for (const [x, y] of samplePath(GLARE_PATH, 16)) {
      expect(Math.hypot(x, y)).toBeCloseTo(GLARE.r, 2);
    }
  });

  it('composes matrices as SVG does', () => {
    expect(affineMul([1, 0, 0, 1, 5, 6], [2, 0, 0, 3, 1, 1])).toEqual([2, 0, 0, 3, 6, 7]);
  });
});

describe('the brows', () => {
  it('are tagged on the accented eyes only, so the sunglasses keep them', () => {
    for (const eye of ['•̀', '•́', 'ò', 'ó']) {
      const shapes = eyeDrawing(eye)!.shapes;
      expect(shapes.filter((s) => s.brow)).toHaveLength(1);
      expect(shapes.filter((s) => !s.brow).length).toBeGreaterThan(0);
    }
    for (const { glyph } of DEFAULT_EXPRESSIONS) {
      const parts = faceParts(glyph.normalize('NFC'))!;
      for (const eye of [parts.left, parts.right]) {
        if (/[̀́òó]/.test(eye)) continue;
        expect(eyeDrawing(eye)!.shapes.some((s) => s.brow), `${glyph} ${eye}`).toBe(false);
      }
    }
    const drawing = faceDrawing('•̀ᴗ•́');
    expect(drawing.kind).toBe('parts');
  });
});

describe('no look', () => {
  it('is centred', () => expect(NO_LOOK).toEqual({ lx: 0, rx: 0, ey: 0 }));
});
