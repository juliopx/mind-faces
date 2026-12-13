import { describe, expect, it } from 'vitest';
import {
  AMPLITUDE_ANCHORS, PARTS_WIDTH_EM, POSE_GRID, POSE_GRID_MARGIN_EM, amplitudeAt, contentRect,
  envelopePoses, extremeBounds, fitAmplitude, fits, motionFloors, motionScale, pivotOf, projectPoint,
  projectedBounds, type HeadPose, type Rect,
} from '../src/core/faceGeometry.js';
import {
  BREATH_MAX_EM, DRIFT_MAX_DEG, EYE_DIVERGENCE, FRAME_MS, HEAD_AROUND_DEG, HEAD_ENVELOPE_DEG, MF_PIVOT,
  MOUTH_MAX_OPEN, MOUTH_OPEN, SACCADE_RANGE_EM, SIZE_CALIBRATION, type FaceSize,
} from '../src/core/motionConstants.js';
import {
  EYES, EYE_EXTENT, FACE_LAYOUT, MOUTHS, MOUTH_EXTENT, eyeDrawing, type Shape,
} from '../src/cube/cubeDrawings.js';
import {
  MOUTH_OPEN_DEPTH, cubeMouthShapes, mouthAperture, mouthFrame, prepareMouth, samplePath,
} from '../src/cube/cubeMouth.js';
import { MD_STROKE_SCALE } from '../src/cube/facePlane.js';
import { CubeRoll, CubeSpin } from '../src/cube/cubeRoll.js';
import { seededRandom } from '../src/core/random.js';
import {
  CUBE_CORNER_RADIUS, CUBE_HALF, CUBE_SPIN_PERIOD_MS, FACE_WIDTH, REST, convexHull, cubeHull, headMatrix,
  apply, mul, roundedCorners, rotAxis, spinMatrix, stretchScale, type Point, type Vec3,
} from '../src/cube/cubeGeometry.js';
import {
  FACE_WOBBLE_SHARE, SPIN_STRETCH, TURN_JIGGLE, TURN_JIGGLE_DECAY, TURN_JIGGLE_WAVES, TURN_WOBBLE_HARMONIC, TURN_WOBBLE_RAD,
} from '../src/core/motionConstants.js';
import {
  BOX_UNITS_PER_MF_EM, CUBE_PERSPECTIVE, CUBE_ROOM_Y_EM, EYE_UNITS_PER_MF_EM, HEAD_GAIN, HEAD_REACH,
  cubeBoxEm, drawnHead, facePlaneOffset, headReach, headSpeed, lagFactor,
} from '../src/cube/cubeRig.js';

/*
 * Containment (design decision): at every size, the face's projected bounds under the extreme
 * rotation, gesture, breath and drift stay inside its fixed box. The projection is the same
 * transform list the loop writes (faceGeometry.ts derives it), so these are proofs about the
 * rendered face, not about a model of it; test/faceCss.test.ts pins the CSS to the same numbers.
 */

const SIZES = Object.keys(SIZE_CALIBRATION) as FaceSize[];
const rest: HeadPose = { rotX: 0, rotY: 0, rotZ: 0, breathEm: 0 };
const close = (a: number, b: number, eps = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe('projectPoint: the head transform, against cases with a known answer', () => {
  it('is the identity at rest at every size: the face never jumps between the loop and no transform', () => {
    for (const size of SIZES) {
      const pivot = pivotOf(SIZE_CALIBRATION[size]);
      for (const [x, y] of [[0, 0], [1.867, 0], [0.3, 0.9], [1.867, 1]] as const) {
        const [px, py] = projectPoint(x, y, 1.867, rest, pivot);
        close(px, x); close(py, y);
      }
    }
  });

  it('turns about the pivot in the plane for rotateZ alone (a 2D rotation about (W/2, pivotY))', () => {
    const pivot = { y: 0.62, depthEm: 0.4, perspectiveEm: 3.125 };
    const W = 2; const theta = 30;
    const [px, py] = projectPoint(2, 0.62, W, { ...rest, rotZ: theta }, pivot);
    // (1, 0) from the pivot rotated by 30°: (cos, sin).
    close(px, 1 + Math.cos(Math.PI / 6)); close(py, 0.62 + Math.sin(Math.PI / 6));
  });

  it('foreshortens a turn by cos without depth or perspective (orthographic limit)', () => {
    const pivot = { y: 0.5, depthEm: 0, perspectiveEm: 1e12 };
    const [px] = projectPoint(2, 0.5, 2, { ...rest, rotY: 60 }, pivot);
    close(px, 1 + Math.cos(Math.PI / 3), 1e-9);
  });

  it('moves the face along an arc when the pivot is behind it: a turn shifts the centre by D·sin', () => {
    const pivot = { y: 0.62, depthEm: 0.4, perspectiveEm: 1e12 };
    const [px] = projectPoint(1, 0.62, 2, { ...rest, rotY: 10 }, pivot);
    close(Math.abs(px - 1), 0.4 * Math.sin(10 * Math.PI / 180), 1e-9);
  });

  it('magnifies a point the turn brings forward by P/(P - z)', () => {
    // rotY 90° with no depth brings the right edge (x = +1 from the pivot) to z = ±1; with P = 4 a
    // point at z = +1 is seen at 4/3 of its distance (here its x is 0, so test y instead).
    const pivot = { y: 0, depthEm: 0, perspectiveEm: 4 };
    const [, py] = projectPoint(2, 1, 2, { ...rest, rotX: 0, rotY: 90 }, pivot);
    const z = Math.sin(Math.PI / 2); // |z| = 1, its sign depends on the axis convention
    expect([1 / (1 - z / 4), 1 / (1 + z / 4)].some((want) => Math.abs(py - want) < 1e-9)).toBe(true);
  });

  it('adds the breath after the turn (translateY outermost)', () => {
    const pivot = pivotOf(SIZE_CALIBRATION.lg);
    const [, a] = projectPoint(0.5, 0.2, 2, { ...rest, rotX: 7, breathEm: 0 }, pivot);
    const [, b] = projectPoint(0.5, 0.2, 2, { ...rest, rotX: 7, breathEm: 0.05 }, pivot);
    close(b - a, 0.05);
  });

  it('refuses a pose that would put the glyph behind the perspective eye', () => {
    // A 89° turn brings one edge 1em forward, past an eye 0.5em away (whichever edge the sign picks).
    const pivot = { y: 0.5, depthEm: 0, perspectiveEm: 0.5 };
    expect(() => { for (const x of [0, 2]) projectPoint(x, 0.5, 2, { ...rest, rotY: 89 }, pivot); }).toThrow(RangeError);
  });
});

describe('the pivot: below the centre, behind the plane, never MF\'s', () => {
  it.each(SIZES)('%s: 60-65% down, 0.25-0.45em deep, em-based', (size) => {
    const cal = SIZE_CALIBRATION[size];
    expect(cal.pivotY).toBeGreaterThanOrEqual(0.6);
    expect(cal.pivotY).toBeLessThanOrEqual(0.65);
    expect(cal.pivotDepthEm).toBeGreaterThanOrEqual(0.25);
    expect(cal.pivotDepthEm).toBeLessThanOrEqual(0.45);
    expect(cal.pivotY).not.toBe(MF_PIVOT.y);
  });

  it('deepens with the size (a calmer arc where the room is tight)', () => {
    expect(SIZE_CALIBRATION.md.pivotDepthEm).toBeLessThan(SIZE_CALIBRATION.lg.pivotDepthEm);
    expect(SIZE_CALIBRATION.lg.pivotDepthEm).toBeLessThan(SIZE_CALIBRATION.xl.pivotDepthEm);
  });
});

describe('containment at every size', () => {
  it('bounds every reachable pose: a 41 × 41 × 11 sweep with the breath never exceeds extremeBounds', () => {
    const lin = (count: number) => Array.from({ length: count }, (_, i) => -1 + (2 * i) / (count - 1));
    let worstMiss = 0;
    for (const size of SIZES) {
      const cal = SIZE_CALIBRATION[size];
      const a = amplitudeAt(cal.fontPx);
      for (const layout of ['parts', 'plain'] as const) {
        for (const W of layout === 'parts' ? [PARTS_WIDTH_EM, 2.4] : [1.2, PARTS_WIDTH_EM, 4.2, 9.6]) {
          const edge = extremeBounds(W, layout, a, pivotOf(cal));
          const content = contentRect(W, layout, a);
          const grid: Rect = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
          for (const fx of lin(41)) for (const fy of lin(41)) for (const fz of lin(11)) for (const fb of [-1, 1]) {
            const pose = {
              rotX: fx * (HEAD_ENVELOPE_DEG.x + DRIFT_MAX_DEG.x) * a,
              rotY: fy * (HEAD_ENVELOPE_DEG.y + DRIFT_MAX_DEG.y) * a,
              rotZ: fz * HEAD_ENVELOPE_DEG.z * a,
              breathEm: fb * BREATH_MAX_EM * a,
            };
            const b = projectedBounds(content, W, pose, pivotOf(cal));
            grid.minX = Math.min(grid.minX, b.minX); grid.maxX = Math.max(grid.maxX, b.maxX);
            grid.minY = Math.min(grid.minY, b.minY); grid.maxY = Math.max(grid.maxY, b.maxY);
          }
          expect(grid.minX).toBeGreaterThanOrEqual(edge.minX);
          expect(grid.maxX).toBeLessThanOrEqual(edge.maxX);
          expect(grid.minY).toBeGreaterThanOrEqual(edge.minY);
          expect(grid.maxY).toBeLessThanOrEqual(edge.maxY);
          // How much the margin had to cover (the coarse grid's own miss), for the margin's claim.
          const m = POSE_GRID_MARGIN_EM;
          worstMiss = Math.max(worstMiss, grid.maxX - (edge.maxX - m), (edge.minX + m) - grid.minX,
            grid.maxY - (edge.maxY - m), (edge.minY + m) - grid.minY);
        }
      }
    }
    expect(worstMiss).toBeLessThanOrEqual(POSE_GRID_MARGIN_EM / 3);
  });

  it('the widest pose is not a corner of the envelope (why the bounds take a grid, not the corners)', () => {
    const cal = SIZE_CALIBRATION.xl;
    const content = contentRect(PARTS_WIDTH_EM, 'parts', 1);
    const corners = envelopePoses(1, { x: 2, y: 2, z: 2 });
    const cornerMax = Math.max(...corners.map((pose) => projectedBounds(content, PARTS_WIDTH_EM, pose, pivotOf(cal)).maxX));
    const level = Math.max(...envelopePoses(1, POSE_GRID).filter((pose) => pose.rotY === 0)
      .map((pose) => projectedBounds(content, PARTS_WIDTH_EM, pose, pivotOf(cal)).maxX));
    expect(level).toBeGreaterThan(cornerMax);
  });

  it.each([
    ['header, desktop and phone (md, 20px at every width)', 'md', 20],
    ['loader and AuthFace (lg, 32px)', 'lg', 32],
    ['call face, smallest (xl, 64px)', 'xl', 64],
    ['call face, largest (xl, 144px)', 'xl', 144],
  ] as const)('%s: the typical eye-mouth-eye face fits its room at the full amplitude for its size', (_label, size, fontPx) => {
    const cal = SIZE_CALIBRATION[size];
    const a = motionScale(fontPx).amplitude;
    for (const width of [PARTS_WIDTH_EM, 1.9]) {
      expect(fits(width, 'parts', a, cal), `${size} ${fontPx}px width ${width}`).toBe(true);
      expect(fitAmplitude(width, 'parts', cal)).toBeGreaterThanOrEqual(a - 1e-3);
    }
  });

  it.each(SIZES)('%s: any glyph, any width, any font size: the rig\'s clamp keeps it inside', (size) => {
    const cal = SIZE_CALIBRATION[size];
    for (const fontPx of [12, 20, 24, 28, 32, 48, 64, 96, 144, 200]) {
      for (const layout of ['parts', 'plain'] as const) {
        for (const width of [0.6, 1.2, 1.867, 2.4, 3.6, 6, 9.6]) {
          const amplitude = Math.min(motionScale(fontPx).amplitude, fitAmplitude(width, layout, cal));
          expect(fits(width, layout, amplitude, cal), `${size} ${fontPx}px ${layout} ${width}em`).toBe(true);
          // The clamp only lowers motion: a face never moves more than its size allows.
          expect(amplitude).toBeLessThanOrEqual(motionScale(fontPx).amplitude);
        }
      }
    }
  });

  it.each(SIZES)('%s: the room is the smallest that holds its size (no more than 0.03em spare)', (size) => {
    const cal = SIZE_CALIBRATION[size];
    const a = amplitudeAt(cal.fontPx);
    const W = PARTS_WIDTH_EM;
    const b = extremeBounds(W, 'parts', a, pivotOf(cal));
    const needX = Math.max(-b.minX, b.maxX - W);
    const needY = Math.max(-b.minY, b.maxY - 1);
    expect(cal.roomEm.x - needX).toBeGreaterThanOrEqual(0);
    expect(cal.roomEm.x - needX).toBeLessThanOrEqual(0.03);
    expect(cal.roomEm.y - needY).toBeGreaterThanOrEqual(0);
    expect(cal.roomEm.y - needY).toBeLessThanOrEqual(0.03);
  });

  it('a wide plain fallback (not 3 graphemes, ( ͡° ͜ʖ ͡°)) turns less instead of leaving its box', () => {
    const cal = SIZE_CALIBRATION.md;
    expect(fitAmplitude(6, 'plain', cal)).toBeLessThan(amplitudeAt(20));
    expect(fitAmplitude(6, 'plain', cal)).toBeGreaterThan(0);
  });

  it('takes its grid over the whole envelope, edges included', () => {
    const poses = envelopePoses(1);
    expect(poses).toHaveLength(POSE_GRID.x * POSE_GRID.y * POSE_GRID.z);
    expect(Math.max(...poses.map((p) => p.rotY))).toBeCloseTo(HEAD_ENVELOPE_DEG.y + DRIFT_MAX_DEG.y);
    expect(Math.min(...poses.map((p) => p.rotX))).toBeCloseTo(-(HEAD_ENVELOPE_DEG.x + DRIFT_MAX_DEG.x));
    expect(poses.some((p) => p.rotX === 0 && p.rotY === 0 && p.rotZ === 0)).toBe(true);
  });
});

describe('motionScale', () => {
  it('keeps the full MindFace from 64px and calms it as the face shrinks, monotonically', () => {
    expect(AMPLITUDE_ANCHORS.at(-1)).toEqual([64, 1]);
    expect(motionScale(64).amplitude).toBe(1);
    expect(motionScale(200).amplitude).toBe(1);
    expect(motionScale(20).amplitude).toBe(0.6);
    expect(motionScale(12).amplitude).toBe(0.6);
    expect(motionScale(32).amplitude).toBe(0.75);
    let last = 0;
    for (let px = 8; px <= 160; px += 0.5) {
      const a = motionScale(px).amplitude;
      expect(a).toBeGreaterThanOrEqual(last);
      last = a;
    }
  });

  it('drops what would move less than 0.5 CSS px: the micro-drift below the call size', () => {
    expect(motionScale(20).floorEm).toBeCloseTo(0.025);
    expect(motionScale(20).drift).toBe(false);
    expect(motionScale(32).drift).toBe(false);
    expect(motionScale(64).drift).toBe(true);
    // Saccades, breath and blinks stay visible in the header (they stay legible).
    expect(motionScale(20).saccades).toBe(true);
    expect(motionScale(20).breath).toBe(true);
    // A tiny face (12px) keeps its breath but not the drift.
    expect(motionScale(12)).toMatchObject({ breath: true, drift: false });
  });

  it('gives a face that is not laid out no motion at all', () => {
    for (const px of [0, -3, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(motionScale(px)).toMatchObject({ amplitude: 0, saccades: false, drift: false, breath: false });
    }
    expect(motionFloors(20, 0)).toMatchObject({ saccades: false, drift: false, breath: false });
  });

  it('measures the saccade floor in the engine\'s design units (the floor over the amplitude)', () => {
    expect(motionFloors(20, 0.5).saccadeFloorEm).toBeCloseTo(0.025 / 0.5);
  });
});

// ── The cube ─────────────────────────────────────────────────────────

/*
 * The cube's box is square, 100 box units (cqw) across, centred: the face element's own
 * `width`/`height` (face.css). Everything the renderer draws is box-relative, so containment is a
 * statement about box units at each size's amplitude (motionScale), independent of the pixel size.
 *
 * Silhouette: the hull of the 8 projected vertices under any roll orientation (REST turned by any
 * angle about any of the cube's axes: every intermediate pose of a roll) composed with any head pose
 * of the envelope, then the breath. The rounded corners lie inside the polygon, so the polygon's bounds
 * are an upper bound. No blur: the C engine draws none, and the web's avatars blur inside their canvas.
 *
 * Face: the painted features' extents (EYE_EXTENT, MOUTH_EXTENT, checked against every drawing in
 * cubeDrawings.test.ts; the open mouth's in cubeMouth.test.ts) with the widest saccade and the widest
 * mouth, through the face plane's CSS
 * transform (projectPoint with no depth: the plane turns about its own centre) at any lagged pose
 * (the lag is an exponential average of drawn poses, so it stays in the envelope, which is convex),
 * moved to the cube's front, plus the breath.
 */
describe('containment: the cube at every size', () => {
  const HALF_BOX = 50;
  const SIZES_PX = [['md', 20], ['lg', 32], ['xl', 64], ['xl', 144]] as const;

  const cubeBounds = (amplitude: number): Rect => {
    const out: Rect = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    const heads = envelopePoses(headReach(amplitude), { x: 5, y: 5, z: 3 });
    for (const axis of [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const) {
      for (let k = -18; k <= 18; k++) {
        const roll = mul(REST, rotAxis(axis, (k * Math.PI) / 18));
        for (const head of heads) {
          for (const [x, y] of cubeHull(mul(headMatrix(head.rotX, head.rotY, head.rotZ), roll))) {
            out.minX = Math.min(out.minX, x); out.maxX = Math.max(out.maxX, x);
            out.minY = Math.min(out.minY, y); out.maxY = Math.max(out.maxY, y);
          }
        }
      }
    }
    const breath = BREATH_MAX_EM * amplitude * BOX_UNITS_PER_MF_EM;
    return { minX: out.minX, maxX: out.maxX, minY: out.minY - breath, maxY: out.maxY + breath };
  };

  const faceBounds = (amplitude: number, reach = headReach(amplitude)): Rect => {
    const s = FACE_WIDTH / 100; // face units → box units
    const sx = SACCADE_RANGE_EM.x * EYE_DIVERGENCE.out * amplitude * EYE_UNITS_PER_MF_EM;
    const sy = SACCADE_RANGE_EM.y * amplitude * EYE_UNITS_PER_MF_EM;
    // The mouth: MF's scaleY about its centre (kept for a mouth set as text), and the drawn mouth's
    // opening, which drops its lower lip by MOUTH_OPEN_DEPTH at full amplitude (cubeMouth.test.ts
    // bounds every drawing by it); a press only draws the mouth in.
    const mouthGrow = ((MOUTH_MAX_OPEN - 1) * (MOUTH_EXTENT.maxY - MOUTH_EXTENT.minY)) / 2;
    const mouthDrop = Math.max(mouthGrow, MOUTH_OPEN_DEPTH * Math.min(1, amplitude));
    const L = FACE_LAYOUT;
    const eyeHalf = Math.max(-EYE_EXTENT.minX, EYE_EXTENT.maxX) + sx;
    const content = {
      minX: -(L.eyeX + L.eyeScale * eyeHalf),
      maxX: L.eyeX + L.eyeScale * eyeHalf,
      minY: Math.min(L.eyeY + L.eyeScale * (EYE_EXTENT.minY - sy), L.mouthY + L.mouthScale * (MOUTH_EXTENT.minY - mouthGrow)),
      maxY: Math.max(L.eyeY + L.eyeScale * (EYE_EXTENT.maxY + sy), L.mouthY + L.mouthScale * (MOUTH_EXTENT.maxY + mouthDrop)),
    };
    const W = FACE_WIDTH;
    const pivot = { y: W / 2, depthEm: 0, perspectiveEm: CUBE_PERSPECTIVE };
    const out: Rect = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const head of envelopePoses(reach)) {
      const [fx, fy] = facePlaneOffset(head);
      for (const x of [content.minX, content.maxX]) {
        for (const y of [content.minY, content.maxY]) {
          const [px, py] = projectPoint(x * s + W / 2, y * s + W / 2, W, head, pivot);
          out.minX = Math.min(out.minX, px - W / 2 + fx); out.maxX = Math.max(out.maxX, px - W / 2 + fx);
          out.minY = Math.min(out.minY, py - W / 2 + fy); out.maxY = Math.max(out.maxY, py - W / 2 + fy);
        }
      }
    }
    const breath = BREATH_MAX_EM * amplitude * BOX_UNITS_PER_MF_EM;
    return { ...out, minY: out.minY - breath, maxY: out.maxY + breath };
  };

  const within = (b: Rect) =>
    b.minX >= -HALF_BOX && b.maxX <= HALF_BOX && b.minY >= -HALF_BOX && b.maxY <= HALF_BOX;

  it('bounds the silhouette analytically: every vertex within √3·half, plus the breath', () => {
    const reach = Math.sqrt(3) * CUBE_HALF + BREATH_MAX_EM * BOX_UNITS_PER_MF_EM;
    expect(reach).toBeLessThan(HALF_BOX);
  });

  it.each(SIZES_PX)('%s at %ipx: the rolling, turning, breathing cube stays in its box', (_size, fontPx) => {
    const a = motionScale(fontPx).amplitude;
    const b = cubeBounds(a);
    expect(within(b), JSON.stringify(b)).toBe(true);
  });

  it.each(SIZES_PX)('%s at %ipx: the painted face, at its widest saccade and mouth, stays in its box', (_size, fontPx) => {
    const a = motionScale(fontPx).amplitude;
    const b = faceBounds(a);
    expect(within(b), JSON.stringify(b)).toBe(true);
  });

  it('holds even at MindFace\'s full amplitude with the head at its full reach, which no size exceeds', () => {
    expect(within(cubeBounds(1))).toBe(true);
    expect(within(faceBounds(1, HEAD_REACH))).toBe(true);
    // The box holds the head even at the full 1.5× with no easing (the reach is the front's limit).
    expect(within(faceBounds(1, HEAD_GAIN))).toBe(true);
    for (const [, px] of SIZES_PX) {
      const a = motionScale(px).amplitude;
      expect(a).toBeLessThanOrEqual(1);
      expect(headReach(a)).toBeLessThanOrEqual(HEAD_REACH);
      expect(headReach(a)).toBeLessThanOrEqual(a * HEAD_GAIN);
    }
  });

  it('is a square box of 1em plus the S3 room above and below at every size (the header keeps its row)', () => {
    for (const size of SIZES) {
      expect(cubeBoxEm(size)).toBeCloseTo(1 + 2 * SIZE_CALIBRATION[size].roomEm.y, 12);
      expect(CUBE_ROOM_Y_EM[size]).toBe(SIZE_CALIBRATION[size].roomEm.y);
    }
  });
});

describe('containment: the loader\'s spinning cube (lg)', () => {
  it('stays in its box through a whole turn, with the head\'s envelope and the breath', () => {
    const amplitude = motionScale(SIZE_CALIBRATION.lg.fontPx).amplitude;
    const heads = envelopePoses(headReach(amplitude), { x: 5, y: 5, z: 3 });
    const out: Rect = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (let k = 0; k < 72; k++) {
      const spun = mul(spinMatrix((k / 72) * CUBE_SPIN_PERIOD_MS), REST);
      for (const head of heads) {
        for (const [x, y] of cubeHull(mul(headMatrix(head.rotX, head.rotY, head.rotZ), spun))) {
          out.minX = Math.min(out.minX, x); out.maxX = Math.max(out.maxX, x);
          out.minY = Math.min(out.minY, y); out.maxY = Math.max(out.maxY, y);
        }
      }
    }
    const breath = BREATH_MAX_EM * amplitude * BOX_UNITS_PER_MF_EM;
    expect(out.minX).toBeGreaterThanOrEqual(-50);
    expect(out.maxX).toBeLessThanOrEqual(50);
    expect(out.minY - breath).toBeGreaterThanOrEqual(-50);
    expect(out.maxY + breath).toBeLessThanOrEqual(50);
  });
});

describe('containment: the loader\'s large face, spinning and following the pointer (xl)', () => {
  it('stays in its xl box at every font size it takes (48-224px: from the short screen\'s floor to the loader\'s cap), with the head at the follow clamp', () => {
    for (const fontPx of [48, 64, 96, 144, 224]) {
      const amplitude = motionScale(fontPx).amplitude;
      // The follow target is clamped to MF's look-around (±8° × ±12°), inside the head envelope the
      // grid already sweeps (±12° × ±16° plus drift).
      expect(HEAD_AROUND_DEG.x).toBeLessThanOrEqual(HEAD_ENVELOPE_DEG.x);
      expect(HEAD_AROUND_DEG.y).toBeLessThanOrEqual(HEAD_ENVELOPE_DEG.y);
      const heads = envelopePoses(headReach(amplitude), { x: 5, y: 5, z: 3 });
      const out: Rect = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
      for (let k = 0; k < 72; k++) {
        const spun = mul(spinMatrix((k / 72) * CUBE_SPIN_PERIOD_MS), REST);
        for (const head of heads) {
          for (const [x, y] of cubeHull(mul(headMatrix(head.rotX, head.rotY, head.rotZ), spun))) {
            out.minX = Math.min(out.minX, x); out.maxX = Math.max(out.maxX, x);
            out.minY = Math.min(out.minY, y); out.maxY = Math.max(out.maxY, y);
          }
        }
      }
      const breath = BREATH_MAX_EM * amplitude * BOX_UNITS_PER_MF_EM;
      expect(out.minX, `${fontPx}px`).toBeGreaterThanOrEqual(-50);
      expect(out.maxX, `${fontPx}px`).toBeLessThanOrEqual(50);
      expect(out.minY - breath, `${fontPx}px`).toBeGreaterThanOrEqual(-50);
      expect(out.maxY + breath, `${fontPx}px`).toBeLessThanOrEqual(50);
    }
  });
});

/*
 * On the cube's front (design decision: the head turns 1.5× MindFace's angles). The box proofs
 * above keep everything inside the face's box; this one keeps the painted face ON the cube: the ink
 * of every drawn feature (each eye drawing and each mouth, its strokes grown by 0.75 of their width,
 * as `shapeExtent` grows them; the header's strokes 1.25× thicker) inside the cube's rounded
 * silhouette, at every head pose the size's reach sweeps.
 *
 * The region is convex (a convex polygon with tangent fillets), so the drawings' points are inside
 * it exactly when the vertices of their convex hull are; `roundedMargin` is the signed distance of a
 * point to its edge (positive inside, box units). Two things are left out, both as they were before
 * the head factor, which does not move them: the eyes' saccades (the eyes' own travel inside the
 * face) and the brow eyes •̀ •́ (from `eyeDrawing`, not `EYES`), whose brow already crosses the edge
 * at MindFace's own amplitude (asserted below).
 */
type Pt2 = readonly [number, number];

function inkPoints(shapes: readonly Shape[], strokeScale: number,
  frame: ReadonlyArray<Readonly<Record<string, string>> | null> = []): Pt2[] {
  const out: Pt2[] = [];
  shapes.forEach((shape, i) => {
    const a = { ...shape.attrs, ...(frame[i] ?? {}) } as Record<string, string | number>;
    const n = (key: string) => Number(a[key] ?? 0);
    let pts: Pt2[] = [];
    if (shape.tag === 'path') pts = samplePath(String(a.d));
    else if (shape.tag === 'circle' || shape.tag === 'ellipse') {
      const rx = shape.tag === 'circle' ? n('r') : n('rx'), ry = shape.tag === 'circle' ? n('r') : n('ry');
      pts = Array.from({ length: 64 }, (_, k) => [n('cx') + rx * Math.cos(k * Math.PI / 32), n('cy') + ry * Math.sin(k * Math.PI / 32)] as const);
    } else if (shape.tag === 'rect') {
      pts = [[n('x'), n('y')], [n('x') + n('width'), n('y')], [n('x'), n('y') + n('height')], [n('x') + n('width'), n('y') + n('height')]];
    } else return; // text: no geometry
    // The stroke as a 16-gon circumscribing its round cap: an upper bound of the ink.
    const grow = a.stroke === 'currentColor' ? n('stroke-width') * strokeScale * 0.75 / Math.cos(Math.PI / 16) : 0;
    for (const [x, y] of pts) {
      if (grow === 0) { out.push([x, y]); continue; }
      for (let k = 0; k < 16; k++) out.push([x + grow * Math.cos(k * Math.PI / 8), y + grow * Math.sin(k * Math.PI / 8)]);
    }
  });
  return convexHull(out);
}

/** The painted face's ink in face units, eyes centred, the mouths at the size's widest opening. */
function faceInk(amplitude: number, strokeScale: number, eyes: ReadonlyArray<readonly Shape[]> = Object.values(EYES).map((d) => d.shapes)): Pt2[] {
  const L = FACE_LAYOUT;
  const out: Pt2[] = [];
  for (const shapes of eyes) {
    for (const [x, y] of inkPoints(shapes, strokeScale)) {
      for (const side of [-1, 1]) out.push([side * L.eyeX + L.eyeScale * x, L.eyeY + L.eyeScale * y]);
    }
  }
  for (const drawn of Object.values(MOUTHS)) {
    const shapes = cubeMouthShapes(drawn);
    const open = mouthFrame(prepareMouth(shapes), mouthAperture(MOUTH_OPEN.a, amplitude));
    for (const [x, y] of inkPoints(shapes, strokeScale, open)) out.push([L.mouthScale * x, L.mouthY + L.mouthScale * y]);
  }
  return convexHull(out);
}

/** The signed distance (box units, positive inside) from p to the edge of the convex polygon `poly`
 *  with its corners rounded as the hull is drawn (`roundedCorners`). */
function roundedMargin(poly: readonly Point[], radius: number, p: Pt2): number {
  const n = poly.length;
  let margin = Infinity;
  for (let i = 0; i < n; i++) {
    const a = poly[i]!, b = poly[(i + 1) % n]!;
    margin = Math.min(margin, ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  if (margin < 0) return margin;
  roundedCorners(poly, radius).forEach((c, i) => {
    if (c.radius <= 1e-9) return;
    const v = poly[i]!;
    // The fillet's centre: on the corner's bisector, past the tangent points.
    const mx = (c.from[0] + c.to[0]) / 2 - v[0], my = (c.from[1] + c.to[1]) / 2 - v[1];
    const reach = Math.hypot(Math.hypot(c.from[0] - v[0], c.from[1] - v[1]), c.radius) / Math.hypot(mx, my);
    const cx = v[0] + mx * reach, cy = v[1] + my * reach;
    // Only the cap between the tangent points and the vertex is cut off.
    const tri = [c.from, v, c.to];
    let pos = 0, neg = 0;
    for (let k = 0; k < 3; k++) {
      const s0 = tri[k]!, s1 = tri[(k + 1) % 3]!;
      const cross = (s1[0] - s0[0]) * (p[1] - s0[1]) - (s1[1] - s0[1]) * (p[0] - s0[0]);
      if (cross > 1e-12) pos++; else if (cross < -1e-12) neg++;
    }
    if (pos && neg) return;
    margin = Math.min(margin, c.radius - Math.hypot(p[0] - cx, p[1] - cy));
  });
  return margin;
}

/** Where a face-unit point lands in the box with the face plane at `face` (deg): its CSS transform. */
function onPlane([x, y]: Pt2, face: { rotX: number; rotY: number; rotZ: number }): Pt2 {
  const W = FACE_WIDTH, s = W / 100;
  const pivot = { y: W / 2, depthEm: 0, perspectiveEm: CUBE_PERSPECTIVE };
  const [px, py] = projectPoint(x * s + W / 2, y * s + W / 2, W, { ...face, breathEm: 0 }, pivot);
  const [fx, fy] = facePlaneOffset(face);
  return [px - W / 2 + fx, py - W / 2 + fy];
}

/** The least margin of the ink over every head pose of the reach (the face caught up with it). */
function frontMargin(ink: readonly Pt2[], reach: number): number {
  let worst = Infinity;
  for (const head of envelopePoses(reach)) {
    const hull = cubeHull(mul(headMatrix(head.rotX, head.rotY, head.rotZ), REST));
    for (const p of ink) worst = Math.min(worst, roundedMargin(hull, CUBE_CORNER_RADIUS, onPlane(p, head)));
  }
  return worst;
}

describe('containment: the painted face stays on the cube\'s front (the head at 1.5×)', () => {
  const FRONT = [['md', 20, MD_STROKE_SCALE], ['lg', 32, 1], ['xl', 64, 1], ['xl', 144, 1]] as const;

  it('measures the margin against known cases: the resting hexagon\'s inradius, a fillet, the outside', () => {
    // At rest the silhouette is a pointy-top regular hexagon of circumradius R = √(8/3)·half.
    const hull = cubeHull(REST);
    const R = Math.sqrt(8 / 3) * CUBE_HALF;
    expect(roundedMargin(hull, CUBE_CORNER_RADIUS, [0, 0])).toBeCloseTo(R * Math.cos(Math.PI / 6), 9);
    // The top vertex on its 120° corner: the fillet's centre is r / sin 60° below it.
    expect(roundedMargin(hull, CUBE_CORNER_RADIUS, [0, -R]))
      .toBeCloseTo(CUBE_CORNER_RADIUS - CUBE_CORNER_RADIUS / Math.sin(Math.PI / 3), 9);
    expect(roundedMargin(hull, CUBE_CORNER_RADIUS, [R, 0])).toBeCloseTo(-(R - R * Math.cos(Math.PI / 6)), 9);
  });

  it.each(FRONT)('%s at %ipx: every eye and mouth stays on the silhouette at every head pose of its reach', (_size, px, strokeScale) => {
    const a = motionScale(px).amplitude;
    const margin = frontMargin(faceInk(a, strokeScale), headReach(a));
    expect(margin).toBeGreaterThanOrEqual(0);
  });

  it('the reach is the front\'s limit: the full 1.5× at the call\'s amplitude would take the eyes off it', () => {
    expect(frontMargin(faceInk(1, 1), HEAD_GAIN)).toBeLessThan(-3);
    expect(frontMargin(faceInk(1, 1), HEAD_REACH)).toBeGreaterThanOrEqual(0);
    // The header turns its full 1.5× over the whole envelope: 0.6 · 1.5 is within the reach.
    expect(headReach(motionScale(20).amplitude)).toBeCloseTo(0.6 * HEAD_GAIN, 12);
  });

  it('leaves out the brow eyes because their brow crosses the edge at MindFace\'s own amplitude already', () => {
    const brows = [eyeDrawing('•̀')!.shapes, eyeDrawing('•́')!.shapes];
    expect(frontMargin(faceInk(1, 1, brows), 1)).toBeLessThan(0);
  });

  it('holds with the face trailing the head: the quickest gestures, from the envelope\'s corners, at 60 and 30 fps', () => {
    // MF's quickest gesture is 250 ms (the `!` nod, speechGestures.ts); a queue of two runs back to
    // back. Start at the envelope's corners, go to the farthest gesture targets (speech base ±0.8 ×
    // ±1 plus the offsets: X -8.8…7.8, Y ±9, Z ±3) and on to another; the drawn head goes through
    // drawnHead and the face follows it with the renderer's own lag (lagFactor on the pose's speed).
    const easeInOut = (p: number) => (p < 0.5 ? 4 * p * p * p : 0.5 * (2 * p - 2) ** 3 + 1);
    const E = { x: HEAD_ENVELOPE_DEG.x + DRIFT_MAX_DEG.x, y: HEAD_ENVELOPE_DEG.y + DRIFT_MAX_DEG.y, z: HEAD_ENVELOPE_DEG.z };
    const targets: number[][] = [];
    for (const x of [-8.8, 7.8]) for (const y of [-9, 9]) for (const z of [-3, 3]) targets.push([x, y, z]);
    for (const [, px, strokeScale] of [FRONT[1], FRONT[2]]) {
      const a = motionScale(px).amplitude;
      const ink = faceInk(a, strokeScale);
      for (const dt of [FRAME_MS, 2 * FRAME_MS]) {
        let worst = Infinity;
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
          for (const t1 of targets) for (const t2 of [targets[0]!, targets[7]!]) {
            let design = [sx * E.x, sy * E.y, sz * E.z];
            let last = { rotX: design[0]!, rotY: design[1]!, rotZ: design[2]! };
            const start = drawnHead(last, a);
            let face = [start.rotX, start.rotY, start.rotZ];
            for (const target of [t1, t2]) {
              const from = design;
              for (let t = dt; t <= 250 + 1e-9; t += dt) {
                const e = easeInOut(Math.min(1, t / 250));
                design = from.map((v, i) => v + (target[i]! - v) * e);
                const pose = { rotX: design[0]!, rotY: design[1]!, rotZ: design[2]! };
                const k = lagFactor(headSpeed(last, pose, dt), dt);
                last = pose;
                const head = drawnHead(pose, a);
                const h = [head.rotX, head.rotY, head.rotZ];
                face = face.map((v, i) => v + (h[i]! - v) * k);
                const hull = cubeHull(mul(headMatrix(head.rotX, head.rotY, head.rotZ), REST));
                const plane = { rotX: face[0]!, rotY: face[1]!, rotZ: face[2]! };
                for (const p of ink) worst = Math.min(worst, roundedMargin(hull, CUBE_CORNER_RADIUS, onPlane(p, plane)));
              }
            }
          }
        }
        expect(worst, `${px}px at ${dt.toFixed(1)} ms`).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

/*
 * Motion v2: a roll's jiggle and the spin's stretch scale the body (its height × h,
 * its width × 1/√h, about the box's centre), and the face rides 0.6 of a roll's wobble.
 */
describe('containment: motion v2 (the jiggle, the spin\'s stretch, the face riding the wobble)', () => {
  /** The tallest the body gets: the jiggle's largest lobe (a fine grid over its waves) × the spin's. */
  const jiggleLobe = (() => {
    let top = 0;
    for (let n = TURN_JIGGLE_WAVES[0]; n <= TURN_JIGGLE_WAVES[1]; n++) {
      for (let k = 1; k < 20000; k++) {
        const p = k / 20000;
        top = Math.max(top, Math.abs(Math.sin(n * Math.PI * p)) * (1 - p) ** TURN_JIGGLE_DECAY);
      }
    }
    return top;
  })();
  const tallest = (1 + TURN_JIGGLE[1] * jiggleLobe) * (1 + SPIN_STRETCH);
  const flattest = (1 - TURN_JIGGLE[1] * jiggleLobe) * (1 - SPIN_STRETCH);
  /** The drawn outline's farthest point at any orientation: the smaller cube's diagonal plus the radius
   *  (the rounded cube is cubeHull(half − r/√2) ⊕ a disk of r). */
  const outline = Math.sqrt(3) * (CUBE_HALF - CUBE_CORNER_RADIUS / Math.SQRT2) + CUBE_CORNER_RADIUS;

  it('the jiggle\'s lobe is under 0.92 of its size, and the body under 1.18 × its height', () => {
    expect(jiggleLobe).toBeGreaterThan(0.9);
    expect(jiggleLobe).toBeLessThan(0.92);
    expect(tallest).toBeLessThan(1.18);
    expect(flattest).toBeGreaterThan(0.82);
  });

  it('the stretched outline and the breath stay in the box at every orientation, head and size', () => {
    const breath = BREATH_MAX_EM * BOX_UNITS_PER_MF_EM;
    // Orientation-free: the outline's support in any direction is at most `outline`.
    expect(outline * tallest + breath).toBeLessThan(50);
    expect(outline * stretchScale(flattest)[0]).toBeLessThan(50);
  });

  it('a seeded run of rolls, with and without the spin, keeps the jiggling outline in its box with the head at its envelope\'s corners', () => {
    const heads = envelopePoses(HEAD_REACH, { x: 3, y: 3, z: 3 });
    const breath = BREATH_MAX_EM * BOX_UNITS_PER_MF_EM;
    const hi = CUBE_HALF - CUBE_CORNER_RADIUS / Math.SQRT2;
    let worstOutline = 0;
    const glyphs = ['ᵔᗜᵔ', '°ᴗ°', '•ᴗ•', '✧ᴗ✧'];
    const states = ['idle', 'listening', 'thinking', 'speaking'] as const;
    for (let seed = 1; seed <= 24; seed++) {
      const pick = seededRandom(seed);
      const roll = new CubeRoll({ state: 'idle', glyph: '•ᴗ•', random: seededRandom(seed * 7) });
      const spin = new CubeSpin();
      spin.set(seed % 2 === 0);
      for (let f = 0; f < 900; f++) {
        if (f % 90 === 0) roll.setTarget(states[Math.floor(pick() * 4)]!, glyphs[Math.floor(pick() * 4)]!);
        const fr = roll.step(FRAME_MS), sp = spin.step(FRAME_MS);
        const [w, h] = stretchScale(fr.stretch * sp.stretch);
        for (const head of heads) {
          const m = mul(headMatrix(head.rotX, head.rotY, head.rotZ), mul(sp.matrix, fr.orientation));
          const ex = hi * (Math.abs(m[0][0]) + Math.abs(m[0][1]) + Math.abs(m[0][2])) + CUBE_CORNER_RADIUS;
          const ey = hi * (Math.abs(m[1][0]) + Math.abs(m[1][1]) + Math.abs(m[1][2])) + CUBE_CORNER_RADIUS;
          worstOutline = Math.max(worstOutline, ex * w, ey * h + breath);
        }
      }
    }
    expect(worstOutline).toBeLessThan(50);
  });

  it('the face riding the wobble stays in its box, at every head pose and wobble axis, at every size', () => {
    const turnMax = FACE_WOBBLE_SHARE * TURN_WOBBLE_RAD[1] * (1 + TURN_WOBBLE_HARMONIC);
    expect(turnMax).toBeLessThan(0.27);
    // Wobble axes all round the sphere (a Fibonacci lattice), at the largest angle and half of it.
    const axes: Vec3[] = Array.from({ length: 30 }, (_, i) => {
      const z = 1 - (2 * (i + 0.5)) / 30, r = Math.sqrt(1 - z * z), phi = i * Math.PI * (3 - Math.sqrt(5));
      return [r * Math.cos(phi), r * Math.sin(phi), z];
    });
    const W = FACE_WIDTH, s = W / 100, P = CUBE_PERSPECTIVE;
    const L = FACE_LAYOUT;
    for (const [, px] of [['md', 20], ['lg', 32], ['xl', 64], ['xl', 144]] as const) {
      const a = motionScale(px).amplitude;
      const sx = SACCADE_RANGE_EM.x * EYE_DIVERGENCE.out * a * EYE_UNITS_PER_MF_EM;
      const sy = SACCADE_RANGE_EM.y * a * EYE_UNITS_PER_MF_EM;
      const eyeHalf = Math.max(-EYE_EXTENT.minX, EYE_EXTENT.maxX) + sx;
      const mouthDrop = Math.max(((MOUTH_MAX_OPEN - 1) * (MOUTH_EXTENT.maxY - MOUTH_EXTENT.minY)) / 2, MOUTH_OPEN_DEPTH * Math.min(1, a));
      const xs = [-(L.eyeX + L.eyeScale * eyeHalf), L.eyeX + L.eyeScale * eyeHalf];
      const ys = [Math.min(L.eyeY + L.eyeScale * (EYE_EXTENT.minY - sy), L.mouthY + L.mouthScale * MOUTH_EXTENT.minY),
        Math.max(L.eyeY + L.eyeScale * (EYE_EXTENT.maxY + sy), L.mouthY + L.mouthScale * (MOUTH_EXTENT.maxY + mouthDrop))];
      const breath = BREATH_MAX_EM * a * BOX_UNITS_PER_MF_EM;
      let worst = 0;
      for (const head of envelopePoses(headReach(a))) {
        // The head's CSS turn (rotateX · rotateY · rotateZ, y down) as a matrix: the screen frame is
        // the cube's with y flipped, so rotateX(θ) = F·Rx(-θ)·F and so on, as projectPoint applies them.
        for (const axis of axes) for (const angle of [turnMax, -turnMax, turnMax / 2]) {
          const turn = { axis, angle };
          const css = rotAxis([-axis[0], axis[1], -axis[2]], angle);
          const [fx, fy] = facePlaneOffset(head, turn);
          for (const x of xs) for (const y of ys) {
            // The head's turn on the plane (projectPoint's order, no perspective yet), then the wobble's.
            const [hx, hy] = projectPoint(x * s + W / 2, y * s + W / 2, W, { ...head, breathEm: 0 }, { y: W / 2, depthEm: 0, perspectiveEm: 1e12 });
            const depth = headPlaneDepth(x * s, y * s, head);
            const v = apply(css, [hx - W / 2, hy - W / 2, depth]);
            const k = 1 - v[2] / P;
            expect(k).toBeGreaterThan(0);
            worst = Math.max(worst, Math.abs(v[0] / k + fx), Math.abs(v[1] / k + fy) + breath);
          }
        }
      }
      expect(worst, `${px}px`).toBeLessThan(50);
    }
  }, 30_000); // a full sweep: about 5 s on a CI runner, past the default 5 s budget
});

/** The depth (z, towards the viewer) a plane point (x, y from the plane's centre, y down) takes under the
 *  head's CSS turn rotateX · rotateY · rotateZ (projectPoint's order: Z first, then Y, then X). */
function headPlaneDepth(x: number, y: number, head: { rotX: number; rotY: number; rotZ: number }): number {
  const R = Math.PI / 180;
  let vx = x, vy = y, vz = 0;
  [vx, vy] = [vx * Math.cos(head.rotZ * R) - vy * Math.sin(head.rotZ * R), vx * Math.sin(head.rotZ * R) + vy * Math.cos(head.rotZ * R)];
  [vx, vz] = [vx * Math.cos(head.rotY * R) + vz * Math.sin(head.rotY * R), -vx * Math.sin(head.rotY * R) + vz * Math.cos(head.rotY * R)];
  [vy, vz] = [vy * Math.cos(head.rotX * R) - vz * Math.sin(head.rotX * R), vy * Math.sin(head.rotX * R) + vz * Math.cos(head.rotX * R)];
  return vz;
}
