import { describe, expect, it } from 'vitest';
import { NEUTRAL_POSE, type FacePose } from '../src/core/faceMotion.js';
import { DRIFT_MAX_DEG, FRAME_MS, HEAD_ENVELOPE_DEG } from '../src/core/motionConstants.js';
import { seededRandom } from '../src/core/random.js';
import { FACE_DEPTH, mul, rotAxis } from '../src/cube/cubeGeometry.js';
import {
  BOX_UNITS_PER_MF_EM, CUBE_PERSPECTIVE, FACE_AT_REST, FACE_SPIN_DROP, FACE_SPIN_ROLL_DEG, HEAD_GAIN, HEAD_KNEE,
  HEAD_LIMIT_DEG, HEAD_REACH, LAG_SLOW_K, cssRotate3d, cubeBoxEm, cubeDesignPx, drawnHead, facePlaneOffset,
  facePlaneTransform, faceSpinPose, lagFactor, lagTimeConstant, sleepPose, softLimit,
} from '../src/cube/cubeRig.js';

/*
 * How MindFace's motion drives every avatar's head and painted face (cubeRig.ts), pure: the lag of
 * the face behind the head, the sleeping posture, the head factor and its soft reach, the face during
 * the loader's spin, the units, and the face plane's CSS. The renderer's use of them is in
 * avatarFace.test.ts.
 */

const pose = (patch: Partial<FacePose> = {}): FacePose => ({ ...NEUTRAL_POSE, ...patch });

describe('the face lags the head (≈130 ms slow, ≈30 ms fast)', () => {
  it('has a 130 ms time constant still and about 30 ms in a quick gesture, never under 18', () => {
    expect(lagTimeConstant(0)).toBeGreaterThan(125);
    expect(lagTimeConstant(0)).toBeLessThan(135);
    // A quick speech gesture: ~5° in 100 ms at its fastest, 0.05 deg/ms.
    expect(lagTimeConstant(0.05)).toBeGreaterThan(25);
    expect(lagTimeConstant(0.05)).toBeLessThan(35);
    expect(lagTimeConstant(10)).toBeGreaterThan(18);
    let last = Infinity;
    for (let v = 0; v <= 0.2; v += 0.005) {
      const tau = lagTimeConstant(v);
      expect(tau).toBeLessThanOrEqual(last + 1e-9);
      last = tau;
    }
  });

  it('closes 63% of a step in one time constant, at 60 and at 120 fps alike', () => {
    for (const step of [FRAME_MS, FRAME_MS / 2]) {
      let face = 0;
      const tau = lagTimeConstant(0);
      for (let t = 0; t < tau - 1e-9; t += step) face += (1 - face) * lagFactor(0, step);
      expect(face).toBeGreaterThan(0.6);
      expect(face).toBeLessThan(0.67);
    }
    expect(lagFactor(0, FRAME_MS)).toBeCloseTo(LAG_SLOW_K, 12);
  });
});

describe('sleeping', () => {
  it('sinks the head 5° forward, levels it, centres and closes the eyes', () => {
    const p = sleepPose(pose({ rotX: 3, rotY: 8, rotZ: 2, leftEyeX: 0.1, eyeScaleY: 1 }), 1, 1);
    expect(p).toMatchObject({ rotX: -5, rotY: 0, rotZ: 0, leftEyeX: 0 });
    expect(p.eyeScaleY).toBeCloseTo(0.1, 12);
    expect(sleepPose(pose({ rotY: 8 }), 0, 0).rotY).toBe(8);
  });
});

describe('the face during the loader\'s spin', () => {
  it('measured from the reference video: the eyes\' middle goes from -8.3 to -2.0 box units', () => {
    expect(FACE_SPIN_DROP).toBeCloseTo(8.3 - 2.0, 1);
    expect(Math.abs(faceSpinPose(0).drop) + Math.abs(faceSpinPose(0).rotY) + Math.abs(faceSpinPose(0).rotZ)).toBe(0);
    expect(faceSpinPose(0.25).drop).toBeCloseTo(FACE_SPIN_DROP / 2, 6);
    expect(Math.abs(faceSpinPose(1 / 3).rotZ)).toBeCloseTo(FACE_SPIN_ROLL_DEG, 6);
  });
});

describe('the head factor (design decision: the head turns 1.5× MindFace\'s angles)', () => {
  it('turns the head 1.5× MindFace\'s angles at the size\'s amplitude, in every state the motion is in', () => {
    expect(HEAD_GAIN).toBe(1.5);
    // While amplitude · 1.5 stays within the reach (the header's 0.6: 0.9) it is exactly 1.5× over
    // the whole envelope.
    for (const a of [0.6, HEAD_REACH / HEAD_GAIN]) {
      const head = drawnHead({ rotX: 12.45, rotY: -16.6, rotZ: 3 }, a);
      expect(head.rotX).toBeCloseTo(12.45 * a * 1.5, 12);
      expect(head.rotY).toBeCloseTo(-16.6 * a * 1.5, 12);
      expect(head.rotZ).toBeCloseTo(3 * a * 1.5, 12);
    }
    // In the call (1): a speech nod of 6° turns 9°, a lateral move of 8° turns 12°.
    expect(drawnHead({ rotX: 6, rotY: 8, rotZ: 1 }, 1)).toEqual({ rotX: 9, rotY: 12, rotZ: 1.5 });
  });

  it('eases the extremes into the reach the painted face can take, never past it', () => {
    for (const a of [0.75, 1]) {
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const raw = { rotX: t * (HEAD_ENVELOPE_DEG.x + DRIFT_MAX_DEG.x), rotY: -t * (HEAD_ENVELOPE_DEG.y + DRIFT_MAX_DEG.y), rotZ: t * HEAD_ENVELOPE_DEG.z };
        const head = drawnHead(raw, a);
        expect(Math.abs(head.rotX)).toBeLessThanOrEqual(HEAD_LIMIT_DEG.x + 1e-12);
        expect(Math.abs(head.rotY)).toBeLessThanOrEqual(HEAD_LIMIT_DEG.y + 1e-12);
        expect(Math.abs(head.rotZ)).toBeLessThanOrEqual(HEAD_LIMIT_DEG.z + 1e-12);
      }
    }
    expect(HEAD_LIMIT_DEG.x).toBeCloseTo((HEAD_ENVELOPE_DEG.x + DRIFT_MAX_DEG.x) * HEAD_REACH, 12);
    expect(HEAD_LIMIT_DEG.z).toBeCloseTo(HEAD_ENVELOPE_DEG.z * HEAD_REACH, 12);
  });

  it('softLimit: the identity up to the knee, then smooth, monotone and bounded by the limit', () => {
    const L = 10;
    expect(softLimit(0, L)).toBe(0);
    expect(softLimit(HEAD_KNEE * L, L)).toBeCloseTo(HEAD_KNEE * L, 12);
    expect(softLimit(-3, L)).toBe(-3);
    let prev = -Infinity;
    for (let x = -50; x <= 50; x += 0.05) {
      const y = softLimit(x, L);
      expect(y).toBeGreaterThanOrEqual(prev);
      expect(Math.abs(y)).toBeLessThan(L);
      // 1-Lipschitz: it never turns faster than the motion asks (the lag and the blur hold).
      expect(Math.abs(softLimit(x + 1e-4, L) - y)).toBeLessThanOrEqual(1e-4 + 1e-12);
      prev = y;
    }
    // C1 at the knee: the slope is 1 on both sides.
    const k = HEAD_KNEE * L;
    expect((softLimit(k + 1e-6, L) - softLimit(k, L)) / 1e-6).toBeCloseTo(1, 4);
    expect(softLimit(Infinity, L)).toBe(L);
    expect(softLimit(5, 0)).toBe(0);
  });
});

describe('scale', () => {
  it('measures one MindFace em in CSS px from the box (the motion floors)', () => {
    expect(cubeBoxEm('md')).toBeCloseTo(1.76);
    expect(cubeDesignPx('md', 20)).toBeCloseTo(20 * 1.76 * BOX_UNITS_PER_MF_EM / 100);
    // One MF em is 39.95 face units, 27.69 box units; MindFace's perspective 86.5 box units.
    expect(BOX_UNITS_PER_MF_EM).toBeCloseTo(27.69, 2);
    expect(CUBE_PERSPECTIVE).toBeCloseTo(86.53, 1);
  });
});

describe('motion v2: the CSS of the face plane\'s wobble (cubeRig)', () => {
  /** CSS rotate3d(x, y, z, θ) as a matrix in the screen's y-down frame (the CSS Transforms formula). */
  const cssMatrix = (x: number, y: number, z: number, deg: number) => {
    const n = Math.hypot(x, y, z), [ux, uy, uz] = [x / n, y / n, z / n];
    return rotAxis([ux, uy, uz], (deg * Math.PI) / 180);
  };
  const F = [[1, 0, 0], [0, -1, 0], [0, 0, 1]] as const;

  it('rotate3d(-x, y, -z, θ) is the cube\'s y-up turn about (x, y, z) seen in the y-down screen', () => {
    const random = seededRandom(9);
    for (let i = 0; i < 40; i++) {
      const z = 2 * random() - 1, phi = 2 * Math.PI * random(), ring = Math.sqrt(1 - z * z);
      const axis = [ring * Math.cos(phi), ring * Math.sin(phi), z] as const;
      const angle = (random() - 0.5) * 0.6;
      const [, ax, ay, az, deg] = /^rotate3d\((-?[\d.]+), (-?[\d.]+), (-?[\d.]+), (-?[\d.]+)deg\)$/.exec(cssRotate3d({ axis: [...axis], angle }))!.map(Number);
      const screen = cssMatrix(ax!, ay!, az!, deg!);
      // F · R(axis, angle) · F: the y-up rotation conjugated into the y-down frame.
      const flip = F.map((r) => [...r]) as unknown as Parameters<typeof mul>[0];
      const want = mul(mul(flip, rotAxis([...axis], angle)), flip);
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) expect(screen[r]![c]!).toBeCloseTo(want[r]![c]!, 4);
    }
    // A pure turn about x: rotateX the other way (the y flip reverses it), as the head's rotateX is.
    expect(cssRotate3d({ axis: [1, 0, 0], angle: 0.1 })).toBe('rotate3d(-1, 0, 0, 5.73deg)');
  });

  it('the face plane takes the wobble after the perspective, and its offset rides it round the cube', () => {
    const face = { rotX: 0, rotY: 0, rotZ: 0 };
    expect(facePlaneTransform(face)).not.toMatch(/rotate3d/);
    const turn = { axis: [0, 1, 0] as [number, number, number], angle: 0.2 };
    expect(facePlaneTransform(face, FACE_AT_REST, turn)).toMatch(/perspective\([\d.]+cqw\) rotate3d\(0, 1, 0, 11\.459deg\) rotateX/);
    // A turn about the vertical carries the face's centre sideways by FACE_DEPTH · sin(angle).
    const [fx, fy] = facePlaneOffset(face, turn);
    expect(fx).toBeCloseTo(FACE_DEPTH * Math.sin(0.2), 9);
    expect(fy).toBeCloseTo(0, 9);
  });

  it('an avatar\'s face layout scales the plane last and drops it, and its depth carries it with the head', () => {
    const place = { depth: 30, drop: 4, scale: 0.8 };
    expect(facePlaneTransform({ rotX: 0, rotY: 0, rotZ: 0 }, FACE_AT_REST, undefined, place)).toMatch(/^translate\(-50%, -50%\) translate\(0cqw, 4cqw\) .* scale\(0\.8\)$/);
    // The cube's layout (scale 1, no drop) is the plane's own: at rest no depth shows.
    expect(facePlaneTransform({ rotX: 0, rotY: 0, rotZ: 0 }, FACE_AT_REST, undefined, { depth: 28, drop: 0, scale: 1 }))
      .toBe(facePlaneTransform({ rotX: 0, rotY: 0, rotZ: 0 }));
    const [fx] = facePlaneOffset({ rotX: 0, rotY: 20, rotZ: 0 }, undefined, place.depth);
    expect(fx).toBeCloseTo(30 * Math.sin((20 * Math.PI) / 180), 9);
  });
});
