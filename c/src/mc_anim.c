/*
 * The motion (see mind_cubo_anim.h): faceMotion.ts, speechGestures.ts, mouth.ts, faceLoop.ts,
 * cubeRoll.ts and cubeView.ts draw, ported line by line; the constants are motionConstants.ts's,
 * cubeRig.ts's and cubeGeometry.ts's (MindFace's own numbers, in design degrees and em), taken from
 * mind_faces.h except for the watch's exceptions, named below.
 */
#include "mc_internal.h"

#include <string.h>

/* ── Constants ────────────────────────────────────────────────────────────────────────────── */
/* The library's come from mind_faces.h (through mc_internal.h); here, the engine's names. */

#define FRAME_MS MF_FRAME_MS
#define MAX_STEP_MS MF_MAX_STEP_MS
#define FIRST_STEP_MS MF_FIRST_STEP_MS

#define BLINK_CLOSE_MS MF_BLINK_CLOSE_MS
#define BLINK_CLOSED_MS MF_BLINK_CLOSED_MS
#define BLINK_OPEN_MS MF_BLINK_OPEN_MS
#define BLINK_INTERVAL_LO MF_BLINK_INTERVAL_MIN_MS
#define BLINK_INTERVAL_HI MF_BLINK_INTERVAL_MAX_MS
#define DOUBLE_BLINK_CHANCE MF_DOUBLE_BLINK_CHANCE
#define DOUBLE_GAP_LO MF_DOUBLE_BLINK_GAP_MIN_MS
#define DOUBLE_GAP_HI MF_DOUBLE_BLINK_GAP_MAX_MS

#define SACCADE_SPEED_INITIAL MF_SACCADE_SPEED_INITIAL
#define SACCADE_SPEED_LO MF_SACCADE_SPEED_MIN
#define SACCADE_SPEED_HI MF_SACCADE_SPEED_MAX
#define SACCADE_QUICK_CHANCE MF_SACCADE_QUICK_CHANCE

#define HEAD_CAMERA_CHANCE MF_HEAD_CAMERA_CHANCE
#define HEAD_ENV_X MF_HEAD_ENVELOPE_X_DEG
#define HEAD_ENV_Y MF_HEAD_ENVELOPE_Y_DEG
#define HEAD_ENV_Z MF_HEAD_ENVELOPE_Z_DEG
/* The limit of the head's micro-corrections, the library's (the watch had
 * ±12° / ±16°, the envelope; now ±9.5° / ±14°, as on the web). */
#define HEAD_CORR_LIMIT_X MF_HEAD_CORRECTION_LIMIT_X_DEG
#define HEAD_CORR_LIMIT_Y MF_HEAD_CORRECTION_LIMIT_Y_DEG

#define DRIFT_STEP_PER_FRAME MF_DRIFT_STEP_PER_FRAME

#define BREATH_RATE_PER_MS MF_BREATH_RATE_PER_MS
#define SLEEP_BREATH_RATE MF_SLEEP_BREATH_RATE

#define LOOK_FOLLOW_MS MF_LOOK_FOLLOW_MS
#define LOOK_HOLD_MS MF_LOOK_HOLD_MS
#define FOLLOW_HEAD_EASE MF_FOLLOW_HEAD_EASE
#define SPEECH_DRIFT_PER_FRAME MF_SPEECH_DRIFT_PER_FRAME

#define MOUTH_SMOOTHING MF_MOUTH_SMOOTHING
#define STATE_DWELL_MS MF_STATE_DWELL_MS

#define ROLL_STATE_MS MF_ROLL_STATE_MS
#define ROLL_EMOTION_MS MF_ROLL_EMOTION_MS
#define ROLL_EMOTION_FAST_MS MF_ROLL_EMOTION_FAST_MS
#define SPIN_PERIOD_MS MF_SPIN_PERIOD_MS

#define SLEEP_HEAD_DEG MF_SLEEP_HEAD_DEG
#define SLEEP_LOOK_EXTRA_DEG 7.0f      /* the extra nod with sleep_look = 1 */
#define SLEEP_EASE MF_SLEEP_EASE
#define SLEEP_EYES_EASE MF_SLEEP_EYES_EASE

#define LAG_SLOW_K MF_LAG_SLOW_K
#define LAG_SPEED_GAIN MF_LAG_SPEED_GAIN
#define LAG_FAST_K MF_LAG_FAST_K

/* The engine's gesture queue (mind_cubo_anim_t.queue, shifted one at a time) has the library's
 * size: checked at compile time. */
typedef char mc_gesture_queue_size[sizeof(((mind_cubo_anim_t *)0)->queue) / sizeof(mind_cubo_gesture_t) == MF_GESTURE_QUEUE_MAX ? 1 : -1];

/* ── Randomness: mulberry32 (random.ts seededRandom) ──────────────────────────────────────── */

static float rnd(mind_cubo_anim_t *a)
{
    uint32_t t = (a->rng += 0x6D2B79F5u);
    t = (t ^ (t >> 15)) * (t | 1u);
    t ^= t + (t ^ (t >> 7)) * (t | 61u);
    return (float)((t ^ (t >> 14)) >> 8) / 16777216.0f; /* [0, 1) */
}

static float rr(mind_cubo_anim_t *a, float lo, float hi) { return lo + rnd(a) * (hi - lo); }

/** 1 - (1 - k)^(dt / frame): a per-60-Hz-frame factor over dt ms. */
static float per_frame(float k, float dt) { return 1 - powf(1 - k, dt / FRAME_MS); }

static float ease_in_out(float p)
{
    if (p < 0.5f) return 4 * p * p * p;
    float f = 2 * p - 2;
    return 0.5f * f * f * f + 1;
}

static float clampf(float v, float lim) { return v < -lim ? -lim : (v > lim ? lim : v); }

/* ── Blink (faceMotion.ts) ────────────────────────────────────────────────────────────────── */

static void schedule_blink(mind_cubo_anim_t *a)
{
    a->next_blink = a->clock + rr(a, BLINK_INTERVAL_LO, BLINK_INTERVAL_HI);
    a->double_blink = rnd(a) < DOUBLE_BLINK_CHANCE;
}

static void update_blink(mind_cubo_anim_t *a, float t)
{
    if (a->blink_phase == 0) {
        if (t >= a->next_blink) { a->blink_phase = 1; a->blink_start = t; }
        return;
    }
    float el = t - a->blink_start;
    if (a->blink_phase == 1) {
        float p = el / BLINK_CLOSE_MS < 1 ? el / BLINK_CLOSE_MS : 1;
        a->eye_scale = 1 - p * (1 - MC_BLINK_CLOSED_SCALE);
        if (p >= 1) { a->blink_phase = 2; a->blink_start = t; }
    } else if (a->blink_phase == 2) {
        a->eye_scale = MC_BLINK_CLOSED_SCALE;
        if (el >= BLINK_CLOSED_MS) { a->blink_phase = 3; a->blink_start = t; }
    } else {
        float p = el / BLINK_OPEN_MS < 1 ? el / BLINK_OPEN_MS : 1;
        a->eye_scale = MC_BLINK_CLOSED_SCALE + p * (1 - MC_BLINK_CLOSED_SCALE);
        if (p >= 1) {
            a->eye_scale = 1;
            a->blink_phase = 0;
            if (a->double_blink) {
                a->double_blink = 0;
                a->next_blink = t + rr(a, DOUBLE_GAP_LO, DOUBLE_GAP_HI);
            } else {
                schedule_blink(a);
            }
        }
    }
}

/* ── Saccades ─────────────────────────────────────────────────────────────────────────────── */

static void update_eyes(mind_cubo_anim_t *a, float t, float dt)
{
    if (a->following) {
        a->eye_tx = a->follow_x * MC_SACCADE_RANGE_X;
        a->eye_ty = a->follow_y * MC_SACCADE_RANGE_Y;
        a->saccade_speed = SACCADE_SPEED_INITIAL;
        a->next_saccade = a->follow_until;
    } else if (t >= a->next_saccade) {
        float tx = rr(a, -MC_SACCADE_RANGE_X, MC_SACCADE_RANGE_X);
        float ty = rr(a, -MC_SACCADE_RANGE_Y, MC_SACCADE_RANGE_Y);
        float speed = rr(a, SACCADE_SPEED_LO, SACCADE_SPEED_HI);
        bool quick = rnd(a) < SACCADE_QUICK_CHANCE;
        a->next_saccade = t + (quick ? rr(a, MF_SACCADE_QUICK_MIN_MS, MF_SACCADE_QUICK_MAX_MS) : rr(a, MF_SACCADE_SLOW_MIN_MS, MF_SACCADE_SLOW_MAX_MS));
        a->eye_tx = tx; a->eye_ty = ty; a->saccade_speed = speed;
    }
    float k = per_frame(a->saccade_speed, dt);
    a->eye_x += (a->eye_tx - a->eye_x) * k;
    a->eye_y += (a->eye_ty - a->eye_y) * k;
    if (a->quiet && fabsf(a->eye_tx - a->eye_x) < 1e-4f && fabsf(a->eye_ty - a->eye_y) < 1e-4f) {
        a->eye_x = a->eye_tx; a->eye_y = a->eye_ty;
    }
    if (a->blink_phase == 0) a->eye_scale = 1;
}

/* ── Head ─────────────────────────────────────────────────────────────────────────────────── */

static void park_head(mind_cubo_anim_t *a, float t)
{
    a->head_sx = a->head_tx = a->head_x;
    a->head_sy = a->head_ty = a->head_y;
    a->move_start = t;
    a->dur_x = a->dur_y = 0;
    a->arc_x = a->arc_y = 0;
    a->correction = 0;
}

static void update_speech_gestures(mind_cubo_anim_t *a, float t, float dt)
{
    if (!a->has_gesture) {
        if (a->nqueue > 0) {
            a->gesture = a->queue[0];
            a->queue[0] = a->queue[1];
            a->nqueue--;
            a->gesture.start = t;
            a->gesture.sx = a->head_x; a->gesture.sy = a->head_y; a->gesture.sz = a->head_z;
            a->has_gesture = 1;
        } else {
            float k = per_frame(SPEECH_DRIFT_PER_FRAME, dt);
            a->head_x += (a->speech_base_x - a->head_x) * k;
            a->head_y += (a->speech_base_y - a->head_y) * k;
            a->head_z += (0 - a->head_z) * k;
            return;
        }
    }
    mind_cubo_gesture_t *g = &a->gesture;
    float p = (t - g->start) / g->duration;
    p = p < 1 ? p : 1;
    float e = ease_in_out(p);
    a->head_x = g->sx + (g->target_x - g->sx) * e;
    a->head_y = g->sy + (g->target_y - g->sy) * e;
    a->head_z = g->sz + (g->target_z - g->sz) * e;
    if (p >= 1) a->has_gesture = 0;
}

static void update_head(mind_cubo_anim_t *a, float t, float dt, float out[3])
{
    if (a->following && (a->speaking || t >= a->follow_until)) {
        a->following = 0;
        park_head(a, t);
        if (!a->speaking) a->next_move = t + rr(a, MF_HEAD_REST_MIN_MS, MF_HEAD_REST_MAX_MS);
    }
    if (a->speaking) {
        update_speech_gestures(a, t, dt);
    } else if (a->following) {
        float k = per_frame(FOLLOW_HEAD_EASE, dt);
        a->head_x += (-a->follow_y * MF_HEAD_AROUND_X_DEG - a->head_x) * k;
        a->head_y += (a->follow_x * MF_HEAD_AROUND_Y_DEG - a->head_y) * k;
        a->head_z += (0 - a->head_z) * per_frame(SPEECH_DRIFT_PER_FRAME, dt);
        park_head(a, t);
        a->next_move = 1e30f;
    } else {
        if (t >= a->next_move && !a->correction) {
            a->head_sx = a->head_x;
            a->head_sy = a->head_y;
            if (rnd(a) < HEAD_CAMERA_CHANCE) {
                a->head_tx = rr(a, -MF_HEAD_CAMERA_X_DEG, MF_HEAD_CAMERA_X_DEG);
                a->head_ty = rr(a, -MF_HEAD_CAMERA_Y_DEG, MF_HEAD_CAMERA_Y_DEG);
            } else {
                a->head_tx = rr(a, -MF_HEAD_AROUND_X_DEG, MF_HEAD_AROUND_X_DEG);
                a->head_ty = rr(a, -MF_HEAD_AROUND_Y_DEG, MF_HEAD_AROUND_Y_DEG);
            }
            a->move_start = t;
            a->dur_x = rr(a, MF_HEAD_MOVE_MIN_MS, MF_HEAD_MOVE_MAX_MS);
            a->dur_y = a->dur_x * rr(a, MF_HEAD_MOVE_Y_RATIO_MIN, MF_HEAD_MOVE_Y_RATIO_MAX);
            a->arc_x = rr(a, -MF_HEAD_ARC_X_DEG, MF_HEAD_ARC_X_DEG);
            a->arc_y = rr(a, -MF_HEAD_ARC_Y_DEG, MF_HEAD_ARC_Y_DEG);
            a->next_move = t + (a->dur_x > a->dur_y ? a->dur_x : a->dur_y) + rr(a, MF_HEAD_REST_MIN_MS, MF_HEAD_REST_MAX_MS);
            a->correction = 0;
        }
        float el = t - a->move_start;
        float px = a->dur_x > 0 ? (el / a->dur_x < 1 ? el / a->dur_x : 1) : 1;
        float py = a->dur_y > 0 ? (el / a->dur_y < 1 ? el / a->dur_y : 1) : 1;
        float bx = a->head_sx + (a->head_tx - a->head_sx) * ease_in_out(px);
        float by = a->head_sy + (a->head_ty - a->head_sy) * ease_in_out(py);
        float arc = sinf((px > py ? px : py) * MC_PI);
        a->head_x = bx + a->arc_x * arc;
        a->head_y = by + a->arc_y * arc;
        if (px >= 1 && py >= 1 && !a->correction && rnd(a) < per_frame(MF_HEAD_CORRECTION_CHANCE, dt)) {
            a->correction = 1;
            a->head_sx = a->head_x;
            a->head_sy = a->head_y;
            a->head_tx = clampf(a->head_tx + rr(a, -MF_HEAD_CORRECTION_X_DEG, MF_HEAD_CORRECTION_X_DEG), HEAD_CORR_LIMIT_X);
            a->head_ty = clampf(a->head_ty + rr(a, -MF_HEAD_CORRECTION_Y_DEG, MF_HEAD_CORRECTION_Y_DEG), HEAD_CORR_LIMIT_Y);
            a->move_start = t;
            a->dur_x = rr(a, MF_HEAD_CORRECTION_MIN_MS, MF_HEAD_CORRECTION_MAX_MS);
            a->dur_y = a->dur_x * rr(a, MF_HEAD_CORRECTION_Y_RATIO_MIN, MF_HEAD_CORRECTION_Y_RATIO_MAX);
            a->arc_x = rr(a, -MF_HEAD_CORRECTION_ARC_DEG, MF_HEAD_CORRECTION_ARC_DEG);
            a->arc_y = rr(a, -MF_HEAD_CORRECTION_ARC_DEG, MF_HEAD_CORRECTION_ARC_DEG);
        }
        if (a->correction && px >= 1 && py >= 1) a->correction = 0;
        a->head_z += (0 - a->head_z) * per_frame(SPEECH_DRIFT_PER_FRAME, dt);
    }
    a->head_x = clampf(a->head_x, HEAD_ENV_X);
    a->head_y = clampf(a->head_y, HEAD_ENV_Y);
    a->head_z = clampf(a->head_z, HEAD_ENV_Z);

    /* micro-drift */
    float step = DRIFT_STEP_PER_FRAME * (dt / FRAME_MS);
    a->drift[0] += step * MF_DRIFT_FREQ_X;
    a->drift[1] += step * MF_DRIFT_FREQ_Y;
    a->drift[2] += step * MF_DRIFT_FREQ_X2;
    a->drift[3] += step * MF_DRIFT_FREQ_Y2;
    float mx = a->quiet ? 0 : sinf(a->drift[0]) * MF_DRIFT_AMP_X_DEG + sinf(a->drift[2] * MF_DRIFT_HARMONIC_X2) * MF_DRIFT_AMP_X2_DEG;
    float my = a->quiet ? 0 : sinf(a->drift[1]) * MF_DRIFT_AMP_Y_DEG + sinf(a->drift[3] * MF_DRIFT_HARMONIC_Y2) * MF_DRIFT_AMP_Y2_DEG;
    out[0] = a->head_x + mx;
    out[1] = a->head_y + my;
    out[2] = a->head_z;
}

static void look_at_camera(mind_cubo_anim_t *a, float pause)
{
    a->head_sx = a->head_x;
    a->head_sy = a->head_y;
    a->head_tx = rr(a, -MF_LOOK_TARGET_X_DEG, MF_LOOK_TARGET_X_DEG);
    a->head_ty = rr(a, -MF_LOOK_TARGET_Y_DEG, MF_LOOK_TARGET_Y_DEG);
    a->move_start = a->clock;
    a->dur_x = rr(a, MF_LOOK_MOVE_MIN_MS, MF_LOOK_MOVE_MAX_MS);
    a->dur_y = a->dur_x * rr(a, MF_LOOK_Y_RATIO_MIN, MF_LOOK_Y_RATIO_MAX);
    a->arc_x = rr(a, -MF_LOOK_ARC_DEG, MF_LOOK_ARC_DEG);
    a->arc_y = rr(a, -MF_LOOK_ARC_DEG, MF_LOOK_ARC_DEG);
    a->correction = 0;
    a->next_move = a->clock + (a->dur_x > a->dur_y ? a->dur_x : a->dur_y) + pause;
}

static void set_speaking(mind_cubo_anim_t *a, bool on)
{
    if ((int)on == a->speaking) return;
    a->speaking = on;
    float now = a->clock;
    a->head_sx = a->head_x;
    a->head_sy = a->head_y;
    a->move_start = now;
    a->correction = 0;
    a->nqueue = 0;
    a->has_gesture = 0;
    if (on) {
        a->speech_base_x = rr(a, -MF_SPEECH_BASE_X_DEG, MF_SPEECH_BASE_X_DEG);
        a->speech_base_y = rr(a, -MF_SPEECH_BASE_Y_DEG, MF_SPEECH_BASE_Y_DEG);
        a->words_since = 0;
        a->last_punct = 0;
        a->head_tx = a->speech_base_x;
        a->head_ty = a->speech_base_y;
        a->dur_x = rr(a, MF_SPEECH_MOVE_MIN_MS, MF_SPEECH_MOVE_MAX_MS);
        a->dur_y = a->dur_x * rr(a, MF_SPEECH_Y_RATIO_MIN, MF_SPEECH_Y_RATIO_MAX);
        a->arc_x = a->arc_y = 0;
        a->next_move = 1e30f;
    } else {
        a->head_tx = rr(a, -MF_LOOK_TARGET_X_DEG, MF_LOOK_TARGET_X_DEG);
        a->head_ty = rr(a, -MF_LOOK_TARGET_Y_DEG, MF_LOOK_TARGET_Y_DEG);
        a->dur_x = rr(a, MF_LOOK_MOVE_MIN_MS, MF_LOOK_MOVE_MAX_MS);
        a->dur_y = a->dur_x * rr(a, MF_LOOK_Y_RATIO_MIN, MF_LOOK_Y_RATIO_MAX);
        a->arc_x = rr(a, -MF_LOOK_ARC_DEG, MF_LOOK_ARC_DEG);
        a->arc_y = rr(a, -MF_LOOK_ARC_DEG, MF_LOOK_ARC_DEG);
        a->next_move = now + (a->dur_x > a->dur_y ? a->dur_x : a->dur_y) + rr(a, MF_SPEECH_RESUME_MIN_MS, MF_SPEECH_RESUME_MAX_MS);
    }
}

static void set_knocked(mind_cubo_anim_t *a, bool on)
{
    a->knocked = on;
    if (on) {
        a->following = 0;
        a->speaking = 0;
        a->nqueue = 0;
        a->has_gesture = 0;
        a->blink_phase = 0;
        a->eye_scale = 1;
        a->next_blink = 1e30f;
        a->eye_x = a->eye_y = a->eye_tx = a->eye_ty = 0;
        a->head_x = a->head_y = a->head_z = 0;
        a->head_tx = a->head_ty = 0;
        a->next_move = 1e30f;
        a->correction = 0;
    } else {
        float t = a->clock;
        schedule_blink(a);
        a->next_saccade = t + rr(a, MF_RECOVER_SACCADE_MIN_MS, MF_RECOVER_SACCADE_MAX_MS);
        a->next_move = t + rr(a, MF_RECOVER_HEAD_MIN_MS, MF_RECOVER_HEAD_MAX_MS);
    }
}

/* ── Speech gestures (speechGestures.ts) ──────────────────────────────────────────────────── */

/* MF_EMPHASIS_ES: only the Spanish words, as before (the library also has the English ones,
 * MF_EMPHASIS_EN; adding them would change which words move the head). */
#define MC_EMPHASIS_WORD(word) word,
static const char *const EMPHASIS[] = {MF_EMPHASIS_ES(MC_EMPHASIS_WORD)};
#undef MC_EMPHASIS_WORD

/* The word without punctuation and quotes, lower-cased (ASCII and Latin-1 capitals). */
static void clean_word(const char *w, char *out, size_t cap)
{
    size_t n = 0;
    uint32_t cp;
    int len;
    while ((len = mc_utf8_next(w, &cp)) > 0) {
        w += len;
        if (cp == 0xA1 || cp == 0xBF || cp == '?' || cp == '!' || cp == '.' || cp == ',' || cp == ';' || cp == ':'
            || cp == '"' || cp == '\'' || cp == 0xAB || cp == 0xBB || cp == 0x201C || cp == 0x201D || cp == '('
            || cp == ')' || cp == ' ')
            continue;
        if (cp >= 'A' && cp <= 'Z') cp += 32;
        if (cp >= 0xC0 && cp <= 0xDE && cp != 0xD7) cp += 32;
        if (cp < 0x80) { if (n + 1 < cap) out[n++] = (char)cp; }
        else if (cp < 0x800) {
            if (n + 2 < cap) { out[n++] = (char)(0xC0 | (cp >> 6)); out[n++] = (char)(0x80 | (cp & 0x3F)); }
        } else if (n + 3 < cap) {
            out[n++] = (char)(0xE0 | (cp >> 12)); out[n++] = (char)(0x80 | ((cp >> 6) & 0x3F)); out[n++] = (char)(0x80 | (cp & 0x3F));
        }
    }
    out[n] = 0;
}

static char last_char(const char *text)
{
    size_t n = strlen(text);
    while (n > 0 && (text[n - 1] == ' ' || text[n - 1] == '\t' || text[n - 1] == '\n')) n--;
    return n ? text[n - 1] : 0;
}

static bool decide_gesture(mind_cubo_anim_t *a, const char *word)
{
    char lower[64];
    clean_word(word, lower, sizeof lower);
    if (a->last_punct == '?') return true;
    for (size_t i = 0; i < sizeof EMPHASIS / sizeof EMPHASIS[0]; i++)
        if (!strcmp(lower, EMPHASIS[i])) return true;
    if ((a->last_punct == ',' || a->last_punct == '.') && rnd(a) < MF_GESTURE_AFTER_PAUSE_CHANCE) { a->last_punct = 0; return true; }
    if (a->words_since >= MF_GESTURE_RANDOM_FROM_WORDS && rnd(a) < MF_GESTURE_RANDOM_CHANCE) return true;
    if (a->words_since >= MF_GESTURE_FORCED_AT_WORDS) return true;
    return false;
}

static void generate_gesture(mind_cubo_anim_t *a, const char *full, mind_cubo_gesture_t *g)
{
    char lc = last_char(full);
    if (lc == '.' || lc == '?' || lc == '!') a->tilt *= -1;
#define GESTURE(K) ox = rr(a, MF_GESTURE_##K##_X_MIN_DEG, MF_GESTURE_##K##_X_MAX_DEG); \
                   oy = rr(a, MF_GESTURE_##K##_Y_MIN_DEG, MF_GESTURE_##K##_Y_MAX_DEG); \
                   dur = rr(a, MF_GESTURE_##K##_MIN_MS, MF_GESTURE_##K##_MAX_MS)
    float ox, oy, oz = a->tilt * rr(a, MF_GESTURE_TILT_STRONG_MIN_DEG, MF_GESTURE_TILT_STRONG_MAX_DEG), dur;
    if (lc == '?') { GESTURE(QUESTION); }
    else if (lc == '!') { GESTURE(EXCLAIM); }
    else if (lc == ',' || lc == ';') { GESTURE(PAUSE); oz = a->tilt * rr(a, MF_GESTURE_TILT_PAUSE_MIN_DEG, MF_GESTURE_TILT_PAUSE_MAX_DEG); }
    else {
        if (rnd(a) < MF_GESTURE_NOD_CHANCE) { GESTURE(NOD); }
        else { GESTURE(SWAY); }
        oz = a->tilt * rr(a, MF_GESTURE_TILT_PLAIN_MIN_DEG, MF_GESTURE_TILT_PLAIN_MAX_DEG);
    }
#undef GESTURE
    memset(g, 0, sizeof *g);
    g->target_x = a->speech_base_x + ox;
    g->target_y = a->speech_base_y + oy;
    g->target_z = oz;
    g->duration = dur;
}

/* ── The mouth (mouth.ts) ─────────────────────────────────────────────────────────────────── */

/* Whether code point `c` is one of the UTF-8 string's (the header's letter sets). */
static bool cp_in(uint32_t c, const char *set)
{
    uint32_t s;
    int len;
    while ((len = mc_utf8_next(set, &s)) > 0) {
        if (s == c) return true;
        set += len;
    }
    return false;
}

static uint32_t lower_cp(uint32_t c)
{
    if (c >= 'A' && c <= 'Z') return c + 32;
    if (c >= 0xC0 && c <= 0xDE && c != 0xD7) return c + 32;
    return c;
}

static float opening_of(mind_cubo_anim_t *a, uint32_t ch)
{
    uint32_t c = lower_cp(ch);
    if (cp_in(c, MF_MOUTH_LETTERS_A)) return MF_MOUTH_OPEN_A;
    if (cp_in(c, MF_MOUTH_LETTERS_E)) return MF_MOUTH_OPEN_E;
    if (cp_in(c, MF_MOUTH_LETTERS_O)) return MF_MOUTH_OPEN_O;
    if (cp_in(c, MF_MOUTH_LETTERS_I)) return MF_MOUTH_OPEN_I;
    if (cp_in(c, MF_MOUTH_LETTERS_U)) return MF_MOUTH_OPEN_U;
    if (cp_in(c, MF_MOUTH_LETTERS_LABIAL)) return MF_MOUTH_OPEN_LABIAL;
    if (cp_in(c, MF_MOUTH_LETTERS_DENTAL)) return MF_MOUTH_OPEN_DENTAL;
    if (cp_in(c, MF_MOUTH_PAUSES)) return MF_MOUTH_OPEN_PAUSE;
    return rr(a, MF_MOUTH_DEFAULT_MIN, MF_MOUTH_DEFAULT_MAX);
}

static float char_ms(uint32_t ch)
{
    uint32_t c = lower_cp(ch);
    if (cp_in(c, MF_MOUTH_VOWELS)) return MF_MOUTH_VOWEL_MS;
    if (cp_in(c, MF_MOUTH_PAUSES)) return MF_MOUTH_PAUSE_MS;
    return MF_MOUTH_CONSONANT_MS;
}

static void mouth_rest(mind_cubo_anim_t *a)
{
    a->mouth_active = 0;
    a->mouth_target = 1;
    a->mouth_scale = 1;
    a->seq_len = a->seq_pos = 0;
}

static void babble_word(mind_cubo_anim_t *a)
{
    static const char C[] = MF_BABBLE_CONSONANTS, V[] = MF_BABBLE_VOWELS;
    int syl = 1 + (int)(rnd(a) * MF_BABBLE_MAX_SYLLABLES);
    a->seq_len = a->seq_pos = 0;
    for (int i = 0; i < syl && a->seq_len + 2 < MIND_CUBO_WORD_BYTES; i++) {
        a->seq[a->seq_len++] = (uint32_t)C[(int)(rnd(a) * (int)(sizeof C - 1))];
        a->seq[a->seq_len++] = (uint32_t)V[(int)(rnd(a) * (int)(sizeof V - 1))];
    }
    float end = rnd(a);
    if (end < MF_BABBLE_STOP_CHANCE) { a->seq[a->seq_len++] = '.'; a->seq[a->seq_len++] = ' '; }
    else if (end < MF_BABBLE_STOP_CHANCE + MF_BABBLE_COMMA_CHANCE) { a->seq[a->seq_len++] = ','; a->seq[a->seq_len++] = ' '; }
    else a->seq[a->seq_len++] = ' ';
}

static void next_char(mind_cubo_anim_t *a)
{
    if (a->seq_pos >= a->seq_len && a->babbling) babble_word(a);
    if (a->seq_pos >= a->seq_len) return;
    uint32_t c = a->seq[a->seq_pos++];
    a->mouth_target = opening_of(a, c);
    a->char_end += char_ms(c);
}

/* The word's last whitespace-separated word, as code points. */
static void play_word(mind_cubo_anim_t *a, const char *text)
{
    const char *start = text, *p = text;
    while (*p) {
        if ((*p == ' ' || *p == '\t' || *p == '\n') && p[1] && p[1] != ' ' && p[1] != '\t' && p[1] != '\n') start = p + 1;
        p++;
    }
    a->seq_len = a->seq_pos = 0;
    uint32_t cp;
    int len;
    while ((len = mc_utf8_next(start, &cp)) > 0 && a->seq_len < MIND_CUBO_WORD_BYTES) {
        start += len;
        if (cp == ' ' || cp == '\t' || cp == '\n') break;
        a->seq[a->seq_len++] = cp;
    }
    a->char_end = a->clock;
    next_char(a);
}

static float mouth_tick(mind_cubo_anim_t *a, float dt)
{
    if (!a->mouth_active) return 1;
    if (!a->level_mode)
        while ((a->seq_pos < a->seq_len || a->babbling) && a->clock >= a->char_end) {
            int before = a->seq_pos;
            next_char(a);
            if (a->seq_pos == before && !a->babbling) break;
        }
    a->mouth_scale += (a->mouth_target - a->mouth_scale) * per_frame(MOUTH_SMOOTHING, dt);
    if (a->quiet && fabsf(a->mouth_target - a->mouth_scale) < 1e-4f) a->mouth_scale = a->mouth_target;
    return a->mouth_scale;
}

/* ── The roll (cubeRoll.ts) ───────────────────────────────────────────────────────────────── */

/* The palette's colour of a state: 0..5 the bodies, 6..11 the accents (0-255). */
static void palette_rgb(const mind_cubo_anim_t *a, int i, float rgb[3])
{
    for (int c = 0; c < 3; c++) rgb[c] = (float)a->palette[i][c];
}

/* snapToRest: a landed roll made exactly a rest pose of its body, rest · round(restᵀ·M) (the cube's:
 * snapCornerOn). */
static void snap_to_rest(const mind_cubo_anim_t *a, float m[3][3])
{
    float rest[3][3], rt[3][3], q[3][3], out[3][3];
    mc_avatar_rest(a->avatar, rest);
    for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) rt[i][j] = rest[j][i];
    mind_cubo_mat_mul(rt, m, q);
    for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) q[i][j] = roundf(q[i][j]) + 0.0f;
    mind_cubo_mat_mul(rest, q, out);
    memcpy(m, out, sizeof out);
}

/* What the running turn is (cubeRoll.ts Turn.kind): a roll about the body's own axis (the cube and
 * cojín), a spin once round about a world axis, or a hop (no turn: its angle is 0). */
enum { TURN_ROLL, TURN_SPIN, TURN_HOP };
static int turn_kind(const mind_cubo_anim_t *a)
{
    if (mc_avatar_shape(a->avatar)->rolls) return TURN_ROLL;
    return a->turn_angle == 0 ? TURN_HOP : TURN_SPIN;
}

static void set_glyph_now(mind_cubo_anim_t *a, const char *g)
{
    strncpy(a->glyph_now, g, MIND_CUBO_GLYPH_BYTES - 1);
    a->glyph_now[MIND_CUBO_GLYPH_BYTES - 1] = 0;
}

static float turn_progress(const mind_cubo_anim_t *a)
{
    float p = (a->clock - a->turn_start) / a->turn_ms;
    return p < 1 ? p : 1;
}

/* The turn's stretch minus 1 at progress p - HAT_LAG (hatLagProgress): the head accessory's lagging jiggle. */
static float lagged_hat_m1(const mind_cubo_anim_t *a, float p)
{
    const int kind = turn_kind(a);
    const float ql = p - MF_ACCESSORY_HAT_LAG > 0 ? p - MF_ACCESSORY_HAT_LAG : 0;
    float h = mind_cubo_turn_stretch(&a->turn_var, ql);
    if (kind != TURN_ROLL) {
        const float extra = kind == TURN_SPIN ? mc_spin_turn_bulge(ql) : mc_hop_squash(ql);
        h = h + extra + h * extra;
    }
    return h;
}

static void land(mind_cubo_anim_t *a)
{
    /* the lag the head accessory had when the turn landed (or was cut short), eased out from here */
    const float p = turn_progress(a);
    a->hat_left = lagged_hat_m1(a, p);
    a->hat_left_at = a->turn_start + a->turn_ms * p;
    a->hat_left_ms = a->turn_ms;
    if (turn_kind(a) == TURN_ROLL) {
        float r[3][3], m[3][3];
        mind_cubo_rot_axis(a->turn_axis, a->turn_angle, r);
        mind_cubo_mat_mul(a->base, r, m);
        snap_to_rest(a, m);
        memcpy(a->base, m, sizeof m);
    } /* a spin or a hop lands exactly where it started */
    if (a->turn_has_face && !a->turn_swapped) set_glyph_now(a, a->turn_face);
    if (a->turn_wakes) a->woke = 1;
    memcpy(a->colour, a->turn_to, sizeof a->colour);
    a->turning = 0;
}

/* The heading: the glyph the face shows once the running turn lands. */
static const char *heading(const mind_cubo_anim_t *a)
{
    return a->turning && a->turn_has_face && !a->turn_swapped ? a->turn_face : a->glyph_now;
}

static void roll(mind_cubo_anim_t *a, const float *to, const char *face, float ms, bool wakes)
{
    if (a->turning && !to && face && !a->turn_swapped && turn_progress(a) < MF_ROLL_FACE_SWAP_AT) {
        if (!a->turn_has_face) a->turn_face_from = turn_progress(a);
        a->turn_has_face = 1;
        strncpy(a->turn_face, face, MIND_CUBO_GLYPH_BYTES - 1);
        a->turn_face[MIND_CUBO_GLYPH_BYTES - 1] = 0;
        return;
    }
    /* an interrupted turn lands here in one frame: on top of the orientation snap, its jiggle and wobble
     * end at once too (as in the library) */
    if (a->turning) land(a);
    const mc_avatar_shape_t *sh = mc_avatar_shape(a->avatar);
    float u[MIND_CUBO_TURN_DRAWS];
    if (sh->rolls) {
        float quarter = rnd(a) < MF_ROLL_NEGATIVE_CHANCE ? -1.0f : 1.0f;
        int axis = (int)(rnd(a) * 3);
        if (axis > 2) axis = 2;
        bool half = rnd(a) < MF_ROLL_HALF_CHANCE;
        /* motion v2: the turn's wobble, jiggle and length, from the next draws in the library's order */
        for (int i = 0; i < MIND_CUBO_TURN_DRAWS; i++) u[i] = rnd(a);
        mind_cubo_turn_variation(u, &a->turn_var);
        a->turn_ms = ms * a->turn_var.length;
        a->turn_axis[0] = axis == 0; a->turn_axis[1] = axis == 1; a->turn_axis[2] = axis == 2;
        a->turn_angle = quarter * (half ? MC_PI : MC_PI / 2);
    } else {
        /* An avatar shape that spins: a state change goes once round about one of its axes, jittered
         * (norm(axis + 0.6 j)), a face change alone hops. Its draws, always these four first: the
         * direction, the axis, the jitter's two (SPIN_TURN_DRAWS), then the variation's nine. */
        const bool hop = !to && face;
        const float direction = rnd(a) < MF_ROLL_NEGATIVE_CHANCE ? -1.0f : 1.0f;
        int k = (int)(rnd(a) * (float)sh->naxes);
        if (k > sh->naxes - 1) k = sh->naxes - 1;
        const float ju = rnd(a), jv = rnd(a);
        float j[3];
        mc_sphere_direction(ju, jv, j);
        float x[3], n2 = 0;
        for (int c = 0; c < 3; c++) { x[c] = sh->axes[k][c] + MF_SPIN_TURN_JITTER * j[c]; n2 += x[c] * x[c]; }
        const float inv = 1 / sqrtf(n2); /* >= 1 - 0.6: never degenerate */
        for (int c = 0; c < 3; c++) a->turn_axis[c] = x[c] * inv;
        for (int i = 0; i < MIND_CUBO_TURN_DRAWS; i++) u[i] = rnd(a);
        mc_turn_variation(u, hop, &a->turn_var);
        a->turn_ms = ms * a->turn_var.length;
        if (!hop && a->turn_ms < MF_SPIN_TURN_MIN_MS) a->turn_ms = MF_SPIN_TURN_MIN_MS;
        a->turn_angle = hop ? 0.0f : direction * 2 * MC_PI;
    }
    a->turning = 1;
    a->turn_start = a->clock;
    memcpy(a->turn_from, a->colour, sizeof a->colour);
    memcpy(a->turn_to, to ? to : a->colour, sizeof a->colour);
    a->turn_has_face = face != NULL;
    if (face) { strncpy(a->turn_face, face, MIND_CUBO_GLYPH_BYTES - 1); a->turn_face[MIND_CUBO_GLYPH_BYTES - 1] = 0; }
    a->turn_swapped = 0;
    a->turn_face_from = 0;
    a->turn_wakes = wakes;
}

typedef struct {
    float orient[3][3], stretch, face_turn[4], motion, colour[3], face_opacity, ride[3][3], track_at;
    float hat; /* the turn's stretch HAT_LAG earlier (the head accessory's lagging jiggle), minus 1 */
    int8_t track;
    bool woke;
} roll_frame_t;

static const float IDENTITY3[3][3] = {{1, 0, 0}, {0, 1, 0}, {0, 0, 1}};

static void roll_step(mind_cubo_anim_t *a, roll_frame_t *f)
{
    mind_cubo_state_t st = a->target_state;
    if (st != a->roll_state) {
        if (a->roll_state == MIND_CUBO_SPEAKING && st != MIND_CUBO_SPEAKING && !a->leaving) {
            a->leaving = 1;
            a->leaving_at = a->clock;
        }
        if (a->roll_state != MIND_CUBO_SPEAKING || st == MIND_CUBO_ERROR || a->clock - a->leaving_at >= STATE_DWELL_MS) {
            a->leaving = 0;
            bool wakes = a->roll_state == MIND_CUBO_SLEEPING && st != MIND_CUBO_SLEEPING && st != MIND_CUBO_ERROR;
            const uint8_t from = (uint8_t)a->roll_state;
            a->roll_state = st;
            float to[3];
            palette_rgb(a, st, to);
            roll(a, to, strcmp(a->target_glyph, heading(a)) ? a->target_glyph : NULL, ROLL_STATE_MS, wakes);
            a->turn_from_state = from;
        }
    } else {
        a->leaving = 0;
    }
    if (strcmp(a->target_glyph, heading(a))) {
        roll(a, NULL, a->target_glyph, a->roll_state == MIND_CUBO_SPEAKING ? ROLL_EMOTION_FAST_MS : ROLL_EMOTION_MS, false);
        a->turn_from_state = (uint8_t)a->roll_state; /* a face's own turn keeps the colour (any turn before it landed) */
    }

    memcpy(f->orient, a->base, sizeof f->orient);
    f->stretch = 0;
    f->hat = 0;
    memset(f->face_turn, 0, sizeof f->face_turn);
    f->motion = 0;
    memcpy(f->colour, a->colour, sizeof f->colour);
    f->face_opacity = 1;
    memcpy(f->ride, IDENTITY3, sizeof f->ride);
    f->track = -1;
    f->track_at = 0;
    if (a->turning) {
        float p = turn_progress(a), e = mind_cubo_roll_ease(p);
        const int kind = turn_kind(a);
        /* a roll on the right (the body's own axis), a spin on the left of the orientation (a world
         * axis), a hop not at all */
        if (kind == TURN_HOP) {
            memcpy(f->orient, a->base, sizeof f->orient);
        } else {
            float r[3][3];
            mind_cubo_rot_axis(a->turn_axis, a->turn_angle * e, r);
            if (kind == TURN_ROLL) mind_cubo_mat_mul(a->base, r, f->orient);
            else mind_cubo_mat_mul(r, a->base, f->orient);
        }
        /* the wobble on the left (world space), zero at both ends; the face rides 0.6 of it */
        const float wob = mind_cubo_turn_wobble(&a->turn_var, p);
        /* what the body accessories ride (accessoryRide): the wobble, times a spin's turn, or the tip of
         * a roll with its place on the body's tracks */
        float wm[3][3];
        mind_cubo_rot_axis(a->turn_var.axis, wob, wm);
        if (kind == TURN_ROLL) {
            float rest[3][3], tip[3][3];
            int j;
            mc_avatar_rest(a->avatar, rest);
            mc_acc_track_phase(rest, a->base, a->turn_axis, a->turn_angle, e, p, &j, &f->track_at, tip);
            f->track = (int8_t)j;
            mind_cubo_mat_mul(wm, tip, f->ride);
        } else if (kind == TURN_SPIN) {
            float r[3][3];
            mind_cubo_rot_axis(a->turn_axis, a->turn_angle * e, r);
            mind_cubo_mat_mul(wm, r, f->ride);
        } else {
            memcpy(f->ride, wm, sizeof f->ride);
        }
        if (wob != 0) {
            float rolled[3][3];
            memcpy(rolled, f->orient, sizeof rolled);
            mind_cubo_mat_mul(wm, rolled, f->orient);
            memcpy(f->face_turn, a->turn_var.axis, 3 * sizeof(float));
            f->face_turn[3] = MF_FACE_WOBBLE_SHARE * wob;
        }
        f->stretch = mind_cubo_turn_stretch(&a->turn_var, p);
        if (kind != TURN_ROLL) { /* the swell or the squash, times the jiggle (height scales) */
            const float extra = kind == TURN_SPIN ? mc_spin_turn_bulge(p) : mc_hop_squash(p);
            f->stretch = f->stretch + extra + f->stretch * extra;
        }
        f->hat = lagged_hat_m1(a, p); /* the head accessory's lagging jiggle */
        f->motion = kind == TURN_HOP ? mc_hop_motion(p) : mind_cubo_roll_motion(p, a->turn_angle, a->turn_ms);
        for (int i = 0; i < 3; i++) f->colour[i] = a->turn_from[i] + (a->turn_to[i] - a->turn_from[i]) * e;
        if (a->turn_has_face && !a->turn_swapped && p >= MF_ROLL_FACE_SWAP_AT) { set_glyph_now(a, a->turn_face); a->turn_swapped = 1; }
        if (a->turn_has_face) {
            float w = a->turn_face_from <= 0 || p >= MF_ROLL_FACE_SWAP_AT ? 1
                    : mc_clamp01((p - a->turn_face_from) / (MF_ROLL_FACE_SWAP_AT - a->turn_face_from));
            f->face_opacity = 1 - MF_ROLL_FACE_DIP * sinf(p * MC_PI) * w;
        }
        if (p >= 1) {
            land(a);
            memcpy(f->ride, IDENTITY3, sizeof f->ride);
            f->track = -1;
            f->track_at = 0;
            memcpy(f->orient, a->base, sizeof f->orient);
            f->stretch = 0;
            f->hat = 0;
            memset(f->face_turn, 0, sizeof f->face_turn);
            memcpy(f->colour, a->colour, sizeof f->colour);
            f->face_opacity = 1;
        }
    }
    /* what a landed turn left of the hat's lag, on top of the running turn's (hatLagLeft) */
    const float left = mc_acc_hat_lag_left_m1(a->hat_left, a->clock - a->hat_left_at, a->hat_left_ms);
    if (left == 0) a->hat_left_ms = 0;
    else f->hat = f->hat + left + f->hat * left;
    f->woke = a->woke;
    a->woke = 0;
}

/* ── faceLoop.ts: what a state change does to the motion ──────────────────────────────────── */

static void transition(mind_cubo_anim_t *a, mind_cubo_state_t next)
{
    mind_cubo_state_t from = a->face_state;
    a->face_state = next;
    if (from == MIND_CUBO_SPEAKING && next != MIND_CUBO_SPEAKING) {
        set_speaking(a, false);
        if (!a->level_mode) mouth_rest(a);
    }
    if (next == MIND_CUBO_ERROR && from != MIND_CUBO_ERROR) { set_knocked(a, true); mouth_rest(a); a->level_mode = 0; }
    if (from == MIND_CUBO_ERROR && next != MIND_CUBO_ERROR) set_knocked(a, false);
    if (from != MIND_CUBO_ERROR && next != MIND_CUBO_ERROR) {
        if (a->blink_phase == 0) a->next_blink = 0; /* triggerBlink */
        if (next == MIND_CUBO_IDLE || next == MIND_CUBO_LISTENING) look_at_camera(a, LOOK_HOLD_MS);
    }
    if (next == MIND_CUBO_SPEAKING) set_speaking(a, true);
}

/* ── Public ───────────────────────────────────────────────────────────────────────────────── */

void mind_cubo_anim_init(mind_cubo_anim_t *a, mind_cubo_state_t state, uint32_t seed)
{
    memset(a, 0, sizeof *a);
    a->rng = seed;
    a->amplitude = 1;
    for (int i = 0; i < 4; i++) a->drift[i] = rnd(a) * 2 * MC_PI;
    /* start(): from the rest pose */
    a->eye_scale = 1;
    a->saccade_speed = SACCADE_SPEED_INITIAL;
    a->tilt = 1;
    a->breath_rate = 1;
    schedule_blink(a);
    a->next_saccade = rr(a, MF_START_SACCADE_MIN_MS, MF_START_SACCADE_MAX_MS);
    a->next_move = rr(a, MF_START_HEAD_MIN_MS, MF_START_HEAD_MAX_MS);
    a->mouth_target = a->mouth_scale = 1;
    a->face_state = a->shown_state = state;
    mind_cubo_anim_set_palette(a, NULL, NULL);
    mc_avatar_rest(0, a->base);
    a->roll_state = a->target_state = state;
    a->turn_from_state = (uint8_t)state;
    palette_rgb(a, state, a->colour);
    set_glyph_now(a, mind_cubo_state_glyph(state));
    strcpy(a->target_glyph, a->glyph_now);
    if (state == MIND_CUBO_ERROR) set_knocked(a, true);
    if (state == MIND_CUBO_SPEAKING) set_speaking(a, true);
    if (state == MIND_CUBO_SLEEPING) { a->sleep_head = a->sleep_eyes = 1; }
    mind_cubo_scene_rest(&a->scene, state);
    mind_cubo_glyph_set(&a->glyph, a->glyph_now);
    strcpy(a->mounted, a->glyph_now);
}

/* ── The avatar ───────────────────────────────────────────────────────────────────────────── */

#define MC_DEFAULT_ROW(state, body, accent) {body, accent},
static const uint32_t DEFAULT_PALETTE[MIND_CUBO_STATE_COUNT][2] = {MF_AVATAR_DEFAULT_PALETTE(MC_DEFAULT_ROW)};
#undef MC_DEFAULT_ROW

void mc_anim_set_avatar(struct mind_cubo_anim *a, int shape)
{
    if (shape < 0 || shape >= MF_AVATAR_SHAPE_COUNT) shape = 0; /* a newer server's shape: the cube */
    if (a->turning) { /* where the turn was going: its colour and its face, not its orientation */
        if (a->turn_has_face && !a->turn_swapped) set_glyph_now(a, a->turn_face);
        if (a->turn_wakes) a->woke = 1;
        memcpy(a->colour, a->turn_to, sizeof a->colour);
        a->turning = 0;
    }
    a->avatar = (uint8_t)shape;
    mc_avatar_rest(shape, a->base);
    mc_acc_sway_reset(a->sway_spring, &a->sway_n); /* another body: its hat's anchor starts over */
}

void mind_cubo_anim_set_palette(mind_cubo_anim_t *a, const uint32_t body[MIND_CUBO_STATE_COUNT],
                                const uint32_t accent[MIND_CUBO_STATE_COUNT])
{
    for (int st = 0; st < MIND_CUBO_STATE_COUNT; st++) {
        const uint32_t c[2] = {body ? body[st] : DEFAULT_PALETTE[st][0], accent ? accent[st] : DEFAULT_PALETTE[st][1]};
        for (int k = 0; k < 2; k++) {
            a->palette[k * MIND_CUBO_STATE_COUNT + st][0] = (uint8_t)(c[k] >> 16);
            a->palette[k * MIND_CUBO_STATE_COUNT + st][1] = (uint8_t)(c[k] >> 8);
            a->palette[k * MIND_CUBO_STATE_COUNT + st][2] = (uint8_t)c[k];
        }
    }
    /* the body shows its state's new colour at once; a running turn goes to it */
    palette_rgb(a, a->roll_state, a->turning ? a->turn_to : a->colour);
}

void mind_cubo_anim_accent(const mind_cubo_anim_t *a, float rgb[3])
{
    float to[3];
    palette_rgb(a, MIND_CUBO_STATE_COUNT + a->roll_state, to);
    if (!a->turning || a->turn_from_state == (uint8_t)a->roll_state) { memcpy(rgb, to, sizeof to); return; }
    float from[3];
    palette_rgb(a, MIND_CUBO_STATE_COUNT + a->turn_from_state, from);
    const float e = mind_cubo_roll_ease(turn_progress(a));
    for (int c = 0; c < 3; c++) rgb[c] = from[c] + (to[c] - from[c]) * e;
}

void mind_cubo_anim_set_state(mind_cubo_anim_t *a, mind_cubo_state_t state)
{
    if ((unsigned)state >= MIND_CUBO_STATE_COUNT) return;
    /* the state's face (faceMood.ts stateEmotion: noqueado, sueño, calma); the others keep it */
    if (state == MIND_CUBO_IDLE || state == MIND_CUBO_SLEEPING || state == MIND_CUBO_ERROR) {
        strncpy(a->target_glyph, mind_cubo_state_glyph(state), MIND_CUBO_GLYPH_BYTES - 1);
    }
    a->target_state = state;
    if (state == a->shown_state) return;
    a->shown_state = state;
    /* faceLoop onState: leaving speaking waits the dwell; back within it, nothing happened */
    if (a->face_state == MIND_CUBO_SPEAKING && state != MIND_CUBO_SPEAKING && state != MIND_CUBO_ERROR) {
        if (!a->pending) { a->pending = 1; a->pending_at = a->clock; }
        return;
    }
    if (a->pending) {
        a->pending = 0;
        if (state == a->face_state) return;
    }
    transition(a, state);
}

void mind_cubo_anim_set_glyph(mind_cubo_anim_t *a, const char *utf8)
{
    if (!utf8 || !*utf8) return;
    strncpy(a->target_glyph, utf8, MIND_CUBO_GLYPH_BYTES - 1);
    a->target_glyph[MIND_CUBO_GLYPH_BYTES - 1] = 0;
}

void mind_cubo_anim_set_level(mind_cubo_anim_t *a, float level)
{
    if (a->knocked) return;
    if (level < 0) {
        if (a->level_mode) { a->level_mode = 0; mouth_rest(a); }
        return;
    }
    a->level_mode = 1;
    a->babbling = 0;
    a->seq_len = a->seq_pos = 0;
    a->mouth_active = 1;
    a->mouth_target = 1 + (MC_MOUTH_MAX_OPEN - 1) * mc_clamp01(level);
}

void mind_cubo_anim_word(mind_cubo_anim_t *a, const char *word, const char *full_text)
{
    if (a->knocked || !a->speaking || !word || !full_text) return;
    a->words_since++;
    char lc = last_char(full_text);
    if (lc && strchr("?!.,;:", lc)) a->last_punct = lc;
    if (decide_gesture(a, word)) {
        if (a->nqueue >= MF_GESTURE_QUEUE_MAX) { a->queue[0] = a->queue[1]; a->nqueue = 1; }
        generate_gesture(a, full_text, &a->queue[a->nqueue++]);
        a->words_since = 0;
    }
}

void mind_cubo_anim_say(mind_cubo_anim_t *a, const char *word, const char *full_text)
{
    if (a->knocked) return;
    a->level_mode = 0;
    a->babbling = 0;
    if (!word) { mouth_rest(a); return; }
    a->mouth_active = 1;
    play_word(a, word);
    mind_cubo_anim_word(a, word, full_text);
}

void mind_cubo_anim_babble(mind_cubo_anim_t *a, bool on)
{
    if (a->knocked && on) return;
    if ((int)on == a->babbling) return;
    a->level_mode = 0;
    a->seq_len = a->seq_pos = 0;
    if (!on) { a->babbling = 0; mouth_rest(a); return; }
    a->mouth_active = 1;
    a->babbling = 1;
    a->char_end = a->clock;
    babble_word(a);
    next_char(a);
}

void mind_cubo_anim_look_at(mind_cubo_anim_t *a, float nx, float ny)
{
    if (a->knocked || a->speaking || !(nx == nx) || !(ny == ny)) return;
    a->following = 1;
    a->follow_x = clampf(nx, 1);
    a->follow_y = clampf(ny, 1);
    a->follow_until = a->clock + LOOK_FOLLOW_MS;
}

void mind_cubo_anim_blink(mind_cubo_anim_t *a)
{
    if (a->blink_phase == 0) a->next_blink = 0;
}

void mind_cubo_anim_set_quiet(mind_cubo_anim_t *a, bool on) { a->quiet = on; }

void mind_cubo_anim_set_sleep_look(mind_cubo_anim_t *a, float down) { a->sleep_look = clampf(down, 1) < 0 ? 0 : clampf(down, 1); }

void mind_cubo_anim_set_spin(mind_cubo_anim_t *a, bool on)
{
    /* CubeSpin.set: off, the turn in progress finishes (spin_step); off exactly at a whole turn, or
     * before it started, it is at rest already. On again before it stops, it goes on. */
    a->spinning = on;
    if (!on && a->spin_clock == 0) a->spin_drift[0] = a->spin_drift[1] = 0;
}

/* CubeSpin.step: the spin's turn at this frame, false at rest. Its clock is the ms into the current
 * turn (wrapped at whole turns: exact, and no precision lost over hours), the drift's are the ms of
 * spin wrapped at their own periods. Turned off, it stops on the frame that completes the turn. */
static bool spin_step(mind_cubo_anim_t *a, float dt, float sp[3][3], float *stretch)
{
    *stretch = 0;
    if (!a->spinning && a->spin_clock == 0) { memset(a->spin_face, 0, sizeof a->spin_face); return false; }
    float next = a->spin_clock + dt;
    if (next >= SPIN_PERIOD_MS) {
        if (!a->spinning) {
            a->spin_clock = 0;
            a->spin_drift[0] = a->spin_drift[1] = 0;
            memset(a->spin_face, 0, sizeof a->spin_face);
            return false;
        }
        next -= SPIN_PERIOD_MS;
    }
    a->spin_clock = next;
    a->spin_drift[0] += dt;
    if (a->spin_drift[0] >= MC_SPIN_DRIFT_X_WRAP) a->spin_drift[0] -= MC_SPIN_DRIFT_X_WRAP;
    a->spin_drift[1] += dt;
    if (a->spin_drift[1] >= MC_SPIN_DRIFT_Z_WRAP) a->spin_drift[1] -= MC_SPIN_DRIFT_Z_WRAP;
    const float phase = a->spin_clock / SPIN_PERIOD_MS;
    mc_spin_matrix(phase, a->spin_drift[0], a->spin_drift[1], sp);
    *stretch = mc_spin_stretch(phase);
    mind_cubo_face_spin(phase, a->spin_face);
    return true;
}

void mc_anim_body(mind_cubo_anim_t *a, float dt, mc_body_t *b)
{
    roll_frame_t fr;
    roll_step(a, &fr);
    float sp[3][3], spin_stretch;
    if (spin_step(a, dt, sp, &spin_stretch)) {
        mind_cubo_mat_mul(sp, fr.orient, b->orient);
        mind_cubo_mat_mul(sp, fr.ride, b->ride); /* the thinking spin on the left of the ride too */
        b->motion = fmaxf(fr.motion, fminf(MF_ANGULAR_MOTION_MAX, (360.0f / SPIN_PERIOD_MS) * MF_ANGULAR_MOTION_GAIN));
    } else {
        memcpy(b->orient, fr.orient, sizeof b->orient);
        memcpy(b->ride, fr.ride, sizeof b->ride);
        b->motion = fr.motion;
    }
    b->track = fr.track;
    b->track_at = fr.track_at;
    /* the jiggle times the spin's stretch, as height scales */
    b->stretch_m1 = fr.stretch + spin_stretch + fr.stretch * spin_stretch;
    b->hat_m1 = mc_acc_hat_stretch_m1(fr.hat, spin_stretch);
    memcpy(b->face_turn, fr.face_turn, sizeof b->face_turn);
    memcpy(b->face_spin, a->spin_face, sizeof b->face_spin);
    memcpy(b->colour, fr.colour, sizeof b->colour);
    b->face_opacity = fr.face_opacity;
    b->woke = fr.woke;
}

/* The face accessories (FaceAccessoryMotion): what the face wears, its colours, and its springs one
 * frame on towards the glyph on show; the face's turn kicks the monocle's cord. */
typedef char mc_acc_springs_fit[sizeof ((mind_cubo_anim_t *)0)->acc_spring / sizeof ((mind_cubo_anim_t *)0)->acc_spring[0]
                                == MC_ACCESSORY_SPRINGS ? 1 : -1];

static void dress(mind_cubo_anim_t *a, mind_cubo_scene_t *s, const mc_body_t *b, float dt, float mouth)
{
    mind_cubo_dress_t *d = &s->dress;
    memset(d, 0, sizeof *d);
    float rgb[3][3];
    /* the body accessories: their colours and the frame they ride (accessoryRide) */
    if (mind_cubo_anim_accessory_colours(a, MIND_CUBO_SLOT_HEAD, s->colour, d->head_rgb)) d->head = a->accessory[MIND_CUBO_SLOT_HEAD];
    if (mind_cubo_anim_accessory_colours(a, MIND_CUBO_SLOT_NECK, s->colour, d->neck_rgb)) d->neck = a->accessory[MIND_CUBO_SLOT_NECK];
    if (d->head || d->neck) {
        memcpy(d->ride, b->ride, sizeof d->ride);
        d->track = (uint8_t)(b->track >= 0 ? b->track + 1 : 0);
        d->track_at = b->track >= 0 ? b->track_at : 0;
    }
    /* the head accessory's secondary motion (accessoryMotion.ts): its lagging jiggle, and its sway from
     * its anchor's acceleration under the head, the spin and the ride */
    const mc_acc_body_t *hat = d->head ? mc_acc_body_of(d->head - 1) : NULL;
    mc_mount_t mount;
    if (hat && mc_acc_mount_at(hat, a->avatar, b->track, b->track_at, &mount)) {
        float head[3][3], carry[3][3], anchor[3], frame[3][3];
        mc_head_matrix(s->head[0], s->head[1], s->head[2], head);
        mind_cubo_mat_mul(head, b->ride, carry);
        mc_acc_sway_anchor(carry, &mount, anchor, frame);
        mc_acc_sway_step(a->sway_spring, a->sway_hist, a->sway_dt, &a->sway_n, anchor, frame, dt, a->quiet != 0, d->hat_sway);
        /* relative to the body's: 0 is a hat that stretches as the body does */
        const float body = 1 + b->stretch_m1;
        d->hat_stretch_m1 = body > 0 ? (1 + b->hat_m1) / body - 1 : b->hat_m1;
    } else {
        mc_acc_sway_reset(a->sway_spring, &a->sway_n);
    }
    if (mind_cubo_anim_accessory_colours(a, MIND_CUBO_SLOT_EYES, s->colour, rgb)) {
        d->eyes = a->accessory[MIND_CUBO_SLOT_EYES];
        memcpy(d->eyes_rgb, rgb[0], sizeof d->eyes_rgb);
    }
    if (mind_cubo_anim_accessory_colours(a, MIND_CUBO_SLOT_FACE, s->colour, rgb)) {
        d->face = a->accessory[MIND_CUBO_SLOT_FACE];
        memcpy(d->face_rgb, rgb[0], sizeof d->face_rgb);
    }
    if (!d->eyes && !d->face) return;
    if (!a->acc_live) {
        mc_accessory_springs_reset(a->acc_spring, &a->acc_seen);
        a->acc_live = 1;
    }
    float traits[MC_FACE_TRAITS];
    mc_face_traits(a->glyph_now, traits);
    mc_accessory_springs_step(a->acc_spring, &a->acc_last_y, &a->acc_seen, traits, dt, a->face[1], mouth, a->quiet != 0, d);
}

void mind_cubo_anim_tick(mind_cubo_anim_t *a, float dt)
{
    dt = !(dt > 0) ? 0 : (dt > MAX_STEP_MS ? MAX_STEP_MS : dt);
    a->clock += dt;
    const float t = a->clock;

    /* faceLoop: a pending state lands after the dwell */
    if (a->pending && t - a->pending_at >= STATE_DWELL_MS) {
        a->pending = 0;
        transition(a, a->shown_state);
    }

    /* faceMotion tick */
    a->breath_phase += dt * BREATH_RATE_PER_MS * a->breath_rate;
    float design[3] = {0, 0, 0}, lx = 0, rx = 0, ey = 0, scale_y = 1, breath_em = 0;
    if (!a->knocked) {
        update_head(a, t, dt, design);
        update_eyes(a, t, dt);
        update_blink(a, t);
        lx = a->eye_x * (a->eye_x < 0 ? MC_EYE_DIV_OUT : MC_EYE_DIV_IN);
        rx = a->eye_x * (a->eye_x > 0 ? MC_EYE_DIV_OUT : MC_EYE_DIV_IN);
        ey = a->eye_y;
        scale_y = a->eye_scale;
        breath_em = sinf(a->breath_phase) * MC_BREATH_AMP_EM + sinf(a->breath_phase * MF_BREATH_HARMONIC) * MC_BREATH_HARMONIC_EM;
    }
    float mouth = a->knocked ? 1 : mouth_tick(a, dt);

    /* cubeView draw: the roll and the spin (the body), then the head and the face */
    mc_body_t fr;
    mc_anim_body(a, dt, &fr);
    if (strcmp(a->mounted, a->glyph_now)) {
        mind_cubo_glyph_set(&a->glyph, a->glyph_now);
        strcpy(a->mounted, a->glyph_now);
    }
    float asleep = a->roll_state == MIND_CUBO_SLEEPING ? 1.0f : 0.0f;
    a->sleep_head += (asleep - a->sleep_head) * per_frame(SLEEP_EASE, dt);
    a->sleep_eyes += (asleep - a->sleep_eyes) * per_frame(SLEEP_EYES_EASE, dt);
    if (a->quiet) {
        if (fabsf(asleep - a->sleep_head) < 1e-4f) a->sleep_head = asleep;
        if (fabsf(asleep - a->sleep_eyes) < 1e-4f) a->sleep_eyes = asleep;
    }
    /* sleepPose */
    float hs = a->sleep_head;
    design[0] += (SLEEP_HEAD_DEG - SLEEP_LOOK_EXTRA_DEG * a->sleep_look - design[0]) * hs;
    design[1] += (0 - design[1]) * hs;
    design[2] += (0 - design[2]) * hs;
    lx *= 1 - hs; rx *= 1 - hs; ey = ey * (1 - hs) + hs * a->sleep_look * MC_SACCADE_RANGE_Y;
    scale_y += (MC_BLINK_CLOSED_SCALE - scale_y) * a->sleep_eyes;

    const float amp = a->amplitude;
    float head[3];
    mc_drawn_head(design, amp, head);
    float speed = 0;
    if (a->has_last) {
        float dx = design[0] - a->last_design[0], dy = design[1] - a->last_design[1], dz = design[2] - a->last_design[2];
        speed = sqrtf(dx * dx + dy * dy + dz * dz) / (dt > 1 ? dt : 1);
    } else {
        memcpy(a->face, head, sizeof a->face);
    }
    a->has_last = 1;
    memcpy(a->last_design, design, sizeof design);

    mind_cubo_scene_t *s = &a->scene;
    memcpy(s->orient, fr.orient, sizeof s->orient);
    memcpy(s->head, head, sizeof head);
    s->stretch_m1 = fr.stretch_m1;
    memcpy(s->face_turn, fr.face_turn, sizeof s->face_turn);
    float head_motion = fminf(MF_ANGULAR_MOTION_MAX, speed * amp * MC_HEAD_GAIN * MF_ANGULAR_MOTION_GAIN);
    s->motion = fmaxf(fr.motion, head_motion);
    memcpy(s->colour, fr.colour, sizeof s->colour);
    /* the face trails the head, less the faster it moves */
    float k = per_frame(fminf(LAG_FAST_K, LAG_SLOW_K + fmaxf(0, speed) * LAG_SPEED_GAIN), dt);
    for (int i = 0; i < 3; i++) {
        a->face[i] += (head[i] - a->face[i]) * k;
        if (a->quiet && fabsf(head[i] - a->face[i]) < 1e-3f) a->face[i] = head[i];
    }
    memcpy(s->face, a->face, sizeof s->face);
    /* spinning, the face follows the turn: down towards the cube's centre, a small wobble, back up at
     * corner-on, where a spin turned off ends its last turn */
    memcpy(s->face_spin, fr.face_spin, sizeof s->face_spin);
    s->breath = breath_em * amp * MC_BOX_UNITS_PER_MF_EM;
    s->face_opacity = fr.face_opacity;
    float ek = amp * MC_EYE_UNITS_PER_MF_EM;
    s->look_l[0] = lx * ek; s->look_l[1] = ey * ek;
    s->look_r[0] = rx * ek; s->look_r[1] = ey * ek;
    s->blink = scale_y;
    /* mouthAperture: MF's scale at this amplitude */
    float g = amp < 1 ? amp : 1;
    s->mouth_open = mc_clamp01((mouth - 1) / (MC_MOUTH_MAX_OPEN - 1)) * g;
    s->mouth_press = mc_clamp01((1 - mouth) / (1 - MC_MOUTH_LABIAL)) * g;
    dress(a, s, &fr, dt, mouth);

    /* what the renderer asks of the motion: a slower breath asleep, the wake blink */
    a->breath_rate = a->roll_state == MIND_CUBO_SLEEPING ? SLEEP_BREATH_RATE : 1;
    if (fr.woke) mind_cubo_anim_blink(a);
}
