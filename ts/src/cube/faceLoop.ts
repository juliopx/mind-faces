import { STATE_DWELL_MS, type FaceState } from '../core/faceState.js';
import { currentFaceState, subscribeFaceState } from './pageState.js';
import {
  PARTS_WIDTH_EM, fitAmplitude, motionFloors, motionScale, type FaceLayout,
} from '../core/faceGeometry.js';
import { FaceMotion, perFrame, type FacePose } from '../core/faceMotion.js';
import { Mouth } from '../core/mouth.js';
import {
  FRAME_MS, LOOK_HOLD_MS, MAX_STEP_MS, SIZE_CALIBRATION, type FaceSize,
} from '../core/motionConstants.js';
import type { GestureLanguage } from '../core/speechGestures.js';

/*
 * One shared animation loop for every live face. It runs only while a live face is rendered, the tab is visible and the person has no
 * reduced-motion preference, and it reacts to each of those like MindAtmosphere does. When it
 * stops (or a face stops being rendered) it writes neutral transforms (no inline transform at
 * all), so reduced motion switching on mid-blink never leaves the eyes shut. Each element has
 * one writer: this loop.
 *
 * It follows the shown state (`html[data-state]`) as MF's app followed its state machine: leaving speaking ends the speech mode, every transition blinks, idle and
 * listening look at the camera for 2 s (listening also covers a voice call becoming ready: the
 * call's visual state goes to listening once the microphone is live, which stands in for MF's
 * wake), and speaking starts the speech mode. Leaving speaking waits `STATE_DWELL_MS` first: a
 * voice reply flips speaking → thinking between sentences, and a return within the dwell changes
 * nothing, so the gaps never reset the head or fire a burst of blinks.
 * While a voice turn is live (`holdSpeaking`) even a gap longer than the dwell changes nothing: the
 * turn's end, not the shown state, ends the speech mode.
 */

export interface RigElements {
  face: HTMLElement;
  head: HTMLElement;
  left: HTMLElement;
  mouth: HTMLElement;
  right: HTMLElement;
  /** The plain fallback's text; never transformed. */
  plain: HTMLElement;
}

/**
 * A face that draws itself (the cube): the loop runs its motion and mouth as
 * for any face and hands each frame to the renderer instead of writing CSS transforms; when it stops
 * driving the face it asks for the rest pose. The renderer owns its geometry and its containment, so
 * the loop takes the amplitude from the font size alone (`motionScale`), and the motion floors from
 * the renderer's own scale (`designPx`).
 */
export interface RigRenderer {
  /** One frame; what it returns, the loop applies to this face's motion. */
  draw(frame: RigFrame): RigDrawRequest | void;
  rest(): void;
  /** CSS px of one MindFace design em on this face, at a rendered font size. */
  designPx(fontPx: number): number;
}

/** What a renderer asks of its face's motion after a frame: the breath's rate (absent = 1) and a
 *  blink (the cube asks for the wake blink once its roll back from sleep lands). */
export interface RigDrawRequest {
  breathRate?: number;
  blink?: boolean;
}

export interface RigFrame {
  /** The pose in MindFace's design units (the renderer scales it by `amplitude`). */
  pose: FacePose;
  /** The mouth's scaleY (1 while knocked). */
  mouth: number;
  amplitude: number;
  /** The clamped step, ms. */
  dt: number;
}

/** What a rendered face registers: its box, the element whose font size it measures, its renderer. */
export interface RenderedRigElements {
  face: HTMLElement;
  head: HTMLElement;
  renderer: RigRenderer;
}

export interface RigOptions {
  size: FaceSize;
  layout: FaceLayout;
  knocked: boolean;
}

export interface RigHandle {
  update(options: Partial<RigOptions>): void;
  /** Re-measure (the glyph changed): rendered, font size, width. */
  measure(): void;
  unregister(): void;
  /** Follow a look target on this face only (the loader's pointer): x right, y down in -1..1
   *  (`FaceMotion.lookAt`). The loop reads it on its next frame; nothing re-renders. */
  lookAt(nx: number, ny: number): void;
  /** The amplitude the face moves with right now (it eases towards a new calibration). */
  readonly amplitude: number;
}

export interface RigMeasure {
  rendered: boolean;
  fontPx: number;
  /** The head's laid-out width in em (offsetWidth: transforms do not count). */
  widthEm: number;
}

export interface FaceLoopEnv {
  requestFrame(callback: (time: number) => void): number;
  cancelFrame(id: number): void;
  now(): number;
  reducedMotion(): boolean;
  hidden(): boolean;
  /** Subscribe to reduced-motion and visibility changes. */
  onEnvironmentChange(listener: () => void): () => void;
  state(): FaceState;
  onStateChange(listener: () => void): () => void;
  measure(elements: Pick<RigElements, 'face' | 'head'>): RigMeasure;
  observeResize(element: HTMLElement, listener: () => void): () => void;
  random(): number;
}

interface Rig {
  elements: RigElements | RenderedRigElements;
  options: RigOptions;
  motion: FaceMotion;
  mouth: Mouth;
  rendered: boolean;
  live: boolean;
  /** The amplitude drawn now, and the one the calibration asks for: a rise eases in over a few
   *  frames, a fall applies at once (containment never waits). */
  amplitude: number;
  targetAmplitude: number;
  /** The last string written to each element, so an unchanged frame writes nothing. */
  written: Map<HTMLElement, string>;
  unobserve: () => void;
}

export interface FaceLoop {
  register(elements: RigElements | RenderedRigElements, options: RigOptions): RigHandle;
  /** Whether the rAF loop is running. */
  readonly running: boolean;
  /** The state the faces act on (the shown state, with the exit dwell on speaking). */
  readonly faceState: FaceState;
  /** The main thread's time (ms, `env.now`) the last frame spent driving every face: the demo's
   *  performance overlay reads it. */
  readonly lastFrameMs: number;
  // Drivers for the later stages; they reach every live face.
  /** Voice: MF `setMouthMoving(true, word)`; `null` closes the mouth, no word at all moves
   *  to MF's fallback opening. */
  mouthWord(word?: string | null): void;
  /** Text: the talking loop on or off. */
  babble(on: boolean): void;
  /** Voice and text: MF `onSpeechBoundary`. */
  speechBoundary(word: string, fullText: string): void;
  lookAtCamera(pauseMs?: number): void;
  /** Voice: a voice turn is live. While it is, speaking stays the face's state through a gap
   *  between sentences, however long, so the head and the blinks do not reset. Turning it off
   *  is MF's `setSpeaking(false)`: the face follows the shown state at once if it left speaking. */
  holdSpeaking(on: boolean): void;
  /** A blink on every live face: Mind waking from sueño. */
  blink(): void;
  setLanguage(language: GestureLanguage): void;
  /** Tests: drop every rig and listener. */
  dispose(): void;
}

/** Frames closer than this are skipped: 120 Hz draws every other frame (60 a second), while a
 *  60 Hz screen whose timestamps jitter or are coarsened (Safari) never loses a frame. */
export const MIN_FRAME_GAP_MS = FRAME_MS * 0.75;

/** How fast a risen amplitude eases in, per 60 Hz frame (~95% in 10 frames). */
const AMPLITUDE_EASE = 0.25;

const num = (value: number): string =>
  (Math.abs(value) < 1e-5 ? '0' : value.toFixed(4).replace(/\.?0+$/, ''));

/** The head's transform: the breath, then the turn about the pivot behind the glyph seen through
 *  the perspective of the glyph's own plane (faceGeometry.ts derives it). */
export function headTransform(pose: FacePose, amplitude: number): string {
  return `translateY(${num(pose.breathEm * amplitude)}em) translateZ(var(--face-pivot-depth)) `
    + 'perspective(var(--face-perspective)) translateZ(calc(-1 * var(--face-pivot-depth))) '
    + `rotateX(${num(pose.rotX * amplitude)}deg) rotateY(${num(pose.rotY * amplitude)}deg) `
    + `rotateZ(${num(pose.rotZ * amplitude)}deg)`;
}

export function createFaceLoop(env: FaceLoopEnv): FaceLoop {
  const rigs = new Set<Rig>();
  let running = false;
  let frame = 0;
  let lastFrameAt: number | null = null;
  let lastFrameMs = 0;
  let shown = env.state();
  let faceState: FaceState = shown;
  let pending: { state: FaceState; at: number } | null = null;
  let language: GestureLanguage = 'es';
  // What the mouth drivers asked for last, so a face that goes live mid-reply (shown again, motion
  // allowed again, a new face, back from knocked) talks along instead of staying shut.
  let babbling = false;
  let word: string | null | undefined = null;
  /** A voice turn is live: the face stays in speaking until it ends. */
  let holding = false;
  /** Mind stopped speaking: no face picks the mouth drivers up again. */
  const endTalking = () => { babbling = false; word = null; };

  const write = (rig: Rig, element: HTMLElement, value: string) => {
    if (rig.written.get(element) === value) return;
    rig.written.set(element, value);
    element.style.transform = value;
  };

  const writeNeutral = (rig: Rig) => {
    if ('renderer' in rig.elements) { rig.elements.renderer.rest(); return; }
    const { head, left, mouth, right, plain } = rig.elements;
    for (const element of [head, left, mouth, right, plain]) {
      rig.written.delete(element);
      element.style.transform = '';
    }
  };

  const draw = (rig: Rig, pose: FacePose, mouthOpening: number, dt: number) => {
    const a = rig.amplitude;
    if ('renderer' in rig.elements) {
      const ask = rig.elements.renderer.draw({ pose, mouth: mouthOpening, amplitude: a, dt });
      rig.motion.breathRate = ask?.breathRate ?? 1;
      if (ask?.blink) rig.motion.triggerBlink();
      return;
    }
    const { head, left, mouth, right } = rig.elements;
    write(rig, head, headTransform(pose, a));
    // The plain fallback moves only its head (breath, turns): no part of it blinks or talks.
    if (rig.options.layout !== 'parts') return;
    const eye = (x: number) =>
      `translate(${num(x * a)}em, ${num(pose.eyeY * a)}em) scaleY(${num(pose.eyeScaleY)})`;
    write(rig, left, eye(pose.leftEyeX));
    write(rig, right, eye(pose.rightEyeX));
    write(rig, mouth, `scaleY(${num(mouthOpening)})`);
  };

  /** Size → amplitude and floors: MF's amplitude for the font size, lowered further when a
   *  wide glyph would not fit its room. */
  const calibrate = (rig: Rig) => {
    const measured = env.measure(rig.elements);
    rig.rendered = measured.rendered;
    if (!measured.rendered) return;
    const scale = motionScale(measured.fontPx);
    const rendered = 'renderer' in rig.elements ? rig.elements.renderer : null;
    const width = measured.widthEm > 0 ? measured.widthEm : PARTS_WIDTH_EM;
    const fit = rendered ? 1 : fitAmplitude(width, rig.options.layout, SIZE_CALIBRATION[rig.options.size]);
    rig.targetAmplitude = Math.min(scale.amplitude, fit);
    // Down at once: a smaller room or a wider glyph must hold from the next frame on.
    if (!rig.live || rig.targetAmplitude < rig.amplitude) rig.amplitude = rig.targetAmplitude;
    const floorPx = rendered ? rendered.designPx(measured.fontPx) : measured.fontPx;
    rig.motion.configure(motionFloors(floorPx, rig.targetAmplitude));
  };

  /** What a face that goes live (or recovers) picks up: the speech mode and the mouth drivers. */
  const enterState = (rig: Rig) => {
    if (faceState === 'speaking') rig.motion.setSpeaking(true);
    if (rig.options.knocked) return;
    if (babbling) rig.mouth.babble(true);
    else if (word !== null) rig.mouth.mouthWord(word);
  };

  const refreshRig = (rig: Rig) => {
    const live = running && rig.rendered;
    if (live && !rig.live) {
      rig.live = true;
      rig.amplitude = rig.targetAmplitude;
      rig.motion.start();
      enterState(rig);
    } else if (!live && rig.live) {
      rig.live = false;
      rig.motion.stop();
      rig.mouth.mouthWord(null);
      writeNeutral(rig);
    }
  };

  const tick = (time: number) => {
    frame = 0;
    if (!running) return;
    frame = env.requestFrame(tick);
    if (lastFrameAt !== null && time - lastFrameAt < MIN_FRAME_GAP_MS) return;
    const dt = lastFrameAt === null ? FRAME_MS : Math.min(MAX_STEP_MS, time - lastFrameAt);
    lastFrameAt = time;
    const started = env.now();
    if (pending !== null && !holding && time - pending.at >= STATE_DWELL_MS) {
      const next = pending.state;
      pending = null;
      transition(next);
    }
    for (const rig of rigs) {
      if (!rig.live) continue;
      if (rig.amplitude < rig.targetAmplitude) {
        rig.amplitude += (rig.targetAmplitude - rig.amplitude) * perFrame(AMPLITUDE_EASE, dt);
        if (rig.targetAmplitude - rig.amplitude < 1e-4) rig.amplitude = rig.targetAmplitude;
      }
      draw(rig, rig.motion.tick(time), rig.options.knocked ? 1 : rig.mouth.tick(time), dt);
    }
    lastFrameMs = env.now() - started;
  };

  const sync = () => {
    const should = !env.reducedMotion() && !env.hidden() && [...rigs].some((rig) => rig.rendered);
    if (should !== running) {
      running = should;
      if (should) {
        faceState = shown;
        if (shown !== 'speaking') endTalking();
        pending = null;
        lastFrameAt = null;
        frame = env.requestFrame(tick);
      } else if (frame !== 0) {
        env.cancelFrame(frame);
        frame = 0;
      }
    }
    for (const rig of rigs) refreshRig(rig);
  };

  /** The state reactions, for every live face. */
  function transition(next: FaceState) {
    const from = faceState;
    faceState = next;
    for (const rig of rigs) {
      if (!rig.live) continue;
      if (from === 'speaking' && next !== 'speaking') {
        rig.motion.setSpeaking(false);
        rig.mouth.mouthWord(null);
      }
      // The knock (the page's `error` state) is the rig's mode, not a motion state: setMode('knocked' |
      // 'normal') holds it still and schedules the recovery (blink, saccade, head move). A
      // blink or look-at-camera here would override that schedule.
      if (from !== 'error' && next !== 'error') {
        rig.motion.triggerBlink();
        if (next === 'idle' || next === 'listening') rig.motion.lookAtCamera(LOOK_HOLD_MS);
      }
      if (next === 'speaking') rig.motion.setSpeaking(true);
    }
    if (next !== 'speaking') endTalking();
  }

  const onState = () => {
    const next = env.state();
    if (next === shown) return; // the store notifies on every channel write
    shown = next;
    if (!running) {
      faceState = next;
      pending = null;
      if (next !== 'speaking') endTalking();
      return;
    }
    if (holding && faceState === 'speaking') {
      pending = null; // a gap between sentences, or back from one: the voice turn decides when it ends
      return;
    }
    if (faceState === 'speaking' && next !== 'speaking') {
      pending = { state: next, at: pending?.at ?? env.now() };
      return;
    }
    if (pending !== null) {
      pending = null;
      if (next === faceState) return; // back to speaking within the dwell: nothing happened
    }
    transition(next);
  };

  const onEnvironment = () => {
    for (const rig of rigs) calibrate(rig);
    sync();
  };

  const offState = env.onStateChange(onState);
  const offEnvironment = env.onEnvironmentChange(onEnvironment);

  const each = (fn: (rig: Rig) => void) => { for (const rig of rigs) if (rig.live) fn(rig); };

  return {
    register(elements, options) {
      const rig: Rig = {
        elements,
        options: { ...options },
        motion: new FaceMotion({ random: env.random, language }),
        mouth: new Mouth({ random: env.random }),
        rendered: false,
        live: false,
        amplitude: 0,
        targetAmplitude: 0,
        written: new Map(),
        unobserve: () => {},
      };
      if (options.knocked) rig.motion.setMode('knocked');
      rigs.add(rig);
      rig.unobserve = env.observeResize(elements.face, () => { calibrate(rig); sync(); });
      calibrate(rig);
      sync();
      return {
        update(next) {
          const before = rig.options;
          rig.options = { ...before, ...next };
          if (rig.options.knocked !== before.knocked) {
            rig.motion.setMode(rig.options.knocked ? 'knocked' : 'normal');
            if (rig.options.knocked) rig.mouth.mouthWord(null);
            // Back from knocked (which ends the speech mode): pick up Mind's state again.
            else if (rig.live) enterState(rig);
          }
          // A glyph rig re-lays its spans; a renderer draws its own layout, and a rest would land its
          // roll and wake it.
          if (rig.options.layout !== before.layout && !('renderer' in rig.elements)) writeNeutral(rig);
          calibrate(rig);
          sync();
        },
        measure() { calibrate(rig); sync(); },
        lookAt(nx, ny) { if (rig.live) rig.motion.lookAt(nx, ny); },
        unregister() {
          rig.unobserve();
          rigs.delete(rig);
          if (rig.live) { rig.live = false; rig.motion.stop(); writeNeutral(rig); }
          sync();
        },
        get amplitude() { return rig.amplitude; },
      };
    },
    get running() { return running; },
    get faceState() { return faceState; },
    get lastFrameMs() { return lastFrameMs; },
    mouthWord(next) {
      word = next;
      babbling = false;
      each((rig) => { if (!rig.options.knocked || next === null) rig.mouth.mouthWord(next); });
    },
    babble(on) {
      babbling = on;
      if (on) word = null;
      each((rig) => { if (!rig.options.knocked || !on) rig.mouth.babble(on); });
    },
    speechBoundary(spoken, fullText) {
      each((rig) => rig.motion.onSpeechBoundary(spoken, fullText));
    },
    lookAtCamera(pauseMs) { each((rig) => rig.motion.lookAtCamera(pauseMs)); },
    holdSpeaking(on) {
      holding = on;
      if (on || faceState !== 'speaking' || shown === 'speaking') return;
      pending = null;
      if (running) transition(shown);
      else { faceState = shown; endTalking(); }
    },
    blink() { each((rig) => rig.motion.triggerBlink()); },
    setLanguage(next) { language = next; for (const rig of rigs) rig.motion.language = next; },
    dispose() {
      offState(); offEnvironment();
      for (const rig of [...rigs]) { rig.unobserve(); if (rig.live) writeNeutral(rig); }
      rigs.clear();
      if (frame !== 0) env.cancelFrame(frame);
      frame = 0;
      running = false;
    },
  };
}

// ── The browser's loop ─────────────────────────────────────────────────────────────────────────

function browserEnv(): FaceLoopEnv {
  const reduced = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  return {
    requestFrame: (callback) => window.requestAnimationFrame(callback),
    cancelFrame: (id) => window.cancelAnimationFrame(id),
    now: () => performance.now(),
    reducedMotion: () => reduced?.matches ?? false,
    hidden: () => document.hidden,
    onEnvironmentChange(listener) {
      reduced?.addEventListener?.('change', listener);
      document.addEventListener('visibilitychange', listener);
      return () => {
        reduced?.removeEventListener?.('change', listener);
        document.removeEventListener('visibilitychange', listener);
      };
    },
    state: currentFaceState,
    onStateChange: subscribeFaceState,
    measure({ face, head }) {
      const rendered = face.getClientRects().length > 0;
      if (!rendered) return { rendered, fontPx: 0, widthEm: 0 };
      const fontPx = parseFloat(getComputedStyle(face).fontSize);
      return { rendered, fontPx, widthEm: fontPx > 0 ? head.offsetWidth / fontPx : 0 };
    },
    observeResize(element, listener) {
      if (typeof ResizeObserver === 'undefined') return () => {};
      const observer = new ResizeObserver(listener);
      observer.observe(element);
      return () => observer.disconnect();
    },
    random: Math.random,
  };
}

let shared: FaceLoop | null = null;

/** The page's one face loop, created on first use. */
export function faceLoop(): FaceLoop {
  shared ??= createFaceLoop(browserEnv());
  return shared;
}

/** Tests: forget the page's loop. */
export function resetFaceLoop(): void {
  shared?.dispose();
  shared = null;
}

/** The one part of a bundler's hot-update API this module uses (Vite's `import.meta.hot`); typed
 *  here so the library needs no bundler's types. Absent outside a dev server. */
interface HotModule { dispose(callback: () => void): void }

// A hot update replaces this module: the old loop's listeners and frame must go with it.
(import.meta as ImportMeta & { hot?: HotModule }).hot?.dispose(() => resetFaceLoop());

