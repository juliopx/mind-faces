/* mind_cubo — the body as a 3D mesh. Once per frame the vertices are turned and the triangles that
 * face the viewer are listed (in bands of rows); then each row is filled on its own, from the
 * triangles that cross it, into a row of cells the renderer (mc_render.c) reads: how much of each
 * pixel the body covers and its fresnel, the share of sheen its surface has there. There is no map
 * of the whole box: the watch's large memory is slow; a row of cells is all a drawing task needs.
 * No blur: the outline is antialiased from the mesh's own silhouette edges.
 *
 * A body that never hides itself (the cube, and every avatar shape but four) needs no depth: the
 * triangles facing away are skipped and nothing else overlaps. One that does (cojín, nube, konpeito,
 * tetra konpeito: `self_hiding`, mc_body_set_mesh) keeps a depth per pixel of its row (2 bytes per
 * pixel per drawing task, in the work memory): the nearest triangle gives the pixel its fresnel. Its
 * outline's antialiasing goes only where the body meets the background: a silhouette edge with body
 * beyond it (a lobe in front of another) is left sharp, as is a pixel two surfaces cover
 * (body_row_deep). */
#include <math.h>
#include <string.h>
#include "mc_internal.h"

#define BAND 8 /* rows per band */
#define BAND_AT (MC_BODY_ROWS / BAND + 2) /* the bands' starts, and the end */
/* The steepest fresnel a triangle keeps, 20.12 per 1/16 px: across, its step per pixel (16 times
 * it) must stay under 2^31; down, it must fit in an int32. A triangle whose fresnel changes faster
 * is a sliver a fraction of a pixel across: drawn flat, at its mean. */
#define GX_MAX 134217728.0f   /* 2^27 */
#define GY_MAX 2147483520.0f  /* the largest float under 2^31 */

/* A triangle facing the viewer, as the rows need it: between its upper and lower corners runs its
 * long edge; on the other side, one edge down to the middle corner and another from there on. */
typedef struct {
    int16_t y0, y1;          /* the rows whose pixel centres it holds */
    int16_t ytop, ymid;      /* 1/16 px */
    int32_t xtop, xmid;      /* 1/256 px */
    float s_long, s_up, s_low; /* each edge's dx/dy from its upper end (1/256 px per 1/16 px) */
    /* The fresnel (20.12): k0 + gy cy + dk px; flat: dk = gy = 0. Anchored at a corner, a thin
     * triangle's terms are far larger than their sum (the fresnel, 0..255 << 12, at the centres it
     * holds): they are added modulo 2^32, which gives that sum exactly. */
    uint32_t k0, gy, dk;
} tri_t;
/* A silhouette edge: one side faces the viewer, the other does not. */
typedef struct { uint16_t a, b; int16_t y0, y1; float iy, il2; } rim_t; /* 1 / its height, 1 / its length squared */

static struct {
    const mind_cubo_mesh_t *mesh;
    mc_body_colours_t *colours;
    uint16_t *cells;         /* MC_BODY_TASKS rows of MC_BODY_ROWS cells */
    int32_t *vx, *vy;        /* the vertices on the box, 1/16 px */
    tri_t *tri;
    rim_t *rim;
    uint16_t *in_band;       /* the triangles of each band, one band after another */
    uint16_t *rim_in_band;   /* the silhouette edges of each band, the same way */
    uint8_t *vk, *front;     /* each vertex's fresnel; whether each triangle faces the viewer */
    int ntri, nrim, rim_cap, band_cap;
    bool bands;              /* false: the lists did not fit, every row looks at every triangle */
    bool rim_bands;          /* false: the edges' lists did not fit, every row looks at every edge */
    bool deep;               /* the body hides parts of itself: rows with a depth (body_row_deep) */
    uint8_t cells_taken[MC_BODY_TASKS];
    uint16_t band_at[BAND_AT]; /* where each band's list starts (here, not in the work memory: read every row) */
    uint16_t rim_band_at[BAND_AT];
    int clip[4];
} B;

/* A self-hiding body's depth (D, with the prepare's other scratch: PSRAM on the watch, read once per
 * row): each vertex's depth, each listed triangle's depth plane and, per task, a row of the triangle
 * each pixel shows. A depth is 15 bits (DEPTH_Q per box unit, 0 at -DEPTH_MID / DEPTH_Q), nearer is
 * larger; it is worked out only where two triangles cover one pixel (depth_at). */
#define DEPTH_Q 128.0f
#define DEPTH_MID 16384.0f
#define DEPTH_MAX 32767
enum { EDGE_OUTLINE, EDGE_INNER, EDGE_MIXED }; /* the background beyond all of it, none of it, some */
static MC_COLD struct {
    float *vz;               /* per vertex: its depth, DEPTH units */
    float *tz;               /* per listed triangle: its depth at its top corner, its step per pixel
                              * across and per 1/16 px down */
    uint16_t *owner;         /* MC_BODY_TASKS rows of MC_BODY_ROWS: the listed triangle each pixel shows */
    uint32_t *bits;          /* per task, two rows of bits: the pixels one triangle covers, and two */
    int16_t (*box)[4];       /* per listed triangle: its x from a hair left of its leftmost corner to a
                              * hair right of its rightmost, its top and bottom corners' y (1/16 px) */
    uint8_t *inner;          /* per silhouette edge: whether the body goes on beyond it (EDGE_*) */
    uint32_t spare_rows;     /* rows drawn without depth by a task beyond MC_BODY_TASKS (a statistic) */
} D;

/* A listed triangle's depth at the centre of pixel x of the row whose centre is cy, from its top
 * corner (x_top in 1/256 px). */
static inline int depth_at(int ti, int cy, int x)
{
    const tri_t *t = &B.tri[ti];
    const float *tz = &D.tz[3 * ti];
    const float z = tz[0] + tz[2] * (float)(cy - t->ytop) + tz[1] * ((float)x + 0.5f - (float)t->xtop * (1.0f / 256));
    return z <= 0 ? 0 : (z >= (float)DEPTH_MAX ? DEPTH_MAX : (int)z);
}

/* A row's pixels as bits, one word per 32 columns. */
#define ROW_WORDS ((MC_BODY_ROWS + 31) / 32)
static inline bool bits_any(const uint32_t *m, int a, int b) /* any of [a, b] */
{
    const int wa = a >> 5, wb = b >> 5;
    const uint32_t ma = ~0u << (a & 31), mb = ~0u >> (31 - (b & 31));
    if (wa == wb) return (m[wa] & ma & mb) != 0;
    if (m[wa] & ma) return true;
    for (int w = wa + 1; w < wb; w++)
        if (m[w]) return true;
    return (m[wb] & mb) != 0;
}
static inline void bits_set(uint32_t *m, int a, int b) /* all of [a, b] */
{
    const int wa = a >> 5, wb = b >> 5;
    const uint32_t ma = ~0u << (a & 31), mb = ~0u >> (31 - (b & 31));
    if (wa == wb) { m[wa] |= ma & mb; return; }
    m[wa] |= ma;
    for (int w = wa + 1; w < wb; w++) m[w] = ~0u;
    m[wb] |= mb;
}

static size_t align4(size_t v) { return (v + 3) & ~(size_t)3; }
static int rim_cap_of(const mind_cubo_mesh_t *mesh) { return mesh->ntris / 2 + 16; }
/* Room for the edges' band lists: three bands an edge (a silhouette edge of a baked shape spans one
 * or two; the hand-built cube's long ones may not fit, and keep the fallback). */
static int rim_band_cap_of(const mind_cubo_mesh_t *mesh) { return rim_cap_of(mesh) * 3; }

/* Room for the band lists: as many bands as each triangle can span at the largest box. Turned, a
 * triangle is at most its longest edge tall (k px per unit, its corners rounded to 1/16 px each):
 * n rows of centres, (n + 6) / 8 + 1 bands. Back faces are counted too: a bound for any turn
 * (the cube's: 4260 entries, 8.5 KB; a frame of 640 px lists at most about 1400). The entries are
 * 16-bit: a mesh that would need more than 65535 keeps the fallback. */
static int band_cap_of(const mind_cubo_mesh_t *mesh)
{
    const float k = (float)MC_BODY_ROWS / 100.0f;
    int cap = 0;
    for (int t = 0; t < mesh->ntris; t++) {
        float l2 = 0;
        for (int e = 0; e < 3; e++) {
            const float *p = &mesh->pos[3 * mesh->tri[3 * t + e]], *q = &mesh->pos[3 * mesh->tri[3 * t + (e == 2 ? 0 : e + 1)]];
            const float d = (p[0] - q[0]) * (p[0] - q[0]) + (p[1] - q[1]) * (p[1] - q[1]) + (p[2] - q[2]) * (p[2] - q[2]);
            if (d > l2) l2 = d;
        }
        const int rows = (int)(sqrtf(l2) * k + 0.125f) + 1, bands = (rows + 6) / BAND + 1;
        cap += bands < MC_BODY_ROWS / BAND + 1 ? bands : MC_BODY_ROWS / BAND + 1;
    }
    return cap < 65535 ? cap : 65535;
}

/* What a self-hiding body adds: a depth per vertex, a plane per triangle, a row of depths per task. */
static size_t deep_size(const mind_cubo_mesh_t *mesh)
{
    return (size_t)mesh->nverts * 4 + (size_t)mesh->ntris * 12 + (size_t)MC_BODY_TASKS * MC_BODY_ROWS * 2
        + (size_t)MC_BODY_TASKS * 2 * ROW_WORDS * 4
        + (size_t)mesh->ntris * 8 + align4((size_t)rim_cap_of(mesh));
}

size_t mind_cubo_mesh_work_size(const mind_cubo_mesh_t *mesh)
{
    if (!mesh) return 0;
    return sizeof(mc_body_colours_t) + (size_t)MC_BODY_TASKS * MC_BODY_ROWS * 2 + (size_t)mesh->nverts * 8
        + (size_t)mesh->ntris * sizeof(tri_t) + (size_t)rim_cap_of(mesh) * sizeof(rim_t)
        + align4((size_t)band_cap_of(mesh) * 2) + align4((size_t)rim_band_cap_of(mesh) * 2) + align4((size_t)mesh->nverts + mesh->ntris);
}

size_t mc_body_work_size(const mind_cubo_mesh_t *mesh, bool self_hiding)
{
    return mesh ? mind_cubo_mesh_work_size(mesh) + (self_hiding ? deep_size(mesh) : 0) : 0;
}

void mind_cubo_set_mesh(const mind_cubo_mesh_t *mesh, void *work, size_t work_bytes)
{
    mc_body_set_mesh(mesh, false, work, work_bytes);
    mc_render_face_layout(1, 0, MC_FACE_DEPTH); /* the cube's face, whatever avatar was set before */
    mc_avatar_mesh_set(mesh);                   /* and the shape it is: the cube, or a custom mesh */
}

bool mc_body_set_mesh(const mind_cubo_mesh_t *mesh, bool self_hiding, void *work, size_t work_bytes)
{
    memset(&B, 0, sizeof B);
    memset(&D, 0, sizeof D);
    mind_cubo_invalidate();
    if (!mesh || !work || work_bytes < mc_body_work_size(mesh, self_hiding)) return false;
    uint8_t *p = work; /* the 4-byte parts first */
    B.colours = (mc_body_colours_t *)p; p += sizeof(mc_body_colours_t);
    B.cells = (uint16_t *)p; p += (size_t)MC_BODY_TASKS * MC_BODY_ROWS * 2;
    B.vx = (int32_t *)p; p += (size_t)mesh->nverts * 4;
    B.vy = (int32_t *)p; p += (size_t)mesh->nverts * 4;
    B.tri = (tri_t *)p; p += (size_t)mesh->ntris * sizeof(tri_t);
    B.rim_cap = rim_cap_of(mesh);
    B.rim = (rim_t *)p; p += (size_t)B.rim_cap * sizeof(rim_t);
    B.band_cap = band_cap_of(mesh);
    B.in_band = (uint16_t *)p; p += align4((size_t)B.band_cap * 2); /* an odd count keeps what follows aligned */
    B.rim_in_band = (uint16_t *)p; p += align4((size_t)rim_band_cap_of(mesh) * 2);
    B.vk = p; p += mesh->nverts;
    B.front = p; p += align4((size_t)mesh->nverts + mesh->ntris) - mesh->nverts;
    if (self_hiding) {
        D.vz = (float *)p; p += (size_t)mesh->nverts * 4;
        D.tz = (float *)p; p += (size_t)mesh->ntris * 12;
        D.bits = (uint32_t *)p; p += (size_t)MC_BODY_TASKS * 2 * ROW_WORDS * 4;
        D.owner = (uint16_t *)p; p += (size_t)MC_BODY_TASKS * MC_BODY_ROWS * 2;
        D.box = (int16_t(*)[4])p; p += (size_t)mesh->ntris * 8;
        D.inner = p;
        B.deep = true;
    }
    B.mesh = mesh;
    return true;
}

mc_body_colours_t *mc_body_colours(void) { return B.mesh ? B.colours : NULL; }

int mc_body_band_cap(void) { return B.mesh ? B.band_cap : 0; }

uint32_t mc_body_spare_rows(void) { return D.spare_rows; }

bool mc_body_aligned(void)
{
#define A4(q) ((uintptr_t)(const void *)(q) % 4 == 0)
#define A2(q) ((uintptr_t)(const void *)(q) % 2 == 0)
    if (!B.mesh) return true;
    bool ok = A4(B.colours) && A2(B.cells) && A4(B.vx) && A4(B.vy) && A4(B.tri) && A4(B.rim) && A2(B.in_band);
    if (B.deep) ok = ok && A4(D.vz) && A4(D.tz) && A2(D.owner) && A2(D.box) && A4(D.bits);
    return ok;
#undef A4
#undef A2
}
bool mc_body_banded(void) { return B.bands; }

/* Each task that draws rows takes a row of cells for the call and gives it back after: claimed
 * with an atomic exchange, so two tasks never share one. */
uint16_t *mc_body_cells_take(void)
{
    if (!B.mesh) return NULL;
    for (int i = 0; i < MC_BODY_TASKS; i++)
        if (!__atomic_exchange_n(&B.cells_taken[i], 1, __ATOMIC_ACQUIRE)) return B.cells + (size_t)i * MC_BODY_ROWS;
    return NULL;
}

void mc_body_cells_give(uint16_t *cells)
{
    __atomic_store_n(&B.cells_taken[(cells - B.cells) / MC_BODY_ROWS], 0, __ATOMIC_RELEASE);
}

static inline int div_floor(int a, int b) /* b > 0 */
{
    int q = a / b;
    return (a - q * b != 0 && a < 0) ? q - 1 : q;
}
static inline int div_ceil(int a, int b) { return -div_floor(-a, b); }
static inline int ifloorf(float v) { int i = (int)v; return (float)i > v ? i - 1 : i; }
static inline int iceilf(float v) { int i = (int)v; return (float)i < v ? i + 1 : i; }

#define EDGE_OUT 0.6f /* px */

/* Whether the body covers a point (px): inside a listed triangle's spans at the point's own height,
 * between its top and bottom corners; the triangles of the bands of its row and the rows either side
 * (one holding no centre of the point's row may still cover it). */
static uint8_t covered_at(float x, float y)
{
    if (!(y >= (float)B.clip[1] && y < (float)B.clip[3] && x >= (float)B.clip[0] && x < (float)B.clip[2])) return 0;
    const int py = (int)y, Y = (int)(y * 16.0f), X = (int)(x * 256.0f);
    int last = -1;
    for (int ry = py - 1; ry <= py + 1; ry++) {
        const int band = (ry < B.clip[1] ? B.clip[1] : ry >= B.clip[3] ? B.clip[3] - 1 : ry) / BAND; /* a band of the box */
        if (band == last) continue;
        last = band;
        const int i0 = B.bands ? B.band_at[band] : 0, i1 = B.bands ? B.band_at[band + 1] : B.ntri;
        for (int i = i0; i < i1; i++) {
            const int ti = B.bands ? B.in_band[i] : i;
            const int16_t *bx = D.box[ti]; /* most are elsewhere: told from 8 bytes, not the whole triangle */
            if (Y < bx[2] || Y >= bx[3] || X < bx[0] * 16 || X >= bx[1] * 16) continue;
            const tri_t *t = &B.tri[ti];
            const int xl = t->xtop + (int)((float)(Y - t->ytop) * t->s_long);
            const int xs = Y < t->ymid ? t->xtop + (int)((float)(Y - t->ytop) * t->s_up)
                                       : t->xmid + (int)((float)(Y - t->ymid) * t->s_low);
            if (X >= (xl < xs ? xl : xs) && X < (xl < xs ? xs : xl)) return 1;
        }
        if (!B.bands) break;
    }
    return 0;
}

bool mc_body_prepare(const float m[3][3], float sx, float sy, float k, float ox, float oy, int box, int x0, int y0, int x1, int y1)
{
    const float kx = k * sx, ky = k * sy;
    const mind_cubo_mesh_t *mesh = B.mesh;
    if (!mesh || box <= 0 || box > MC_BODY_ROWS) return false;
    B.clip[0] = x0; B.clip[1] = y0; B.clip[2] = x1; B.clip[3] = y1;
    PROF_T(tv);
    for (int i = 0; i < mesh->nverts; i++) {
        const float *p = &mesh->pos[3 * i], *n = &mesh->nrm[3 * i];
        const float wx = m[0][0] * p[0] + m[0][1] * p[1] + m[0][2] * p[2];
        const float wy = m[1][0] * p[0] + m[1][1] * p[1] + m[1][2] * p[2];
        const float nz = m[2][0] * n[0] + m[2][1] * n[1] + m[2][2] * n[2];
        B.vx[i] = (int32_t)((ox + wx * kx) * 16.0f + 0.5f); /* inside the box: never negative */
        B.vy[i] = (int32_t)((oy - wy * ky) * 16.0f + 0.5f);
        /* the depth needs no stretch: a positive scale keeps the order */
        if (B.deep) D.vz[i] = (m[2][0] * p[0] + m[2][1] * p[1] + m[2][2] * p[2]) * DEPTH_Q + DEPTH_MID;
        /* fresnel, as the WebGL prototype's shader: nothing face-on, all edge-on, cubed */
        const float f = 1.0f - (nz < 0 ? 0 : (nz > 1 ? 1 : nz));
        B.vk[i] = (uint8_t)(f * f * f * 255.0f + 0.5f);
    }
    PROF_ADD(8, tv);
    PROF_T(tt);
    const int nbands = (box + BAND - 1) / BAND;
    uint16_t count[BAND_AT];
    memset(count, 0, sizeof count);
    int listed = 0;
    B.ntri = 0;
    for (int t = 0; t < mesh->ntris; t++) {
        const uint16_t *v = &mesh->tri[3 * t];
        const int32_t ax = B.vx[v[0]], ay = B.vy[v[0]], bx = B.vx[v[2]], by = B.vy[v[2]], cx = B.vx[v[1]], cy = B.vy[v[1]];
        /* counter-clockwise from outside, on a y-down screen: negative when it faces the viewer;
         * with two corners swapped, positive */
        const int32_t area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
        B.front[t] = area > 0;
        if (area <= 0) continue;
        int r0, r1;
        /* the corners from the top down (ties: by x, so both triangles at an edge agree) */
        int32_t px[3] = {ax, bx, cx}, py[3] = {ay, by, cy};
        int kk[3] = {B.vk[v[0]], B.vk[v[2]], B.vk[v[1]]};
        int o0 = 0, o1 = 1, o2 = 2;
#define BELOW(i, j) (py[i] > py[j] || (py[i] == py[j] && px[i] > px[j]))
        if (BELOW(o0, o1)) { const int w = o0; o0 = o1; o1 = w; }
        if (BELOW(o1, o2)) { const int w = o1; o1 = o2; o2 = w; }
        if (BELOW(o0, o1)) { const int w = o0; o0 = o1; o1 = w; }
#undef BELOW
        /* a centre belongs to the rows from an edge's upper end (in) to its lower end (out) */
        r0 = div_ceil(py[o0] - 8, 16); r1 = div_ceil(py[o2] - 8, 16) - 1;
        if (r0 < y0) r0 = y0;
        if (r1 > y1 - 1) r1 = y1 - 1;
        if (r0 > r1) continue;
        tri_t *r = &B.tri[B.ntri++];
        r->y0 = (int16_t)r0; r->y1 = (int16_t)r1;
        r->ytop = (int16_t)py[o0]; r->ymid = (int16_t)py[o1];
        r->xtop = px[o0] * 16; r->xmid = px[o1] * 16;
        /* each edge's slope, from its two ends alone: the two triangles that share an edge find the
         * very same crossing on every row, so one's pixels end where the other's begin */
#define SLOPE(i, j) (py[j] == py[i] ? 0.0f : (float)(px[j] - px[i]) * 16.0f * mc_rcp((float)(py[j] - py[i])))
        r->s_long = SLOPE(o0, o2); r->s_up = SLOPE(o0, o1); r->s_low = SLOPE(o1, o2);
#undef SLOPE
        r->k0 = ((uint32_t)kk[0] << 12) + 2048; r->gy = r->dk = 0;
        if (kk[0] != kk[1] || kk[1] != kk[2]) {
            const float ia = 4096.0f * mc_rcp((float)area);
            const float gx = ((float)(kk[1] - kk[0]) * (float)(cy - ay) - (float)(kk[2] - kk[0]) * (float)(by - ay)) * ia;
            const float gy = ((float)(kk[2] - kk[0]) * (float)(bx - ax) - (float)(kk[1] - kk[0]) * (float)(cx - ax)) * ia;
            if (gx > -GX_MAX && gx < GX_MAX && gy > -GY_MAX && gy < GY_MAX) {
                const uint32_t igx = (uint32_t)(int32_t)gx;
                r->gy = (uint32_t)(int32_t)gy;
                r->dk = igx * 16;
                r->k0 += igx * (uint32_t)(8 - ax) - r->gy * (uint32_t)ay;
            } else { /* a sliver: its mean, flat */
                r->k0 = ((uint32_t)(kk[0] + kk[1] + kk[2]) << 12) / 3 + 2048;
            }
        }
        if (B.deep) {
            /* the depth plane, from its top corner (the anchor keeps a thin triangle's terms small): z =
             * z_top + gx (X - x_top) + gy (Y - y_top), X and Y in 1/16 px; per pixel across, 16 gx. A
             * sliver whose depth changes by more than the whole range per pixel takes its mean, flat. */
            const float za = D.vz[v[0]], zb = D.vz[v[2]], zc = D.vz[v[1]];
            const float zs[3] = {za, zb, zc};
            const float ia = mc_rcp((float)area);
            float gx = ((zb - za) * (float)(cy - ay) - (zc - za) * (float)(by - ay)) * ia;
            float gy = ((zc - za) * (float)(bx - ax) - (zb - za) * (float)(cx - ax)) * ia;
            float *tz = &D.tz[3 * (B.ntri - 1)];
            int16_t *tb = D.box[B.ntri - 1];
            tb[0] = (int16_t)((px[0] < px[1] ? (px[0] < px[2] ? px[0] : px[2]) : (px[1] < px[2] ? px[1] : px[2])) - 1);
            tb[1] = (int16_t)((px[0] > px[1] ? (px[0] > px[2] ? px[0] : px[2]) : (px[1] > px[2] ? px[1] : px[2])) + 1);
            tb[2] = (int16_t)py[o0];
            tb[3] = (int16_t)py[o2];
            if (gx * 16 > -DEPTH_MID && gx * 16 < DEPTH_MID && gy * 16 > -DEPTH_MID && gy * 16 < DEPTH_MID) {
                tz[0] = zs[o0]; tz[1] = gx * 16; tz[2] = gy;
            } else {
                tz[0] = (za + zb + zc) * (1.0f / 3); tz[1] = tz[2] = 0;
            }
        }
        for (int b = r0 / BAND; b <= r1 / BAND; b++) { count[b]++; listed++; }
    }
    /* the triangles of each band */
    B.bands = listed <= B.band_cap;
    if (B.bands) {
        int at = 0;
        for (int b = 0; b <= nbands; b++) { B.band_at[b] = (uint16_t)at; at += b < nbands ? count[b] : 0; }
        memset(count, 0, sizeof count);
        for (int i = 0; i < B.ntri; i++)
            for (int b = B.tri[i].y0 / BAND; b <= B.tri[i].y1 / BAND; b++) B.in_band[B.band_at[b] + count[b]++] = (uint16_t)i;
    }
    PROF_ADD(9, tt);
    PROF_T(ts);
    /* the silhouette */
    B.nrim = 0;
    for (int t = 0; t < mesh->ntris; t++) {
        if (!B.front[t]) continue;
        for (int e = 0; e < 3 && B.nrim < B.rim_cap; e++) {
            const uint16_t o = mesh->adj[3 * t + e];
            if (o != 0xFFFF && B.front[o]) continue;
            rim_t *r = &B.rim[B.nrim];
            r->a = mesh->tri[3 * t + e]; r->b = mesh->tri[3 * t + (e == 2 ? 0 : e + 1)];
            const int ya = B.vy[r->a], yb = B.vy[r->b];
            const int r0 = div_floor(ya < yb ? ya : yb, 16) - 1, r1 = div_floor(ya > yb ? ya : yb, 16) + 1;
            if (r1 < y0 || r0 >= y1) continue;
            r->y0 = (int16_t)r0; r->y1 = (int16_t)r1;
            const float fx = (float)(B.vx[r->b] - B.vx[r->a]) * 0.0625f, fy = (float)(yb - ya) * 0.0625f, l2 = fx * fx + fy * fy;
            r->iy = fy > 1e-6f || fy < -1e-6f ? mc_rcp(fy) : 0;
            r->il2 = l2 > 1e-6f ? mc_rcp(l2) : 0;
            /* a self-hiding body: whether the body goes on beyond this edge, from a point just out of
             * its middle (out: where ex qy - ey qx > 0, away from its own triangle) */
            if (B.deep) { /* 0.6 px out (past the half pixel a pixel's antialiasing reaches) of its ends
                           * and its middle: all three on body, none, or some (a cusp's edge) */
                const float il = l2 > 1e-6f ? EDGE_OUT * mc_rsqrt(l2) : 0, nx = -fy * il, ny = fx * il;
                const float ax = (float)B.vx[r->a] * 0.0625f, ay = (float)ya * 0.0625f;
                const int on = covered_at(ax + nx, ay + ny) + covered_at(ax + 0.5f * fx + nx, ay + 0.5f * fy + ny)
                             + covered_at(ax + fx + nx, ay + fy + ny);
                D.inner[B.nrim] = on == 0 ? EDGE_OUTLINE : on == 3 ? EDGE_INNER : EDGE_MIXED;
            }
            B.nrim++;
        }
    }
    /* the edges of each band (their rows clipped to the box's) */
    memset(count, 0, sizeof count);
    listed = 0;
    for (int i = 0; i < B.nrim; i++) {
        const int r0 = B.rim[i].y0 < y0 ? y0 : B.rim[i].y0, r1 = B.rim[i].y1 > y1 - 1 ? y1 - 1 : B.rim[i].y1;
        for (int b = r0 / BAND; b <= r1 / BAND; b++) { count[b]++; listed++; }
    }
    B.rim_bands = listed <= rim_band_cap_of(mesh);
    if (B.rim_bands) {
        int at = 0;
        for (int b = 0; b <= nbands; b++) { B.rim_band_at[b] = (uint16_t)at; at += b < nbands ? count[b] : 0; }
        memset(count, 0, sizeof count);
        for (int i = 0; i < B.nrim; i++) {
            const int r0 = B.rim[i].y0 < y0 ? y0 : B.rim[i].y0, r1 = B.rim[i].y1 > y1 - 1 ? y1 - 1 : B.rim[i].y1;
            for (int b = r0 / BAND; b <= r1 / BAND; b++) B.rim_in_band[B.rim_band_at[b] + count[b]++] = (uint16_t)i;
        }
    }
    PROF_ADD(10, ts);
    return true;
}

/* The centres [*a, *b] of row py (cy: its centre, 1/16 px) a listed triangle holds, clipped to
 * [c0, c1): where its long edge and its other side cross the row (1/256 px). False: none. */
static inline __attribute__((always_inline)) bool tri_span(const tri_t *t, int py, int cy, int c0, int c1, int *a, int *b)
{
    if (py < t->y0 || py > t->y1) return false;
    const int xl = t->xtop + (int)((float)(cy - t->ytop) * t->s_long);
    const int xs = cy < t->ymid ? t->xtop + (int)((float)(cy - t->ytop) * t->s_up)
                                : t->xmid + (int)((float)(cy - t->ymid) * t->s_low);
    *a = ((xl < xs ? xl : xs) + 127) >> 8;
    *b = (((xl < xs ? xs : xl) + 127) >> 8) - 1;
    if (*a < c0) *a = c0;
    if (*b > c1 - 1) *b = c1 - 1;
    return *a <= *b;
}

/* A triangle's cells on [a, b] of the row whose centre is cy: whole, each with its fresnel. */
static inline __attribute__((always_inline)) void tri_cells(const tri_t *t, int cy, int a, int b, uint16_t *cov)
{
    uint16_t *o = cov + a;
    int cnt = b - a + 1;
    const uint32_t dk = t->dk;
    uint32_t kf = t->k0 + t->gy * (uint32_t)cy + dk * (uint32_t)a; /* modulo 2^32: see tri_t */
    if (!(dk | t->gy)) {
        const uint16_t v = (uint16_t)(0xFF00 | (kf >> 12));
        while (cnt--) *o++ = v;
    } else if (kf < (256u << 12) && kf + dk * (uint32_t)(cnt - 1) < (256u << 12)) {
        for (; cnt--; kf += dk) *o++ = (uint16_t)(0xFF00 | (kf >> 12));
    } else { /* a centre a hair outside its triangle: the fresnel kept in range */
        for (; cnt--; kf += dk) {
            const int32_t k = (int32_t)kf;
            *o++ = (uint16_t)(0xFF00 | (k < 0 ? 0 : (k >> 12 > 255 ? 255 : k >> 12)));
        }
    }
}

/* One row of the body: the cells of the pixels whose centres a triangle holds (an edge shared by
 * two triangles gives its pixels to one of them, so the surface has no gaps and no pixel twice),
 * each with its fresnel; then the pixels within half a pixel of the silhouette get the share of
 * them the body covers, 1/2 plus (inside) or minus (outside) their distance to the outline.
 *
 * A self-hiding body (B.deep) keeps each pixel's nearest triangle, and marks the pixels a second
 * surface covers too. A span over pixels nothing covers yet (all but a few: the shapes cover
 * themselves on about 2% of their pixels) is written as a convex body's, each pixel remembering its
 * triangle; only a span over covered pixels works out the two depths (depth_at) where they meet.
 * Then the outline: a pixel within half a pixel of a silhouette edge takes the coverage there only
 * where the body meets the background, that is, unless it is covered on the far side of the edge (the
 * body goes on beyond it: an edge in front of more body) or covered twice (more body behind it: the
 * edge of a part in front, or of a part behind, hidden). Where two parts of the body meet, the pixel
 * stays whole: with no blur, their fresnels meet with a step (a flat body at rest shows none).
 *
 * One function for both, in the hot code (internal RAM on the watch): the self-hiding rows in flash
 * cost both cores the shared instruction cache (3 ms a frame of konpeito on the S3 bench). */
MC_HOT void mc_body_row(int py, uint16_t *cov, int *plo, int *phi)
{
    /* A self-hiding body's row of triangles goes with these cells: the same task's. Only MC_BODY_TASKS
     * tasks (the watch's two cores) have one; a third drawing rows at the same moment brings its own
     * cells on its stack (render_rows_mesh): its rows are drawn the convex way, each pixel by the last
     * triangle over it and every silhouette edge antialiased, so a part behind may show through, for
     * that row only. The watch never has a third; the count says if a build does. */
    bool deep = B.deep;
    if (deep && (cov < B.cells || cov >= B.cells + (size_t)MC_BODY_TASKS * MC_BODY_ROWS)) {
        D.spare_rows++;
        deep = false;
    }
    const size_t task = deep ? (size_t)(cov - B.cells) / MC_BODY_ROWS : 0;
    uint16_t *const owner = deep ? D.owner + task * MC_BODY_ROWS : NULL;
    uint32_t *const seen = deep ? D.bits + task * 2 * ROW_WORDS : NULL, *const twice = deep ? seen + ROW_WORDS : NULL;
    const int c0 = B.clip[0], c1 = B.clip[2];
    int lo = c1, hi = c0 - 1;
    memset(cov + c0, 0, (size_t)(c1 - c0) * 2);
    if (deep) {
        const size_t words = (size_t)(((c1 - 1) >> 5) - (c0 >> 5) + 1) * 4;
        memset(seen + (c0 >> 5), 0, words);
        memset(twice + (c0 >> 5), 0, words);
    }
    const int cy = py * 16 + 8;
    const int i0 = B.bands ? B.band_at[py / BAND] : 0, i1 = B.bands ? B.band_at[py / BAND + 1] : B.ntri;
    for (int i = i0; i < i1; i++) {
        const int ti = B.bands ? B.in_band[i] : i;
        const tri_t *t = &B.tri[ti];
        int a, b;
        if (!tri_span(t, py, cy, c0, c1, &a, &b)) continue;
        if (a < lo) lo = a;
        if (b > hi) hi = b;
        if (!deep || !bits_any(seen, a, b)) {
            tri_cells(t, cy, a, b, cov);
            if (deep) {
                for (int x = a; x <= b; x++) owner[x] = (uint16_t)ti;
                bits_set(seen, a, b);
            }
            continue;
        }
        /* a span over another surface: each pixel goes to the nearer, and is marked */
        const uint32_t dk = t->dk;
        uint32_t kf = t->k0 + t->gy * (uint32_t)cy + dk * (uint32_t)a; /* modulo 2^32: see tri_t */
        for (int x = a; x <= b; x++, kf += dk) {
            const int32_t k = (int32_t)kf;
            const uint16_t v = (uint16_t)(0xFF00 | (!(dk | t->gy) ? (int)(kf >> 12) : (k < 0 ? 0 : (k >> 12 > 255 ? 255 : k >> 12))));
            const uint32_t bit = 1u << (x & 31);
            if (seen[x >> 5] & bit) {
                twice[x >> 5] |= bit;
                if (depth_at(ti, cy, x) <= depth_at(owner[x], cy, x)) continue;
            } else {
                seen[x >> 5] |= bit;
            }
            cov[x] = v;
            owner[x] = (uint16_t)ti;
        }
    }
    PROF_T(tr);
    const int j0 = B.rim_bands ? B.rim_band_at[py / BAND] : 0, j1 = B.rim_bands ? B.rim_band_at[py / BAND + 1] : B.nrim;
    for (int j = j0; j < j1; j++) {
        const int i = B.rim_bands ? B.rim_in_band[j] : j;
        const rim_t *r = &B.rim[i];
        if (py < r->y0 || py > r->y1) continue;
        const float ax = (float)B.vx[r->a] * 0.0625f, ay = (float)B.vy[r->a] * 0.0625f;
        const float ex = (float)B.vx[r->b] * 0.0625f - ax, ey = (float)B.vy[r->b] * 0.0625f - ay;
        /* the part of the edge in this row's band: the only one a pixel of the row can be near */
        float t0 = 0, t1 = 1;
        if (r->iy != 0) {
            const float iy = r->iy;
            float ta = ((float)py - ay) * iy, tb = ((float)(py + 1) - ay) * iy;
            if (ta > tb) { const float w = ta; ta = tb; tb = w; }
            if (ta > t0) t0 = ta;
            if (tb < t1) t1 = tb;
            if (t0 > t1) continue;
        } else if (ay < (float)py || ay > (float)(py + 1)) continue;
        float xa = ax + t0 * ex, xb = ax + t1 * ex;
        if (xa > xb) { const float w = xa; xa = xb; xb = w; }
        int p0 = iceilf(xa - 1.0f), p1 = ifloorf(xb);
        if (p0 < c0) p0 = c0;
        if (p1 > c1 - 1) p1 = c1 - 1;
        if (p0 > p1) continue;
        const float il2 = r->il2;
        const int ka = B.vk[r->a], kb = B.vk[r->b];
        const float qy = (float)py + 0.5f - ay;
        const uint8_t inner = deep ? D.inner[i] : EDGE_OUTLINE;
        for (int px = p0; px <= p1; px++) {
            const float qx = (float)px + 0.5f - ax;
            float s = (qx * ex + qy * ey) * il2;
            s = s < 0 ? 0 : (s > 1 ? 1 : s);
            const float rx = qx - s * ex, ry = qy - s * ey, d2 = rx * rx + ry * ry;
            if (d2 >= 0.25f) continue;
            const int v = cov[px], old = (v >> 8) & 127;
            if (v & 0x8000) {
                if (deep) {
                    /* the edge's own triangle lies where ex qy - ey qx < 0 (it faces the viewer:
                     * clockwise on the y-down screen); a covered pixel on the other side, one two
                     * surfaces cover, or any by an edge with body beyond it, is not at the background
                     * (beyond it by more than 1/32 px: a centre on the edge is the edge's own) */
                    const float cr = ex * qy - ey * qx;
                    if (inner == EDGE_INNER || (cr > 0 && cr * cr * il2 > 1.0f / 1024) || ((twice[px >> 5] >> (px & 31)) & 1)) continue;
                    if (inner == EDGE_MIXED) { /* this pixel's own point beyond the edge */
                        const float o = EDGE_OUT * mc_sqrt(il2);
                        if (covered_at(ax + s * ex - ey * o, ay + s * ey + ex * o)) continue;
                    }
                }
                const int al = (int)((0.5f + mc_sqrt(d2)) * 127.0f + 0.5f);
                if (al < old) cov[px] = (uint16_t)(0x8000 | (al << 8) | (v & 255));
            } else {
                const int al = (int)((0.5f - mc_sqrt(d2)) * 127.0f + 0.5f);
                if (al <= old) continue;
                cov[px] = (uint16_t)((al << 8) | (int)((float)ka + s * (float)(kb - ka) + 0.5f));
                if (px < lo) lo = px;
                if (px > hi) hi = px;
            }
        }
    }
    PROF_ADD(11, tr);
    *plo = lo; *phi = hi;
}
