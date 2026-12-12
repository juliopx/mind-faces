// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PARTS_WIDTH_EM, motionScale } from '../src/core/faceGeometry.js';
import {
  MIN_FRAME_GAP_MS, createFaceLoop, faceLoop, headTransform, resetFaceLoop, type FaceLoop, type FaceLoopEnv,
  type RigDrawRequest, type RigElements, type RigFrame, type RigMeasure, type RigRenderer,
} from '../src/cube/faceLoop.js';
import { FaceMotion } from '../src/core/faceMotion.js';
import { DRIFT_MAX_DEG, FRAME_MS, HEAD_ENVELOPE_DEG } from '../src/core/motionConstants.js';
import { seededRandom } from '../src/core/random.js';
import { STATE_DWELL_MS, type FaceState } from '../src/core/faceState.js';

/*
 * The shared face loop: one rAF for every live face, only while one is rendered,
 * the tab is visible and motion is allowed; neutral transforms whenever it stops; MF's
 * state reactions with the exit dwell on speaking; capped at 60 fps and dt-based.
 */

class FakeEnv implements FaceLoopEnv {
  time = 0;
  reduced = false;
  isHidden = false;
  shown: FaceState = 'idle';
  frames = new Map<number, (time: number) => void>();
  requested = 0;
  private nextId = 1;
  private environment = new Set<() => void>();
  private states = new Set<() => void>();
  resize = new Map<HTMLElement, () => void>();
  measures = new Map<HTMLElement, RigMeasure>();
  random: () => number;

  constructor(seed = 1) { this.random = seededRandom(seed); }

  requestFrame(callback: (time: number) => void) { const id = this.nextId++; this.requested++; this.frames.set(id, callback); return id; }
  cancelFrame(id: number) { this.frames.delete(id); }
  now() { return this.time; }
  reducedMotion() { return this.reduced; }
  hidden() { return this.isHidden; }
  onEnvironmentChange(listener: () => void) { this.environment.add(listener); return () => { this.environment.delete(listener); }; }
  state() { return this.shown; }
  onStateChange(listener: () => void) { this.states.add(listener); return () => { this.states.delete(listener); }; }
  measure(elements: Pick<RigElements, 'face'>): RigMeasure {
    return this.measures.get(elements.face) ?? { rendered: true, fontPx: 20, widthEm: PARTS_WIDTH_EM };
  }
  observeResize(element: HTMLElement, listener: () => void) { this.resize.set(element, listener); return () => { this.resize.delete(element); }; }

  /** Run the pending frames every `step` ms for `ms` ms. */
  advance(ms: number, step = FRAME_MS) {
    const end = this.time + ms;
    while (this.time + step <= end + 1e-9) {
      this.time += step;
      const callbacks = [...this.frames.values()];
      this.frames.clear();
      for (const callback of callbacks) callback(this.time);
    }
  }
  /** Run the pending frames once, at exactly `time`. */
  frameAt(time: number) {
    this.time = time;
    const callbacks = [...this.frames.values()];
    this.frames.clear();
    for (const callback of callbacks) callback(time);
  }
  setState(state: FaceState) { this.shown = state; for (const listener of this.states) listener(); }
  notifyAgain() { for (const listener of this.states) listener(); }
  setReduced(on: boolean) { this.reduced = on; for (const listener of this.environment) listener(); }
  setHidden(on: boolean) { this.isHidden = on; for (const listener of this.environment) listener(); }
}

function rigElements(): RigElements {
  const make = () => document.createElement('span');
  return { face: make(), head: make(), left: make(), mouth: make(), right: make(), plain: make() };
}

const transforms = (rig: RigElements) => [rig.head, rig.left, rig.mouth, rig.right, rig.plain].map((e) => e.style.transform);
const angle = (transform: string, axis: 'X' | 'Y' | 'Z') => Number(new RegExp(`rotate${axis}\\((-?[\\d.]+)deg\\)`).exec(transform)?.[1] ?? NaN);

let loop: FaceLoop | null = null;
afterEach(() => { loop?.dispose(); loop = null; vi.restoreAllMocks(); });

describe('when the loop runs', () => {
  it('requests no frame under reduced motion, and writes nothing', () => {
    const env = new FakeEnv(); env.reduced = true;
    loop = createFaceLoop(env);
    const rig = rigElements();
    loop.register(rig, { size: 'md', layout: 'parts', knocked: false });
    env.advance(500);
    expect(env.requested).toBe(0);
    expect(loop.running).toBe(false);
    expect(transforms(rig).every((t) => t === '')).toBe(true);
  });

  it('requests no frame while the tab is hidden; starts when it shows, stops (neutral) when it hides', () => {
    const env = new FakeEnv(); env.isHidden = true;
    loop = createFaceLoop(env);
    const rig = rigElements();
    loop.register(rig, { size: 'md', layout: 'parts', knocked: false });
    expect(env.requested).toBe(0);
    env.setHidden(false);
    expect(loop.running).toBe(true);
    env.advance(3000);
    expect(rig.head.style.transform).toMatch(/rotateX/);
    env.setHidden(true);
    expect(loop.running).toBe(false);
    expect(env.frames.size).toBe(0);
    expect(transforms(rig).every((t) => t === '')).toBe(true);
  });

  it('resets every transform the moment reduced motion turns on, even mid-blink', () => {
    const env = new FakeEnv();
    loop = createFaceLoop(env);
    const rig = rigElements();
    loop.register(rig, { size: 'lg', layout: 'parts', knocked: false });
    env.advance(200);
    env.setState('listening'); // a transition blinks on the next frame
    env.advance(FRAME_MS * 3);
    expect(rig.left.style.transform).toMatch(/scaleY\(0\.\d+\)/);
    env.setReduced(true);
    expect(transforms(rig)).toEqual(['', '', '', '', '']);
    expect(env.frames.size).toBe(0);
  });

  it('skips a face that is not rendered (the loader behind `hidden`), and runs only for rendered ones', () => {
    const env = new FakeEnv();
    loop = createFaceLoop(env);
    const hiddenRig = rigElements();
    env.measures.set(hiddenRig.face, { rendered: false, fontPx: 0, widthEm: 0 });
    loop.register(hiddenRig, { size: 'lg', layout: 'parts', knocked: false });
    expect(env.requested).toBe(0);
    const shown = rigElements();
    loop.register(shown, { size: 'md', layout: 'parts', knocked: false });
    env.advance(3000);
    expect(shown.head.style.transform).not.toBe('');
    expect(transforms(hiddenRig).every((t) => t === '')).toBe(true);
    // The hidden face appears (a resize): it joins from the rest pose.
    env.measures.delete(hiddenRig.face);
    env.resize.get(hiddenRig.face)!();
    env.advance(FRAME_MS);
    expect(hiddenRig.head.style.transform).toMatch(/^translateY\(/);
  });

  it('stops and clears a face when it is unregistered, and the loop with its last face', () => {
    const env = new FakeEnv();
    loop = createFaceLoop(env);
    const rig = rigElements();
    const handle = loop.register(rig, { size: 'md', layout: 'parts', knocked: false });
    env.advance(500);
    handle.unregister();
    expect(loop.running).toBe(false);
    expect(env.frames.size).toBe(0);
    expect(transforms(rig).every((t) => t === '')).toBe(true);
  });
});

describe('the state reactions', () => {
  it('blinks on every transition, looks at the camera on idle and listening, speaks on speaking', () => {
    const env = new FakeEnv();
    loop = createFaceLoop(env);
    loop.register(rigElements(), { size: 'md', layout: 'parts', knocked: false });
    const blink = vi.spyOn(FaceMotion.prototype, 'triggerBlink');
    const look = vi.spyOn(FaceMotion.prototype, 'lookAtCamera');
    const speak = vi.spyOn(FaceMotion.prototype, 'setSpeaking');
    env.advance(100);
    env.setState('thinking');
    expect([blink.mock.calls.length, look.mock.calls.length]).toEqual([1, 0]);
    env.setState('listening');
    expect(look).toHaveBeenLastCalledWith(2000);
    env.setState('speaking');
    expect(speak).toHaveBeenLastCalledWith(true);
    env.setState('idle'); // held by the exit dwell
    expect(blink).toHaveBeenCalledTimes(3);
    env.advance(STATE_DWELL_MS + FRAME_MS);
    expect(speak).toHaveBeenLastCalledWith(false);
    expect(blink).toHaveBeenCalledTimes(4);
    expect(look).toHaveBeenCalledTimes(2);
    expect(loop.faceState).toBe('idle');
  });

  it('dedupes: the store notifies on every channel write, an unchanged state does nothing', () => {
    const env = new FakeEnv();
    loop = createFaceLoop(env);
    loop.register(rigElements(), { size: 'md', layout: 'parts', knocked: false });
    const blink = vi.spyOn(FaceMotion.prototype, 'triggerBlink');
    env.notifyAgain(); env.notifyAgain();
    expect(blink).not.toHaveBeenCalled();
  });

  it('blinks on request, on every live face (the face waking from sueño)', () => {
    const env = new FakeEnv();
    loop = createFaceLoop(env);
    loop.register(rigElements(), { size: 'md', layout: 'parts', knocked: false });
    loop.register(rigElements(), { size: 'lg', layout: 'parts', knocked: false });
    const blink = vi.spyOn(FaceMotion.prototype, 'triggerBlink');
    loop.blink();
    expect(blink).toHaveBeenCalledTimes(2);
  });

  it('suppresses blink storms between sentences: speaking ↔ thinking flips within the dwell change nothing', () => {
    const env = new FakeEnv();
    loop = createFaceLoop(env);
    loop.register(rigElements(), { size: 'md', layout: 'parts', knocked: false });
    env.setState('speaking');
    const blink = vi.spyOn(FaceMotion.prototype, 'triggerBlink');
    const speak = vi.spyOn(FaceMotion.prototype, 'setSpeaking');
    for (let i = 0; i < 15; i++) {
      env.setState('thinking'); env.advance(300);
      env.setState('speaking'); env.advance(200);
    }
    expect(blink).not.toHaveBeenCalled();
    expect(speak).not.toHaveBeenCalled();
    expect(loop.faceState).toBe('speaking');
    // A real end of speech (longer than the dwell) is one transition.
    env.setState('thinking');
    env.advance(STATE_DWELL_MS - 50);
    expect(blink).not.toHaveBeenCalled();
    env.advance(100);
    expect(blink).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledWith(false);
  });

  it('holds the speaking face through a gap longer than the dwell while a voice turn is live', () => {
    const env = new FakeEnv();
    loop = createFaceLoop(env);
    loop.register(rigElements(), { size: 'md', layout: 'parts', knocked: false });
    env.setState('speaking');
    loop.holdSpeaking(true);
    const blink = vi.spyOn(FaceMotion.prototype, 'triggerBlink');
    const speak = vi.spyOn(FaceMotion.prototype, 'setSpeaking');
    for (let i = 0; i < 4; i++) {
      env.setState('thinking'); env.advance(STATE_DWELL_MS * 3); // a gap far longer than the dwell
      env.setState('speaking'); env.advance(200);
    }
    expect(blink).not.toHaveBeenCalled();
    expect(speak).not.toHaveBeenCalled();
    expect(loop.faceState).toBe('speaking');
  });

  it('ends the speech mode when the voice turn ends: mouth shut, the state that is shown now', () => {
    const env = new FakeEnv();
    loop = createFaceLoop(env);
    loop.register(rigElements(), { size: 'md', layout: 'parts', knocked: false });
    env.setState('speaking');
    loop.holdSpeaking(true);
    loop.mouthWord('hola');
    env.setState('thinking'); env.advance(STATE_DWELL_MS * 2);
    expect(loop.faceState).toBe('speaking');
    const speak = vi.spyOn(FaceMotion.prototype, 'setSpeaking');
    const blink = vi.spyOn(FaceMotion.prototype, 'triggerBlink');
    loop.holdSpeaking(false);
    expect(speak).toHaveBeenCalledWith(false);
    expect(blink).toHaveBeenCalledTimes(1);
    expect(loop.faceState).toBe('thinking');
  });

  it('releasing the hold while speaking is still shown changes nothing; the dwell applies later', () => {
    const env = new FakeEnv();
    loop = createFaceLoop(env);
    loop.register(rigElements(), { size: 'md', layout: 'parts', knocked: false });
    env.setState('speaking');
    loop.holdSpeaking(true);
    const speak = vi.spyOn(FaceMotion.prototype, 'setSpeaking');
    loop.holdSpeaking(false);
    expect(speak).not.toHaveBeenCalled();
    env.setState('thinking'); env.advance(STATE_DWELL_MS + FRAME_MS * 2);
    expect(speak).toHaveBeenCalledWith(false);
  });

  it('follows the state at once when the loop is not running (reduced motion) as the hold is released', () => {
    const env = new FakeEnv();
    env.reduced = true;
    loop = createFaceLoop(env);
    loop.register(rigElements(), { size: 'md', layout: 'parts', knocked: false });
    env.setState('speaking');
    loop.holdSpeaking(true);
    env.setState('thinking');
    loop.holdSpeaking(false);
    expect(loop.faceState).toBe('thinking');
  });

  it('a voice call becoming ready (its state goes to listening) looks at the camera, MF\'s wake', () => {
    const env = new FakeEnv();
    env.shown = 'thinking'; // a call starts as thinking while it prepares
    loop = createFaceLoop(env);
    loop.register(rigElements(), { size: 'md', layout: 'parts', knocked: false });
    const look = vi.spyOn(FaceMotion.prototype, 'lookAtCamera');
    env.setState('listening');
    expect(look).toHaveBeenCalledWith(2000);
  });

  it('a face that starts while Mind speaks starts in speech mode, with no blink', () => {
    const env = new FakeEnv();
    env.shown = 'speaking';
    const speak = vi.spyOn(FaceMotion.prototype, 'setSpeaking');
    const blink = vi.spyOn(FaceMotion.prototype, 'triggerBlink');
    loop = createFaceLoop(env);
    loop.register(rigElements(), { size: 'md', layout: 'parts', knocked: false });
    expect(speak).toHaveBeenCalledWith(true);
    expect(blink).not.toHaveBeenCalled();
  });
});

describe('frames and dt', () => {
  it('draws at most 60 frames a second on a 120 Hz screen', () => {
    const env = new FakeEnv();
    loop = createFaceLoop(env);
    loop.register(rigElements(), { size: 'md', layout: 'parts', knocked: false });
    const tick = vi.spyOn(FaceMotion.prototype, 'tick');
    env.advance(1000, 1000 / 120);
    expect(tick.mock.calls.length).toBeGreaterThanOrEqual(59);
    expect(tick.mock.calls.length).toBeLessThanOrEqual(61);
  });

  it('never drops a frame at 60 Hz when the timestamps jitter or are coarsened (Safari)', () => {
    expect(MIN_FRAME_GAP_MS).toBeCloseTo(12.5);
    const env = new FakeEnv();
    loop = createFaceLoop(env);
    loop.register(rigElements(), { size: 'md', layout: 'parts', knocked: false });
    const tick = vi.spyOn(FaceMotion.prototype, 'tick');
    // 60 Hz frames reported to the whole millisecond with ±1.5 ms of jitter: gaps of 13-20 ms,
    // which the old 1 ms tolerance (15.7 ms) skipped every other time.
    let time = 0;
    for (let i = 1; i <= 60; i++) {
      time = Math.round(i * FRAME_MS + (i % 2 === 0 ? 1.5 : -1.5));
      env.frameAt(time);
    }
    expect(tick).toHaveBeenCalledTimes(60);
  });

  it('converges alike at 30 fps and 60 fps (Low Power Mode vs ProMotion)', () => {
    const run = (fps: number) => {
      const env = new FakeEnv(7);
      env.shown = 'speaking'; // no per-frame draws: both rates draw the same random sequence
      const face = createFaceLoop(env);
      const rig = rigElements();
      env.measures.set(rig.face, { rendered: true, fontPx: 64, widthEm: PARTS_WIDTH_EM });
      face.register(rig, { size: 'xl', layout: 'parts', knocked: false });
      const out = new Map<number, string>();
      env.advance(1000 / 30, 1000 / 30); // both take their first frame at the same moment
      for (let i = 0; i < fps * 6; i++) {
        env.advance(1000 / fps, 1000 / fps);
        out.set(Math.round(env.time), rig.head.style.transform);
      }
      face.dispose();
      return out;
    };
    const slow = run(30);
    const fast = run(60);
    let compared = 0;
    for (const [t, transform] of slow) {
      const other = fast.get(t);
      if (other === undefined || t < 1000) continue;
      compared++;
      for (const axis of ['X', 'Y'] as const) expect(Math.abs(angle(transform, axis) - angle(other, axis))).toBeLessThan(1e-3);
    }
    expect(compared).toBeGreaterThan(100);
  });
});

describe('what the loop writes', () => {
  it('scales MF\'s motion to the size: the header face turns at most 0.6 of the envelope', () => {
    const env = new FakeEnv(3);
    loop = createFaceLoop(env);
    const rig = rigElements();
    loop.register(rig, { size: 'md', layout: 'parts', knocked: false });
    let maxY = 0;
    for (let i = 0; i < 60 * 60; i++) {
      env.advance(FRAME_MS);
      if (i % 300 === 0) env.setState(i % 600 === 0 ? 'listening' : 'idle');
      maxY = Math.max(maxY, Math.abs(angle(rig.head.style.transform, 'Y')));
    }
    expect(maxY).toBeGreaterThan(1);
    expect(maxY).toBeLessThanOrEqual((HEAD_ENVELOPE_DEG.y + DRIFT_MAX_DEG.y) * 0.6 + 1e-3);
  });

  it('writes the pivot transform: breath, then the turn about the point behind the glyph', () => {
    const pose = { rotX: 1, rotY: -2, rotZ: 0.5, breathEm: 0.05, leftEyeX: 0, rightEyeX: 0, eyeY: 0, eyeScaleY: 1 };
    expect(headTransform(pose, 0.5)).toBe('translateY(0.025em) translateZ(var(--face-pivot-depth)) '
      + 'perspective(var(--face-perspective)) translateZ(calc(-1 * var(--face-pivot-depth))) '
      + 'rotateX(0.5deg) rotateY(-1deg) rotateZ(0.25deg)');
  });

  it('holds a knocked face still and keeps its mouth shut', () => {
    const env = new FakeEnv();
    loop = createFaceLoop(env);
    const rig = rigElements();
    loop.register(rig, { size: 'lg', layout: 'parts', knocked: true });
    loop.babble(true);
    env.advance(5000);
    expect(angle(rig.head.style.transform, 'X')).toBe(0);
    expect(angle(rig.head.style.transform, 'Y')).toBe(0);
    expect(rig.head.style.transform).toMatch(/^translateY\(0em\)/);
    expect(rig.left.style.transform).toBe('translate(0em, 0em) scaleY(1)');
    expect(rig.mouth.style.transform).toBe('scaleY(1)');
  });

  it('leaves knock and recovery to the rig\'s mode: the error state adds no blink or look-at-camera', () => {
    const lookAtCamera = vi.spyOn(FaceMotion.prototype, 'lookAtCamera');
    const triggerBlink = vi.spyOn(FaceMotion.prototype, 'triggerBlink');
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      lookAtCamera.mockClear(); triggerBlink.mockClear();
      const env = new FakeEnv(seed);
      loop = createFaceLoop(env);
      const rig = rigElements();
      const handle = loop.register(rig, { size: 'lg', layout: 'parts', knocked: false });
      env.advance(3000);
      lookAtCamera.mockClear(); triggerBlink.mockClear();
      // The page turns to the error theme and the face is knocked: both land together.
      env.setState('error');
      handle.update({ size: 'lg', layout: 'parts', knocked: true });
      env.advance(4000);
      expect(angle(rig.head.style.transform, 'X')).toBe(0);
      env.setState('idle');
      handle.update({ size: 'lg', layout: 'parts', knocked: false });
      expect(lookAtCamera, `seed ${seed}`).not.toHaveBeenCalled();
      expect(triggerBlink, `seed ${seed}`).not.toHaveBeenCalled();
      // The head move comes in rand(600, 1800) ms: nothing turns the head sooner.
      const back = env.time;
      let early = 0;
      while (env.time - back < 590) {
        env.advance(FRAME_MS);
        early = Math.max(early, Math.abs(angle(rig.head.style.transform, 'X')), Math.abs(angle(rig.head.style.transform, 'Y')));
      }
      expect(early, `seed ${seed}`).toBeLessThan(0.5);
      loop.dispose();
    }
    loop = null;
  });

  it('moves the mouth only while a driver talks, and closes it when Mind stops speaking', () => {
    const env = new FakeEnv();
    loop = createFaceLoop(env);
    const rig = rigElements();
    loop.register(rig, { size: 'lg', layout: 'parts', knocked: false });
    env.advance(200);
    expect(rig.mouth.style.transform).toBe('scaleY(1)');
    env.setState('speaking');
    loop.babble(true);
    const openings = new Set<string>();
    for (let i = 0; i < 60; i++) { env.advance(FRAME_MS); openings.add(rig.mouth.style.transform); }
    expect(openings.size).toBeGreaterThan(10);
    env.setState('idle');
    env.advance(STATE_DWELL_MS + 2 * FRAME_MS);
    expect(rig.mouth.style.transform).toBe('scaleY(1)');
  });

  it('moves only the head of the plain fallback: its text never blinks, looks or talks', () => {
    const env = new FakeEnv();
    loop = createFaceLoop(env);
    const rig = rigElements();
    loop.register(rig, { size: 'lg', layout: 'plain', knocked: false });
    env.setState('speaking');
    loop.babble(true);
    env.advance(4000);
    expect(rig.head.style.transform).toMatch(/rotateY/);
    expect([rig.left, rig.mouth, rig.right, rig.plain].map((e) => e.style.transform)).toEqual(['', '', '', '']);
  });

  it('reaches every live face with the drivers, never a still one', () => {
    const env = new FakeEnv();
    loop = createFaceLoop(env);
    loop.register(rigElements(), { size: 'md', layout: 'parts', knocked: false });
    const notRendered = rigElements();
    env.measures.set(notRendered.face, { rendered: false, fontPx: 0, widthEm: 0 });
    loop.register(notRendered, { size: 'lg', layout: 'parts', knocked: false });
    const word = vi.spyOn(FaceMotion.prototype, 'onSpeechBoundary');
    loop.speechBoundary('muy', 'muy');
    // Two faces registered, one of them not rendered: only the live one hears the word.
    expect(word).toHaveBeenCalledTimes(1);
  });

  it('keeps the mouth drivers across a hide and show, reduced motion, and a face that joins mid-reply', () => {
    const env = new FakeEnv();
    loop = createFaceLoop(env);
    const first = rigElements();
    loop.register(first, { size: 'lg', layout: 'parts', knocked: false });
    env.setState('speaking');
    loop.babble(true);
    const talking = (rig: RigElements) => {
      const openings = new Set<string>();
      for (let i = 0; i < 40; i++) { env.advance(FRAME_MS); openings.add(rig.mouth.style.transform); }
      return openings.size > 5;
    };
    expect(talking(first)).toBe(true);
    env.setHidden(true);
    expect(first.mouth.style.transform).toBe('');
    env.setHidden(false);
    expect(talking(first)).toBe(true);
    env.setReduced(true);
    env.setReduced(false);
    expect(talking(first)).toBe(true);
    const late = rigElements();
    loop.register(late, { size: 'md', layout: 'parts', knocked: false });
    expect(talking(late)).toBe(true);
    // A word (voice) replaces the babble and is picked up the same way.
    loop.mouthWord('mamá');
    env.setHidden(true); env.setHidden(false);
    env.advance(FRAME_MS * 3);
    expect(first.mouth.style.transform).not.toBe('scaleY(1)');
    // Once Mind stops speaking, a face that shows again stays shut.
    env.setState('idle');
    env.advance(STATE_DWELL_MS + 2 * FRAME_MS);
    env.setHidden(true); env.setHidden(false);
    env.advance(FRAME_MS * 10);
    expect(first.mouth.style.transform).toBe('scaleY(1)');
  });

  it('forgets the babble when Mind stops speaking while the tab is hidden', () => {
    const env = new FakeEnv();
    loop = createFaceLoop(env);
    const rig = rigElements();
    loop.register(rig, { size: 'lg', layout: 'parts', knocked: false });
    env.setState('speaking');
    loop.babble(true);
    env.advance(FRAME_MS * 10);
    expect(rig.mouth.style.transform).not.toBe('scaleY(1)');
    env.setHidden(true);
    env.setState('idle'); // the reply ends while the loop is stopped
    env.setHidden(false);
    const openings = new Set<string>();
    for (let i = 0; i < 40; i++) { env.advance(FRAME_MS); openings.add(rig.mouth.style.transform); }
    expect([...openings]).toEqual(['scaleY(1)']);
  });

  it('picks the speech mode and the mouth up again when a face recovers from knocked while Mind speaks', () => {
    const env = new FakeEnv();
    env.shown = 'speaking';
    loop = createFaceLoop(env);
    const rig = rigElements();
    const handle = loop.register(rig, { size: 'lg', layout: 'parts', knocked: false });
    loop.babble(true);
    handle.update({ knocked: true });
    env.advance(500);
    expect(rig.mouth.style.transform).toBe('scaleY(1)');
    const speak = vi.spyOn(FaceMotion.prototype, 'setSpeaking');
    handle.update({ knocked: false });
    expect(speak).toHaveBeenCalledWith(true);
    const openings = new Set<string>();
    for (let i = 0; i < 40; i++) { env.advance(FRAME_MS); openings.add(rig.mouth.style.transform); }
    expect(openings.size).toBeGreaterThan(5);
  });

  it('eases a risen amplitude in over a few frames and applies a fall at once (containment never waits)', () => {
    const env = new FakeEnv();
    loop = createFaceLoop(env);
    const rig = rigElements();
    env.measures.set(rig.face, { rendered: true, fontPx: 20, widthEm: PARTS_WIDTH_EM });
    const handle = loop.register(rig, { size: 'xl', layout: 'parts', knocked: false });
    expect(handle.amplitude).toBe(0.6); // a face that goes live starts at its amplitude
    env.advance(100);
    env.measures.set(rig.face, { rendered: true, fontPx: 64, widthEm: PARTS_WIDTH_EM });
    handle.measure();
    expect(handle.amplitude).toBe(0.6);
    env.advance(FRAME_MS);
    expect(handle.amplitude).toBeGreaterThan(0.6);
    expect(handle.amplitude).toBeLessThan(0.75);
    env.advance(FRAME_MS * 30);
    expect(handle.amplitude).toBe(1);
    env.measures.set(rig.face, { rendered: true, fontPx: 20, widthEm: PARTS_WIDTH_EM });
    handle.measure();
    expect(handle.amplitude).toBe(0.6);
  });
});

describe('the page\'s loop (faceLoop(), the browser environment)', () => {
  afterEach(() => {
    resetFaceLoop();
    vi.unstubAllGlobals();
    delete (document as { hidden?: boolean }).hidden;
  });

  it('stops and empties the transforms on a hidden tab and on reduced motion turning on', () => {
    let hidden = false;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    const media = { matches: false, listeners: new Set<() => void>(),
      addEventListener(_type: string, listener: () => void) { this.listeners.add(listener); },
      removeEventListener(_type: string, listener: () => void) { this.listeners.delete(listener); } };
    vi.stubGlobal('matchMedia', vi.fn(() => media));
    const frames = new Map<number, FrameRequestCallback>();
    let nextId = 1;
    vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => {
      frames.set(nextId, callback); return nextId++;
    }));
    vi.stubGlobal('cancelAnimationFrame', vi.fn((id: number) => { frames.delete(id); }));
    let now = 0;
    const run = (count: number) => {
      for (let i = 0; i < count; i++) {
        now += FRAME_MS;
        const callbacks = [...frames.values()]; frames.clear();
        for (const callback of callbacks) callback(now);
      }
    };
    const rig = rigElements();
    rig.face.style.fontSize = '20px';
    rig.face.getClientRects = () => [new DOMRect(0, 0, 40, 35)] as unknown as DOMRectList;
    resetFaceLoop();
    const handle = faceLoop().register(rig, { size: 'md', layout: 'parts', knocked: false });
    expect(faceLoop().running).toBe(true);
    run(10);
    expect(rig.head.style.transform).toMatch(/rotateX/);

    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(faceLoop().running).toBe(false);
    expect(frames.size).toBe(0);
    expect(transforms(rig).every((t) => t === '')).toBe(true);

    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    run(10);
    expect(rig.head.style.transform).toMatch(/rotateX/);

    media.matches = true;
    for (const listener of media.listeners) listener();
    expect(faceLoop().running).toBe(false);
    expect(frames.size).toBe(0);
    expect(transforms(rig).every((t) => t === '')).toBe(true);
    handle.unregister();
  });
});

describe('a look target for one face (the loader follows the pointer)', () => {
  it('reaches only the face whose handle it is given, and turns it to the target', () => {
    const env = new FakeEnv();
    loop = createFaceLoop(env);
    const a = rigElements();
    const b = rigElements();
    env.measures.set(a.face, { rendered: true, fontPx: 64, widthEm: PARTS_WIDTH_EM });
    env.measures.set(b.face, { rendered: true, fontPx: 64, widthEm: PARTS_WIDTH_EM });
    const ha = loop.register(a, { size: 'xl', layout: 'parts', knocked: false });
    loop.register(b, { size: 'xl', layout: 'parts', knocked: false });
    env.advance(FRAME_MS);
    for (let i = 0; i < 6; i++) { ha.lookAt(1, 0); env.advance(300); }
    expect(angle(a.head.style.transform, 'Y')).toBeGreaterThan(8);
    expect(Math.abs(angle(b.head.style.transform, 'Y'))).toBeLessThan(8);
  });
});

describe('a face that draws itself (the cube renderer seam)', () => {
  class FakeRenderer implements RigRenderer {
    frames: RigFrame[] = [];
    rests = 0;
    designPx = vi.fn((fontPx: number) => fontPx * 0.5);
    draw(frame: RigFrame) { this.frames.push(frame); }
    rest() { this.rests++; }
  }
  const target = (renderer: RigRenderer) => {
    const face = document.createElement('span');
    return { face, head: face, renderer };
  };

  it('hands every frame to the renderer and writes no CSS transform of its own', () => {
    const env = new FakeEnv();
    loop = createFaceLoop(env);
    const renderer = new FakeRenderer();
    const t = target(renderer);
    loop.register(t, { size: 'md', layout: 'parts', knocked: false });
    env.advance(FRAME_MS * 30);
    expect(renderer.frames).toHaveLength(30);
    expect(renderer.frames[1]!.dt).toBeCloseTo(FRAME_MS, 6);
    expect(renderer.frames[0]!.mouth).toBe(1);
    expect(t.face.style.transform).toBe('');
  });

  it('takes the amplitude from the font size alone (the renderer owns its containment), the floors from its scale', () => {
    const env = new FakeEnv();
    loop = createFaceLoop(env);
    const renderer = new FakeRenderer();
    const t = target(renderer);
    // A width that would make the glyph rig turn less: ignored for a renderer.
    env.measures.set(t.face, { rendered: true, fontPx: 20, widthEm: 9.6 });
    loop.register(t, { size: 'md', layout: 'parts', knocked: false });
    env.advance(FRAME_MS * 3);
    expect(renderer.frames.at(-1)!.amplitude).toBe(motionScale(20).amplitude);
    expect(renderer.designPx).toHaveBeenCalledWith(20);
  });

  it('asks for the rest pose when it stops driving the face (reduced motion, hidden, gone)', () => {
    const env = new FakeEnv();
    loop = createFaceLoop(env);
    const renderer = new FakeRenderer();
    const handle = loop.register(target(renderer), { size: 'lg', layout: 'parts', knocked: false });
    env.advance(FRAME_MS * 5);
    env.setReduced(true);
    expect(renderer.rests).toBe(1);
    const drawn = renderer.frames.length;
    env.advance(500);
    expect(renderer.frames).toHaveLength(drawn);
    env.setReduced(false);
    env.advance(FRAME_MS * 2);
    expect(renderer.frames.length).toBeGreaterThan(drawn);
    env.setHidden(true);
    expect(renderer.rests).toBe(2);
    env.setHidden(false);
    handle.unregister();
    expect(renderer.rests).toBe(3);
  });

  it('keeps driving a renderer across a layout change: no rest (which would land the roll and wake it)', () => {
    const env = new FakeEnv();
    loop = createFaceLoop(env);
    const renderer = new FakeRenderer();
    const handle = loop.register(target(renderer), { size: 'md', layout: 'parts', knocked: false });
    env.advance(FRAME_MS * 5);
    handle.update({ layout: 'plain' });
    handle.update({ layout: 'parts' });
    expect(renderer.rests).toBe(0);
    const drawn = renderer.frames.length;
    env.advance(FRAME_MS * 3);
    expect(renderer.frames.length).toBe(drawn + 3);
  });

  it('applies what the renderer asks for: a slower breath while it says so, a blink when it asks once', () => {
    const run = (ask: (frame: number) => RigDrawRequest | void) => {
      const env = new FakeEnv(9);
      const l = createFaceLoop(env);
      const poses: RigFrame[] = [];
      let n = 0;
      const renderer: RigRenderer = {
        draw(frame) { poses.push(frame); return ask(n++); },
        rest() {},
        designPx: (fontPx) => fontPx,
      };
      l.register(target(renderer), { size: 'xl', layout: 'parts', knocked: false });
      env.measures.clear();
      env.advance(FRAME_MS * 90);
      l.dispose();
      return poses;
    };
    // The breath: from the renderer's request on, the phase advances at 0.6× (same seed otherwise).
    const normal = run(() => undefined);
    const slow = run(() => ({ breathRate: 0.6 }));
    const phaseOf = (frames: RigFrame[]) => frames.map((f) => f.pose.breathEm);
    expect(phaseOf(slow)[0]).toBeCloseTo(phaseOf(normal)[0]!, 9);
    expect(Math.abs(phaseOf(slow)[60]!)).toBeLessThan(Math.abs(phaseOf(normal)[60]!));
    // A blink asked for on frame 10 closes the eyes within the next few frames.
    const blinked = run((i) => (i === 10 ? { blink: true } : undefined));
    const closedAt = blinked.findIndex((f, i) => i > 10 && f.pose.eyeScaleY < 0.5);
    expect(closedAt).toBeGreaterThan(10);
    expect(closedAt).toBeLessThan(16);
  });

  it('never drives a renderer under reduced motion: it stays at rest (instant swaps)', () => {
    const env = new FakeEnv(); env.reduced = true;
    loop = createFaceLoop(env);
    const renderer = new FakeRenderer();
    loop.register(target(renderer), { size: 'md', layout: 'parts', knocked: false });
    env.advance(500);
    expect(renderer.frames).toHaveLength(0);
    expect(env.requested).toBe(0);
  });

  it('gives a knocked face the still pose and a shut mouth', () => {
    const env = new FakeEnv();
    loop = createFaceLoop(env);
    const renderer = new FakeRenderer();
    loop.register(target(renderer), { size: 'lg', layout: 'parts', knocked: true });
    loop.babble(true);
    env.advance(2000);
    for (const frame of renderer.frames) {
      expect(frame.pose).toMatchObject({ rotX: 0, rotY: 0, rotZ: 0, eyeScaleY: 1 });
      expect(frame.mouth).toBe(1);
    }
  });
});
