/*
 * The face accessories (docs/design.md, "The face layer"; cube/accessoryFace.ts): what a glyph does to the
 * glasses and the moustache (faceTraits), the springs that ease them there (FaceAccessoryMotion), and the
 * parts they are drawn with (faceAccessoryParts), which mc_render.c draws in front of the features. The
 * drawings are the generated header's segment tables, in flash; only the frame's and the cord's
 * segments are built per frame, in scratch (MC_COLD). No random numbers, no heap.
 */
#include "mc_internal.h"

#include <math.h>
#include <string.h>

/* ── Which accessory ──────────────────────────────────────────────────────────────────────── */

enum { ACC_NONE = -1, ACC_GAFAS, ACC_SUN, ACC_MONOCLE, ACC_MANILLAR, ACC_MORSA, ACC_BIGOTITO };

/* A dress slot's accessory (index + 1) as one of the face's, ACC_NONE for anything else. */
static int face_kind(uint8_t worn)
{
    static const char *const IDS[] = {"gafas", "gafasdesol", "monoculo", "manillar", "morsa", "bigotito"};
    const char *name = worn ? mind_cubo_accessory_name((int)worn - 1) : NULL;
    if (!name) return ACC_NONE;
    for (int i = 0; i < (int)(sizeof IDS / sizeof IDS[0]); i++)
        if (!strcmp(name, IDS[i])) return i;
    return ACC_NONE;
}

bool mc_dress_hides_eyes(const mind_cubo_dress_t *d)
{
    return face_kind(d->eyes) == ACC_SUN;
}

bool mc_dress_has_moustache(const mind_cubo_dress_t *d)
{
    return face_kind(d->face) >= ACC_MANILLAR;
}

/* ── faceTraits ───────────────────────────────────────────────────────────────────────────── */

static bool in_list(const char *list, uint32_t cp)
{
    uint32_t c;
    int n;
    while ((n = mc_utf8_next(list, &c)) > 0) {
        if (c == cp) return true;
        list += n;
    }
    return false;
}

/* The grapheme is exactly one character of the list (no marks). */
static bool whole(const char *list, const mc_grapheme_t *g) { return g->nmarks == 0 && in_list(list, g->base); }

static float brow_of(const mc_grapheme_t *g, bool left)
{
    const bool grave = mc_grapheme_has_mark(g, 0x0300) || (g->nmarks == 0 && g->base == 0x00F2);
    const bool acute = mc_grapheme_has_mark(g, 0x0301) || (g->nmarks == 0 && g->base == 0x00F3);
    if (left) return grave || whole(MF_ACCESSORY_BROW_LEFT_DOWN, g) ? 1.0f : acute || whole(MF_ACCESSORY_BROW_LEFT_UP, g) ? -1.0f : 0.0f;
    return acute || whole(MF_ACCESSORY_BROW_RIGHT_DOWN, g) ? 1.0f : grave || whole(MF_ACCESSORY_BROW_RIGHT_UP, g) ? -1.0f : 0.0f;
}

void mc_face_traits(const char *glyph, float t[MC_FACE_TRAITS])
{
    static const float NEUTRAL[MC_FACE_TRAITS] = {0, 1, 0, 0, 0, 0, 0, 0, 0, 1};
    memcpy(t, NEUTRAL, sizeof NEUTRAL);
    mc_grapheme_t g[4];
    if (mc_graphemes(glyph ? glyph : "", g, 4) != 3) return;
    const mc_grapheme_t *l = &g[0], *m = &g[1], *r = &g[2];
#define ANY(list) (in_list(list, l->base) || in_list(list, r->base))
    const float bl = brow_of(l, true), br = brow_of(r, false);
    const bool dazed = ANY(MF_ACCESSORY_TRAIT_DAZED), big = ANY(MF_ACCESSORY_TRAIT_BIG);
    t[0] = dazed ? MF_ACCESSORY_GLASSES_DAZED_DY : ANY(MF_ACCESSORY_TRAIT_SLEEPY) ? MF_ACCESSORY_GLASSES_SLEEPY_DY
         : big ? MF_ACCESSORY_GLASSES_BIG_DY : ANY(MF_ACCESSORY_TRAIT_HAPPY) ? MF_ACCESSORY_GLASSES_HAPPY_DY
         : ANY(MF_ACCESSORY_TRAIT_LOW) ? MF_ACCESSORY_GLASSES_LOW_DY : 0;
#undef ANY
    t[1] = big ? MF_ACCESSORY_GLASSES_BIG_S : 1;
    t[2] = dazed ? MF_ACCESSORY_GLASSES_DAZED_ROT : 0;
    t[3] = dazed ? MF_ACCESSORY_GLASSES_DAZED_DX : 0;
    t[4] = bl * MF_ACCESSORY_GLASSES_BROW_TILT;
    t[5] = (0 - br) * MF_ACCESSORY_GLASSES_BROW_TILT;
    t[6] = (bl + br) / 2;
    const bool open = whole(MF_ACCESSORY_TRAIT_OPEN, m);
    t[7] = whole(MF_ACCESSORY_TRAIT_SMILE, m) ? MF_ACCESSORY_MOUSTACHE_SMILE_CURL
         : whole(MF_ACCESSORY_TRAIT_FROWN, m) ? MF_ACCESSORY_MOUSTACHE_FROWN_CURL
         : dazed ? MF_ACCESSORY_MOUSTACHE_DAZED_CURL : 0;
    t[8] = open ? MF_ACCESSORY_MOUSTACHE_OPEN_LIFT : 0;
    t[9] = open ? MF_ACCESSORY_MOUSTACHE_OPEN_WIDE : 1;
}

/* ── The springs ──────────────────────────────────────────────────────────────────────────── */

/* springStep: semi-implicit Euler in MF_ACCESSORY_SPRING_SUBSTEPS half steps, dt clamped. */
float mc_spring_step(float s[2], float target, float dt, float k, float c)
{
    const float h = (dt < MF_ACCESSORY_SPRING_MAX_DT ? dt : MF_ACCESSORY_SPRING_MAX_DT) / 1000.0f / MF_ACCESSORY_SPRING_SUBSTEPS;
    for (int i = 0; i < MF_ACCESSORY_SPRING_SUBSTEPS; i++) {
        s[1] += (k * (target - s[0]) - c * s[1]) * h;
        s[0] += s[1] * h;
    }
    return s[0];
}

/* Quiet mode: a spring close enough, and slow enough, lands on its target (ACCESSORY_LAND, CORD_LAND). */
float mc_spring_land(float s[2], float target, float near_x, float near_v)
{
    if (fabsf(target - s[0]) < near_x && fabsf(s[1]) < near_v) { s[0] = target; s[1] = 0; }
    return s[0];
}

void mc_accessory_springs_reset(float spring[MC_ACCESSORY_SPRINGS][2], uint8_t *seen)
{
    static const float NEUTRAL[MC_FACE_TRAITS] = {0, 1, 0, 0, 0, 0, 0, 0, 0, 1};
    for (int i = 0; i < MC_ACCESSORY_SPRINGS; i++) {
        spring[i][0] = i < MC_FACE_TRAITS ? NEUTRAL[i] : 0;
        spring[i][1] = 0;
    }
    *seen = 0;
}

void mc_accessory_springs_step(float spring[MC_ACCESSORY_SPRINGS][2], float *last_y, uint8_t *seen,
                               const float traits[MC_FACE_TRAITS], float dt, float face_y, float mouth, bool quiet,
                               mind_cubo_dress_t *out)
{
    float x[MC_FACE_TRAITS];
    for (int i = 0; i < MC_FACE_TRAITS; i++) {
        x[i] = mc_spring_step(spring[i], traits[i], dt, MF_ACCESSORY_SPRING_K, MF_ACCESSORY_SPRING_C);
        if (quiet) x[i] = mc_spring_land(spring[i], traits[i], MF_ACCESSORY_LAND_X, MF_ACCESSORY_LAND_V);
    }
    const float turn = !*seen || !(dt > 0) ? 0.0f : (face_y - *last_y) / MC_HEAD_GAIN / dt;
    *last_y = face_y;
    *seen = 1;
    float *cord = spring[MC_FACE_TRAITS];
    cord[1] -= turn * MF_ACCESSORY_CORD_KICK;
    mc_spring_step(cord, 0, dt, MF_ACCESSORY_CORD_SPRING_K, MF_ACCESSORY_CORD_SPRING_C);
    if (quiet) mc_spring_land(cord, 0, MF_ACCESSORY_CORD_LAND_X, MF_ACCESSORY_CORD_LAND_V); /* CORD_LAND: it rings longest */
    cord[0] = cord[0] > MF_ACCESSORY_CORD_SWING ? MF_ACCESSORY_CORD_SWING
            : cord[0] < -MF_ACCESSORY_CORD_SWING ? -MF_ACCESSORY_CORD_SWING : cord[0];
    for (int i = 0; i < 7; i++) out->glasses[i] = x[i];
    const float talk = mouth - 1;
    out->moustache[0] = x[8] - talk * MF_ACCESSORY_MOUSTACHE_TALK_DROP;
    out->moustache[1] = x[7] + talk * MF_ACCESSORY_MOUSTACHE_TALK_WIGGLE;
    out->moustache[2] = x[9] * (1 - talk * MF_ACCESSORY_MOUSTACHE_TALK_NARROW);
    out->sway = cord[0];
}

/* ── The parts ────────────────────────────────────────────────────────────────────────────── */

enum { MC_OP_M = 'M', MC_OP_L = 'L', MC_OP_Q = 'Q', MC_OP_C = 'C', MC_OP_Z = 'Z' };
#define MC_SEG(op, a, b, c, d, e, f) {(char)MC_OP_##op, {a, b, c, d, e, f}},
static const mind_cubo_seg_t PATH_MANILLAR[] = {MF_ACCESSORY_PATH_MANILLAR(MC_SEG)};
static const mind_cubo_seg_t PATH_MORSA[] = {MF_ACCESSORY_PATH_MORSA(MC_SEG)};
static const mind_cubo_seg_t PATH_BIGOTITO[] = {MF_ACCESSORY_PATH_BIGOTITO(MC_SEG)};
static const mind_cubo_seg_t PATH_LENS_SUN[] = {MF_ACCESSORY_PATH_LENS_SUN(MC_SEG)};
static const mind_cubo_seg_t PATH_SUN_SHINE[] = {MF_ACCESSORY_PATH_SUN_SHINE(MC_SEG)};
static const mind_cubo_seg_t PATH_GLARE[] = {MF_ACCESSORY_PATH_GLARE(MC_SEG)};
#undef MC_SEG
#define COUNT(a) ((uint16_t)(sizeof(a) / sizeof((a)[0])))

#define MC_FRAME_ROW(id, x, y, rise, arch, arch_rise, x0, y0, x1, y1) {x, y, rise, arch, arch_rise, x0, y0, x1, y1},
static const float FRAMES[2][9] = {MF_ACCESSORY_FRAMES(MC_FRAME_ROW)}; /* gafas, gafasdesol */
#undef MC_FRAME_ROW

/* The frame's path and the cord's dots, built per frame (one dress at a time: the renderer's prepare). */
MC_COLD static mind_cubo_seg_t frame_segs[6];
MC_COLD static mind_cubo_seg_t cord_segs[MF_ACCESSORY_CORD_DOTS];

static void mul(const float m[6], const float n[6], float o[6])
{
    float r[6] = {
        m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
        m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
        m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
    };
    memcpy(o, r, sizeof r);
}

static void translate(float x, float y, float o[6]) { o[0] = 1; o[1] = 0; o[2] = 0; o[3] = 1; o[4] = x; o[5] = y; }
static void scale(float x, float y, float o[6]) { o[0] = x; o[1] = 0; o[2] = 0; o[3] = y; o[4] = 0; o[5] = 0; }
static void rotate(float rad, float o[6])
{
    const float c = cosf(rad), s = sinf(rad);
    o[0] = c; o[1] = s; o[2] = -s; o[3] = c; o[4] = 0; o[5] = 0;
}

static mc_accface_shape_t *add_shape(mc_accface_part_t *p, uint8_t kind, uint8_t fill, float stroke, uint8_t paint, uint8_t slot)
{
    mc_accface_shape_t *a = &p->shapes[p->nshapes++];
    memset(a, 0, sizeof *a);
    a->shape.kind = kind;
    a->shape.fill = fill;
    a->shape.stroke = stroke;
    a->shape.round_cap = 1;
    a->paint = paint;
    a->slot = slot;
    return a;
}

static void path(mc_accface_part_t *p, const mind_cubo_seg_t *segs, uint16_t n, uint8_t fill, float stroke, uint8_t paint, uint8_t slot)
{
    mc_accface_shape_t *a = add_shape(p, MC_SHAPE_PATH, fill, stroke, paint, slot);
    a->segs = segs;
    a->shape.nseg = n;
}

static void circle(mc_accface_part_t *p, float x, float y, float r, uint8_t fill, float stroke, uint8_t paint, uint8_t slot)
{
    mc_accface_shape_t *a = add_shape(p, MC_SHAPE_ELLIPSE, fill, stroke, paint, slot);
    a->shape.cx = x; a->shape.cy = y; a->shape.rx = a->shape.ry = r;
}

static void seg(mind_cubo_seg_t *s, char op, float a, float b, float c, float d)
{
    s->op = op;
    s->p[0] = a; s->p[1] = b; s->p[2] = c; s->p[3] = d; s->p[4] = s->p[5] = 0;
}

/* framePath: the bridge, then each temple. */
static void frame_path(int which, const float L[2], const float R[2], float bridge)
{
    const float *f = FRAMES[which];
    seg(&frame_segs[0], 'M', L[0] + f[0], L[1] + f[1] + bridge * f[2], 0, 0);
    seg(&frame_segs[1], 'Q', 0, L[1] + f[3] + bridge * f[4], R[0] - f[0], R[1] + f[1] + bridge * f[2]);
    seg(&frame_segs[2], 'M', L[0] - f[5], L[1] + f[6], 0, 0);
    seg(&frame_segs[3], 'L', L[0] - f[7], L[1] + f[8], 0, 0);
    seg(&frame_segs[4], 'M', R[0] + f[5], R[1] + f[6], 0, 0);
    seg(&frame_segs[5], 'L', R[0] + f[7], R[1] + f[8], 0, 0);
}

/* cordPoints: the dots evenly spaced by length along the quadratic (its length over MF_ACCESSORY_CORD_SAMPLES
 * chords), each a lone point (a round dot of the stroke's width); the bead's centre in bead[]. */
static void cord_path(const float R[2], float sway, float bead[2])
{
    const float rim = MF_ACCESSORY_CORD_RIM_DEG * MC_DEG;
    const float p0[2] = {R[0] + MF_ACCESSORY_LENS_ROUND_R * cosf(rim), R[1] + MF_ACCESSORY_LENS_ROUND_R * sinf(rim)};
    const float p1[2] = {R[0] + MF_ACCESSORY_CORD_CTL_X + sway * MF_ACCESSORY_CORD_CTL_SWING, R[1] + MF_ACCESSORY_CORD_CTL_Y};
    const float p2[2] = {R[0] + MF_ACCESSORY_CORD_END_X + sway * MF_ACCESSORY_CORD_END_SWING,
                         R[1] + MF_ACCESSORY_CORD_END_Y - fabsf(sway) * MF_ACCESSORY_CORD_END_LIFT};
    float px[MF_ACCESSORY_CORD_SAMPLES + 1], py[MF_ACCESSORY_CORD_SAMPLES + 1], len[MF_ACCESSORY_CORD_SAMPLES + 1];
    for (int i = 0; i <= MF_ACCESSORY_CORD_SAMPLES; i++) {
        const float t = (float)i / MF_ACCESSORY_CORD_SAMPLES, u = 1 - t;
        px[i] = u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0];
        py[i] = u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1];
        len[i] = i ? len[i - 1] + sqrtf((px[i] - px[i - 1]) * (px[i] - px[i - 1]) + (py[i] - py[i - 1]) * (py[i] - py[i - 1])) : 0;
    }
    const float total = len[MF_ACCESSORY_CORD_SAMPLES];
    int at = 0;
    for (int j = 0; j < MF_ACCESSORY_CORD_DOTS; j++) {
        const float s = total * (float)j / MF_ACCESSORY_CORD_DOTS;
        while (at < MF_ACCESSORY_CORD_SAMPLES - 1 && len[at + 1] < s) at++;
        const float span = len[at + 1] - len[at], t = span > 0 ? (s - len[at]) / span : 0;
        seg(&cord_segs[j], 'M', px[at] + (px[at + 1] - px[at]) * t, py[at] + (py[at + 1] - py[at]) * t, 0, 0);
    }
    bead[0] = p2[0];
    bead[1] = p2[1] + MF_ACCESSORY_CORD_BEAD_DROP;
}

/* A round lens: tinted, rimmed in the main colour, glared. */
static void round_lens(mc_accface_part_t *p, float rim)
{
    circle(p, 0, 0, MF_ACCESSORY_LENS_ROUND_R, 1, 0, MC_PAINT_LENS, MIND_CUBO_SLOT_EYES);
    circle(p, 0, 0, MF_ACCESSORY_LENS_ROUND_R, 0, rim, MC_PAINT_MAIN, MIND_CUBO_SLOT_EYES);
    path(p, PATH_GLARE, COUNT(PATH_GLARE), 0, MF_ACCESSORY_STROKE_GLARE, MC_PAINT_GLARE, MIND_CUBO_SLOT_EYES);
}

static void sun_lens(mc_accface_part_t *p)
{
    path(p, PATH_LENS_SUN, COUNT(PATH_LENS_SUN), 1, MF_ACCESSORY_STROKE_SUN_RIM, MC_PAINT_MAIN, MIND_CUBO_SLOT_EYES);
    path(p, PATH_SUN_SHINE, COUNT(PATH_SUN_SHINE), 0, MF_ACCESSORY_STROKE_SHINE, MC_PAINT_SHINE, MIND_CUBO_SLOT_EYES);
}

int mc_accface_parts(const mind_cubo_dress_t *d, const float look_l[2], const float look_r[2], mc_accface_part_t out[MC_ACC_PARTS])
{
    int n = 0;
    float t[6], u[6], v[6];
    const int face = face_kind(d->face), eyes = face_kind(d->eyes);
    if (face >= ACC_MANILLAR) {
        const mind_cubo_seg_t *segs = face == ACC_MANILLAR ? PATH_MANILLAR : face == ACC_MORSA ? PATH_MORSA : PATH_BIGOTITO;
        const uint16_t nseg = face == ACC_MANILLAR ? COUNT(PATH_MANILLAR) : face == ACC_MORSA ? COUNT(PATH_MORSA) : COUNT(PATH_BIGOTITO);
        float base[6];
        translate(0, MF_ACCESSORY_MOUSTACHE_Y + d->moustache[0], t);
        scale(d->moustache[2] * MF_ACCESSORY_MOUSTACHE_SCALE, MF_ACCESSORY_MOUSTACHE_SCALE, u);
        mul(t, u, base);
        for (int side = 1; side >= -1; side -= 2) {
            mc_accface_part_t *p = &out[n++];
            p->nshapes = 0;
            scale((float)side, 1, t);
            rotate(-d->moustache[1], u);
            mul(t, u, v);
            mul(base, v, p->m);
            path(p, segs, nseg, 1, 0, MC_PAINT_MAIN, MIND_CUBO_SLOT_FACE);
        }
    }
    if (eyes < ACC_GAFAS || eyes > ACC_MONOCLE) return n;
    const float *g = d->glasses;
    float G[6];
    translate(g[3], g[0], t);
    rotate(g[2], u);
    mul(t, u, v);
    scale(g[1], g[1], t);
    mul(v, t, G);
    const float L[2] = {-MC_EYE_X + look_l[0] * MF_ACCESSORY_GLASSES_LOOK, MC_EYE_Y + look_l[1] * MF_ACCESSORY_GLASSES_LOOK};
    /* both lenses at the left eye's height: the eyes look up and down together (the scene's look_l[1]
     * and look_r[1] are the same ey), as lensCentres */
    const float R[2] = {MC_EYE_X + look_r[0] * MF_ACCESSORY_GLASSES_LOOK, MC_EYE_Y + look_l[1] * MF_ACCESSORY_GLASSES_LOOK};
#define LENS(p, at, tilt) do { translate((at)[0], (at)[1], t); rotate(tilt, u); mul(t, u, v); mul(G, v, (p)->m); (p)->nshapes = 0; } while (0)
    if (eyes == ACC_MONOCLE) {
        mc_accface_part_t *lens = &out[n++];
        LENS(lens, R, g[5]);
        round_lens(lens, MF_ACCESSORY_STROKE_MONOCULO_RIM);
        mc_accface_part_t *cord = &out[n++];
        memcpy(cord->m, G, sizeof G);
        cord->nshapes = 0;
        float bead[2];
        cord_path(R, d->sway, bead);
        path(cord, cord_segs, MF_ACCESSORY_CORD_DOTS, 0, 2 * MF_ACCESSORY_CORD_DOT_R, MC_PAINT_MAIN, MIND_CUBO_SLOT_EYES);
        circle(cord, bead[0], bead[1], MF_ACCESSORY_CORD_BEAD_R, 1, 0, MC_PAINT_MAIN, MIND_CUBO_SLOT_EYES);
        return n;
    }
    const bool sun = eyes == ACC_SUN;
    for (int i = 0; i < 2; i++) {
        mc_accface_part_t *lens = &out[n++];
        LENS(lens, i ? R : L, i ? g[5] : g[4]);
        if (sun) sun_lens(lens); else round_lens(lens, MF_ACCESSORY_STROKE_GAFAS_RIM);
    }
#undef LENS
    mc_accface_part_t *frame = &out[n++];
    memcpy(frame->m, G, sizeof G);
    frame->nshapes = 0;
    frame_path(sun ? 1 : 0, L, R, g[6]);
    path(frame, frame_segs, 6, 0, sun ? MF_ACCESSORY_STROKE_SUN_FRAME : MF_ACCESSORY_STROKE_GAFAS_FRAME, MC_PAINT_MAIN, MIND_CUBO_SLOT_EYES);
    return n;
}
