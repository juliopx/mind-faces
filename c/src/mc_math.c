/*
 * Palette (cubePalette.ts), matrices (cubeGeometry.ts), the head and the still pose (cubeRig.ts,
 * cubeView.ts draw), the roll's ease (cubeGeometry.ts).
 */
#include "mc_internal.h"

#include <string.h>

/* ── Palette ──────────────────────────────────────────────────────────────────────────────── */

/* The default palette's bodies (MF_AVATAR_DEFAULT_PALETTE: the cube's pastels), row by row in the
 * enum's order (checked in mc_internal.h). */
#define MC_PASTEL_ROW(state, body, accent) body,
static const uint32_t PASTEL[MIND_CUBO_STATE_COUNT] = {MF_AVATAR_DEFAULT_PALETTE(MC_PASTEL_ROW)};
#undef MC_PASTEL_ROW

void mind_cubo_state_rgb(mind_cubo_state_t state, float rgb[3])
{
    uint32_t c = PASTEL[(unsigned)state < MIND_CUBO_STATE_COUNT ? state : 0];
    rgb[0] = (float)((c >> 16) & 0xff);
    rgb[1] = (float)((c >> 8) & 0xff);
    rgb[2] = (float)(c & 0xff);
}

/* OKLab/OKLCH in double, as the web's (core/oklab.ts, JS numbers): the rounded result must match
 * channel for channel. The matrices are OKLab's published ones, as the web's. */
static double srgb_to_linear(double channel)
{
    double c = channel / 255.0;
    return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4);
}

static double linear_to_srgb(double v)
{
    v = v < 0 ? 0 : (v > 1 ? 1 : v);
    return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * pow(v, 1 / 2.4) - 0.055);
}

/* sRGB (0-255) -> OKLCH, the hue in radians. */
static void rgb_to_oklch(const float rgb[3], double lch[3])
{
    double r = srgb_to_linear(rgb[0]), g = srgb_to_linear(rgb[1]), b = srgb_to_linear(rgb[2]);
    double l = cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    double m = cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    double s = cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    double A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    double B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    lch[0] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    lch[1] = hypot(A, B);
    lch[2] = atan2(B, A);
}

/* OKLCH -> linear sRGB, possibly outside [0, 1]. The hue comes as its cosine and sine, worked out
 * once per colour: the gamut search calls this some 50 times a frame, and the watch's doubles are
 * software. */
static void oklch_to_linear(double L, double C, double cos_h, double sin_h, double out[3])
{
    double A = C * cos_h, B = C * sin_h;
    double l = L + 0.3963377774 * A + 0.2158037573 * B;
    double m = L - 0.1055613458 * A - 0.0638541728 * B;
    double s = L - 0.0894841775 * A - 1.291485548 * B;
    l = l * l * l; m = m * m * m; s = s * s * s;
    out[0] = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
    out[1] = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    out[2] = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
}

static bool oklch_in_gamut(double L, double C, double cos_h, double sin_h)
{
    double v[3];
    oklch_to_linear(L, C, cos_h, sin_h, v);
    for (int i = 0; i < 3; i++)
        if (v[i] < -MF_GAMUT_EPSILON || v[i] > 1 + MF_GAMUT_EPSILON) return false;
    return true;
}

/* The largest chroma up to C that fits sRGB at (L, h): oklab.ts fitChroma, the same bisection. */
static double fit_chroma(double L, double C, double cos_h, double sin_h)
{
    if (oklch_in_gamut(L, C, cos_h, sin_h)) return C;
    double lo = 0, hi = C;
    for (int i = 0; i < MF_GAMUT_STEPS; i++) {
        double mid = (lo + hi) / 2;
        if (oklch_in_gamut(L, mid, cos_h, sin_h)) lo = mid; else hi = mid;
    }
    return lo;
}

/* cubePalette.ts featureOf: the same OKLCH hue, the lightness MF_FEATURE_DARKEN_L lower, the chroma
 * the body's x MF_FEATURE_CHROMA_GAIN, at most MF_FEATURE_MAX_CHROMA and MF_FEATURE_GAMUT_SHARE of
 * what sRGB holds there. */
void mind_cubo_feature_rgb(const float rgb[3], float out[3])
{
    double lch[3];
    rgb_to_oklch(rgb, lch);
    double L = lch[0] - MF_FEATURE_DARKEN_L;
    if (L < 0) L = 0;
    double cos_h = cos(lch[2]), sin_h = sin(lch[2]);
    double chroma = lch[1] * MF_FEATURE_CHROMA_GAIN;
    double room = fit_chroma(L, MF_SRGB_CHROMA_CEILING, cos_h, sin_h) * MF_FEATURE_GAMUT_SHARE;
    if (chroma > MF_FEATURE_MAX_CHROMA) chroma = MF_FEATURE_MAX_CHROMA;
    if (chroma > room) chroma = room;
    double v[3];
    oklch_to_linear(L, fit_chroma(L, chroma, cos_h, sin_h), cos_h, sin_h, v);
    for (int i = 0; i < 3; i++) out[i] = (float)linear_to_srgb(v[i]);
}

/* MF_CUBE_STATE_FACE (faceMood.ts stateEmotion): calma, except sueño while asleep and noqueado on error. */
#define MC_STATE_FACE_ROW(state, name, glyph) glyph,
static const char *const STATE_GLYPH[MIND_CUBO_STATE_COUNT] = {MF_CUBE_STATE_FACE(MC_STATE_FACE_ROW)};
#undef MC_STATE_FACE_ROW

const char *mind_cubo_state_glyph(mind_cubo_state_t state)
{
    return STATE_GLYPH[(unsigned)state < MIND_CUBO_STATE_COUNT ? state : MIND_CUBO_IDLE];
}

/* ── Matrices ─────────────────────────────────────────────────────────────────────────────── */

void mind_cubo_mat_mul(const float a[3][3], const float b[3][3], float out[3][3])
{
    for (int i = 0; i < 3; i++)
        for (int j = 0; j < 3; j++)
            out[i][j] = a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j];
}

void mc_mat_apply(const float m[3][3], const float v[3], float out[3])
{
    for (int i = 0; i < 3; i++) out[i] = m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2];
}

void mind_cubo_rot_axis(const float axis[3], float angle, float m[3][3])
{
    float x = axis[0], y = axis[1], z = axis[2];
    float c = cosf(angle), s = sinf(angle), t = 1 - c;
    m[0][0] = t * x * x + c;     m[0][1] = t * x * y - s * z; m[0][2] = t * x * z + s * y;
    m[1][0] = t * x * y + s * z; m[1][1] = t * y * y + c;     m[1][2] = t * y * z - s * x;
    m[2][0] = t * x * z - s * y; m[2][1] = t * y * z + s * x; m[2][2] = t * z * z + c;
}

void mind_cubo_rest_matrix(float m[3][3])
{
    static const float X[3] = {1, 0, 0}, Y[3] = {0, 1, 0};
    float a[3][3], b[3][3];
    mind_cubo_rot_axis(X, atanf(1.0f / sqrtf(2.0f)), a);
    mind_cubo_rot_axis(Y, MC_PI / 4, b);
    mind_cubo_mat_mul(a, b, m);
}

/* headMatrix: Rz(-rotZ) * Rx(-rotX) * Ry(rotY), degrees, in the cube's y-up space. */
void mc_head_matrix(float rx, float ry, float rz, float out[3][3])
{
    static const float X[3] = {1, 0, 0}, Y[3] = {0, 1, 0}, Z[3] = {0, 0, 1};
    float mz[3][3], mx[3][3], my[3][3], t[3][3];
    mind_cubo_rot_axis(Z, -rz * MC_DEG, mz);
    mind_cubo_rot_axis(X, -rx * MC_DEG, mx);
    mind_cubo_rot_axis(Y, ry * MC_DEG, my);
    mind_cubo_mat_mul(mx, my, t);
    mind_cubo_mat_mul(mz, t, out);
}

/* ── The head (cubeRig.ts) ────────────────────────────────────────────────────────────────── */

float mc_clamp01(float v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }

/* x unchanged up to knee*limit, then a tanh shoulder towards +-limit. */
float mc_soft_limit(float x, float limit, float knee)
{
    if (!(limit > 0)) return 0;
    float k = knee * limit, ax = fabsf(x);
    if (ax <= k) return x;
    float room = limit - k;
    float v = k + room * tanhf((ax - k) / room);
    return x < 0 ? -v : v;
}

void mc_drawn_head(const float pose[3], float amplitude, float out[3])
{
    float g = amplitude * MC_HEAD_GAIN;
    out[0] = pose[0] * g; out[1] = pose[1] * g; out[2] = pose[2] * g;
    if (g <= MC_HEAD_REACH) return;
    out[0] = mc_soft_limit(out[0], MC_HEAD_LIMIT_X, MC_HEAD_KNEE);
    out[1] = mc_soft_limit(out[1], MC_HEAD_LIMIT_Y, MC_HEAD_KNEE);
    out[2] = mc_soft_limit(out[2], MC_HEAD_LIMIT_Z, MC_HEAD_KNEE);
}

/* ── Scenes ───────────────────────────────────────────────────────────────────────────────── */

void mind_cubo_scene_rest(mind_cubo_scene_t *s, mind_cubo_state_t state)
{
    memset(s, 0, sizeof *s);
    mind_cubo_rest_matrix(s->orient);
    mind_cubo_state_rgb(state, s->colour);
    s->face_opacity = 1;
    s->blink = 1;
}

void mind_cubo_scene_pose(mind_cubo_scene_t *s, const mind_cubo_pose_t *p)
{
    float a = p->amplitude > 0 ? p->amplitude : 1;
    float design[3] = {p->rot_x, p->rot_y, p->rot_z};
    mc_drawn_head(design, a, s->head);
    memcpy(s->face, s->head, sizeof s->face);
    s->motion = 0;
    s->breath = p->breath * MC_BREATH_MAX_EM * a * MC_BOX_UNITS_PER_MF_EM;
    /* Saccades: MF's range, the divergence (the outer eye travels further). */
    float ex = p->eye_x * MC_SACCADE_RANGE_X, ey = p->eye_y * MC_SACCADE_RANGE_Y;
    float lx = ex * (ex < 0 ? MC_EYE_DIV_OUT : MC_EYE_DIV_IN);
    float rx = ex * (ex > 0 ? MC_EYE_DIV_OUT : MC_EYE_DIV_IN);
    float k = a * MC_EYE_UNITS_PER_MF_EM;
    s->look_l[0] = lx * k; s->look_l[1] = ey * k;
    s->look_r[0] = rx * k; s->look_r[1] = ey * k;
    s->blink = 1 - mc_clamp01(p->blink) * (1 - MC_BLINK_CLOSED_SCALE);
    /* mouthAperture: MF's scale (0.4 labial .. 1 rest .. 1.4 'a'), x amplitude, capped at 1. */
    float g = a < 1 ? a : 1;
    float m = p->mouth < -1 ? -1 : (p->mouth > 1 ? 1 : p->mouth);
    s->mouth_open = m > 0 ? m * g : 0;
    s->mouth_press = m < 0 ? -m * g : 0;
}

/* ── The spin's face (cubeRig faceSpinPose) ─────────────────────────────────────────────────── */

void mind_cubo_face_spin(float phase, float out[3])
{
    /* the peak of sin x (1 - cos x) / 2, at x = 2pi/3 */
    const float wobble_peak = MF_FACE_SPIN_WOBBLE_PEAK;
    if (!isfinite(phase)) phase = 0;
    float x = 2 * MC_PI * (phase - floorf(phase));
    float dip = (1 - cosf(x)) / 2;
    float wobble = sinf(x) * dip / wobble_peak;
    out[0] = MC_FACE_SPIN_DROP * dip;
    out[1] = -MC_FACE_SPIN_YAW_DEG * wobble;
    out[2] = -MC_FACE_SPIN_ROLL_DEG * wobble;
}

/* ── The roll ─────────────────────────────────────────────────────────────────────────────── */

float mind_cubo_roll_ease(float p)
{
    if (p < 0.5f) return 4 * p * p * p;
    float f = -2 * p + 2;
    return 1 - f * f * f / 2;
}

static float roll_speed(float p)
{
    float f = -2 * p + 2;
    return (p < 0.5f ? 12 * p * p : 3 * f * f) / MF_ROLL_SPEED_SCALE;
}

float mind_cubo_roll_motion(float p, float angle, float ms)
{
    if (!(p > 0 && p < 1)) return 0;
    float v = roll_speed(p) * (fabsf(angle) > MF_ROLL_HALF_TURN_RAD ? 1.0f : MF_ROLL_QUARTER_MOTION) * sqrtf(MF_ROLL_STATE_MS / ms);
    return v < 1 ? v : 1;
}

/* ── Motion v2: every turn a little different (cubeGeometry.ts) ──────────────────────────────── */

typedef char mc_turn_draws_check[MIND_CUBO_TURN_DRAWS == MF_TURN_VARIATION_DRAWS ? 1 : -1];

static float mc_lerp_range(float lo, float hi, float u) { return lo + u * (hi - lo); }

void mc_sphere_direction(float u, float v, float out[3])
{
    const float z = 2 * u - 1, phi = 2 * MC_PI * v, ring = sqrtf(fmaxf(0, 1 - z * z));
    out[0] = ring * cosf(phi); out[1] = ring * sinf(phi); out[2] = z;
}

/* drawTurnVariation, from the draws instead of the source: the same order. The axis is uniform on
 * the sphere and unit by construction. A hop draws the same nine, its wobble from the hop's range. */
void mc_turn_variation(const float u[MIND_CUBO_TURN_DRAWS], bool hop, mind_cubo_turn_variation_t *v)
{
    v->jiggle = mc_lerp_range(MF_TURN_JIGGLE_MIN, MF_TURN_JIGGLE_MAX, u[0]) * (u[1] < 0.5f ? -1.0f : 1.0f);
    const int span = MF_TURN_JIGGLE_WAVES_MAX - MF_TURN_JIGGLE_WAVES_MIN + 1;
    int w = (int)floorf(u[2] * (float)span);
    v->waves = MF_TURN_JIGGLE_WAVES_MIN + (w < 0 ? 0 : (w > span - 1 ? span - 1 : w));
    mc_sphere_direction(u[3], u[4], v->axis);
    v->wobble = (hop ? mc_lerp_range(MF_HOP_WOBBLE_MIN_RAD, MF_HOP_WOBBLE_MAX_RAD, u[5])
                     : mc_lerp_range(MF_TURN_WOBBLE_MIN_RAD, MF_TURN_WOBBLE_MAX_RAD, u[5])) * (u[6] < 0.5f ? -1.0f : 1.0f);
    v->harmonic = mc_lerp_range(-MF_TURN_WOBBLE_HARMONIC, MF_TURN_WOBBLE_HARMONIC, u[7]);
    v->length = mc_lerp_range(MF_TURN_LENGTH_MIN, MF_TURN_LENGTH_MAX, u[8]);
}

void mind_cubo_turn_variation(const float u[MIND_CUBO_TURN_DRAWS], mind_cubo_turn_variation_t *v)
{
    mc_turn_variation(u, false, v);
}

/* spinTurnStretch, hopStretch and hopMotion (cubeGeometry.ts), the stretches as height scales minus 1. */
float mc_spin_turn_bulge(float p)
{
    if (!(p > 0 && p < 1)) return 0;
    return MF_SPIN_TURN_BULGE * sinf(MC_PI * p);
}

float mc_hop_squash(float p)
{
    if (!(p > 0 && p < 1)) return 0;
    return -MF_HOP_SQUASH * sinf(2 * MC_PI * p) * (1 - MF_HOP_SQUASH_FADE * p);
}

float mc_hop_motion(float p)
{
    if (!(p > 0 && p < 1)) return 0;
    return MF_HOP_MOTION * sinf(MC_PI * p);
}

float mind_cubo_turn_wobble(const mind_cubo_turn_variation_t *v, float p)
{
    if (!(p > 0 && p < 1)) return 0;
    return v->wobble * (sinf(MC_PI * p) + v->harmonic * sinf(3 * MC_PI * p));
}

float mind_cubo_turn_stretch(const mind_cubo_turn_variation_t *v, float p)
{
    if (!(p > 0 && p < 1)) return 0;
    return v->jiggle * sinf((float)v->waves * MC_PI * p) * powf(1 - p, MF_TURN_JIGGLE_DECAY);
}

/* The spin at a phase of its turn, its axis drifted by tx and tz ms of spin (each may be wrapped at
 * its own 2 pi period): the identity at phase 0. */
void mc_spin_matrix(float phase, float tx, float tz, float m[3][3])
{
    if (!(phase > 0 && phase < 1)) {
        memset(m, 0, 9 * sizeof(float));
        m[0][0] = m[1][1] = m[2][2] = 1;
        return;
    }
    const float x = MF_SPIN_AXIS_TILT_X + MF_SPIN_AXIS_DRIFT * sinf(tx / MF_SPIN_DRIFT_X_MS);
    const float z = MF_SPIN_AXIS_TILT_Z + MF_SPIN_AXIS_DRIFT * cosf(tz / MF_SPIN_DRIFT_Z_MS);
    const float n = 1 / sqrtf(x * x + 1 + z * z);
    const float axis[3] = {x * n, n, z * n};
    mind_cubo_rot_axis(axis, 2 * MC_PI * phase, m);
}

float mc_spin_stretch(float phase) { return MF_SPIN_STRETCH * sinf(4 * MC_PI * phase); }

static float spin_phase(float t) { return isfinite(t) && t > 0 ? fmodf(t, MF_SPIN_PERIOD_MS) / MF_SPIN_PERIOD_MS : 0; }

void mind_cubo_spin_turn(float t, float m[3][3])
{
    if (!isfinite(t) || t < 0) t = 0;
    mc_spin_matrix(spin_phase(t), fmodf(t, MC_SPIN_DRIFT_X_WRAP), fmodf(t, MC_SPIN_DRIFT_Z_WRAP), m);
}

float mind_cubo_spin_stretch(float t) { return mc_spin_stretch(spin_phase(t)); }

/* ── Sizes ────────────────────────────────────────────────────────────────────────────────── */

int mind_cubo_box_for_width(int cube_px) { return (int)lroundf((float)cube_px * 100.0f / MC_FACE_WIDTH); }
int mind_cubo_cube_width(int box_px) { return (int)lroundf((float)box_px * MC_FACE_WIDTH / 100.0f); }
int mind_cubo_cube_height(int box_px)
{
    /* The rounded hexagon: the inner cube's circumradius sqrt(8/3)*(half - r/sqrt2), plus r. */
    float inner = MC_CUBE_HALF - MC_CORNER_RADIUS / sqrtf(2.0f);
    float h = 2 * (sqrtf(8.0f / 3.0f) * inner + MC_CORNER_RADIUS);
    return (int)lroundf((float)box_px * h / 100.0f);
}
