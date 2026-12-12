/*
 * MindFace's motion constants. Every
 * number is MindFace's own (MF = the original MindFace implementation this is ported from; its
 * source is not part of this repository). MF expressed its
 * distances with `vw(d) = d·innerWidth/1920` against a face of `font-size: 15vw` (desktop), 22vw
 * (<=768px) or 28vw (<=480px), so a distance relative to the face is `d/288 em` on desktop and
 * `d/538 em` on a phone. The port keeps MF's numbers in "design" units (degrees, and em at
 * the desktop calibration) and the rig scales them per size (`motionScale`, faceGeometry.ts).
 */

/** A 60 Hz frame: MF's per-frame lerps and probabilities assume it. */
export const FRAME_MS = 1000 / 60;
/** The longest step the motion takes at once: a stalled frame or a hidden tab never jumps. */
export const MAX_STEP_MS = 50;
/** MF's first frame (`lastTime > 0 ? t - lastTime : 16`). */
export const FIRST_STEP_MS = 16;

/** MF's design width: `vw(d) = d·innerWidth/1920`. */
export const MF_DESIGN_WIDTH = 1920;
/** MF's face font, in vw (desktop, <=768px, <=480px). */
export const MF_FACE_VW = { desktop: 15, tablet: 22, phone: 28 } as const;

/** `vw(d)` as em of MF's face at a calibration (desktop: d/288, phone: d/537.6). */
export function mfEm(designPx: number, faceVw: number = MF_FACE_VW.desktop): number {
  return designPx / (MF_DESIGN_WIDTH * faceVw / 100);
}

// ── Blink ──────────────────────────────────────────────────────

/** ms to close, held closed, to open. */
export const BLINK_CLOSE_MS = 50;
export const BLINK_CLOSED_MS = 30;
export const BLINK_OPEN_MS = 80;
/** The eyes never close fully: scaleY bottoms at 0.1. */
export const BLINK_CLOSED_SCALE = 0.1;
/** The next blink in 1.8-4.5 s, ~15-20 a minute. */
export const BLINK_INTERVAL_MS = [1800, 4500] as const;
/** 30% of blinks are double, the second 100-200 ms after the first opens. */
export const DOUBLE_BLINK_CHANCE = 0.3;
export const DOUBLE_BLINK_GAP_MS = [100, 200] as const;

// ── Saccades ───────────────────────────────────────────────────

/** Eye travel: vw(30) sideways, vw(20) up and down, in em of the face. */
export const SACCADE_RANGE_EM = { x: mfEm(30), y: mfEm(20) } as const;
/** The first lerp speed and each saccade's, per 60 Hz frame. */
export const SACCADE_SPEED_INITIAL = 0.3;
export const SACCADE_SPEED = [0.2, 0.5] as const;
/** 30% quick sequences 200-600 ms apart, otherwise 0.8-2.5 s. */
export const SACCADE_QUICK_CHANCE = 0.3;
export const SACCADE_QUICK_MS = [200, 600] as const;
export const SACCADE_SLOW_MS = [800, 2500] as const;
/** Natural divergence: an eye moving outwards goes 1.15×, inwards 0.85×. */
export const EYE_DIVERGENCE = { out: 1.15, in: 0.85 } as const;

// ── Head: ambient move ─────────────────────────────────────────

/** 65% of moves look at the camera, ±1.5° × ±2°; the rest look around, ±8° × ±12°. */
export const HEAD_CAMERA_CHANCE = 0.65;
export const HEAD_CAMERA_DEG = { x: 1.5, y: 2 } as const;
export const HEAD_AROUND_DEG = { x: 8, y: 12 } as const;
/** X takes 0.8-2 s, Y that × 0.7-1.3 (asymmetric). */
export const HEAD_MOVE_MS = [800, 2000] as const;
export const HEAD_MOVE_Y_RATIO = [0.7, 1.3] as const;
/** The arc: a sideways bow of ±2° × ±1.5° at mid-move. */
export const HEAD_ARC_DEG = { x: 2, y: 1.5 } as const;
/** The next move 0.8-3.5 s after this one lands. */
export const HEAD_REST_MS = [800, 3500] as const;
/** On landing, 0.3% per 60 Hz frame of a micro-correction: ±1.5° × ±2° over
 *  0.4-0.8 s, Y × 0.8-1.2, arc ±0.5°. */
export const HEAD_CORRECTION_CHANCE = 0.003;
export const HEAD_CORRECTION_DEG = { x: 1.5, y: 2 } as const;
export const HEAD_CORRECTION_MS = [400, 800] as const;
export const HEAD_CORRECTION_Y_RATIO = [0.8, 1.2] as const;
export const HEAD_CORRECTION_ARC_DEG = 0.5;
/**
 * Port only: the head never leaves this envelope (deg, before micro-drift). MF's reach is ±8° ×
 * ±12° plus one correction (±1.5° × ±2°) and the arc (±2° × ±1.5°); MF let corrections add up
 * without bound, the port clamps a correction's target to the look-around range plus one
 * correction and the final pose to this envelope, so the containment proof has a bound.
 */
export const HEAD_ENVELOPE_DEG = { x: 12, y: 16, z: 3 } as const;
export const HEAD_CORRECTION_LIMIT_DEG = {
  x: HEAD_AROUND_DEG.x + HEAD_CORRECTION_DEG.x,
  y: HEAD_AROUND_DEG.y + HEAD_CORRECTION_DEG.y,
} as const;

// ── Head: micro-drift ──────────────────────────────────

/** MF advanced each phase by `0.016·f` per frame; per ms at 60 Hz that is 0.00096·f. */
export const DRIFT_STEP_PER_FRAME = 0.016;
export const DRIFT_FREQ = { x: 1.7, y: 2.3, x2: 0.7, y2: 1.1 } as const;
/** sin(x)·0.3 + sin(x2·3.1)·0.15 and sin(y)·0.4 + sin(y2·2.7)·0.2, in degrees. */
export const DRIFT_AMP_DEG = { x: 0.3, x2: 0.15, y: 0.4, y2: 0.2 } as const;
export const DRIFT_HARMONIC = { x2: 3.1, y2: 2.7 } as const;
/** The drift's reach, deg: 0.45 × 0.6. */
export const DRIFT_MAX_DEG = {
  x: DRIFT_AMP_DEG.x + DRIFT_AMP_DEG.x2,
  y: DRIFT_AMP_DEG.y + DRIFT_AMP_DEG.y2,
} as const;

// ── Breath ─────────────────────────────────────────────

/** ~4.8 s a cycle, 12.5 breaths a minute. The port never wraps the phase. */
export const BREATH_RATE_PER_MS = 0.0013;
/** sin(φ)·vw(24) + sin(2.1φ)·vw(5), in em of the face. */
export const BREATH_AMP_EM = mfEm(24);
export const BREATH_HARMONIC_EM = mfEm(5);
export const BREATH_HARMONIC = 2.1;
/** Port (the cube's sleeping posture from the approved prototype): asleep, the breath runs at
 *  0.6× its rate, the same curve stretched in time. */
export const SLEEP_BREATH_RATE = 0.6;
/** The breath's reach: sin and its harmonic can peak together (an upper bound). */
export const BREATH_MAX_EM = BREATH_AMP_EM + BREATH_HARMONIC_EM;

// ── Look at the camera ─────────────────────────────────

/** MF's default hold; the app passes 2000. */
export const LOOK_DEFAULT_HOLD_MS = 1500;
export const LOOK_HOLD_MS = 2000;
/** To ±0.5° × ±0.8° over 400-700 ms, Y × 0.85-1.15, arc ±0.3°
 * . */
export const LOOK_TARGET_DEG = { x: 0.5, y: 0.8 } as const;
export const LOOK_MOVE_MS = [400, 700] as const;
export const LOOK_Y_RATIO = [0.85, 1.15] as const;
export const LOOK_ARC_DEG = 0.3;

// ── Following a look target (port: the loader follows the pointer) ────────────────────────────

/** A look target holds this long after its last update; then the ambient look-around and the random
 *  saccades take over again. */
export const LOOK_FOLLOW_MS = 2500;
/** The head eases to the target at this share per 60 Hz frame (≈200 ms time constant: the speech
 *  drift's exponential ease, quicker), so a moving pointer is followed smoothly, never restarted. */
export const FOLLOW_HEAD_EASE = 0.08;
/** The eyes ease to it at MF's first saccade speed. */
export const FOLLOW_EYE_SPEED = SACCADE_SPEED_INITIAL;

// ── Speaking ───────────────────────────────────────────

/** The speech base: near the camera, ±0.8° × ±1°. MF also sets a 300-500 ms move to it,
 *  Y × 0.9-1.1, no arc, but its speech branch never runs the ambient
 *  move, so the head actually drifts to the base at 0.02 a frame; ported as is. */
export const SPEECH_BASE_DEG = { x: 0.8, y: 1 } as const;
export const SPEECH_MOVE_MS = [300, 500] as const;
export const SPEECH_Y_RATIO = [0.9, 1.1] as const;
/** Leaving speech: back to the centre like a look and the ambient move resumes 1.5-3 s
 *  after it lands. */
export const SPEECH_RESUME_MS = [1500, 3000] as const;
/** Between gestures the head drifts to the speech base at 0.02 per 60 Hz frame. */
export const SPEECH_DRIFT_PER_FRAME = 0.02;
/** At most 2 gestures wait; the oldest is dropped. */
export const GESTURE_QUEUE_MAX = 2;

// ── Start-up and recovery ──────────────────────────────────────

/** The first saccade in 0.5-1.5 s, the first head move in 1-3 s, the breath from phase 0
 * . */
export const START_SACCADE_MS = [500, 1500] as const;
export const START_HEAD_MS = [1000, 3000] as const;
/** Back from knocked: a saccade in 0.4-1.2 s, a head move in 0.6-1.8 s. */
export const RECOVER_SACCADE_MS = [400, 1200] as const;
export const RECOVER_HEAD_MS = [600, 1800] as const;

// ── The cube's turns: motion v2 (from the shapes prototype) ──────────────

/** Every roll wobbles about a random unit axis, by an angle that is zero at both ends:
 *  wobble(p) = a · (sin πp + h · sin 3πp), with |a| drawn from this range (rad) and either sign. The
 *  roll's own quarter or half turn keeps its exact axis, so it still lands corner-on. */
export const TURN_WOBBLE_RAD = [0.12, 0.3] as const;
/** h, the wobble's third harmonic: drawn from ±this. */
export const TURN_WOBBLE_HARMONIC = 0.45;
/** The painted face turns this share of the body's wobble, about the same axis (tuned: 0.4 → 0.6). */
export const FACE_WOBBLE_SHARE = 0.6;
/** The elastic jiggle: the body's height × 1 + e · sin(n·π·p) · (1 − p)^TURN_JIGGLE_DECAY, |e| drawn
 *  from this range with either sign (tuned: more than 0.05-0.09), n = 4, 5 or 6. The width and the
 *  depth answer 1/√height, so the volume holds. 1 at both ends. */
export const TURN_JIGGLE = [0.09, 0.15] as const;
export const TURN_JIGGLE_WAVES = [4, 6] as const;
export const TURN_JIGGLE_DECAY = 1.1;
/** Every turn's length × a factor drawn from this range. */
export const TURN_LENGTH_JITTER = [0.85, 1.2] as const;
/** The thinking spin's axis drifts: (x + d·sin(t / ms.x), 1, z + d·cos(t / ms.z)), normalised, t in
 *  ms of spin. */
export const SPIN_AXIS_TILT = { x: 0.35, z: 0.3 } as const;
export const SPIN_AXIS_DRIFT = 0.2;
export const SPIN_DRIFT_MS = { x: 1900, z: 2700 } as const;
/** The spinning body stretches twice a turn: its height × (1 + this · sin 2x), x = 2π · phase. */
export const SPIN_STRETCH = 0.035;

// ── The avatar shapes' turns (docs/design.md, the shapes prototype's roll() and pose()) ──
// The cube and cojín roll (above). Every other shape goes once round about one of its spin axes when
// the state changes, and hops when only the face changes. Both take the motion design's wobble, jiggle and
// length; only these numbers are their own.

/** A full turn goes about norm(axis + this · j), j a random unit vector (the motion design). */
export const SPIN_TURN_JITTER = 0.6;
/** A full turn lasts at least this long (ms), after its length jitter. */
export const SPIN_TURN_MIN_MS = 1500;
/** Going round, the body swells once: its height × (1 + this · sin πp). */
export const SPIN_TURN_BULGE = 0.045;
/** A hop's wobble: |a| drawn from this range (rad), either sign (a turn's is TURN_WOBBLE_RAD). */
export const HOP_WOBBLE_RAD = [0.05, 0.12] as const;
/** A hop squashes and stretches: its height × (1 − this · sin 2πp · (1 − HOP_SQUASH_FADE · p)). */
export const HOP_SQUASH = 0.07;
export const HOP_SQUASH_FADE = 0.4;
/** A hop's motion (light and sheen): this · sin πp. */
export const HOP_MOTION = 0.35;

// ── Mouth ──────────────────────────────────────────────────────

/** Openings (scaleY) per phoneme. */
export const MOUTH_OPEN = {
  a: 1.4, e: 1.2, o: 1.3, i: 0.6, u: 0.7, labial: 0.4, dental: 0.8, pause: 1,
} as const;
/** The letters of each opening class of MOUTH_OPEN, lower case, accents included. */
export const MOUTH_LETTERS = {
  a: 'aáäâà', e: 'eéëêè', o: 'oóöôò', i: 'iíïîì', u: 'uúüûù', labial: 'bpmfv', dental: 'tdnlrs',
} as const;
/** The characters that are a pause: the mouth at rest (MOUTH_OPEN.pause) for MOUTH_CHAR_MS.pause
 * . */
export const MOUTH_PAUSES: readonly string[] = [' ', '.', ','];
/** The vowels that last MOUTH_CHAR_MS.vowel: unaccented and acute only. */
export const MOUTH_VOWELS = 'aeiouáéíóú';
/** Any other character: 0.9-1.0. */
export const MOUTH_DEFAULT = [0.9, 1] as const;
/** MF's no-word fallback opening: 0.7-1.1. */
export const MOUTH_FALLBACK = [0.7, 1.1] as const;
/** The widest opening, for the containment proof. */
export const MOUTH_MAX_OPEN = MOUTH_OPEN.a;
/** 60 ms a consonant, 90 ms a vowel `aeiouáéíóú`, 120 ms a space, `.` or `,`. */
export const MOUTH_CHAR_MS = { consonant: 60, vowel: 90, pause: 120 } as const;
/** `current += (target - current)·0.4` per 60 Hz frame. */
export const MOUTH_SMOOTHING = 0.4;

// ── The face's box  ───────────────────────────────────────────────

/** `gap: 0.5vw` on a 15vw face: 0.033em between eye, mouth and eye. */
export const PART_GAP_EM = 0.5 / MF_FACE_VW.desktop;
/** `#mouth { min-width: 5vw }` on a 15vw face: 0.333em. */
export const MOUTH_MIN_WIDTH_EM = 5 / MF_FACE_VW.desktop;
/** `#mouth { transition: transform 0.05s ease }`. */
export const MOUTH_TRANSITION_S = 0.05;
/** MF's perspective, vw(900): 3.125em on desktop, 1.674em on a
 *  phone. */
export const MF_PERSPECTIVE_EM = {
  desktop: mfEm(900),
  phone: mfEm(900, MF_FACE_VW.phone),
} as const;
/** MF's pivot, NOT ported: `50% 130% -vw(120)`, 0.417em deep on desktop. */
export const MF_PIVOT = {
  y: 1.3,
  depthEm: mfEm(120),
  depthPhoneEm: mfEm(120, MF_FACE_VW.phone),
} as const;

/** Two calibrations of MF's motion relative to its face, as reference points for the sizes. */
export const MF_CALIBRATION = {
  /** Desktop: d/288 em, perspective 3.125em. The port's amplitude 1. */
  desktop: { amplitude: 1, perspectiveEm: MF_PERSPECTIVE_EM.desktop },
  /** Phone (<=480px, 28vw): d/538 em (~54% of desktop), perspective 1.67em. */
  phone: {
    amplitude: MF_FACE_VW.desktop / MF_FACE_VW.phone,
    perspectiveEm: MF_PERSPECTIVE_EM.phone,
  },
} as const;

// ── Sizes: the port's calibration per face size ──────────────────────────────────────────

export type FaceSize = 'md' | 'lg' | 'xl';

export interface SizeCalibration {
  /** The rendered font size the size is calibrated at (the header's 20px, lg's 32px, xl's
   *  floor). */
  fontPx: number;
  /** The motion room around the glyph, em: the face's fixed box is the glyph plus this padding. */
  roomEm: { x: number; y: number };
  /** The head's pivot: 50% across, `pivotY` of the glyph's height down, `pivotDepthEm` behind
   *  it. */
  pivotY: number;
  pivotDepthEm: number;
  /** The perspective the head turns in, em. */
  perspectiveEm: number;
}

/**
 * The calibrated sizes (mirrored in face.css; faceCss.test.ts pins both). The pivot sits below the
 * glyph's centre (towards the neck) and behind it (the middle of the skull), all in em, so a turn
 * or a nod moves the face along an arc (design decision); it is NOT MF's 50% 130%. The rooms are
 * the smallest that hold the extreme pose at each size's amplitude (containment test).
 */
export const SIZE_CALIBRATION: Readonly<Record<FaceSize, SizeCalibration>> = {
  md: {
    fontPx: 20, roomEm: { x: 0.14, y: 0.38 },
    pivotY: 0.62, pivotDepthEm: 0.3, perspectiveEm: 3.125,
  },
  lg: {
    fontPx: 32, roomEm: { x: 0.17, y: 0.44 },
    pivotY: 0.62, pivotDepthEm: 0.36, perspectiveEm: 3.125,
  },
  xl: {
    fontPx: 64, roomEm: { x: 0.23, y: 0.53 },
    pivotY: 0.62, pivotDepthEm: 0.42, perspectiveEm: 3.125,
  },
};

/** The smallest rendered motion kept, in CSS px: anything finer is noise. */
export const MOTION_FLOOR_PX = 0.5;
