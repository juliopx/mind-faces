import {
  BLINK_CLOSED_MS, BLINK_CLOSED_SCALE, BLINK_CLOSE_MS, BLINK_INTERVAL_MS, BLINK_OPEN_MS,
  BREATH_AMP_EM, BREATH_HARMONIC, BREATH_HARMONIC_EM, BREATH_RATE_PER_MS, DOUBLE_BLINK_CHANCE,
  DOUBLE_BLINK_GAP_MS, DRIFT_AMP_DEG, DRIFT_FREQ, DRIFT_HARMONIC, DRIFT_STEP_PER_FRAME,
  EYE_DIVERGENCE, FIRST_STEP_MS, FOLLOW_EYE_SPEED, FOLLOW_HEAD_EASE, FRAME_MS, GESTURE_QUEUE_MAX,
  HEAD_AROUND_DEG, HEAD_ARC_DEG,
  HEAD_CAMERA_CHANCE, HEAD_CAMERA_DEG, HEAD_CORRECTION_ARC_DEG, HEAD_CORRECTION_CHANCE,
  HEAD_CORRECTION_DEG, HEAD_CORRECTION_LIMIT_DEG, HEAD_CORRECTION_MS, HEAD_CORRECTION_Y_RATIO,
  HEAD_ENVELOPE_DEG, HEAD_MOVE_MS, HEAD_MOVE_Y_RATIO, HEAD_REST_MS, LOOK_ARC_DEG,
  LOOK_DEFAULT_HOLD_MS, LOOK_FOLLOW_MS, LOOK_MOVE_MS, LOOK_TARGET_DEG, LOOK_Y_RATIO, MAX_STEP_MS,
  RECOVER_HEAD_MS, RECOVER_SACCADE_MS, SACCADE_QUICK_CHANCE, SACCADE_QUICK_MS, SACCADE_RANGE_EM,
  SACCADE_SLOW_MS, SACCADE_SPEED, SACCADE_SPEED_INITIAL, SPEECH_BASE_DEG, SPEECH_DRIFT_PER_FRAME,
  SPEECH_MOVE_MS, SPEECH_RESUME_MS, SPEECH_Y_RATIO, START_HEAD_MS, START_SACCADE_MS,
} from './motionConstants.js';
import { randomRange } from './random.js';
import {
  decideGesture, generateGesture, newGestureState, notePunctuation, type GestureLanguage,
  type GestureState,
} from './speechGestures.js';

/*
 * MindFace's human motion, ported: a faithful port of MF
 * (the original MindFace implementation, not in this repository) — blink with the double blink, saccades with divergence, breath, the
 * 3D head's ambient move with its arc and micro-correction, micro-drift, looking at the camera,
 * speech gestures and the knocked mode — as a class, so every live face owns its own state.
 *
 * Deviations from MF:
 * - Time is a virtual clock advanced by each frame's dt, clamped to 50 ms: a stalled frame or
 *   a hidden tab never fires overdue timers in a burst; it resumes where it stopped.
 * - Per-frame lerps and probabilities are normalised to a 60 Hz frame (`1 - (1 - k)^(dt/16.7)`),
 *   so 30, 60 and 120 fps converge alike; the micro-drift advances with dt.
 * - The breath phase never wraps (MF wrapped at 2π, but its 2.1× harmonic is not 2π-periodic).
 * - A look target (`lookAt`, the loader following the pointer) overrides the ambient head move and
 *   the random saccades while it is fresh, clamped to MF's look-around (±8° × ±12°) and saccade
 *   range; the head eases to it exponentially, the eyes at MF's first saccade speed.
 * - The breath can run slower (`breathRate`, 0.6 asleep: the cube prototype's sleeping branch).
 * - Z eases back to 0 outside speech (MF left the last speech tilt in place).
 * - A micro-correction's target is clamped to the look-around range plus one correction, and the
 *   head to `HEAD_ENVELOPE_DEG` (MF let corrections add up), so the face's box has a bound.
 * - `start()` begins from the rest pose (MF kept the last head angle across a stop, which jumped).
 * - Size: `configure()` takes the size's floor; a saccade under 0.5 CSS px, a drift or a
 *   breath under it are dropped. Amplitudes are scaled by the rig (faceLoop.ts), not here.
 */

export type MotionMode = 'normal' | 'knocked';

/** One frame of the face, in MF's design units (degrees; em at the desktop calibration). */
export interface FacePose {
  rotX: number;
  rotY: number;
  rotZ: number;
  breathEm: number;
  /** Each eye's translate (em), divergence applied, and their blink scaleY. */
  leftEyeX: number;
  rightEyeX: number;
  eyeY: number;
  eyeScaleY: number;
}

export const NEUTRAL_POSE: Readonly<FacePose> = Object.freeze({
  rotX: 0, rotY: 0, rotZ: 0, breathEm: 0, leftEyeX: 0, rightEyeX: 0, eyeY: 0, eyeScaleY: 1,
});

/** What a size keeps (from `motionScale`): the floor in design em and the layers that clear it. */
export interface MotionFloor {
  /** The smallest saccade kept, in design em (the floor over the amplitude). */
  saccadeFloorEm: number;
  saccades: boolean;
  drift: boolean;
  breath: boolean;
}

const FULL_MOTION: MotionFloor = { saccadeFloorEm: 0, saccades: true, drift: true, breath: true };

interface ActiveGesture {
  targetOffsetX: number;
  targetOffsetY: number;
  targetOffsetZ: number;
  duration: number;
  startTime: number;
  startX: number;
  startY: number;
  startZ: number;
}

/** MF's cubic ease-in-out. */
export function easeInOut(p: number): number {
  if (p < 0.5) return 4 * p * p * p;
  const f = 2 * p - 2;
  return 0.5 * f * f * f + 1;
}

/** A per-60 Hz-frame factor `k` over `dt` ms: 1 - (1 - k)^(dt/frame). Exact at dt = 1 frame. */
export const perFrame = (k: number, dt: number): number => 1 - Math.pow(1 - k, dt / FRAME_MS);

const clamp = (value: number, limit: number): number => Math.max(-limit, Math.min(limit, value));

export interface FaceMotionOptions {
  /** Uniform [0, 1); `Math.random` by default, seeded in tests. */
  random?: () => number;
  /** The emphasis words' language (the host passes the entity's). */
  language?: GestureLanguage;
}

export class FaceMotion {
  private readonly random: () => number;
  language: GestureLanguage;
  private floor: MotionFloor = FULL_MOTION;

  private clock = 0;
  private lastNow: number | null = null;
  private running = false;
  private mode: MotionMode = 'normal';

  // Blink
  private nextBlinkTime = 0;
  private blinkPhase: 'idle' | 'closing' | 'closed' | 'opening' = 'idle';
  private blinkPhaseStart = 0;
  private doubleBlinkPending = false;
  private eyeScale = 1;

  // Saccades
  private eyeOffsetX = 0;
  private eyeOffsetY = 0;
  private eyeTargetX = 0;
  private eyeTargetY = 0;
  private nextSaccadeTime = 0;
  private saccadeSpeed = SACCADE_SPEED_INITIAL;

  // Head
  private headRotX = 0;
  private headRotY = 0;
  private headRotZ = 0;
  private headStartX = 0;
  private headStartY = 0;
  private headTargetRotX = 0;
  private headTargetRotY = 0;
  private headMoveStartTime = 0;
  private headMoveDurationX = 0;
  private headMoveDurationY = 0;
  private nextHeadMoveTime = 0;
  private headCorrectionPhase = false;
  private headArcX = 0;
  private headArcY = 0;
  private driftPhaseX: number;
  private driftPhaseY: number;
  private driftPhaseX2: number;
  private driftPhaseY2: number;

  // Speech
  private isSpeaking = false;
  private gestureQueue: ActiveGesture[] = [];
  private currentGesture: ActiveGesture | null = null;
  private readonly gesture: GestureState = newGestureState();

  // A look target (port): x right, y down in -1..1, held until `until` (the motion's clock).
  private follow: { x: number; y: number; until: number } | null = null;

  // Breath
  private breathPhase = 0;
  /** The breath's rate multiplier: 1 awake, SLEEP_BREATH_RATE asleep (the renderer asks for it
   *  through the loop). Only the phase's speed changes, never its value: no jump. */
  breathRate = 1;

  constructor({ random = Math.random, language = 'es' }: FaceMotionOptions = {}) {
    this.random = random;
    this.language = language;
    // MF: the drift starts at a random phase.
    this.driftPhaseX = random() * Math.PI * 2;
    this.driftPhaseY = random() * Math.PI * 2;
    this.driftPhaseX2 = random() * Math.PI * 2;
    this.driftPhaseY2 = random() * Math.PI * 2;
  }

  private r(min: number, max: number): number {
    return randomRange(this.random, min, max);
  }

  /** The motion's own time (ms): advances only by the clamped steps. */
  get now(): number { return this.clock; }
  get isRunning(): boolean { return this.running; }
  get speaking(): boolean { return this.isSpeaking; }
  get currentMode(): MotionMode { return this.mode; }
  get blinking(): boolean { return this.blinkPhase !== 'idle'; }
  /** Whether a look target drives the head and the eyes right now. */
  get following(): boolean { return this.follow !== null; }
  /** The breath oscillator's phase (radians, unwrapped). */
  get breath(): number { return this.breathPhase; }

  /** What this face's size keeps. */
  configure(floor: MotionFloor): void {
    this.floor = floor;
    if (!floor.saccades) { this.eyeTargetX = 0; this.eyeTargetY = 0; }
  }

  /** MF `startHumanAnimations`, from the rest pose. */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastNow = null;
    this.resetPose();
    const t = this.clock;
    this.scheduleNextBlink();
    this.nextSaccadeTime = t + this.r(START_SACCADE_MS[0], START_SACCADE_MS[1]);
    this.nextHeadMoveTime = t + this.r(START_HEAD_MS[0], START_HEAD_MS[1]);
    this.breathPhase = 0;
  }

  /** MF `stopHumanAnimations`: the rig writes the neutral transforms. */
  stop(): void {
    this.running = false;
    this.lastNow = null;
  }

  private resetPose(): void {
    this.blinkPhase = 'idle';
    this.eyeScale = 1;
    this.eyeOffsetX = 0; this.eyeOffsetY = 0; this.eyeTargetX = 0; this.eyeTargetY = 0;
    this.saccadeSpeed = SACCADE_SPEED_INITIAL;
    this.headRotX = 0; this.headRotY = 0; this.headRotZ = 0;
    this.headStartX = 0; this.headStartY = 0; this.headTargetRotX = 0; this.headTargetRotY = 0;
    this.headMoveStartTime = this.clock; this.headMoveDurationX = 0; this.headMoveDurationY = 0;
    this.headCorrectionPhase = false; this.headArcX = 0; this.headArcY = 0;
    this.isSpeaking = false;
    this.gestureQueue = [];
    this.currentGesture = null;
    this.follow = null;
  }

  /** One frame at time `now` (ms, any monotonic clock): MF `animationLoop`. */
  tick(now: number): FacePose {
    if (!this.running) return { ...NEUTRAL_POSE };
    const dt = this.lastNow === null
      ? FIRST_STEP_MS
      : Math.max(0, Math.min(MAX_STEP_MS, now - this.lastNow));
    this.lastNow = now;
    this.clock += dt;
    const t = this.clock;

    this.breathPhase += dt * BREATH_RATE_PER_MS * this.breathRate;
    if (this.mode === 'knocked') return { ...NEUTRAL_POSE };

    const head = this.updateHeadRotation(t, dt);
    this.updateEyeMovement(t, dt);
    this.updateBlink(t);
    const lx = this.eyeOffsetX * (this.eyeOffsetX < 0 ? EYE_DIVERGENCE.out : EYE_DIVERGENCE.in);
    const rx = this.eyeOffsetX * (this.eyeOffsetX > 0 ? EYE_DIVERGENCE.out : EYE_DIVERGENCE.in);
    return {
      ...head,
      breathEm: this.floor.breath ? this.breathOffset() : 0,
      leftEyeX: lx,
      rightEyeX: rx,
      eyeY: this.eyeOffsetY,
      eyeScaleY: this.eyeScale,
    };
  }

  // ── Blink ───────────────────────────────────────────────────────────────────────

  private scheduleNextBlink(): void {
    this.nextBlinkTime = this.clock + this.r(BLINK_INTERVAL_MS[0], BLINK_INTERVAL_MS[1]);
    this.doubleBlinkPending = this.random() < DOUBLE_BLINK_CHANCE;
  }

  private updateBlink(t: number): void {
    if (this.blinkPhase === 'idle') {
      if (t >= this.nextBlinkTime) {
        this.blinkPhase = 'closing';
        this.blinkPhaseStart = t;
      }
      return;
    }
    const elapsed = t - this.blinkPhaseStart;
    if (this.blinkPhase === 'closing') {
      const progress = Math.min(1, elapsed / BLINK_CLOSE_MS);
      this.eyeScale = 1 - progress * (1 - BLINK_CLOSED_SCALE);
      if (progress >= 1) { this.blinkPhase = 'closed'; this.blinkPhaseStart = t; }
    } else if (this.blinkPhase === 'closed') {
      this.eyeScale = BLINK_CLOSED_SCALE;
      if (elapsed >= BLINK_CLOSED_MS) { this.blinkPhase = 'opening'; this.blinkPhaseStart = t; }
    } else {
      const progress = Math.min(1, elapsed / BLINK_OPEN_MS);
      this.eyeScale = BLINK_CLOSED_SCALE + progress * (1 - BLINK_CLOSED_SCALE);
      if (progress >= 1) {
        this.eyeScale = 1;
        this.blinkPhase = 'idle';
        if (this.doubleBlinkPending) {
          this.doubleBlinkPending = false;
          this.nextBlinkTime = t + this.r(DOUBLE_BLINK_GAP_MS[0], DOUBLE_BLINK_GAP_MS[1]);
        } else {
          this.scheduleNextBlink();
        }
      }
    }
  }

  // ── Saccades ───────────────────────────────────────────────────────────────────

  private updateEyeMovement(t: number, dt: number): void {
    if (this.follow) {
      // The eyes go where the target is (no random saccade meanwhile; they resume when it expires).
      this.eyeTargetX = this.floor.saccades ? this.follow.x * SACCADE_RANGE_EM.x : 0;
      this.eyeTargetY = this.floor.saccades ? this.follow.y * SACCADE_RANGE_EM.y : 0;
      this.saccadeSpeed = FOLLOW_EYE_SPEED;
      this.nextSaccadeTime = this.follow.until;
    } else if (t >= this.nextSaccadeTime) {
      const targetX = this.r(-SACCADE_RANGE_EM.x, SACCADE_RANGE_EM.x);
      const targetY = this.r(-SACCADE_RANGE_EM.y, SACCADE_RANGE_EM.y);
      const speed = this.r(SACCADE_SPEED[0], SACCADE_SPEED[1]);
      const quick = this.random() < SACCADE_QUICK_CHANCE;
      this.nextSaccadeTime = t + (quick
        ? this.r(SACCADE_QUICK_MS[0], SACCADE_QUICK_MS[1])
        : this.r(SACCADE_SLOW_MS[0], SACCADE_SLOW_MS[1]));
      if (!this.floor.saccades) {
        this.eyeTargetX = 0; this.eyeTargetY = 0;
      } else if (
        Math.hypot(targetX - this.eyeTargetX, targetY - this.eyeTargetY)
          >= this.floor.saccadeFloorEm
      ) {
        // A fine saccade (under 0.5 px at this size) is dropped: the eyes keep their target.
        this.eyeTargetX = targetX;
        this.eyeTargetY = targetY;
        this.saccadeSpeed = speed;
      }
    }
    const k = perFrame(this.saccadeSpeed, dt);
    this.eyeOffsetX += (this.eyeTargetX - this.eyeOffsetX) * k;
    this.eyeOffsetY += (this.eyeTargetY - this.eyeOffsetY) * k;
    if (this.blinkPhase === 'idle') this.eyeScale = 1;
  }

  // ── Head ─────────────────────────────────────────────────────────────

  private updateSpeechGestures(t: number, dt: number): void {
    if (!this.currentGesture) {
      if (this.gestureQueue.length > 0) {
        const next = this.gestureQueue.shift()!;
        next.startTime = t;
        next.startX = this.headRotX;
        next.startY = this.headRotY;
        next.startZ = this.headRotZ;
        this.currentGesture = next;
      } else {
        const k = perFrame(SPEECH_DRIFT_PER_FRAME, dt);
        this.headRotX += (this.gesture.speechBaseX - this.headRotX) * k;
        this.headRotY += (this.gesture.speechBaseY - this.headRotY) * k;
        this.headRotZ += (0 - this.headRotZ) * k;
        return;
      }
    }
    const g = this.currentGesture;
    const progress = Math.min(1, (t - g.startTime) / g.duration);
    const eased = easeInOut(progress);
    this.headRotX = g.startX + (g.targetOffsetX - g.startX) * eased;
    this.headRotY = g.startY + (g.targetOffsetY - g.startY) * eased;
    this.headRotZ = g.startZ + (g.targetOffsetZ - g.startZ) * eased;
    if (progress >= 1) this.currentGesture = null;
  }

  private updateHeadRotation(t: number, dt: number): Pick<FacePose, 'rotX' | 'rotY' | 'rotZ'> {
    if (this.follow && (this.isSpeaking || t >= this.follow.until)) {
      // The target went stale (or speech took over): back to the ambient move, from where the head
      // is, after MF's rest between moves.
      this.follow = null;
      this.parkHead(t);
      if (!this.isSpeaking) this.nextHeadMoveTime = t + this.r(HEAD_REST_MS[0], HEAD_REST_MS[1]);
    }
    if (this.isSpeaking) {
      this.updateSpeechGestures(t, dt);
    } else if (this.follow) {
      // Up (y < 0) lifts the chin (rotateX > 0); right (x > 0) turns right (rotateY > 0).
      const k = perFrame(FOLLOW_HEAD_EASE, dt);
      this.headRotX += (-this.follow.y * HEAD_AROUND_DEG.x - this.headRotX) * k;
      this.headRotY += (this.follow.x * HEAD_AROUND_DEG.y - this.headRotY) * k;
      this.headRotZ += (0 - this.headRotZ) * perFrame(SPEECH_DRIFT_PER_FRAME, dt);
      this.parkHead(t);
      this.nextHeadMoveTime = Infinity;
    } else {
      if (t >= this.nextHeadMoveTime && !this.headCorrectionPhase) {
        this.headStartX = this.headRotX;
        this.headStartY = this.headRotY;
        if (this.random() < HEAD_CAMERA_CHANCE) {
          this.headTargetRotX = this.r(-HEAD_CAMERA_DEG.x, HEAD_CAMERA_DEG.x);
          this.headTargetRotY = this.r(-HEAD_CAMERA_DEG.y, HEAD_CAMERA_DEG.y);
        } else {
          this.headTargetRotX = this.r(-HEAD_AROUND_DEG.x, HEAD_AROUND_DEG.x);
          this.headTargetRotY = this.r(-HEAD_AROUND_DEG.y, HEAD_AROUND_DEG.y);
        }
        this.headMoveStartTime = t;
        this.headMoveDurationX = this.r(HEAD_MOVE_MS[0], HEAD_MOVE_MS[1]);
        this.headMoveDurationY = this.headMoveDurationX
          * this.r(HEAD_MOVE_Y_RATIO[0], HEAD_MOVE_Y_RATIO[1]);
        this.headArcX = this.r(-HEAD_ARC_DEG.x, HEAD_ARC_DEG.x);
        this.headArcY = this.r(-HEAD_ARC_DEG.y, HEAD_ARC_DEG.y);
        this.nextHeadMoveTime = t + Math.max(this.headMoveDurationX, this.headMoveDurationY)
          + this.r(HEAD_REST_MS[0], HEAD_REST_MS[1]);
        this.headCorrectionPhase = false;
      }

      const elapsed = t - this.headMoveStartTime;
      const progress = (duration: number) => (duration > 0 ? Math.min(1, elapsed / duration) : 1);
      const progressX = progress(this.headMoveDurationX);
      const progressY = progress(this.headMoveDurationY);
      let baseX = this.headStartX + (this.headTargetRotX - this.headStartX) * easeInOut(progressX);
      let baseY = this.headStartY + (this.headTargetRotY - this.headStartY) * easeInOut(progressY);
      const arcInfluence = Math.sin(Math.max(progressX, progressY) * Math.PI);
      baseX += this.headArcX * arcInfluence;
      baseY += this.headArcY * arcInfluence;
      this.headRotX = baseX;
      this.headRotY = baseY;

      if (progressX >= 1 && progressY >= 1 && !this.headCorrectionPhase
        && this.random() < perFrame(HEAD_CORRECTION_CHANCE, dt)) {
        this.headCorrectionPhase = true;
        this.headStartX = this.headRotX;
        this.headStartY = this.headRotY;
        const dx = this.r(-HEAD_CORRECTION_DEG.x, HEAD_CORRECTION_DEG.x);
        this.headTargetRotX = clamp(this.headTargetRotX + dx, HEAD_CORRECTION_LIMIT_DEG.x);
        const dy = this.r(-HEAD_CORRECTION_DEG.y, HEAD_CORRECTION_DEG.y);
        this.headTargetRotY = clamp(this.headTargetRotY + dy, HEAD_CORRECTION_LIMIT_DEG.y);
        this.headMoveStartTime = t;
        this.headMoveDurationX = this.r(HEAD_CORRECTION_MS[0], HEAD_CORRECTION_MS[1]);
        this.headMoveDurationY = this.headMoveDurationX
          * this.r(HEAD_CORRECTION_Y_RATIO[0], HEAD_CORRECTION_Y_RATIO[1]);
        this.headArcX = this.r(-HEAD_CORRECTION_ARC_DEG, HEAD_CORRECTION_ARC_DEG);
        this.headArcY = this.r(-HEAD_CORRECTION_ARC_DEG, HEAD_CORRECTION_ARC_DEG);
      }
      if (this.headCorrectionPhase && progressX >= 1 && progressY >= 1) {
        this.headCorrectionPhase = false;
      }

      // Port: the last speech tilt eases back to level (MF left it).
      this.headRotZ += (0 - this.headRotZ) * perFrame(SPEECH_DRIFT_PER_FRAME, dt);
    }
    this.headRotX = clamp(this.headRotX, HEAD_ENVELOPE_DEG.x);
    this.headRotY = clamp(this.headRotY, HEAD_ENVELOPE_DEG.y);
    this.headRotZ = clamp(this.headRotZ, HEAD_ENVELOPE_DEG.z);

    // Micro-drift, advanced with dt.
    const step = DRIFT_STEP_PER_FRAME * (dt / FRAME_MS);
    this.driftPhaseX += step * DRIFT_FREQ.x;
    this.driftPhaseY += step * DRIFT_FREQ.y;
    this.driftPhaseX2 += step * DRIFT_FREQ.x2;
    this.driftPhaseY2 += step * DRIFT_FREQ.y2;
    const microX = this.floor.drift
      ? Math.sin(this.driftPhaseX) * DRIFT_AMP_DEG.x
        + Math.sin(this.driftPhaseX2 * DRIFT_HARMONIC.x2) * DRIFT_AMP_DEG.x2
      : 0;
    const microY = this.floor.drift
      ? Math.sin(this.driftPhaseY) * DRIFT_AMP_DEG.y
        + Math.sin(this.driftPhaseY2 * DRIFT_HARMONIC.y2) * DRIFT_AMP_DEG.y2
      : 0;
    return { rotX: this.headRotX + microX, rotY: this.headRotY + microY, rotZ: this.headRotZ };
  }

  /** The ambient move parked where the head is (it holds there until the next move). */
  private parkHead(t: number): void {
    this.headStartX = this.headTargetRotX = this.headRotX;
    this.headStartY = this.headTargetRotY = this.headRotY;
    this.headMoveStartTime = t;
    this.headMoveDurationX = 0;
    this.headMoveDurationY = 0;
    this.headArcX = 0;
    this.headArcY = 0;
    this.headCorrectionPhase = false;
  }

  // ── Breath ─────────────────────────────────────────────────────────────────────

  private breathOffset(): number {
    return Math.sin(this.breathPhase) * BREATH_AMP_EM
      + Math.sin(this.breathPhase * BREATH_HARMONIC) * BREATH_HARMONIC_EM;
  }

  // ── Public API ─────────────────────────────────────────────────────────────────

  /** MF `lookAtCamera`: to the centre on an arc, then hold `pauseMs`. */
  lookAtCamera(pauseMs: number = LOOK_DEFAULT_HOLD_MS): void {
    if (!this.running) return;
    this.headStartX = this.headRotX;
    this.headStartY = this.headRotY;
    this.headTargetRotX = this.r(-LOOK_TARGET_DEG.x, LOOK_TARGET_DEG.x);
    this.headTargetRotY = this.r(-LOOK_TARGET_DEG.y, LOOK_TARGET_DEG.y);
    this.headMoveStartTime = this.clock;
    this.headMoveDurationX = this.r(LOOK_MOVE_MS[0], LOOK_MOVE_MS[1]);
    this.headMoveDurationY = this.headMoveDurationX * this.r(LOOK_Y_RATIO[0], LOOK_Y_RATIO[1]);
    this.headArcX = this.r(-LOOK_ARC_DEG, LOOK_ARC_DEG);
    this.headArcY = this.r(-LOOK_ARC_DEG, LOOK_ARC_DEG);
    this.headCorrectionPhase = false;
    this.nextHeadMoveTime = this.clock
      + Math.max(this.headMoveDurationX, this.headMoveDurationY) + pauseMs;
  }

  /**
   * Port: follow a look target (the loader's pointer), x right and y down in -1..1, clamped. While
   * fresh (LOOK_FOLLOW_MS since the last call) it overrides the ambient head move and the random
   * saccades; blinks, breath and drift carry on. Ignored while stopped, knocked or speaking.
   */
  lookAt(nx: number, ny: number): void {
    if (!this.running || this.mode === 'knocked' || this.isSpeaking) return;
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;
    this.follow = { x: clamp(nx, 1), y: clamp(ny, 1), until: this.clock + LOOK_FOLLOW_MS };
  }

  /** MF `triggerBlink`: a blink on the next frame, unless one is under way. */
  triggerBlink(): void {
    if (this.blinkPhase === 'idle') this.nextBlinkTime = 0;
  }

  /** MF `setSpeakingMode`. */
  setSpeaking(active: boolean): void {
    if (active === this.isSpeaking) return;
    this.isSpeaking = active;
    const now = this.clock;
    if (active) {
      this.gesture.speechBaseX = this.r(-SPEECH_BASE_DEG.x, SPEECH_BASE_DEG.x);
      this.gesture.speechBaseY = this.r(-SPEECH_BASE_DEG.y, SPEECH_BASE_DEG.y);
      this.gestureQueue = [];
      this.currentGesture = null;
      this.gesture.wordsSinceLastGesture = 0;
      this.gesture.lastPunctuation = '';
      this.headStartX = this.headRotX;
      this.headStartY = this.headRotY;
      this.headTargetRotX = this.gesture.speechBaseX;
      this.headTargetRotY = this.gesture.speechBaseY;
      this.headMoveStartTime = now;
      this.headMoveDurationX = this.r(SPEECH_MOVE_MS[0], SPEECH_MOVE_MS[1]);
      this.headMoveDurationY = this.headMoveDurationX
        * this.r(SPEECH_Y_RATIO[0], SPEECH_Y_RATIO[1]);
      this.headArcX = 0;
      this.headArcY = 0;
      this.headCorrectionPhase = false;
      this.nextHeadMoveTime = Infinity;
    } else {
      this.headStartX = this.headRotX;
      this.headStartY = this.headRotY;
      this.headTargetRotX = this.r(-LOOK_TARGET_DEG.x, LOOK_TARGET_DEG.x);
      this.headTargetRotY = this.r(-LOOK_TARGET_DEG.y, LOOK_TARGET_DEG.y);
      this.headMoveStartTime = now;
      this.headMoveDurationX = this.r(LOOK_MOVE_MS[0], LOOK_MOVE_MS[1]);
      this.headMoveDurationY = this.headMoveDurationX * this.r(LOOK_Y_RATIO[0], LOOK_Y_RATIO[1]);
      this.headArcX = this.r(-LOOK_ARC_DEG, LOOK_ARC_DEG);
      this.headArcY = this.r(-LOOK_ARC_DEG, LOOK_ARC_DEG);
      this.headCorrectionPhase = false;
      this.nextHeadMoveTime = now + Math.max(this.headMoveDurationX, this.headMoveDurationY)
        + this.r(SPEECH_RESUME_MS[0], SPEECH_RESUME_MS[1]);
      this.gestureQueue = [];
      this.currentGesture = null;
    }
  }

  /** MF `setHumanAnimationMode`. Knocked: still, no blink, no saccade, no head. */
  setMode(mode: MotionMode): void {
    this.mode = mode;
    if (mode === 'knocked') {
      this.follow = null;
      this.isSpeaking = false;
      this.gestureQueue = [];
      this.currentGesture = null;
      this.blinkPhase = 'idle';
      this.eyeScale = 1;
      this.nextBlinkTime = Infinity;
      this.eyeOffsetX = 0; this.eyeOffsetY = 0; this.eyeTargetX = 0; this.eyeTargetY = 0;
      this.headRotX = 0; this.headRotY = 0; this.headRotZ = 0;
      this.headTargetRotX = 0; this.headTargetRotY = 0;
      this.nextHeadMoveTime = Infinity;
      this.headCorrectionPhase = false;
    } else {
      const t = this.clock;
      this.scheduleNextBlink();
      this.nextSaccadeTime = t + this.r(RECOVER_SACCADE_MS[0], RECOVER_SACCADE_MS[1]);
      this.nextHeadMoveTime = t + this.r(RECOVER_HEAD_MS[0], RECOVER_HEAD_MS[1]);
    }
  }

  /** MF `onSpeechBoundary`: maybe queue a gesture for this word. */
  onSpeechBoundary(word: string, fullText: string): void {
    if (!this.isSpeaking) return;
    this.gesture.wordsSinceLastGesture++;
    notePunctuation(fullText, this.gesture);
    if (!decideGesture(word, this.gesture, this.random, this.language)) return;
    if (this.gestureQueue.length >= GESTURE_QUEUE_MAX) this.gestureQueue.shift();
    const g = generateGesture(fullText, this.gesture, this.random);
    this.gestureQueue.push({ ...g, startTime: 0, startX: 0, startY: 0, startZ: 0 });
    this.gesture.wordsSinceLastGesture = 0;
  }

  /** The gestures waiting (tests). */
  get queuedGestures(): number { return this.gestureQueue.length; }
}
