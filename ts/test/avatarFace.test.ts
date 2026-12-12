// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { AvatarView } from '../src/avatar/avatarView.js';
import { avatarShape } from '../src/avatar/shapes.js';
import { NEUTRAL_POSE, type FacePose } from '../src/core/faceMotion.js';
import { FRAME_MS, MOUTH_OPEN } from '../src/core/motionConstants.js';
import { DEFAULT_PALETTE } from '../src/core/palette.js';
import { hexToRgb } from '../src/core/colour.js';
import { MOUTHS } from '../src/cube/cubeDrawings.js';
import { CUBE_SPIN_PERIOD_MS, NO_FACE_TURN, ROLL_STATE_MS } from '../src/cube/cubeGeometry.js';
import { MOUTH_OPEN_DEPTH, MOUTH_OVAL_WIDEN } from '../src/cube/cubeMouth.js';
import { FEATURE_ALPHA, featureOf, rgbCss, type CubeState } from '../src/cube/cubePalette.js';
import {
  BOX_UNITS_PER_MF_EM, CUBE_PERSPECTIVE, FACE_AT_REST, FACE_SPIN_DROP, FACE_SPIN_ROLL_DEG, HEAD_GAIN, cubeDesignPx,
  facePlaneOffset, facePlaneTransform, faceSpinPose,
} from '../src/cube/cubeRig.js';
import { settle, setup } from './fixtures/avatarEnv.js';

/*
 * The face as the shared loop drives it, on Mind's cube drawn by a (fake) GPU: the roll, the face swap
 * and its dip, the head turning the face plane at 1.5× with its lag, the breath, blinks and saccades,
 * sleeping and waking, the loader's spin and the talking mouth. What every avatar's face does
 * (avatar/avatarView.ts over cube/facePlane.ts); the pure rig is cubeRig.test.ts.
 */

let root: HTMLElement;
afterEach(() => { root?.remove(); });

const CUBE_FACE = avatarShape('cubo').face;
const PLACEMENT = { depth: CUBE_FACE.d, drop: CUBE_FACE.y, scale: CUBE_FACE.s };

async function mount(state: CubeState = 'idle', glyph = '•ᴗ•'): Promise<AvatarView> {
  const made = setup({ shape: 'cubo', state, glyph, seed: 5 });
  root = made.root;
  await settle();
  expect(made.view.drawing).toBe('gpu');
  return made.view;
}

const q = <T extends Element>(selector: string) => root.querySelector<T>(selector)!;
const hull = () => q<SVGPathElement>('.avatar-hull');
const plane = () => q<HTMLElement>('.cube-face');
const colourOf = (state: CubeState) => rgbCss(hexToRgb(DEFAULT_PALETTE[state].body));
const pose = (patch: Partial<FacePose> = {}): FacePose => ({ ...NEUTRAL_POSE, ...patch });
const frames = (view: AvatarView, ms: number, p: FacePose = pose(), amplitude = 1) => {
  for (let t = 0; t < ms - 1e-9; t += FRAME_MS) view.draw({ pose: p, mouth: 1, amplitude, dt: FRAME_MS });
};
const angle = (axis: 'X' | 'Y' | 'Z') =>
  Number(new RegExp(`rotate${axis}\\((-?[\\d.]+)deg\\)`).exec(plane().style.transform)?.[1] ?? NaN);
const restPlane = () => facePlaneTransform({ rotX: 0, rotY: 0, rotZ: 0 }, FACE_AT_REST, NO_FACE_TURN, PLACEMENT);

describe('at rest (a still face, before the loop, reduced motion)', () => {
  it('draws the glyph as SVG on the cube in the state\'s colour: two eyes and a mouth, no text', async () => {
    await mount();
    expect(root.querySelectorAll('.cube-eye circle')).toHaveLength(2);
    expect(root.querySelector('.cube-mouth path')).not.toBeNull();
    expect(root.querySelector('text')).toBeNull();
    expect(root.textContent).toBe('');
    expect(hull().getAttribute('fill')).toBe(colourOf('idle'));
    expect(plane().style.getPropertyValue('--cube-feature')).toBe(rgbCss(featureOf(hexToRgb(DEFAULT_PALETTE.idle.body)), FEATURE_ALPHA));
    expect(plane().style.transform).toBe(restPlane());
    expect(root.dataset).toMatchObject({ glyph: '•ᴗ•', cubeState: 'idle' });
  });

  it('lands a new state and glyph at once while the loop is not driving it: no turn', async () => {
    const view = await mount();
    view.setTarget('thinking', 'ᵔᗜᵔ');
    expect(view.rolls.rolling).toBeNull();
    expect(hull().getAttribute('fill')).toBe(colourOf('thinking'));
    expect(root.dataset).toMatchObject({ glyph: 'ᵔᗜᵔ', cubeState: 'thinking' });
    expect(plane().style.transform).toBe(restPlane());
  });
});

describe('driven by the loop', () => {
  it('rolls on a state change and lands in the new state\'s colour, the face riding the wobble meanwhile', async () => {
    const view = await mount();
    frames(view, 100);
    view.setTarget('thinking', '•ᴗ•');
    frames(view, ROLL_STATE_MS / 2);
    expect(root.dataset.rolling).toBe('');
    expect(plane().style.transform).toMatch(/rotate3d\(/);
    // A turn lasts ROLL_STATE_MS × its length (0.85-1.2).
    frames(view, ROLL_STATE_MS * 1.2 - ROLL_STATE_MS / 2 + 100);
    expect(root.dataset.rolling).toBeUndefined();
    expect(plane().style.transform).not.toMatch(/rotate3d/);
    expect(hull().getAttribute('fill')).toBe(colourOf('thinking'));
  });

  it('swaps the face halfway through an emotion roll, dipping it', async () => {
    const view = await mount();
    frames(view, 50);
    view.setTarget('idle', 'ᵔᗜᵔ');
    frames(view, 300);
    expect(root.dataset.glyph).toBe('•ᴗ•');
    expect(Number(plane().style.opacity)).toBeLessThan(1);
    frames(view, 400);
    expect(root.dataset.glyph).toBe('ᵔᗜᵔ');
    frames(view, 500);
    expect(plane().style.opacity).toBe('');
  });

  it('turns the face plane with the head at 1.5× MindFace\'s angle, with MindFace\'s perspective, round the cube\'s front', async () => {
    const view = await mount();
    frames(view, 2000, pose({ rotY: 10 }), 0.75);
    // 1.5× MindFace's angle at the size's amplitude: 10° · 0.75 · 1.5.
    expect(angle('Y')).toBeCloseTo(11.25, 2);
    expect(plane().style.transform).toContain(`perspective(${CUBE_PERSPECTIVE.toFixed(2)}cqw)`);
    const [fx] = facePlaneOffset({ rotX: 0, rotY: 11.25, rotZ: 0 }, NO_FACE_TURN, PLACEMENT.depth);
    expect(plane().style.transform).toContain(`translate(${fx.toFixed(3).replace(/\.?0+$/, '')}cqw,`);
  });

  it('turns it by the factored head about x too', async () => {
    const view = await mount();
    frames(view, 2000, pose({ rotX: 4 }), 1);
    expect(angle('X')).toBeCloseTo(6, 2);
  });

  it('breathes: the rig moves by the breath in box units', async () => {
    const view = await mount();
    frames(view, 50, pose({ breathEm: 0.1 }), 0.5);
    expect(q<HTMLElement>('.cube-rig').style.transform).toBe(`translateY(${(0.1 * 0.5 * BOX_UNITS_PER_MF_EM).toFixed(3)}cqw)`);
  });

  it('blinks the open eyes only and moves them with the saccades, unlagged', async () => {
    const view = await mount('idle', '•ᴗ-');
    frames(view, 50, pose({ eyeScaleY: 0.1, leftEyeX: 0.05, rightEyeX: 0.04 }));
    const [left, right] = [...root.querySelectorAll<SVGGElement>('.cube-eye')];
    expect(left!.style.transform).toBe('scaleY(0.1)');
    expect(right!.style.transform).toBe('');
    const looks = [...root.querySelectorAll('.cube-look')].map((g) => g.getAttribute('transform'));
    expect(looks[0]).toMatch(/^translate\(1\.99\d*,0\)$/);
  });

  it('goes back to rest when the loop stops, at the target', async () => {
    const view = await mount();
    frames(view, 200, pose({ rotY: 6, breathEm: 0.05 }));
    view.setTarget('speaking', '•ᴗ•');
    frames(view, 200);
    view.rest();
    expect(view.live).toBe(false);
    expect(view.rolls.rolling).toBeNull();
    expect(hull().getAttribute('fill')).toBe(colourOf('speaking'));
    expect(plane().style.transform).toBe(restPlane());
    expect(q<HTMLElement>('.cube-rig').style.transform).toBe('');
  });

  it('writes nothing after it is disposed', async () => {
    const view = await mount();
    view.dispose();
    expect(root.childElementCount).toBe(0);
    view.draw({ pose: pose(), mouth: 1, amplitude: 1, dt: FRAME_MS });
    view.rest();
    expect(root.childElementCount).toBe(0);
  });

  it('measures one MindFace em in CSS px from its box (the motion floors)', async () => {
    const view = await mount();
    expect(view.designPx(32)).toBeCloseTo(cubeDesignPx('lg', 32));
  });
});

describe('the face lags the head in the renderer', () => {
  it('a slow drift trails behind, a quick move is caught almost at once', async () => {
    // A slow drift: 2°/s. After it settles, the face trails by speed · τ(slow). At amplitude 1/1.5 the
    // drawn head is MindFace's own angle (HEAD_GAIN cancels), so the gap reads in the pose's degrees.
    const unit = 1 / HEAD_GAIN;
    const slow = await mount();
    let rotY = 0;
    for (let t = 0; t < 3000; t += FRAME_MS) { rotY += 0.002 * FRAME_MS; slow.draw({ pose: pose({ rotY }), mouth: 1, amplitude: unit, dt: FRAME_MS }); }
    const slowGap = rotY - angle('Y');
    expect(slowGap / 0.002).toBeGreaterThan(100);
    expect(slowGap / 0.002).toBeLessThan(140);
    root.remove();
    // A quick move: 60°/s.
    const quick = await mount();
    rotY = 0;
    for (let t = 0; t < 200; t += FRAME_MS) { rotY += 0.06 * FRAME_MS; quick.draw({ pose: pose({ rotY }), mouth: 1, amplitude: unit, dt: FRAME_MS }); }
    const quickGap = rotY - angle('Y');
    expect(quickGap / 0.06).toBeLessThan(35);
  });
});

describe('sleeping and waking', () => {
  it('eases into the sleeping posture', async () => {
    const view = await mount();
    view.setTarget('sleeping', '-.-');
    view.rest();
    frames(view, 4000, pose({ rotY: 8 }));
    expect(angle('X')).toBeLessThan(-4.5);
    expect(Math.abs(angle('Y'))).toBeLessThan(0.5);
    expect(root.dataset.cubeState).toBe('sleeping');
  });

  it('asks for the 0.6× breath while asleep, and nothing awake', async () => {
    const view = await mount();
    expect(view.draw({ pose: pose(), mouth: 1, amplitude: 1, dt: FRAME_MS })).toBeUndefined();
    view.setTarget('sleeping', '-.-');
    expect(view.draw({ pose: pose(), mouth: 1, amplitude: 1, dt: FRAME_MS })).toEqual({ breathRate: 0.6 });
  });

  it('asks for the wake blink once, when the roll back from sleep has landed', async () => {
    const view = await mount();
    view.setTarget('sleeping', '-.-');
    view.draw({ pose: pose(), mouth: 1, amplitude: 1, dt: FRAME_MS }); // asleep, and the loop drives it
    const asks: Array<ReturnType<AvatarView['draw']>> = [];
    view.setTarget('idle', '•ᴗ•');
    let turnMs = 0;
    for (let t = 0; t < ROLL_STATE_MS * 1.2 + 200; t += FRAME_MS) {
      asks.push(view.draw({ pose: pose(), mouth: 1, amplitude: 1, dt: FRAME_MS }));
      turnMs ||= view.rolls.rolling?.ms ?? 0;
    }
    const blinks = asks.map((a, i) => (a?.blink ? i : -1)).filter((i) => i >= 0);
    expect(blinks).toHaveLength(1);
    // Not before the roll lands: the sueño face (line eyes) is still on, or the body still turning.
    expect(turnMs).toBeGreaterThan(0);
    expect(blinks[0]! * FRAME_MS).toBeGreaterThanOrEqual(turnMs);
    expect(root.dataset.glyph).toBe('•ᴗ•');
  });
});

describe('the loader\'s spin', () => {
  it('the face follows the spin\'s turn: down towards the centre with a small wobble, up again once the turn is whole', async () => {
    const view = await mount();
    const planeY = () => Number(/translate\(-50%, -50%\) translate\([^,]+, (-?[\d.]+)cqw\)/.exec(plane().style.transform)?.[1]);
    const rollDeg = () => Number(/rotateZ\((-?[\d.]+)deg\)/.exec(plane().style.transform)?.[1] ?? 0);
    let spun = 0;
    const spin = (ms: number) => {
      const n = Math.round(ms / FRAME_MS);
      for (let i = 0; i < n; i++) view.draw({ pose: pose(), mouth: 1, amplitude: 1, dt: FRAME_MS });
      spun += n * FRAME_MS;
    };
    frames(view, 200);
    expect(planeY()).toBe(0);
    view.setSpin(true);
    expect(root.dataset.spin).toBe('');
    // It starts from rest: no jump on the first frame.
    spin(FRAME_MS);
    expect(planeY()).toBeLessThan(0.05);
    // Half a turn: all the way down.
    spin(CUBE_SPIN_PERIOD_MS / 2 - FRAME_MS);
    expect(planeY()).toBeCloseTo(faceSpinPose((spun % CUBE_SPIN_PERIOD_MS) / CUBE_SPIN_PERIOD_MS).drop, 3);
    expect(planeY()).toBeGreaterThan(FACE_SPIN_DROP * 0.99);
    // A third of a turn into the next: part way down and rolled the measured way (counter-clockwise first).
    spin(CUBE_SPIN_PERIOD_MS / 2 + CUBE_SPIN_PERIOD_MS / 3);
    expect(planeY()).toBeGreaterThan(FACE_SPIN_DROP * 0.6);
    expect(rollDeg()).toBeLessThan(-FACE_SPIN_ROLL_DEG * 0.95);
    // Stopped part way: it finishes its turn, the face still following it, no jump…
    view.setSpin(false);
    spin(FRAME_MS);
    expect(planeY()).toBeGreaterThan(0.5);
    expect(root.dataset.spin).toBe('');
    // …and is up again, exactly at rest, once the turn is whole.
    frames(view, (2 * CUBE_SPIN_PERIOD_MS) / 3);
    expect(planeY()).toBe(0);
    expect(rollDeg()).toBe(0);
    expect(root.dataset.spin).toBeUndefined();
  });

  it('under reduced motion (the loop never drives it) the body stands still in the state\'s colour', async () => {
    const { view, root: box } = setup({ shape: 'cubo', reduced: true });
    root = box;
    await settle();
    view.setSpin(true);
    view.setTarget('thinking', '•ᴗ•');
    expect(view.drawing).toBe('silhouette');
    expect(hull().getAttribute('fill')).toBe(colourOf('thinking'));
    expect(plane().style.transform).toBe(restPlane());
  });
});

describe('the talking mouth (feedback after a live call: "the mouth moves little")', () => {
  const mouthPath = () => q<SVGPathElement>('.cube-mouth path');
  const talk = (view: AvatarView, mouth: number, amplitude = 1, ms = 50) => {
    for (let t = 0; t < ms - 1e-9; t += FRAME_MS) view.draw({ pose: pose(), mouth, amplitude, dt: FRAME_MS });
  };
  /** The lowest y the mouth path reaches, mouth units. */
  const lowest = () => Math.max(...(mouthPath().getAttribute('d')!.match(/-?[\d.]+/g) ?? []).map(Number)
    .filter((_, i) => i % 2 === 1));

  it('opens the flat mouth on an a: a filled opening as deep as MOUTH_OPEN_DEPTH, the stroke as drawn', async () => {
    const view = await mount('speaking', '•_•');
    const width = mouthPath().getAttribute('stroke-width');
    talk(view, 1);
    expect(mouthPath().getAttribute('fill')).toBe('none');
    const rest = lowest();
    talk(view, MOUTH_OPEN.a);
    expect(mouthPath().getAttribute('fill')).toBe('currentColor');
    expect(mouthPath().getAttribute('d')).toMatch(/Z$/);
    expect(lowest() - rest).toBeCloseTo(MOUTH_OPEN_DEPTH, 1);
    expect(mouthPath().getAttribute('stroke-width')).toBe(width);
    expect(q<SVGGElement>('.cube-mouth').style.transform).toBe('');
  });

  it('opens less in the header (its amplitude) and closes on a labial, narrower', async () => {
    const view = await mount('speaking', '•_•');
    talk(view, 1);
    const rest = lowest();
    talk(view, MOUTH_OPEN.a, 0.6);
    expect(lowest() - rest).toBeCloseTo(0.6 * MOUTH_OPEN_DEPTH, 1);
    talk(view, MOUTH_OPEN.labial, 1);
    expect(mouthPath().getAttribute('fill')).toBe('none');
    expect(mouthPath().getAttribute('d')).toBe('M-3.5,2 L3.5,2');
  });

  it('goes back to the drawing at rest, and a new glyph mounts closed', async () => {
    const view = await mount('speaking', '•_•');
    talk(view, MOUTH_OPEN.a);
    view.rest();
    expect(mouthPath().getAttribute('fill')).toBe('none');
    expect(mouthPath().getAttribute('d')).toBe('M-5,2 L5,2');
    talk(view, MOUTH_OPEN.a);
    view.setTarget('speaking', '•ᴗ•');
    view.rest();
    expect(mouthPath().getAttribute('fill')).toBe('none');
    expect(mouthPath().getAttribute('d')).toBe(MOUTHS['ᴗ']![0]!.attrs.d);
  });

  it('opens a dot into an oval, taller than wide', async () => {
    const view = await mount('speaking', '°.°');
    talk(view, MOUTH_OPEN.a);
    const dot = q<SVGEllipseElement>('.cube-mouth ellipse');
    expect(Number(dot.getAttribute('ry'))).toBeCloseTo(2.8 + MOUTH_OPEN_DEPTH / 2, 1);
    expect(Number(dot.getAttribute('rx'))).toBeCloseTo(2.8 + MOUTH_OPEN_DEPTH * MOUTH_OVAL_WIDEN, 1);
  });

  it('keeps MindFace\'s scaleY on a mouth set as text (no geometry to open)', async () => {
    const view = await mount('speaking', '•ω•');
    talk(view, MOUTH_OPEN.a);
    expect(q<SVGGElement>('.cube-mouth').style.transform).toMatch(/^scaleY\(1\.\d+\)$/);
    view.rest();
    expect(q<SVGGElement>('.cube-mouth').style.transform).toBe('');
  });

  it('composites the mouth as one layer, so its opening and its stroke never double the alpha', async () => {
    await mount('speaking', '•_•');
    expect(q<SVGGElement>('.cube-mouth').getAttribute('opacity')).toBe(String(FEATURE_ALPHA));
    expect(plane().style.getPropertyValue('--cube-feature-solid')).toBe(rgbCss(featureOf(hexToRgb(DEFAULT_PALETTE.speaking.body))));
  });
});
