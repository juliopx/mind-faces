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
