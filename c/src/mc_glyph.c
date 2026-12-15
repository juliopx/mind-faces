/*
 * The MindEmotions as drawings (cubeDrawings.ts EYES, MOUTHS, eyeDrawing, mouthDrawing,
 * faceDrawing) and the talking mouth (cubeMouth.ts cubeMouthShapes, prepareMouth, mouthFrame).
 * Eyes live in a 24-unit box, the mouth in 18, centred on (0, 0). Every one of the web's 50 eye
 * characters and 21 mouth characters is drawn; a character without a drawing (the web sets it as
 * text in the app's font) is not drawn here.
 */
#include "mc_internal.h"

#include <stdio.h>
#include <string.h>

#define STROKE MF_STROKE
/* A mouth drawing has a handful of segments; its samples (16 per segment) fit here. */
#define MC_MOUTH_MAX_SAMPLES (12 * MC_MOUTH_SAMPLES + 1)

/* ── Builders (the web's ln, fl, dot, ring, outline) ──────────────────────────────────────── */

static mind_cubo_shape_t *new_shape(mind_cubo_part_t *p)
{
    if (p->nshapes >= MIND_CUBO_MAX_SHAPES) return NULL;
    mind_cubo_shape_t *s = &p->shapes[p->nshapes++];
    memset(s, 0, sizeof *s);
    return s;
}

static void path_shape(mind_cubo_part_t *p, const char *d, bool fill, float stroke, bool cap)
{
    mind_cubo_shape_t *s = new_shape(p);
    if (!s) return;
    s->kind = MC_SHAPE_PATH;
    s->fill = fill;
    s->stroke = stroke;
    s->round_cap = cap;
    s->seg0 = p->nsegs;
    mc_path_parse(p, d);
    s->nseg = (uint16_t)(p->nsegs - s->seg0);
}

static void ln(mind_cubo_part_t *p, const char *d) { path_shape(p, d, false, STROKE, true); }
static void fl(mind_cubo_part_t *p, const char *d) { path_shape(p, d, true, 0, false); }
static void outline(mind_cubo_part_t *p, const char *d, float w, bool cap) { path_shape(p, d, false, w, cap); }

static void ellipse(mind_cubo_part_t *p, float cx, float cy, float rx, float ry, bool fill, float stroke)
{
    mind_cubo_shape_t *s = new_shape(p);
    if (!s) return;
    s->kind = MC_SHAPE_ELLIPSE;
    s->fill = fill;
    s->stroke = stroke;
    s->cx = cx; s->cy = cy; s->rx = rx; s->ry = ry;
}

static void dot(mind_cubo_part_t *p, float r, float x, float y) { ellipse(p, x, y, r, r, true, 0); }
static void ring(mind_cubo_part_t *p, float r, float w, float x, float y) { ellipse(p, x, y, r, r, false, w); }

/* A rect with corner radius as a path (SVG's rect: x, y, width, height, rx = ry). */
static void rect(mind_cubo_part_t *p, float x, float y, float w, float h, float r, bool fill, float stroke)
{
    char d[640]; /* 22 numbers of up to 13 characters, and the commands */
    snprintf(d, sizeof d,
             "M%g,%g H%g A%g,%g 0 0 1 %g,%g V%g A%g,%g 0 0 1 %g,%g H%g A%g,%g 0 0 1 %g,%g V%g A%g,%g 0 0 1 %g,%gZ",
             x + r, y, x + w - r, r, r, x + w, y + r, y + h - r, r, r, x + w - r, y + h,
             x + r, r, r, x, y + h - r, y + r, r, r, x + r, y);
    path_shape(p, d, fill, stroke, false);
}

/* star(n, ro, ri, rot = -90): points toFixed(2), joined by L, closed. */
static void star_path(char *d, size_t cap, int n, float ro, float ri)
{
    size_t len = 0;
    for (int i = 0; i < n * 2; i++) {
        double a = (-90.0 + (i * 180.0) / n) * M_PI / 180.0;
        double r = i % 2 ? ri : ro;
        int k = snprintf(d + len, cap - len, "%s%.2f,%.2f", i ? "L" : "M", r * cos(a), r * sin(a));
        if (k < 0 || (size_t)k >= cap - len) { d[cap - 1] = '\0'; return; } /* cut short: never past cap */
        len += (size_t)k;
    }
    snprintf(d + len, cap - len, "Z");
}

static void sparkle_path(char *d, size_t cap, double r)
{
    double k = r * 0.16;
    snprintf(d, cap, "M0,%g Q%g,%g %g,0 Q%g,%g 0,%g Q%g,%g %g,0 Q%g,%g 0,%gZ",
             -r, k, -k, r, k, k, r, -k, k, -r, -k, -k, -r);
}

/* The spiral (꩜): a from 0 to 5pi in steps of 0.2 (accumulated, as the web's loop), r = 1 + 0.6a. */
static void spiral_path(char *d, size_t cap)
{
    size_t len = 0;
    int i = 0;
    for (double a = 0; a <= M_PI * 5; a += 0.2, i++) {
        double r = 1 + a * 0.6;
        len += (size_t)snprintf(d + len, cap - len, "%s%.2f,%.2f", i ? "L" : "M", r * cos(a), r * sin(a));
        if (len + 32 >= cap) break;
    }
}

#define HAPPY "M-8,3 Q0,-9 8,3"
#define CLOSED "M-8,-3 Q0,8 8,-3"

/* The last shape drawn is the eye's brow: sunglasses leave it (cubeDrawings.ts asBrow). */
static void as_brow(mind_cubo_part_t *p) { if (p->nshapes > 0) p->shapes[p->nshapes - 1].brow = 1; }

static void brow(mind_cubo_part_t *p, bool acute) { ln(p, acute ? "M-4,-15 L6,-19" : "M-6,-19 L4,-15"); as_brow(p); }

static void accented(mind_cubo_part_t *p, bool acute)
{
    ellipse(p, 0, 2, 5.6f, 7.4f, false, STROKE);
    ln(p, acute ? "M-1.5,-9.5 L3,-14.5" : "M-3,-14.5 L1.5,-9.5");
    as_brow(p);
}

/* One drawing per eye character (the web's EYES). Returns false when there is none. */
static bool build_eye(mind_cubo_part_t *p, uint32_t cp)
{
    char d[1600];
    bool blink = true;
    switch (cp) {
    case 0x2022: dot(p, 9, 0, 0); break;                     /* • */
    case 0x30FB: dot(p, 6.5f, 0, 0); break;                  /* ・ */
    case 0x002E: dot(p, 5, 0, 3); break;                     /* . */
    case 0x00B0: ring(p, 6, 3.6f, 0, -3); break;             /* ° */
    case 0x006F: ring(p, 6.5f, 3.8f, 0, 0); break;           /* o */
    case 0x004F: ring(p, 9, 3.8f, 0, 0); break;              /* O */
    case 0x25CB: ring(p, 9.5f, 3.6f, 0, 0); break;           /* ○ */
    case 0x2299: ring(p, 9.5f, 3.4f, 0, 0); dot(p, 4, 0, 0); break;       /* ⊙ */
    case 0x0298: ring(p, 9.5f, 3.4f, 0, 0); dot(p, 3.2f, 0, 0); break;    /* ʘ */
    case 0x25C9: ring(p, 10, 3, 0, 0); dot(p, 6.2f, 0, 0); break;         /* ◉ */
    case 0x25D4: ring(p, 9.5f, 3.2f, 0, 0); dot(p, 4.6f, 3, -3.4f); break; /* ◔ */
    case 0x2686: ring(p, 9.5f, 3.2f, 0, 0); dot(p, 3.8f, -4.4f, 0); break; /* ⚆ */
    case 0x1D54: ln(p, HAPPY); blink = false; break;                     /* ᵔ */
    case 0x005E: ln(p, "M-8,4 L0,-5 L8,4"); blink = false; break;        /* ^ */
    case 0x1D55: case 0x25E1: case 0x1D17: ln(p, CLOSED); blink = false; break; /* ᵕ ◡ ᴗ */
    case 0x0075: ln(p, "M-8,-5 Q-8,7 0,7 Q8,7 8,-5"); blink = false; break; /* u */
    case 0x02D8: ln(p, "M-6,-6 Q0,1 6,-6"); blink = false; break;        /* ˘ */
    case 0x002D: ln(p, "M-8,0 L8,0"); blink = false; break;              /* - */
    case 0x007E: ln(p, "M-9,0 Q-4.5,-6 0,0 T9,0"); blink = false; break; /* ~ */
    case 0x02C3: case 0x003E: ln(p, "M-6,-7 L6,0 L-6,7"); blink = false; break; /* ˃ > */
    case 0x02C2: case 0x003C: ln(p, "M6,-7 L-6,0 L6,7"); blink = false; break;  /* ˂ < */
    case 0x15D2: ln(p, "M-8,-8 L7,0 L-8,8 M-8,0 L2,0"); blink = false; break;  /* ᗒ */
    case 0x15D5: ln(p, "M8,-8 L-7,0 L8,8 M8,0 L-2,0"); blink = false; break;   /* ᗕ */
    case 0x2727: sparkle_path(d, sizeof d, 11); outline(p, d, 3.2f, false); blink = false; break; /* ✧ */
    case 0x2726: sparkle_path(d, sizeof d, 11.5); fl(p, d); blink = false; break;                /* ✦ */
    case 0x2606: star_path(d, sizeof d, 5, 11, 4.8f); outline(p, d, 3.2f, false); blink = false; break; /* ☆ */
    case 0x2661: fl(p, "M0,9 C-14,0 -10,-12 0,-5 C10,-12 14,0 0,9Z"); blink = false; break;       /* ♡ */
    case 0x00F2: accented(p, false); break;                  /* ò */
    case 0x00F3: accented(p, true); break;                   /* ó */
    case 0x00AC: ln(p, "M-9,-2 L7,-2 L7,6"); blink = false; break;       /* ¬ */
    case 0xA20D: ln(p, CLOSED); ln(p, "M-6,4 L-8,8 M0,5.5 L0,10 M6,4 L8,8"); blink = false; break; /* ꈍ */
    case 0x3186: ln(p, "M-10,-6 L10,-6"); dot(p, 6, 0, 2); break;        /* ㆆ */
    case 0x0CA0: ln(p, "M-10,-11 L10,-11"); ring(p, 8, 3.4f, 0, 1); dot(p, 3.4f, 0, 1); break; /* ಠ */
    case 0x0CA5: ring(p, 8, 3.4f, 0, -1); dot(p, 3.2f, 0, -1); ln(p, "M-4,9 L-4,15 M4,9 L4,15"); break; /* ಥ */
    case 0x0054: ln(p, "M-9,-6 L9,-6 M0,-6 L0,10"); blink = false; break; /* T */
    case 0x3160: ln(p, "M-9,-5 L9,-5 M-4,-5 L-4,9 M4,-5 L4,9"); blink = false; break; /* ㅠ */
    case 0x0078: ln(p, "M-7,-7 L7,7 M7,-7 L-7,7"); blink = false; break; /* x */
    case 0x0058: ln(p, "M-8,-8 L8,8 M8,-8 L-8,8"); blink = false; break; /* X */
    case 0x002B: ln(p, "M-8,0 L8,0 M0,-8 L0,8"); blink = false; break;   /* + */
    case 0x002A: ln(p, "M0,-9 L0,9 M-7.8,-4.5 L7.8,4.5 M-7.8,4.5 L7.8,-4.5"); blink = false; break; /* * */
    case 0x0024: ln(p, "M6,-6 Q6,-9 0,-9 Q-7,-9 -7,-4 Q-7,0 0,0 Q7,0 7,4 Q7,9 0,9 Q-6,9 -6,6 M0,-12 L0,12");
        blink = false; break;                                /* $ */
    case 0x25E3: fl(p, "M-9,-8 L-9,8 L9,8Z"); blink = false; break;      /* ◣ */
    case 0x25E2: fl(p, "M9,-8 L9,8 L-9,8Z"); blink = false; break;       /* ◢ */
    case 0x25A3: rect(p, -9, -9, 18, 18, 3, false, 3.4f); rect(p, -4, -4, 8, 8, 1.5f, true, 0); break; /* ▣ */
    case 0xAA5C: spiral_path(d, sizeof d); outline(p, d, 3, true); blink = false; break;           /* ꩜ */
    case 0x2A4C: ln(p, "M-9,-7 L9,-7 M-5,-7 L-5,1 Q-5,7.5 0,7.5 Q5,7.5 5,1 L5,-7"); blink = false; break; /* ⩌ */
    default: return false;
    }
    p->blinks = blink;
    return true;
}

/* One drawing per mouth character (the web's MOUTHS); a circle is drawn as the ellipse it is
 * (cubeMouthShapes) so it can open into an oval. */
static bool build_mouth(mind_cubo_part_t *p, uint32_t cp)
{
    switch (cp) {
    case 0x1D17: ln(p, "M-7,-1 Q0,5 7,-1"); break;                        /* ᴗ */
    case 0x203F: ln(p, "M-8,-1 Q0,6 8,-1"); break;                        /* ‿ */
    case 0x15DC: fl(p, "M-8,-4 L8,-4 Q8,8 0,8 Q-8,8 -8,-4Z"); break;      /* ᗜ */
    case 0x25BD: fl(p, "M-7,-4 L7,-4 Q1,7 0,7 Q-1,7 -7,-4Z"); break;      /* ▽ */
    case 0x005F: ln(p, "M-5,2 L5,2"); break;                              /* _ */
    case 0x002E: ellipse(p, 0, 0, 2.8f, 2.8f, true, 0); break;            /* . */
    case 0x006F: ellipse(p, 0, 0, 4.2f, 4.2f, false, 3.4f); break;        /* o */
    case 0x002D: case 0x058A: ln(p, "M-4,0 L4,0"); break;                 /* - ֊ */
    case 0x007E: ln(p, "M-7,0 Q-3.5,-4 0,0 T7,0"); break;                 /* ~ */
    case 0xFE35: ln(p, "M-7,4 Q0,-4 7,4"); break;                         /* ︵ */
    case 0xFE3F: ln(p, "M-9,4 L0,-1 L9,4"); break;                        /* ︿ */
    case 0xFE39: ln(p, "M-7,4 L-5,-1 L5,-1 L7,4"); break;                 /* ︹ */
    case 0xFE4F: ln(p, "M-8,1 Q-6,-2 -4,1 T0,1 T4,1 T8,1"); break;        /* ﹏ */
    case 0xFECC: ln(p, "M-7,-2 Q-3.5,5 0,-1 Q3.5,5 7,-2"); break;         /* ﻌ */
    case 0x2A4A: ln(p, "M-8,-2 Q-4,6 0,-1 Q4,6 8,-2"); break;             /* ⩊ */
    case 0x2083: ln(p, "M-1,-5 Q4,-4 0,0 Q4,4 -1,5"); break;              /* ₃ */
    case 0x1BC5: ln(p, "M-8,3 C-9,-3 -3,-5 0,-1 C3,-5 9,-3 8,3 C7,6.5 -7,6.5 -8,3Z"); break; /* ᯅ */
    case 0x3001: case 0xFF64: ln(p, "M-1,-3 L2,3"); break;                /* 、 ､ */
    case 0x15DD: ellipse(p, 0, 1, 4.6f, 6.2f, true, 0); break;            /* ᗝ */
    default: return false;
    }
    return true;
}

/* ── Bounding boxes ───────────────────────────────────────────────────────────────────────── */

static void box_add(float b[4], float x, float y)
{
    if (x < b[0]) b[0] = x;
    if (y < b[1]) b[1] = y;
    if (x > b[2]) b[2] = x;
    if (y > b[3]) b[3] = y;
}

/* The geometry's box (no stroke): an SVG fill-box, from the curves sampled densely. */
static void shape_geometry_box(const mind_cubo_part_t *p, const mind_cubo_shape_t *s, float b[4])
{
    if (s->kind == MC_SHAPE_ELLIPSE) {
        box_add(b, s->cx - s->rx, s->cy - s->ry);
        box_add(b, s->cx + s->rx, s->cy + s->ry);
        return;
    }
    /* One segment at a time, 64 samples each (never above the true extrema by more than a hair). */
    const mind_cubo_seg_t *seg = &p->segs[s->seg0];
    float xs[65], ys[65];
    float cx = 0, cy = 0, sx = 0, sy = 0;
    for (int i = 0; i < s->nseg; i++) {
        mind_cubo_seg_t one[2];
        one[0].op = 'M'; one[0].p[0] = cx; one[0].p[1] = cy;
        one[1] = seg[i];
        if (seg[i].op == 'Z') { one[1].op = 'L'; one[1].p[0] = sx; one[1].p[1] = sy; }
        if (seg[i].op == 'M') { sx = seg[i].p[0]; sy = seg[i].p[1]; box_add(b, sx, sy); cx = sx; cy = sy; continue; }
        int n = mc_sample_segments(one, 2, 64, xs, ys, 65);
        for (int k = 0; k < n; k++) box_add(b, xs[k], ys[k]);
        cx = xs[n - 1]; cy = ys[n - 1];
    }
}

static void finish_part(mind_cubo_part_t *p)
{
    float b[4] = {1e9f, 1e9f, -1e9f, -1e9f};
    for (int i = 0; i < p->nshapes; i++) shape_geometry_box(p, &p->shapes[i], b);
    if (b[0] > b[2]) { b[0] = b[1] = b[2] = b[3] = 0; }
    memcpy(p->bbox, b, sizeof b);
}

/* prepareMouth: how each shape opens. */
static void prepare_mouth(mind_cubo_part_t *p)
{
    MC_COLD static float xs[MC_MOUTH_MAX_SAMPLES], ys[MC_MOUTH_MAX_SAMPLES];
    for (int i = 0; i < p->nshapes; i++) {
        mind_cubo_shape_t *s = &p->shapes[i];
        if (s->kind == MC_SHAPE_ELLIPSE) { s->mouth_kind = MC_MOUTH_ELLIPSE; continue; }
        const mind_cubo_seg_t *seg = &p->segs[s->seg0];
        int n = mc_sample_segments(seg, s->nseg, MC_MOUTH_SAMPLES, xs, ys, (int)(sizeof xs / sizeof xs[0]));
        float b[4] = {1e9f, 1e9f, -1e9f, -1e9f};
        for (int k = 0; k < n; k++) box_add(b, xs[k], ys[k]);
        memcpy(s->box, b, sizeof b);
        float w = b[2] - b[0], h = b[3] - b[1];
        if (!(w > 0) && !(h > 0)) { s->mouth_kind = MC_MOUTH_STATIC; continue; }
        int moves = 0;
        bool closed = false;
        for (int k = 0; k < s->nseg; k++) {
            if (seg[k].op == 'M') moves++;
            if (seg[k].op == 'Z') closed = true;
        }
        bool lips = !s->fill && !closed && moves == 1 && s->nseg > 0 && seg[0].op == 'M' && w >= h;
        s->mouth_kind = lips ? MC_MOUTH_LINE : MC_MOUTH_STRETCH;
    }
}

/* ── Graphemes ────────────────────────────────────────────────────────────────────────────── */

static bool is_extend(uint32_t c)
{
    return (c >= 0x0300 && c <= 0x036F) || (c >= 0x1AB0 && c <= 0x1AFF) || (c >= 0x1DC0 && c <= 0x1DFF)
        || (c >= 0x20D0 && c <= 0x20FF) || (c >= 0xFE20 && c <= 0xFE2F) || (c >= 0xFE00 && c <= 0xFE0F)
        || c == 0x200D;
}

typedef mc_grapheme_t grapheme_t;

int mc_graphemes(const char *s, mc_grapheme_t *out, int cap)
{
    int n = 0;
    uint32_t cp;
    int len;
    while ((len = mc_utf8_next(s, &cp)) > 0) {
        s += len;
        if (is_extend(cp) && n > 0) {
            grapheme_t *g = &out[n - 1];
            if (g->nmarks < 4) g->marks[g->nmarks] = cp;
            g->nmarks++;
            continue;
        }
        if (n < cap) { out[n].base = cp; out[n].nmarks = 0; }
        n++;
    }
    return n;
}

bool mc_grapheme_has_mark(const mc_grapheme_t *g, uint32_t m)
{
    for (int i = 0; i < g->nmarks && i < 4; i++) if (g->marks[i] == m) return true;
    return false;
}

/* eyeDrawing: a grave or acute accent is a round eye under an angled brow (•̀ •́). NFC composes
 * o + accent into ò / ó (drawn as such); any other Latin letter with an accent composes into a
 * letter without a drawing. */
static void make_eye(mind_cubo_part_t *p, const grapheme_t *g)
{
    memset(p, 0, sizeof *p);
    bool grave = mc_grapheme_has_mark(g, 0x0300), acute = mc_grapheme_has_mark(g, 0x0301);
    if (g->nmarks > 0) {
        bool latin = (g->base >= 'A' && g->base <= 'Z') || (g->base >= 'a' && g->base <= 'z');
        if (latin && g->base == 'o' && g->nmarks == 1 && (grave || acute)) {
            p->drawn = build_eye(p, grave ? 0x00F2 : 0x00F3);
        } else if (latin) {
            p->drawn = false;
        } else if (grave || acute) {
            dot(p, 8.5f, 0, 2);
            brow(p, acute && !grave ? true : false);
            p->blinks = true;
            p->drawn = true;
        } else {
            p->drawn = build_eye(p, g->base);
        }
    } else {
        p->drawn = build_eye(p, g->base);
    }
    if (!p->drawn) { p->nshapes = 0; p->nsegs = 0; p->blinks = false; }
    finish_part(p);
}

static void make_mouth(mind_cubo_part_t *p, const grapheme_t *g)
{
    memset(p, 0, sizeof *p);
    p->drawn = g->nmarks == 0 && build_mouth(p, g->base);
    if (!p->drawn) { p->nshapes = 0; p->nsegs = 0; }
    finish_part(p);
    prepare_mouth(p);
}

bool mind_cubo_glyph_set(mind_cubo_glyph_t *glyph, const char *utf8)
{
    grapheme_t g[4];
    static uint32_t versions;
    int n = mc_graphemes(utf8 ? utf8 : "", g, 4);
    memset(glyph, 0, sizeof *glyph);
    glyph->version = ++versions;
    if (n != 3) return false;
    glyph->parts = true;
    make_eye(&glyph->left, &g[0]);
    make_mouth(&glyph->mouth, &g[1]);
    make_eye(&glyph->right, &g[2]);
    return true;
}

/* ── The talking mouth (cubeMouth.ts mouthFrame) ──────────────────────────────────────────── */

static void press_point(const float box[4], float press, float *x, float *y)
{
    float cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2;
    float sx = 1 - MC_MOUTH_PRESS_NARROW * press, sy = 1 - MC_MOUTH_PRESS_FLAT * press;
    *x = cx + (*x - cx) * sx;
    *y = cy + (*y - cy) * sy;
}

static int npoints(char op) { return op == 'M' || op == 'L' ? 1 : op == 'Q' ? 2 : op == 'C' ? 3 : 0; }

/* The lower hull of points, y down (the function bulging downwards nowhere above them). */
typedef struct { int n; float x[MC_MOUTH_MAX_SAMPLES], y[MC_MOUTH_MAX_SAMPLES]; } hull_t;

static void lower_hull(const float *xs, const float *ys, int n, hull_t *h)
{
    MC_COLD static int idx[MC_MOUTH_MAX_SAMPLES];
    for (int i = 0; i < n; i++) idx[i] = i;
    /* Insertion sort: x ascending, then y descending (the lowest point per x first); stable. */
    for (int i = 1; i < n; i++) {
        int v = idx[i], j = i - 1;
        while (j >= 0 && (xs[idx[j]] > xs[v] || (xs[idx[j]] == xs[v] && ys[idx[j]] < ys[v]))) {
            idx[j + 1] = idx[j];
            j--;
        }
        idx[j + 1] = v;
    }
    h->n = 0;
    for (int i = 0; i < n; i++) {
        float px = xs[idx[i]], py = ys[idx[i]];
        if (h->n && h->x[h->n - 1] == px) continue;
        while (h->n >= 2) {
            float ax = h->x[h->n - 2], ay = h->y[h->n - 2], bx = h->x[h->n - 1], by = h->y[h->n - 1];
            float cross = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
            if (cross >= 0) h->n--; else break;
        }
        h->x[h->n] = px; h->y[h->n] = py; h->n++;
    }
}

static float hull_at(const hull_t *h, float x)
{
    if (x <= h->x[0]) return h->y[0];
    for (int i = 1; i < h->n; i++) {
        if (x <= h->x[i]) return h->y[i - 1] + (h->y[i] - h->y[i - 1]) * (x - h->x[i - 1]) / (h->x[i] - h->x[i - 1]);
    }
    return h->y[h->n - 1];
}

static void push_seg(mind_cubo_part_t *out, const mind_cubo_seg_t *s)
{
    if (out->nsegs < MIND_CUBO_MAX_SEGS) out->segs[out->nsegs++] = *s;
}

void mc_mouth_frame(const mind_cubo_part_t *mouth, float open, float press, mind_cubo_part_t *out)
{
    MC_COLD static float xs[MC_MOUTH_MAX_SAMPLES], ys[MC_MOUTH_MAX_SAMPLES];
    MC_COLD static hull_t hull;
    MC_COLD static mind_cubo_seg_t upper[MIND_CUBO_MAX_SEGS];
    const int cap = (int)(sizeof xs / sizeof xs[0]);

    out->nshapes = mouth->nshapes;
    out->drawn = mouth->drawn;
    out->blinks = false;
    memcpy(out->bbox, mouth->bbox, sizeof out->bbox);
    out->nsegs = 0;
    float depth = MC_MOUTH_OPEN_DEPTH * open;
    for (int i = 0; i < mouth->nshapes; i++) {
        const mind_cubo_shape_t *src = &mouth->shapes[i];
        mind_cubo_shape_t *dst = &out->shapes[i];
        *dst = *src;
        if (src->mouth_kind == MC_MOUTH_ELLIPSE) {
            dst->rx = src->rx * (1 - MC_MOUTH_PRESS_NARROW * press) + depth * MC_MOUTH_OVAL_WIDEN;
            dst->ry = src->ry * (1 - MC_MOUTH_PRESS_FLAT * press) + depth / 2;
            dst->cy = src->cy + depth / 2;
            continue;
        }
        dst->seg0 = out->nsegs;
        const mind_cubo_seg_t *seg = &mouth->segs[src->seg0];
        int nseg = src->nseg;
        if (src->mouth_kind == MC_MOUTH_STATIC) {
            for (int k = 0; k < nseg; k++) push_seg(out, &seg[k]);
            dst->nseg = (uint16_t)(out->nsegs - dst->seg0);
            continue;
        }
        /* The pressed (or plain) segments: an affine map, exact on the control points. */
        for (int k = 0; k < nseg && k < MIND_CUBO_MAX_SEGS; k++) {
            upper[k] = seg[k];
            if (press > 0)
                for (int j = 0; j < npoints(seg[k].op); j++)
                    press_point(src->box, press, &upper[k].p[2 * j], &upper[k].p[2 * j + 1]);
        }
        if (src->mouth_kind == MC_MOUTH_STRETCH) {
            if (depth > 0) {
                float top = src->box[1], h = src->box[3] - src->box[1];
                float kk = h > 0 ? 1 + depth / h : 1;
                for (int k = 0; k < nseg; k++)
                    for (int j = 0; j < npoints(upper[k].op); j++)
                        upper[k].p[2 * j + 1] = top + (upper[k].p[2 * j + 1] - top) * kk;
            }
            for (int k = 0; k < nseg; k++) push_seg(out, &upper[k]);
            dst->nseg = (uint16_t)(out->nsegs - dst->seg0);
            continue;
        }
        /* A line: closed below 1e-3; else a filled outline along the upper lip and back along a
         * lower lip that leaves it towards its lower hull and drops by a parabola. */
        for (int k = 0; k < nseg; k++) push_seg(out, &upper[k]);
        if (open >= 1e-3f) {
            int n = mc_sample_segments(upper, nseg, MC_MOUTH_SAMPLES, xs, ys, cap);
            float minx = 1e9f, maxx = -1e9f;
            for (int k = 0; k < n; k++) { if (xs[k] < minx) minx = xs[k]; if (xs[k] > maxx) maxx = xs[k]; }
            float cx = (minx + maxx) / 2, hw = (maxx - minx) / 2;
            lower_hull(xs, ys, n, &hull);
            float o = open < 1 ? open : 1;
            for (int k = n - 1; k >= 0; k--) {
                float x = xs[k], t = hw > 0 ? (x - cx) / hw : 0;
                float drop = 1 - t * t;
                float y = ys[k] + o * (hull_at(&hull, x) - ys[k]) + depth * (drop > 0 ? drop : 0);
                mind_cubo_seg_t l = {'L', {x, y, 0, 0, 0, 0}};
                push_seg(out, &l);
            }
            mind_cubo_seg_t z = {'Z', {0, 0, 0, 0, 0, 0}};
            push_seg(out, &z);
            dst->fill = 1;
        }
        dst->nseg = (uint16_t)(out->nsegs - dst->seg0);
    }
}
