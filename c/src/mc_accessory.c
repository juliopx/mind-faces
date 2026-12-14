/*
 * The avatar accessories' catalogue (docs/design.md, "Accessories"): the ids and slots of
 * MF_AVATAR_ACCESSORIES (generated from ts/src/core/avatarAccessories.ts into mind_faces.h), what a Mind
 * wears (a few bytes in the anim) and the colours an accessory is drawn with (accessoryColours). Nothing
 * is drawn here. The table is const: in flash on the watch, read where it is.
 */
#include "mc_internal.h"
#include "mind_cubo_anim.h"

#include <math.h>
#include <string.h>

typedef char mc_accessory_count_check[MIND_CUBO_ACCESSORY_COUNT == MF_AVATAR_ACCESSORY_COUNT ? 1 : -1];
typedef char mc_accessory_slot_check[MIND_CUBO_SLOT_COUNT == MF_AVATAR_ACCESSORY_SLOT_COUNT ? 1 : -1];

typedef struct {
    const char *id;
    uint8_t slot;
    uint32_t main, accent;
} mc_accessory_t;

#define MC_ACCESSORY_ROW(id, slot, main, accent) {id, MIND_CUBO_SLOT_##slot, main, accent},
static const mc_accessory_t ACCESSORIES[MF_AVATAR_ACCESSORY_COUNT] = {MF_AVATAR_ACCESSORIES(MC_ACCESSORY_ROW)};
#undef MC_ACCESSORY_ROW

int mind_cubo_accessory_index(const char *id)
{
    if (!id) return -1;
    for (int i = 0; i < MF_AVATAR_ACCESSORY_COUNT; i++) {
        const char *a = ACCESSORIES[i].id, *b = id;
        while (*a && *b && (*a == *b || *a == (*b | 0x20))) { a++; b++; } /* the ids are lower case */
        if (!*a && !*b) return i;
    }
    return -1;
}

const char *mind_cubo_accessory_name(int index)
{
    return index >= 0 && index < MF_AVATAR_ACCESSORY_COUNT ? ACCESSORIES[index].id : NULL;
}

int mind_cubo_accessory_slot(int index)
{
    return index >= 0 && index < MF_AVATAR_ACCESSORY_COUNT ? ACCESSORIES[index].slot : -1;
}

/* Another accessory in the eyes or face slot starts the face accessories' springs at rest
 * (setAccessories); a colour alone keeps them where they are. */
static void worn(mind_cubo_anim_t *a, int slot, uint8_t value)
{
    if ((slot == MIND_CUBO_SLOT_EYES || slot == MIND_CUBO_SLOT_FACE) && a->accessory[slot] != value) a->acc_live = 0;
    a->accessory[slot] = value;
}

bool mind_cubo_anim_set_accessory(mind_cubo_anim_t *a, int slot, int index, uint32_t rgb)
{
    if (slot < 0 || slot >= MIND_CUBO_SLOT_COUNT) return false;
    if (index == -1) {
        worn(a, slot, 0);
        a->accessory_custom &= (uint8_t)~(1u << slot);
        return true;
    }
    if (index < 0 || index >= MF_AVATAR_ACCESSORY_COUNT || ACCESSORIES[index].slot != slot) return false;
    if (rgb != MIND_CUBO_DEFAULT_COLOUR && rgb > 0xffffffu) return false;
    worn(a, slot, (uint8_t)(index + 1));
    if (rgb == MIND_CUBO_DEFAULT_COLOUR) {
        a->accessory_custom &= (uint8_t)~(1u << slot);
    } else {
        a->accessory_rgb[slot][0] = (uint8_t)(rgb >> 16);
        a->accessory_rgb[slot][1] = (uint8_t)(rgb >> 8);
        a->accessory_rgb[slot][2] = (uint8_t)rgb;
        a->accessory_custom |= (uint8_t)(1u << slot);
    }
    return true;
}

int mind_cubo_anim_accessory(const mind_cubo_anim_t *a, int slot)
{
    return slot >= 0 && slot < MIND_CUBO_SLOT_COUNT ? (int)a->accessory[slot] - 1 : -1;
}

void mind_cubo_anim_set_accessory_tint(mind_cubo_anim_t *a, bool on)
{
    a->accessory_tint = on ? 1 : 0;
}

/* colour.ts rgbToHsl / hslToRgb (0-255 in and out, the rest in [0, 1]), used by `darken`. */
static void rgb_to_hsl(const double rgb[3], double hsl[3])
{
    const double r = rgb[0] / 255, g = rgb[1] / 255, b = rgb[2] / 255;
    const double max = fmax(r, fmax(g, b)), min = fmin(r, fmin(g, b));
    const double l = (max + min) / 2;
    hsl[2] = l;
    if (max == min) { hsl[0] = hsl[1] = 0; return; }
    const double d = max - min;
    hsl[1] = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    double h = max == r ? (g - b) / d + (g < b ? 6 : 0) : max == g ? (b - r) / d + 2 : (r - g) / d + 4;
    hsl[0] = h / 6;
}

static double hue_to_channel(double p, double q, double t0)
{
    const double t = t0 - floor(t0);
    if (t < 1.0 / 6) return p + (q - p) * 6 * t;
    if (t < 1.0 / 2) return q;
    if (t < 2.0 / 3) return p + (q - p) * (2.0 / 3 - t) * 6;
    return p;
}

static void hsl_to_rgb(const double hsl[3], double rgb[3])
{
    const double h = hsl[0], s = hsl[1], l = hsl[2];
    if (s == 0) { rgb[0] = rgb[1] = rgb[2] = l * 255; return; }
    const double q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    rgb[0] = hue_to_channel(p, q, h + 1.0 / 3) * 255;
    rgb[1] = hue_to_channel(p, q, h) * 255;
    rgb[2] = hue_to_channel(p, q, h - 1.0 / 3) * 255;
}

/* avatarAccessories.ts darken: the lightness times (1 - amount). */
static void darken(const double rgb[3], double amount, float out[3])
{
    double hsl[3], d[3];
    rgb_to_hsl(rgb, hsl);
    hsl[2] = fmax(0, hsl[2] * (1 - amount));
    hsl_to_rgb(hsl, d);
    for (int i = 0; i < 3; i++) out[i] = (float)d[i];
}

static void unpack(uint32_t c, double rgb[3])
{
    rgb[0] = (double)((c >> 16) & 0xff);
    rgb[1] = (double)((c >> 8) & 0xff);
    rgb[2] = (double)(c & 0xff);
}

bool mind_cubo_anim_accessory_colours(const mind_cubo_anim_t *a, int slot, const float body[3], float out[3][3])
{
    const int index = mind_cubo_anim_accessory(a, slot);
    if (index < 0) return false;
    double main[3];
    if (a->accessory_tint) {
        float feature[3];
        mind_cubo_feature_rgb(body, feature);
        for (int i = 0; i < 3; i++) {
            main[i] = feature[i];
            out[0][i] = feature[i];
            out[2][i] = (float)(body[i] + (255 - (double)body[i]) * MF_ACCESSORY_TINT_ACCENT_WHITE);
        }
        darken(main, MF_ACCESSORY_DARKEN_TINTED, out[1]);
        return true;
    }
    if ((a->accessory_custom >> slot) & 1) {
        for (int i = 0; i < 3; i++) main[i] = a->accessory_rgb[slot][i];
    } else {
        unpack(ACCESSORIES[index].main, main);
    }
    double accent[3];
    unpack(ACCESSORIES[index].accent, accent);
    for (int i = 0; i < 3; i++) {
        out[0][i] = (float)main[i];
        out[2][i] = (float)accent[i];
    }
    darken(main, MF_ACCESSORY_DARKEN_OWN, out[1]);
    return true;
}

/* ── The body accessories' mounts (cube/accessoryMount.ts) ──────────────────────────────────── */

void mc_acc_track_phase(const float rest[3][3], const float base[3][3], const float axis[3], float angle, float ease, float q,
                        int *j, float *at, float tip[3][3])
{
    /* the axis in the rest frame: base = rest · Q, so it is restᵀ · base · axis = ±e_j */
    float rt[3][3], rb[3][3], in_rest[3], world[3];
    for (int r = 0; r < 3; r++) for (int c = 0; c < 3; c++) rt[r][c] = rest[c][r];
    mind_cubo_mat_mul(rt, base, rb);
    mc_mat_apply(rb, axis, in_rest);
    int k = 0;
    for (int i = 1; i < 3; i++) if (fabsf(in_rest[i]) > fabsf(in_rest[k])) k = i;
    const float sign = in_rest[k] < 0 ? -1.0f : 1.0f;
    const float tip_angle = (float)MF_ACCESSORY_ROLL_TIP * angle * sinf(MC_PI * q);
    const float psi = sign * (angle * ease - tip_angle), quarter = MC_PI / 2;
    float wrapped = fmodf(psi, quarter);
    if (wrapped < 0) wrapped += quarter;
    if (wrapped >= quarter) wrapped -= quarter;
    float a = wrapped / quarter * (float)MC_ACC_TRACK_STEPS;
    /* below the last sample, as the TS (TRACK_STEPS - 1e-9): 8 - 1e-6 is two float steps under 8 */
    if (a > (float)MC_ACC_TRACK_STEPS - 1e-6f) a = (float)MC_ACC_TRACK_STEPS - 1e-6f;
    *j = k;
    *at = a;
    mc_mat_apply(base, axis, world);
    mind_cubo_rot_axis(world, tip_angle, tip);
}

void mc_acc_mount_of(const mc_acc_mount_t *m, mc_mount_t *out)
{
    float n = 0;
    for (int i = 0; i < 4; i++) { out->q[i] = (float)m->q[i] / (float)MC_ACC_QUAT_ONE; n += out->q[i] * out->q[i]; }
    n = n > 0 ? 1 / sqrtf(n) : 1;
    for (int i = 0; i < 4; i++) out->q[i] *= n;
    for (int i = 0; i < 3; i++) out->p[i] = (float)m->p[i] / (float)MC_ACC_POS_ONE;
    for (int i = 0; i < 2; i++) out->s[i] = (float)m->s[i] / (float)MC_ACC_SCALE_ONE;
}

void mc_acc_mount_blend(const mc_mount_t *a, const mc_mount_t *b, float t, mc_mount_t *out)
{
    const float dot = a->q[0] * b->q[0] + a->q[1] * b->q[1] + a->q[2] * b->q[2] + a->q[3] * b->q[3];
    const float sign = dot < 0 ? -1.0f : 1.0f;
    float q[4], n = 0;
    for (int i = 0; i < 4; i++) { q[i] = a->q[i] + (sign * b->q[i] - a->q[i]) * t; n += q[i] * q[i]; }
    n = n > 0 ? 1 / sqrtf(n) : 1;
    for (int i = 0; i < 4; i++) out->q[i] = q[i] * n;
    for (int i = 0; i < 3; i++) out->p[i] = a->p[i] + (b->p[i] - a->p[i]) * t;
    for (int i = 0; i < 2; i++) out->s[i] = a->s[i] + (b->s[i] - a->s[i]) * t;
}

int mc_acc_track_shape(int shape)
{
    /* TRACK_SHAPES: cubo, cojín (MF_AVATAR_SHAPES rows 0 and 2) */
    return shape == 0 ? 0 : shape == 2 ? 1 : -1;
}

/* trackSamples: the samples [track][k] and [track][k + 1] a phase lies between, and how far. */
static void track_samples(int track, float at, int *a, int *b, float *t)
{
    if (!(at > 0)) at = 0; /* not a number too */
    if (at > (float)MC_ACC_TRACK_STEPS) at = (float)MC_ACC_TRACK_STEPS;
    int k = (int)floorf(at);
    if (k < 0) k = 0;
    if (k > MC_ACC_TRACK_STEPS - 1) k = MC_ACC_TRACK_STEPS - 1;
    float f = at - (float)k;
    *t = f < 0 ? 0 : (f > 1 ? 1 : f);
    *a = track * (MC_ACC_TRACK_STEPS + 1) + k;
    *b = *a + 1;
}

bool mc_acc_mount_at(const mc_acc_body_t *acc, int shape, int track, float at, mc_mount_t *out)
{
    if (!acc || !acc->mounts || shape < 0 || shape >= MC_AVATAR_SHAPE_COUNT) return false;
    const int ts = mc_acc_track_shape(shape);
    if (track < 0 || track > 2 || ts < 0 || !acc->tracks) { mc_acc_mount_of(&acc->mounts[shape], out); return true; }
    int a, b;
    float t;
    track_samples(track, at, &a, &b, &t);
    const mc_acc_mount_t *samples = acc->tracks + (size_t)ts * MC_ACC_TRACK_SAMPLES;
    mc_mount_t ma, mb;
    mc_acc_mount_of(&samples[a], &ma);
    mc_acc_mount_of(&samples[b], &mb);
    mc_acc_mount_blend(&ma, &mb, t, out);
    return true;
}

void mc_acc_sets_at(const mc_acc_body_t *acc, int shape, int track, float at, int *a, int *b, float *t)
{
    const int ts = mc_acc_track_shape(shape);
    *a = *b = shape < 0 || shape >= MC_AVATAR_SHAPE_COUNT ? 0 : shape;
    *t = 0;
    if (track < 0 || track > 2 || ts < 0 || acc->nsets < MC_AVATAR_SHAPE_COUNT + MC_ACC_TRACK_SHAPE_COUNT * MC_ACC_TRACK_SAMPLES) return;
    track_samples(track, at, a, b, t);
    *a += MC_AVATAR_SHAPE_COUNT + ts * MC_ACC_TRACK_SAMPLES;
    *b += MC_AVATAR_SHAPE_COUNT + ts * MC_ACC_TRACK_SAMPLES;
}

static void quat_matrix(const float q[4], float r[3][3])
{
    const float w = q[0], x = q[1], y = q[2], z = q[3];
    r[0][0] = 1 - 2 * (y * y + z * z); r[0][1] = 2 * (x * y - w * z);     r[0][2] = 2 * (x * z + w * y);
    r[1][0] = 2 * (x * y + w * z);     r[1][1] = 1 - 2 * (x * x + z * z); r[1][2] = 2 * (y * z - w * x);
    r[2][0] = 2 * (x * z - w * y);     r[2][1] = 2 * (y * z + w * x);     r[2][2] = 1 - 2 * (x * x + y * y);
}

void mc_acc_matrices(const float frame[3][3], float height, const mc_mount_t *mount, float m[3][3], float n[3][3], float off[3])
{
    const float h = height > 0 && isfinite(height) ? height : 1, w = 1 / sqrtf(h);
    const float S[3] = {w, h, w};
    float placed[3][3];
    float sx = 1, sy = 1;
    if (mount) {
        float r[3][3];
        quat_matrix(mount->q, r);
        mind_cubo_mat_mul(frame, r, placed);
        sx = mount->s[0] > 0 ? mount->s[0] : 1;
        sy = mount->s[1] > 0 ? mount->s[1] : 1;
        float fp[3];
        mc_mat_apply(frame, mount->p, fp);
        for (int i = 0; i < 3; i++) off[i] = S[i] * fp[i];
    } else {
        memcpy(placed, frame, sizeof placed);
        off[0] = off[1] = off[2] = 0;
    }
    const float D[3] = {sx, sy, sx};
    for (int i = 0; i < 3; i++)
        for (int c = 0; c < 3; c++) {
            m[i][c] = S[i] * placed[i][c] * D[c];
            n[i][c] = placed[i][c] / (S[i] * D[c]);
        }
}
