/*
 * mind_faces.h: the numbers of Mind's face, GENERATED from the mind-faces library
 * (ts/c/generate.ts) by `pnpm generate:c` in ts/.
 * Do not edit by hand: change the TypeScript, regenerate, and commit both.
 *
 * Header-only C99 (and C++): macros only, nothing to link. Each value is the library's, with the
 * TypeScript it comes from in its comment (a path when it is not the group's file, under src/).
 * Units: ms; degrees; *_EM in em of MindFace's desktop face (design px / MF_EM_DESIGN_PX); box
 * units (the face's box is 100 across); face units (the painted face is 100 across).
 * Tables are X-macros: `#define ROW(a, b) ...` then `MF_TABLE(ROW)`; strings are UTF-8.
 * A comment that starts with `±` marks a half-range v: the code draws from [-v, +v] or clamps to it.
 * State tables: MF_FACE_STATES (5 rows) and MF_CUBE_STATES (6 rows) are different enums;
 * MF_CUBE_STATE_FACE and MF_AVATAR_DEFAULT_PALETTE are indexed by the cube's.
 */
#ifndef MF_MIND_FACES_H
#define MF_MIND_FACES_H

/* ── Units (core/motionConstants.ts) ── */

#define MF_EM_DESIGN_PX (288.0f) /* mfEm: design px in one em of MindFace's desktop face: every *_EM value is design px / this */
#define MF_FRAME_MS (16.666666f) /* FRAME_MS: a 60 Hz frame: per-frame eases and chances assume it */
#define MF_MAX_STEP_MS (50.0f) /* MAX_STEP_MS: the longest step taken at once */
#define MF_FIRST_STEP_MS (16.0f) /* FIRST_STEP_MS */

/* ── Blink (core/motionConstants.ts) ── */

#define MF_BLINK_CLOSE_MS (50.0f) /* BLINK_CLOSE_MS */
#define MF_BLINK_CLOSED_MS (30.0f) /* BLINK_CLOSED_MS */
#define MF_BLINK_OPEN_MS (80.0f) /* BLINK_OPEN_MS */
#define MF_BLINK_CLOSED_SCALE (0.1f) /* BLINK_CLOSED_SCALE: eye scaleY when shut */
#define MF_BLINK_INTERVAL_MIN_MS (1800.0f) /* BLINK_INTERVAL_MS[0] */
#define MF_BLINK_INTERVAL_MAX_MS (4500.0f) /* BLINK_INTERVAL_MS[1] */
#define MF_DOUBLE_BLINK_CHANCE (0.3f) /* DOUBLE_BLINK_CHANCE */
#define MF_DOUBLE_BLINK_GAP_MIN_MS (100.0f) /* DOUBLE_BLINK_GAP_MS[0] */
#define MF_DOUBLE_BLINK_GAP_MAX_MS (200.0f) /* DOUBLE_BLINK_GAP_MS[1] */

/* ── Saccades (core/motionConstants.ts) ── */

#define MF_SACCADE_RANGE_X_EM (0.104166664f) /* ± SACCADE_RANGE_EM.x: drawn from [-v, +v]; mfEm(30) = 30/288; also the follow scale: follow × v */
#define MF_SACCADE_RANGE_Y_EM (0.06944445f) /* ± SACCADE_RANGE_EM.y: drawn from [-v, +v]; mfEm(20) = 20/288; also the follow scale: follow × v */
#define MF_SACCADE_SPEED_INITIAL (0.3f) /* SACCADE_SPEED_INITIAL: per 60 Hz frame */
#define MF_SACCADE_SPEED_MIN (0.2f) /* SACCADE_SPEED[0] */
#define MF_SACCADE_SPEED_MAX (0.5f) /* SACCADE_SPEED[1] */
#define MF_SACCADE_QUICK_CHANCE (0.3f) /* SACCADE_QUICK_CHANCE */
#define MF_SACCADE_QUICK_MIN_MS (200.0f) /* SACCADE_QUICK_MS[0] */
#define MF_SACCADE_QUICK_MAX_MS (600.0f) /* SACCADE_QUICK_MS[1] */
#define MF_SACCADE_SLOW_MIN_MS (800.0f) /* SACCADE_SLOW_MS[0] */
#define MF_SACCADE_SLOW_MAX_MS (2500.0f) /* SACCADE_SLOW_MS[1] */
#define MF_EYE_DIVERGENCE_OUT (1.15f) /* EYE_DIVERGENCE.out */
#define MF_EYE_DIVERGENCE_IN (0.85f) /* EYE_DIVERGENCE.in */

/* ── Head: the ambient move (core/motionConstants.ts) ── */

#define MF_HEAD_CAMERA_CHANCE (0.65f) /* HEAD_CAMERA_CHANCE */
#define MF_HEAD_CAMERA_X_DEG (1.5f) /* ± HEAD_CAMERA_DEG.x: drawn from [-v, +v] */
#define MF_HEAD_CAMERA_Y_DEG (2.0f) /* ± HEAD_CAMERA_DEG.y: drawn from [-v, +v] */
#define MF_HEAD_AROUND_X_DEG (8.0f) /* ± HEAD_AROUND_DEG.x: drawn from [-v, +v]; also the follow scale: follow × v */
#define MF_HEAD_AROUND_Y_DEG (12.0f) /* ± HEAD_AROUND_DEG.y: drawn from [-v, +v]; also the follow scale: follow × v */
#define MF_HEAD_MOVE_MIN_MS (800.0f) /* HEAD_MOVE_MS[0] */
#define MF_HEAD_MOVE_MAX_MS (2000.0f) /* HEAD_MOVE_MS[1] */
#define MF_HEAD_MOVE_Y_RATIO_MIN (0.7f) /* HEAD_MOVE_Y_RATIO[0] */
#define MF_HEAD_MOVE_Y_RATIO_MAX (1.3f) /* HEAD_MOVE_Y_RATIO[1] */
#define MF_HEAD_ARC_X_DEG (2.0f) /* ± HEAD_ARC_DEG.x: drawn from [-v, +v] */
#define MF_HEAD_ARC_Y_DEG (1.5f) /* ± HEAD_ARC_DEG.y: drawn from [-v, +v] */
#define MF_HEAD_REST_MIN_MS (800.0f) /* HEAD_REST_MS[0] */
#define MF_HEAD_REST_MAX_MS (3500.0f) /* HEAD_REST_MS[1] */
#define MF_HEAD_CORRECTION_CHANCE (0.003f) /* HEAD_CORRECTION_CHANCE: per 60 Hz frame */
#define MF_HEAD_CORRECTION_X_DEG (1.5f) /* ± HEAD_CORRECTION_DEG.x: drawn from [-v, +v] */
#define MF_HEAD_CORRECTION_Y_DEG (2.0f) /* ± HEAD_CORRECTION_DEG.y: drawn from [-v, +v] */
#define MF_HEAD_CORRECTION_MIN_MS (400.0f) /* HEAD_CORRECTION_MS[0] */
#define MF_HEAD_CORRECTION_MAX_MS (800.0f) /* HEAD_CORRECTION_MS[1] */
#define MF_HEAD_CORRECTION_Y_RATIO_MIN (0.8f) /* HEAD_CORRECTION_Y_RATIO[0] */
#define MF_HEAD_CORRECTION_Y_RATIO_MAX (1.2f) /* HEAD_CORRECTION_Y_RATIO[1] */
#define MF_HEAD_CORRECTION_ARC_DEG (0.5f) /* ± HEAD_CORRECTION_ARC_DEG: drawn from [-v, +v] */
#define MF_HEAD_CORRECTION_LIMIT_X_DEG (9.5f) /* ± HEAD_CORRECTION_LIMIT_DEG.x: clamped to [-v, +v]; around + one correction */
#define MF_HEAD_CORRECTION_LIMIT_Y_DEG (14.0f) /* ± HEAD_CORRECTION_LIMIT_DEG.y: clamped to [-v, +v]; around + one correction */
#define MF_HEAD_ENVELOPE_X_DEG (12.0f) /* ± HEAD_ENVELOPE_DEG.x: clamped to [-v, +v] */
#define MF_HEAD_ENVELOPE_Y_DEG (16.0f) /* ± HEAD_ENVELOPE_DEG.y: clamped to [-v, +v] */
#define MF_HEAD_ENVELOPE_Z_DEG (3.0f) /* ± HEAD_ENVELOPE_DEG.z: clamped to [-v, +v] */

/* ── Head: the micro-drift (core/motionConstants.ts) ── */

#define MF_DRIFT_STEP_PER_FRAME (0.016f) /* DRIFT_STEP_PER_FRAME: phase step per 60 Hz frame, × each frequency */
#define MF_DRIFT_FREQ_X (1.7f) /* DRIFT_FREQ.x */
#define MF_DRIFT_FREQ_Y (2.3f) /* DRIFT_FREQ.y */
#define MF_DRIFT_FREQ_X2 (0.7f) /* DRIFT_FREQ.x2 */
#define MF_DRIFT_FREQ_Y2 (1.1f) /* DRIFT_FREQ.y2 */
#define MF_DRIFT_AMP_X_DEG (0.3f) /* DRIFT_AMP_DEG.x */
#define MF_DRIFT_AMP_X2_DEG (0.15f) /* DRIFT_AMP_DEG.x2 */
#define MF_DRIFT_AMP_Y_DEG (0.4f) /* DRIFT_AMP_DEG.y */
#define MF_DRIFT_AMP_Y2_DEG (0.2f) /* DRIFT_AMP_DEG.y2 */
#define MF_DRIFT_HARMONIC_X2 (3.1f) /* DRIFT_HARMONIC.x2: sin(phase_x2 × this) */
#define MF_DRIFT_HARMONIC_Y2 (2.7f) /* DRIFT_HARMONIC.y2: sin(phase_y2 × this) */
#define MF_DRIFT_MAX_X_DEG (0.45f) /* ± DRIFT_MAX_DEG.x: the reach on each side of 0 */
#define MF_DRIFT_MAX_Y_DEG (0.6f) /* ± DRIFT_MAX_DEG.y: the reach on each side of 0 */

/* ── Breath (core/motionConstants.ts) ── */

#define MF_BREATH_RATE_PER_MS (0.0013f) /* BREATH_RATE_PER_MS: radians per ms */
#define MF_BREATH_AMP_EM (0.083333336f) /* BREATH_AMP_EM: mfEm(24) = 24/288 */
#define MF_BREATH_HARMONIC_EM (0.017361112f) /* BREATH_HARMONIC_EM: mfEm(5) = 5/288 */
#define MF_BREATH_HARMONIC (2.1f) /* BREATH_HARMONIC: sin(phase × this) */
#define MF_BREATH_MAX_EM (0.10069445f) /* BREATH_MAX_EM */
#define MF_SLEEP_BREATH_RATE (0.6f) /* SLEEP_BREATH_RATE */

/* ── Looking at the camera and following a target (core/motionConstants.ts) ── */

#define MF_LOOK_DEFAULT_HOLD_MS (1500.0f) /* LOOK_DEFAULT_HOLD_MS */
#define MF_LOOK_HOLD_MS (2000.0f) /* LOOK_HOLD_MS: what a state change passes */
#define MF_LOOK_TARGET_X_DEG (0.5f) /* ± LOOK_TARGET_DEG.x: drawn from [-v, +v] */
#define MF_LOOK_TARGET_Y_DEG (0.8f) /* ± LOOK_TARGET_DEG.y: drawn from [-v, +v] */
#define MF_LOOK_MOVE_MIN_MS (400.0f) /* LOOK_MOVE_MS[0] */
#define MF_LOOK_MOVE_MAX_MS (700.0f) /* LOOK_MOVE_MS[1] */
#define MF_LOOK_Y_RATIO_MIN (0.85f) /* LOOK_Y_RATIO[0] */
#define MF_LOOK_Y_RATIO_MAX (1.15f) /* LOOK_Y_RATIO[1] */
#define MF_LOOK_ARC_DEG (0.3f) /* ± LOOK_ARC_DEG: drawn from [-v, +v] */
#define MF_LOOK_FOLLOW_MS (2500.0f) /* LOOK_FOLLOW_MS */
#define MF_FOLLOW_HEAD_EASE (0.08f) /* FOLLOW_HEAD_EASE: per 60 Hz frame */
#define MF_FOLLOW_EYE_SPEED (0.3f) /* FOLLOW_EYE_SPEED: per 60 Hz frame */

/* ── Speaking: the base the gestures start from (core/motionConstants.ts) ── */

#define MF_SPEECH_BASE_X_DEG (0.8f) /* ± SPEECH_BASE_DEG.x: drawn from [-v, +v] */
#define MF_SPEECH_BASE_Y_DEG (1.0f) /* ± SPEECH_BASE_DEG.y: drawn from [-v, +v] */
#define MF_SPEECH_MOVE_MIN_MS (300.0f) /* SPEECH_MOVE_MS[0] */
#define MF_SPEECH_MOVE_MAX_MS (500.0f) /* SPEECH_MOVE_MS[1] */
#define MF_SPEECH_Y_RATIO_MIN (0.9f) /* SPEECH_Y_RATIO[0] */
#define MF_SPEECH_Y_RATIO_MAX (1.1f) /* SPEECH_Y_RATIO[1] */
#define MF_SPEECH_RESUME_MIN_MS (1500.0f) /* SPEECH_RESUME_MS[0] */
#define MF_SPEECH_RESUME_MAX_MS (3000.0f) /* SPEECH_RESUME_MS[1] */
#define MF_SPEECH_DRIFT_PER_FRAME (0.02f) /* SPEECH_DRIFT_PER_FRAME */
#define MF_GESTURE_QUEUE_MAX (2) /* GESTURE_QUEUE_MAX */

/* ── Speaking: the gestures (core/speechGestures.ts) ── */

#define MF_GESTURE_AFTER_PAUSE_CHANCE (0.6f) /* GESTURE_AFTER_PAUSE_CHANCE: after , or . */
#define MF_GESTURE_RANDOM_CHANCE (0.4f) /* GESTURE_RANDOM_CHANCE */
#define MF_GESTURE_RANDOM_FROM_WORDS (3) /* GESTURE_RANDOM_FROM_WORDS */
#define MF_GESTURE_FORCED_AT_WORDS (6) /* GESTURE_FORCED_AT_WORDS */
#define MF_GESTURE_NOD_CHANCE (0.6f) /* GESTURE_NOD_CHANCE: after plain text: a nod, else a sway */
#define MF_GESTURE_QUESTION_X_MIN_DEG (-8.0f) /* GESTURE_RANGES.question.x[0] */
#define MF_GESTURE_QUESTION_X_MAX_DEG (-4.0f) /* GESTURE_RANGES.question.x[1] */
#define MF_GESTURE_QUESTION_Y_MIN_DEG (-5.0f) /* GESTURE_RANGES.question.y[0] */
#define MF_GESTURE_QUESTION_Y_MAX_DEG (5.0f) /* GESTURE_RANGES.question.y[1] */
#define MF_GESTURE_QUESTION_MIN_MS (350.0f) /* GESTURE_RANGES.question.ms[0] */
#define MF_GESTURE_QUESTION_MAX_MS (550.0f) /* GESTURE_RANGES.question.ms[1] */
#define MF_GESTURE_EXCLAIM_X_MIN_DEG (3.0f) /* GESTURE_RANGES.exclaim.x[0] */
#define MF_GESTURE_EXCLAIM_X_MAX_DEG (7.0f) /* GESTURE_RANGES.exclaim.x[1] */
#define MF_GESTURE_EXCLAIM_Y_MIN_DEG (-4.0f) /* GESTURE_RANGES.exclaim.y[0] */
#define MF_GESTURE_EXCLAIM_Y_MAX_DEG (4.0f) /* GESTURE_RANGES.exclaim.y[1] */
#define MF_GESTURE_EXCLAIM_MIN_MS (250.0f) /* GESTURE_RANGES.exclaim.ms[0] */
#define MF_GESTURE_EXCLAIM_MAX_MS (450.0f) /* GESTURE_RANGES.exclaim.ms[1] */
#define MF_GESTURE_PAUSE_X_MIN_DEG (-3.0f) /* GESTURE_RANGES.pause.x[0] */
#define MF_GESTURE_PAUSE_X_MAX_DEG (3.0f) /* GESTURE_RANGES.pause.x[1] */
#define MF_GESTURE_PAUSE_Y_MIN_DEG (-7.0f) /* GESTURE_RANGES.pause.y[0] */
#define MF_GESTURE_PAUSE_Y_MAX_DEG (7.0f) /* GESTURE_RANGES.pause.y[1] */
#define MF_GESTURE_PAUSE_MIN_MS (400.0f) /* GESTURE_RANGES.pause.ms[0] */
#define MF_GESTURE_PAUSE_MAX_MS (650.0f) /* GESTURE_RANGES.pause.ms[1] */
#define MF_GESTURE_NOD_X_MIN_DEG (2.0f) /* GESTURE_RANGES.nod.x[0] */
#define MF_GESTURE_NOD_X_MAX_DEG (6.0f) /* GESTURE_RANGES.nod.x[1] */
#define MF_GESTURE_NOD_Y_MIN_DEG (-4.0f) /* GESTURE_RANGES.nod.y[0] */
#define MF_GESTURE_NOD_Y_MAX_DEG (4.0f) /* GESTURE_RANGES.nod.y[1] */
#define MF_GESTURE_NOD_MIN_MS (300.0f) /* GESTURE_RANGES.nod.ms[0] */
#define MF_GESTURE_NOD_MAX_MS (500.0f) /* GESTURE_RANGES.nod.ms[1] */
#define MF_GESTURE_SWAY_X_MIN_DEG (-4.0f) /* GESTURE_RANGES.sway.x[0] */
#define MF_GESTURE_SWAY_X_MAX_DEG (4.0f) /* GESTURE_RANGES.sway.x[1] */
#define MF_GESTURE_SWAY_Y_MIN_DEG (-8.0f) /* GESTURE_RANGES.sway.y[0] */
#define MF_GESTURE_SWAY_Y_MAX_DEG (8.0f) /* GESTURE_RANGES.sway.y[1] */
#define MF_GESTURE_SWAY_MIN_MS (350.0f) /* GESTURE_RANGES.sway.ms[0] */
#define MF_GESTURE_SWAY_MAX_MS (600.0f) /* GESTURE_RANGES.sway.ms[1] */
#define MF_GESTURE_TILT_STRONG_MIN_DEG (1.5f) /* GESTURE_TILT_DEG.strong[0]: after ? and ! */
#define MF_GESTURE_TILT_STRONG_MAX_DEG (3.0f) /* GESTURE_TILT_DEG.strong[1] */
#define MF_GESTURE_TILT_PAUSE_MIN_DEG (0.8f) /* GESTURE_TILT_DEG.pause[0]: after , and ; */
#define MF_GESTURE_TILT_PAUSE_MAX_DEG (1.5f) /* GESTURE_TILT_DEG.pause[1] */
#define MF_GESTURE_TILT_PLAIN_MIN_DEG (0.5f) /* GESTURE_TILT_DEG.plain[0]: after anything else */
#define MF_GESTURE_TILT_PLAIN_MAX_DEG (1.5f) /* GESTURE_TILT_DEG.plain[1] */
#define MF_EMPHASIS_ES_COUNT (20) /* EMPHASIS_WORDS.es.length */
/* EMPHASIS_WORDS.es: Spanish */
/* X(word) */
#define MF_EMPHASIS_ES(X) \
  X("muy") \
  X("mucho") \
  X("nunca") \
  X("siempre") \
  X("todo") \
  X("nada") \
  X("importante") \
  X("claro") \
  X("exacto") \
  X("bien") \
  X("mal") \
  X("\x73\xc3\xad") /* sí */ \
  X("no") \
  X("pero") \
  X("porque") \
  X("entonces") \
  X("primero") \
  X("segundo") \
  X("tercero") \
  X("finalmente")
#define MF_EMPHASIS_EN_COUNT (20) /* EMPHASIS_WORDS.en.length */
/* EMPHASIS_WORDS.en: English */
/* X(word) */
#define MF_EMPHASIS_EN(X) \
  X("very") \
  X("much") \
  X("never") \
  X("always") \
  X("all") \
  X("nothing") \
  X("important") \
  X("clearly") \
  X("exactly") \
  X("well") \
  X("bad") \
  X("yes") \
  X("no") \
  X("but") \
  X("because") \
  X("then") \
  X("first") \
  X("second") \
  X("third") \
  X("finally")

/* ── Start-up and recovery (core/motionConstants.ts) ── */

#define MF_START_SACCADE_MIN_MS (500.0f) /* START_SACCADE_MS[0] */
#define MF_START_SACCADE_MAX_MS (1500.0f) /* START_SACCADE_MS[1] */
#define MF_START_HEAD_MIN_MS (1000.0f) /* START_HEAD_MS[0] */
#define MF_START_HEAD_MAX_MS (3000.0f) /* START_HEAD_MS[1] */
#define MF_RECOVER_SACCADE_MIN_MS (400.0f) /* RECOVER_SACCADE_MS[0] */
#define MF_RECOVER_SACCADE_MAX_MS (1200.0f) /* RECOVER_SACCADE_MS[1] */
#define MF_RECOVER_HEAD_MIN_MS (600.0f) /* RECOVER_HEAD_MS[0] */
#define MF_RECOVER_HEAD_MAX_MS (1800.0f) /* RECOVER_HEAD_MS[1] */

/* ── The mouth: openings (scaleY) and letter timings (core/motionConstants.ts) ── */

#define MF_MOUTH_OPEN_A (1.4f) /* MOUTH_OPEN.a */
#define MF_MOUTH_OPEN_E (1.2f) /* MOUTH_OPEN.e */
#define MF_MOUTH_OPEN_O (1.3f) /* MOUTH_OPEN.o */
#define MF_MOUTH_OPEN_I (0.6f) /* MOUTH_OPEN.i */
#define MF_MOUTH_OPEN_U (0.7f) /* MOUTH_OPEN.u */
#define MF_MOUTH_OPEN_LABIAL (0.4f) /* MOUTH_OPEN.labial */
#define MF_MOUTH_OPEN_DENTAL (0.8f) /* MOUTH_OPEN.dental */
#define MF_MOUTH_OPEN_PAUSE (1.0f) /* MOUTH_OPEN.pause */
#define MF_MOUTH_LETTERS_A "\x61\xc3\xa1\xc3\xa4\xc3\xa2\xc3\xa0" /* "aáäâà": MOUTH_LETTERS.a */
#define MF_MOUTH_LETTERS_E "\x65\xc3\xa9\xc3\xab\xc3\xaa\xc3\xa8" /* "eéëêè": MOUTH_LETTERS.e */
#define MF_MOUTH_LETTERS_O "\x6f\xc3\xb3\xc3\xb6\xc3\xb4\xc3\xb2" /* "oóöôò": MOUTH_LETTERS.o */
#define MF_MOUTH_LETTERS_I "\x69\xc3\xad\xc3\xaf\xc3\xae\xc3\xac" /* "iíïîì": MOUTH_LETTERS.i */
#define MF_MOUTH_LETTERS_U "\x75\xc3\xba\xc3\xbc\xc3\xbb\xc3\xb9" /* "uúüûù": MOUTH_LETTERS.u */
#define MF_MOUTH_LETTERS_LABIAL "bpmfv" /* MOUTH_LETTERS.labial */
#define MF_MOUTH_LETTERS_DENTAL "tdnlrs" /* MOUTH_LETTERS.dental */
#define MF_MOUTH_PAUSES " .," /* MOUTH_PAUSES: one character each */
#define MF_MOUTH_DEFAULT_MIN (0.9f) /* MOUTH_DEFAULT[0]: any other character */
#define MF_MOUTH_DEFAULT_MAX (1.0f) /* MOUTH_DEFAULT[1] */
#define MF_MOUTH_FALLBACK_MIN (0.7f) /* MOUTH_FALLBACK[0]: no word at all */
#define MF_MOUTH_FALLBACK_MAX (1.1f) /* MOUTH_FALLBACK[1] */
#define MF_MOUTH_MAX_OPEN (1.4f) /* MOUTH_MAX_OPEN */
#define MF_MOUTH_VOWELS "\x61\x65\x69\x6f\x75\xc3\xa1\xc3\xa9\xc3\xad\xc3\xb3\xc3\xba" /* "aeiouáéíóú": MOUTH_VOWELS: the letters that last MF_MOUTH_VOWEL_MS */
#define MF_MOUTH_CONSONANT_MS (60.0f) /* MOUTH_CHAR_MS.consonant: any other character */
#define MF_MOUTH_VOWEL_MS (90.0f) /* MOUTH_CHAR_MS.vowel */
#define MF_MOUTH_PAUSE_MS (120.0f) /* MOUTH_CHAR_MS.pause */
#define MF_MOUTH_SMOOTHING (0.4f) /* MOUTH_SMOOTHING: per 60 Hz frame */

/* ── The mouth: babble (core/mouth.ts) ── */

#define MF_BABBLE_CONSONANTS "bpmfvtdnlrsgkc" /* BABBLE_CONSONANTS */
#define MF_BABBLE_VOWELS "aeiou" /* BABBLE_VOWELS */
#define MF_BABBLE_MAX_SYLLABLES (3) /* BABBLE_MAX_SYLLABLES */
#define MF_BABBLE_STOP_CHANCE (0.083333336f) /* BABBLE_STOP_CHANCE: 1/12 */
#define MF_BABBLE_COMMA_CHANCE (0.14285715f) /* BABBLE_COMMA_CHANCE: 1/7, above the stop's */

/* ── States (core/faceState.ts) ── */

#define MF_FACE_STATE_COUNT (5) /* FACE_STATES.length */
/* FACE_STATES: the five face states, ERROR last: indexes only itself; the cube's six are MF_CUBE_STATES */
/* X(state) */
#define MF_FACE_STATES(X) \
  X(IDLE) \
  X(LISTENING) \
  X(THINKING) \
  X(SPEAKING) \
  X(ERROR)
#define MF_STATE_DWELL_MS (800.0f) /* STATE_DWELL_MS */
#define MF_STATE_FACE_COUNT (8) /* catalogue/expressions.ts STATE_FACES (keys) */
/* catalogue/expressions.ts STATE_FACES */
/* X(name, glyph) */
#define MF_STATE_FACES(X) \
  X("calma", "\xe2\x80\xa2\xe1\xb4\x97\xe2\x80\xa2") /* •ᴗ• */ \
  X("alerta", "\xe2\x8a\x99\x5f\xe2\x8a\x99") /* ⊙_⊙ */ \
  X("curiosidad", "\xc2\xb0\xe1\xb4\x97\xc2\xb0") /* °ᴗ° */ \
  X("noqueado", "x_x") \
  X("agotamiento", "._.") \
  X("somnolencia", "u_u") \
  X("alegria", "\xe1\xb5\x94\xe1\x97\x9c\xe1\xb5\x94") /* ᵔᗜᵔ */ \
  X("\x73\x75\x65\xc3\xb1\x6f", "-.-") /* sueño */
/* core/faceMood.ts stateEmotion: row i is MF_CUBE_STATES row i (index it with that enum); listening, thinking, speaking keep the face on show (calma at start) */
/* X(state, name, glyph) */
#define MF_CUBE_STATE_FACE(X) \
  X(IDLE, "calma", "\xe2\x80\xa2\xe1\xb4\x97\xe2\x80\xa2") /* •ᴗ• */ \
  X(LISTENING, "calma", "\xe2\x80\xa2\xe1\xb4\x97\xe2\x80\xa2") /* •ᴗ• */ \
  X(THINKING, "calma", "\xe2\x80\xa2\xe1\xb4\x97\xe2\x80\xa2") /* •ᴗ• */ \
  X(SPEAKING, "calma", "\xe2\x80\xa2\xe1\xb4\x97\xe2\x80\xa2") /* •ᴗ• */ \
  X(SLEEPING, "\x73\x75\x65\xc3\xb1\x6f", "-.-") /* sueño */ \
  X(ERROR, "noqueado", "x_x")

/* ── The cube (cube/cubeGeometry.ts) ── */

#define MF_CUBE_HALF (24.5f) /* CUBE_HALF: box units: the face's box is 100 across */
#define MF_CUBE_CORNER_RADIUS (11.0f) /* CUBE_CORNER_RADIUS */
#define MF_FACE_WIDTH (69.3f) /* FACE_WIDTH: % of the box */
#define MF_FACE_DEPTH (28.175f) /* FACE_DEPTH: CUBE_HALF × 1.15 */
#define MF_LIGHT_X (-0.42426407f) /* LIGHT[0]: normalised */
#define MF_LIGHT_Y (0.70710677f) /* LIGHT[1] */
#define MF_LIGHT_Z (0.56568545f) /* LIGHT[2] */
#define MF_MAX_LIGHT (0.32f) /* MAX_LIGHT */
#define MF_MAX_SHADE (0.24f) /* MAX_SHADE */
#define MF_SHADING_THRESHOLD (0.01f) /* SHADING_THRESHOLD: below this motion: flat */
#define MF_SHADE_CONTRAST (0.9f) /* SHADE_CONTRAST */
#define MF_SHEEN_ALPHA (0.06f) /* SHEEN_ALPHA */
#define MF_SHADE_RGB (0x281e46u) /* SHADE_RGB */
/* CUBE_VERTICES: index = 4·[x>0] + 2·[y>0] + [z>0] */
/* X(x, y, z) */
#define MF_CUBE_VERTICES(X) \
  X(-1, -1, -1) \
  X(-1, -1, 1) \
  X(-1, 1, -1) \
  X(-1, 1, 1) \
  X(1, -1, -1) \
  X(1, -1, 1) \
  X(1, 1, -1) \
  X(1, 1, 1)
/* CUBE_FACES: vertex indices around the face, outward normal */
/* X(a, b, c, d, nx, ny, nz) */
#define MF_CUBE_FACES(X) \
  X(4, 6, 7, 5, 1, 0, 0) \
  X(0, 1, 3, 2, -1, 0, 0) \
  X(2, 3, 7, 6, 0, 1, 0) \
  X(0, 4, 5, 1, 0, -1, 0) \
  X(1, 5, 7, 3, 0, 0, 1) \
  X(0, 2, 6, 4, 0, 0, -1)

/* ── The roll (cube/cubeGeometry.ts) ── */

#define MF_ROLL_STATE_MS (1150.0f) /* ROLL_STATE_MS */
#define MF_ROLL_EMOTION_MS (1000.0f) /* ROLL_EMOTION_MS */
#define MF_ROLL_EMOTION_FAST_MS (650.0f) /* ROLL_EMOTION_FAST_MS: while speaking */
#define MF_ROLL_SPEED_SCALE (1.5f) /* ROLL_SPEED_SCALE */
#define MF_ROLL_HALF_TURN_RAD (2.0f) /* ROLL_HALF_TURN_RAD: above: a half turn */
#define MF_ROLL_QUARTER_MOTION (0.85f) /* ROLL_QUARTER_MOTION */
#define MF_ROLL_NEGATIVE_CHANCE (0.5f) /* cube/cubeRoll.ts ROLL_NEGATIVE_CHANCE */
#define MF_ROLL_HALF_CHANCE (0.2f) /* cube/cubeRoll.ts ROLL_HALF_CHANCE */
#define MF_ROLL_FACE_SWAP_AT (0.5f) /* cube/cubeRoll.ts ROLL_FACE_SWAP_AT: progress where the face is swapped; an emotion before it rides the turn */
#define MF_ROLL_FACE_DIP (0.85f) /* cube/cubeRoll.ts ROLL_FACE_DIP: opacity 1 - this·sin(πp) */

/* ── Every turn a little different (motion v2) (core/motionConstants.ts) ── */

#define MF_TURN_VARIATION_DRAWS (9) /* cube/cubeGeometry.ts TURN_VARIATION_DRAWS: random draws per turn, after its three, in order: jiggle size, sign, waves; wobble axis z, φ; wobble size, sign; harmonic; length */
#define MF_TURN_WOBBLE_MIN_RAD (0.12f) /* TURN_WOBBLE_RAD[0]: the wobble a·(sin πp + h·sin 3πp): |a|, either sign */
#define MF_TURN_WOBBLE_MAX_RAD (0.3f) /* TURN_WOBBLE_RAD[1] */
#define MF_TURN_WOBBLE_HARMONIC (0.45f) /* ± TURN_WOBBLE_HARMONIC: drawn from [-v, +v]; h */
#define MF_FACE_WOBBLE_SHARE (0.6f) /* FACE_WOBBLE_SHARE: the face turns this share of the wobble, about its axis */
#define MF_TURN_JIGGLE_MIN (0.09f) /* TURN_JIGGLE[0]: height × 1 + e·sin(nπp)·(1-p)^decay: |e|, either sign; width 1/√height */
#define MF_TURN_JIGGLE_MAX (0.15f) /* TURN_JIGGLE[1] */
#define MF_TURN_JIGGLE_WAVES_MIN (4) /* TURN_JIGGLE_WAVES[0]: n, an integer drawn from MIN..MAX */
#define MF_TURN_JIGGLE_WAVES_MAX (6) /* TURN_JIGGLE_WAVES[1] */
#define MF_TURN_JIGGLE_DECAY (1.1f) /* TURN_JIGGLE_DECAY */
#define MF_TURN_LENGTH_MIN (0.85f) /* TURN_LENGTH_JITTER[0]: the turn's length × this */
#define MF_TURN_LENGTH_MAX (1.2f) /* TURN_LENGTH_JITTER[1] */

/* ── The avatar shapes' turns: spins and hops (core/motionConstants.ts) ── */

#define MF_SPIN_TURN_DRAWS (4) /* cube/cubeGeometry.ts SPIN_TURN_DRAWS: random draws a spin or a hop takes before its variation, in order: direction, axis, jitter z, φ */
#define MF_SPIN_TURN_JITTER (0.6f) /* SPIN_TURN_JITTER: a spin's axis: norm(axis + v·j), j a random unit vector */
#define MF_SPIN_TURN_MIN_MS (1500.0f) /* SPIN_TURN_MIN_MS: a spin lasts at least this, after its length jitter */
#define MF_SPIN_TURN_BULGE (0.045f) /* SPIN_TURN_BULGE: a spin's height × (1 + v·sin πp) */
#define MF_HOP_WOBBLE_MIN_RAD (0.05f) /* HOP_WOBBLE_RAD[0]: a hop's wobble |a|, either sign */
#define MF_HOP_WOBBLE_MAX_RAD (0.12f) /* HOP_WOBBLE_RAD[1] */
#define MF_HOP_SQUASH (0.07f) /* HOP_SQUASH: a hop's height × (1 - v·sin 2πp·(1 - fade·p)) */
#define MF_HOP_SQUASH_FADE (0.4f) /* HOP_SQUASH_FADE */
#define MF_HOP_MOTION (0.35f) /* HOP_MOTION: a hop's motion v·sin πp */

/* ── The loader's spin (cube/cubeGeometry.ts) ── */

#define MF_SPIN_PERIOD_MS (5000.0f) /* CUBE_SPIN_PERIOD_MS */
#define MF_SPIN_AXIS_TILT_X (0.35f) /* core/motionConstants.ts SPIN_AXIS_TILT.x: the axis (x + d·sin(t/ms.x), 1, z + d·cos(t/ms.z)), normalised */
#define MF_SPIN_AXIS_TILT_Z (0.3f) /* core/motionConstants.ts SPIN_AXIS_TILT.z */
#define MF_SPIN_AXIS_DRIFT (0.2f) /* core/motionConstants.ts SPIN_AXIS_DRIFT: d */
#define MF_SPIN_DRIFT_X_MS (1900.0f) /* core/motionConstants.ts SPIN_DRIFT_MS.x: t in ms of spin */
#define MF_SPIN_DRIFT_Z_MS (2700.0f) /* core/motionConstants.ts SPIN_DRIFT_MS.z */
#define MF_SPIN_STRETCH (0.035f) /* core/motionConstants.ts SPIN_STRETCH: height × (1 + v·sin 2x), x = 2π·phase */
#define MF_ANGULAR_MOTION_GAIN (2.4f) /* ANGULAR_MOTION_GAIN: deg/ms → motion */
#define MF_ANGULAR_MOTION_MAX (0.5f) /* ANGULAR_MOTION_MAX */
#define MF_FACE_SPIN_DROP (6.3f) /* cube/cubeRig.ts FACE_SPIN_DROP: box units */
#define MF_FACE_SPIN_ROLL_DEG (4.2f) /* cube/cubeRig.ts FACE_SPIN_ROLL_DEG */
#define MF_FACE_SPIN_YAW_DEG (14.0f) /* cube/cubeRig.ts FACE_SPIN_YAW_DEG */
#define MF_FACE_SPIN_WOBBLE_PEAK (0.649519f) /* cube/cubeRig.ts FACE_SPIN_WOBBLE_PEAK */

/* ── The rig: head gain, lag, sleep and units (cube/cubeRig.ts) ── */

#define MF_HEAD_GAIN (1.5f) /* HEAD_GAIN */
#define MF_HEAD_REACH (1.07f) /* HEAD_REACH */
#define MF_HEAD_KNEE (0.7f) /* HEAD_KNEE */
#define MF_HEAD_LIMIT_X_DEG (13.3215f) /* ± HEAD_LIMIT_DEG.x: clamped to [-v, +v]; (envelope + drift) × reach */
#define MF_HEAD_LIMIT_Y_DEG (17.762f) /* ± HEAD_LIMIT_DEG.y: clamped to [-v, +v] */
#define MF_HEAD_LIMIT_Z_DEG (3.21f) /* ± HEAD_LIMIT_DEG.z: clamped to [-v, +v] */
#define MF_LAG_SLOW_K (0.12f) /* LAG_SLOW_K: per 60 Hz frame */
#define MF_LAG_SPEED_GAIN (6.0f) /* LAG_SPEED_GAIN: × head speed in deg/ms */
#define MF_LAG_FAST_K (0.6f) /* LAG_FAST_K */
#define MF_SLEEP_HEAD_DEG (-5.0f) /* SLEEP_HEAD_DEG */
#define MF_SLEEP_EASE (0.02f) /* SLEEP_EASE: per 60 Hz frame */
#define MF_SLEEP_EYES_EASE (0.15f) /* SLEEP_EYES_EASE: per 60 Hz frame */
#define MF_SLEEP_EYES_SCALE (0.1f) /* SLEEP_EYES_SCALE */
#define MF_EYE_UNITS_PER_MF_EM (39.95376f) /* EYE_UNITS_PER_MF_EM: face units per design em: 48·288/346 */
#define MF_BOX_UNITS_PER_MF_EM (27.687954f) /* BOX_UNITS_PER_MF_EM: box units per design em */
#define MF_PERSPECTIVE_EM (3.125f) /* core/motionConstants.ts MF_PERSPECTIVE_EM.desktop: mfEm(900) */
#define MF_CUBE_PERSPECTIVE (86.52486f) /* CUBE_PERSPECTIVE: box units */

/* ── The painted face (cube/cubeDrawings.ts) ── */

#define MF_FACE_EYE_X (24.0f) /* FACE_LAYOUT.eyeX: face units: the face is 100 across */
#define MF_FACE_EYE_Y (-12.0f) /* FACE_LAYOUT.eyeY */
#define MF_FACE_EYE_SCALE (1.08f) /* FACE_LAYOUT.eyeScale */
#define MF_FACE_MOUTH_Y (-4.0f) /* FACE_LAYOUT.mouthY */
#define MF_FACE_MOUTH_SCALE (1.12f) /* FACE_LAYOUT.mouthScale */
#define MF_STROKE (3.8f) /* STROKE: the drawings' stroke width */
#define MF_MOUTH_OPEN_DEPTH (8.0f) /* cube/cubeMouth.ts MOUTH_OPEN_DEPTH: mouth units */
#define MF_MOUTH_PRESS_NARROW (0.3f) /* cube/cubeMouth.ts MOUTH_PRESS.narrow */
#define MF_MOUTH_PRESS_FLAT (0.5f) /* cube/cubeMouth.ts MOUTH_PRESS.flat */
#define MF_MOUTH_OVAL_WIDEN (0.25f) /* cube/cubeMouth.ts MOUTH_OVAL_WIDEN */
#define MF_MOUTH_SAMPLES_PER_SEGMENT (16) /* cube/cubeMouth.ts MOUTH_SAMPLES_PER_SEGMENT */

/* ── Colours (cube/cubePalette.ts) ── */

#define MF_CUBE_STATE_COUNT (6) /* CUBE_STATES.length */
/* CUBE_STATES: the cube's six states (the face states plus SLEEPING, ERROR last): the enum that indexes MF_AVATAR_DEFAULT_PALETTE and MF_CUBE_STATE_FACE, not MF_FACE_STATES */
/* X(state) */
#define MF_CUBE_STATES(X) \
  X(IDLE) \
  X(LISTENING) \
  X(THINKING) \
  X(SPEAKING) \
  X(SLEEPING) \
  X(ERROR)
#define MF_FEATURE_ALPHA (0.92f) /* FEATURE_ALPHA */
#define MF_FEATURE_DARKEN_L (0.18) /* FEATURE_RULE.darkenL: OKLab in double */
#define MF_FEATURE_CHROMA_GAIN (1.56) /* FEATURE_RULE.chromaGain */
#define MF_FEATURE_MAX_CHROMA (0.16) /* FEATURE_RULE.maxChroma */
#define MF_FEATURE_GAMUT_SHARE (0.8) /* FEATURE_RULE.gamutShare */
#define MF_SRGB_CHROMA_CEILING (0.33) /* core/oklab.ts SRGB_CHROMA_CEILING */
#define MF_GAMUT_EPSILON (0.0001) /* core/oklab.ts GAMUT_SEARCH.epsilon: linear light */
#define MF_GAMUT_STEPS (24) /* core/oklab.ts GAMUT_SEARCH.steps: bisection steps */

/* ── The default avatar palette (core/palette.ts) ── */

/* DEFAULT_PALETTE: row i is MF_CUBE_STATES row i; body: the face's colour (the cube's pastels, cube/cubePalette.ts CUBE_PASTEL); accent: the dark-mode accent */
/* X(state, body, accent) */
#define MF_AVATAR_DEFAULT_PALETTE(X) \
  X(IDLE, 0xa698ddu, 0xb19cd9u) \
  X(LISTENING, 0xeebf5eu, 0xffc53du) \
  X(THINKING, 0x5fb4f2u, 0x00bbffu) \
  X(SPEAKING, 0x8ec479u, 0x00ff88u) \
  X(SLEEPING, 0xa7a2c0u, 0xb19cd9u) \
  X(ERROR, 0xec6f5cu, 0xff5240u)

/* ── The avatar shapes (avatar/shapes.ts) ── */

#define MF_AVATAR_SHAPE_COUNT (14) /* core/avatarShapes.ts AVATAR_SHAPES.length: append-only: a shape's row never moves */
#define MF_AVATAR_MAX_SPIN_AXES (3) /* AVATAR_SHAPE_TABLE: the most spin axes a shape has: every row has this many, zeros past n */
/* AVATAR_SHAPE_TABLE: row i is core/avatarShapes.ts AVATAR_SHAPES[i] (the watch stores i); r: the rest pose, row-major; turns ROLL (a quarter or half turn about its own axes) or SPIN (once round about one of its n axes: world axes, the turn on the left, R(axis) rest, unlike a roll on the right; a hop on a face change); face: scale s (1 = the cube's face), drop y and depth d (box units); size: the size factor baked into the mesh */
/* X(id, r00, r01, r02, r10, r11, r12, r20, r21, r22, turns, n, a0x, a0y, a0z, a1x, a1y, a1z, a2x, a2y, a2z, face_s, face_y, face_d, size) */
#define MF_AVATAR_SHAPES(X) \
  X(CUBO, 0.70710677f, 0.0f, 0.70710677f, 0.4082483f, 0.8164966f, -0.4082483f, -0.57735026f, 0.57735026f, 0.57735026f, ROLL, 0, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 1.0f, 0.0f, 28.0f, 1.0381578f) \
  X(BOLA, 1.0f, 0.0f, 0.0f, 0.0f, 1.0f, 0.0f, 0.0f, 0.0f, 1.0f, SPIN, 1, 1.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 1.045f, 0.0f, 34.1f, 1.1f) \
  X(COJIN, 0.9355376f, 0.08492195f, -0.3428669f, -0.15536559f, 0.9706623f, -0.1835109f, 0.31722388f, 0.22495106f, 0.921285f, ROLL, 0, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 1.008f, 0.0f, 33.6f, 1.12f) \
  X(MALVAVISCO, 1.0f, 0.0f, 0.0f, 0.0f, 6.123234e-17f, -1.0f, 0.0f, 1.0f, 6.123234e-17f, SPIN, 2, 0.0f, 1.0f, 0.0f, 1.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 1.044501f, 0.0f, 25.26f, 1.263f) \
  X(GOMINOLA, 1.0f, 0.0f, 0.0f, 0.0f, 0.9563047f, -0.2923717f, 0.0f, 0.2923717f, 0.9563047f, SPIN, 1, 1.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.8932f, 9.28f, 30.16f, 1.16f) \
  X(GOTA, 0.9563047f, 0.2923717f, 0.0f, -0.2923717f, 0.9563047f, 0.0f, 0.0f, 0.0f, 1.0f, SPIN, 1, 0.0f, 1.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.8736f, 6.72f, 28.0f, 1.12f) \
  X(NUBE, 0.9848077f, 0.0f, -0.17364818f, 0.0f, 1.0f, 0.0f, 0.17364818f, 0.0f, 0.9848077f, SPIN, 3, 1.0f, 0.0f, 0.0f, 0.0f, 1.0f, 0.0f, 0.9438584f, 0.33035043f, 0.0f, 0.88f, 3.85f, 31.9f, 1.1f) \
  X(KONPEITO, 1.0f, 0.0f, 0.0f, 0.0f, 1.0f, 0.0f, 0.0f, 0.0f, 1.0f, SPIN, 2, 0.0f, 1.0f, 0.0f, 1.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.858f, 0.0f, 33.0f, 1.1f) \
  X(TETRA, -0.70710677f, -9.9991995e-17f, -0.70710677f, -0.4082483f, -0.8164966f, 0.4082483f, -0.57735026f, 0.57735026f, 0.57735026f, SPIN, 2, 0.0f, 1.0f, 0.0f, 1.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.858f, 6.6f, 33.0f, 1.1f) \
  X(PIRAMIDE, 1.0f, 0.0f, 0.0f, 0.0f, 6.123234e-17f, 1.0f, 0.0f, -1.0f, 6.123234e-17f, SPIN, 2, 0.0f, 1.0f, 0.0f, 1.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.99f, 3.3f, 33.0f, 1.1f) \
  X(PRISMATRI, 1.0f, 0.0f, 0.0f, 0.0f, 1.0f, 0.0f, 0.0f, 0.0f, 1.0f, SPIN, 2, 0.0f, 1.0f, 0.0f, 1.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.825f, 5.5f, 33.0f, 1.1f) \
  X(PRISMAHEX, 1.0f, 0.0f, 0.0f, 0.0f, 1.0f, 0.0f, 0.0f, 0.0f, 1.0f, SPIN, 2, 0.0f, 1.0f, 0.0f, 1.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 1.045f, 0.0f, 30.8f, 1.1f) \
  X(OCTAEDRO, 1.0f, 0.0f, 0.0f, 0.0f, 1.0f, 0.0f, 0.0f, 0.0f, 1.0f, SPIN, 2, 0.0f, 1.0f, 0.0f, 1.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 1.045f, 5.5f, 33.0f, 1.1f) \
  X(TETRAKONPEITO, -0.70710677f, -9.9991995e-17f, -0.70710677f, -0.4082483f, -0.8164966f, 0.4082483f, -0.57735026f, 0.57735026f, 0.57735026f, SPIN, 2, 0.0f, 1.0f, 0.0f, 1.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.9272f, 8.54f, 36.6f, 1.22f)

/* ── The avatar accessories (core/avatarAccessories.ts) ── */

#define MF_AVATAR_ACCESSORY_COUNT (14) /* core/avatarAccessories.ts AVATAR_ACCESSORIES.length: append-only: an accessory's row never moves */
#define MF_AVATAR_ACCESSORY_SLOT_COUNT (4) /* core/avatarAccessories.ts ACCESSORY_SLOTS.length: HEAD, EYES, FACE, NECK, in that order */
#define MF_ACCESSORY_DARKEN_OWN (0.2) /* ACCESSORY_DARKEN.own: the lightness an accessory's dark colour loses (HSL, times 1 - this) */
#define MF_ACCESSORY_DARKEN_TINTED (0.25) /* ACCESSORY_DARKEN.tinted: the same, for a tinted accessory */
#define MF_ACCESSORY_TINT_ACCENT_WHITE (0.55) /* ACCESSORY_TINT_ACCENT_WHITE: how far toward white the body's colour goes for a tinted accessory's accent */
/* AVATAR_ACCESSORY_TABLE: row i is core/avatarAccessories.ts AVATAR_ACCESSORIES[i] (the watch stores i); slot: one of ACCESSORY_SLOTS (its index is the slot's); main and accent: the default colours (the accent is the main one when the accessory has one colour) */
/* X(id, slot, main, accent) */
#define MF_AVATAR_ACCESSORIES(X) \
  X("copa", HEAD, 0xece3d5u, 0x3a3346u) \
  X("gorro", HEAD, 0xee7d4fu, 0xf8edddu) \
  X("boina", HEAD, 0xd24a5fu, 0xd24a5fu) \
  X("corona", HEAD, 0xf3c24fu, 0xef6f6cu) \
  X("lazo", HEAD, 0xf2809eu, 0xf2809eu) \
  X("brote", HEAD, 0x4e8c3cu, 0xa6d84fu) \
  X("gafas", EYES, 0x33293fu, 0x33293fu) \
  X("gafasdesol", EYES, 0x25222eu, 0x25222eu) \
  X("monoculo", EYES, 0xe2ae3cu, 0xe2ae3cu) \
  X("manillar", FACE, 0x5b3d2eu, 0x5b3d2eu) \
  X("morsa", FACE, 0x5b3d2eu, 0x5b3d2eu) \
  X("bigotito", FACE, 0x3c2a22u, 0x3c2a22u) \
  X("pajarita", NECK, 0xd4485au, 0xd4485au) \
  X("bufanda", NECK, 0xe5604cu, 0xf6e8d3u)

/* ── The framing (core/avatarFraming.ts) ── */

#define MF_AVATAR_HEAD_ACCESSORY_COUNT (6) /* core/avatarFraming.ts HEAD_ACCESSORIES.length: the head accessories, in MF_AVATAR_ACCESSORIES order: a framing row's columns */
#define MF_AVATAR_FRAMED_NECK_COUNT (1) /* core/avatarFraming.ts FRAMED_NECK_ACCESSORIES.length: the neck accessories a head accessory is framed over with a row of its own */
/* FRAMED_NECK_ACCESSORIES: each one's MF_AVATAR_ACCESSORIES index, in the order of a framing row's neck blocks */
/* X(accessory) */
#define MF_AVATAR_FRAMED_NECKS(X) \
  X(13)
/* AVATAR_FRAMING: row i is MF_AVATAR_SHAPES row i; zoom: the whole view's scale about the box's centre, bare; then, for each head accessory, the zoom and the drop (box units, down) while it is worn; then the same block again over each of MF_AVATAR_FRAMED_NECKS */
/* X(id, zoom, copa_zoom, copa_drop, gorro_zoom, gorro_drop, boina_zoom, boina_drop, corona_zoom, corona_drop, lazo_zoom, lazo_drop, brote_zoom, brote_drop, bufanda_copa_zoom, bufanda_copa_drop, bufanda_gorro_zoom, bufanda_gorro_drop, bufanda_boina_zoom, bufanda_boina_drop, bufanda_corona_zoom, bufanda_corona_drop, bufanda_lazo_zoom, bufanda_lazo_drop, bufanda_brote_zoom, bufanda_brote_drop) */
#define MF_AVATAR_FRAMING(X) \
  X(CUBO, 1.0f, 1.0f, 2.0f, 1.0f, 4.8f, 1.0f, 0.0f, 1.0f, 0.0f, 1.0f, 0.0f, 1.0f, 0.0f, 0.983f, 1.16f, 0.953f, 2.43f, 1.0f, 0.0f, 1.0f, 0.0f, 1.0f, 0.0f, 1.0f, 0.0f) \
  X(BOLA, 1.058f, 1.029f, 8.93f, 0.963f, 11.18f, 1.058f, 0.0f, 1.058f, 3.32f, 1.058f, 0.0f, 1.058f, 6.7f, 0.938f, 4.06f, 0.882f, 6.41f, 1.056f, 0.0f, 1.009f, 1.02f, 1.058f, 0.0f, 0.974f, 2.51f) \
  X(COJIN, 0.973f, 0.941f, 5.39f, 0.887f, 7.6f, 0.973f, 0.0f, 0.973f, 0.0f, 0.973f, 0.0f, 0.973f, 2.44f, 0.918f, 4.14f, 0.867f, 6.37f, 0.973f, 0.0f, 0.973f, 0.0f, 0.973f, 0.0f, 0.966f, 2.09f) \
  X(MALVAVISCO, 1.058f, 0.995f, 7.55f, 0.918f, 10.37f, 1.058f, 0.56f, 1.058f, 3.53f, 1.058f, 0.0f, 1.037f, 6.03f, 0.936f, 4.33f, 0.867f, 7.24f, 1.042f, 0.0f, 1.009f, 1.22f, 1.058f, 0.0f, 0.972f, 2.79f) \
  X(GOMINOLA, 1.109f, 1.028f, 3.23f, 1.004f, 4.18f, 1.109f, 0.0f, 1.107f, 0.07f, 1.109f, 0.0f, 1.048f, 2.42f, 1.01f, 2.38f, 0.987f, 3.34f, 1.109f, 0.0f, 1.087f, 0.0f, 1.109f, 0.0f, 1.03f, 1.57f) \
  X(GOTA, 1.232f, 1.115f, 5.29f, 1.179f, 3.06f, 1.232f, 0.07f, 1.218f, 1.73f, 1.232f, 0.0f, 1.126f, 4.9f, 1.066f, 3.05f, 1.125f, 0.8f, 1.187f, 0.0f, 1.16f, 0.0f, 1.232f, 0.0f, 1.077f, 2.66f) \
  X(NUBE, 1.05f, 0.971f, 3.31f, 0.919f, 5.47f, 1.05f, 0.0f, 1.05f, 0.0f, 1.05f, 0.0f, 1.05f, 0.0f, 0.971f, 3.31f, 0.919f, 5.47f, 1.05f, 0.0f, 1.05f, 0.0f, 1.05f, 0.0f, 1.05f, 0.0f) \
  X(KONPEITO, 1.212f, 1.072f, 8.03f, 1.014f, 9.98f, 1.212f, 0.05f, 1.194f, 3.93f, 1.212f, 0.0f, 1.161f, 5.06f, 1.061f, 7.49f, 1.004f, 9.45f, 1.212f, 0.05f, 1.181f, 3.37f, 1.212f, 0.0f, 1.148f, 4.51f) \
  X(TETRA, 1.018f, 0.891f, 5.5f, 0.907f, 4.8f, 1.018f, 0.0f, 0.957f, 2.63f, 1.018f, 0.0f, 0.916f, 4.4f, 0.891f, 5.5f, 0.907f, 4.8f, 1.018f, 0.0f, 0.957f, 2.63f, 1.018f, 0.0f, 0.916f, 4.4f) \
  X(PIRAMIDE, 0.955f, 0.925f, 4.48f, 0.873f, 6.7f, 0.955f, 0.0f, 0.955f, 0.0f, 0.955f, 0.0f, 0.955f, 0.03f, 0.925f, 4.48f, 0.873f, 6.7f, 0.955f, 0.0f, 0.955f, 0.0f, 0.955f, 0.0f, 0.955f, 0.03f) \
  X(PRISMATRI, 1.296f, 1.065f, 7.86f, 1.019f, 9.42f, 1.224f, 2.46f, 1.161f, 4.6f, 1.296f, 0.0f, 1.098f, 6.72f, 1.065f, 7.86f, 1.019f, 9.42f, 1.224f, 2.46f, 1.161f, 4.6f, 1.296f, 0.0f, 1.098f, 6.72f) \
  X(PRISMAHEX, 1.083f, 0.968f, 5.87f, 0.889f, 8.96f, 1.079f, 1.48f, 1.049f, 2.67f, 1.083f, 0.0f, 1.007f, 4.34f, 0.938f, 4.25f, 0.864f, 7.38f, 1.042f, 0.0f, 1.014f, 1.03f, 1.083f, 0.0f, 0.974f, 2.7f) \
  X(OCTAEDRO, 1.005f, 0.94f, 6.99f, 0.922f, 7.67f, 1.005f, 0.0f, 1.005f, 4.26f, 1.005f, 0.0f, 0.966f, 5.96f, 0.881f, 3.67f, 0.865f, 4.37f, 0.998f, 0.0f, 0.939f, 0.97f, 1.005f, 0.0f, 0.904f, 2.61f) \
  X(TETRAKONPEITO, 1.017f, 0.875f, 6.14f, 0.866f, 6.51f, 0.999f, 0.76f, 0.937f, 3.46f, 1.017f, 0.0f, 0.898f, 5.16f, 0.875f, 6.14f, 0.866f, 6.51f, 0.999f, 0.76f, 0.937f, 3.46f, 1.017f, 0.0f, 0.898f, 5.16f)

/* ── The body accessories' mounts (cube/accessoryMount.ts) ── */

#define MF_ACCESSORY_ROLL_TIP (0.0f) /* ACCESSORY_ROLL_TIP: through a roll the accessories tip with the body by this share of the angle times sin(πq) (0: they ride the wobble, the track re-seats them) */

/* ── The body accessories drawn (core/avatarAccessories.ts) ── */

#define MF_ACCESSORY_PARTS_MAX (8) /* ACCESSORY_PARTS_MAX: the most parts a body accessory is drawn with: a colour and a bend each */

/* ── The body accessories' secondary motion (cube/accessoryMotion.ts) ── */

#define MF_ACCESSORY_SWAY_K (160.0f) /* SWAY_SPRING.k: the sway's springs (stepped as the face accessories') */
#define MF_ACCESSORY_SWAY_C (9.0f) /* SWAY_SPRING.c */
#define MF_ACCESSORY_SWAY_GAIN (0.000035f) /* SWAY_GAIN: rad per box unit/s² of the anchor's acceleration */
#define MF_ACCESSORY_SWAY_MAX (0.5f) /* SWAY_MAX: rad: the target is held within ± this */
#define MF_ACCESSORY_SWAY_ANCHOR_UP (12.0f) /* SWAY_ANCHOR_UP: box units up the head accessory's axis from its mount point */
#define MF_ACCESSORY_SWAY_MIN_DT (8.0f) /* SWAY_MIN_DT: ms: the acceleration's step is the frame's dt, at least this */
#define MF_ACCESSORY_SWAY_LAND_X (0.0001f) /* SWAY_LAND.x: quiet mode: a sway spring this close (rad) lands */
#define MF_ACCESSORY_SWAY_LAND_V (0.001f) /* SWAY_LAND.v: and this slow (rad/s) */
#define MF_ACCESSORY_HAT_LAG (0.07f) /* HAT_LAG: the head accessory's stretch is the turn's this much earlier in its progress */
#define MF_ACCESSORY_HAT_LAG_GAIN (1.4f) /* HAT_LAG_GAIN: and its change times this */

/* ── The face accessories (cube/accessoryFace.ts) ── */

#define MF_ACCESSORY_MOUTH_Y_MOUSTACHE (7.0f) /* MOUTH_Y_MOUSTACHE: face units: the mouth under a moustache */
#define MF_ACCESSORY_MOUSTACHE_Y (0.6f) /* MOUSTACHE_Y: face units, down */
#define MF_ACCESSORY_MOUSTACHE_SCALE (1.2f) /* MOUSTACHE_SCALE */
/* MOUSTACHE_PATHS.manillar: the right half, filled; mirrored for the left */
/* X(op, p0, p1, p2, p3, p4, p5) */
#define MF_ACCESSORY_PATH_MANILLAR(X) \
  X(M, 0.0f, -3.6f, 0.0f, 0.0f, 0.0f, 0.0f) \
  X(C, 3.2f, -5.0f, 7.4f, -4.6f, 10.2f, -2.9f) \
  X(C, 11.9f, -1.9f, 13.2f, -2.4f, 13.6f, -3.8f) \
  X(C, 13.9f, -4.9f, 13.2f, -5.7f, 12.4f, -5.6f) \
  X(C, 12.6f, -7.3f, 14.6f, -8.0f, 15.9f, -6.8f) \
  X(C, 17.4f, -5.3f, 16.8f, -2.3f, 14.8f, -0.4f) \
  X(C, 12.9f, 1.4f, 10.4f, 2.0f, 7.8f, 2.4f) \
  X(C, 4.8f, 2.9f, 2.0f, 2.6f, 0.0f, 1.6f) \
  X(Z, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f)
/* MOUSTACHE_PATHS.morsa: the right half, filled */
/* X(op, p0, p1, p2, p3, p4, p5) */
#define MF_ACCESSORY_PATH_MORSA(X) \
  X(M, 0.0f, -4.4f, 0.0f, 0.0f, 0.0f, 0.0f) \
  X(C, 5.0f, -5.0f, 10.6f, -4.2f, 13.6f, -1.6f) \
  X(C, 15.4f, 0.0f, 15.6f, 2.8f, 14.3f, 4.8f) \
  X(Q, 12.9f, 2.9f, 11.3f, 4.6f, 0.0f, 0.0f) \
  X(Q, 9.9f, 2.5f, 8.3f, 4.2f, 0.0f, 0.0f) \
  X(Q, 6.9f, 2.3f, 5.3f, 3.8f, 0.0f, 0.0f) \
  X(Q, 3.7f, 1.9f, 2.1f, 3.4f, 0.0f, 0.0f) \
  X(Q, 1.0f, 2.3f, 0.0f, 2.8f, 0.0f, 0.0f) \
  X(Z, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f)
/* MOUSTACHE_PATHS.bigotito: the right half, filled */
/* X(op, p0, p1, p2, p3, p4, p5) */
#define MF_ACCESSORY_PATH_BIGOTITO(X) \
  X(M, 1.4f, -0.9f, 0.0f, 0.0f, 0.0f, 0.0f) \
  X(C, 3.0f, -3.1f, 7.4f, -3.6f, 11.2f, -3.0f) \
  X(C, 13.4f, -2.7f, 15.0f, -3.3f, 16.4f, -5.2f) \
  X(C, 16.3f, -2.4f, 14.2f, -1.1f, 11.2f, -1.0f) \
  X(C, 7.4f, -0.9f, 3.8f, 0.5f, 1.4f, 0.9f) \
  X(Z, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f)
/* LENS_SUN_PATH: about the eye: filled and rimmed in the main colour */
/* X(op, p0, p1, p2, p3, p4, p5) */
#define MF_ACCESSORY_PATH_LENS_SUN(X) \
  X(M, -15.0f, -7.5f, 0.0f, 0.0f, 0.0f, 0.0f) \
  X(L, 15.0f, -7.5f, 0.0f, 0.0f, 0.0f, 0.0f) \
  X(Q, 16.4f, -7.5f, 15.7f, -4.4f, 0.0f, 0.0f) \
  X(L, 13.6f, 3.6f, 0.0f, 0.0f, 0.0f, 0.0f) \
  X(Q, 12.3f, 8.6f, 6.8f, 8.6f, 0.0f, 0.0f) \
  X(L, -6.8f, 8.6f, 0.0f, 0.0f, 0.0f, 0.0f) \
  X(Q, -12.3f, 8.6f, -13.6f, 3.6f, 0.0f, 0.0f) \
  X(L, -15.7f, -4.4f, 0.0f, 0.0f, 0.0f, 0.0f) \
  X(Q, -16.4f, -7.5f, -15.0f, -7.5f, 0.0f, 0.0f) \
  X(Z, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f)
/* SUN_SHINE_PATH: stroked, round caps */
/* X(op, p0, p1, p2, p3, p4, p5) */
#define MF_ACCESSORY_PATH_SUN_SHINE(X) \
  X(M, 7.5f, -4.6f, 0.0f, 0.0f, 0.0f, 0.0f) \
  X(L, 1.5f, 6.5f, 0.0f, 0.0f, 0.0f, 0.0f) \
  X(M, 11.6f, -4.6f, 0.0f, 0.0f, 0.0f, 0.0f) \
  X(L, 9.0f, 0.4f, 0.0f, 0.0f, 0.0f, 0.0f)
/* GLARE_PATH: one cubic through GLARE's arc; stroked, round caps */
/* X(op, p0, p1, p2, p3, p4, p5) */
#define MF_ACCESSORY_PATH_GLARE(X) \
  X(M, 2.7176f, -10.1422f, 0.0f, 0.0f, 0.0f, 0.0f) \
  X(C, 5.1021f, -9.5033f, 7.1852f, -8.0447f, 8.6011f, -6.0226f)
#define MF_ACCESSORY_LENS_ROUND_R (14.2f) /* LENS_ROUND_R */
#define MF_ACCESSORY_STROKE_GAFAS_RIM (2.7f) /* ACCESSORY_STROKES.gafasRim */
#define MF_ACCESSORY_STROKE_MONOCULO_RIM (2.6f) /* ACCESSORY_STROKES.monoculoRim */
#define MF_ACCESSORY_STROKE_SUN_RIM (1.6f) /* ACCESSORY_STROKES.sunRim */
#define MF_ACCESSORY_STROKE_GLARE (1.7f) /* ACCESSORY_STROKES.glare */
#define MF_ACCESSORY_STROKE_SHINE (2.4f) /* ACCESSORY_STROKES.shine */
#define MF_ACCESSORY_STROKE_GAFAS_FRAME (2.6f) /* ACCESSORY_STROKES.gafasFrame */
#define MF_ACCESSORY_STROKE_SUN_FRAME (2.8f) /* ACCESSORY_STROKES.sunFrame */
#define MF_ACCESSORY_ALPHA_LENS (0.13f) /* ACCESSORY_PAINT_ALPHA.lens: white */
#define MF_ACCESSORY_ALPHA_GLARE (0.55f) /* ACCESSORY_PAINT_ALPHA.glare: white */
#define MF_ACCESSORY_ALPHA_SHINE (0.34f) /* ACCESSORY_PAINT_ALPHA.shine: white */
/* GLASSES_FRAMES: the bridge and the temples off the lenses' centres (accessoryFace.ts FrameGeometry) */
/* X(id, x, y, rise, arch, arch_rise, x0, y0, x1, y1) */
#define MF_ACCESSORY_FRAMES(X) \
  X(GAFAS, 13.6f, -3.5f, 0.0f, -8.0f, 6.0f, 14.0f, -2.0f, 22.5f, -4.5f) \
  X(GAFASDESOL, 12.0f, -6.2f, 2.5f, -7.6f, 4.0f, 15.4f, -6.0f, 23.0f, -7.5f)
#define MF_ACCESSORY_GLASSES_LOOK (0.3f) /* GLASSES_LOOK: a share of the eye's translate */
#define MF_ACCESSORY_CORD_RIM_DEG (52.0f) /* MONOCLE_CORD.rimDeg */
#define MF_ACCESSORY_CORD_CTL_X (17.0f) /* MONOCLE_CORD.ctlX */
#define MF_ACCESSORY_CORD_CTL_Y (24.0f) /* MONOCLE_CORD.ctlY */
#define MF_ACCESSORY_CORD_CTL_SWING (3.0f) /* MONOCLE_CORD.ctlSwing */
#define MF_ACCESSORY_CORD_END_X (13.0f) /* MONOCLE_CORD.endX */
#define MF_ACCESSORY_CORD_END_Y (33.0f) /* MONOCLE_CORD.endY */
#define MF_ACCESSORY_CORD_END_SWING (9.0f) /* MONOCLE_CORD.endSwing */
#define MF_ACCESSORY_CORD_END_LIFT (2.0f) /* MONOCLE_CORD.endLift */
#define MF_ACCESSORY_CORD_DOTS (7) /* MONOCLE_CORD.dots */
#define MF_ACCESSORY_CORD_DOT_R (0.95f) /* MONOCLE_CORD.dotR */
#define MF_ACCESSORY_CORD_SAMPLES (16) /* MONOCLE_CORD.samples: chords its length is measured over */
#define MF_ACCESSORY_CORD_BEAD_R (2.1f) /* MONOCLE_CORD.beadR */
#define MF_ACCESSORY_CORD_BEAD_DROP (1.6f) /* MONOCLE_CORD.beadDrop */
#define MF_ACCESSORY_TRAIT_DAZED "\x78\x2b\xea\xa9\x9c\xe2\x96\xa3" /* "x+꩜▣": FACE_TRAIT_EYES.dazed: eye base characters */
#define MF_ACCESSORY_TRAIT_SLEEPY "-u.~" /* FACE_TRAIT_EYES.sleepy */
#define MF_ACCESSORY_TRAIT_BIG "\x4f\xe2\x97\x8b\xe2\x8a\x99\xca\x98\xe2\x97\x89\xe2\x97\x94\xe2\x9a\x86\xc2\xb0\xe2\x9c\xa6\x2a" /* "O○⊙ʘ◉◔⚆°✦*": FACE_TRAIT_EYES.big */
#define MF_ACCESSORY_TRAIT_HAPPY "\xe1\xb5\x94\x5e\xcb\x83\xcb\x82\xe1\xb5\x95\xe2\x97\xa1\xe1\xb4\x97\xea\x88\x8d\xcb\x98\xe2\x9c\xa7\xe2\x98\x86\xe2\x99\xa1" /* "ᵔ^˃˂ᵕ◡ᴗꈍ˘✧☆♡": FACE_TRAIT_EYES.happy */
#define MF_ACCESSORY_TRAIT_LOW "\xe0\xb2\xa0\xe3\x86\x86\xc2\xac\xe2\xa9\x8c\x54\xe3\x85\xa0\xe0\xb2\xa5" /* "ಠㆆ¬⩌Tㅠಥ": FACE_TRAIT_EYES.low */
#define MF_ACCESSORY_TRAIT_SMILE "\xe1\xb4\x97\xe2\x80\xbf\xe1\x97\x9c\xe2\x96\xbd\xef\xbb\x8c\xe2\xa9\x8a\xe2\x82\x83" /* "ᴗ‿ᗜ▽ﻌ⩊₃": FACE_TRAIT_MOUTHS.smile: whole mouth graphemes */
#define MF_ACCESSORY_TRAIT_FROWN "\xef\xb8\xb5\xef\xb8\xbf\xef\xb8\xb9\xef\xb9\x8f\xe1\xaf\x85\x7e" /* "︵︿︹﹏ᯅ~": FACE_TRAIT_MOUTHS.frown */
#define MF_ACCESSORY_TRAIT_OPEN "\x6f\xe1\x97\x9d\x2e" /* "oᗝ.": FACE_TRAIT_MOUTHS.open */
#define MF_ACCESSORY_BROW_LEFT_DOWN "\xe2\x97\xa3\x3e" /* "◣>": FACE_TRAIT_BROWS.leftDown: whole eye graphemes; a grave accent (or ò) too */
#define MF_ACCESSORY_BROW_LEFT_UP "\xe1\x97\x92" /* "ᗒ": FACE_TRAIT_BROWS.leftUp: an acute accent (or ó) too */
#define MF_ACCESSORY_BROW_RIGHT_DOWN "\xe2\x97\xa2\x3c" /* "◢<": FACE_TRAIT_BROWS.rightDown: an acute accent (or ó) too */
#define MF_ACCESSORY_BROW_RIGHT_UP "\xe1\x97\x95" /* "ᗕ": FACE_TRAIT_BROWS.rightUp: a grave accent (or ò) too */
#define MF_ACCESSORY_GLASSES_DAZED_DY (2.2f) /* GLASSES_REACTION.dazed.dy */
#define MF_ACCESSORY_GLASSES_DAZED_ROT (0.17f) /* GLASSES_REACTION.dazed.rot: rad */
#define MF_ACCESSORY_GLASSES_DAZED_DX (2.4f) /* GLASSES_REACTION.dazed.dx */
#define MF_ACCESSORY_GLASSES_SLEEPY_DY (2.8f) /* GLASSES_REACTION.sleepy.dy */
#define MF_ACCESSORY_GLASSES_BIG_DY (-2.6f) /* GLASSES_REACTION.big.dy */
#define MF_ACCESSORY_GLASSES_BIG_S (1.06f) /* GLASSES_REACTION.big.s */
#define MF_ACCESSORY_GLASSES_HAPPY_DY (-2.2f) /* GLASSES_REACTION.happy.dy */
#define MF_ACCESSORY_GLASSES_LOW_DY (1.4f) /* GLASSES_REACTION.low.dy */
#define MF_ACCESSORY_GLASSES_BROW_TILT (0.14f) /* GLASSES_REACTION.browTilt: rad */
#define MF_ACCESSORY_MOUSTACHE_SMILE_CURL (0.2f) /* MOUSTACHE_REACTION.smileCurl: rad */
#define MF_ACCESSORY_MOUSTACHE_FROWN_CURL (-0.22f) /* MOUSTACHE_REACTION.frownCurl */
#define MF_ACCESSORY_MOUSTACHE_DAZED_CURL (-0.12f) /* MOUSTACHE_REACTION.dazedCurl */
#define MF_ACCESSORY_MOUSTACHE_OPEN_LIFT (-1.2f) /* MOUSTACHE_REACTION.openLift */
#define MF_ACCESSORY_MOUSTACHE_OPEN_WIDE (0.9f) /* MOUSTACHE_REACTION.openWide */
#define MF_ACCESSORY_MOUSTACHE_TALK_DROP (2.4f) /* MOUSTACHE_REACTION.talkDrop */
#define MF_ACCESSORY_MOUSTACHE_TALK_WIGGLE (0.16f) /* MOUSTACHE_REACTION.talkWiggle */
#define MF_ACCESSORY_MOUSTACHE_TALK_NARROW (0.06f) /* MOUSTACHE_REACTION.talkNarrow */
#define MF_ACCESSORY_SPRING_K (240.0f) /* FACE_ACCESSORY_SPRING.k */
#define MF_ACCESSORY_SPRING_C (17.0f) /* FACE_ACCESSORY_SPRING.c */
#define MF_ACCESSORY_CORD_SPRING_K (60.0f) /* CORD_SPRING.k */
#define MF_ACCESSORY_CORD_SPRING_C (4.0f) /* CORD_SPRING.c */
#define MF_ACCESSORY_SPRING_MAX_DT (50.0f) /* ACCESSORY_SPRING_MAX_DT: ms */
#define MF_ACCESSORY_SPRING_SUBSTEPS (2) /* ACCESSORY_SPRING_SUBSTEPS */
#define MF_ACCESSORY_CORD_KICK (18.0f) /* CORD_KICK: per design deg/ms of the face's turn (its drawn rotY over MF_HEAD_GAIN) */
#define MF_ACCESSORY_CORD_SWING (1.2f) /* ± CORD_SWING_MAX: clamped to [-v, +v] */
#define MF_ACCESSORY_LAND_X (0.0001f) /* ACCESSORY_LAND.x: quiet mode: a spring this close lands */
#define MF_ACCESSORY_LAND_V (0.001f) /* ACCESSORY_LAND.v: and this slow (units/s) */
#define MF_ACCESSORY_CORD_LAND_X (0.002f) /* CORD_LAND.x: the cord lands sooner */
#define MF_ACCESSORY_CORD_LAND_V (0.02f) /* CORD_LAND.v */

/* ── The default expressions (catalogue/expressions.ts) ── */

#define MF_EXPRESSION_COUNT (79) /* DEFAULT_EXPRESSIONS.length */
/* DEFAULT_EXPRESSIONS: in catalogue order */
/* X(name, glyph, family) */
#define MF_EXPRESSIONS(X) \
  X("alegria", "\xe1\xb5\x94\xe1\x97\x9c\xe1\xb5\x94", "\x41\x6c\x65\x67\x72\xc3\xad\x61\x20\x79\x20\x66\x65\x6c\x69\x63\x69\x64\x61\x64") /* ᵔᗜᵔ Alegría y felicidad */ \
  X("felicidad", "^_^", "\x41\x6c\x65\x67\x72\xc3\xad\x61\x20\x79\x20\x66\x65\x6c\x69\x63\x69\x64\x61\x64") /* Alegría y felicidad */ \
  X("carcajada", "\xcb\x83\xe1\x97\x9c\xcb\x82", "\x41\x6c\x65\x67\x72\xc3\xad\x61\x20\x79\x20\x66\x65\x6c\x69\x63\x69\x64\x61\x64") /* ˃ᗜ˂ Alegría y felicidad */ \
  X("risa", "\xcb\x83\xe1\xb4\x97\xcb\x82", "\x41\x6c\x65\x67\x72\xc3\xad\x61\x20\x79\x20\x66\x65\x6c\x69\x63\x69\x64\x61\x64") /* ˃ᴗ˂ Alegría y felicidad */ \
  X("emocion", "\xe2\x9c\xa7\xe1\xb4\x97\xe2\x9c\xa7", "\x41\x6c\x65\x67\x72\xc3\xad\x61\x20\x79\x20\x66\x65\x6c\x69\x63\x69\x64\x61\x64") /* ✧ᴗ✧ Alegría y felicidad */ \
  X("extasis", "\xc2\xb0\xe1\x97\x9c\xc2\xb0", "\x41\x6c\x65\x67\x72\xc3\xad\x61\x20\x79\x20\x66\x65\x6c\x69\x63\x69\x64\x61\x64") /* °ᗜ° Alegría y felicidad */ \
  X("entusiasmo", "\x3e\xe1\xb4\x97\x3c", "\x41\x6c\x65\x67\x72\xc3\xad\x61\x20\x79\x20\x66\x65\x6c\x69\x63\x69\x64\x61\x64") /* >ᴗ< Alegría y felicidad */ \
  X("ilusion", "\xe2\x98\x86\xe1\xb4\x97\xe2\x98\x86", "\x41\x6c\x65\x67\x72\xc3\xad\x61\x20\x79\x20\x66\x65\x6c\x69\x63\x69\x64\x61\x64") /* ☆ᴗ☆ Alegría y felicidad */ \
  X("admiracion", "\xe2\x9c\xa6\x6f\xe2\x9c\xa6", "\x41\x6c\x65\x67\x72\xc3\xad\x61\x20\x79\x20\x66\x65\x6c\x69\x63\x69\x64\x61\x64") /* ✦o✦ Alegría y felicidad */ \
  X("eureka", "\xe2\x9c\xa7\xe2\x96\xbd\xe2\x9c\xa7", "\x41\x6c\x65\x67\x72\xc3\xad\x61\x20\x79\x20\x66\x65\x6c\x69\x63\x69\x64\x61\x64") /* ✧▽✧ Alegría y felicidad */ \
  X("amor", "\xe2\x99\xa1\xe1\xb4\x97\xe2\x99\xa1", "Afecto y calidez") /* ♡ᴗ♡ */ \
  X("ternura", "\x5e\xe2\x82\x83\x5e", "Afecto y calidez") /* ^₃^ */ \
  X("calidez", "\xe3\x83\xbb\xef\xbb\x8c\xe3\x83\xbb", "Afecto y calidez") /* ・ﻌ・ */ \
  X("gratitud", "\xe1\xb5\x94\xe2\x80\xbf\xe1\xb5\x94", "Afecto y calidez") /* ᵔ‿ᵔ */ \
  X("encanto", "\xe2\x80\xa2\xe2\xa9\x8a\xe2\x80\xa2", "Afecto y calidez") /* •⩊• */ \
  X("timidez", "\xea\x88\x8d\xe1\xb4\x97\xea\x88\x8d", "Afecto y calidez") /* ꈍᴗꈍ */ \
  X("\x63\x61\x72\x69\xc3\xb1\x6f", "\xe1\xb5\x94\xe2\xa9\x8a\xe1\xb5\x94", "Afecto y calidez") /* cariño ᵔ⩊ᵔ */ \
  X("compasion", "\xe1\xb5\x94\xef\xb8\xb5\xe1\xb5\x94", "Afecto y calidez") /* ᵔ︵ᵔ */ \
  X("calma", "\xe2\x80\xa2\xe1\xb4\x97\xe2\x80\xa2", "Calma y bienestar") /* •ᴗ• */ \
  X("alivio", "\x2d\xe1\xb4\x97\x2d", "Calma y bienestar") /* -ᴗ- */ \
  X("confianza", "\xe2\x80\xa2\xcc\x80\xd6\x8a\xe2\x80\xa2\xcc\x81", "Calma y bienestar") /* •̀֊•́ */ \
  X("orgullo", "\xe2\x80\xa2\xcc\x80\xe1\xb4\x97\xe2\x80\xa2\xcc\x81", "Calma y bienestar") /* •̀ᴗ•́ */ \
  X("determinacion", "\xe2\x80\xa2\xcc\x80\xe2\x80\xbf\xe2\x80\xa2\xcc\x81", "Calma y bienestar") /* •̀‿•́ */ \
  X("satisfaccion", "\xcb\x98\xe1\xb4\x97\xcb\x98", "Calma y bienestar") /* ˘ᴗ˘ */ \
  X("serenidad", "\xe2\x97\xa1\xe2\x80\xbf\xe2\x97\xa1", "Calma y bienestar") /* ◡‿◡ */ \
  X("\x70\x69\x63\x61\x72\x64\xc3\xad\x61", "\xc3\xb2\xe1\xb4\x97\xc3\xb3", "\x50\x69\x63\x61\x72\x64\xc3\xad\x61\x20\x79\x20\x63\x6f\x6d\x70\x6c\x69\x63\x69\x64\x61\x64") /* picardía òᴗó Picardía y complicidad */ \
  X("suficiencia", "\xc2\xac\xe1\xb4\x97\xc2\xac", "\x50\x69\x63\x61\x72\x64\xc3\xad\x61\x20\x79\x20\x63\x6f\x6d\x70\x6c\x69\x63\x69\x64\x61\x64") /* ¬ᴗ¬ Picardía y complicidad */ \
  X("complicidad", "\xe2\x80\xa2\xcc\x80\xe1\xb4\x97\x2d", "\x50\x69\x63\x61\x72\x64\xc3\xad\x61\x20\x79\x20\x63\x6f\x6d\x70\x6c\x69\x63\x69\x64\x61\x64") /* •̀ᴗ- Picardía y complicidad */ \
  X("coqueteo", "\x5e\xe1\xb4\x97\x3c", "\x50\x69\x63\x61\x72\x64\xc3\xad\x61\x20\x79\x20\x63\x6f\x6d\x70\x6c\x69\x63\x69\x64\x61\x64") /* ^ᴗ< Picardía y complicidad */ \
  X("curiosidad", "\xc2\xb0\xe1\xb4\x97\xc2\xb0", "Curiosidad y sorpresa") /* °ᴗ° */ \
  X("sorpresa", "\xe2\x97\x8b\x2e\xe2\x97\x8b", "Curiosidad y sorpresa") /* ○.○ */ \
  X("asombro", "\xe2\x8a\x99\x2e\xe2\x8a\x99", "Curiosidad y sorpresa") /* ⊙.⊙ */ \
  X("confusion", "o_O", "Curiosidad y sorpresa") \
  X("inspiracion", "*_*", "Curiosidad y sorpresa") \
  X("alerta", "\xe2\x8a\x99\x5f\xe2\x8a\x99", "Curiosidad y sorpresa") /* ⊙_⊙ */ \
  X("sospecha", "\xe3\x86\x86\x5f\xe3\x86\x86", "Curiosidad y sorpresa") /* ㆆ_ㆆ */ \
  X("atencion", "\xe2\x80\xa2\x6f\xe2\x80\xa2", "Curiosidad y sorpresa") /* •o• */ \
  X("reflexion", "\xe2\x9a\x86\x5f\xe2\x9a\x86", "Curiosidad y sorpresa") /* ⚆_⚆ */ \
  X("duda", "\xe2\x97\x94\x5f\xe2\x97\x94", "Curiosidad y sorpresa") /* ◔_◔ */ \
  X("estupefaccion", "\xca\x98\x5f\xca\x98", "Curiosidad y sorpresa") /* ʘ_ʘ */ \
  X("concentracion", "\xe2\x97\x89\x5f\xe2\x97\x89", "Curiosidad y sorpresa") /* ◉_◉ */ \
  X("tristeza", "\xe1\xb4\x97\x5f\xe1\xb4\x97", "\x54\x72\x69\x73\x74\x65\x7a\x61\x20\x79\x20\x6d\x65\x6c\x61\x6e\x63\x6f\x6c\xc3\xad\x61") /* ᴗ_ᴗ Tristeza y melancolía */ \
  X("llanto", "T_T", "\x54\x72\x69\x73\x74\x65\x7a\x61\x20\x79\x20\x6d\x65\x6c\x61\x6e\x63\x6f\x6c\xc3\xad\x61") /* Tristeza y melancolía */ \
  X("melancolia", "\xe1\xb5\x95\x5f\xe1\xb5\x95", "\x54\x72\x69\x73\x74\x65\x7a\x61\x20\x79\x20\x6d\x65\x6c\x61\x6e\x63\x6f\x6c\xc3\xad\x61") /* ᵕ_ᵕ Tristeza y melancolía */ \
  X("nostalgia", "\xe1\xb5\x95\xe1\xb4\x97\xe1\xb5\x95", "\x54\x72\x69\x73\x74\x65\x7a\x61\x20\x79\x20\x6d\x65\x6c\x61\x6e\x63\x6f\x6c\xc3\xad\x61") /* ᵕᴗᵕ Tristeza y melancolía */ \
  X("sufrimiento", "~_~", "\x54\x72\x69\x73\x74\x65\x7a\x61\x20\x79\x20\x6d\x65\x6c\x61\x6e\x63\x6f\x6c\xc3\xad\x61") /* Tristeza y melancolía */ \
  X("decepcion", "\xe2\x80\xa2\xef\xb8\xb5\xe2\x80\xa2", "\x54\x72\x69\x73\x74\x65\x7a\x61\x20\x79\x20\x6d\x65\x6c\x61\x6e\x63\x6f\x6c\xc3\xad\x61") /* •︵• Tristeza y melancolía */ \
  X("resignacion", "\x2d\xef\xb8\xb5\x2d", "\x54\x72\x69\x73\x74\x65\x7a\x61\x20\x79\x20\x6d\x65\x6c\x61\x6e\x63\x6f\x6c\xc3\xad\x61") /* -︵- Tristeza y melancolía */ \
  X("desconsuelo", "\xe0\xb2\xa5\x5f\xe0\xb2\xa5", "\x54\x72\x69\x73\x74\x65\x7a\x61\x20\x79\x20\x6d\x65\x6c\x61\x6e\x63\x6f\x6c\xc3\xad\x61") /* ಥ_ಥ Tristeza y melancolía */ \
  X("disculpa", "\xcb\x98\xef\xb8\xb9\xcb\x98", "\x54\x72\x69\x73\x74\x65\x7a\x61\x20\x79\x20\x6d\x65\x6c\x61\x6e\x63\x6f\x6c\xc3\xad\x61") /* ˘︹˘ Tristeza y melancolía */ \
  X("pena", "\xe3\x85\xa0\x5f\xe3\x85\xa0", "\x54\x72\x69\x73\x74\x65\x7a\x61\x20\x79\x20\x6d\x65\x6c\x61\x6e\x63\x6f\x6c\xc3\xad\x61") /* ㅠ_ㅠ Tristeza y melancolía */ \
  X("enfado", ">_<", "\x45\x6e\x66\x61\x64\x6f\x20\x65\x20\x69\x72\x72\x69\x74\x61\x63\x69\xc3\xb3\x6e") /* Enfado e irritación */ \
  X("furia", "\xc3\xb2\xe1\xaf\x85\xc3\xb3", "\x45\x6e\x66\x61\x64\x6f\x20\x65\x20\x69\x72\x72\x69\x74\x61\x63\x69\xc3\xb3\x6e") /* òᯅó Enfado e irritación */ \
  X("irritacion", "\xe0\xb2\xa0\x5f\xe0\xb2\xa0", "\x45\x6e\x66\x61\x64\x6f\x20\x65\x20\x69\x72\x72\x69\x74\x61\x63\x69\xc3\xb3\x6e") /* ಠ_ಠ Enfado e irritación */ \
  X("frustracion", "\xe2\xa9\x8c\xef\xb8\xbf\xe2\xa9\x8c", "\x45\x6e\x66\x61\x64\x6f\x20\x65\x20\x69\x72\x72\x69\x74\x61\x63\x69\xc3\xb3\x6e") /* ⩌︿⩌ Enfado e irritación */ \
  X("odio", "\xe2\x97\xa3\x5f\xe2\x97\xa2", "\x45\x6e\x66\x61\x64\x6f\x20\x65\x20\x69\x72\x72\x69\x74\x61\x63\x69\xc3\xb3\x6e") /* ◣_◢ Enfado e irritación */ \
  X("impaciencia", "\xc3\xb2\xef\xb8\xbf\xc3\xb3", "\x45\x6e\x66\x61\x64\x6f\x20\x65\x20\x69\x72\x72\x69\x74\x61\x63\x69\xc3\xb3\x6e") /* ò︿ó Enfado e irritación */ \
  X("indignacion", "\xe0\xb2\xa0\xef\xb8\xb5\xe0\xb2\xa0", "\x45\x6e\x66\x61\x64\x6f\x20\x65\x20\x69\x72\x72\x69\x74\x61\x63\x69\xc3\xb3\x6e") /* ಠ︵ಠ Enfado e irritación */ \
  X("miedo", "\xe2\x80\xa2\xcc\x81\x7e\xe2\x80\xa2\xcc\x80", "Miedo y ansiedad") /* •́~•̀ */ \
  X("preocupacion", "\xe2\x80\xa2\xcc\x81\x2d\xe2\x80\xa2\xcc\x80", "Miedo y ansiedad") /* •́-•̀ */ \
  X("ansiedad", "\xc2\xb0\xe1\xaf\x85\xc2\xb0", "Miedo y ansiedad") /* °ᯅ° */ \
  X("verguenza", "\xea\x88\x8d\x2d\xea\x88\x8d", "Miedo y ansiedad") /* ꈍ-ꈍ */ \
  X("nervios", "\xe2\x80\xa2\xef\xb9\x8f\xe2\x80\xa2", "Miedo y ansiedad") /* •﹏• */ \
  X("agobio", "\xe1\x97\x92\x5f\xe1\x97\x95", "Miedo y ansiedad") /* ᗒ_ᗕ */ \
  X("incomodidad", "\xc2\xb0\xef\xb9\x8f\xc2\xb0", "Miedo y ansiedad") /* °﹏° */ \
  X("asco", "\xe2\x80\xa2\xe1\xaf\x85\xe2\x80\xa2", "\x52\x65\x63\x68\x61\x7a\x6f\x20\x79\x20\x64\x65\x73\x64\xc3\xa9\x6e") /* •ᯅ• Rechazo y desdén */ \
  X("desprecio", "\xc2\xac\x5f\xc2\xac", "\x52\x65\x63\x68\x61\x7a\x6f\x20\x79\x20\x64\x65\x73\x64\xc3\xa9\x6e") /* ¬_¬ Rechazo y desdén */ \
  X("escepticismo", "\xc2\xac\xef\xbd\xa4\xc2\xac", "\x52\x65\x63\x68\x61\x7a\x6f\x20\x79\x20\x64\x65\x73\x64\xc3\xa9\x6e") /* ¬､¬ Rechazo y desdén */ \
  X("avaricia", "$_$", "\x52\x65\x63\x68\x61\x7a\x6f\x20\x79\x20\x64\x65\x73\x64\xc3\xa9\x6e") /* Rechazo y desdén */ \
  X("aburrimiento", "-_-", "Fatiga y estados bajos") \
  X("agotamiento", "._.", "Fatiga y estados bajos") \
  X("somnolencia", "u_u", "Fatiga y estados bajos") \
  X("bostezo", "\x2d\xe1\x97\x9d\x2d", "Fatiga y estados bajos") /* -ᗝ- */ \
  X("\x73\x75\x65\xc3\xb1\x6f", "-.-", "Fatiga y estados bajos") /* sueño */ \
  X("mareo", "\xea\xa9\x9c\xe1\xaf\x85\xea\xa9\x9c", "\x45\x73\x74\x61\x64\x6f\x73\x20\x66\xc3\xad\x73\x69\x63\x6f\x73") /* ꩜ᯅ꩜ Estados físicos */ \
  X("nausea", "+_+", "\x45\x73\x74\x61\x64\x6f\x73\x20\x66\xc3\xad\x73\x69\x63\x6f\x73") /* Estados físicos */ \
  X("noqueado", "x_x", "\x45\x73\x74\x61\x64\x6f\x73\x20\x66\xc3\xad\x73\x69\x63\x6f\x73") /* Estados físicos */ \
  X("automatismo", "\xe2\x96\xa3\x5f\xe2\x96\xa3", "\x45\x73\x74\x61\x64\x6f\x73\x20\x66\xc3\xad\x73\x69\x63\x6f\x73") /* ▣_▣ Estados físicos */ \
  X("esfuerzo", "\x3e\xef\xb9\x8f\x3c", "\x45\x73\x74\x61\x64\x6f\x73\x20\x66\xc3\xad\x73\x69\x63\x6f\x73") /* >﹏< Estados físicos */

#endif /* MF_MIND_FACES_H */
