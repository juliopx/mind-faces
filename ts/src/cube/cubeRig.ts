import { perFrame, type FacePose } from '../core/faceMotion.js';
import {
  DRIFT_MAX_DEG, FRAME_MS, HEAD_ENVELOPE_DEG, MF_PERSPECTIVE_EM, type FaceSize,
} from '../core/motionConstants.js';
import {
  FACE_DEPTH, FACE_WIDTH, NO_FACE_TURN, apply, headMatrix, mul, rotAxis, type FaceTurn,
} from './cubeGeometry.js';

/*
 * How MindFace's motion (the S3 engine, `FacePose`) drives the cube:
 * the unit conversions, the face's lag behind the head, the sleeping posture and where the painted
 * face sits on the cube's front. Pure, so the containment test uses exactly what the renderer draws.
 *
 * Units. MindFace's eyes sat 346 design px apart on its desktop face (1 em = 288 design px); the
 * prototype draws them 48 face units apart on a face 69.3% of the box wide. So one MF em is
 * 48·288/346 = 39.95 face units, and 27.69 box units (cqw: the box is the size container).
 */

/** Face units (the painted face's viewBox, 100 across) per MF design em. */
export const EYE_UNITS_PER_MF_EM = (48 * 288) / 346;
/** Box units (cqw) per MF design em. */
export const BOX_UNITS_PER_MF_EM = EYE_UNITS_PER_MF_EM * (FACE_WIDTH / 100);
/** MindFace's perspective, vw(900) = 3.125 MF em, in box units (86.5cqw). */
export const CUBE_PERSPECTIVE = MF_PERSPECTIVE_EM.desktop * BOX_UNITS_PER_MF_EM;

/**
 * The face's box per size, in em of its font (face.css pins the same numbers): the old glyph line
 * (1em) plus the same motion room above and below as S3's, so the header row keeps its height.
 * The box is square; the cube at rest fills 80% of its height.
 */
export const CUBE_ROOM_Y_EM: Readonly<Record<FaceSize, number>> = { md: 0.38, lg: 0.44, xl: 0.53 };
export const cubeBoxEm = (size: FaceSize): number => 1 + 2 * CUBE_ROOM_Y_EM[size];

/** CSS px of one MF design em on a cube of this size and rendered font size (the motion floors). */
export const cubeDesignPx = (size: FaceSize, fontPx: number): number =>
  fontPx * cubeBoxEm(size) * (BOX_UNITS_PER_MF_EM / 100);

// ── The lag ────────────────────────────────────────────────────────────────────────────────────

/** The face follows the head at 0.12 per 60 Hz frame when it barely moves… */
export const LAG_SLOW_K = 0.12;
/** …more as it moves faster (× its speed in deg/ms)… */
export const LAG_SPEED_GAIN = 6;
/** …up to 0.6 per frame. */
export const LAG_FAST_K = 0.6;

/** The per-frame share of the gap the face closes (the prototype's `follow`), for a head speed in
 *  design deg/ms and a step of dt ms. Size-independent: the lag's timing is the same at 20px and in
 *  the call. */
export const lagFactor = (speed: number, dt: number): number =>
  perFrame(Math.min(LAG_FAST_K, LAG_SLOW_K + Math.max(0, speed) * LAG_SPEED_GAIN), dt);

/** The lag's time constant (ms, the time to close 63% of a gap) at a head speed: ≈130 ms still,
 *  ≈30 ms in a quick gesture, never under 18 ms. */
export function lagTimeConstant(speed: number): number {
  const k = Math.min(LAG_FAST_K, LAG_SLOW_K + Math.max(0, speed) * LAG_SPEED_GAIN);
  return -FRAME_MS / Math.log(1 - k);
}

export interface HeadAngles { rotX: number; rotY: number; rotZ: number }

/** The head's speed between two poses, deg/ms (the prototype's `speed`). */
export const headSpeed = (a: HeadAngles, b: HeadAngles, dt: number): number =>
  Math.hypot(b.rotX - a.rotX, b.rotY - a.rotY, b.rotZ - a.rotZ) / Math.max(1, dt);

// ── The head factor ────────────────────────────────────────────────────────────────────────────

/** The cube's head turns this many times MindFace's angles, at every size and in every state (the
 *  look-around, the corrections, `lookAtCamera`, the speech gestures, the pointer follow, sleep):
 *  feedback after a live call: "the head turns little". On top of the size's amplitude. */
export const HEAD_GAIN = 1.5;

/**
 * The farthest the drawn head turns, as a multiple of MindFace's envelope (`HEAD_ENVELOPE_DEG` plus
 * the micro-drift): beyond it the painted face's outer edge would leave the cube's silhouette at the
 * envelope's corners, where the face plane's perspective swings the near eye out past the cube's
 * orthographic edge (faceContainment.test.ts proves 1.07 holds at every size; the face's own limit
 * is about 1.08 in the header, 1.11 elsewhere). A face whose amplitude · HEAD_GAIN is within it (the
 * header's 0.6: 0.9) turns exactly 1.5× everywhere; a larger one (the entity list's 0.75: 1.125, the
 * call's and the loader's 1: 1.5) turns exactly 1.5× up to HEAD_KNEE of the reach and eases into it.
 */
export const HEAD_REACH = 1.07;
/** The share of the reach the head turns unchanged before it eases in. */
export const HEAD_KNEE = 0.7;
/** The reach in degrees per axis. */
export const HEAD_LIMIT_DEG = {
  x: (HEAD_ENVELOPE_DEG.x + DRIFT_MAX_DEG.x) * HEAD_REACH,
  y: (HEAD_ENVELOPE_DEG.y + DRIFT_MAX_DEG.y) * HEAD_REACH,
  z: HEAD_ENVELOPE_DEG.z * HEAD_REACH,
} as const;

/**
 * x unchanged up to `knee · limit`, then eased towards ±limit (a tanh shoulder, C1 at the knee):
 * odd, monotone, 1-Lipschitz (it never turns faster than the motion asks, so the lag and the blur
 * keep their bounds) and strictly inside ±limit. A limit of 0 or less (or not a number) gives 0.
 */
export function softLimit(x: number, limit: number, knee = HEAD_KNEE): number {
  if (!(limit > 0)) return 0;
  const k = knee * limit;
  const ax = Math.abs(x);
  if (ax <= k) return x;
  const room = limit - k;
  return Math.sign(x) * (k + room * Math.tanh((ax - k) / room));
}

/** The head as the cube draws it (deg): MindFace's pose × the size's amplitude × HEAD_GAIN, eased
 *  into HEAD_LIMIT_DEG when that product could pass the reach. */
export function drawnHead(pose: HeadAngles, amplitude: number): HeadAngles {
  const g = amplitude * HEAD_GAIN;
  const raw = { rotX: pose.rotX * g, rotY: pose.rotY * g, rotZ: pose.rotZ * g };
  if (g <= HEAD_REACH) return raw;
  return {
    rotX: softLimit(raw.rotX, HEAD_LIMIT_DEG.x),
    rotY: softLimit(raw.rotY, HEAD_LIMIT_DEG.y),
    rotZ: softLimit(raw.rotZ, HEAD_LIMIT_DEG.z),
  };
}

/** How far a face of this amplitude turns its head, as a multiple of MindFace's envelope: what the
 *  containment proofs sweep. */
export const headReach = (amplitude: number): number => Math.min(amplitude * HEAD_GAIN, HEAD_REACH);

// ── Sleeping ───────────────────────────────────────────────────────────────────────────────────

/** Asleep the head sinks to 5° forward, level, the eyes centred; the posture comes in at 0.02 per
 *  frame and the eyelids close to 0.1 at 0.15 per frame (the prototype's sleeping branch). */
export const SLEEP_HEAD_DEG = -5;
export const SLEEP_EASE = 0.02;
export const SLEEP_EYES_EASE = 0.15;
export const SLEEP_EYES_SCALE = 0.1;

/** The pose blended towards the sleeping posture: `head` and `eyes` in [0, 1] (0 awake). */
export function sleepPose(pose: FacePose, head: number, eyes: number): FacePose {
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  return {
    ...pose,
    rotX: mix(pose.rotX, SLEEP_HEAD_DEG, head),
    rotY: mix(pose.rotY, 0, head),
    rotZ: mix(pose.rotZ, 0, head),
    leftEyeX: pose.leftEyeX * (1 - head),
    rightEyeX: pose.rightEyeX * (1 - head),
    eyeY: pose.eyeY * (1 - head),
    eyeScaleY: mix(pose.eyeScaleY, SLEEP_EYES_SCALE, eyes),
  };
}

// ── The painted face ───────────────────────────────────────────────────────────────────────────

/** Where the face's centre goes (box units, y down): it is painted on the cube's front, which the
 *  head carries round the cube's centre at FACE_DEPTH (the prototype's `fx`, `fy`). A turn's wobble
 *  (its face share, motion v2) carries it too, on the left of the head, as the prototype's
 *  `faceWob · Rface`. */
export function facePlaneOffset(face: HeadAngles, turn: FaceTurn = NO_FACE_TURN, depth = FACE_DEPTH): [number, number] {
  const head = headMatrix(face.rotX, face.rotY, face.rotZ);
  const front = apply(turn.angle === 0 ? head : mul(rotAxis(turn.axis, turn.angle), head), [0, 0, 1]);
  return [front[0] * depth, -front[1] * depth];
}

/** Where an avatar's face plane sits on its body (its shape's face layout, docs/design.md): how far
 *  in front of the centre (`depth`, box units; the cube's is FACE_DEPTH), how far down (`drop`, box
 *  units) and its scale (1 = the cube's face, FACE_WIDTH across). */
export interface FacePlacement {
  depth: number;
  drop: number;
  scale: number;
}

const num = (value: number, digits = 3): string =>
  (Math.abs(value) < 10 ** -digits ? '0' : value.toFixed(digits).replace(/\.?0+$/, ''));

/**
 * The face while the loader spins ("while the cube is turning, the face has to keep
 * its centre on the cube's centre … so that as it turns the face is never seen outside", with a
 * reference video). Measured on that video by tracking the eyes, 30 fps over one 4 s turn:
 *  - the face comes down as the cube turns away from corner-on and goes back up as it returns: the
 *    eyes' middle from −8.3 to −2.0 box units of the cube's centre (−8.3 is FACE_LAYOUT.eyeY −12 ×
 *    FACE_WIDTH / 100, so the calibration matches), on (1 − cos 2πp) / 2 of the turn's phase p;
 *  - a small 3-D wobble with it: a roll of ≈ −4.7° at p ≈ 0.37 and ≈ +3.6° at p ≈ 0.77, and in step
 *    a turn about the vertical (the eyes come ≈ 2–5 % closer and narrow) of ≈ 10° and ≈ 17°; the face
 *    hardly moves sideways. Modelled symmetric: sin 2πp · (1 − cos 2πp) / 2, normalised to its peak.
 */
export const FACE_SPIN_DROP = 6.3;
export const FACE_SPIN_ROLL_DEG = 4.2;
export const FACE_SPIN_YAW_DEG = 14;
/** The peak of sin x · (1 − cos x) / 2, at x = 2π/3: the wobble is divided by it. */
export const FACE_SPIN_WOBBLE_PEAK = (Math.sqrt(3) / 2) * 0.75;

/** How far down (box units) and how turned (degrees) the face is at a phase of the spin's turn. */
export interface FaceSpinPose { drop: number; rotY: number; rotZ: number }
export const FACE_AT_REST: FaceSpinPose = { drop: 0, rotY: 0, rotZ: 0 };

export function faceSpinPose(phase: number): FaceSpinPose {
  const x = 2 * Math.PI * phase;
  const dip = (1 - Math.cos(x)) / 2;
  const wobble = (Math.sin(x) * dip) / FACE_SPIN_WOBBLE_PEAK;
  return { drop: FACE_SPIN_DROP * dip, rotY: -FACE_SPIN_YAW_DEG * wobble, rotZ: -FACE_SPIN_ROLL_DEG * wobble };
}

/**
 * A rotation of the cube's y-up space as a CSS `rotate3d` (y down, the browser's): the same turn seen
 * in the mirrored axes is the rotation about (x, −y, z) by −angle, i.e. about (−x, y, −z) by +angle
 * (a reflection F turns R(a, θ) into F·R·F = R(det F · F·a, θ)). Checked against rotateX/Y/Z, whose
 * y-up forms headMatrix uses.
 */
export const cssRotate3d = ({ axis, angle }: FaceTurn): string =>
  `rotate3d(${num(-axis[0], 6)}, ${num(axis[1], 6)}, ${num(-axis[2], 6)}, ${num((angle * 180) / Math.PI)}deg)`;

/** The face plane's CSS transform: centred on its offset (lowered by the spin's drop), then MindFace's
 *  perspective and turn, with the spin's wobble on top. The spin's wobble only turns the plane: it does
 *  not move it round the cube the way the head's own turn does. A roll's wobble (motion v2, `turn`)
 *  turns the plane on the left of the head and carries it with it, as the prototype does. `view` (a
 *  head accessory's framing, `accessoryView`) draws all of it at its zoom about the box's centre and
 *  lowers it by its drop (box units): the plane is centred on its own centre, half its size from the
 *  box's, so the zoom about the box's centre is a shift of (1 − zoom) × 50 % of the plane first. */
export function facePlaneTransform(
  face: HeadAngles, spin: FaceSpinPose = FACE_AT_REST, turn: FaceTurn = NO_FACE_TURN, place?: FacePlacement,
  view?: { readonly zoom: number; readonly drop: number },
): string {
  const [fx, fy] = facePlaneOffset(face, turn, place?.depth);
  const drop = (place?.drop ?? 0) + spin.drop;
  // An avatar's plane scales last, in its own plane (the prototype's quad of half-size 0.4158·s).
  const scale = place && place.scale !== 1 ? ` scale(${num(place.scale, 5)})` : '';
  const shift = -50 * (1 - (view?.zoom ?? 1));
  const zoom = view && (view.zoom !== 1 || view.drop !== 0)
    ? `translate(${num(shift)}%, ${num(shift)}%) translate(0cqw, ${num(view.drop)}cqw) scale(${num(view.zoom, 5)}) ` : '';
  return `${zoom}translate(-50%, -50%) translate(${num(fx)}cqw, ${num(fy + drop)}cqw) perspective(${num(CUBE_PERSPECTIVE, 2)}cqw) `
    + (turn.angle === 0 ? '' : `${cssRotate3d(turn)} `)
    + `rotateX(${num(face.rotX)}deg) rotateY(${num(face.rotY + spin.rotY)}deg) rotateZ(${num(face.rotZ + spin.rotZ)}deg)${scale}`;
}

export { num as formatNumber };

// ── The head as a renderer follows it ──────────────────────────────────────────────────────────

/** One frame of the head as a renderer draws it (HeadFollow). */
export interface HeadFrame {
  /** MindFace's pose blended towards the sleeping posture. */
  pose: FacePose;
  /** The drawn head (deg): the pose at the amplitude, HEAD_GAIN, eased into the reach. */
  head: HeadAngles;
  /** The face's lagging copy of the head (deg). */
  face: HeadAngles;
  /** The head's speed in design deg/ms (0 on the first frame). */
  speed: number;
}

/**
 * The part of a frame every avatar body shares: the sleeping posture coming in,
 * the head drawn from MindFace's pose, and the face trailing it with a lag that shrinks with speed
 * (≈130 ms still, ≈30 ms quick). `reset()` is the rest pose (the loop stopped driving the face).
 */
export class HeadFollow {
  private face: HeadAngles = { rotX: 0, rotY: 0, rotZ: 0 };
  private lastDesign: HeadAngles | null = null;
  private sleepHead = 0;
  private sleepEyes = 0;

  step(design: FacePose, asleep: boolean, amplitude: number, dt: number): HeadFrame {
    const target = asleep ? 1 : 0;
    this.sleepHead += (target - this.sleepHead) * perFrame(SLEEP_EASE, dt);
    this.sleepEyes += (target - this.sleepEyes) * perFrame(SLEEP_EYES_EASE, dt);
    const pose = sleepPose(design, this.sleepHead, this.sleepEyes);
    const head = drawnHead(pose, amplitude);
    const speed = this.lastDesign ? headSpeed(this.lastDesign, pose, dt) : 0;
    if (!this.lastDesign) this.face = { ...head };
    this.lastDesign = { rotX: pose.rotX, rotY: pose.rotY, rotZ: pose.rotZ };
    const k = lagFactor(speed, dt);
    this.face = {
      rotX: this.face.rotX + (head.rotX - this.face.rotX) * k,
      rotY: this.face.rotY + (head.rotY - this.face.rotY) * k,
      rotZ: this.face.rotZ + (head.rotZ - this.face.rotZ) * k,
    };
    return { pose, head, face: this.face, speed };
  }

  /** Back to rest: awake, the head and the face level, no speed. */
  reset(): void {
    this.face = { rotX: 0, rotY: 0, rotZ: 0 };
    this.lastDesign = null;
    this.sleepHead = 0;
    this.sleepEyes = 0;
  }
}
