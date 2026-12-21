import { DEFAULT_EXPRESSIONS, STATE_FACES } from '../src/catalogue/expressions.js';
import { stateEmotion } from '../src/core/faceMood.js';
import { FACE_STATES, STATE_DWELL_MS } from '../src/core/faceState.js';
import {
  BLINK_CLOSED_MS, BLINK_CLOSED_SCALE, BLINK_CLOSE_MS, BLINK_INTERVAL_MS, BLINK_OPEN_MS,
  BREATH_AMP_EM, BREATH_HARMONIC, BREATH_HARMONIC_EM, BREATH_MAX_EM, BREATH_RATE_PER_MS,
  DOUBLE_BLINK_CHANCE, DOUBLE_BLINK_GAP_MS, DRIFT_AMP_DEG, DRIFT_FREQ, DRIFT_HARMONIC, DRIFT_MAX_DEG,
  DRIFT_STEP_PER_FRAME, EYE_DIVERGENCE, FIRST_STEP_MS, FOLLOW_EYE_SPEED, FOLLOW_HEAD_EASE, FRAME_MS,
  GESTURE_QUEUE_MAX, HEAD_ARC_DEG, HEAD_AROUND_DEG, HEAD_CAMERA_CHANCE, HEAD_CAMERA_DEG,
  HEAD_CORRECTION_ARC_DEG, HEAD_CORRECTION_CHANCE, HEAD_CORRECTION_DEG, HEAD_CORRECTION_LIMIT_DEG,
  HEAD_CORRECTION_MS, HEAD_CORRECTION_Y_RATIO, HEAD_ENVELOPE_DEG, HEAD_MOVE_MS, HEAD_MOVE_Y_RATIO,
  HEAD_REST_MS, LOOK_ARC_DEG, LOOK_DEFAULT_HOLD_MS, LOOK_FOLLOW_MS, LOOK_HOLD_MS, LOOK_MOVE_MS,
  LOOK_TARGET_DEG, LOOK_Y_RATIO, MAX_STEP_MS, MF_DESIGN_WIDTH, MF_FACE_VW, MF_PERSPECTIVE_EM,
  MOUTH_CHAR_MS, MOUTH_DEFAULT, MOUTH_FALLBACK, MOUTH_LETTERS, MOUTH_MAX_OPEN, MOUTH_OPEN,
  MOUTH_PAUSES, MOUTH_SMOOTHING, MOUTH_VOWELS, RECOVER_HEAD_MS, RECOVER_SACCADE_MS,
  SACCADE_QUICK_CHANCE, SACCADE_QUICK_MS, SACCADE_RANGE_EM, SACCADE_SLOW_MS, SACCADE_SPEED,
  SACCADE_SPEED_INITIAL, SLEEP_BREATH_RATE, SPEECH_BASE_DEG, SPEECH_DRIFT_PER_FRAME, SPEECH_MOVE_MS,
  SPEECH_RESUME_MS, SPEECH_Y_RATIO, START_HEAD_MS, START_SACCADE_MS,
  FACE_WOBBLE_SHARE, SPIN_AXIS_DRIFT, SPIN_AXIS_TILT, SPIN_DRIFT_MS, SPIN_STRETCH, TURN_JIGGLE,
  TURN_JIGGLE_DECAY, TURN_JIGGLE_WAVES, TURN_LENGTH_JITTER, TURN_WOBBLE_HARMONIC, TURN_WOBBLE_RAD,
  HOP_MOTION, HOP_SQUASH, HOP_SQUASH_FADE, HOP_WOBBLE_RAD, SPIN_TURN_BULGE, SPIN_TURN_JITTER, SPIN_TURN_MIN_MS,
} from '../src/core/motionConstants.js';
import {
  ACCESSORY_DARKEN, ACCESSORY_PARTS_MAX, ACCESSORY_SLOTS, ACCESSORY_TINT_ACCENT_WHITE, AVATAR_ACCESSORIES, AVATAR_ACCESSORY_TABLE,
} from '../src/core/avatarAccessories.js';
import { AVATAR_SHAPES } from '../src/core/avatarShapes.js';
import { GAMUT_SEARCH, SRGB_CHROMA_CEILING } from '../src/core/oklab.js';
import { AVATAR_SHAPE_TABLE } from '../src/avatar/shapes.js';
import { AVATAR_FRAMING, FRAMED_NECK_ACCESSORIES, HEAD_ACCESSORIES } from '../src/core/avatarFraming.js';
import { AVATAR_STATES, DEFAULT_PALETTE } from '../src/core/palette.js';
import {
  BABBLE_COMMA_CHANCE, BABBLE_CONSONANTS, BABBLE_MAX_SYLLABLES, BABBLE_STOP_CHANCE, BABBLE_VOWELS,
} from '../src/core/mouth.js';
import {
  EMPHASIS_WORDS, GESTURE_AFTER_PAUSE_CHANCE, GESTURE_FORCED_AT_WORDS, GESTURE_NOD_CHANCE,
  GESTURE_RANDOM_CHANCE, GESTURE_RANDOM_FROM_WORDS, GESTURE_RANGES, GESTURE_TILT_DEG,
  type GestureKind,
} from '../src/core/speechGestures.js';
import { STROKE, FACE_LAYOUT } from '../src/cube/cubeDrawings.js';
import {
  ACCESSORY_LAND, ACCESSORY_PAINT_ALPHA, ACCESSORY_SPRING_MAX_DT, ACCESSORY_SPRING_SUBSTEPS, ACCESSORY_STROKES, CORD_KICK, CORD_SPRING,
  CORD_LAND, CORD_SWING_MAX, FACE_ACCESSORY_SPRING, FACE_TRAIT_BROWS, FACE_TRAIT_EYES, FACE_TRAIT_MOUTHS, GLARE_PATH, GLASSES_FRAMES,
  GLASSES_LOOK, GLASSES_REACTION, LENS_ROUND_R, LENS_SUN_PATH, MONOCLE_CORD, MOUSTACHE_PATHS, MOUSTACHE_REACTION,
  MOUSTACHE_SCALE, MOUSTACHE_Y, MOUTH_Y_MOUSTACHE, SUN_SHINE_PATH,
} from '../src/cube/accessoryFace.js';
import { ACCESSORY_ROLL_TIP } from '../src/cube/accessoryMount.js';
import {
  HAT_LAG, HAT_LAG_GAIN, SWAY_ANCHOR_UP, SWAY_GAIN, SWAY_LAND, SWAY_MAX, SWAY_MIN_DT, SWAY_SPRING,
} from '../src/cube/accessoryMotion.js';
import {
  ANGULAR_MOTION_GAIN, ANGULAR_MOTION_MAX, CUBE_CORNER_RADIUS, CUBE_FACES, CUBE_HALF,
  CUBE_SPIN_PERIOD_MS, SPIN_TURN_DRAWS, TURN_VARIATION_DRAWS, CUBE_VERTICES, FACE_DEPTH, FACE_WIDTH, LIGHT, MAX_LIGHT,
  MAX_SHADE, ROLL_EMOTION_FAST_MS, ROLL_EMOTION_MS, ROLL_HALF_TURN_RAD, ROLL_QUARTER_MOTION,
  ROLL_SPEED_SCALE, ROLL_STATE_MS, SHADE_CONTRAST, SHADE_RGB, SHADING_THRESHOLD, SHEEN_ALPHA,
} from '../src/cube/cubeGeometry.js';
import {
  MOUTH_OPEN_DEPTH, MOUTH_OVAL_WIDEN, MOUTH_PRESS, MOUTH_SAMPLES_PER_SEGMENT,
} from '../src/cube/cubeMouth.js';
import {
  CUBE_STATES, FEATURE_ALPHA, FEATURE_RULE, type CubeState,
} from '../src/cube/cubePalette.js';
import {
  BOX_UNITS_PER_MF_EM, CUBE_PERSPECTIVE, EYE_UNITS_PER_MF_EM, FACE_SPIN_DROP, FACE_SPIN_ROLL_DEG,
  FACE_SPIN_WOBBLE_PEAK, FACE_SPIN_YAW_DEG, HEAD_GAIN, HEAD_KNEE, HEAD_LIMIT_DEG, HEAD_REACH,
  LAG_FAST_K, LAG_SLOW_K, LAG_SPEED_GAIN, SLEEP_EASE, SLEEP_EYES_EASE, SLEEP_EYES_SCALE,
  SLEEP_HEAD_DEG,
} from '../src/cube/cubeRig.js';
import {
  ROLL_FACE_DIP, ROLL_FACE_SWAP_AT, ROLL_HALF_CHANCE, ROLL_NEGATIVE_CHANCE,
} from '../src/cube/cubeRoll.js';

/*
 * The C header of the library's numbers (FACES_LIBRARY_PLAN.md block C): the one source the watch's
 * C engine (`mind_cubo`) reads instead of copying the TypeScript by hand. `cConstants()` gathers
 * every number a C engine uses from the library's own exports into plain data; `renderHeader()` turns
 * it into `c/mind_faces.h`, deterministically (no timestamp), so `test/cHeader.test.ts` can hold the
 * committed header to the library. `c/cli.ts` writes the file: `pnpm generate:c`.
 *
 * Deliberately left out (the C engine differs on purpose, or the value is the browser's):
 * - motion blur (the watch draws none; the web's avatars blur inside their canvas, avatarShading.ts);
 * - size calibration: `SIZE_CALIBRATION`, `MF_CALIBRATION`, `CUBE_ROOM_Y_EM`, `MD_STROKE_SCALE`, the
 *   amplitude anchors and the motion floors in CSS px (`MOTION_FLOOR_PX`): the watch has one size.
 *   Two values do come from the desktop size tables, `MF_EM_DESIGN_PX` (`MF_DESIGN_WIDTH` ×
 *   `MF_FACE_VW.desktop`) and `MF_PERSPECTIVE_EM` (`MF_PERSPECTIVE_EM.desktop`): they are the unit scale
 *   every `*_EM` value is expressed in, not a per-size calibration;
 * - anything DOM or CSS: the glyph rig's pivot and perspective (`MF_PIVOT`), `PART_GAP_EM`,
 *   `MOUTH_MIN_WIDTH_EM`, `MOUTH_TRANSITION_S`, `MIN_FRAME_GAP_MS`, `SVG_NS`;
 * - the eye and mouth drawings (`EYES`, `MOUTHS`, path strings): the C engine builds them in code
 *   today; generating them is a later step.
 */

/** How a number is written in C: `float` (`1.5f`), `double` (`0.85`), `int` (`16`) or `colour`
 *  (`0xa698ddu`). */
export type CNumberType = 'float' | 'double' | 'int' | 'colour';

export interface CScalar {
  kind: 'scalar';
  name: string;
  type: CNumberType;
  value: number;
  /** The TypeScript it comes from (`BLINK_INTERVAL_MS[0]`), prefixed with its file (under `src/`)
   *  when that is not the group's. */
  source: string;
  /** A word on what it is, when the name does not say it. */
  note?: string;
  /** A half-range: the code uses it as `random(-v, +v)` or a clamp to ±v, so the comment says `±`. */
  symmetric?: true;
}

export interface CString {
  kind: 'string';
  name: string;
  value: string;
  source: string;
  note?: string;
}

/** One cell of a table: a number, a UTF-8 string, or a bare C identifier (`IDLE`). */
export type CCell =
  | { type: CNumberType; value: number }
  | { type: 'string'; value: string }
  | { type: 'ident'; value: string };

/** A table, written as an X-macro: `#define NAME(X) X(a, b) X(c, d) …`. */
export interface CTable {
  kind: 'table';
  name: string;
  columns: readonly string[];
  rows: ReadonlyArray<readonly CCell[]>;
  source: string;
  note?: string;
}

export type CEntry = CScalar | CString | CTable;

export interface CGroup {
  title: string;
  /** The library file the group's sources live in, relative to `src/`. */
  file: string;
  entries: readonly CEntry[];
}

/** The command that writes the header, as the header itself says it. */
export const GENERATE_COMMAND = 'pnpm generate:c';

// ── Builders ───────────────────────────────────────────────────────────────────────────────────

type Range = readonly [number, number];

const scalar = (type: CNumberType) => (name: string, value: number, source: string, note?: string): CScalar =>
  ({ kind: 'scalar', type, name: `MF_${name}`, value, source, ...(note ? { note } : {}) });
const float = scalar('float');
const double = scalar('double');
const int = scalar('int');
const colour = scalar('colour');

/** A half-range `v` of a symmetric `[-v, +v]`: the comment starts with `±` and says how it is used. */
const half = (use: 'random' | 'clamp' | 'bound', name: string, value: number, source: string, note?: string): CScalar => ({
  ...float(name, value, source, [HALF_USE[use], note].filter(Boolean).join('; ')), symmetric: true,
});
const HALF_USE = {
  random: 'drawn from [-v, +v]', clamp: 'clamped to [-v, +v]', bound: 'the reach on each side of 0',
} as const;

const text = (name: string, value: string, source: string, note?: string): CString =>
  ({ kind: 'string', name: `MF_${name}`, value, source, ...(note ? { note } : {}) });

/** `[min, max)` as two floats: `<name>_MIN<unit>` and `<name>_MAX<unit>`. */
const range = (name: string, [min, max]: Range, source: string, unit = '', note?: string): CScalar[] => [
  float(`${name}_MIN${unit}`, min, `${source}[0]`, note),
  float(`${name}_MAX${unit}`, max, `${source}[1]`),
];

const table = (
  name: string, columns: readonly string[], rows: ReadonlyArray<readonly CCell[]>, source: string, note?: string,
): CTable => ({ kind: 'table', name: `MF_${name}`, columns, rows, source, ...(note ? { note } : {}) });

const str = (value: string): CCell => ({ type: 'string', value });
const ident = (value: string): CCell => ({ type: 'ident', value: value.toUpperCase() });
const cint = (value: number): CCell => ({ type: 'int', value });
const hex = (css: string): number => parseInt(css.slice(1), 16);
const rgb = ([r, g, b]: readonly [number, number, number]): number => (r << 16) | (g << 8) | b;

/** The face a cube state shows at rest (`stateEmotion`): knocked noqueado, sleeping sueño, idle calma;
 *  listening, thinking and speaking keep the face on show, which is calma when the face starts. */
function stateFaceName(state: CubeState): keyof typeof STATE_FACES {
  const name = stateEmotion({
    state: state === 'sleeping' ? 'idle' : state,
    energy: null,
    knocked: state === 'error',
    sleeping: state === 'sleeping',
  }, 'calma');
  if (!(name in STATE_FACES)) throw new RangeError(`no state face for ${state}: ${name}`);
  return name as keyof typeof STATE_FACES;
}

const GESTURE_KINDS: readonly GestureKind[] = ['question', 'exclaim', 'pause', 'nod', 'sway'];

/** An SVG path of absolute M, L, Q, C and Z commands as segments: the command, then its control points
 *  and its end point (padded with zeros to six numbers), as the C engine's `mind_cubo_seg_t`. */
export function pathSegments(d: string): Array<{ op: 'M' | 'L' | 'Q' | 'C' | 'Z'; p: number[] }> {
  const tokens = d.match(/[A-Za-z]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
  const counts = { M: 2, L: 2, Q: 4, C: 6, Z: 0 } as const;
  const out: Array<{ op: 'M' | 'L' | 'Q' | 'C' | 'Z'; p: number[] }> = [];
  let i = 0;
  while (i < tokens.length) {
    const op = tokens[i++]!;
    if (!(op in counts)) throw new RangeError(`unsupported path command ${op} in ${d}`);
    const n = counts[op as keyof typeof counts];
    const p = tokens.slice(i, i + n).map(Number);
    if (p.length !== n || p.some((v) => !Number.isFinite(v))) throw new RangeError(`bad numbers after ${op} in ${d}`);
    i += n;
    out.push({ op: op as keyof typeof counts, p: [...p, ...Array.from({ length: 6 - n }, () => 0)] });
  }
  return out;
}

/** A path as an X-macro table of segments: X(op, p0 … p5), op M, L, Q, C or Z. */
const pathTable = (name: string, d: string, source: string, note: string): CTable =>
  table(name, ['op', 'p0', 'p1', 'p2', 'p3', 'p4', 'p5'],
    pathSegments(d).map(({ op, p }) => [ident(op), ...p.map((value): CCell => ({ type: 'float', value }))]), source, note);

/** The most spin axes a shape has (nube's three): MF_AVATAR_SHAPES pads every row to this many. */
const MAX_SPIN_AXES = 3;

/** One row of MF_AVATAR_SHAPES: the shape's id, its rest pose row by row, its turn kind, its spin
 *  axes (padded with zeros), its face layout and its size factor. */
function avatarRow(id: (typeof AVATAR_SHAPES)[number]): CCell[] {
  const shape = AVATAR_SHAPE_TABLE[id];
  const f = (value: number): CCell => ({ type: 'float', value });
  const axes = shape.turns.kind === 'spin' ? shape.turns.axes : [];
  if (axes.length > MAX_SPIN_AXES) throw new RangeError(`${id}: more than ${MAX_SPIN_AXES} spin axes`);
  const padded = [...axes, ...Array.from({ length: MAX_SPIN_AXES - axes.length }, () => [0, 0, 0] as const)];
  return [
    ident(id), ...shape.rest.flat().map(f), ident(shape.turns.kind), cint(axes.length), ...padded.flat().map(f),
    f(shape.face.s), f(shape.face.y), f(shape.face.d), f(shape.size),
  ];
}

// ── The constants ──────────────────────────────────────────────────────────────────────────────

/** Every number of the header, by group, read from the library's exports. */
export function cConstants(): CGroup[] {
  const emPx = (MF_DESIGN_WIDTH * MF_FACE_VW.desktop) / 100;
  return [
    {
      title: 'Units', file: 'core/motionConstants.ts', entries: [
        float('EM_DESIGN_PX', emPx, 'mfEm', 'design px in one em of MindFace\'s desktop face: every *_EM value is design px / this'),
        float('FRAME_MS', FRAME_MS, 'FRAME_MS', 'a 60 Hz frame: per-frame eases and chances assume it'),
        float('MAX_STEP_MS', MAX_STEP_MS, 'MAX_STEP_MS', 'the longest step taken at once'),
        float('FIRST_STEP_MS', FIRST_STEP_MS, 'FIRST_STEP_MS'),
      ],
    },
    {
      title: 'Blink', file: 'core/motionConstants.ts', entries: [
        float('BLINK_CLOSE_MS', BLINK_CLOSE_MS, 'BLINK_CLOSE_MS'),
        float('BLINK_CLOSED_MS', BLINK_CLOSED_MS, 'BLINK_CLOSED_MS'),
        float('BLINK_OPEN_MS', BLINK_OPEN_MS, 'BLINK_OPEN_MS'),
        float('BLINK_CLOSED_SCALE', BLINK_CLOSED_SCALE, 'BLINK_CLOSED_SCALE', 'eye scaleY when shut'),
        ...range('BLINK_INTERVAL', BLINK_INTERVAL_MS, 'BLINK_INTERVAL_MS', '_MS'),
        float('DOUBLE_BLINK_CHANCE', DOUBLE_BLINK_CHANCE, 'DOUBLE_BLINK_CHANCE'),
        ...range('DOUBLE_BLINK_GAP', DOUBLE_BLINK_GAP_MS, 'DOUBLE_BLINK_GAP_MS', '_MS'),
      ],
    },
    {
      title: 'Saccades', file: 'core/motionConstants.ts', entries: [
        half('random', 'SACCADE_RANGE_X_EM', SACCADE_RANGE_EM.x, 'SACCADE_RANGE_EM.x', 'mfEm(30) = 30/288; also the follow scale: follow × v'),
        half('random', 'SACCADE_RANGE_Y_EM', SACCADE_RANGE_EM.y, 'SACCADE_RANGE_EM.y', 'mfEm(20) = 20/288; also the follow scale: follow × v'),
        float('SACCADE_SPEED_INITIAL', SACCADE_SPEED_INITIAL, 'SACCADE_SPEED_INITIAL', 'per 60 Hz frame'),
        ...range('SACCADE_SPEED', SACCADE_SPEED, 'SACCADE_SPEED'),
        float('SACCADE_QUICK_CHANCE', SACCADE_QUICK_CHANCE, 'SACCADE_QUICK_CHANCE'),
        ...range('SACCADE_QUICK', SACCADE_QUICK_MS, 'SACCADE_QUICK_MS', '_MS'),
        ...range('SACCADE_SLOW', SACCADE_SLOW_MS, 'SACCADE_SLOW_MS', '_MS'),
        float('EYE_DIVERGENCE_OUT', EYE_DIVERGENCE.out, 'EYE_DIVERGENCE.out'),
        float('EYE_DIVERGENCE_IN', EYE_DIVERGENCE.in, 'EYE_DIVERGENCE.in'),
      ],
    },
    {
      title: 'Head: the ambient move', file: 'core/motionConstants.ts', entries: [
        float('HEAD_CAMERA_CHANCE', HEAD_CAMERA_CHANCE, 'HEAD_CAMERA_CHANCE'),
        half('random', 'HEAD_CAMERA_X_DEG', HEAD_CAMERA_DEG.x, 'HEAD_CAMERA_DEG.x'),
        half('random', 'HEAD_CAMERA_Y_DEG', HEAD_CAMERA_DEG.y, 'HEAD_CAMERA_DEG.y'),
        half('random', 'HEAD_AROUND_X_DEG', HEAD_AROUND_DEG.x, 'HEAD_AROUND_DEG.x', 'also the follow scale: follow × v'),
        half('random', 'HEAD_AROUND_Y_DEG', HEAD_AROUND_DEG.y, 'HEAD_AROUND_DEG.y', 'also the follow scale: follow × v'),
        ...range('HEAD_MOVE', HEAD_MOVE_MS, 'HEAD_MOVE_MS', '_MS'),
        ...range('HEAD_MOVE_Y_RATIO', HEAD_MOVE_Y_RATIO, 'HEAD_MOVE_Y_RATIO'),
        half('random', 'HEAD_ARC_X_DEG', HEAD_ARC_DEG.x, 'HEAD_ARC_DEG.x'),
        half('random', 'HEAD_ARC_Y_DEG', HEAD_ARC_DEG.y, 'HEAD_ARC_DEG.y'),
        ...range('HEAD_REST', HEAD_REST_MS, 'HEAD_REST_MS', '_MS'),
        float('HEAD_CORRECTION_CHANCE', HEAD_CORRECTION_CHANCE, 'HEAD_CORRECTION_CHANCE', 'per 60 Hz frame'),
        half('random', 'HEAD_CORRECTION_X_DEG', HEAD_CORRECTION_DEG.x, 'HEAD_CORRECTION_DEG.x'),
        half('random', 'HEAD_CORRECTION_Y_DEG', HEAD_CORRECTION_DEG.y, 'HEAD_CORRECTION_DEG.y'),
        ...range('HEAD_CORRECTION', HEAD_CORRECTION_MS, 'HEAD_CORRECTION_MS', '_MS'),
        ...range('HEAD_CORRECTION_Y_RATIO', HEAD_CORRECTION_Y_RATIO, 'HEAD_CORRECTION_Y_RATIO'),
        half('random', 'HEAD_CORRECTION_ARC_DEG', HEAD_CORRECTION_ARC_DEG, 'HEAD_CORRECTION_ARC_DEG'),
        half('clamp', 'HEAD_CORRECTION_LIMIT_X_DEG', HEAD_CORRECTION_LIMIT_DEG.x, 'HEAD_CORRECTION_LIMIT_DEG.x', 'around + one correction'),
        half('clamp', 'HEAD_CORRECTION_LIMIT_Y_DEG', HEAD_CORRECTION_LIMIT_DEG.y, 'HEAD_CORRECTION_LIMIT_DEG.y', 'around + one correction'),
        half('clamp', 'HEAD_ENVELOPE_X_DEG', HEAD_ENVELOPE_DEG.x, 'HEAD_ENVELOPE_DEG.x'),
        half('clamp', 'HEAD_ENVELOPE_Y_DEG', HEAD_ENVELOPE_DEG.y, 'HEAD_ENVELOPE_DEG.y'),
        half('clamp', 'HEAD_ENVELOPE_Z_DEG', HEAD_ENVELOPE_DEG.z, 'HEAD_ENVELOPE_DEG.z'),
      ],
    },
    {
      title: 'Head: the micro-drift', file: 'core/motionConstants.ts', entries: [
        float('DRIFT_STEP_PER_FRAME', DRIFT_STEP_PER_FRAME, 'DRIFT_STEP_PER_FRAME', 'phase step per 60 Hz frame, × each frequency'),
        float('DRIFT_FREQ_X', DRIFT_FREQ.x, 'DRIFT_FREQ.x'),
        float('DRIFT_FREQ_Y', DRIFT_FREQ.y, 'DRIFT_FREQ.y'),
        float('DRIFT_FREQ_X2', DRIFT_FREQ.x2, 'DRIFT_FREQ.x2'),
        float('DRIFT_FREQ_Y2', DRIFT_FREQ.y2, 'DRIFT_FREQ.y2'),
        float('DRIFT_AMP_X_DEG', DRIFT_AMP_DEG.x, 'DRIFT_AMP_DEG.x'),
        float('DRIFT_AMP_X2_DEG', DRIFT_AMP_DEG.x2, 'DRIFT_AMP_DEG.x2'),
        float('DRIFT_AMP_Y_DEG', DRIFT_AMP_DEG.y, 'DRIFT_AMP_DEG.y'),
        float('DRIFT_AMP_Y2_DEG', DRIFT_AMP_DEG.y2, 'DRIFT_AMP_DEG.y2'),
        float('DRIFT_HARMONIC_X2', DRIFT_HARMONIC.x2, 'DRIFT_HARMONIC.x2', 'sin(phase_x2 × this)'),
        float('DRIFT_HARMONIC_Y2', DRIFT_HARMONIC.y2, 'DRIFT_HARMONIC.y2', 'sin(phase_y2 × this)'),
        half('bound', 'DRIFT_MAX_X_DEG', DRIFT_MAX_DEG.x, 'DRIFT_MAX_DEG.x'),
        half('bound', 'DRIFT_MAX_Y_DEG', DRIFT_MAX_DEG.y, 'DRIFT_MAX_DEG.y'),
      ],
    },
    {
      title: 'Breath', file: 'core/motionConstants.ts', entries: [
        float('BREATH_RATE_PER_MS', BREATH_RATE_PER_MS, 'BREATH_RATE_PER_MS', 'radians per ms'),
        float('BREATH_AMP_EM', BREATH_AMP_EM, 'BREATH_AMP_EM', 'mfEm(24) = 24/288'),
        float('BREATH_HARMONIC_EM', BREATH_HARMONIC_EM, 'BREATH_HARMONIC_EM', 'mfEm(5) = 5/288'),
        float('BREATH_HARMONIC', BREATH_HARMONIC, 'BREATH_HARMONIC', 'sin(phase × this)'),
        float('BREATH_MAX_EM', BREATH_MAX_EM, 'BREATH_MAX_EM'),
        float('SLEEP_BREATH_RATE', SLEEP_BREATH_RATE, 'SLEEP_BREATH_RATE'),
      ],
    },
    {
      title: 'Looking at the camera and following a target', file: 'core/motionConstants.ts', entries: [
        float('LOOK_DEFAULT_HOLD_MS', LOOK_DEFAULT_HOLD_MS, 'LOOK_DEFAULT_HOLD_MS'),
        float('LOOK_HOLD_MS', LOOK_HOLD_MS, 'LOOK_HOLD_MS', 'what a state change passes'),
        half('random', 'LOOK_TARGET_X_DEG', LOOK_TARGET_DEG.x, 'LOOK_TARGET_DEG.x'),
        half('random', 'LOOK_TARGET_Y_DEG', LOOK_TARGET_DEG.y, 'LOOK_TARGET_DEG.y'),
        ...range('LOOK_MOVE', LOOK_MOVE_MS, 'LOOK_MOVE_MS', '_MS'),
        ...range('LOOK_Y_RATIO', LOOK_Y_RATIO, 'LOOK_Y_RATIO'),
        half('random', 'LOOK_ARC_DEG', LOOK_ARC_DEG, 'LOOK_ARC_DEG'),
        float('LOOK_FOLLOW_MS', LOOK_FOLLOW_MS, 'LOOK_FOLLOW_MS'),
        float('FOLLOW_HEAD_EASE', FOLLOW_HEAD_EASE, 'FOLLOW_HEAD_EASE', 'per 60 Hz frame'),
        float('FOLLOW_EYE_SPEED', FOLLOW_EYE_SPEED, 'FOLLOW_EYE_SPEED', 'per 60 Hz frame'),
      ],
    },
    {
      title: 'Speaking: the base the gestures start from', file: 'core/motionConstants.ts', entries: [
        half('random', 'SPEECH_BASE_X_DEG', SPEECH_BASE_DEG.x, 'SPEECH_BASE_DEG.x'),
        half('random', 'SPEECH_BASE_Y_DEG', SPEECH_BASE_DEG.y, 'SPEECH_BASE_DEG.y'),
        ...range('SPEECH_MOVE', SPEECH_MOVE_MS, 'SPEECH_MOVE_MS', '_MS'),
        ...range('SPEECH_Y_RATIO', SPEECH_Y_RATIO, 'SPEECH_Y_RATIO'),
        ...range('SPEECH_RESUME', SPEECH_RESUME_MS, 'SPEECH_RESUME_MS', '_MS'),
        float('SPEECH_DRIFT_PER_FRAME', SPEECH_DRIFT_PER_FRAME, 'SPEECH_DRIFT_PER_FRAME'),
        int('GESTURE_QUEUE_MAX', GESTURE_QUEUE_MAX, 'GESTURE_QUEUE_MAX'),
      ],
    },
    {
      title: 'Speaking: the gestures', file: 'core/speechGestures.ts', entries: [
        float('GESTURE_AFTER_PAUSE_CHANCE', GESTURE_AFTER_PAUSE_CHANCE, 'GESTURE_AFTER_PAUSE_CHANCE', 'after , or .'),
        float('GESTURE_RANDOM_CHANCE', GESTURE_RANDOM_CHANCE, 'GESTURE_RANDOM_CHANCE'),
        int('GESTURE_RANDOM_FROM_WORDS', GESTURE_RANDOM_FROM_WORDS, 'GESTURE_RANDOM_FROM_WORDS'),
        int('GESTURE_FORCED_AT_WORDS', GESTURE_FORCED_AT_WORDS, 'GESTURE_FORCED_AT_WORDS'),
        float('GESTURE_NOD_CHANCE', GESTURE_NOD_CHANCE, 'GESTURE_NOD_CHANCE', 'after plain text: a nod, else a sway'),
        ...GESTURE_KINDS.flatMap((kind) => {
          const name = `GESTURE_${kind.toUpperCase()}`;
          const { x, y, ms } = GESTURE_RANGES[kind];
          return [
            ...range(`${name}_X`, x, `GESTURE_RANGES.${kind}.x`, '_DEG'),
            ...range(`${name}_Y`, y, `GESTURE_RANGES.${kind}.y`, '_DEG'),
            ...range(name, ms, `GESTURE_RANGES.${kind}.ms`, '_MS'),
          ];
        }),
        ...range('GESTURE_TILT_STRONG', GESTURE_TILT_DEG.strong, 'GESTURE_TILT_DEG.strong', '_DEG', 'after ? and !'),
        ...range('GESTURE_TILT_PAUSE', GESTURE_TILT_DEG.pause, 'GESTURE_TILT_DEG.pause', '_DEG', 'after , and ;'),
        ...range('GESTURE_TILT_PLAIN', GESTURE_TILT_DEG.plain, 'GESTURE_TILT_DEG.plain', '_DEG', 'after anything else'),
        int('EMPHASIS_ES_COUNT', EMPHASIS_WORDS.es.length, 'EMPHASIS_WORDS.es.length'),
        table('EMPHASIS_ES', ['word'], EMPHASIS_WORDS.es.map((word) => [str(word)]), 'EMPHASIS_WORDS.es', 'Spanish'),
        int('EMPHASIS_EN_COUNT', EMPHASIS_WORDS.en.length, 'EMPHASIS_WORDS.en.length'),
        table('EMPHASIS_EN', ['word'], EMPHASIS_WORDS.en.map((word) => [str(word)]), 'EMPHASIS_WORDS.en', 'English'),
      ],
    },
    {
      title: 'Start-up and recovery', file: 'core/motionConstants.ts', entries: [
        ...range('START_SACCADE', START_SACCADE_MS, 'START_SACCADE_MS', '_MS'),
        ...range('START_HEAD', START_HEAD_MS, 'START_HEAD_MS', '_MS'),
        ...range('RECOVER_SACCADE', RECOVER_SACCADE_MS, 'RECOVER_SACCADE_MS', '_MS'),
        ...range('RECOVER_HEAD', RECOVER_HEAD_MS, 'RECOVER_HEAD_MS', '_MS'),
      ],
    },
    {
      title: 'The mouth: openings (scaleY) and letter timings', file: 'core/motionConstants.ts', entries: [
        ...(['a', 'e', 'o', 'i', 'u', 'labial', 'dental', 'pause'] as const).map((letter) =>
          float(`MOUTH_OPEN_${letter.toUpperCase()}`, MOUTH_OPEN[letter], `MOUTH_OPEN.${letter}`)),
        ...(['a', 'e', 'o', 'i', 'u', 'labial', 'dental'] as const).map((letter) =>
          text(`MOUTH_LETTERS_${letter.toUpperCase()}`, MOUTH_LETTERS[letter], `MOUTH_LETTERS.${letter}`)),
        text('MOUTH_PAUSES', MOUTH_PAUSES.join(''), 'MOUTH_PAUSES', 'one character each'),
        ...range('MOUTH_DEFAULT', MOUTH_DEFAULT, 'MOUTH_DEFAULT', '', 'any other character'),
        ...range('MOUTH_FALLBACK', MOUTH_FALLBACK, 'MOUTH_FALLBACK', '', 'no word at all'),
        float('MOUTH_MAX_OPEN', MOUTH_MAX_OPEN, 'MOUTH_MAX_OPEN'),
        text('MOUTH_VOWELS', MOUTH_VOWELS, 'MOUTH_VOWELS', 'the letters that last MF_MOUTH_VOWEL_MS'),
        float('MOUTH_CONSONANT_MS', MOUTH_CHAR_MS.consonant, 'MOUTH_CHAR_MS.consonant', 'any other character'),
        float('MOUTH_VOWEL_MS', MOUTH_CHAR_MS.vowel, 'MOUTH_CHAR_MS.vowel'),
        float('MOUTH_PAUSE_MS', MOUTH_CHAR_MS.pause, 'MOUTH_CHAR_MS.pause'),
        float('MOUTH_SMOOTHING', MOUTH_SMOOTHING, 'MOUTH_SMOOTHING', 'per 60 Hz frame'),
      ],
    },
    {
      title: 'The mouth: babble', file: 'core/mouth.ts', entries: [
        text('BABBLE_CONSONANTS', BABBLE_CONSONANTS, 'BABBLE_CONSONANTS'),
        text('BABBLE_VOWELS', BABBLE_VOWELS, 'BABBLE_VOWELS'),
        int('BABBLE_MAX_SYLLABLES', BABBLE_MAX_SYLLABLES, 'BABBLE_MAX_SYLLABLES'),
        float('BABBLE_STOP_CHANCE', BABBLE_STOP_CHANCE, 'BABBLE_STOP_CHANCE', '1/12'),
        float('BABBLE_COMMA_CHANCE', BABBLE_COMMA_CHANCE, 'BABBLE_COMMA_CHANCE', '1/7, above the stop\'s'),
      ],
    },
    {
      title: 'States', file: 'core/faceState.ts', entries: [
        int('FACE_STATE_COUNT', FACE_STATES.length, 'FACE_STATES.length'),
        table('FACE_STATES', ['state'], FACE_STATES.map((state) => [ident(state)]), 'FACE_STATES',
          'the five face states, ERROR last: indexes only itself; the cube\'s six are MF_CUBE_STATES'),
        float('STATE_DWELL_MS', STATE_DWELL_MS, 'STATE_DWELL_MS'),
        int('STATE_FACE_COUNT', Object.keys(STATE_FACES).length, 'catalogue/expressions.ts STATE_FACES (keys)'),
        table('STATE_FACES', ['name', 'glyph'],
          Object.entries(STATE_FACES).map(([name, glyph]) => [str(name), str(glyph)]),
          'catalogue/expressions.ts STATE_FACES'),
        table('CUBE_STATE_FACE', ['state', 'name', 'glyph'],
          CUBE_STATES.map((state) => {
            const name = stateFaceName(state);
            return [ident(state), str(name), str(STATE_FACES[name])];
          }),
          'core/faceMood.ts stateEmotion',
          'row i is MF_CUBE_STATES row i (index it with that enum); listening, thinking, speaking keep the face on show (calma at start)'),
      ],
    },
    {
      title: 'The cube', file: 'cube/cubeGeometry.ts', entries: [
        float('CUBE_HALF', CUBE_HALF, 'CUBE_HALF', 'box units: the face\'s box is 100 across'),
        float('CUBE_CORNER_RADIUS', CUBE_CORNER_RADIUS, 'CUBE_CORNER_RADIUS'),
        float('FACE_WIDTH', FACE_WIDTH, 'FACE_WIDTH', '% of the box'),
        float('FACE_DEPTH', FACE_DEPTH, 'FACE_DEPTH', 'CUBE_HALF × 1.15'),
        float('LIGHT_X', LIGHT[0], 'LIGHT[0]', 'normalised'),
        float('LIGHT_Y', LIGHT[1], 'LIGHT[1]'),
        float('LIGHT_Z', LIGHT[2], 'LIGHT[2]'),
        float('MAX_LIGHT', MAX_LIGHT, 'MAX_LIGHT'),
        float('MAX_SHADE', MAX_SHADE, 'MAX_SHADE'),
        float('SHADING_THRESHOLD', SHADING_THRESHOLD, 'SHADING_THRESHOLD', 'below this motion: flat'),
        float('SHADE_CONTRAST', SHADE_CONTRAST, 'SHADE_CONTRAST'),
        float('SHEEN_ALPHA', SHEEN_ALPHA, 'SHEEN_ALPHA'),
        colour('SHADE_RGB', rgb(SHADE_RGB), 'SHADE_RGB'),
        table('CUBE_VERTICES', ['x', 'y', 'z'], CUBE_VERTICES.map((v) => v.map(cint)), 'CUBE_VERTICES',
          'index = 4·[x>0] + 2·[y>0] + [z>0]'),
        table('CUBE_FACES', ['a', 'b', 'c', 'd', 'nx', 'ny', 'nz'],
          CUBE_FACES.map(({ idx, normal }) => [...idx, ...normal].map(cint)), 'CUBE_FACES',
          'vertex indices around the face, outward normal'),
      ],
    },
    {
      title: 'The roll', file: 'cube/cubeGeometry.ts', entries: [
        float('ROLL_STATE_MS', ROLL_STATE_MS, 'ROLL_STATE_MS'),
        float('ROLL_EMOTION_MS', ROLL_EMOTION_MS, 'ROLL_EMOTION_MS'),
        float('ROLL_EMOTION_FAST_MS', ROLL_EMOTION_FAST_MS, 'ROLL_EMOTION_FAST_MS', 'while speaking'),
        float('ROLL_SPEED_SCALE', ROLL_SPEED_SCALE, 'ROLL_SPEED_SCALE'),
        float('ROLL_HALF_TURN_RAD', ROLL_HALF_TURN_RAD, 'ROLL_HALF_TURN_RAD', 'above: a half turn'),
        float('ROLL_QUARTER_MOTION', ROLL_QUARTER_MOTION, 'ROLL_QUARTER_MOTION'),
        float('ROLL_NEGATIVE_CHANCE', ROLL_NEGATIVE_CHANCE, 'cube/cubeRoll.ts ROLL_NEGATIVE_CHANCE'),
        float('ROLL_HALF_CHANCE', ROLL_HALF_CHANCE, 'cube/cubeRoll.ts ROLL_HALF_CHANCE'),
        float('ROLL_FACE_SWAP_AT', ROLL_FACE_SWAP_AT, 'cube/cubeRoll.ts ROLL_FACE_SWAP_AT', 'progress where the face is swapped; an emotion before it rides the turn'),
        float('ROLL_FACE_DIP', ROLL_FACE_DIP, 'cube/cubeRoll.ts ROLL_FACE_DIP', 'opacity 1 - this·sin(πp)'),
      ],
    },
    {
      title: 'Every turn a little different (motion v2)', file: 'core/motionConstants.ts', entries: [
        int('TURN_VARIATION_DRAWS', TURN_VARIATION_DRAWS, 'cube/cubeGeometry.ts TURN_VARIATION_DRAWS',
          'random draws per turn, after its three, in order: jiggle size, sign, waves; wobble axis z, φ; wobble size, sign; harmonic; length'),
        ...range('TURN_WOBBLE', TURN_WOBBLE_RAD, 'TURN_WOBBLE_RAD', '_RAD', 'the wobble a·(sin πp + h·sin 3πp): |a|, either sign'),
        half('random', 'TURN_WOBBLE_HARMONIC', TURN_WOBBLE_HARMONIC, 'TURN_WOBBLE_HARMONIC', 'h'),
        float('FACE_WOBBLE_SHARE', FACE_WOBBLE_SHARE, 'FACE_WOBBLE_SHARE', 'the face turns this share of the wobble, about its axis'),
        ...range('TURN_JIGGLE', TURN_JIGGLE, 'TURN_JIGGLE', '', 'height × 1 + e·sin(nπp)·(1-p)^decay: |e|, either sign; width 1/√height'),
        int('TURN_JIGGLE_WAVES_MIN', TURN_JIGGLE_WAVES[0], 'TURN_JIGGLE_WAVES[0]', 'n, an integer drawn from MIN..MAX'),
        int('TURN_JIGGLE_WAVES_MAX', TURN_JIGGLE_WAVES[1], 'TURN_JIGGLE_WAVES[1]'),
        float('TURN_JIGGLE_DECAY', TURN_JIGGLE_DECAY, 'TURN_JIGGLE_DECAY'),
        ...range('TURN_LENGTH', TURN_LENGTH_JITTER, 'TURN_LENGTH_JITTER', '', 'the turn\'s length × this'),
      ],
    },
    {
      title: 'The avatar shapes\' turns: spins and hops', file: 'core/motionConstants.ts', entries: [
        int('SPIN_TURN_DRAWS', SPIN_TURN_DRAWS, 'cube/cubeGeometry.ts SPIN_TURN_DRAWS',
          'random draws a spin or a hop takes before its variation, in order: direction, axis, jitter z, φ'),
        float('SPIN_TURN_JITTER', SPIN_TURN_JITTER, 'SPIN_TURN_JITTER', 'a spin\'s axis: norm(axis + v·j), j a random unit vector'),
        float('SPIN_TURN_MIN_MS', SPIN_TURN_MIN_MS, 'SPIN_TURN_MIN_MS', 'a spin lasts at least this, after its length jitter'),
        float('SPIN_TURN_BULGE', SPIN_TURN_BULGE, 'SPIN_TURN_BULGE', 'a spin\'s height × (1 + v·sin πp)'),
        ...range('HOP_WOBBLE', HOP_WOBBLE_RAD, 'HOP_WOBBLE_RAD', '_RAD', 'a hop\'s wobble |a|, either sign'),
        float('HOP_SQUASH', HOP_SQUASH, 'HOP_SQUASH', 'a hop\'s height × (1 - v·sin 2πp·(1 - fade·p))'),
        float('HOP_SQUASH_FADE', HOP_SQUASH_FADE, 'HOP_SQUASH_FADE'),
        float('HOP_MOTION', HOP_MOTION, 'HOP_MOTION', 'a hop\'s motion v·sin πp'),
      ],
    },
    {
      title: 'The loader\'s spin', file: 'cube/cubeGeometry.ts', entries: [
        float('SPIN_PERIOD_MS', CUBE_SPIN_PERIOD_MS, 'CUBE_SPIN_PERIOD_MS'),
        float('SPIN_AXIS_TILT_X', SPIN_AXIS_TILT.x, 'core/motionConstants.ts SPIN_AXIS_TILT.x', 'the axis (x + d·sin(t/ms.x), 1, z + d·cos(t/ms.z)), normalised'),
        float('SPIN_AXIS_TILT_Z', SPIN_AXIS_TILT.z, 'core/motionConstants.ts SPIN_AXIS_TILT.z'),
        float('SPIN_AXIS_DRIFT', SPIN_AXIS_DRIFT, 'core/motionConstants.ts SPIN_AXIS_DRIFT', 'd'),
        float('SPIN_DRIFT_X_MS', SPIN_DRIFT_MS.x, 'core/motionConstants.ts SPIN_DRIFT_MS.x', 't in ms of spin'),
        float('SPIN_DRIFT_Z_MS', SPIN_DRIFT_MS.z, 'core/motionConstants.ts SPIN_DRIFT_MS.z'),
        float('SPIN_STRETCH', SPIN_STRETCH, 'core/motionConstants.ts SPIN_STRETCH', 'height × (1 + v·sin 2x), x = 2π·phase'),
        float('ANGULAR_MOTION_GAIN', ANGULAR_MOTION_GAIN, 'ANGULAR_MOTION_GAIN', 'deg/ms → motion'),
        float('ANGULAR_MOTION_MAX', ANGULAR_MOTION_MAX, 'ANGULAR_MOTION_MAX'),
        float('FACE_SPIN_DROP', FACE_SPIN_DROP, 'cube/cubeRig.ts FACE_SPIN_DROP', 'box units'),
        float('FACE_SPIN_ROLL_DEG', FACE_SPIN_ROLL_DEG, 'cube/cubeRig.ts FACE_SPIN_ROLL_DEG'),
        float('FACE_SPIN_YAW_DEG', FACE_SPIN_YAW_DEG, 'cube/cubeRig.ts FACE_SPIN_YAW_DEG'),
        float('FACE_SPIN_WOBBLE_PEAK', FACE_SPIN_WOBBLE_PEAK, 'cube/cubeRig.ts FACE_SPIN_WOBBLE_PEAK'),
      ],
    },
    {
      title: 'The rig: head gain, lag, sleep and units', file: 'cube/cubeRig.ts', entries: [
        float('HEAD_GAIN', HEAD_GAIN, 'HEAD_GAIN'),
        float('HEAD_REACH', HEAD_REACH, 'HEAD_REACH'),
        float('HEAD_KNEE', HEAD_KNEE, 'HEAD_KNEE'),
        half('clamp', 'HEAD_LIMIT_X_DEG', HEAD_LIMIT_DEG.x, 'HEAD_LIMIT_DEG.x', '(envelope + drift) × reach'),
        half('clamp', 'HEAD_LIMIT_Y_DEG', HEAD_LIMIT_DEG.y, 'HEAD_LIMIT_DEG.y'),
        half('clamp', 'HEAD_LIMIT_Z_DEG', HEAD_LIMIT_DEG.z, 'HEAD_LIMIT_DEG.z'),
        float('LAG_SLOW_K', LAG_SLOW_K, 'LAG_SLOW_K', 'per 60 Hz frame'),
        float('LAG_SPEED_GAIN', LAG_SPEED_GAIN, 'LAG_SPEED_GAIN', '× head speed in deg/ms'),
        float('LAG_FAST_K', LAG_FAST_K, 'LAG_FAST_K'),
        float('SLEEP_HEAD_DEG', SLEEP_HEAD_DEG, 'SLEEP_HEAD_DEG'),
        float('SLEEP_EASE', SLEEP_EASE, 'SLEEP_EASE', 'per 60 Hz frame'),
        float('SLEEP_EYES_EASE', SLEEP_EYES_EASE, 'SLEEP_EYES_EASE', 'per 60 Hz frame'),
        float('SLEEP_EYES_SCALE', SLEEP_EYES_SCALE, 'SLEEP_EYES_SCALE'),
        float('EYE_UNITS_PER_MF_EM', EYE_UNITS_PER_MF_EM, 'EYE_UNITS_PER_MF_EM', 'face units per design em: 48·288/346'),
        float('BOX_UNITS_PER_MF_EM', BOX_UNITS_PER_MF_EM, 'BOX_UNITS_PER_MF_EM', 'box units per design em'),
        float('PERSPECTIVE_EM', MF_PERSPECTIVE_EM.desktop, 'core/motionConstants.ts MF_PERSPECTIVE_EM.desktop', 'mfEm(900)'),
        float('CUBE_PERSPECTIVE', CUBE_PERSPECTIVE, 'CUBE_PERSPECTIVE', 'box units'),
      ],
    },
    {
      title: 'The painted face', file: 'cube/cubeDrawings.ts', entries: [
        float('FACE_EYE_X', FACE_LAYOUT.eyeX, 'FACE_LAYOUT.eyeX', 'face units: the face is 100 across'),
        float('FACE_EYE_Y', FACE_LAYOUT.eyeY, 'FACE_LAYOUT.eyeY'),
        float('FACE_EYE_SCALE', FACE_LAYOUT.eyeScale, 'FACE_LAYOUT.eyeScale'),
        float('FACE_MOUTH_Y', FACE_LAYOUT.mouthY, 'FACE_LAYOUT.mouthY'),
        float('FACE_MOUTH_SCALE', FACE_LAYOUT.mouthScale, 'FACE_LAYOUT.mouthScale'),
        float('STROKE', STROKE, 'STROKE', 'the drawings\' stroke width'),
        float('MOUTH_OPEN_DEPTH', MOUTH_OPEN_DEPTH, 'cube/cubeMouth.ts MOUTH_OPEN_DEPTH', 'mouth units'),
        float('MOUTH_PRESS_NARROW', MOUTH_PRESS.narrow, 'cube/cubeMouth.ts MOUTH_PRESS.narrow'),
        float('MOUTH_PRESS_FLAT', MOUTH_PRESS.flat, 'cube/cubeMouth.ts MOUTH_PRESS.flat'),
        float('MOUTH_OVAL_WIDEN', MOUTH_OVAL_WIDEN, 'cube/cubeMouth.ts MOUTH_OVAL_WIDEN'),
        int('MOUTH_SAMPLES_PER_SEGMENT', MOUTH_SAMPLES_PER_SEGMENT, 'cube/cubeMouth.ts MOUTH_SAMPLES_PER_SEGMENT'),
      ],
    },
    {
      title: 'Colours', file: 'cube/cubePalette.ts', entries: [
        int('CUBE_STATE_COUNT', CUBE_STATES.length, 'CUBE_STATES.length'),
        table('CUBE_STATES', ['state'], CUBE_STATES.map((state) => [ident(state)]), 'CUBE_STATES',
          'the cube\'s six states (the face states plus SLEEPING, ERROR last): the enum that indexes MF_AVATAR_DEFAULT_PALETTE and MF_CUBE_STATE_FACE, not MF_FACE_STATES'),
        float('FEATURE_ALPHA', FEATURE_ALPHA, 'FEATURE_ALPHA'),
        double('FEATURE_DARKEN_L', FEATURE_RULE.darkenL, 'FEATURE_RULE.darkenL', 'OKLab in double'),
        double('FEATURE_CHROMA_GAIN', FEATURE_RULE.chromaGain, 'FEATURE_RULE.chromaGain'),
        double('FEATURE_MAX_CHROMA', FEATURE_RULE.maxChroma, 'FEATURE_RULE.maxChroma'),
        double('FEATURE_GAMUT_SHARE', FEATURE_RULE.gamutShare, 'FEATURE_RULE.gamutShare'),
        double('SRGB_CHROMA_CEILING', SRGB_CHROMA_CEILING, 'core/oklab.ts SRGB_CHROMA_CEILING'),
        double('GAMUT_EPSILON', GAMUT_SEARCH.epsilon, 'core/oklab.ts GAMUT_SEARCH.epsilon', 'linear light'),
        int('GAMUT_STEPS', GAMUT_SEARCH.steps, 'core/oklab.ts GAMUT_SEARCH.steps', 'bisection steps'),
      ],
    },
    {
      title: 'The default avatar palette', file: 'core/palette.ts', entries: [
        table('AVATAR_DEFAULT_PALETTE', ['state', 'body', 'accent'],
          AVATAR_STATES.map((state) => [
            ident(state),
            { type: 'colour', value: hex(DEFAULT_PALETTE[state].body) },
            { type: 'colour', value: hex(DEFAULT_PALETTE[state].dark.accent) },
          ]),
          'DEFAULT_PALETTE', 'row i is MF_CUBE_STATES row i; body: the face\'s colour (the cube\'s pastels, cube/cubePalette.ts CUBE_PASTEL); accent: the dark-mode accent'),
      ],
    },
    {
      title: 'The avatar shapes', file: 'avatar/shapes.ts', entries: [
        int('AVATAR_SHAPE_COUNT', AVATAR_SHAPES.length, 'core/avatarShapes.ts AVATAR_SHAPES.length', 'append-only: a shape\'s row never moves'),
        int('AVATAR_MAX_SPIN_AXES', MAX_SPIN_AXES, 'AVATAR_SHAPE_TABLE', 'the most spin axes a shape has: every row has this many, zeros past n'),
        table('AVATAR_SHAPES', [
          'id', 'r00', 'r01', 'r02', 'r10', 'r11', 'r12', 'r20', 'r21', 'r22', 'turns', 'n',
          'a0x', 'a0y', 'a0z', 'a1x', 'a1y', 'a1z', 'a2x', 'a2y', 'a2z', 'face_s', 'face_y', 'face_d', 'size',
        ], AVATAR_SHAPES.map(avatarRow), 'AVATAR_SHAPE_TABLE',
        'row i is core/avatarShapes.ts AVATAR_SHAPES[i] (the watch stores i); r: the rest pose, row-major; turns ROLL (a quarter or half turn about its own axes) or SPIN (once round about one of its n axes: world axes, the turn on the left, R(axis) rest, unlike a roll on the right; a hop on a face change); face: scale s (1 = the cube\'s face), drop y and depth d (box units); size: the size factor baked into the mesh'),
      ],
    },
    {
      title: 'The avatar accessories', file: 'core/avatarAccessories.ts', entries: [
        int('AVATAR_ACCESSORY_COUNT', AVATAR_ACCESSORIES.length, 'core/avatarAccessories.ts AVATAR_ACCESSORIES.length', 'append-only: an accessory\'s row never moves'),
        int('AVATAR_ACCESSORY_SLOT_COUNT', ACCESSORY_SLOTS.length, 'core/avatarAccessories.ts ACCESSORY_SLOTS.length', 'HEAD, EYES, FACE, NECK, in that order'),
        double('ACCESSORY_DARKEN_OWN', ACCESSORY_DARKEN.own, 'ACCESSORY_DARKEN.own', 'the lightness an accessory\'s dark colour loses (HSL, times 1 - this)'),
        double('ACCESSORY_DARKEN_TINTED', ACCESSORY_DARKEN.tinted, 'ACCESSORY_DARKEN.tinted', 'the same, for a tinted accessory'),
        double('ACCESSORY_TINT_ACCENT_WHITE', ACCESSORY_TINT_ACCENT_WHITE, 'ACCESSORY_TINT_ACCENT_WHITE', 'how far toward white the body\'s colour goes for a tinted accessory\'s accent'),
        table('AVATAR_ACCESSORIES', ['id', 'slot', 'main', 'accent'],
          AVATAR_ACCESSORIES.map((id) => {
            const row = AVATAR_ACCESSORY_TABLE[id];
            return [str(id), ident(row.slot), { type: 'colour', value: hex(row.main) }, { type: 'colour', value: hex(row.accent) }];
          }), 'AVATAR_ACCESSORY_TABLE',
          'row i is core/avatarAccessories.ts AVATAR_ACCESSORIES[i] (the watch stores i); slot: one of ACCESSORY_SLOTS (its index is the slot\'s); main and accent: the default colours (the accent is the main one when the accessory has one colour)'),
      ],
    },
    {
      title: 'The framing', file: 'core/avatarFraming.ts', entries: [
        int('AVATAR_HEAD_ACCESSORY_COUNT', HEAD_ACCESSORIES.length, 'core/avatarFraming.ts HEAD_ACCESSORIES.length', 'the head accessories, in MF_AVATAR_ACCESSORIES order: a framing row\'s columns'),
        int('AVATAR_FRAMED_NECK_COUNT', FRAMED_NECK_ACCESSORIES.length, 'core/avatarFraming.ts FRAMED_NECK_ACCESSORIES.length', 'the neck accessories a head accessory is framed over with a row of its own'),
        table('AVATAR_FRAMED_NECKS', ['accessory'], FRAMED_NECK_ACCESSORIES.map((n) => [cint(AVATAR_ACCESSORIES.indexOf(n))]), 'FRAMED_NECK_ACCESSORIES',
          'each one\'s MF_AVATAR_ACCESSORIES index, in the order of a framing row\'s neck blocks'),
        table('AVATAR_FRAMING', [
          'id', 'zoom', ...HEAD_ACCESSORIES.flatMap((h) => [`${h}_zoom`, `${h}_drop`]),
          ...FRAMED_NECK_ACCESSORIES.flatMap((n) => HEAD_ACCESSORIES.flatMap((h) => [`${n}_${h}_zoom`, `${n}_${h}_drop`])),
        ],
          AVATAR_SHAPES.map((id) => {
            const row = AVATAR_FRAMING[id];
            const f = (value: number): CCell => ({ type: 'float', value });
            const block = (rows: (typeof row)['head']): CCell[] => HEAD_ACCESSORIES.flatMap((h) => { const v = rows[h] ?? [row.zoom, 0]; return [f(v[0]), f(v[1])]; });
            return [ident(id), f(row.zoom), ...block(row.head), ...FRAMED_NECK_ACCESSORIES.flatMap((n) => block(row.neck[n] ?? row.head))];
          }), 'AVATAR_FRAMING',
          'row i is MF_AVATAR_SHAPES row i; zoom: the whole view\'s scale about the box\'s centre, bare; then, for each head accessory, the zoom and the drop (box units, down) while it is worn; then the same block again over each of MF_AVATAR_FRAMED_NECKS'),
      ],
    },
    {
      title: 'The body accessories\' mounts', file: 'cube/accessoryMount.ts', entries: [
        float('ACCESSORY_ROLL_TIP', ACCESSORY_ROLL_TIP, 'ACCESSORY_ROLL_TIP', 'through a roll the accessories tip with the body by this share of the angle times sin(πq) (0: they ride the wobble, the track re-seats them)'),
      ],
    },
    {
      title: 'The body accessories drawn', file: 'core/avatarAccessories.ts', entries: [
        int('ACCESSORY_PARTS_MAX', ACCESSORY_PARTS_MAX, 'ACCESSORY_PARTS_MAX', 'the most parts a body accessory is drawn with: a colour and a bend each'),
      ],
    },
    {
      title: 'The body accessories\' secondary motion', file: 'cube/accessoryMotion.ts', entries: [
        float('ACCESSORY_SWAY_K', SWAY_SPRING.k, 'SWAY_SPRING.k', 'the sway\'s springs (stepped as the face accessories\')'),
        float('ACCESSORY_SWAY_C', SWAY_SPRING.c, 'SWAY_SPRING.c'),
        float('ACCESSORY_SWAY_GAIN', SWAY_GAIN, 'SWAY_GAIN', 'rad per box unit/s² of the anchor\'s acceleration'),
        float('ACCESSORY_SWAY_MAX', SWAY_MAX, 'SWAY_MAX', 'rad: the target is held within ± this'),
        float('ACCESSORY_SWAY_ANCHOR_UP', SWAY_ANCHOR_UP, 'SWAY_ANCHOR_UP', 'box units up the head accessory\'s axis from its mount point'),
        float('ACCESSORY_SWAY_MIN_DT', SWAY_MIN_DT, 'SWAY_MIN_DT', 'ms: the acceleration\'s step is the frame\'s dt, at least this'),
        float('ACCESSORY_SWAY_LAND_X', SWAY_LAND.x, 'SWAY_LAND.x', 'quiet mode: a sway spring this close (rad) lands'),
        float('ACCESSORY_SWAY_LAND_V', SWAY_LAND.v, 'SWAY_LAND.v', 'and this slow (rad/s)'),
        float('ACCESSORY_HAT_LAG', HAT_LAG, 'HAT_LAG', 'the head accessory\'s stretch is the turn\'s this much earlier in its progress'),
        float('ACCESSORY_HAT_LAG_GAIN', HAT_LAG_GAIN, 'HAT_LAG_GAIN', 'and its change times this'),
      ],
    },
    {
      title: 'The face accessories', file: 'cube/accessoryFace.ts', entries: [
        float('ACCESSORY_MOUTH_Y_MOUSTACHE', MOUTH_Y_MOUSTACHE, 'MOUTH_Y_MOUSTACHE', 'face units: the mouth under a moustache'),
        float('ACCESSORY_MOUSTACHE_Y', MOUSTACHE_Y, 'MOUSTACHE_Y', 'face units, down'),
        float('ACCESSORY_MOUSTACHE_SCALE', MOUSTACHE_SCALE, 'MOUSTACHE_SCALE'),
        pathTable('ACCESSORY_PATH_MANILLAR', MOUSTACHE_PATHS.manillar, 'MOUSTACHE_PATHS.manillar', 'the right half, filled; mirrored for the left'),
        pathTable('ACCESSORY_PATH_MORSA', MOUSTACHE_PATHS.morsa, 'MOUSTACHE_PATHS.morsa', 'the right half, filled'),
        pathTable('ACCESSORY_PATH_BIGOTITO', MOUSTACHE_PATHS.bigotito, 'MOUSTACHE_PATHS.bigotito', 'the right half, filled'),
        pathTable('ACCESSORY_PATH_LENS_SUN', LENS_SUN_PATH, 'LENS_SUN_PATH', 'about the eye: filled and rimmed in the main colour'),
        pathTable('ACCESSORY_PATH_SUN_SHINE', SUN_SHINE_PATH, 'SUN_SHINE_PATH', 'stroked, round caps'),
        pathTable('ACCESSORY_PATH_GLARE', GLARE_PATH, 'GLARE_PATH', 'one cubic through GLARE\'s arc; stroked, round caps'),
        float('ACCESSORY_LENS_ROUND_R', LENS_ROUND_R, 'LENS_ROUND_R'),
        float('ACCESSORY_STROKE_GAFAS_RIM', ACCESSORY_STROKES.gafasRim, 'ACCESSORY_STROKES.gafasRim'),
        float('ACCESSORY_STROKE_MONOCULO_RIM', ACCESSORY_STROKES.monoculoRim, 'ACCESSORY_STROKES.monoculoRim'),
        float('ACCESSORY_STROKE_SUN_RIM', ACCESSORY_STROKES.sunRim, 'ACCESSORY_STROKES.sunRim'),
        float('ACCESSORY_STROKE_GLARE', ACCESSORY_STROKES.glare, 'ACCESSORY_STROKES.glare'),
        float('ACCESSORY_STROKE_SHINE', ACCESSORY_STROKES.shine, 'ACCESSORY_STROKES.shine'),
        float('ACCESSORY_STROKE_GAFAS_FRAME', ACCESSORY_STROKES.gafasFrame, 'ACCESSORY_STROKES.gafasFrame'),
        float('ACCESSORY_STROKE_SUN_FRAME', ACCESSORY_STROKES.sunFrame, 'ACCESSORY_STROKES.sunFrame'),
        float('ACCESSORY_ALPHA_LENS', ACCESSORY_PAINT_ALPHA.lens, 'ACCESSORY_PAINT_ALPHA.lens', 'white'),
        float('ACCESSORY_ALPHA_GLARE', ACCESSORY_PAINT_ALPHA.glare, 'ACCESSORY_PAINT_ALPHA.glare', 'white'),
        float('ACCESSORY_ALPHA_SHINE', ACCESSORY_PAINT_ALPHA.shine, 'ACCESSORY_PAINT_ALPHA.shine', 'white'),
        table('ACCESSORY_FRAMES', ['id', 'x', 'y', 'rise', 'arch', 'arch_rise', 'x0', 'y0', 'x1', 'y1'],
          (['gafas', 'gafasdesol'] as const).map((id) => {
            const f = GLASSES_FRAMES[id];
            return [ident(id), ...[f.x, f.y, f.rise, f.arch, f.archRise, f.x0, f.y0, f.x1, f.y1].map((value): CCell => ({ type: 'float', value }))];
          }), 'GLASSES_FRAMES', 'the bridge and the temples off the lenses\' centres (accessoryFace.ts FrameGeometry)'),
        float('ACCESSORY_GLASSES_LOOK', GLASSES_LOOK, 'GLASSES_LOOK', 'a share of the eye\'s translate'),
        float('ACCESSORY_CORD_RIM_DEG', MONOCLE_CORD.rimDeg, 'MONOCLE_CORD.rimDeg'),
        float('ACCESSORY_CORD_CTL_X', MONOCLE_CORD.ctlX, 'MONOCLE_CORD.ctlX'),
        float('ACCESSORY_CORD_CTL_Y', MONOCLE_CORD.ctlY, 'MONOCLE_CORD.ctlY'),
        float('ACCESSORY_CORD_CTL_SWING', MONOCLE_CORD.ctlSwing, 'MONOCLE_CORD.ctlSwing'),
        float('ACCESSORY_CORD_END_X', MONOCLE_CORD.endX, 'MONOCLE_CORD.endX'),
        float('ACCESSORY_CORD_END_Y', MONOCLE_CORD.endY, 'MONOCLE_CORD.endY'),
        float('ACCESSORY_CORD_END_SWING', MONOCLE_CORD.endSwing, 'MONOCLE_CORD.endSwing'),
        float('ACCESSORY_CORD_END_LIFT', MONOCLE_CORD.endLift, 'MONOCLE_CORD.endLift'),
        int('ACCESSORY_CORD_DOTS', MONOCLE_CORD.dots, 'MONOCLE_CORD.dots'),
        float('ACCESSORY_CORD_DOT_R', MONOCLE_CORD.dotR, 'MONOCLE_CORD.dotR'),
        int('ACCESSORY_CORD_SAMPLES', MONOCLE_CORD.samples, 'MONOCLE_CORD.samples', 'chords its length is measured over'),
        float('ACCESSORY_CORD_BEAD_R', MONOCLE_CORD.beadR, 'MONOCLE_CORD.beadR'),
        float('ACCESSORY_CORD_BEAD_DROP', MONOCLE_CORD.beadDrop, 'MONOCLE_CORD.beadDrop'),
        text('ACCESSORY_TRAIT_DAZED', FACE_TRAIT_EYES.dazed, 'FACE_TRAIT_EYES.dazed', 'eye base characters'),
        text('ACCESSORY_TRAIT_SLEEPY', FACE_TRAIT_EYES.sleepy, 'FACE_TRAIT_EYES.sleepy'),
        text('ACCESSORY_TRAIT_BIG', FACE_TRAIT_EYES.big, 'FACE_TRAIT_EYES.big'),
        text('ACCESSORY_TRAIT_HAPPY', FACE_TRAIT_EYES.happy, 'FACE_TRAIT_EYES.happy'),
        text('ACCESSORY_TRAIT_LOW', FACE_TRAIT_EYES.low, 'FACE_TRAIT_EYES.low'),
        text('ACCESSORY_TRAIT_SMILE', FACE_TRAIT_MOUTHS.smile, 'FACE_TRAIT_MOUTHS.smile', 'whole mouth graphemes'),
        text('ACCESSORY_TRAIT_FROWN', FACE_TRAIT_MOUTHS.frown, 'FACE_TRAIT_MOUTHS.frown'),
        text('ACCESSORY_TRAIT_OPEN', FACE_TRAIT_MOUTHS.open, 'FACE_TRAIT_MOUTHS.open'),
        text('ACCESSORY_BROW_LEFT_DOWN', FACE_TRAIT_BROWS.leftDown, 'FACE_TRAIT_BROWS.leftDown', 'whole eye graphemes; a grave accent (or ò) too'),
        text('ACCESSORY_BROW_LEFT_UP', FACE_TRAIT_BROWS.leftUp, 'FACE_TRAIT_BROWS.leftUp', 'an acute accent (or ó) too'),
        text('ACCESSORY_BROW_RIGHT_DOWN', FACE_TRAIT_BROWS.rightDown, 'FACE_TRAIT_BROWS.rightDown', 'an acute accent (or ó) too'),
        text('ACCESSORY_BROW_RIGHT_UP', FACE_TRAIT_BROWS.rightUp, 'FACE_TRAIT_BROWS.rightUp', 'a grave accent (or ò) too'),
        float('ACCESSORY_GLASSES_DAZED_DY', GLASSES_REACTION.dazed.dy, 'GLASSES_REACTION.dazed.dy'),
        float('ACCESSORY_GLASSES_DAZED_ROT', GLASSES_REACTION.dazed.rot, 'GLASSES_REACTION.dazed.rot', 'rad'),
        float('ACCESSORY_GLASSES_DAZED_DX', GLASSES_REACTION.dazed.dx, 'GLASSES_REACTION.dazed.dx'),
        float('ACCESSORY_GLASSES_SLEEPY_DY', GLASSES_REACTION.sleepy.dy, 'GLASSES_REACTION.sleepy.dy'),
        float('ACCESSORY_GLASSES_BIG_DY', GLASSES_REACTION.big.dy, 'GLASSES_REACTION.big.dy'),
        float('ACCESSORY_GLASSES_BIG_S', GLASSES_REACTION.big.s, 'GLASSES_REACTION.big.s'),
        float('ACCESSORY_GLASSES_HAPPY_DY', GLASSES_REACTION.happy.dy, 'GLASSES_REACTION.happy.dy'),
        float('ACCESSORY_GLASSES_LOW_DY', GLASSES_REACTION.low.dy, 'GLASSES_REACTION.low.dy'),
        float('ACCESSORY_GLASSES_BROW_TILT', GLASSES_REACTION.browTilt, 'GLASSES_REACTION.browTilt', 'rad'),
        float('ACCESSORY_MOUSTACHE_SMILE_CURL', MOUSTACHE_REACTION.smileCurl, 'MOUSTACHE_REACTION.smileCurl', 'rad'),
        float('ACCESSORY_MOUSTACHE_FROWN_CURL', MOUSTACHE_REACTION.frownCurl, 'MOUSTACHE_REACTION.frownCurl'),
        float('ACCESSORY_MOUSTACHE_DAZED_CURL', MOUSTACHE_REACTION.dazedCurl, 'MOUSTACHE_REACTION.dazedCurl'),
        float('ACCESSORY_MOUSTACHE_OPEN_LIFT', MOUSTACHE_REACTION.openLift, 'MOUSTACHE_REACTION.openLift'),
        float('ACCESSORY_MOUSTACHE_OPEN_WIDE', MOUSTACHE_REACTION.openWide, 'MOUSTACHE_REACTION.openWide'),
        float('ACCESSORY_MOUSTACHE_TALK_DROP', MOUSTACHE_REACTION.talkDrop, 'MOUSTACHE_REACTION.talkDrop'),
        float('ACCESSORY_MOUSTACHE_TALK_WIGGLE', MOUSTACHE_REACTION.talkWiggle, 'MOUSTACHE_REACTION.talkWiggle'),
        float('ACCESSORY_MOUSTACHE_TALK_NARROW', MOUSTACHE_REACTION.talkNarrow, 'MOUSTACHE_REACTION.talkNarrow'),
        float('ACCESSORY_SPRING_K', FACE_ACCESSORY_SPRING.k, 'FACE_ACCESSORY_SPRING.k'),
        float('ACCESSORY_SPRING_C', FACE_ACCESSORY_SPRING.c, 'FACE_ACCESSORY_SPRING.c'),
        float('ACCESSORY_CORD_SPRING_K', CORD_SPRING.k, 'CORD_SPRING.k'),
        float('ACCESSORY_CORD_SPRING_C', CORD_SPRING.c, 'CORD_SPRING.c'),
        float('ACCESSORY_SPRING_MAX_DT', ACCESSORY_SPRING_MAX_DT, 'ACCESSORY_SPRING_MAX_DT', 'ms'),
        int('ACCESSORY_SPRING_SUBSTEPS', ACCESSORY_SPRING_SUBSTEPS, 'ACCESSORY_SPRING_SUBSTEPS'),
        float('ACCESSORY_CORD_KICK', CORD_KICK, 'CORD_KICK', 'per design deg/ms of the face\'s turn (its drawn rotY over MF_HEAD_GAIN)'),
        half('clamp', 'ACCESSORY_CORD_SWING', CORD_SWING_MAX, 'CORD_SWING_MAX'),
        float('ACCESSORY_LAND_X', ACCESSORY_LAND.x, 'ACCESSORY_LAND.x', 'quiet mode: a spring this close lands'),
        float('ACCESSORY_LAND_V', ACCESSORY_LAND.v, 'ACCESSORY_LAND.v', 'and this slow (units/s)'),
        float('ACCESSORY_CORD_LAND_X', CORD_LAND.x, 'CORD_LAND.x', 'the cord lands sooner'),
        float('ACCESSORY_CORD_LAND_V', CORD_LAND.v, 'CORD_LAND.v'),
      ],
    },
    {
      title: 'The default expressions', file: 'catalogue/expressions.ts', entries: [
        int('EXPRESSION_COUNT', DEFAULT_EXPRESSIONS.length, 'DEFAULT_EXPRESSIONS.length'),
        table('EXPRESSIONS', ['name', 'glyph', 'family'],
          DEFAULT_EXPRESSIONS.map(({ name, glyph, family }) => [str(name), str(glyph), str(family ?? '')]),
          'DEFAULT_EXPRESSIONS', 'in catalogue order'),
      ],
    },
  ];
}

// ── Rendering ──────────────────────────────────────────────────────────────────────────────────

/** A JS number as a C decimal constant: a `.0` where it would read as an integer. */
function decimal(value: number): string {
  const s = String(value);
  return /[.e]/.test(s) ? s : `${s}.0`;
}

function finite(value: number, what: string): number {
  if (!Number.isFinite(value)) throw new RangeError(`${what} is not a finite number: ${value}`);
  return value;
}

/** The shortest decimal that parses back to the same float32, with the `f` suffix. */
export function floatLiteral(value: number): string {
  const target = Math.fround(finite(value, 'a float'));
  for (let digits = 1; digits <= 9; digits++) {
    const shortest = Number(target.toPrecision(digits));
    if (Math.fround(shortest) === target) return `${decimal(shortest)}f`;
  }
  throw new RangeError(`no float literal for ${value}`);
}

/** The shortest decimal that parses back to the same double (JavaScript's own). */
export const doubleLiteral = (value: number): string => decimal(finite(value, 'a double'));

/** The C literal of a number of a type. */
export function numberLiteral(type: CNumberType, value: number): string {
  switch (type) {
    case 'float': return floatLiteral(value);
    case 'double': return doubleLiteral(value);
    case 'int':
      if (!Number.isInteger(value)) throw new RangeError(`not an integer: ${value}`);
      return String(value);
    case 'colour':
      if (!Number.isInteger(value) || value < 0 || value > 0xffffff) throw new RangeError(`not a colour: ${value}`);
      return `0x${value.toString(16).padStart(6, '0')}u`;
  }
}

const PLAIN = /^[\x20-\x7e]*$/;

/** A C string literal: plain printable ASCII as is (no `"`, `\` or `?`), anything else every byte as
 *  a `\x` escape, so no escape can run into the next character. */
export function stringLiteral(value: string): string {
  if (PLAIN.test(value) && !/["\\?]/.test(value)) return `"${value}"`;
  const bytes = [...new TextEncoder().encode(value)];
  return `"${bytes.map((byte) => `\\x${byte.toString(16).padStart(2, '0')}`).join('')}"`;
}

/** Text safe inside a C block comment. */
const commentSafe = (value: string): string => value.replace(/\*\//g, '* /').replace(/\/\*/g, '/ *');

const cellLiteral = (cell: CCell): string =>
  cell.type === 'ident' ? cell.value : cell.type === 'string' ? stringLiteral(cell.value) : numberLiteral(cell.type, cell.value);

/** The readable text of a row's escaped strings, for its comment. */
const rowReadable = (row: readonly CCell[]): string[] =>
  row.filter((cell) => cell.type === 'string' && stringLiteral(cell.value).includes('\\x'))
    .map((cell) => String(cell.value));

/** An entry's comment: its readable text when the literal is escaped, its source, its note. */
function comment(entry: CEntry, readable?: string): string {
  const source = entry.kind === 'scalar' && entry.symmetric ? `± ${entry.source}` : entry.source;
  const parts = [readable === undefined ? null : `"${readable}"`, source, entry.note ?? null];
  return `/* ${commentSafe(parts.filter((part) => part !== null).join(': '))} */`;
}

function renderEntry(entry: CEntry): string[] {
  if (entry.kind === 'scalar') {
    return [`#define ${entry.name} (${numberLiteral(entry.type, entry.value)}) ${comment(entry)}`];
  }
  if (entry.kind === 'string') {
    const literal = stringLiteral(entry.value);
    const readable = literal.includes('\\x') ? entry.value : undefined;
    return [`#define ${entry.name} ${literal} ${comment(entry, readable)}`];
  }
  const lines = [
    comment(entry),
    `/* X(${entry.columns.join(', ')}) */`,
    `#define ${entry.name}(X) \\`,
  ];
  entry.rows.forEach((row, index) => {
    const readable = rowReadable(row);
    const note = readable.length > 0 ? ` /* ${commentSafe(readable.join(' '))} */` : '';
    const last = index === entry.rows.length - 1;
    lines.push(`  X(${row.map(cellLiteral).join(', ')})${note}${last ? '' : ' \\'}`);
  });
  return lines;
}

/** The library's own exports the header reads: the identifier each source names (after its optional
 *  file path), plus the two a derived value is computed from. `test/cHeader.test.ts` holds every
 *  numeric export of the modules the header draws from to this set or to an exclusion with a reason. */
const DERIVED_READS = ['MF_DESIGN_WIDTH', 'MF_FACE_VW'] as const;
export function readExports(groups: readonly CGroup[]): Set<string> {
  const names = new Set<string>(DERIVED_READS);
  for (const { entries } of groups) {
    for (const { source } of entries) {
      const name = /^(?:\S+\.ts )?([A-Za-z_]\w*)/.exec(source)?.[1];
      if (name) names.add(name);
    }
  }
  return names;
}

/** Every name the header defines, in order. */
export const headerNames = (groups: readonly CGroup[]): string[] =>
  groups.flatMap((group) => group.entries.map((entry) => entry.name));

/** The header's text: deterministic, so the committed file can be compared with it. */
export function renderHeader(groups: readonly CGroup[]): string {
  const seen = new Set<string>();
  for (const name of headerNames(groups)) {
    if (!/^MF_[A-Z0-9_]+$/.test(name)) throw new RangeError(`not an MF_ name: ${name}`);
    if (seen.has(name)) throw new RangeError(`defined twice: ${name}`);
    seen.add(name);
  }
  const body = groups.flatMap((group) => [
    '',
    `/* ── ${group.title} (${group.file}) ── */`,
    '',
    ...group.entries.flatMap(renderEntry),
  ]);
  return [
    '/*',
    ' * mind_faces.h: the numbers of Mind\'s face, GENERATED from the mind-faces library',
    ` * (ts/c/generate.ts) by \`${GENERATE_COMMAND}\` in ts/.`,
    ' * Do not edit by hand: change the TypeScript, regenerate, and commit both.',
    ' *',
    ' * Header-only C99 (and C++): macros only, nothing to link. Each value is the library\'s, with the',
    ' * TypeScript it comes from in its comment (a path when it is not the group\'s file, under src/).',
    ' * Units: ms; degrees; *_EM in em of MindFace\'s desktop face (design px / MF_EM_DESIGN_PX); box',
    ' * units (the face\'s box is 100 across); face units (the painted face is 100 across).',
    ' * Tables are X-macros: `#define ROW(a, b) ...` then `MF_TABLE(ROW)`; strings are UTF-8.',
    ' * A comment that starts with `±` marks a half-range v: the code draws from [-v, +v] or clamps to it.',
    ` * State tables: MF_FACE_STATES (${FACE_STATES.length} rows) and MF_CUBE_STATES (${CUBE_STATES.length} rows) are different enums;`,
    ' * MF_CUBE_STATE_FACE and MF_AVATAR_DEFAULT_PALETTE are indexed by the cube\'s.',
    ' */',
    '#ifndef MF_MIND_FACES_H',
    '#define MF_MIND_FACES_H',
    ...body,
    '',
    '#endif /* MF_MIND_FACES_H */',
    '',
  ].join('\n');
}
