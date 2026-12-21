/*
 * The software renderer. A frame is PREPARED once (the cube's hull and faces, the face plane's
 * transform, the feature shapes flattened and binned into screen tiles), then its rows are
 * RENDERED straight into the target, pixel by pixel, every layer composited in registers (no
 * intermediate buffer; rows can be split between the two cores). Every edge is antialiased from a
 * distance field evaluated at the pixel centre:
 *
 *   - the HULL (cubeGeometry hullPath): the projected cube's convex hull, shrunk so that at rest it
 *     is the rounded hexagon of `half`, grown by the corner radius — a convex polygon (+) a disk, so
 *     its exact signed distance is the polygon's distance minus the radius. Per row, half-planes
 *     give the run that is surely inside (the polygon, its edges pushed out by r - 0.5 px and its
 *     corners cut by the chord of the rounding) and the run that is surely outside; only the thin
 *     band between them evaluates the distance.
 *   - the LIGHT AND SHADE (shadeFaces): the visible faces of the sharp cube, back to front, a flat
 *     tone and a sheen each, clipped to the hull (coverage x hull coverage). No blur (a design decision).
 *   - the FACE: each pixel is mapped back through the face plane's CSS transform (translate, with
 *     the spin's drop; perspective; rotateX/Y/Z, with the spin's wobble: a homography), the part's placement, its saccade and its blink, into
 *     the drawing's own units, where the shapes are exact: circles analytically, paths as
 *     polylines flattened to 0.1 px. The coverage uses the pixel-space gradient of the distance
 *     (the transform's Jacobian), so a squashed (blinking) or foreshortened shape keeps crisp,
 *     correctly weighted edges; strokes use the box-filter overlap of the stroke's band, so a
 *     hairline is never over-weighted.
 *
 * Interior pixels (inside the hull, fully inside or outside each shaded face, away from the
 * features) are one cached colour, so the cost goes to edges and features only.
 *
 * Compositing is the reference browser's: src-over in sRGB at 8 bits per channel with Skia's
 * rounding (see `over`); each eye shape at the feature's alpha (0.92); the mouth as one layer (its
 * fill and stroke unioned) at 0.92; the face's dip (`face_opacity`) multiplies both.
 *
 * Concurrency: one prepared frame per process (module state). `mind_cubo_render_rows` only reads
 * it, so two tasks may render disjoint row ranges of the same prepared frame at once.
 */
#include "mc_internal.h"

#include <string.h>

#define MC_MAX_PREP 28 /* the features' 18 and the most accessory shapes at once (a moustache and glasses: 9) */
typedef char mc_max_prep_fits[MC_MAX_PREP >= 3 * MIND_CUBO_MAX_SHAPES + 9 ? 1 : -1];
#ifndef MC_EDGE_POOL
#define MC_EDGE_POOL 512          /* the worst default glyph needs 228 at a 500-px box (321 at 2048), 379
                                   * in glasses and a moustache (617 at 2048: desktop/ raises it) */
#endif
#define MC_TILE 8
/* The tile pools are sized for the watch's boxes; a build for larger boxes raises them (desktop/,
 * with what its largest box needs). Full, a shape is not binned: the same pixels, slower. */
#ifndef MC_TILE_POOL
#define MC_TILE_POOL 1280         /* 418; 905 in eyewear and a moustache (host/tests.c: a fifth to spare) */
#endif
#ifndef MC_TILE_INDEX_POOL
#define MC_TILE_INDEX_POOL 4608   /* 3221; 3799 in eyewear and a moustache (16-bit indices: at most 65535) */
#endif
typedef char mc_tile_index_fits[MC_TILE_INDEX_POOL <= 65535 ? 1 : -1];
/* A filled path's edges by height (bin_winding): the winding at a point only asks the ones whose
 * heights hold it. Full, a shape asks them all: the same pixels, slower. */
#define MC_WIND_BANDS 8
#ifndef MC_WIND_POOL
#define MC_WIND_POOL 640          /* 408 in eyewear and a moustache (host/tests.c: a fifth to spare) */
#endif

/* The channels a pixel is composited in: R, G, B and, in a build with MC_ALPHA (the desktop
 * library), its alpha, composited exactly as a fourth colour channel whose every layer is 255 (so
 * it is the premultiplied alpha of the very same arithmetic, and each colour channel stays <= it).
 * Without MC_ALPHA the code is the watch's, unchanged. */
#ifdef MC_ALPHA
#define MC_CH 4
#else
#define MC_CH 3
#endif

/* Spans (on by default; MC_SPANS=0 or mind_cubo_set_spans(false) turns them off): per row, where
 * each feature shape's antialiased edge can fall and where the hull's rounded corners really are,
 * so the pixels away from them are filled as runs instead of evaluated one by one. The output is
 * the same pixel for pixel: a skipped pixel is one whose coverage is provably exactly 0 or 1. */
#ifndef MC_SPANS
#ifdef MC_NO_SKIP
#define MC_SPANS 0 /* every pixel evaluated: the reference the skips are checked against */
#else
#define MC_SPANS 1
#endif
#endif
static bool spans_on = MC_SPANS;
#ifndef MC_SPAN_POOL
#define MC_SPAN_POOL 64           /* the 32-pixel words of one row's danger masks, a bit per pixel of each shape
                                   * that asks for one (eyewear and a moustache at a 500-px box: 42 on the worst
                                   * row); a shape the pool has no room for is evaluated as without the spans */
#endif
/* "1" for the spans: deep in a stroke, band_cover's (d + 0.5) - (d - 0.5) and the union
 * f + s - f s land within a few ulps of 1 (1 +- 5e-7), not always on it; `over` gives the very
 * same 8-bit value for any coverage in [MC_ONE, 1] (the lerp moves by at most 255e-6 < 0.5 and
 * rounds to the full value), and so does the mouth's union of such values. */
#define MC_ONE (1.0f - 1e-6f)
#define MC_SHEEN_TONE 224.0f      /* the pale surround a mesh body mirrors when it turns */
#define MC_SHEEN_MOTION 2.2f      /* the sheen is whole from this share of the scene's motion on (the
                                   * WebGL prototype's: min(1, the turn's motion x 2.2)) */
#define MC_NOINLINE __attribute__((noinline))

#ifdef MC_STATS
/* Operation counts of the last frames (host profiling: the S3 estimate weighs them by cycles). */
unsigned long mc_stat_circle, mc_stat_path, mc_stat_edge, mc_stat_wind, mc_stat_hull, mc_stat_shade,
    mc_stat_px, mc_stat_run_px, mc_stat_black_px;
int mc_stat_span_words; /* the most words of MC_SPAN_POOL one row's danger masks took */
#define STAT(x) (x)
#else
#define STAT(x) ((void)0)
#endif

#ifdef MC_PROFILE
uint32_t mc_prof[MC_PROF_SLOTS];
#endif

/* ── Small geometry ───────────────────────────────────────────────────────────────────────── */

typedef struct { float x, y; } v2;

static inline float clamp01(float v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }

/* Squared distance from p to segment ab; the closest point's parameter in t (0..1). */
static inline float seg_dist2(float px, float py, float ax, float ay, float bx, float by, float *t)
{
    float dx = bx - ax, dy = by - ay;
    float l2 = dx * dx + dy * dy;
    float u = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
    u = u < 0 ? 0 : (u > 1 ? 1 : u);
    float qx = ax + u * dx - px, qy = ay + u * dy - py;
    *t = u;
    return qx * qx + qy * qy;
}

/* A half-plane n.p <= c, and a run [lo, hi] of x at a given y. */
typedef struct { float nx, ny, c, inx; } halfplane_t;

/* A flat colour's src-over terms that do not depend on the pixel (see `over`). */
typedef struct { int s[MC_CH]; int inv; int on; } layer_t; /* inx = 1/nx (0 when nx ~ 0) */

MC_HOT static void clip_run(const halfplane_t *h, int n, float y, float *lo, float *hi)
{
    for (int i = 0; i < n; i++) {
        float rhs = h[i].c - h[i].ny * y;
        if (h[i].inx == 0) {
            if (rhs < 0) { *lo = 1; *hi = 0; return; }
        } else if (h[i].nx > 0) {
            float v = rhs * h[i].inx;
            if (v < *hi) *hi = v;
        } else {
            float v = rhs * h[i].inx;
            if (v > *lo) *lo = v;
        }
    }
}

static void halfplanes_finish(halfplane_t *h, int n)
{
    for (int i = 0; i < n; i++) h[i].inx = fabsf(h[i].nx) < 1e-7f ? 0 : 1 / h[i].nx;
}

/* floor and ceil without the library (|v| < 2^30 after the clamps below) */
static inline int ifloor(float v) { int i = (int)v; return (float)i > v ? i - 1 : i; }
static inline int iceil(float v) { int i = (int)v; return (float)i < v ? i + 1 : i; }

/* Pixel columns whose centres lie in [lo, hi], clipped to [x0, x1). Empty: a > b. */
MC_HOT static void run_cols(float lo, float hi, int x0, int x1, int *a, int *b)
{
    if (!(lo <= hi)) { *a = 0; *b = -1; return; }
    lo = lo < (float)x0 - 2 ? (float)x0 - 2 : (lo > (float)x1 + 2 ? (float)x1 + 2 : lo);
    hi = hi < (float)x0 - 2 ? (float)x0 - 2 : (hi > (float)x1 + 2 ? (float)x1 + 2 : hi);
    int fa = iceil(lo - 0.5f), fb = ifloor(hi - 0.5f);
    *a = fa < x0 ? x0 : (fa > x1 ? x1 : fa);
    *b = fb > x1 - 1 ? x1 - 1 : (fb < x0 - 1 ? x0 - 1 : fb);
}

/* ── A convex polygon with exact distance ─────────────────────────────────────────────────── */

typedef struct {
    int n;
    v2 p[8];
    v2 nrm[8];   /* outward unit normal of edge i (p[i] -> p[i+1]) */
    float c[8];  /* nrm[i] . p[i] */
    v2 d[8];     /* p[i+1] - p[i] */
    float il2[8];
} convex_t;

static void convex_init(convex_t *cv, const v2 *pts, int n)
{
    cv->n = n;
    float mx = 0, my = 0;
    for (int i = 0; i < n; i++) { cv->p[i] = pts[i]; mx += pts[i].x; my += pts[i].y; }
    mx /= (float)n; my /= (float)n;
    for (int i = 0; i < n; i++) {
        v2 a = pts[i], b = pts[(i + 1) % n];
        float dx = b.x - a.x, dy = b.y - a.y, l = sqrtf(dx * dx + dy * dy);
        if (!(l > 0)) l = 1;
        float nx = dy / l, ny = -dx / l;
        /* away from the centroid (offsetPolygonPath) */
        if (nx * ((a.x + b.x) / 2 - mx) + ny * ((a.y + b.y) / 2 - my) < 0) { nx = -nx; ny = -ny; }
        cv->nrm[i].x = nx; cv->nrm[i].y = ny;
        cv->c[i] = nx * a.x + ny * a.y;
        cv->d[i].x = dx; cv->d[i].y = dy;
        cv->il2[i] = dx * dx + dy * dy > 0 ? 1 / (dx * dx + dy * dy) : 0;
    }
}

/* Signed distance to the polygon: negative inside, positive outside (both exact). */
MC_HOT static float convex_sd(const convex_t *cv, float x, float y)
{
    float m = -1e30f, e[8];
    for (int i = 0; i < cv->n; i++) {
        e[i] = cv->nrm[i].x * x + cv->nrm[i].y * y - cv->c[i];
        if (e[i] > m) m = e[i];
    }
    if (m <= 0) return m;
    /* outside a convex polygon the closest point is on an edge the point is outside of */
    float best = 1e30f;
    for (int i = 0; i < cv->n; i++) {
        if (e[i] <= 0) continue;
        float u = ((x - cv->p[i].x) * cv->d[i].x + (y - cv->p[i].y) * cv->d[i].y) * cv->il2[i];
        u = u < 0 ? 0 : (u > 1 ? 1 : u);
        float qx = cv->p[i].x + u * cv->d[i].x - x, qy = cv->p[i].y + u * cv->d[i].y - y;
        float d2 = qx * qx + qy * qy;
        if (d2 < best) best = d2;
    }
    return mc_sqrt(best);
}

/* The max-of-edges distance (exact along edges, a little inside at the corners): the shading's AA. */
MC_HOT static float convex_edge_sd(const convex_t *cv, float x, float y)
{
    float m = -1e30f;
    for (int i = 0; i < cv->n; i++) {
        float e = cv->nrm[i].x * x + cv->nrm[i].y * y - cv->c[i];
        if (e > m) m = e;
    }
    return m;
}

/* Half-planes: the edges pushed out by `off`; with `corners`, each corner cut along its bisector,
 * at the chord of a rounding of radius `off` (`chord`, inside it) or at its tangent (outside). */
static int convex_halfplanes(const convex_t *cv, float off, bool corners, bool chord, halfplane_t *out)
{
    int k = 0;
    for (int i = 0; i < cv->n; i++) {
        out[k].nx = cv->nrm[i].x; out[k].ny = cv->nrm[i].y; out[k].c = cv->c[i] + off; k++;
    }
    if (!corners) { halfplanes_finish(out, k); return k; }
    for (int i = 0; i < cv->n; i++) {
        v2 n0 = cv->nrm[(i + cv->n - 1) % cv->n], n1 = cv->nrm[i];
        float bx = n0.x + n1.x, by = n0.y + n1.y, l = sqrtf(bx * bx + by * by);
        if (!(l > 1e-6f)) continue;
        bx /= l; by /= l;
        float cosh = bx * n1.x + by * n1.y; /* cos of half the turn between the normals */
        float reach = chord ? off * cosh : off;
        out[k].nx = bx; out[k].ny = by; out[k].c = bx * cv->p[i].x + by * cv->p[i].y + reach; k++;
    }
    halfplanes_finish(out, k);
    return k;
}

/* ── The cube ─────────────────────────────────────────────────────────────────────────────── */

/* MF_CUBE_VERTICES y MF_CUBE_FACES (cubeGeometry.ts). */
#define MC_VERT_ROW(x, y, z) {x, y, z},
static const signed char VERT[8][3] = {MF_CUBE_VERTICES(MC_VERT_ROW)};
#undef MC_VERT_ROW
#define MC_FACE_ROW(a, b, c, d, nx, ny, nz) {{a, b, c, d}, {nx, ny, nz}},
static const struct { unsigned char idx[4]; signed char n[3]; } FACES[6] = {MF_CUBE_FACES(MC_FACE_ROW)};
#undef MC_FACE_ROW

static int cmp_pt(v2 a, v2 b) { return a.x < b.x ? -1 : a.x > b.x ? 1 : a.y < b.y ? -1 : a.y > b.y ? 1 : 0; }

/* Andrew's monotone chain (convexHull): increasing angle on the y-down screen. */
static int convex_hull(v2 *p, int n, v2 *out)
{
    for (int i = 1; i < n; i++) {
        v2 v = p[i];
        int j = i - 1;
        while (j >= 0 && cmp_pt(p[j], v) > 0) { p[j + 1] = p[j]; j--; }
        p[j + 1] = v;
    }
    if (n < 3) { for (int i = 0; i < n; i++) out[i] = p[i]; return n; }
    v2 lower[16], upper[16];
    int nl = 0, nu = 0;
#define CROSS(o, a, b) (((a).x - (o).x) * ((b).y - (o).y) - ((a).y - (o).y) * ((b).x - (o).x))
    for (int i = 0; i < n; i++) {
        while (nl > 1 && CROSS(lower[nl - 2], lower[nl - 1], p[i]) <= 1e-9f) nl--;
        lower[nl++] = p[i];
    }
    for (int i = n - 1; i >= 0; i--) {
        while (nu > 1 && CROSS(upper[nu - 2], upper[nu - 1], p[i]) <= 1e-9f) nu--;
        upper[nu++] = p[i];
    }
#undef CROSS
    int k = 0;
    for (int i = 0; i < nl - 1; i++) out[k++] = lower[i];
    for (int i = 0; i < nu - 1; i++) out[k++] = upper[i];
    return k;
}

typedef struct { int f; float wz, b; } vis_t;

typedef struct {
    convex_t poly;
    halfplane_t in[4], out[4]; /* runs: surely covered / surely not */
    float tone[3];
    float alpha, sheen;
} shade_face_t;

/* ── Feature shapes ───────────────────────────────────────────────────────────────────────── */

typedef struct {
    /* pixel (centre) -> part units: the homography, then the part's affine. */
    float h[3][3];
    float ox, oy;        /* the box's centre in px, breath included */
    float inv_k;         /* box units per px */
    float plane_x, plane_y; /* the face plane's offset (box units) */
    float place_x, place_y, scale; /* the part's placement on the face (face units) */
    float look_x, look_y;
    float blink, blink_cy;
    float inv_scale, inv_blink, gx; /* 1/scale, 1/blink, (100/FACE_WIDTH)/scale * inv_k */
    /* An accessory's part (mc_accface.c): its affine map to the face is folded into h (so place and look
     * are 0, scale and blink 1), and fwd is that map forward (part -> face units, the layout's scale
     * included), for the preparation. */
    bool acc;
    float fwd[6];
} part_map_t;

/* The colours the face is painted with: the features', each accessory's main colour, and the white of
 * a lens's tint, its glare and the sunglasses' shine (MC_PAINT_LENS .. SHINE, in that order). */
enum { LAYER_FEATURE = 0, LAYER_EYES, LAYER_FACE, LAYER_LENS, MC_LAYERS = LAYER_LENS + 3 };

/* An edge of a flattened outline: a + t*d, 1/|d|^2; `stroke` 0 for an open subpath's implicit
 * closing edge (it bounds the fill, not the stroke). */
typedef struct { float ax, ay, dx, dy, il2, nx, ny; uint8_t stroke; } edge_t; /* n: unit normal */

typedef struct {
    int part;            /* 0 left eye, 1 mouth, 2 right eye, 3.. an accessory's parts */
    uint8_t layer;       /* the colour it is painted with: F.layers[layer] (0 the features') */
    bool circle;
    bool fill;
    float hw;            /* half the stroke width (0: none) */
    float cx, cy, r;     /* circle */
    int e0, ne;          /* edges in the pool */
    int x0, y0, x1, y1;  /* the screen box, px, [x0, x1) x [y0, y1) */
    int ntx, nty, tile0; /* screen tiles (MC_TILE px) with their edge lists; tile0 < 0: none */
    float wy0, wk;       /* a filled path's edges by height: band (y - wy0) wk of MC_WIND_BANDS; wk 0: none */
    uint16_t wind0;      /* its bands' starts in F.wind_start */
} prep_t;

static struct {
    bool ready;
    int slot;            /* the target's dirty slot, and whether its rows describe the buffer */
    bool slot_valid;
    int left, top, box;
    int bx0, by0, bx1, by1;
    int ry0, ry1;        /* the rows this frame draws: by0 .. by1, or only where the face changed (face_changed) */
    bool draft;          /* a draft (mind_cubo_set_draft): the frame at half its size at the box's top left corner */
    int16_t *rlo, *rhi;  /* where the rows record their columns: the slot's rows, or a draft's (half_lo, half_hi) */
    int nchanged;        /* ... and then (>= 0; -1: the whole frame) the boxes that hold what changed: a row draws
                          * the columns of the boxes over it (changed_cols), and nothing where none is */
    int16_t changed[2 * MC_MAX_PREP][4];
    float k, ox, oy;
    convex_t hull;
    float r;
    halfplane_t hin[16], hout[16];
    int nin, nout;
    float colour[3];
    layer_t hull_layer, tone_layer[3], sheen_layer[3];
    layer_t layers[MC_LAYERS]; /* the features', then the accessories' (LAYER_*) */
    shade_face_t shades[3];
    int nshade;
    float feature[3];
    float eye_alpha;
    part_map_t maps[3 + MC_ACC_PARTS];
    prep_t preps[MC_MAX_PREP];
    int nprep;
    int nedges;
    edge_t edges[MC_EDGE_POOL];
    int ntiles;
    uint16_t tile_start[MC_TILE_POOL + 1];
    int nindex;
    uint16_t tile_index[MC_TILE_INDEX_POOL];
    int nwind, nwind_shapes;
    uint16_t wind_start[MC_MAX_PREP * (MC_WIND_BANDS + 1)];
    uint8_t wind_index[MC_WIND_POOL]; /* an edge's place among its shape's (at most 256 of them) */
    bool spans;          /* this frame uses the spans (the switch, read once per frame) */
    bool round_in, round_out; /* the hull's exact rounded runs are ready */
    bool mesh;           /* the body comes from the mesh (mc_mesh.c) */
    mc_body_colours_t *body;   /* the body's colours (in the mesh's work memory); NULL: to build */
    float body_km;             /* what they were built for: the sheen's share, base colour and format */
    uint8_t body_base[3], body_fmt;
    /* The body accessories (mc_body_dress): each material's colour (1-3 the head accessory's main, dark
     * and accent, 4-6 the neck's; 0 the body's, unused) and the sheen's share of the motion. Their
     * pixels come from a table per material and fresnel (mc_body_acc_tones), built again only when
     * these change (still: one pixel per material, `acc_mask` 0); their edges work the tone out (mat_tone16). */
    bool dressed;
    float acc_km;
    uint8_t mat_rgb[7][3];
    uint8_t acc_mask;          /* the fresnel's mask into the table: 255 moving, 0 still */
    uint32_t *acc_tones;       /* what the table was built for (NULL: to build) */
    float acc_tones_km;
    uint8_t acc_tones_rgb[7][3], acc_tones_fmt, acc_tones_worn;
} F;

/* The avatar's face layout, from the cube's (all 0: the cube's face): its scale minus 1, its drop and
 * its depth beyond MC_FACE_DEPTH (box units). Read by the preparation alone. */
static MC_COLD struct { float s, y, d; } face_layout;

void mc_render_face_layout(float s, float y, float d)
{
    face_layout.s = s - 1;
    face_layout.y = y;
    face_layout.d = d - MC_FACE_DEPTH;
    mind_cubo_invalidate();
}

/* A frame's face as the rows read it, a shape at a time: its box on the screen and two hashes of what
 * draws it (the shape, its edges, its part's map and its colour). Two frames with the same body differ
 * only in the boxes of the shapes whose notes differ (face_changed). */
typedef struct {
    int n;
    struct { uint32_t h[2]; int16_t x0, y0, x1, y1; } shape[MC_MAX_PREP];
} face_note_t;

/* What the last frames drew per target buffer (two: LVGL may alternate buffers), so the black
 * around the cube is only rewritten where the cube was. */
#ifndef MC_DIRTY_ROWS
#define MC_DIRTY_ROWS 640 /* boxes up to 640 px keep the incremental clear (desktop/ raises it) */
#endif
typedef char mc_mesh_rows_recorded[MC_BODY_ROWS <= MC_DIRTY_ROWS ? 1 : -1]; /* rows_mesh records every row */
/* (Bookkeeping, not the drawing: a row writes its two columns here and the rest is read once a frame,
 * so it stays out of the little internal RAM a device has, as the draft's rows and lines below do.) */
MC_COLD static struct {
    const void *buf;
    int left, top, box, w, h, stride;
    int16_t lo[MC_DIRTY_ROWS], hi[MC_DIRTY_ROWS]; /* drawn columns per row (relative); lo > hi: none */
    /* what the buffer holds, when a whole `mind_cubo_render` drew it */
    bool held;
    bool draft;                                   /* a draft of it instead: not held, its columns known */
    bool rough;                                   /* ... still at half its size at the box's corner (mind_cubo_finish) */
    mind_cubo_scene_t scene;
    const mind_cubo_glyph_t *glyph;
    uint32_t glyph_version;
    int cx, cy;
    mind_cubo_format_t format;
    /* and its face, a shape at a time (face_note), for the next frame to draw only the rows where a
     * shape changed over the same body */
    bool spans;
    face_note_t face;
} dirty[2];
static int dirty_next;
static bool draft_next;                           /* mind_cubo_set_draft */
/* A draft's rows (half the box's): the columns each drew, until mind_cubo_finish stretches them into the
 * buffer's record. And two of its rows for the stretch, with black beyond their columns ([0]: column -1). */
MC_COLD static int16_t half_lo[MC_DIRTY_ROWS / 2 + 1], half_hi[MC_DIRTY_ROWS / 2 + 1];
MC_COLD static uint32_t stretch_line[2][MC_DIRTY_ROWS / 2 + 2];
static void stretch(int slot);

/* The body the last frame prepared and its view (prepare): the same again needs only its face prepared. */
MC_COLD static struct {
    bool known;
    mind_cubo_scene_t scene;
    int box, cx, cy, w, h, stride;
    mind_cubo_format_t format;
    bool spans;
} body_last;

MC_COLD static mc_flat_t flat_tmp;
/* Which pool the frame being prepared ran out of (MC_POOL_* bits): a shape dropped (edges, preps) or
 * drawn unbinned (tiles, index). Cleared by each preparation. */
static uint8_t pool_full;
MC_COLD static mind_cubo_part_t mouth_now;

/* Part units -> screen px (forward), for the boxes and the tiles. */
static void part_to_screen(const part_map_t *m, const float r1[3], const float r2[3], float k,
                           float qx, float qy, float *sx, float *sy)
{
    float fu, fv;
    if (m->acc) {
        fu = m->fwd[0] * qx + m->fwd[2] * qy + m->fwd[4];
        fv = m->fwd[1] * qx + m->fwd[3] * qy + m->fwd[5];
    } else {
        float fy = m->blink_cy + (qy - m->blink_cy) * m->blink;
        fu = m->place_x + m->scale * (qx + m->look_x);
        fv = m->place_y + m->scale * (fy + m->look_y);
    }
    float a = fu * (MC_FACE_WIDTH / 100.0f), b = fv * (MC_FACE_WIDTH / 100.0f);
    float x = a * r1[0] + b * r2[0], y = a * r1[1] + b * r2[1], z = a * r1[2] + b * r2[2];
    float w = 1 - z / MC_CUBE_PERSPECTIVE;
    if (w < 0.05f) w = 0.05f;
    *sx = m->ox + (m->plane_x + x / w) * k;
    *sy = m->oy + (m->plane_y + y / w) * k;
}

/* Pixel centre -> part units, and the 2x2 Jacobian d(part)/d(px). */
static inline void screen_to_part(const part_map_t *m, float px, float py, float *qx, float *qy, float J[4])
{
    float U = (px - m->ox) * m->inv_k - m->plane_x, V = (py - m->oy) * m->inv_k - m->plane_y;
    float A = m->h[0][0] * U + m->h[0][1] * V + m->h[0][2];
    float B = m->h[1][0] * U + m->h[1][1] * V + m->h[1][2];
    float C = m->h[2][0] * U + m->h[2][1] * V + m->h[2][2];
    float ic = mc_rcp(C);
    float a = A * ic, b = B * ic;
    /* plane (box units) -> face units -> part units */
    const float s = 100.0f / MC_FACE_WIDTH;
    float ux = (a * s - m->place_x) * m->inv_scale - m->look_x;
    float uy = (b * s - m->place_y) * m->inv_scale - m->look_y;
    *qx = ux;
    *qy = m->blink_cy + (uy - m->blink_cy) * m->inv_blink;
    float gx = m->gx * ic, gy = gx * m->inv_blink;
    J[0] = (m->h[0][0] - a * m->h[2][0]) * gx; J[1] = (m->h[0][1] - a * m->h[2][1]) * gx;
    J[2] = (m->h[1][0] - b * m->h[2][0]) * gy; J[3] = (m->h[1][1] - b * m->h[2][1]) * gy;
}

/* 1 / the pixel-space length of a unit part-space displacement normal to an edge: 1/|J^T n|. */
static inline float px_inv_scale(const float J[4], float nx, float ny)
{
    float gx = J[0] * nx + J[2] * ny, gy = J[1] * nx + J[3] * ny;
    float g2 = gx * gx + gy * gy;
    return g2 > 1e-18f ? mc_rsqrt(g2) : 1e9f;
}

/* A stroke's band [-hw, hw] seen through a pixel at distance d (all px): the box filter. */
static inline float band_cover(float d, float hw)
{
    float lo = d - 0.5f > -hw ? d - 0.5f : -hw;
    float hi = d + 0.5f < hw ? d + 0.5f : hw;
    return clamp01(hi - lo);
}

/* How many pixels from this one (itself included) along +x surely keep a coverage of exactly 0
 * or 1. The distances are 1-Lipschitz in part units; one pixel step moves the part point by
 * lx = |J e_x|, and a coverage is 0 (1) once the signed distance is past 0.5 / (1/|J^T n|), which
 * |J^T n| <= |J|_F bounds; both with a 10% margin for the perspective's slow change. `lo` is the
 * smallest signed distance of the shape's parts (fill, stroke band), `hi` the largest inward one. */
static inline int safe_run(float lo, float hi, const float J[4])
{
#ifdef MC_NO_SKIP
    (void)lo; (void)hi; (void)J;
    return 1;
#endif
    float jf = mc_sqrt(J[0] * J[0] + J[1] * J[1] + J[2] * J[2] + J[3] * J[3]) * 0.55f;
    float il = mc_rsqrt(J[0] * J[0] + J[2] * J[2] + 1e-24f) * (1.0f / 1.1f);
    float m = lo - jf > hi - jf ? lo - jf : hi - jf;
    if (!(m >= 0)) return 1;
    float k = m * il;
    return k > 1000 ? 1001 : 1 + (int)k;
}

/* Coverage of a prepared shape at a pixel, and in *safe how many pixels from it (it included)
 * along the row surely have the same coverage (1 unless it is exactly 0 or 1). */
MC_HOT static float shape_cover(const prep_t *s, int px, int py, int *safe)
{
    *safe = 1;
    float qx, qy, J[4];
    screen_to_part(&F.maps[s->part], (float)px + 0.5f, (float)py + 0.5f, &qx, &qy, J);
    float fillc = 0, strokec = 0;
    if (s->circle) {
        STAT(mc_stat_circle++);
        float dx = qx - s->cx, dy = qy - s->cy, d2 = dx * dx + dy * dy;
        float rd = d2 > 1e-12f ? mc_rsqrt(d2) : 0, d = d2 * rd;
        float nx = d > 1e-6f ? dx * rd : 1, ny = d > 1e-6f ? dy * rd : 0;
        float ig = px_inv_scale(J, nx, ny);
        if (s->fill) fillc = clamp01(0.5f - (d - s->r) * ig);
        if (s->hw > 0) strokec = band_cover(fabsf(d - s->r) * ig, s->hw * ig);
        float c = fillc + strokec - fillc * strokec;
        if (c == 0 || c == 1) {
            float sf = s->fill ? d - s->r : 1e30f, ss = s->hw > 0 ? fabsf(d - s->r) - s->hw : 1e30f;
            float lo = sf < ss ? sf : ss;                         /* outside every part */
            float hi = -(sf < ss ? sf : ss);                      /* inside one part */
            *safe = c == 0 ? safe_run(lo, -1e30f, J) : safe_run(-1e30f, hi, J);
        }
        return c;
    }
    const edge_t *E = &F.edges[s->e0];
    STAT(mc_stat_path++);
    /* the closest edge, among the edges binned into this pixel's tile (all of them without tiles) */
    float best = 1e30f, bt = 0;
    int bi = -1, tile_end = 1 << 30;
    if (s->tile0 >= 0) {
        int tx = (px - s->x0) / MC_TILE, ty = (py - s->y0) / MC_TILE;
        tile_end = s->x0 + (tx + 1) * MC_TILE; /* a skip never leaves the tile's edge list */
        int tile = s->tile0 + ty * s->ntx + tx;
        for (int j = F.tile_start[tile]; j < F.tile_start[tile + 1]; j++) {
            int i = F.tile_index[j];
            const edge_t *e = &E[i];
            if (!e->stroke && !s->fill) continue;
            STAT(mc_stat_edge++);
            float u = ((qx - e->ax) * e->dx + (qy - e->ay) * e->dy) * e->il2;
            u = u < 0 ? 0 : (u > 1 ? 1 : u);
            float ex = e->ax + u * e->dx - qx, ey = e->ay + u * e->dy - qy;
            float d2 = ex * ex + ey * ey;
            if (d2 < best) { best = d2; bt = u; bi = i; }
        }
    } else {
        for (int i = 0; i < s->ne; i++) {
            const edge_t *e = &E[i];
            if (!e->stroke && !s->fill) continue;
            STAT(mc_stat_edge++);
            float u = ((qx - e->ax) * e->dx + (qy - e->ay) * e->dy) * e->il2;
            u = u < 0 ? 0 : (u > 1 ? 1 : u);
            float ex = e->ax + u * e->dx - qx, ey = e->ay + u * e->dy - qy;
            float d2 = ex * ex + ey * ey;
            if (d2 < best) { best = d2; bt = u; bi = i; }
        }
    }
    int winding = 0;
    if (s->fill) {
        /* nonzero winding over every edge (the closing ones too): a cheap y test for most, and with
         * the edges by height (bin_winding) only the ones of this height's band are asked */
#define MC_WIND(e) do { \
            const float ay = (e)->ay, by = (e)->ay + (e)->dy; \
            if (ay <= qy) { \
                if (by > qy && (e)->dx * (qy - ay) - (qx - (e)->ax) * (e)->dy > 0) winding++; \
            } else if (by <= qy && (e)->dx * (qy - ay) - (qx - (e)->ax) * (e)->dy < 0) { \
                winding--; \
            } \
        } while (0)
        if (s->wk > 0) {
            const float fb = (qy - s->wy0) * s->wk;
            const int band = fb >= (float)MC_WIND_BANDS ? MC_WIND_BANDS - 1 : (fb > 0 ? (int)fb : 0);
            const uint16_t *const ws = &F.wind_start[s->wind0 + band];
            STAT(mc_stat_wind += (unsigned long)(ws[1] - ws[0]));
            for (int j = ws[0]; j < ws[1]; j++) MC_WIND(&E[F.wind_index[j]]);
        } else {
            STAT(mc_stat_wind += (unsigned long)s->ne);
            for (int i = 0; i < s->ne; i++) MC_WIND(&E[i]);
        }
#undef MC_WIND
    }
    if (bi < 0) { /* no edge within reach of this tile: the whole tile row is in or out */
#ifndef MC_NO_SKIP
        *safe = tile_end - px;
#endif
        return s->fill && winding != 0 ? 1.0f : 0.0f;
    }
    float rd = best > 1e-12f ? mc_rsqrt(best) : 0, d = best * rd;
    /* the direction from the closest point: the edge's normal on its interior, radial at an end
     * (a round cap or join) */
    const edge_t *e = &E[bi];
    float nx, ny;
    if (d > 1e-5f && (bt <= 0 || bt >= 1)) {
        nx = (qx - (e->ax + bt * e->dx)) * rd; ny = (qy - (e->ay + bt * e->dy)) * rd;
    } else {
        nx = e->nx; ny = e->ny;
    }
    float ig = px_inv_scale(J, nx, ny);
    float ds = d; /* the distance to the stroke's centre line */
    if (s->fill) fillc = clamp01(0.5f - (winding != 0 ? -d : d) * ig);
    if (s->hw > 0 && e->stroke) strokec = band_cover(d * ig, s->hw * ig);
    else if (s->hw > 0) {
        /* the closest edge only bounds the fill: measure the stroke on the stroke edges */
        float bs = 1e30f;
        for (int i = 0; i < s->ne; i++) {
            if (!E[i].stroke) continue;
            float t, d2 = seg_dist2(qx, qy, E[i].ax, E[i].ay, E[i].ax + E[i].dx, E[i].ay + E[i].dy, &t);
            if (d2 < bs) bs = d2;
        }
        ds = bs < 1e29f ? mc_sqrt(bs) : 1e30f;
        if (bs < 1e29f) strokec = band_cover(ds * ig, s->hw * ig);
    }
    float c = fillc + strokec - fillc * strokec;
    if (c == 0 || c == 1) {
        float sf = s->fill ? (winding != 0 ? -d : d) : 1e30f, ss = s->hw > 0 ? ds - s->hw : 1e30f;
        float lo = sf < ss ? sf : ss;
        int k = c == 0 ? safe_run(lo, -1e30f, J) : safe_run(-1e30f, -lo, J);
        *safe = px + k > tile_end ? tile_end - px : k;
    }
    return c;
}

/* ── Spans: where an edge can be, per row ─────────────────────────────────────────────────────
 *
 * FEATURES. A shape's coverage is exactly 0 or 1 at a pixel whose part-space point q is at least
 *   R = hw + 0.5 |J|  (part units; |J| the largest |J^T n| over the shape's screen box)
 * from every edge of its outline (circles: from the circle): the fill's clamp01(0.5 - sd * ig) and
 * the stroke's band_cover(d * ig, hw * ig) both saturate there (ig = 1/|J^T n|, d the distance
 * shape_cover measures, never smaller than the true one). Along a row, the pixels between two such
 * stretches never cross an edge, so the coverage stays the value shape_cover gives at the first.
 *   - Circles: the row maps to a line in part space, q(X) = N(X) / C(X) with N, C affine in X (the
 *     homography); |q - c| = rho is a quadratic in X, so the ring r - R < |q - c| < r + R is at
 *     most two exact intervals.
 *   - Paths: distances do not survive the homography, so the edges are mapped to the screen once
 *     (a segment stays a segment) with a screen reach Rs = L R, L bounding the part -> screen
 *     Jacobian over the shape's part box grown by R: a pixel within R of an edge in part space is
 *     within Rs of its image. Per row, each edge whose reach meets the row gives one interval.
 * Both bounds come from the corners of a box: every Jacobian entry is (affine) / (affine)^2, and
 * on a rectangle |affine| peaks, and the positive denominator bottoms out, at a corner.
 * The intervals (centre coordinates) mark the pixels around them in a bit mask per shape and row.
 *
 * HULL. The hull is the polygon grown by the radius: its coverage is exactly 1 at a distance from
 * the polygon up to r - 0.5 and exactly 0 from r + 0.5. The polygon grown by rho meets a row in
 * one interval, whose ends lie on an edge pushed out by rho or on a corner's disk: the min and max
 * over those pieces. The half-planes of the corners' chords (inside) and tangents (outside) fall
 * short of it by up to a few pixels per corner. */

enum { SPAN_NONE = 0, SPAN_CIRCLE, SPAN_PATH };
typedef struct { int kind; float rho_in, rho_out, core_in, core_out; float rs, core; } span_t;
MC_COLD static span_t span_of[MC_MAX_PREP];
/* an edge on the screen: ax ay dx dy, the y its reach spans (lo hi), its unit direction, length; and
 * what every row asks of it (capsule_run): its line's offsets across and along, 1 / its direction's y
 * and x (0: none, the row runs along it or across it) */
MC_COLD static float sedge[MC_EDGE_POOL][13];
MC_COLD static halfplane_t round_rect[2][8][4];  /* each hull edge pushed out by r -/+ 0.5 (a rectangle) */

void mind_cubo_set_spans(bool on) { spans_on = on; }

/* The preparation's helper (mind_cubo_set_helper): none, the caller prepares the whole frame. */
typedef struct { void (*run)(mind_cubo_job_t fn, void *arg); void (*wait)(void); } helper_t;
static void (*helper_run)(mind_cubo_job_t fn, void *arg);
static void (*helper_wait)(void);
void mind_cubo_set_helper(void (*run)(mind_cubo_job_t fn, void *arg), void (*wait)(void))
{
    const bool both = run && wait;
    helper_run = both ? run : NULL;
    helper_wait = both ? wait : NULL;
}

/* The largest singular value of a 2x2 matrix [[a, b], [c, d]] (of entry bounds: |M| <= it). */
static float sigma_max(float a, float b, float c, float d)
{
    float t = a * a + b * b + c * c + d * d, det = a * d - b * c;
    float q = t * t - 4 * det * det;
    return sqrtf((t + sqrtf(q > 0 ? q : 0)) / 2);
}

/* A bound of |J| (part units per px, J as screen_to_part's) over the screen rectangle
 * [x0, x1] x [y0, y1] (pixel centres); < 0: none. */
static float jac_bound(const part_map_t *m, float x0, float y0, float x1, float y1)
{
    float b[4] = {0, 0, 0, 0}, cmin = 1e30f;
    int sign = 0;
    for (int c = 0; c < 4; c++) {
        float X = (c & 1) ? x1 : x0, Y = (c & 2) ? y1 : y0;
        float U = (X - m->ox) * m->inv_k - m->plane_x, V = (Y - m->oy) * m->inv_k - m->plane_y;
        float A = m->h[0][0] * U + m->h[0][1] * V + m->h[0][2];
        float B = m->h[1][0] * U + m->h[1][1] * V + m->h[1][2];
        float C = m->h[2][0] * U + m->h[2][1] * V + m->h[2][2];
        int sg = C > 0 ? 1 : -1;
        if (sign && sg != sign) return -1;
        sign = sg;
        if (fabsf(C) < cmin) cmin = fabsf(C);
        float n[4] = {m->h[0][0] * C - m->h[2][0] * A, m->h[0][1] * C - m->h[2][1] * A,
                      m->h[1][0] * C - m->h[2][0] * B, m->h[1][1] * C - m->h[2][1] * B};
        for (int i = 0; i < 4; i++) if (fabsf(n[i]) > b[i]) b[i] = fabsf(n[i]);
    }
    if (!(cmin > 1e-6f)) return -1;
    float s = m->gx / (cmin * cmin), t = s * m->inv_blink;
    return sigma_max(b[0] * s, b[1] * s, b[2] * t, b[3] * t) * 1.01f;
}

/* A bound of the part -> screen Jacobian (px per part unit) over the part box g; < 0: none. */
static float screen_bound(const part_map_t *m, const float r1[3], const float r2[3], float k, const float g[4])
{
    const float c = MC_FACE_WIDTH / 100.0f, P = MC_CUBE_PERSPECTIVE;
    float X1, X2, Y1, Y2, W1, W2;
    if (m->acc) { /* d(a, b)/d(qx, qy) = c fwd's linear part */
        const float *f = m->fwd;
        X1 = c * (f[0] * r1[0] + f[1] * r2[0]); X2 = c * (f[2] * r1[0] + f[3] * r2[0]);
        Y1 = c * (f[0] * r1[1] + f[1] * r2[1]); Y2 = c * (f[2] * r1[1] + f[3] * r2[1]);
        W1 = -c * (f[0] * r1[2] + f[1] * r2[2]) / P; W2 = -c * (f[2] * r1[2] + f[3] * r2[2]) / P;
    } else {
        float ax = c * m->scale, by = c * m->scale * m->blink;
        X1 = ax * r1[0]; X2 = by * r2[0]; Y1 = ax * r1[1]; Y2 = by * r2[1];
        W1 = -ax * r1[2] / P; W2 = -by * r2[2] / P;
    }
    float b[4] = {0, 0, 0, 0}, wmin = 1e30f;
    for (int i = 0; i < 4; i++) {
        float qx = g[(i & 1) ? 2 : 0], qy = g[(i & 2) ? 3 : 1];
        float fu, fv;
        if (m->acc) {
            fu = m->fwd[0] * qx + m->fwd[2] * qy + m->fwd[4];
            fv = m->fwd[1] * qx + m->fwd[3] * qy + m->fwd[5];
        } else {
            float fy = m->blink_cy + (qy - m->blink_cy) * m->blink;
            fu = m->place_x + m->scale * (qx + m->look_x); fv = m->place_y + m->scale * (fy + m->look_y);
        }
        float a = fu * c, bv = fv * c;
        float X = a * r1[0] + bv * r2[0], Y = a * r1[1] + bv * r2[1], z = a * r1[2] + bv * r2[2];
        float w = 1 - z / P;
        if (w < wmin) wmin = w;
        float n[4] = {X1 * w - X * W1, X2 * w - X * W2, Y1 * w - Y * W1, Y2 * w - Y * W2};
        for (int j = 0; j < 4; j++) if (fabsf(n[j]) > b[j]) b[j] = fabsf(n[j]);
    }
    if (!(wmin > 0.06f)) return -1; /* part_to_screen's clamp is never near */
    float s = k / (wmin * wmin);
    return sigma_max(b[0] * s, b[1] * s, b[2] * s, b[3] * s) * 1.01f;
}

/* A prepared shape's spans: its danger radius, and for a path its edges on the screen. `bb` is
 * the shape's part box (the stroke included). */
static void span_prepare(int idx, const prep_t *p, const part_map_t *mp, const float r1[3], const float r2[3],
                         const float bb[4], float bin_reach)
{
    span_t *s = &span_of[idx];
    s->kind = SPAN_NONE;
    if (p->x1 - p->x0 > MC_SPAN_POOL * 32) return;
    float jm = jac_bound(mp, (float)p->x0 + 0.5f, (float)p->y0 + 0.5f, (float)p->x1 - 0.5f, (float)p->y1 - 0.5f);
    if (!(jm > 0)) return;
    float R = p->hw + 0.5f * jm * 1.02f + 1e-4f;
    if (p->circle) {
        /* the ring's two radii, a little wider still so a grazing row is never lost to rounding */
        float d = 0.02f * R + 1e-3f;
        s->rho_in = p->r - R - d;
        s->rho_out = p->r + R + d;
        /* a stroked ring is 1 (MC_ONE) within hw - 0.5 |J| of the circle (see the paths' core) */
        float core = p->hw - 0.5f * jm * 1.02f - 1e-4f - d;
        s->core_in = s->core_out = 0;
        if (core > 0.1f && p->r - core > 0) { s->core_in = p->r - core; s->core_out = p->r + core; }
        s->kind = SPAN_CIRCLE;
        return;
    }
    float g[4] = {bb[0] - R, bb[1] - R, bb[2] + R, bb[3] + R};
    float L = screen_bound(mp, r1, r2, F.k, g);
    if (!(L > 0)) return;
    float rs = L * R + 0.02f;
    s->rs = rs;
    float ex0 = (float)p->x0 + 0.5f, ey0 = (float)p->y0 + 0.5f, ex1 = (float)p->x1 - 0.5f, ey1 = (float)p->y1 - 0.5f;
    for (int i = 0; i < p->ne; i++) {
        const edge_t *e = &F.edges[p->e0 + i];
        float ax, ay, bx, by;
        part_to_screen(mp, r1, r2, F.k, e->ax, e->ay, &ax, &ay);
        part_to_screen(mp, r1, r2, F.k, e->ax + e->dx, e->ay + e->dy, &bx, &by);
        float *q = sedge[p->e0 + i];
        q[0] = ax; q[1] = ay; q[2] = bx - ax; q[3] = by - ay;
        q[4] = (ay < by ? ay : by) - rs; q[5] = (ay > by ? ay : by) + rs;
        float l = sqrtf(q[2] * q[2] + q[3] * q[3]);
        q[6] = l > 1e-6f ? q[2] / l : 1; q[7] = l > 1e-6f ? q[3] / l : 0; q[8] = l > 1e-6f ? l : 0;
        q[9] = -q[7] * q[0] + q[6] * q[1]; q[10] = q[6] * q[0] + q[7] * q[1];
        q[11] = fabsf(q[7]) < 1e-7f ? 0 : mc_rcp(q[7]); q[12] = fabsf(q[6]) < 1e-7f ? 0 : mc_rcp(q[6]);
        float lx = ax < bx ? ax : bx, hx = ax < bx ? bx : ax, ly = ay < by ? ay : by, hy = ay < by ? by : ay;
        if (lx < ex0) ex0 = lx;
        if (hx > ex1) ex1 = hx;
        if (ly < ey0) ey0 = ly;
        if (hy > ey1) ey1 = hy;
    }
    /* A stroked shape is 1 deep in its stroke (MC_ONE): within hw - 0.5 |J| of a stroke edge in
     * part space band_cover saturates, which a screen distance of (hw - 0.5 |J|) / |J| ensures (|J|
     * here over every segment from a pixel to an edge: the box with the edges' images). It needs
     * shape_cover to see that edge: the tiles hold every edge within bin_reach px. */
    s->core = 0;
    float core = p->hw - 0.5f * jm * 1.02f - 1e-4f;
    if (core > 0 && p->tile0 >= 0 && L * p->hw < bin_reach - 0.05f) {
        float jc = jac_bound(mp, ex0, ey0, ex1, ey1);
        if (jc > 0) s->core = core / jc - 0.02f;
        /* at least one marked pixel between the cleared core and the unmarked outside, whatever the two
         * Jacobian bounds (review): never closer than 1 px to the reach rs */
        if (s->core > rs - 1.0f) s->core = rs - 1.0f;
        if (s->core < 0.5f) s->core = 0;
    }
    s->kind = SPAN_PATH;
}

/* The hull's rounded runs: each edge's rectangle pushed out by r - 0.5 and by r + 0.5. */
static void round_prepare(void)
{
    const convex_t *cv = &F.hull;
    float rho[2] = {F.r - 0.5f - 0.01f, F.r + 0.5f + 0.01f}; /* 0.01 px: rounding never decides */
    F.round_in = rho[0] > 0;
    F.round_out = true;
    for (int w = 0; w < 2; w++)
        for (int i = 0; i < cv->n; i++) {
            halfplane_t *h = round_rect[w][i];
            v2 n = cv->nrm[i], d = cv->d[i], a = cv->p[i], b = cv->p[(i + 1) % cv->n];
            float l = sqrtf(d.x * d.x + d.y * d.y);
            if (!(l > 1e-6f)) l = 1e-6f;
            float ux = d.x / l, uy = d.y / l;
            h[0] = (halfplane_t){n.x, n.y, cv->c[i] + rho[w], 0};
            h[1] = (halfplane_t){-n.x, -n.y, -cv->c[i], 0};
            h[2] = (halfplane_t){-ux, -uy, -(ux * a.x + uy * a.y), 0};
            h[3] = (halfplane_t){ux, uy, ux * b.x + uy * b.y, 0};
            halfplanes_finish(h, 4);
        }
}

/* The row yc's interval [lo, hi] of the hull's polygon grown by rho (w: 0 r - 0.5, 1 r + 0.5). */
MC_HOT static bool round_run(int w, float yc, float *lo, float *hi)
{
    const convex_t *cv = &F.hull;
    float rho = w ? F.r + 0.5f + 0.01f : F.r - 0.5f - 0.01f, L = 1e30f, H = -1e30f;
    for (int i = 0; i < cv->n; i++) {
        float a = -1e30f, b = 1e30f;
        clip_run(round_rect[w][i], 4, yc, &a, &b);
        if (a <= b) { if (a < L) L = a; if (b > H) H = b; }
        float dy = yc - cv->p[i].y, q = rho * rho - dy * dy;
        if (q >= 0) {
            float sx = mc_sqrt(q);
            if (cv->p[i].x - sx < L) L = cv->p[i].x - sx;
            if (cv->p[i].x + sx > H) H = cv->p[i].x + sx;
        }
    }
    *lo = L; *hi = H;
    return L <= H;
}

/* Marks the pixels whose centres lie in [lo, hi] in a row mask of a shape starting at x0, w pixels
 * wide; with none, the one nearest (so no unmarked run of pixels straddles the interval). */
static void mask_mark(uint32_t *mk, int x0, int w, float lo, float hi)
{
    float fl = (float)x0 - 4, fh = (float)(x0 + w) + 4;
    if (!(hi >= fl) || !(lo <= fh) || !(lo <= hi)) return;
    lo = lo < fl ? fl : lo;
    hi = hi > fh ? fh : hi;
    int a = iceil(lo - 0.5f) - x0, b = ifloor(hi - 0.5f) - x0;
    if (a > b) a = b; /* between two centres: the left one */
    if (a < 0) a = 0;
    if (b > w - 1) b = w - 1;
    for (int i = a; i <= b;) {
        int wi = i >> 5, bit = i & 31, n = 32 - bit;
        if (n > b - i + 1) n = b - i + 1;
        uint32_t m = n == 32 ? 0xFFFFFFFFu : ((1u << n) - 1) << bit;
        mk[wi] |= m;
        i += n;
    }
}

/* Clears the pixels whose centres lie in [lo, hi] (a region surely inside a stroke's core). */
static void mask_clear(uint32_t *mk, int x0, int w, float lo, float hi)
{
    float fl = (float)x0 - 4, fh = (float)(x0 + w) + 4;
    if (!(lo <= hi)) return;
    lo = lo < fl ? fl : lo;
    hi = hi > fh ? fh : hi;
    int a = iceil(lo - 0.5f) - x0, b = ifloor(hi - 0.5f) - x0;
    if (a < 0) a = 0;
    if (b > w - 1) b = w - 1;
    for (int j = a; j <= b; j++) mk[j >> 5] &= ~(1u << (j & 31));
}

/* The row yc's interval of the capsule of radius rc around a screen edge e (sedge): its rectangle's
 * part and its two end disks' (the capsule is convex: one interval). False: the row misses it. */
static bool capsule_run(const float *e, float rc, float yc, float *plo, float *phi)
{
    float lo = 1e30f, hi = -1e30f;
    for (int k = 0; k < 2; k++) {
        float cx = e[0] + (k ? e[2] : 0), dy = yc - (e[1] + (k ? e[3] : 0)), q = rc * rc - dy * dy;
        if (q >= 0) {
            float sx = mc_sqrt(q);
            if (cx - sx < lo) lo = cx - sx;
            if (cx + sx > hi) hi = cx + sx;
        }
    }
    if (e[8] > 0) {
        /* |n.(p - a)| <= rc and 0 <= u.(p - a) <= len, n = (-uy, ux) */
        const float nc = e[9], uc = e[10];
        const halfplane_t h[4] = {
            {-e[7], e[6], rc + nc, -e[11]},
            {e[7], -e[6], rc - nc, e[11]},
            {-e[6], -e[7], -uc, -e[12]},
            {e[6], e[7], uc + e[8], e[12]},
        };
        float a = -1e30f, b = 1e30f;
        clip_run(h, 4, yc, &a, &b);
        if (a <= b) { if (a < lo) lo = a; if (b > hi) hi = b; }
    }
    *plo = lo; *phi = hi;
    return lo <= hi;
}

/* The roots of |N(t) - c C(t)|^2 = rho^2 C(t)^2 (t = X - Xr): 0 none (the row stays outside the
 * circle of radius rho), 1 the interval [t0, t1] (inside), -1 unknown. */
static inline int circle_cut(float p0, float p1, float q0, float q1, float g0, float g1, float rho, float *t0, float *t1)
{
    float r2 = rho * rho;
    float A = p1 * p1 + q1 * q1 - r2 * g1 * g1;
    float B = p0 * p1 + q0 * q1 - r2 * g0 * g1;
    float C = p0 * p0 + q0 * q0 - r2 * g0 * g0;
    if (!(A > 1e-12f)) return -1;
    float disc = B * B - A * C;
    if (disc < 0) return 0;
    float sq = mc_sqrt(disc), ia = mc_rcp(A);
    *t0 = (-B - sq) * ia;
    *t1 = (-B + sq) * ia;
    return 1;
}

/* A shape's danger mask on the row yc: the pixels where its coverage may be other than 0 or 1, or
 * change. Once per row and shape, not per pixel: in flash with its helpers, the IRAM (internal RAM,
 * the watch's limit) kept for the pixel loop. */
MC_NOINLINE static void span_row(int idx, float yc, uint32_t *mk)
{
    const prep_t *p = &F.preps[idx];
    const span_t *s = &span_of[idx];
    const int w = p->x1 - p->x0;
    memset(mk, 0, sizeof(uint32_t) * (size_t)((w + 31) >> 5));
    if (s->kind == SPAN_CIRCLE) {
        const part_map_t *m = &F.maps[p->part];
        /* the row in part space: q = N(X) / C(X) */
        float u0 = -m->ox * m->inv_k - m->plane_x, u1 = m->inv_k, v = (yc - m->oy) * m->inv_k - m->plane_y;
        float a1 = m->h[0][0] * u1, a0 = m->h[0][0] * u0 + m->h[0][1] * v + m->h[0][2];
        float b1 = m->h[1][0] * u1, b0 = m->h[1][0] * u0 + m->h[1][1] * v + m->h[1][2];
        float c1 = m->h[2][0] * u1, c0 = m->h[2][0] * u0 + m->h[2][1] * v + m->h[2][2];
        const float sc = 100.0f / MC_FACE_WIDTH;
        float Xr = (float)(p->x0 + p->x1) * 0.5f;
        float A0 = a0 + a1 * Xr, B0 = b0 + b1 * Xr, C0 = c0 + c1 * Xr;
        float nx0 = (A0 * sc - m->place_x * C0) * m->inv_scale - m->look_x * C0;
        float nx1 = (a1 * sc - m->place_x * c1) * m->inv_scale - m->look_x * c1;
        float ny0 = m->blink_cy * C0 + ((B0 * sc - m->place_y * C0) * m->inv_scale - m->look_y * C0 - m->blink_cy * C0) * m->inv_blink;
        float ny1 = m->blink_cy * c1 + ((b1 * sc - m->place_y * c1) * m->inv_scale - m->look_y * c1 - m->blink_cy * c1) * m->inv_blink;
        float p0 = nx0 - p->cx * C0, p1 = nx1 - p->cx * c1, q0 = ny0 - p->cy * C0, q1 = ny1 - p->cy * c1;
        /* the roots, 0.1 px wider (outward) or narrower (inward) than computed: float slack */
        const float sl = 0.1f;
        float o0, o1, i0, i1;
        int out = circle_cut(p0, p1, q0, q1, C0, c1, s->rho_out, &o0, &o1);
        if (out == 0) return;
        if (out < 0) { mask_mark(mk, p->x0, w, -1e30f, 1e30f); return; }
        int in = s->rho_in > 0 ? circle_cut(p0, p1, q0, q1, C0, c1, s->rho_in, &i0, &i1) : 0;
        if (in == 1 && i0 + sl > o0 - sl && i1 - sl < o1 + sl && i0 + sl < i1 - sl) {
            mask_mark(mk, p->x0, w, Xr + o0 - sl, Xr + i0 + sl);
            mask_mark(mk, p->x0, w, Xr + i1 - sl, Xr + o1 + sl);
        } else {
            mask_mark(mk, p->x0, w, Xr + o0 - sl, Xr + o1 + sl);
        }
        if (!(s->core_out > 0)) return;
        /* the stroke's core, the annulus core_in < |q - c| < core_out: cleared where surely in */
        float k0, k1, m0 = 0, m1 = 0;
        if (circle_cut(p0, p1, q0, q1, C0, c1, s->core_out, &k0, &k1) != 1) return;
        int ci = circle_cut(p0, p1, q0, q1, C0, c1, s->core_in, &m0, &m1);
        if (ci < 0) return;
        float lo = Xr + k0 + sl, hi = Xr + k1 - sl;
        if (ci == 0) {
            mask_clear(mk, p->x0, w, lo, hi);
        } else {
            mask_clear(mk, p->x0, w, lo, Xr + m0 - sl);
            mask_clear(mk, p->x0, w, Xr + m1 + sl, hi);
        }
        return;
    }
    const float rs = s->rs;
    for (int i = 0; i < p->ne; i++) {
        const float *e = sedge[p->e0 + i];
        if (yc < e[4] || yc > e[5]) continue;
        float lo, hi;
        /* 0.02 px wider: the clipping's rounding never trims it */
        if (capsule_run(e, rs, yc, &lo, &hi)) mask_mark(mk, p->x0, w, lo - 0.02f, hi + 0.02f);
    }
    if (!(s->core > 0)) return;
    /* the stroke's core: exactly 1, whatever is around (each stroke edge's capsule meets the row
     * in one interval: its rectangle's and its two end disks') */
    const float rc = s->core;
    const edge_t *E = &F.edges[p->e0];
    for (int i = 0; i < p->ne; i++) {
        if (!E[i].stroke) continue;
        const float *e = sedge[p->e0 + i];
        if (yc < e[4] || yc > e[5]) continue;
        float lo, hi;
        if (!capsule_run(e, rc, yc, &lo, &hi)) continue;
        mask_clear(mk, p->x0, w, lo + 0.02f, hi - 0.02f);
    }
}

/* The first marked pixel at or after i in a row mask of w pixels (w: none). */
static inline int mask_next(const uint32_t *mk, int w, int i)
{
    int wi = i >> 5;
    const int words = (w + 31) >> 5;
    uint32_t v = mk[wi] & (0xFFFFFFFFu << (i & 31));
    while (!v) {
        if (++wi >= words) return w;
        v = mk[wi];
    }
    int r = (wi << 5) + __builtin_ctz(v);
    return r < w ? r : w;
}

/* A row's shapes: the ones that cross it, in the order they are painted; what each one's coverage is
 * known to be and up to which pixel; and the danger masks of the ones that asked for theirs, each
 * (its width + 31) / 32 words of `mask` from `mask_at`. */
typedef struct {
    uint8_t act[MC_MAX_PREP];
    uint8_t mask_state[MC_MAX_PREP]; /* 0 not built, 1 built, 2 none */
    uint16_t mask_at[MC_MAX_PREP];
    int nact, mask_used;
    int until[MC_MAX_PREP];
    float cov[MC_MAX_PREP];
    uint32_t mask[MC_SPAN_POOL];
} row_shapes_t;

/* The shapes on row y, and the columns [*fx0, *fx1) they may touch. */
static inline void row_shapes(row_shapes_t *r, int y, int *fx0, int *fx1)
{
    r->nact = r->mask_used = 0;
    *fx0 = F.bx1; *fx1 = F.bx0;
    for (int i = 0; i < F.nprep; i++) {
        const prep_t *p = &F.preps[i];
        if (y < p->y0 || y >= p->y1) continue;
        r->until[r->nact] = -1;
        r->mask_state[r->nact] = F.spans && span_of[i].kind != SPAN_NONE ? 0 : 2;
        r->act[r->nact++] = (uint8_t)i;
        if (p->x0 < *fx0) *fx0 = p->x0;
        if (p->x1 > *fx1) *fx1 = p->x1;
    }
}

/* The coverage of the row's shape j (p) at the pixel x, one inside its box: asked of shape_cover only
 * where it may have changed, that is, past its safe run and, with the spans, not before the next pixel
 * near one of its edges (a coverage of 0 or 1 away from any edge holds until then). */
static inline __attribute__((always_inline)) float row_cover(row_shapes_t *r, int j, const prep_t *p, int x, int y, float yc)
{
    if (x < r->until[j]) return r->cov[j];
    int safe;
    PROF_T(tc);
    const float c = shape_cover(p, x, y, &safe);
    r->cov[j] = c;
    r->until[j] = x + safe;
    if ((c == 0 || c >= MC_ONE) && r->mask_state[j] != 2) {
        const int w = p->x1 - p->x0;
        if (!r->mask_state[j]) {
            const int words = (w + 31) >> 5;
            if (r->mask_used + words > MC_SPAN_POOL) {
                pool_full |= MC_POOL_SPANS; /* both cores may set it: the same bit */
                r->mask_state[j] = 2;
                PROF_ADD(2, tc);
                return c;
            }
            r->mask_at[j] = (uint16_t)r->mask_used;
            r->mask_used += words;
            STAT(mc_stat_span_words = r->mask_used > mc_stat_span_words ? r->mask_used : mc_stat_span_words);
            span_row(r->act[j], yc, r->mask + r->mask_at[j]);
            r->mask_state[j] = 1;
        }
        const uint32_t *const mk = r->mask + r->mask_at[j];
        const int rel = x - p->x0;
        if (!((mk[rel >> 5] >> (rel & 31)) & 1u)) {
            const int nd = p->x0 + mask_next(mk, w, rel);
            if (nd > r->until[j]) r->until[j] = nd;
        }
    }
    PROF_ADD(2, tc);
    return c;
}

/* ── Compositing ──────────────────────────────────────────────────────────────────────────── */

/* src-over of a flat colour at an alpha, through a pixel coverage: the reference browser's 8-bit
 * arithmetic (Chromium/Skia's low-precision pipeline, fitted bit-exactly on flat fills:
 * a8 = round(alpha*255), out = round(c*a8/255) + (d*(256 - a8) >> 8)), the coverage as a lerp
 * towards that result. A layer holds what does not depend on the pixel. */
static void layer_make(layer_t *L, const float *src, float alpha)
{
    int a8 = (int)(alpha * 255.0f + 0.5f);
    if (a8 > 255) a8 = 255;
    L->on = a8 > 0;
    L->inv = 256 - a8;
    for (int k = 0; k < 3; k++) L->s[k] = ((int)src[k] * a8 + 127) / 255;
#ifdef MC_ALPHA
    L->s[3] = a8; /* the alpha channel: a layer of 255 */
#endif
}

static inline void over(int *dst, const layer_t *L, float cov)
{
    if (!L->on || cov <= 0) return;
    for (int k = 0; k < MC_CH; k++) {
        int d = dst[k];
        int full = L->s[k] + ((d * L->inv) >> 8);
        /* d + (full - d) * cov >= 0: truncation is the floor */
        dst[k] = cov >= 1 ? full : (int)((float)d + (float)(full - d) * cov + 0.5f);
    }
}

static void acc_tones(const mind_cubo_target_t *tg);

/* ── Output ───────────────────────────────────────────────────────────────────────────────── */

/* The sheen's rule, the body's and its accessories': a colour channel `v` toward the sheen's tone by
 * 0.04 + fresnel (at most 0.92) times the motion's share km, 8.4 fixed point. */
static inline int sheen_tone16(int v, float km, int fresnel)
{
    float t = 0.04f + (float)fresnel / 255.0f;
    t = (t > 0.92f ? 0.92f : t) * km;
    const float f = (float)v;
    return (int)((f + (MC_SHEEN_TONE - f) * t) * 16.0f + 0.5f);
}

/* The pixel in the target's format. RGB565 rounds each channel (r*31/255, g*63/255), without a
 * division: (v*249 + 1014) >> 11 and (v*253 + 505) >> 10 are exact for 0..255 (host test). */
static inline uint32_t pack(const mind_cubo_target_t *t, const int *c)
{
    int r = c[0] < 0 ? 0 : (c[0] > 255 ? 255 : c[0]);
    int g = c[1] < 0 ? 0 : (c[1] > 255 ? 255 : c[1]);
    int b = c[2] < 0 ? 0 : (c[2] > 255 ? 255 : c[2]);
    switch (t->format) {
    case MIND_CUBO_RGB565:
    case MIND_CUBO_RGB565_SWAPPED: {
        uint16_t v = (uint16_t)((((r * 249 + 1014) >> 11) << 11) | (((g * 253 + 505) >> 10) << 5) | ((b * 249 + 1014) >> 11));
        if (t->format == MIND_CUBO_RGB565_SWAPPED) v = (uint16_t)((v >> 8) | (v << 8));
        return v;
    }
    case MIND_CUBO_RGB888: return ((uint32_t)r << 16) | ((uint32_t)g << 8) | (uint32_t)b;
#ifdef MC_ALPHA
    case MIND_CUBO_RGBA8888_PREMUL: { /* bytes R G B A in memory (a little-endian host) */
        int a = c[3] < 0 ? 0 : (c[3] > 255 ? 255 : c[3]);
        return ((uint32_t)a << 24) | ((uint32_t)b << 16) | ((uint32_t)g << 8) | (uint32_t)r;
    }
#endif
    default: return 0xFF000000u | ((uint32_t)r << 16) | ((uint32_t)g << 8) | (uint32_t)b;
    }
}

/* Writes `n` copies of a packed pixel from (x, y). */
static inline void put_run(const mind_cubo_target_t *t, int x, int y, int n, uint32_t v)
{
    size_t o = (size_t)y * (size_t)t->stride + (size_t)x;
    switch (t->format) {
    case MIND_CUBO_RGB565:
    case MIND_CUBO_RGB565_SWAPPED: {
        uint16_t *p = (uint16_t *)t->buf + o;
        for (int i = 0; i < n; i++) p[i] = (uint16_t)v;
        break;
    }
    case MIND_CUBO_RGB888: {
        uint8_t *p = (uint8_t *)t->buf + o * 3;
        for (int i = 0; i < n; i++) { p[3 * i] = (uint8_t)(v >> 16); p[3 * i + 1] = (uint8_t)(v >> 8); p[3 * i + 2] = (uint8_t)v; }
        break;
    }
    default: {
        uint32_t *p = (uint32_t *)t->buf + o;
        for (int i = 0; i < n; i++) p[i] = v;
        break;
    }
    }
}

MC_HOT static void put_black(const mind_cubo_target_t *t, int x0, int x1, int y)
{
    if (x1 <= x0) return;
    PROF_T(tb);
    STAT(mc_stat_black_px += (unsigned long)(x1 - x0));
    size_t n = (size_t)(x1 - x0), o = (size_t)y * (size_t)t->stride + (size_t)x0;
    switch (t->format) {
    case MIND_CUBO_RGB565:
    case MIND_CUBO_RGB565_SWAPPED: memset((uint16_t *)t->buf + o, 0, n * 2); break;
    case MIND_CUBO_RGB888: memset((uint8_t *)t->buf + o * 3, 0, n * 3); break;
    case MIND_CUBO_XRGB8888:
        for (size_t i = 0; i < n; i++) ((uint32_t *)t->buf)[o + i] = 0xFF000000u;
        break;
#ifdef MC_ALPHA
    case MIND_CUBO_RGBA8888_PREMUL: memset((uint32_t *)t->buf + o, 0, n * 4); break; /* transparent */
#else
    case MIND_CUBO_RGBA8888_PREMUL: break; /* refused at prepare */
#endif
    }
    PROF_ADD(5, tb);
}

/* ── Preparing a frame ────────────────────────────────────────────────────────────────────── */

static void inverse3(const float m[3][3], float o[3][3])
{
    float a = m[0][0], b = m[0][1], c = m[0][2], d = m[1][0], e = m[1][1], f = m[1][2];
    float g = m[2][0], h = m[2][1], i = m[2][2];
    float A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
    float det = a * A + b * B + c * C;
    float id = fabsf(det) > 1e-12f ? 1 / det : 0;
    o[0][0] = A * id; o[0][1] = -(b * i - c * h) * id; o[0][2] = (b * f - c * e) * id;
    o[1][0] = B * id; o[1][1] = (a * i - c * g) * id;  o[1][2] = -(a * f - c * d) * id;
    o[2][0] = C * id; o[2][1] = -(a * h - b * g) * id; o[2][2] = (a * e - b * d) * id;
}

/* CSS rotateX(x) rotateY(y) rotateZ(z) (degrees, y down, z towards the viewer). */
static void css_rotation(float rx, float ry, float rz, float out[3][3])
{
    float cx = cosf(rx * MC_DEG), sx = sinf(rx * MC_DEG);
    float cy = cosf(ry * MC_DEG), sy = sinf(ry * MC_DEG);
    float cz = cosf(rz * MC_DEG), sz = sinf(rz * MC_DEG);
    float X[3][3] = {{1, 0, 0}, {0, cx, -sx}, {0, sx, cx}};
    float Y[3][3] = {{cy, 0, sy}, {0, 1, 0}, {-sy, 0, cy}};
    float Z[3][3] = {{cz, -sz, 0}, {sz, cz, 0}, {0, 0, 1}};
    float t[3][3];
    mind_cubo_mat_mul(Y, Z, t);
    mind_cubo_mat_mul(X, t, out);
}

static int to8(float v)
{
    int i = ifloor(v + 0.5f);
    return i < 0 ? 0 : (i > 255 ? 255 : i);
}

/* Flattened subpaths -> edges; false when the pool is full. */
static bool add_edges(const mc_flat_t *f, prep_t *p)
{
    p->e0 = F.nedges;
    for (int s = 0; s < f->nsub; s++) {
        int st = f->sub_start[s], n = f->sub_len[s];
        if (n < 1) continue;
        int ne = n > 1 ? n : 1; /* a lone point: a zero-length edge (a dot cap) */
        for (int i = 0; i < ne; i++) {
            if (F.nedges >= MC_EDGE_POOL) { pool_full |= MC_POOL_EDGES; return false; }
            int j = i + 1 < n ? i + 1 : 0;
            bool closing = j == 0;
            if (closing && n > 1 && !f->sub_closed[s] && !p->fill) continue;
            edge_t *e = &F.edges[F.nedges++];
            e->ax = f->x[st + i]; e->ay = f->y[st + i];
            e->dx = f->x[st + j] - e->ax; e->dy = f->y[st + j] - e->ay;
            float l2 = e->dx * e->dx + e->dy * e->dy;
            e->il2 = l2 > 0 ? 1 / l2 : 0;
            float il = l2 > 0 ? mc_rsqrt(l2) : 0;
            e->nx = l2 > 0 ? -e->dy * il : 1; e->ny = l2 > 0 ? e->dx * il : 0;
            e->stroke = (uint8_t)(!(closing && n > 1 && !f->sub_closed[s]));
        }
    }
    p->ne = F.nedges - p->e0;
    return true;
}

/* A filled path's edges by height (part units), for the winding: MC_WIND_BANDS bands over the heights
 * its edges span, each with the edges that reach it. An edge counts at a point only when its two ends'
 * heights hold the point's, and the band of a height, (int)((y - wy0) wk), never decreases with it:
 * the band of the point's height lists every edge that can count there, so the winding is the same
 * number as over all of them. Not worth it under 12 edges; none past 256 or with the pool full. */
static void bin_winding(prep_t *p)
{
    p->wk = 0;
    if (!p->fill || p->ne < 12 || p->ne > 256) return;
    const edge_t *E = &F.edges[p->e0];
    float lo = 1e30f, hi = -1e30f;
    for (int i = 0; i < p->ne; i++) {
        const float ay = E[i].ay, by = E[i].ay + E[i].dy;
        if (ay < lo) lo = ay;
        if (by < lo) lo = by;
        if (ay > hi) hi = ay;
        if (by > hi) hi = by;
    }
    if (!(hi - lo > 1e-6f) || !(hi - lo < 1e30f)) return;
    const float wk = (float)MC_WIND_BANDS / (hi - lo);
#define MC_WIND_BAND(y) ((y - lo) * wk >= (float)MC_WIND_BANDS ? MC_WIND_BANDS - 1 : ((y - lo) * wk > 0 ? (int)((y - lo) * wk) : 0))
    int count[MC_WIND_BANDS] = {0}, total = 0;
    for (int i = 0; i < p->ne; i++) {
        const float ay = E[i].ay, by = E[i].ay + E[i].dy, y0 = ay < by ? ay : by, y1 = ay < by ? by : ay;
        for (int b = MC_WIND_BAND(y0); b <= MC_WIND_BAND(y1); b++) { count[b]++; total++; }
    }
    if (F.nwind + total > MC_WIND_POOL) { pool_full |= MC_POOL_WIND; return; }
    uint16_t *const ws = &F.wind_start[F.nwind_shapes * (MC_WIND_BANDS + 1)];
    int at = F.nwind;
    for (int b = 0; b < MC_WIND_BANDS; b++) { ws[b] = (uint16_t)at; at += count[b]; count[b] = 0; }
    ws[MC_WIND_BANDS] = (uint16_t)at;
    for (int i = 0; i < p->ne; i++) {
        const float ay = E[i].ay, by = E[i].ay + E[i].dy, y0 = ay < by ? ay : by, y1 = ay < by ? by : ay;
        for (int b = MC_WIND_BAND(y0); b <= MC_WIND_BAND(y1); b++) F.wind_index[ws[b] + count[b]++] = (uint8_t)i;
    }
#undef MC_WIND_BAND
    p->wind0 = (uint16_t)(F.nwind_shapes * (MC_WIND_BANDS + 1));
    p->wy0 = lo;
    p->wk = wk;
    F.nwind = at;
    F.nwind_shapes++;
}

/* Bins a path shape's edges into screen tiles: an edge goes into every tile its screen segment,
 * grown by the stroke and the antialiasing, touches. */
static void bin_tiles(prep_t *p, const part_map_t *mp, const float r1[3], const float r2[3], float reach)
{
    p->tile0 = -1;
    p->ntx = (p->x1 - p->x0 + MC_TILE - 1) / MC_TILE;
    p->nty = (p->y1 - p->y0 + MC_TILE - 1) / MC_TILE;
    int nt = p->ntx * p->nty;
    if (nt <= 0) return;
    if (F.ntiles + nt > MC_TILE_POOL) { pool_full |= MC_POOL_TILES; return; }
    int t0 = F.ntiles;
    /* two passes: count, then fill (counts in tile_start, shifted) */
    MC_COLD static uint16_t count[MC_TILE_POOL];
    memset(&count[t0], 0, sizeof(uint16_t) * (size_t)nt);
    MC_COLD static int16_t ebox[MC_EDGE_POOL][4];
    for (int i = 0; i < p->ne; i++) {
        const edge_t *e = &F.edges[p->e0 + i];
        float ax, ay, bx, by;
        part_to_screen(mp, r1, r2, F.k, e->ax, e->ay, &ax, &ay);
        part_to_screen(mp, r1, r2, F.k, e->ax + e->dx, e->ay + e->dy, &bx, &by);
        int tx0 = (int)floorf(((ax < bx ? ax : bx) - reach - (float)p->x0) / MC_TILE);
        int tx1 = (int)floorf(((ax > bx ? ax : bx) + reach - (float)p->x0) / MC_TILE);
        int ty0 = (int)floorf(((ay < by ? ay : by) - reach - (float)p->y0) / MC_TILE);
        int ty1 = (int)floorf(((ay > by ? ay : by) + reach - (float)p->y0) / MC_TILE);
        tx0 = tx0 < 0 ? 0 : tx0; ty0 = ty0 < 0 ? 0 : ty0;
        tx1 = tx1 >= p->ntx ? p->ntx - 1 : tx1; ty1 = ty1 >= p->nty ? p->nty - 1 : ty1;
        ebox[i][0] = (int16_t)tx0; ebox[i][1] = (int16_t)ty0; ebox[i][2] = (int16_t)tx1; ebox[i][3] = (int16_t)ty1;
        for (int ty = ty0; ty <= ty1; ty++)
            for (int tx = tx0; tx <= tx1; tx++) count[t0 + ty * p->ntx + tx]++;
    }
    int total = 0;
    for (int t = 0; t < nt; t++) total += count[t0 + t];
    if (F.nindex + total > MC_TILE_INDEX_POOL) { pool_full |= MC_POOL_INDEX; return; }
    int at = F.nindex;
    for (int t = 0; t < nt; t++) { F.tile_start[t0 + t] = (uint16_t)at; at += count[t0 + t]; count[t0 + t] = 0; }
    F.tile_start[t0 + nt] = (uint16_t)at;
    for (int i = 0; i < p->ne; i++)
        for (int ty = ebox[i][1]; ty <= ebox[i][3]; ty++)
            for (int tx = ebox[i][0]; tx <= ebox[i][2]; tx++) {
                int t = t0 + ty * p->ntx + tx;
                F.tile_index[F.tile_start[t] + count[t]++] = (uint16_t)i;
            }
    F.nindex = at;
    F.ntiles += nt;
    p->tile0 = t0;
}

/* Prepares one shape of a part (its segments in segs) for the rows: its edges, screen box, tiles and
 * spans, painted with F.layers[layer]. `scale_px` is generously px per part unit, tol the flattening's. */
static void prep_shape(const mind_cubo_shape_t *sh, const mind_cubo_seg_t *segs, int pi, uint8_t layer,
                       const part_map_t *mp, const float r1[3], const float r2[3], float k, float scale_px, float tol)
{
    if (F.nprep >= MC_MAX_PREP) { pool_full |= MC_POOL_PREPS; return; }
    prep_t *p = &F.preps[F.nprep];
    memset(p, 0, sizeof *p);
    p->part = pi;
    p->layer = layer;
    p->fill = sh->fill != 0;
    p->hw = sh->stroke / 2;
    p->tile0 = -1;
    float bb[4];
    if (sh->kind == MC_SHAPE_ELLIPSE && fabsf(sh->rx - sh->ry) < 1e-6f) {
        p->circle = true;
        p->cx = sh->cx; p->cy = sh->cy; p->r = sh->rx;
        bb[0] = sh->cx - sh->rx; bb[1] = sh->cy - sh->ry; bb[2] = sh->cx + sh->rx; bb[3] = sh->cy + sh->ry;
    } else {
        flat_tmp.npts = 0; flat_tmp.nsub = 0;
        if (sh->kind == MC_SHAPE_ELLIPSE) {
            float rm = sh->rx > sh->ry ? sh->rx : sh->ry;
            float c = 1 - tol / (rm > 1e-3f ? rm : 1e-3f);
            int n = c > -1 && c < 1 ? (int)ceilf(MC_PI / acosf(c)) : 16;
            n = n < 24 ? 24 : (n > 256 ? 256 : n);
            flat_tmp.nsub = 1; flat_tmp.sub_start[0] = 0; flat_tmp.sub_len[0] = n; flat_tmp.sub_closed[0] = true;
            for (int i = 0; i < n; i++) {
                float a = 2 * MC_PI * (float)i / (float)n;
                flat_tmp.x[i] = sh->cx + sh->rx * cosf(a);
                flat_tmp.y[i] = sh->cy + sh->ry * sinf(a);
            }
            flat_tmp.npts = n;
        } else {
            mc_flatten(&segs[sh->seg0], sh->nseg, tol, &flat_tmp);
        }
        if (!add_edges(&flat_tmp, p) || p->ne == 0) return;
        bb[0] = bb[1] = 1e9f; bb[2] = bb[3] = -1e9f;
        for (int i = 0; i < flat_tmp.npts; i++) {
            float x = flat_tmp.x[i], y = flat_tmp.y[i];
            if (x < bb[0]) bb[0] = x;
            if (y < bb[1]) bb[1] = y;
            if (x > bb[2]) bb[2] = x;
            if (y > bb[3]) bb[3] = y;
        }
    }
    bb[0] -= p->hw; bb[1] -= p->hw; bb[2] += p->hw; bb[3] += p->hw;
    float sx0 = 1e9f, sy0 = 1e9f, sx1 = -1e9f, sy1 = -1e9f;
    for (int c = 0; c < 4; c++) {
        float sx, sy;
        part_to_screen(mp, r1, r2, k, bb[(c & 1) ? 2 : 0], bb[(c & 2) ? 3 : 1], &sx, &sy);
        if (sx < sx0) sx0 = sx;
        if (sy < sy0) sy0 = sy;
        if (sx > sx1) sx1 = sx;
        if (sy > sy1) sy1 = sy;
    }
    p->x0 = (int)floorf(sx0) - 1; p->y0 = (int)floorf(sy0) - 1;
    p->x1 = (int)ceilf(sx1) + 2; p->y1 = (int)ceilf(sy1) + 2;
    if (p->x0 < F.bx0) p->x0 = F.bx0;
    if (p->y0 < F.by0) p->y0 = F.by0;
    if (p->x1 > F.bx1) p->x1 = F.bx1;
    if (p->y1 > F.by1) p->y1 = F.by1;
    if (p->x0 >= p->x1 || p->y0 >= p->y1) return;
    if (!p->circle) bin_tiles(p, mp, r1, r2, p->hw * scale_px + 1.5f);
    if (!p->circle) bin_winding(p);
    span_of[F.nprep].kind = SPAN_NONE;
    if (F.spans) span_prepare(F.nprep, p, mp, r1, r2, bb, p->hw * scale_px + 1.5f);
    F.nprep++;
}

/* The accessories' parts (mc_accface.c) in front of the features: each part's map folds its affine into
 * the plane's inverse (place 0, scale 1, look 0, blink 1), and its shapes are painted with the slot's
 * colour or a lens's white. */
static void prep_accessories(const mind_cubo_scene_t *sc, float fs, const float Hi[3][3], float plane_x, float plane_y,
                             const float r1[3], const float r2[3], float k)
{
    MC_COLD static mc_accface_part_t parts[MC_ACC_PARTS];
    const mind_cubo_dress_t *d = &sc->dress;
    const float fop = clamp01(sc->face_opacity);
    layer_make(&F.layers[LAYER_EYES], d->eyes_rgb, fop);
    layer_make(&F.layers[LAYER_FACE], d->face_rgb, fop);
    static const float WHITE[3] = {255, 255, 255};
    layer_make(&F.layers[LAYER_LENS + 0], WHITE, MF_ACCESSORY_ALPHA_LENS * fop);
    layer_make(&F.layers[LAYER_LENS + 1], WHITE, MF_ACCESSORY_ALPHA_GLARE * fop);
    layer_make(&F.layers[LAYER_LENS + 2], WHITE, MF_ACCESSORY_ALPHA_SHINE * fop);
    const int n = mc_accface_parts(d, sc->look_l, sc->look_r, parts);
    const float s = 100.0f / MC_FACE_WIDTH;
    for (int i = 0; i < n; i++) {
        const mc_accface_part_t *part = &parts[i];
        part_map_t *mp = &F.maps[3 + i];
        memset(mp, 0, sizeof *mp);
        mp->acc = true;
        for (int j = 0; j < 6; j++) mp->fwd[j] = part->m[j] * fs;
        const float *f = mp->fwd;
        const float det = f[0] * f[3] - f[1] * f[2];
        if (!(fabsf(det) > 1e-9f)) continue;
        /* the inverse of fwd's linear part, and of its translation over s (the plane is in box units) */
        const float l00 = f[3] / det, l01 = -f[2] / det, l10 = -f[1] / det, l11 = f[0] / det;
        const float N[3][3] = {
            {l00, l01, -(l00 * f[4] + l01 * f[5]) / s},
            {l10, l11, -(l10 * f[4] + l11 * f[5]) / s},
            {0, 0, 1},
        };
        for (int r = 0; r < 3; r++)
            for (int c = 0; c < 3; c++) mp->h[r][c] = N[r][0] * Hi[0][c] + N[r][1] * Hi[1][c] + N[r][2] * Hi[2][c];
        mp->ox = F.ox; mp->oy = F.oy; mp->inv_k = 1 / k;
        mp->plane_x = plane_x; mp->plane_y = plane_y;
        mp->scale = 1; mp->blink = 1; mp->inv_scale = 1; mp->inv_blink = 1;
        mp->gx = s * mp->inv_k;
        /* px per part unit, generously: the part's largest stretch through the perspective's ~1.4x */
        const float sv = sqrtf(fmaxf(f[0] * f[0] + f[1] * f[1], f[2] * f[2] + f[3] * f[3]));
        const float scale_px = k * (MC_FACE_WIDTH / 100.0f) * sv * 1.4f, tol = 0.1f / scale_px;
        for (int j = 0; j < part->nshapes; j++) {
            const mc_accface_shape_t *a = &part->shapes[j];
            const uint8_t layer = a->paint != MC_PAINT_MAIN ? (uint8_t)(LAYER_LENS + a->paint - MC_PAINT_LENS)
                                : a->slot == MIND_CUBO_SLOT_FACE ? LAYER_FACE : LAYER_EYES;
            prep_shape(&a->shape, a->segs, 3 + i, layer, mp, r1, r2, k, scale_px, tol);
        }
    }
}

static void prepare(const mind_cubo_scene_t *sc, const mind_cubo_glyph_t *glyph,
                    const mind_cubo_target_t *tg, int box_px, int cx, int cy);

static int dirty_slot(const mind_cubo_target_t *tg, int box, bool *valid);

/* The buffer already holds this very frame. */
bool mc_frame_held(const mind_cubo_scene_t *sc, const mind_cubo_glyph_t *glyph,
                   const mind_cubo_target_t *tg, int box_px, int cx, int cy)
{
    if (!sc || !tg || !tg->buf) return false;
    for (int i = 0; i < 2; i++) {
        if (dirty[i].buf != tg->buf || !dirty[i].held) continue;
        if (dirty[i].box == box_px && dirty[i].cx == cx && dirty[i].cy == cy && dirty[i].w == tg->w
            && dirty[i].h == tg->h && dirty[i].stride == tg->stride && dirty[i].format == tg->format
            && dirty[i].glyph == glyph && (!glyph || dirty[i].glyph_version == glyph->version)
            && !memcmp(&dirty[i].scene, sc, sizeof *sc))
            return true;
    }
    return false;
}

static inline void note_word(uint32_t h[2], uint32_t w)
{
    h[0] = (h[0] ^ w) * 0x9E3779B1u;
    h[0] ^= h[0] >> 15;
    h[1] = (h[1] + w) * 0x85EBCA6Bu;
    h[1] = (h[1] << 13) | (h[1] >> 19);
}

static inline void note_floats(uint32_t h[2], const float *f, int n)
{
    for (int i = 0; i < n; i++) {
        uint32_t w;
        memcpy(&w, &f[i], sizeof w);
        note_word(h, w);
    }
}

/* The prepared face, noted: every value the rows read of a shape goes into its hashes (its tiles, bands
 * and spans come from these). */
static void face_note(face_note_t *out)
{
    out->n = F.nprep;
    for (int i = 0; i < F.nprep; i++) {
        const prep_t *p = &F.preps[i];
        const part_map_t *m = &F.maps[p->part];
        const layer_t *l = &F.layers[p->layer];
        uint32_t *h = out->shape[i].h;
        h[0] = 0x811C9DC5u; h[1] = 0x9747B28Cu;
        note_word(h, (uint32_t)p->part | (uint32_t)p->layer << 8 | (uint32_t)p->circle << 16 | (uint32_t)p->fill << 17
                     | (uint32_t)m->acc << 18);
        note_floats(h, &p->hw, 1);
        note_floats(h, &p->cx, 1); note_floats(h, &p->cy, 1); note_floats(h, &p->r, 1);
        note_word(h, (uint32_t)p->ne);
        for (int e = p->e0; e < p->e0 + p->ne; e++) {
            note_floats(h, &F.edges[e].ax, 7);
            note_word(h, F.edges[e].stroke);
        }
        note_floats(h, &m->h[0][0], 9);
        const float mv[] = {m->ox, m->oy, m->inv_k, m->plane_x, m->plane_y, m->place_x, m->place_y, m->scale,
                            m->look_x, m->look_y, m->blink, m->blink_cy, m->inv_scale, m->inv_blink, m->gx};
        note_floats(h, mv, (int)(sizeof mv / sizeof mv[0]));
        note_floats(h, m->fwd, 6);
        for (int c = 0; c < MC_CH; c++) note_word(h, (uint32_t)l->s[c]);
        note_word(h, (uint32_t)l->inv); note_word(h, (uint32_t)l->on);
        out->shape[i].x0 = (int16_t)p->x0; out->shape[i].y0 = (int16_t)p->y0;
        out->shape[i].x1 = (int16_t)p->x1; out->shape[i].y1 = (int16_t)p->y1;
    }
}

/* Grows r (x0, y0, x1, y1) to hold the boxes of the shapes that differ between two faces. A shape
 * added or removed moves the ones after it, which then differ too: more rows than needed, never fewer. */
static void face_changed(const face_note_t *a, const face_note_t *b, int r[4], int16_t (*boxes)[4], int *nboxes)
{
    const int n = a->n > b->n ? a->n : b->n;
    for (int i = 0; i < n; i++) {
        const bool ina = i < a->n, inb = i < b->n;
        if (ina && inb && !memcmp(&a->shape[i], &b->shape[i], sizeof a->shape[i])) continue;
        for (int w = 0; w < 2; w++) {
            if (!(w ? inb : ina)) continue;
            const int16_t *q = w ? &b->shape[i].x0 : &a->shape[i].x0;
            if (q[0] >= q[2] || q[1] >= q[3]) continue;
            if (boxes) memcpy(boxes[(*nboxes)++], q, sizeof boxes[0]);
            if (q[0] < r[0]) r[0] = q[0];
            if (q[1] < r[1]) r[1] = q[1];
            if (q[2] > r[2]) r[2] = q[2];
            if (q[3] > r[3]) r[3] = q[3];
        }
    }
}

/* Two scenes draw the same body: they differ at most in what the face alone reads (prepare_face: the
 * face plane's angles, the eyes, the mouth and the face's accessories). Any other difference, a field
 * added later included, is the body's. */
static bool same_body(const mind_cubo_scene_t *a, const mind_cubo_scene_t *b)
{
    mind_cubo_scene_t t = *a;
    memcpy(t.face, b->face, sizeof t.face);
    memcpy(t.face_spin, b->face_spin, sizeof t.face_spin);
    memcpy(t.face_turn, b->face_turn, sizeof t.face_turn);
    memcpy(t.look_l, b->look_l, sizeof t.look_l);
    memcpy(t.look_r, b->look_r, sizeof t.look_r);
    t.blink = b->blink; t.mouth_open = b->mouth_open; t.mouth_press = b->mouth_press;
    t.face_opacity = b->face_opacity;
    t.dress.eyes = b->dress.eyes; t.dress.face = b->dress.face;
    memcpy(t.dress.eyes_rgb, b->dress.eyes_rgb, sizeof t.dress.eyes_rgb);
    memcpy(t.dress.face_rgb, b->dress.face_rgb, sizeof t.dress.face_rgb);
    memcpy(t.dress.glasses, b->dress.glasses, sizeof t.dress.glasses);
    memcpy(t.dress.moustache, b->dress.moustache, sizeof t.dress.moustache);
    t.dress.sway = b->dress.sway;
    return !memcmp(&t, b, sizeof t);
}

/* Two slots' buffers were drawn for the same view. */
static bool same_view(int a, int b)
{
    return dirty[a].left == dirty[b].left && dirty[a].top == dirty[b].top && dirty[a].box == dirty[b].box
        && dirty[a].w == dirty[b].w && dirty[a].h == dirty[b].h && dirty[a].stride == dirty[b].stride
        && dirty[a].cx == dirty[b].cx && dirty[a].cy == dirty[b].cy && dirty[a].format == dirty[b].format
        && dirty[a].spans == dirty[b].spans;
}

bool mind_cubo_prepare(const mind_cubo_scene_t *sc, const mind_cubo_glyph_t *glyph,
                       const mind_cubo_target_t *tg, int box_px, int cx, int cy)
{
    F.ready = false;
    if (!sc || !tg || !tg->buf) return false;
    for (int i = 0; i < 2; i++)
        if (dirty[i].rough) stretch(i); /* a draft nobody finished: before its rows' columns are lost */
    if (mc_frame_held(sc, glyph, tg, box_px, cx, cy)) return false; /* nothing to draw */
    /* a draft: the frame at half its size, at the box's top left corner (a whole, even box inside the
     * target), for mind_cubo_finish to stretch over the box */
    const int left = cx - box_px / 2, top = cy - box_px / 2, half = box_px / 2;
    const bool draft = draft_next && box_px >= 4 && box_px % 2 == 0 && box_px <= MC_DIRTY_ROWS && left >= 0 && top >= 0
        && left + box_px <= tg->w && top + box_px <= tg->h;
    PROF_T(t0);
    if (draft) prepare(sc, glyph, tg, half, left + half / 2, top + half / 2);
    else prepare(sc, glyph, tg, box_px, cx, cy);
    PROF_ADD(0, t0);
    if (!F.ready) return false;
    /* the target's slot: what its rows held, and from now on, this frame */
    bool valid;
    int slot = dirty_slot(tg, box_px, &valid);
    if (slot < 0) {
        slot = dirty_next;
        dirty_next ^= 1;
        dirty[slot].buf = tg->buf;
    }
    if (!valid) {
        dirty[slot].left = F.left; dirty[slot].top = F.top; dirty[slot].box = box_px;
        dirty[slot].w = tg->w; dirty[slot].h = tg->h; dirty[slot].stride = tg->stride;
        if (draft) /* a draft over a buffer that holds who knows what: all of the box goes */
            for (int ry = 0; ry < box_px; ry++) { dirty[slot].lo[ry] = 0; dirty[slot].hi[ry] = (int16_t)(box_px - 1); }
    }
    F.slot = slot;
    F.slot_valid = valid || draft;
    F.rlo = dirty[slot].lo; F.rhi = dirty[slot].hi;
    if (draft) { /* its rows keep their own columns, and blacken nothing: the stretch does */
        F.rlo = half_lo; F.rhi = half_hi;
        for (int j = 0; j <= half; j++) { half_lo[j] = 1; half_hi[j] = 0; }
    }
    /* the rows to draw: all, or, over the body the buffer already holds, those of the shapes of the
     * face that changed (none: the face draws the same) */
    MC_COLD static face_note_t now;
    face_note(&now);
    F.ry0 = F.by0; F.ry1 = F.by1;
    F.nchanged = -1;
    F.draft = draft; /* always the whole frame */
    if (!F.draft && valid && dirty[slot].held && dirty[slot].cx == cx && dirty[slot].cy == cy && dirty[slot].format == tg->format
        && dirty[slot].spans == F.spans && same_body(&dirty[slot].scene, sc)) {
        int r[4] = {0, F.by1, 0, F.by0};
        F.nchanged = 0;
        face_changed(&dirty[slot].face, &now, r, F.changed, &F.nchanged);
        F.ry0 = r[1] < F.by0 ? F.by0 : r[1];
        F.ry1 = r[3] > F.by1 ? F.by1 : r[3];
        if (F.ry0 > F.ry1) F.ry0 = F.ry1;
    }
    dirty[slot].face = now;
    dirty[slot].spans = F.spans;
    dirty[slot].held = !F.draft;
    dirty[slot].draft = dirty[slot].rough = F.draft;
    dirty[slot].scene = *sc;
    dirty[slot].glyph = glyph;
    dirty[slot].glyph_version = glyph ? glyph->version : 0;
    dirty[slot].cx = cx; dirty[slot].cy = cy;
    dirty[slot].format = tg->format;
    return true;
}

/* The scene without its breath's whole pixels, which it returns. */
int mc_split_breath(const mind_cubo_scene_t *sc, int box_px, bool whole_px, mind_cubo_scene_t *s)
{
    float k = (float)box_px / 100.0f;
    float off = sc->breath * k;
    int n = (int)floorf(off + 0.5f);
    *s = *sc;
    s->breath = whole_px ? 0.0f : (off - (float)n) / k;
    return n;
}

bool mind_cubo_prepare_breath(const mind_cubo_scene_t *sc, const mind_cubo_glyph_t *glyph,
                              const mind_cubo_target_t *tg, int box_px, int cx, int cy, bool whole_px, int *dy)
{
    if (dy) *dy = 0;
    if (!sc) { F.ready = false; return false; }
    mind_cubo_scene_t s;
    int n = mc_split_breath(sc, box_px, whole_px, &s);
    if (dy) *dy = n;
    return mind_cubo_prepare(&s, glyph, tg, box_px, cx, cy);
}

bool mind_cubo_holds_breath(const mind_cubo_scene_t *sc, const mind_cubo_glyph_t *glyph,
                            const mind_cubo_target_t *tg, int box_px, int cx, int cy, bool whole_px, int *dy)
{
    if (dy) *dy = 0;
    if (!sc || !tg || !tg->buf) return false;
    mind_cubo_scene_t s;
    int n = mc_split_breath(sc, box_px, whole_px, &s);
    if (dy) *dy = n;
    return mc_frame_held(&s, glyph, tg, box_px, cx, cy);
}

/* The face: the plane's transform and the parts. It reads the scene, the glyph and the view (F.ox, F.oy,
 * the box and k) and writes the face's own state (the shapes with their edges, tiles, bands and spans,
 * the maps and the layers), nothing of the body's: a helper may run it beside the body's preparation
 * (mind_cubo_set_helper). */
typedef struct { const mind_cubo_scene_t *sc; const mind_cubo_glyph_t *glyph; float k; } face_job_t;
static void prepare_face(void *arg)
{
    const face_job_t *const job = arg;
    const mind_cubo_scene_t *const sc = job->sc;
    const mind_cubo_glyph_t *const glyph = job->glyph;
    const float k = job->k;
    F.nprep = 0; F.nedges = 0; F.ntiles = 0; F.nindex = 0; F.nwind = 0; F.nwind_shapes = 0;
    pool_full = 0;
    float fop = clamp01(sc->face_opacity);
    F.eye_alpha = MC_FEATURE_ALPHA * fop;
    const bool dressed = sc->dress.eyes || sc->dress.face;
    if (glyph && (glyph->parts || dressed) && fop > 0) {
        float f[3];
        mind_cubo_feature_rgb(sc->colour, f);
        for (int i = 0; i < 3; i++) F.feature[i] = (float)to8(f[i]);
        layer_make(&F.layers[LAYER_FEATURE], F.feature, F.eye_alpha);
        float R[3][3], fh[3][3];
        /* the spin's wobble turns the plane only; its drop lowers it (facePlaneTransform) */
        css_rotation(sc->face[0], sc->face[1] + sc->face_spin[1], sc->face[2] + sc->face_spin[2], R);
        mc_head_matrix(sc->face[0], sc->face[1], sc->face[2], fh);
        /* a turn's wobble turns the plane on the left of its own turn and carries it round the cube
         * (facePlaneTransform's rotate3d): in the plane's y-down space the same rotation is about
         * (-x, y, -z) */
        if (sc->face_turn[3] != 0 && isfinite(sc->face_turn[3])) {
            const float axc[3] = {-sc->face_turn[0], sc->face_turn[1], -sc->face_turn[2]};
            float w[3][3], t[3][3];
            mind_cubo_rot_axis(axc, sc->face_turn[3], w);
            mind_cubo_mat_mul(w, R, t);
            memcpy(R, t, sizeof t);
            mind_cubo_rot_axis(sc->face_turn, sc->face_turn[3], w);
            mind_cubo_mat_mul(w, fh, t);
            memcpy(fh, t, sizeof t);
        }
        float r1[3] = {R[0][0], R[1][0], R[2][0]}, r2[3] = {R[0][1], R[1][1], R[2][1]};
        /* the avatar's face layout (mind_cubo_set_avatar): its plane's depth, its drop and its scale;
         * the cube's adds nothing and multiplies by 1, so its face is today's to the bit */
        const float depth = MC_FACE_DEPTH + face_layout.d, fs = 1 + face_layout.s;
        float plane_x = fh[0][2] * depth, plane_y = -fh[1][2] * depth + sc->face_spin[0] + face_layout.y;
        float H[3][3] = {
            {r1[0], r2[0], 0},
            {r1[1], r2[1], 0},
            {-r1[2] / MC_CUBE_PERSPECTIVE, -r2[2] / MC_CUBE_PERSPECTIVE, 1},
        };
        float Hi[3][3];
        inverse3(H, Hi);
        mc_mouth_frame(&glyph->mouth, sc->mouth_open, sc->mouth_press, &mouth_now);
        const mind_cubo_part_t *parts[3] = {&glyph->left, &mouth_now, &glyph->right};
        const bool hide_eyes = mc_dress_hides_eyes(&sc->dress);
        /* a moustache lowers the mouth under it */
        const float mouth_y = mc_dress_has_moustache(&sc->dress) ? MF_ACCESSORY_MOUTH_Y_MOUSTACHE : MC_MOUTH_Y;
        for (int pi = 0; pi < 3 && glyph->parts; pi++) {
            const mind_cubo_part_t *part = parts[pi];
            part_map_t *mp = &F.maps[pi];
            memcpy(mp->h, Hi, sizeof Hi);
            mp->ox = F.ox; mp->oy = F.oy; mp->inv_k = 1 / k;
            mp->plane_x = plane_x; mp->plane_y = plane_y;
            bool eye = pi != 1;
            mp->place_x = (pi == 0 ? -MC_EYE_X : pi == 2 ? MC_EYE_X : 0) * fs;
            mp->place_y = (eye ? MC_EYE_Y : mouth_y) * fs;
            mp->scale = (eye ? MC_EYE_SCALE : MC_MOUTH_SCALE) * fs;
            mp->look_x = pi == 0 ? sc->look_l[0] : pi == 2 ? sc->look_r[0] : 0;
            mp->look_y = pi == 0 ? sc->look_l[1] : pi == 2 ? sc->look_r[1] : 0;
            float bl = eye && part->blinks ? sc->blink : 1;
            mp->blink = bl > 0.01f ? bl : 0.01f;
            mp->blink_cy = (part->bbox[1] + part->bbox[3]) / 2;
            mp->inv_scale = 1 / mp->scale;
            mp->inv_blink = 1 / mp->blink;
            mp->gx = (100.0f / MC_FACE_WIDTH) / mp->scale * mp->inv_k;
            if (!part->drawn) continue;
            /* px per part unit, generously (the perspective magnifies up to ~1.4x here) */
            float scale_px = k * (MC_FACE_WIDTH / 100.0f) * mp->scale * 1.4f;
            float tol = 0.1f / scale_px;
            for (int si = 0; si < part->nshapes; si++) {
                /* behind sunglasses an eye keeps only its brow */
                if (eye && hide_eyes && !part->shapes[si].brow) continue;
                prep_shape(&part->shapes[si], part->segs, pi, LAYER_FEATURE, mp, r1, r2, k, scale_px, tol);
            }
        }
        if (dressed) prep_accessories(sc, fs, Hi, plane_x, plane_y, r1, r2, k);
    }
}

static void prepare(const mind_cubo_scene_t *sc, const mind_cubo_glyph_t *glyph,
                    const mind_cubo_target_t *tg, int box_px, int cx, int cy)
{
    F.ready = false;
    if (!sc || !tg || !tg->buf || box_px <= 0) return;
#ifndef MC_ALPHA
    if (tg->format == MIND_CUBO_RGBA8888_PREMUL) return; /* drawn only by a build with MC_ALPHA */
#endif
    /* The body of the frame prepared last, in the same view: it is prepared already (the body's state
     * here and the mesh's), and only the face is left. */
    if (body_last.known && body_last.box == box_px && body_last.cx == cx && body_last.cy == cy && body_last.w == tg->w
        && body_last.h == tg->h && body_last.stride == tg->stride && body_last.format == tg->format
        && body_last.spans == spans_on && same_body(&body_last.scene, sc)) {
        face_job_t face = {sc, glyph, F.k};
        prepare_face(&face);
        F.ready = true;
        return;
    }
    body_last.known = false;
    F.box = box_px;
    F.spans = spans_on;
    F.round_in = F.round_out = false;
    F.left = cx - box_px / 2; F.top = cy - box_px / 2;
    F.bx0 = F.left < 0 ? 0 : F.left; F.by0 = F.top < 0 ? 0 : F.top;
    F.bx1 = F.left + box_px > tg->w ? tg->w : F.left + box_px;
    F.by1 = F.top + box_px > tg->h ? tg->h : F.top + box_px;
    if (F.bx0 >= F.bx1 || F.by0 >= F.by1) return;

    /* The cube: head x orientation. */
    float head[3][3], m[3][3];
    mc_head_matrix(sc->head[0], sc->head[1], sc->head[2], head);
    mind_cubo_mat_mul(head, sc->orient, m);

    /* The body accessories, drawn with a mesh body (mc_body_dress): they ride the head times the
     * dress's ride, each part bent by the head accessory's sway, the head accessory in its own stretch.
     * The whole view is framed about the box's centre (mc_avatar_view): the shape's own zoom, and with a
     * head accessory the room for it, the breath on top, unzoomed. */
    const float k0 = (float)box_px / 100.0f;
    int head_worn = -1, neck_worn = -1;
    {
        const mc_acc_body_t *worn[2] = {NULL, NULL};
        const uint8_t pick[2] = {sc->dress.head, sc->dress.neck};
        static const int SLOT[2] = {MIND_CUBO_SLOT_HEAD, MIND_CUBO_SLOT_NECK};
        const mc_acc_body_t *table = mc_acc_bodies();
        for (int w = 0; w < 2; w++) {
            const int index = (int)pick[w] - 1;
            if (index < 0 || mind_cubo_accessory_slot(index) != SLOT[w]) continue;
            for (int i = 0; i < MC_ACC_BODY_COUNT; i++)
                if (table[i].accessory == index) worn[w] = &table[i];
        }
        float ride[3][3], hr[3][3];
        bool zero = true;
        for (int i = 0; i < 9; i++) zero = zero && sc->dress.ride[i / 3][i % 3] == 0;
        if (zero || !isfinite(sc->dress.ride[0][0])) { static const float I[3][3] = {{1, 0, 0}, {0, 1, 0}, {0, 0, 1}}; memcpy(ride, I, sizeof ride); }
        else memcpy(ride, sc->dress.ride, sizeof ride);
        mind_cubo_mat_mul(head, ride, hr);
        const int track = sc->dress.track >= 1 && sc->dress.track <= 3 ? sc->dress.track - 1 : -1;
        const float at = isfinite(sc->dress.track_at) ? sc->dress.track_at : 0; /* floorf's int of a NaN or an infinity: undefined */
        /* the stretch as below; the head accessory's own (its lagging jiggle), the body's times the
         * dress's, checked the same way (0 in the dress: the body's) */
        float body_y = 1 + sc->stretch_m1;
        if (!(body_y > 0.25f && body_y < 4.0f)) body_y = 1;
        float hat_y = body_y * (1 + sc->dress.hat_stretch_m1);
        if (!(hat_y > 0.25f && hat_y < 4.0f)) hat_y = body_y;
        F.dressed = mc_body_dress(worn[0], worn[1], mind_cubo_avatar_drawn(), hr, track, at, body_y, hat_y, sc->dress.hat_sway);
        if (F.dressed && worn[0]) head_worn = (int)pick[0] - 1;
        if (F.dressed && worn[1]) neck_worn = (int)pick[1] - 1;
        if (F.dressed)
            for (int w = 0; w < 2; w++)
                for (int r = 0; r < 3; r++)
                    for (int j = 0; j < 3; j++)
                        F.mat_rgb[1 + 3 * w + r][j] = (uint8_t)to8(w ? sc->dress.neck_rgb[r][j] : sc->dress.head_rgb[r][j]);
    }
    float zoom, drop;
    mc_avatar_view(head_worn, neck_worn, &zoom, &drop);
    const float k = k0 * zoom;
    F.k = k;
    F.ox = (float)F.left + (float)box_px / 2;
    F.oy = (float)F.top + (float)box_px / 2 + sc->breath * k0 + drop * k0;
    /* The face beside the body, with a helper: neither reads what the other writes. */
    face_job_t face = {sc, glyph, k};
    const helper_t helper = {helper_run, helper_wait};
    const bool helped = helper.run != NULL;
    if (helped) helper.run(prepare_face, &face);
    /* The stretch (a turn's jiggle, the spin's): the body's height x sy and its width x 1/sqrt(sy) on
     * screen, about the box's centre, as the web's CSS scale on the body; the light and shade keep the
     * rotation's normals. ms is m with its x and y rows scaled: the positions. It is applied vertically
     * on screen, after the head; the prototype stretched before the head, so at the head's reach the two
     * differ by a few degrees (the TS library does the same as this). */
    float stretch_y = 1 + sc->stretch_m1;
    if (!(stretch_y > 0.25f && stretch_y < 4.0f)) stretch_y = 1; /* not a number, or absurd: none */
    const float stretch_x = stretch_y == 1 ? 1.0f : mc_rsqrt(stretch_y);
    float ms[3][3];
    for (int j = 0; j < 3; j++) { ms[0][j] = m[0][j] * stretch_x; ms[1][j] = m[1][j] * stretch_y; ms[2][j] = m[2][j] * stretch_x; }

    /* A mesh body: its triangles ready for the rows, and the colour at each fresnel. Flat while
     * still; the more it moves, the more what turns edge-on mirrors a pale surround. */
    F.mesh = mc_body_prepare(m, stretch_x, stretch_y, k, F.ox - (float)F.left, F.oy - (float)F.top, box_px, F.bx0 - F.left, F.by0 - F.top,
                          F.bx1 - F.left, F.by1 - F.top);
    if (F.mesh) {
        /* still below the drawn cube's shading threshold: the flat colour, no sheen and no dither */
        const float km = sc->motion >= MC_SHADING_THRESHOLD ? clamp01(sc->motion * MC_SHEEN_MOTION) : 0;
        const uint8_t base[3] = {to8(sc->colour[0]), to8(sc->colour[1]), to8(sc->colour[2])};
        mc_body_colours_t *const body = mc_body_colours();
        const bool rgb565 = tg->format == MIND_CUBO_RGB565 || tg->format == MIND_CUBO_RGB565_SWAPPED;
        if (body != F.body || km != F.body_km || memcmp(base, F.body_base, 3) || (uint8_t)tg->format != F.body_fmt) {
            /* 16 bits hold 32 reds and blues and 64 greens: the sheen's slow gradient would break
             * into tinted steps. An ordered 4 x 4 dither mixes the two nearest levels instead.
             * Still (no sheen), the plain rounded colour: a flat body stays one colour. */
            for (int i = 0; i < 256; i++) {
                int c[MC_CH], c16[3]; /* 8 bits, and 8.4 for the dither */
#ifdef MC_ALPHA
                c[3] = 255;
#endif
                for (int j = 0; j < 3; j++) {
                    c16[j] = sheen_tone16(base[j], km, i);
                    c[j] = (c16[j] + 8) >> 4;
                    body->rgb[i][j] = (uint8_t)c[j];
                }
                body->px[i] = pack(tg, c);
                if (!rgb565) continue;
                const uint32_t e = mc_dither_565(c16);
                for (int d = 0; d < 16; d++) /* d: the place in the tile, (y & 3) << 2 | (x & 3) */
                    body->shades[(d << 8) | i] = km > 0 ? mc_dither_px(e, mc_dither_th(d & 3, d >> 2), tg->format == MIND_CUBO_RGB565_SWAPPED)
                                                        : (uint16_t)body->px[i];
            }
            F.body = body; F.body_km = km; F.body_fmt = (uint8_t)tg->format;
            memcpy(F.body_base, base, 3);
        }
        F.acc_km = km;
        if (F.dressed) acc_tones(tg);
    }
    if (!F.mesh) {
    /* The hull: the inner cube's hull grown by the radius (hullPath). */
    const float inner = MC_CUBE_HALF - MC_CORNER_RADIUS / sqrtf(2.0f);
    v2 pts[8], hpts[8], full[8];
    for (int i = 0; i < 8; i++) {
        float v[3] = {VERT[i][0], VERT[i][1], VERT[i][2]}, w[3];
        mc_mat_apply(ms, v, w);
        pts[i].x = F.ox + w[0] * inner * k; pts[i].y = F.oy - w[1] * inner * k;
        full[i].x = F.ox + w[0] * MC_CUBE_HALF * k; full[i].y = F.oy - w[1] * MC_CUBE_HALF * k;
    }
    int nh = convex_hull(pts, 8, hpts);
    if (nh < 3) {
        if (helped) helper.wait();
        return;
    }
    convex_init(&F.hull, hpts, nh);
    /* Stretched, the web's outline is the stretched one: S (inner hull + disk) = S inner hull + an
     * ellipse of r sx by r sy. The rounding here is a circle: of the ellipse's mean radius r sqrt(sx sy),
     * within r |sy - sqrt(sx sy)| of it (1.5 units at the tallest jiggle, for a frame or two); the
     * mesh body stretches exactly. */
    F.r = MC_CORNER_RADIUS * k * (stretch_y == 1 ? 1.0f : sqrtf(stretch_x * stretch_y));
    F.nin = convex_halfplanes(&F.hull, F.r - 0.5f, F.r - 0.5f > 0, true, F.hin);
    float opaque[3];
    for (int i = 0; i < 3; i++) opaque[i] = (float)to8(sc->colour[i]);
    layer_make(&F.hull_layer, opaque, 1);
    F.nout = convex_halfplanes(&F.hull, F.r + 0.5f, true, false, F.hout);
    for (int i = 0; i < 3; i++) F.colour[i] = (float)to8(sc->colour[i]);
    if (F.spans) round_prepare();

    /* The light and shade (shadeFaces), back to front. */
    F.nshade = 0;
    if (sc->motion > MC_SHADING_THRESHOLD) {
        /* The light, already normalised in the header (the library computes it in double). The watch used
         * to normalise it in float and its Y came out 1 ulp higher (0.707106829 against 0.70710677): the
         * library's, the more exact one, is used; the test cases are byte-identical with either. */
        static const float L[3] = {MF_LIGHT_X, MF_LIGHT_Y, MF_LIGHT_Z};
        vis_t vis[6];
        int nv = 0;
        for (int f = 0; f < 6; f++) {
            float n[3] = {FACES[f].n[0], FACES[f].n[1], FACES[f].n[2]}, w[3];
            mc_mat_apply(m, n, w);
            if (w[2] > 0.001f) {
                vis[nv].f = f; vis[nv].wz = w[2]; vis[nv].b = w[0] * L[0] + w[1] * L[1] + w[2] * L[2]; nv++;
            }
        }
        for (int i = 1; i < nv; i++) { /* stable, by depth */
            vis_t v = vis[i];
            int j = i - 1;
            while (j >= 0 && vis[j].wz > v.wz) { vis[j + 1] = vis[j]; j--; }
            vis[j + 1] = v;
        }
        float shown = 0, mean = 0;
        for (int i = 0; i < nv; i++) { shown += vis[i].wz; mean += vis[i].b * vis[i].wz; }
        mean = shown > 0 ? mean / shown : 0;
        float km = clamp01(sc->motion);
        for (int i = 0; i < nv && F.nshade < 3; i++) {
            shade_face_t *s = &F.shades[F.nshade++];
            v2 q[4];
            for (int j = 0; j < 4; j++) q[j] = full[FACES[vis[i].f].idx[j]];
            convex_init(&s->poly, q, 4);
            convex_halfplanes(&s->poly, -0.5f, false, false, s->in);
            convex_halfplanes(&s->poly, 0.5f, false, false, s->out);
            float tone = (vis[i].b - mean) * MF_SHADE_CONTRAST * km;
            if (tone > 0) {
                s->tone[0] = s->tone[1] = s->tone[2] = 255;
                s->alpha = tone < MC_MAX_LIGHT ? tone : MC_MAX_LIGHT;
            } else {
                s->tone[0] = (MF_SHADE_RGB >> 16) & 0xff; s->tone[1] = (MF_SHADE_RGB >> 8) & 0xff; s->tone[2] = MF_SHADE_RGB & 0xff;
                s->alpha = -tone < MC_MAX_SHADE ? -tone : MC_MAX_SHADE;
            }
            if (s->alpha < 0) s->alpha = 0;
            s->sheen = MF_SHEEN_ALPHA * km * (vis[i].wz > 0 ? vis[i].wz : 0);
            static const float WHITE[3] = {255, 255, 255};
            layer_make(&F.tone_layer[F.nshade - 1], s->tone, s->alpha);
            layer_make(&F.sheen_layer[F.nshade - 1], WHITE, s->sheen);
        }
    }

    }

    if (helped) helper.wait();
    else prepare_face(&face);
    F.ready = true;
    body_last.known = true;
    body_last.scene = *sc;
    body_last.box = box_px; body_last.cx = cx; body_last.cy = cy;
    body_last.w = tg->w; body_last.h = tg->h; body_last.stride = tg->stride;
    body_last.format = tg->format;
    body_last.spans = spans_on;
}

/* ── Rendering rows ───────────────────────────────────────────────────────────────────────── */

void mind_cubo_set_draft(bool on) { draft_next = on; }

void mind_cubo_invalidate(void)
{
    memset(dirty, 0, sizeof dirty);
    body_last.known = false;
    F.body = NULL; /* a mesh may have changed: its colours are built again */
    F.acc_tones = NULL;
}

/* The dirty slot of a target: valid only for the same buffer, geometry and box. */
static int dirty_slot(const mind_cubo_target_t *tg, int box, bool *valid)
{
    for (int i = 0; i < 2; i++) {
        if (dirty[i].buf == tg->buf) {
            *valid = dirty[i].left == F.left && dirty[i].top == F.top && dirty[i].box == box && dirty[i].w == tg->w
                && dirty[i].h == tg->h && dirty[i].stride == tg->stride && box <= MC_DIRTY_ROWS;
            return i;
        }
    }
    *valid = false;
    return -1;
}

static void render_rows(const mind_cubo_target_t *tg, int y0, int y1, int step);

bool mind_cubo_bounds(const mind_cubo_target_t *tg, int *x0, int *y0, int *x1, int *y1)
{
    if (!F.ready || !tg || dirty[F.slot].buf != tg->buf) return false;
    if (dirty[F.slot].rough) stretch(F.slot);
    int bx0 = F.bx0, bx1 = F.bx1, by0 = F.by0, by1 = F.by1;
    if (F.draft) { bx1 = bx0 + dirty[F.slot].box; by1 = by0 + dirty[F.slot].box; } /* the box it was stretched over */
    int ax = bx1, bx = bx0, ay = by1, by = by0;
    for (int y = by0; y < by1; y++) {
        int ry = y - F.top;
        if (ry < 0 || ry >= MC_DIRTY_ROWS) return false;
        int lo = dirty[F.slot].lo[ry], hi = dirty[F.slot].hi[ry];
        if (lo > hi) continue;
        if (F.left + lo < ax) ax = F.left + lo;
        if (F.left + hi + 1 > bx) bx = F.left + hi + 1;
        if (y < ay) ay = y;
        by = y + 1;
    }
    if (ax >= bx || ay >= by) return false;
    *x0 = ax; *y0 = ay; *x1 = bx; *y1 = by;
    return true;
}

bool mind_cubo_frame_rows(const mind_cubo_target_t *tg, int *y0, int *y1)
{
    if (!F.ready || !tg || dirty[F.slot].buf != tg->buf) return false;
    *y0 = F.ry0; *y1 = F.draft ? F.ry0 + dirty[F.slot].box : F.ry1; /* a draft: all the box's rows */
    return true;
}

bool mind_cubo_frames_differ(const mind_cubo_target_t *a, const mind_cubo_target_t *b, int *x0, int *y0, int *x1, int *y1)
{
    if (!a || !b) return false;
    int sa = -1, sb = -1;
    for (int i = 0; i < 2; i++) {
        if (dirty[i].held && dirty[i].buf == a->buf) sa = i;
        if (dirty[i].held && dirty[i].buf == b->buf) sb = i;
    }
    if (sa < 0 || sb < 0 || sa == sb || !same_view(sa, sb) || !same_body(&dirty[sa].scene, &dirty[sb].scene)) return false;
    int r[4] = {dirty[sa].w, dirty[sa].h, 0, 0};
    face_changed(&dirty[sa].face, &dirty[sb].face, r, NULL, NULL);
    if (r[0] >= r[2] || r[1] >= r[3]) r[0] = r[1] = r[2] = r[3] = 0;
    *x0 = r[0]; *y0 = r[1]; *x1 = r[2]; *y1 = r[3];
    return true;
}

/* The slot that describes a target's buffer as some frame left it (-1: none), or as a draft did. */
static int held_slot(const mind_cubo_target_t *tg, bool or_draft)
{
    for (int i = 0; i < 2; i++)
        if ((dirty[i].held || (or_draft && dirty[i].draft && !dirty[i].rough)) && dirty[i].buf == tg->buf && dirty[i].w == tg->w && dirty[i].h == tg->h
            && dirty[i].stride == tg->stride && dirty[i].format == tg->format && dirty[i].box <= MC_DIRTY_ROWS)
            return i;
    return -1;
}

int mc_frame_kind(void) { return !F.ready ? MC_FRAME_PART : F.draft ? MC_FRAME_DRAFT : F.nchanged < 0 ? MC_FRAME_WHOLE : MC_FRAME_PART; }

bool mc_frame_catch_up(const mind_cubo_scene_t *sc, const mind_cubo_target_t *from, const mind_cubo_target_t *to)
{
    if (!sc || !from || !to || !from->buf || !to->buf) return false;
    const int a = held_slot(from, false), b = held_slot(to, true);
    if (a < 0 || b < 0 || a == b || !same_view(a, b)) return false;
    if (!same_body(&dirty[a].scene, sc) || (dirty[b].held && same_body(&dirty[b].scene, sc))) return false;
    const int bytes = to->format == MIND_CUBO_RGB888 ? 3
        : to->format == MIND_CUBO_RGB565 || to->format == MIND_CUBO_RGB565_SWAPPED ? 2 : 4;
    const size_t line = (size_t)to->stride * (size_t)bytes;
    for (int ry = 0; ry < dirty[a].box; ry++) {
        const int y = dirty[a].top + ry;
        if (y < 0 || y >= to->h) continue;
        /* where either drew: the one's pixels, and its black over the other's */
        int lo = dirty[a].lo[ry], hi = dirty[a].hi[ry];
        if (dirty[b].lo[ry] <= dirty[b].hi[ry]) {
            if (lo > hi) { lo = dirty[b].lo[ry]; hi = dirty[b].hi[ry]; }
            else {
                if (dirty[b].lo[ry] < lo) lo = dirty[b].lo[ry];
                if (dirty[b].hi[ry] > hi) hi = dirty[b].hi[ry];
            }
        }
        if (lo > hi) continue;
        int x0 = dirty[a].left + lo, x1 = dirty[a].left + hi + 1;
        if (x0 < 0) x0 = 0;
        if (x1 > to->w) x1 = to->w;
        if (x0 >= x1) continue;
        memcpy((uint8_t *)to->buf + (size_t)y * line + (size_t)x0 * (size_t)bytes,
               (const uint8_t *)from->buf + (size_t)y * line + (size_t)x0 * (size_t)bytes, (size_t)(x1 - x0) * (size_t)bytes);
    }
    const void *const buf = dirty[b].buf;
    dirty[b] = dirty[a];
    dirty[b].buf = buf;
    return true;
}

void mind_cubo_render_rows(const mind_cubo_target_t *tg, int y0, int y1)
{
    PROF_T(t0);
    if (F.ready && F.draft) { /* a draft: its half-size row j stands for the frame's rows 2j and 2j + 1 */
        y0 = F.top + (y0 > F.top ? (y0 - F.top + 1) / 2 : 0);
        y1 = F.top + (y1 > F.top ? (y1 - F.top + 1) / 2 : 0);
    }
    render_rows(tg, y0, y1, 1);
    PROF_ADD(1, t0);
}

void mind_cubo_render_slice(const mind_cubo_target_t *tg, int slice, int nslices)
{
    if (nslices < 1 || slice < 0 || slice >= nslices) return;
    int y0 = F.by0 + (slice - F.by0 % nslices + nslices) % nslices;
    render_rows(tg, y0, F.by1, nslices);
}

/* The base colour (cube and shading) of a pixel inside the hull, fully in or out of each face:
 * `key` has bit s set for the faces it is in. */
static inline void pure_colour(int key, int *px)
{
    px[0] = px[1] = px[2] = 0;
#ifdef MC_ALPHA
    px[3] = 0;
#endif
    over(px, &F.hull_layer, 1);
    for (int s = 0; s < F.nshade; s++) {
        if (!(key & (1 << s))) continue;
        over(px, &F.tone_layer[s], 1);
        over(px, &F.sheen_layer[s], 1);
    }
}

/* A pixel the body covers in part (or not at all): its tone dimmed into the black around. */
MC_NOINLINE static uint32_t mesh_part(const mind_cubo_target_t *tg, const uint8_t (*rgb)[3], uint16_t v)
{
    const int al = (v >> 8) & 127;
    const uint8_t *tone = rgb[v & 255];
    int c[MC_CH];
    for (int j = 0; j < 3; j++) c[j] = (tone[j] * al + 63) / 127;
#ifdef MC_ALPHA
    c[3] = (255 * al + 63) / 127;
#endif
    return pack(tg, c);
}

/* A material's tone at a fresnel, 8.4 fixed point: the body's (its colours' table) or an accessory's,
 * by the body's rule with its own colour (sheen_tone16). */
static inline void mat_tone16(const uint8_t (*rgb)[3], int mat, int k, int c16[3])
{
    if (!mat) { for (int j = 0; j < 3; j++) c16[j] = rgb[k][j] << 4; return; }
    for (int j = 0; j < 3; j++) c16[j] = sheen_tone16(F.mat_rgb[mat][j], F.acc_km, k);
}

void mc_render_tone16(const uint8_t rgb[3], float km, int fresnel, int body_c16[3], int acc_c16[3])
{
    for (int j = 0; j < 3; j++) body_c16[j] = sheen_tone16(rgb[j], km, fresnel);
    const float was_km = F.acc_km;
    uint8_t was[3];
    memcpy(was, F.mat_rgb[1], 3);
    memcpy(F.mat_rgb[1], rgb, 3);
    F.acc_km = km;
    mat_tone16(NULL, 1, fresnel, acc_c16);
    memcpy(F.mat_rgb[1], was, 3);
    F.acc_km = was_km;
}

/* The accessories' table (mc_body_acc_tones) for this frame: per worn material and fresnel, its whole
 * pixel (on an RGB565 target dithered as the body's, an mc_dither_565 entry). Built again only when
 * the share of the motion, a colour, the format or the accessories worn change; still, the colour is
 * flat: one pixel per material, plain (no dither), read through `acc_mask` 0. */
static void acc_tones(const mind_cubo_target_t *tg)
{
    uint32_t *const tab = mc_body_acc_tones();
    const uint8_t worn = mc_body_dressed_pieces();
    const bool rgb565 = tg->format == MIND_CUBO_RGB565 || tg->format == MIND_CUBO_RGB565_SWAPPED;
    const float km = F.acc_km;
    F.acc_mask = km > 0 ? 255 : 0;
    if (!tab || (tab == F.acc_tones && km == F.acc_tones_km && (uint8_t)tg->format == F.acc_tones_fmt && worn == F.acc_tones_worn
                 && !memcmp(F.mat_rgb, F.acc_tones_rgb, sizeof F.mat_rgb)))
        return;
    for (int mat = 1; mat <= 6; mat++) {
        if (!(worn & (1u << ((mat - 1) / 3)))) continue;
        uint32_t *row = tab + (size_t)(mat - 1) * 256;
        for (int k = 0; k <= F.acc_mask; k++) {
            int c16[3], c[MC_CH];
#ifdef MC_ALPHA
            c[3] = 255;
#endif
            mat_tone16(NULL, mat, k, c16);
            for (int j = 0; j < 3; j++) c[j] = (c16[j] + 8) >> 4;
            row[k] = rgb565 && km > 0 ? mc_dither_565(c16) : pack(tg, c); /* still: the plain rounded colour, as the body's */
        }
    }
    F.acc_tones = tab; F.acc_tones_km = km; F.acc_tones_fmt = (uint8_t)tg->format; F.acc_tones_worn = worn;
    memcpy(F.acc_tones_rgb, F.mat_rgb, sizeof F.mat_rgb);
}

/* A dressed pixel (mc_body_mix): its front material's tone, over the surface under it or the black
 * around by its cover. 8 bits a channel (and the alpha with MC_ALPHA). */
static void dressed_rgb(const uint8_t (*rgb)[3], uint16_t v, uint16_t mx, int px[MC_CH])
{
    int a16[3], b16[3];
    const int al = (v >> 8) & 127;
    mat_tone16(rgb, (mx >> 8) & 7, v & 255, a16);
#ifdef MC_ALPHA
    px[3] = 255;
#endif
    if (al >= 127) { for (int j = 0; j < 3; j++) px[j] = (a16[j] + 8) >> 4; return; }
    if (mx & 0x4000) {
        mat_tone16(rgb, (mx >> 11) & 7, mx & 255, b16);
        for (int j = 0; j < 3; j++) px[j] = ((a16[j] * al + b16[j] * (127 - al)) / 127 + 8) >> 4;
        return;
    }
    for (int j = 0; j < 3; j++) px[j] = (((a16[j] + 8) >> 4) * al + 63) / 127;
#ifdef MC_ALPHA
    px[3] = (255 * al + 63) / 127;
#endif
}

/* A dressed pixel that is not an accessory's whole one (rows_mesh takes those from the accessories'
 * table: on a 16-bit target dithered as the body's), packed: an edge's, or one two materials share. */
MC_NOINLINE static uint32_t dressed_px(const mind_cubo_target_t *tg, const uint8_t (*rgb)[3], uint16_t v, uint16_t mx)
{
    int c[MC_CH];
    dressed_rgb(rgb, v, mx, c);
    return pack(tg, c);
}

/* The rows of a mesh body: each pixel's colour from the row's cells (`cov`, by column of the box:
 * its fresnel picks the tone, its cover dims it into the black around), the face in front as in
 * `render_rows`. */
/* The columns [*x0, *x1) of row y under the boxes of what changed on the face (F.changed); false: none. */
static inline bool changed_cols(int y, int *x0, int *x1)
{
    int a = INT32_MAX, b = INT32_MIN;
    for (int i = 0; i < F.nchanged; i++) {
        const int16_t *const q = F.changed[i];
        if (y < q[1] || y >= q[3]) continue;
        if (q[0] < a) a = q[0];
        if (q[2] > b) b = q[2];
    }
    *x0 = a; *x1 = b;
    return a < b;
}

MC_HOT MC_NOINLINE static void rows_mesh(const mind_cubo_target_t *tg, int y0, int y1, int step, uint16_t *restrict cov)
{
    const bool valid = F.slot_valid;
    int16_t *dlo = F.rlo, *dhi = F.rhi;
    const int left = F.left;
    const mc_body_colours_t *const body = F.body;
    const uint8_t (*const rgb)[3] = body->rgb;
    const bool whole = F.nchanged < 0;
    for (int y = y0; y < y1; y += step) {
        const float yc = (float)y + 0.5f;
        const int ry = y - F.top;
        int oa = 1, ob = 0, blo, bhi;
        /* Over the body the buffer holds (only the face changed): the row's columns under what changed,
         * of the body's the buffer has there (its record, which stays), and its cells for those alone. */
        int wa = F.bx0, wb = F.bx1;
        if (!whole) {
            if (!changed_cols(y, &wa, &wb)) continue;
            if (wa < left + dlo[ry]) wa = left + dlo[ry];
            if (wb > left + dhi[ry] + 1) wb = left + dhi[ry] + 1;
            if (wa >= wb) continue;
        }
        PROF_T(tb);
        mc_body_row(ry, cov, wa - left, wb - left, &blo, &bhi);
        const uint16_t *const mix = F.dressed ? mc_body_mix(cov) : NULL; /* dressed: each pixel's materials */
        PROF_ADD(4, tb);
        if (whole) {
            if (blo <= bhi) { oa = left + blo; ob = left + bhi; }
            int plo = F.bx0, phi = F.bx1 - 1; /* where black may be stale */
            if (valid) { plo = F.left + dlo[ry]; phi = F.left + dhi[ry]; }
            dlo[ry] = (int16_t)(oa > ob ? 1 : oa - F.left);
            dhi[ry] = (int16_t)(oa > ob ? 0 : ob - F.left);
            if (oa > ob) { if (plo <= phi) put_black(tg, plo, phi + 1, y); continue; }
            if (plo < oa) put_black(tg, plo, (phi + 1 < oa ? phi + 1 : oa), y);
            if (phi > ob) put_black(tg, (plo > ob + 1 ? plo : ob + 1), phi + 1, y);
        } else {
            oa = wa; ob = wb - 1;
        }
        row_shapes_t r;
        int fx0, fx1;
        row_shapes(&r, y, &fx0, &fx1);
        const bool rgb565 = tg->format == MIND_CUBO_RGB565 || tg->format == MIND_CUBO_RGB565_SWAPPED;
        uint16_t *const out16 = (uint16_t *)tg->buf + (size_t)y * (size_t)tg->stride;
        const uint16_t *const tile = body->shades + ((y & 3) << 10); /* this row of the dither tile */
        /* dressed: an accessory's whole pixels from its table (acc_tones), on a 16-bit target dithered
         * by this row of the tile's thresholds */
        const uint32_t *const acc = F.acc_tones;
        const int acc_mask = F.acc_mask;
        const bool acc_dither = acc_mask && rgb565, swapped = tg->format == MIND_CUBO_RGB565_SWAPPED;
        const int th[4] = {mc_dither_th(0, y), mc_dither_th(1, y), mc_dither_th(2, y), mc_dither_th(3, y)};
        for (int x = oa; x <= ob;) {
            /* The face over this pixel: the layers its shapes paint, in their order, each with its
             * coverage (the eyes and the accessories, each shape its own; the mouth one layer, its shapes
             * unioned, painted before an accessory: that is in front of the whole face), and `stop`, the
             * next pixel where one of them may change or another shape begins. */
            int stop = ob + 1, nop = 0;
            uint8_t opl[MC_MAX_PREP];
            float opc[MC_MAX_PREP];
            if (x >= fx0 && x < fx1) {
                float u = 0;
                for (int j = 0; j < r.nact; j++) {
                    const prep_t *p = &F.preps[r.act[j]];
                    if (x < p->x0) { if (p->x0 < stop) stop = p->x0; continue; }
                    if (x >= p->x1) continue;
                    if (p->x1 < stop) stop = p->x1;
                    const float c = row_cover(&r, j, p, x, y, yc);
                    if (r.until[j] < stop) stop = r.until[j];
                    if (!(c > 0)) continue;
                    if (p->part == 1) { u = u + c - u * c; continue; }
                    if (p->part >= 3 && u > 0) { opl[nop] = LAYER_FEATURE; opc[nop++] = u; u = 0; }
                    opl[nop] = p->layer; opc[nop++] = c;
                }
                if (u > 0) { opl[nop] = LAYER_FEATURE; opc[nop++] = u; }
                if (stop <= x) stop = x + 1;
            } else if (x < fx0 && fx0 < stop) {
                stop = fx0;
            }
            if (nop) {
                /* The face on [x, stop): the body's colour under it changes with each cell, so the
                 * pixels go by stretches of one cell, each its colour under the same layers. Unless an
                 * opaque layer covers them whole (a moustache, a frame): then what is under it does not
                 * show (`over` gives the layer's colour whatever it is painted on), and the stretch is
                 * the whole run. */
                int k0 = nop - 1;
                while (k0 >= 0 && !(opc[k0] >= MC_ONE && F.layers[opl[k0]].inv == 1)) k0--;
                for (int a = x; a < stop;) {
                    int b = stop;
                    int px[MC_CH] = {0};
                    if (k0 < 0) {
                        const uint16_t v = cov[a - left], mx = mix ? mix[a - left] : 0;
                        b = a + 1;
                        while (b < stop && cov[b - left] == v && (!mix || mix[b - left] == mx)) b++;
                        const int al = (v >> 8) & 127;
                        const uint8_t *tone = rgb[v & 255];
                        px[0] = tone[0]; px[1] = tone[1]; px[2] = tone[2];
#ifdef MC_ALPHA
                        px[3] = 255;
#endif
                        if (mx & 0x4700) dressed_rgb(rgb, v, mx, px);
                        else if (al < 127) for (int j = 0; j < MC_CH; j++) px[j] = (px[j] * al + 63) / 127;
                    }
                    for (int k = k0 < 0 ? 0 : k0; k < nop; k++) over(px, &F.layers[opl[k]], opc[k]);
                    put_run(tg, a, y, b - a, pack(tg, px));
                    a = b;
                }
                x = stop;
                continue;
            }
            /* nothing of the face up to `stop`: the pixels straight from the cells */
            PROF_T(tr);
            if (mix) {
                for (int i = x; i < stop; i++) {
                    const uint16_t v = cov[i - left], mx = mix[i - left];
                    uint32_t o;
                    if (!(mx & 0x4700)) {
                        if (rgb565) o = v >= 0xFF00 ? tile[((i & 3) << 8) | (v & 255)] : (uint16_t)mesh_part(tg, rgb, v);
                        else o = v >= 0xFF00 ? body->px[v & 255] : mesh_part(tg, rgb, v);
                    } else if (v >= 0xFF00 && (mx & 0x0700)) { /* a whole accessory pixel, whatever is under it */
                        o = acc[(size_t)(((mx >> 8) & 7) - 1) * 256 + (size_t)(v & acc_mask)];
                        if (acc_dither) o = mc_dither_px(o, th[i & 3], swapped);
                    } else {
                        o = dressed_px(tg, rgb, v, mx);
                    }
                    if (rgb565) out16[i] = (uint16_t)o; else put_run(tg, i, y, 1, o);
                }
            } else if (rgb565) {
                const uint16_t *c = cov + (x - left);
                uint16_t *o = out16 + x;
                for (int i = x; i < stop; i++, c++, o++) {
                    const uint16_t v = *c;
                    *o = v >= 0xFF00 ? tile[((i & 3) << 8) | (v & 255)] : (uint16_t)mesh_part(tg, rgb, v);
                }
            } else {
                for (int i = x; i < stop; i++) {
                    const uint16_t v = cov[i - left];
                    put_run(tg, i, y, 1, v >= 0xFF00 ? body->px[v & 255] : mesh_part(tg, rgb, v));
                }
            }
            x = stop;
            PROF_ADD(3, tr);
        }
    }
}

/* A third task drawing rows at once, beyond the two the cells are for: its row on its own stack. */
MC_NOINLINE static void rows_mesh_spare(const mind_cubo_target_t *tg, int y0, int y1, int step)
{
    uint16_t cov[F.box];
    rows_mesh(tg, y0, y1, step, cov);
}

/* The mesh's rows with a row of cells from its work memory (not the stack: the second core's task
 * has 4 KB of it, and a row at the largest box is 1280 bytes). */
static void render_rows_mesh(const mind_cubo_target_t *tg, int y0, int y1, int step)
{
    uint16_t *const cells = mc_body_cells_take();
    if (!cells) { rows_mesh_spare(tg, y0, y1, step); return; }
    rows_mesh(tg, y0, y1, step, cells);
    mc_body_cells_give(cells);
}

MC_HOT static void render_rows(const mind_cubo_target_t *tg, int y0, int y1, int step)
{
    if (!F.ready || !tg || !tg->buf) return;
    if (y0 < F.ry0) y0 += ((F.ry0 - y0 + step - 1) / step) * step;
    if (y1 > F.ry1) y1 = F.ry1;
    if (dirty[F.slot].buf != tg->buf) return; /* rows of another target than the prepared one */
    if (F.mesh) { render_rows_mesh(tg, y0, y1, step); return; }
    const bool valid = F.slot_valid;
    int16_t *dlo = F.rlo, *dhi = F.rhi;
    for (int y = y0; y < y1; y += step) {
        const float yc = (float)y + 0.5f;
        float olo = -1e30f, ohi = 1e30f;
        if (F.nchanged >= 0) { /* over the body the buffer holds: only the rows under what changed */
            int wa, wb;
            if (!changed_cols(y, &wa, &wb)) continue;
        }
        clip_run(F.hout, F.nout, yc, &olo, &ohi);
        int oa, ob;
        run_cols(olo, ohi, F.bx0, F.bx1, &oa, &ob);
        /* the features on this row */
        row_shapes_t r;
        int fx0, fx1;
        row_shapes(&r, y, &fx0, &fx1);
        const int nact = r.nact;
        const uint8_t *const act = r.act;
        int ry = y - F.top;
        int plo = F.bx0, phi = F.bx1 - 1; /* where black may be stale */
        if (valid && ry >= 0 && ry < MC_DIRTY_ROWS) { plo = F.left + dlo[ry]; phi = F.left + dhi[ry]; }
        if (ry >= 0 && ry < MC_DIRTY_ROWS) {
            dlo[ry] = (int16_t)(oa > ob ? 1 : oa - F.left);
            dhi[ry] = (int16_t)(oa > ob ? 0 : ob - F.left);
        }
        /* the hull's exact rounded corners: no coverage beyond r + 0.5 (only on rows without
         * features, which are drawn only inside [oa, ob]). The row's record above keeps the
         * half-planes' run, so the damage rectangles stay as they were; the pixels cut off here are
         * black either way: blackened below if the buffer had the cube there (they are inside the
         * old record), black already if not. */
        if (F.round_out && nact == 0 && oa <= ob) {
            float lo, hi;
            int a = 1, b = 0;
            if (round_run(1, yc, &lo, &hi)) run_cols(lo, hi, F.bx0, F.bx1, &a, &b);
            if (a > b) { oa = 1; ob = 0; }
            else { if (a > oa) oa = a; if (b < ob) ob = b; }
            if (F.draft) { /* a draft's row records what it draws, no more: the stretch reads all of it */
                dlo[ry] = (int16_t)(oa > ob ? 1 : oa - F.left);
                dhi[ry] = (int16_t)(oa > ob ? 0 : ob - F.left);
            }
        }
        if (oa > ob) { if (plo <= phi) put_black(tg, plo, phi + 1, y); continue; }
        if (plo < oa) put_black(tg, plo, (phi + 1 < oa ? phi + 1 : oa), y);
        if (phi > ob) put_black(tg, (plo > ob + 1 ? plo : ob + 1), phi + 1, y);
        float ilo = -1e30f, ihi = 1e30f;
        clip_run(F.hin, F.nin, yc, &ilo, &ihi);
        int ia, ib;
        run_cols(ilo, ihi, F.bx0, F.bx1, &ia, &ib);
        /* ... and full coverage up to r - 0.5, the corners' disks included */
        if (F.round_in) {
            float lo, hi;
            if (round_run(0, yc, &lo, &hi)) {
                int a, b;
                run_cols(lo, hi, F.bx0, F.bx1, &a, &b);
                if (a <= b) {
                    if (ia > ib) { ia = a; ib = b; }
                    else if (a <= ib + 1 && b >= ia - 1) { ia = a < ia ? a : ia; ib = b > ib ? b : ib; }
                }
            }
        }
        /* each shaded face's runs on this row */
        int sa[3], sb[3], ta[3], tb[3];
        for (int s = 0; s < F.nshade; s++) {
            float lo = -1e30f, hi = 1e30f;
            clip_run(F.shades[s].in, 4, yc, &lo, &hi);
            run_cols(lo, hi, F.bx0, F.bx1, &sa[s], &sb[s]);
            lo = -1e30f; hi = 1e30f;
            clip_run(F.shades[s].out, 4, yc, &lo, &hi);
            run_cols(lo, hi, F.bx0, F.bx1, &ta[s], &tb[s]);
        }
        int cache_key = -1, cache_rgb[MC_CH] = {0};
        uint32_t cache = 0;
        for (int x = oa; x <= ob;) {
            PROF_T(tk);
            bool hfull = x >= ia && x <= ib;
            int key = hfull ? 0 : -1;
            float fc[3] = {0, 0, 0};
            for (int s = 0; s < F.nshade; s++) {
                if (x >= sa[s] && x <= sb[s]) { fc[s] = 1; if (key >= 0) key |= 1 << s; }
                else if (x < ta[s] || x > tb[s]) fc[s] = 0;
                else {
                    fc[s] = clamp01(0.5f - convex_edge_sd(&F.shades[s].poly, (float)x + 0.5f, yc));
                    key = -1;
                    STAT(mc_stat_shade++);
                }
            }
            /* the features under this pixel */
            bool feat = false;
            if (x >= fx0 && x < fx1)
                for (int j = 0; j < nact && !feat; j++) {
                    const prep_t *p = &F.preps[act[j]];
                    feat = x >= p->x0 && x < p->x1;
                }
            PROF_ADD(7, tk);
            if (key >= 0 && key != cache_key) {
                pure_colour(key, cache_rgb);
                cache_key = key;
                cache = pack(tg, cache_rgb);
            }
            /* where the base (cube and shading) stops being this colour */
            int next = x + 1;
            if (key >= 0) {
                next = ib + 1 < ob + 1 ? ib + 1 : ob + 1;
                for (int s = 0; s < F.nshade; s++) {
                    int b[4] = {sa[s], sb[s] + 1, ta[s], tb[s] + 1};
                    for (int q = 0; q < 4; q++) if (b[q] > x && b[q] < next) next = b[q];
                }
            }
            if (key >= 0 && !feat) {
                /* pure interior: one colour until the next boundary on this row */
                for (int j = 0; j < nact; j++) {
                    int b = F.preps[act[j]].x0;
                    if (b > x && b < next) next = b;
                }
                PROF_T(tr);
                put_run(tg, x, y, next - x, cache);
                PROF_ADD(3, tr);
                STAT(mc_stat_run_px += (unsigned long)(next - x));
                x = next;
                continue;
            }
            int px[MC_CH];
            STAT(mc_stat_px++);
            if (key >= 0) {
                px[0] = cache_rgb[0]; px[1] = cache_rgb[1]; px[2] = cache_rgb[2];
#ifdef MC_ALPHA
                px[3] = cache_rgb[3];
#endif
            } else {
                PROF_T(th);
                float hc = hfull ? 1 : clamp01(0.5f - (convex_sd(&F.hull, (float)x + 0.5f, yc) - F.r));
                PROF_ADD(4, th);
                STAT(mc_stat_hull += hfull ? 0 : 1);
                px[0] = px[1] = px[2] = 0;
#ifdef MC_ALPHA
                px[3] = 0;
#endif
                over(px, &F.hull_layer, hc);
                for (int s = 0; s < F.nshade; s++) {
                    if (fc[s] <= 0) continue;
                    over(px, &F.tone_layer[s], fc[s] * hc);
                    over(px, &F.sheen_layer[s], fc[s] * hc);
                }
            }
            PROF_T(tf);
            if (feat) {
                /* the eyes, each shape its own layer; the mouth one layer, its shapes unioned; a
                 * coverage known to stay 0 or 1 is not evaluated again until it may change */
                float u = 0;
                for (int j = 0; j < nact; j++) {
                    const prep_t *p = &F.preps[act[j]];
                    if (x < p->x0) { if (p->x0 < next) next = p->x0; continue; }
                    if (x >= p->x1) continue;
                    if (p->x1 < next) next = p->x1;
                    const float c = row_cover(&r, j, p, x, y, yc);
                    if (r.until[j] < next) next = r.until[j];
                    if (p->part == 1) u = u + c - u * c;
                    else if (c > 0) {
                        if (p->part >= 3 && u > 0) { over(px, &F.layers[LAYER_FEATURE], u); u = 0; }
                        over(px, &F.layers[p->layer], c);
                    }
                }
                if (u > 0) over(px, &F.layers[LAYER_FEATURE], u);
            }
            if (next <= x) next = x + 1;
            put_run(tg, x, y, next - x, pack(tg, px));
            PROF_ADD(6, tf);
            x = next;
        }
    }
}

/* The last prepared frame's pools: what it used, and which ran out (host sizing and tests). */
void mc_pool_usage(int *edges, int *tiles, int *index, int *preps)
{
    *edges = F.nedges; *tiles = F.ntiles; *index = F.nindex; *preps = F.nprep;
}

int mc_pool_full(void) { return pool_full; }

void mc_pool_wind(int *used, int *size) { *used = F.nwind; *size = MC_WIND_POOL; }

void mc_pool_sizes(int *edges, int *tiles, int *index, int *preps)
{
    *edges = MC_EDGE_POOL; *tiles = MC_TILE_POOL; *index = MC_TILE_INDEX_POOL; *preps = MC_MAX_PREP;
}

/* ── A draft's stretch ──────────────────────────────────────────────────────────────────────────────
 * The frame was drawn at half its size at the box's top left corner. Each of its pixels becomes two by
 * two: itself, its mean with the next one, its mean with the one below, and the mean of the four (a
 * channel at a time, rounded down). In place, from the last row up: a row is read into a line before
 * the two it becomes are written, and those lie on it or below. What those rows held (the frame
 * before, the half-size rows themselves) goes black, and the buffer's record becomes the stretched
 * frame's columns. */
#define MEAN_565(a, b) (((a) & (b)) + ((((a) ^ (b)) & 0xF7DEu) >> 1))
#define MEAN_888(a, b) (((a) & (b)) + ((((a) ^ (b)) & 0xFEFEFEFEu) >> 1))
#define SWAP_16(v) ((uint16_t)(((v) << 8) | ((v) >> 8)))

/* `n` pixels of the buffer from pixel `at`, into a line: a 565 pixel as the machine reads it. */
static void stretch_load(mind_cubo_format_t f, const void *buf, size_t at, int n, uint32_t *line)
{
    switch (f) {
    case MIND_CUBO_RGB565: {
        const uint16_t *const s = (const uint16_t *)buf + at;
        for (int i = 0; i < n; i++) line[i] = s[i];
        break;
    }
    case MIND_CUBO_RGB565_SWAPPED: {
        const uint16_t *const s = (const uint16_t *)buf + at;
        for (int i = 0; i < n; i++) line[i] = SWAP_16(s[i]);
        break;
    }
    case MIND_CUBO_RGB888: {
        const uint8_t *const s = (const uint8_t *)buf + at * 3;
        for (int i = 0; i < n; i++) line[i] = (uint32_t)s[3 * i] | (uint32_t)s[3 * i + 1] << 8 | (uint32_t)s[3 * i + 2] << 16;
        break;
    }
    case MIND_CUBO_XRGB8888:
    case MIND_CUBO_RGBA8888_PREMUL: memcpy(line, (const uint32_t *)buf + at, (size_t)n * 4); break;
    }
}

/* The two rows that `n` pixels of a row `a` become, with the row below it `b`, from pixel `at`: a[n] and
 * b[n] are read too (the next pixel, or black). */
#define STRETCH_PAIR(MEAN, PUT)                                                              \
    {                                                                                        \
        uint32_t p = a[0], r = b[0];                                                         \
        for (int i = 0; i < n; i++) {                                                        \
            const uint32_t q = a[i + 1], t = b[i + 1], pq = MEAN(p, q), rt = MEAN(r, t);     \
            PUT(0, 2 * i, p); PUT(0, 2 * i + 1, pq);                                         \
            PUT(1, 2 * i, MEAN(p, r)); PUT(1, 2 * i + 1, MEAN(pq, rt));                      \
            p = q; r = t;                                                                    \
        }                                                                                    \
    }
MC_HOT static void stretch_pair(mind_cubo_format_t f, void *buf, size_t at, size_t stride, const uint32_t *restrict a,
                                const uint32_t *restrict b, int n)
{
    switch (f) {
    case MIND_CUBO_RGB565: {
        uint16_t *const d[2] = {(uint16_t *)buf + at, (uint16_t *)buf + at + stride};
#define PUT(k, x, v) d[k][x] = (uint16_t)(v)
        STRETCH_PAIR(MEAN_565, PUT)
#undef PUT
        break;
    }
    case MIND_CUBO_RGB565_SWAPPED: {
        uint16_t *const d[2] = {(uint16_t *)buf + at, (uint16_t *)buf + at + stride};
#define PUT(k, x, v) d[k][x] = SWAP_16((uint32_t)(v))
        STRETCH_PAIR(MEAN_565, PUT)
#undef PUT
        break;
    }
    case MIND_CUBO_RGB888: {
        uint8_t *const d[2] = {(uint8_t *)buf + at * 3, (uint8_t *)buf + (at + stride) * 3};
#define PUT(k, x, v)                                                                         \
    do {                                                                                     \
        const uint32_t v_ = (v);                                                             \
        d[k][3 * (x)] = (uint8_t)v_; d[k][3 * (x) + 1] = (uint8_t)(v_ >> 8); d[k][3 * (x) + 2] = (uint8_t)(v_ >> 16); \
    } while (0)
        STRETCH_PAIR(MEAN_888, PUT)
#undef PUT
        break;
    }
    case MIND_CUBO_XRGB8888:
    case MIND_CUBO_RGBA8888_PREMUL: {
        uint32_t *const d[2] = {(uint32_t *)buf + at, (uint32_t *)buf + at + stride};
#define PUT(k, x, v) d[k][x] = (v)
        STRETCH_PAIR(MEAN_888, PUT)
#undef PUT
        break;
    }
    }
}

static void stretch(int slot)
{
    const mind_cubo_target_t tg = {(void *)(uintptr_t)dirty[slot].buf, dirty[slot].w, dirty[slot].h, dirty[slot].stride,
                                   dirty[slot].format};
    const int left = dirty[slot].left, top = dirty[slot].top, half = dirty[slot].box / 2;
    const size_t stride = (size_t)tg.stride;
    int16_t *const rlo = dirty[slot].lo, *const rhi = dirty[slot].hi;
    const uint32_t black = tg.format == MIND_CUBO_XRGB8888 ? 0xFF000000u : 0;
    dirty[slot].rough = false;
    /* a: this row, b: the one below; each black beyond the columns it holds (alo .. ahi, blo .. bhi) */
    uint32_t *a = stretch_line[0], *b = stretch_line[1];
    int alo = 1, ahi = 0, blo = 1, bhi = 0;
    for (int i = 0; i < half + 2; i++) a[i] = b[i] = black;
    for (int j = half - 1; j >= 0; j--) {
        { uint32_t *const t = a; a = b; b = t; }
        { const int lo = alo, hi = ahi; alo = blo; ahi = bhi; blo = lo; bhi = hi; }
        for (int i = alo; i <= ahi; i++) a[1 + i] = black;
        alo = half_lo[j]; ahi = half_hi[j];
        if (alo <= ahi) stretch_load(tg.format, tg.buf, (size_t)(top + j) * stride + (size_t)(left + alo), ahi - alo + 1, a + 1 + alo);
        /* the columns of the two rows: twice those of this row and the one below, from the column before */
        int x0 = alo, x1 = ahi;
        if (blo <= bhi) {
            if (x0 > x1) { x0 = blo; x1 = bhi; }
            else { if (blo < x0) x0 = blo; if (bhi > x1) x1 = bhi; }
        }
        const int i0 = x0 > 0 ? x0 - 1 : 0;
        const int n0 = x0 <= x1 ? 2 * i0 : 1, n1 = x0 <= x1 ? 2 * x1 + 1 : 0;
        for (int k = 0; k < 2; k++) {
            const int ry = 2 * j + k, y = top + ry;
            /* what the row held: the frame before, and the half-size row drawn on it */
            int o0 = rlo[ry], o1 = rhi[ry];
            if (ry < half && half_lo[ry] <= half_hi[ry]) {
                if (o0 > o1) { o0 = half_lo[ry]; o1 = half_hi[ry]; }
                else { if (half_lo[ry] < o0) o0 = half_lo[ry]; if (half_hi[ry] > o1) o1 = half_hi[ry]; }
            }
            rlo[ry] = (int16_t)n0; rhi[ry] = (int16_t)n1;
            if (o0 > o1) continue;
            if (n0 > n1) { put_black(&tg, left + o0, left + o1 + 1, y); continue; }
            if (o0 < n0) put_black(&tg, left + o0, left + (o1 + 1 < n0 ? o1 + 1 : n0), y);
            if (o1 > n1) put_black(&tg, left + (o0 > n1 + 1 ? o0 : n1 + 1), left + o1 + 1, y);
        }
        if (n0 <= n1)
            stretch_pair(tg.format, tg.buf, (size_t)(top + 2 * j) * stride + (size_t)(left + n0), stride, a + 1 + i0, b + 1 + i0,
                         x1 - i0 + 1);
    }
}

void mind_cubo_finish(const mind_cubo_target_t *tg)
{
    if (!tg || !tg->buf) return;
    for (int i = 0; i < 2; i++)
        if (dirty[i].buf == tg->buf && dirty[i].rough) stretch(i);
}

bool mind_cubo_render_breath(const mind_cubo_scene_t *sc, const mind_cubo_glyph_t *glyph,
                             const mind_cubo_target_t *tg, int box_px, int cx, int cy, bool whole_px, int *dy)
{
    if (!mind_cubo_prepare_breath(sc, glyph, tg, box_px, cx, cy, whole_px, dy)) return false;
    mind_cubo_render_rows(tg, 0, tg->h);
    mind_cubo_finish(tg);
    return true;
}

bool mind_cubo_render(const mind_cubo_scene_t *sc, const mind_cubo_glyph_t *glyph,
                      const mind_cubo_target_t *tg, int box_px, int cx, int cy)
{
    if (!mind_cubo_prepare(sc, glyph, tg, box_px, cx, cy)) return false;
    mind_cubo_render_rows(tg, 0, tg->h);
    mind_cubo_finish(tg);
    return true;
}
