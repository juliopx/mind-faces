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
 * (body_row_deep).
 *
 * The body accessories (mc_body_dress: a hat, a bow or a sprout on the head; a bow tie or a scarf at
 * the neck) are drawn in the same pass, as more pieces of the mesh: their vertices and triangles go
 * after the body's, each triangle with a material (0 the body; 1, 2, 3 the head accessory's main, dark
 * and accent colours; 4, 5, 6 the neck's), and a dressed frame always keeps depth. Where two materials
 * meet (a hat's outline over the body, the body's over a scarf, the line where a hat sinks into the
 * head) the edge is antialiased between the two colours instead of left sharp: the rows then also say,
 * per pixel, which material is in front and what is under it (mc_body_mix). */
#include <math.h>
#include <string.h>
#include "mc_internal.h"

#define BAND 8 /* rows per band */
#define BAND_AT (MC_BODY_ROWS / BAND + 2) /* the bands' starts, and the end */
typedef char mc_bands_fit[MC_BODY_ROWS / BAND <= 255 ? 1 : -1]; /* a band's number in 8 bits (B.tri_bands) */
/* A vertex on the box, 1/16 px, kept in 16 bits: 2,047 px either way, far past any box a mesh is drawn
 * in (MC_BODY_ROWS) and the accessories around it. */
#define VERT_MAX 32767
static inline int16_t vert16(float v)
{
    const int32_t i = (int32_t)v;
    return (int16_t)(i > VERT_MAX ? VERT_MAX : (i < -VERT_MAX ? -VERT_MAX : i));
}
/* The steepest fresnel a triangle keeps, 20.12 per 1/16 px: across, its step per pixel (16 times
 * it) must stay under 2^31; down, it must fit in an int32. A triangle whose fresnel changes faster
 * is a sliver a fraction of a pixel across: drawn flat, at its mean. */
#define GX_MAX 134217728.0f   /* 2^27 */
#define GY_MAX 2147483520.0f  /* the largest float under 2^31 */

/* A triangle facing the viewer, as the rows need it: between its upper and lower corners runs its
 * long edge; on the other side, one edge down to the middle corner and another from there on. */
typedef struct {
    int16_t ytop, ymid, ybot; /* 1/16 px: it holds the pixel centres of the rows with ytop <= cy < ybot */
    int16_t xtop, xmid;      /* 1/16 px (x 16: the 1/256 px the edges are followed in) */
    float s_long, s_up, s_low; /* each edge's dx/dy from its upper end (1/256 px per 1/16 px) */
    /* The fresnel (20.12): k0 + gy cy + dk px; flat: dk = gy = 0. Anchored at a corner, a thin
     * triangle's terms are far larger than their sum (the fresnel, 0..255 << 12, at the centres it
     * holds): they are added modulo 2^32, which gives that sum exactly. */
    uint32_t k0, gy, dk;
} tri_t; /* 36 bytes: a frame writes one per triangle it shows and its rows read them back, through the
           * watch's data cache */
/* A silhouette edge: one side faces the viewer, the other does not. */
typedef struct { uint16_t a, b; int16_t y0, y1; float iy, il2; } rim_t; /* 1 / its height, 1 / its length squared */

/* A body accessory drawn as a piece of the mesh (mc_body_dress). */
typedef struct {
    const mc_acc_body_t *acc;
    uint8_t mat;             /* its main colour's material (its dark one + 1, its accent + 2) */
    int set_a, set_b;        /* the vertex sets (one built in place: blended), and how far between */
    float set_t;
} piece_t;
#define MC_PIECES 2
/* The most parts a piece is drawn with (avatarShading.ts ACCESSORY_PARTS_MAX; the scarf has 5). */
#define MC_PIECE_PARTS MF_ACCESSORY_PARTS_MAX
/* Each piece's parts this frame (mc_body_dress): box units from the part's own (its bend with the sway,
 * then the accessory's matrix), its normals and its place. In PSRAM on the watch (MC_COLD): every
 * vertex reads its part's map from PSRAM, a cost the S3's dressed bench should confirm. */
typedef struct { float m[3][3], n[3][3], off[3]; } part_map_t;
static MC_COLD part_map_t PART_MAP[MC_PIECES][MC_PIECE_PARTS];

static struct {
    const mind_cubo_mesh_t *mesh;
    mc_body_colours_t *colours;
    uint16_t *cells;         /* MC_BODY_TASKS rows of MC_BODY_ROWS cells */
    int16_t *vx, *vy;        /* the vertices on the box, 1/16 px (VERT_MAX: 2,047 px either way) */
    tri_t *tri;
    rim_t *rim;
    uint16_t *in_band;       /* the triangles of each band, one band after another */
    uint16_t *rim_in_band;   /* the silhouette edges of each band, the same way */
    uint16_t *tri_bands;     /* per listed triangle: its first band, and its last << 8 (the lists are filled from
                              * these 2 bytes each, not from the triangles' own records read again) */
    uint32_t *front;         /* a bit per triangle: it faces the viewer */
    uint8_t *vk;             /* each vertex's fresnel */
    int ntri, nrim, rim_cap, band_cap, rim_band_cap;
    bool bands;              /* false: the lists did not fit, every row looks at every triangle */
    bool rim_bands;          /* false: the edges' lists did not fit, every row looks at every edge */
    bool deep;               /* this frame keeps a depth per pixel: a body that hides parts of itself, or a dressed one */
    bool hides;              /* the body hides parts of itself (mc_body_set_mesh) */
    bool dress_cap;          /* the work memory has room for the body accessories (mc_body_dressed_work_size) */
    bool dressed;            /* this frame draws some (mc_body_dress) */
    int npieces;
    piece_t piece[MC_PIECES];
    int16_t piece_rows[MC_PIECES][2]; /* the rows each piece reaches this frame (its vertices' and DRESS_REACH more); none: [1, 0] */
    uint8_t row_bare[MC_BODY_TASKS];  /* each task's last row was drawn as an undressed body's (mc_body_mix: NULL) */
    int nverts, ntris;       /* this frame's, the pieces' included */
    uint8_t *mat;            /* per listed triangle (a dressed frame): its material */
    uint8_t *rim_mat;        /* per silhouette edge: its triangle's material */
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
/* A silhouette edge: the background beyond all of it, none of it, some; not asked yet (edge_beyond) */
enum { EDGE_OUTLINE, EDGE_INNER, EDGE_MIXED, EDGE_UNKNOWN };
/* A listed triangle's depth: z + gx (x - x_top) + gy (y - y_top), from its top corner (tri_t's), gx per
 * pixel across and gy per 1/16 px down. */
typedef struct { float z, gx, gy; } plane_t;
static MC_COLD struct {
    float *vz;               /* per vertex: its depth, DEPTH units */
    plane_t *tz;             /* per listed triangle: its depth at its top corner, its step per pixel
                              * across and per 1/16 px down */
    uint16_t *owner;         /* MC_BODY_TASKS rows of MC_BODY_ROWS: the listed triangle each pixel shows */
    uint32_t *bits;          /* per task, two rows of bits: the pixels one triangle covers, and two */
    int16_t (*box)[2];       /* per listed triangle: its x from a hair left of its leftmost corner to a
                              * hair right of its rightmost (1/16 px) */
    uint8_t *inner;          /* per silhouette edge: whether the body goes on beyond it (EDGE_*), found by the
                              * first row that draws the edge */
    uint16_t *under;         /* dressed: MC_BODY_TASKS rows, the listed triangle under each pixel's owner */
    uint16_t *mix;           /* dressed: MC_BODY_TASKS rows, each pixel's materials (mc_body_mix) */
    uint32_t *acc_tones;     /* dressed: the accessories' tones (mc_body_acc_tones) */
    uint32_t spare_rows;     /* rows drawn without depth by a task beyond MC_BODY_TASKS (a statistic) */
} D;

/* A listed triangle's depth at the centre of pixel x of the row whose centre is cy, from its top
 * corner (x_top in 1/256 px). */
static inline int depth_at(int ti, int cy, int x)
{
    const tri_t *t = &B.tri[ti];
    const plane_t *tz = &D.tz[ti];
    const float z = tz->z + tz->gy * (float)(cy - t->ytop) + tz->gx * ((float)x + 0.5f - (float)(t->xtop * 16) * (1.0f / 256));
    return z <= 0 ? 0 : (z >= (float)DEPTH_MAX ? DEPTH_MAX : (int)z);
}

/* The same, unrounded (a dressed frame's edges between two materials). */
static inline float depth_f(int ti, int cy, int x)
{
    const tri_t *t = &B.tri[ti];
    const plane_t *tz = &D.tz[ti];
    return tz->z + tz->gy * (float)(cy - t->ytop) + tz->gx * ((float)x + 0.5f - (float)(t->xtop * 16) * (1.0f / 256));
}

/* Two surfaces' depths along a row, to tell without asking every pixel which is nearer all along a
 * stretch (mc_body_row). A depth runs straight along a row, so two surfaces DEPTH_APART apart at both
 * ends of a stretch, the same one nearer, are apart at every pixel between, and by more than the one
 * unit that settles their pixels' depths (depth_at: whole numbers), rounding included: a pixel's depth
 * is three terms and two sums, each rounded to within 2^-24 of its size, so within 1/8 of the exact
 * plane while the terms' sizes add up to DEPTH_TERMS or less (depth_bound; the largest is at an end),
 * and one stepped along the row from the span's start is within 1/4. And none is clamped: both stay
 * a unit inside the depth's range at the ends. */
#define DEPTH_APART 2.0f
#define DEPTH_TERMS 524288.0f
static inline float depth_bound(int ti, int cy, int x, float *terms)
{
    const tri_t *t = &B.tri[ti];
    const plane_t *tz = &D.tz[ti];
    const float down = tz->gy * (float)(cy - t->ytop), across = tz->gx * ((float)x + 0.5f - (float)(t->xtop * 16) * (1.0f / 256));
    *terms = fabsf(tz->z) + fabsf(down) + fabsf(across);
    return tz->z + down + across;
}

/* A listed triangle's fresnel at the centre of pixel x of the row whose centre is cy. */
static inline int tri_k(int ti, int cy, int x)
{
    const tri_t *t = &B.tri[ti];
    const uint32_t kf = t->k0 + t->gy * (uint32_t)cy + t->dk * (uint32_t)x;
    if (!(t->dk | t->gy)) return (int)(kf >> 12);
    const int32_t k = (int32_t)kf;
    return k < 0 ? 0 : (k >> 12 > 255 ? 255 : k >> 12);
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
 * (the watch's cube: 4260 entries, 8.5 KB, of which a frame of 640 px lists at most about
 * 1400; the desktop library's: 18840). The entries are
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

/* What a body accessory needs at most, over those of a slot (MIND_CUBO_SLOT_HEAD or _NECK) in this
 * build's level of detail: vertices, triangles and room in the band lists (as band_cap_of, at the
 * largest scale any of its mounts gives it). Worked out once. */
typedef struct { int nv, nt, band; } acc_need_t;
static MC_COLD struct { bool ready; acc_need_t slot[2]; } NEED;

static int acc_band_cap(const mc_acc_body_t *acc)
{
    float scale = 1;
    for (int i = 0; acc->mounts && i < MC_AVATAR_SHAPE_COUNT; i++)
        for (int c = 0; c < 2; c++) {
            const float v = (float)acc->mounts[i].s[c] / (float)MC_ACC_SCALE_ONE;
            if (v > scale) scale = v;
        }
    for (int i = 0; acc->tracks && i < MC_ACC_TRACK_SHAPE_COUNT * MC_ACC_TRACK_SAMPLES; i++)
        for (int c = 0; c < 2; c++) {
            const float v = (float)acc->tracks[i].s[c] / (float)MC_ACC_SCALE_ONE;
            if (v > scale) scale = v;
        }
    const float k = (float)MC_BODY_ROWS / 100.0f * scale / (float)MC_ACC_POS_ONE;
    const int sets = acc->mounts ? 1 : acc->nsets;
    int cap = 0;
    for (int t = 0; t < acc->ntris; t++) {
        float l2 = 0;
        for (int set = 0; set < sets; set++) {
            const int16_t *pos = acc->pos + (size_t)set * acc->nverts * 3;
            for (int e = 0; e < 3; e++) {
                const int16_t *p = &pos[3 * acc->tri[3 * t + e]], *q = &pos[3 * acc->tri[3 * t + (e == 2 ? 0 : e + 1)]];
                const float dx = (float)(p[0] - q[0]), dy = (float)(p[1] - q[1]), dz = (float)(p[2] - q[2]);
                const float d = dx * dx + dy * dy + dz * dz;
                if (d > l2) l2 = d;
            }
        }
        const int rows = (int)(sqrtf(l2) * k + 0.125f) + 1, bands = (rows + 6) / BAND + 1;
        cap += bands < MC_BODY_ROWS / BAND + 1 ? bands : MC_BODY_ROWS / BAND + 1;
    }
    return cap;
}

static const acc_need_t *acc_need(int which) /* 0 the head's, 1 the neck's */
{
    if (!NEED.ready) {
        memset(NEED.slot, 0, sizeof NEED.slot);
        const mc_acc_body_t *table = mc_acc_bodies();
        for (int i = 0; i < MC_ACC_BODY_COUNT; i++) {
            const mc_acc_body_t *acc = &table[i];
            const int slot = mind_cubo_accessory_slot(acc->accessory);
            acc_need_t *n = &NEED.slot[slot == MIND_CUBO_SLOT_NECK ? 1 : 0];
            const int band = acc_band_cap(acc);
            if (acc->nverts > n->nv) n->nv = acc->nverts;
            if (acc->ntris > n->nt) n->nt = acc->ntris;
            if (band > n->band) n->band = band;
        }
        NEED.ready = true;
    }
    return &NEED.slot[which];
}

/* The whole frame's, with room for a head and a neck accessory when `dress`. */
static void totals(const mind_cubo_mesh_t *mesh, bool dress, int *nv, int *nt, int *rims, int *bands, int *rim_bands)
{
    *nv = mesh->nverts; *nt = mesh->ntris; *rims = rim_cap_of(mesh); *bands = band_cap_of(mesh);
    *rim_bands = rim_band_cap_of(mesh);
    if (!dress) return;
    for (int w = 0; w < MC_PIECES; w++) {
        const acc_need_t *n = acc_need(w);
        *nv += n->nv; *nt += n->nt;
        const int rc = n->nt / 2 + 16;
        *rims += rc; *rim_bands += rc * 3; *bands += n->band;
    }
    if (*bands > 65535) *bands = 65535;
}

/* What a self-hiding (or dressed) frame adds: a depth per vertex, a plane per triangle, a row of
 * depths per task; dressed, the rows of what is under each pixel and of its materials, a material per
 * triangle and per silhouette edge, and the accessories' tones (MC_ACC_TONES). */
static size_t deep_size_of(int nv, int nt, int rims, bool dress)
{
    size_t n = (size_t)nv * 4 + (size_t)nt * sizeof(plane_t) + (size_t)MC_BODY_TASKS * MC_BODY_ROWS * 2
        + (size_t)MC_BODY_TASKS * 2 * ROW_WORDS * 4 + (size_t)nt * 4 + align4((size_t)rims);
    if (dress) {
        n += (size_t)MC_BODY_TASKS * MC_BODY_ROWS * 4 + align4((size_t)nt) + align4((size_t)rims);
        n += (size_t)MC_ACC_TONES * 4;
    }
    return n;
}

static size_t deep_size(const mind_cubo_mesh_t *mesh)
{
    return deep_size_of(mesh->nverts, mesh->ntris, rim_cap_of(mesh), false);
}

/* A frame's arrays, for nv vertices and nt triangles: the vertices on the box (2 x 2 bytes), the listed
 * triangles and the silhouette edges, their band lists, each triangle's bands, the facing bits and
 * the vertices' fresnel. The work memory is read through the watch's data cache, a line at a time:
 * every byte less here is one less to bring in and to write back, each frame. */
static size_t front_words(int nt) { return ((size_t)nt + 31) / 32; }

/* The fast memory (mind_cubo_set_fast_memory): where the work memory is slow, the tables every row and
 * pixel read live here instead, as many as fit (mc_body_set_mesh). */
static struct { uint8_t *mem; size_t bytes, used; } FAST;

void mind_cubo_set_fast_memory(void *mem, size_t bytes)
{
    const uintptr_t at = (uintptr_t)mem, up = (at + 3) & ~(uintptr_t)3; /* 4-byte aligned */
    const size_t skip = (size_t)(up - at);
    FAST.mem = mem && bytes > skip ? (uint8_t *)mem + skip : NULL;
    FAST.bytes = FAST.mem ? bytes - skip : 0;
}

size_t mc_body_fast_used(void) { return B.mesh ? FAST.used : 0; }

/* What its first tables take (the rows' scratch and the vertices), for nv vertices. */
static size_t fast_size_of(int nv, bool deep, bool dress)
{
    size_t n = (size_t)MC_BODY_TASKS * MC_BODY_ROWS * 2 + (size_t)nv * 4 + align4((size_t)nv);
    if (deep || dress) n += (size_t)MC_BODY_TASKS * MC_BODY_ROWS * 2 + (size_t)MC_BODY_TASKS * 2 * ROW_WORDS * 4 + (size_t)nv * 4;
    if (dress) n += (size_t)MC_BODY_TASKS * MC_BODY_ROWS * 4;
    return n;
}

size_t mc_body_dressed_fast_size(const mind_cubo_mesh_t *mesh)
{
    if (!mesh) return 0;
    int nv, nt, rims, bands, rim_bands;
    totals(mesh, true, &nv, &nt, &rims, &bands, &rim_bands);
    return fast_size_of(nv, true, true);
}
static size_t frame_size_of(int nv, int nt, int rims, int bands, int rim_bands)
{
    return sizeof(mc_body_colours_t) + (size_t)MC_BODY_TASKS * MC_BODY_ROWS * 2 + (size_t)nv * 4 + (size_t)nt * sizeof(tri_t)
        + (size_t)rims * sizeof(rim_t) + align4((size_t)bands * 2) + align4((size_t)rim_bands * 2) + align4((size_t)nt * 2)
        + front_words(nt) * 4 + align4((size_t)nv);
}

size_t mind_cubo_mesh_work_size(const mind_cubo_mesh_t *mesh)
{
    if (!mesh) return 0;
    return frame_size_of(mesh->nverts, mesh->ntris, rim_cap_of(mesh), band_cap_of(mesh), rim_band_cap_of(mesh));
}

size_t mc_body_work_size(const mind_cubo_mesh_t *mesh, bool self_hiding)
{
    return mesh ? mind_cubo_mesh_work_size(mesh) + (self_hiding ? deep_size(mesh) : 0) : 0;
}

size_t mc_body_dressed_work_size(const mind_cubo_mesh_t *mesh)
{
    if (!mesh) return 0;
    int nv, nt, rims, bands, rim_bands;
    totals(mesh, true, &nv, &nt, &rims, &bands, &rim_bands);
    return frame_size_of(nv, nt, rims, bands, rim_bands) + deep_size_of(nv, nt, rims, true);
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
    /* room for the body accessories too: the frame's arrays sized for the body and the largest head
     * and neck accessories, and always the depth */
    const bool dress = work_bytes >= mc_body_dressed_work_size(mesh);
    int nv, nt, rims, bands, rim_bands;
    totals(mesh, dress, &nv, &nt, &rims, &bands, &rim_bands);
    uint8_t *p = work; /* the 4-byte parts first */
    B.colours = (mc_body_colours_t *)p; p += sizeof(mc_body_colours_t);
    B.cells = (uint16_t *)p; p += (size_t)MC_BODY_TASKS * MC_BODY_ROWS * 2;
    B.vx = (int16_t *)p; p += (size_t)nv * 2;
    B.vy = (int16_t *)p; p += (size_t)nv * 2;
    B.tri = (tri_t *)p; p += (size_t)nt * sizeof(tri_t);
    B.rim_cap = rims;
    B.rim = (rim_t *)p; p += (size_t)B.rim_cap * sizeof(rim_t);
    B.band_cap = bands;
    B.in_band = (uint16_t *)p; p += align4((size_t)B.band_cap * 2); /* an odd count keeps what follows aligned */
    B.rim_band_cap = rim_bands;
    B.rim_in_band = (uint16_t *)p; p += align4((size_t)rim_bands * 2);
    B.tri_bands = (uint16_t *)p; p += align4((size_t)nt * 2);
    B.front = (uint32_t *)p; p += front_words(nt) * 4;
    B.vk = p; p += align4((size_t)nv);
    if (self_hiding || dress) {
        D.vz = (float *)p; p += (size_t)nv * 4;
        D.tz = (plane_t *)p; p += (size_t)nt * sizeof(plane_t);
        D.bits = (uint32_t *)p; p += (size_t)MC_BODY_TASKS * 2 * ROW_WORDS * 4;
        D.owner = (uint16_t *)p; p += (size_t)MC_BODY_TASKS * MC_BODY_ROWS * 2;
        if (dress) {
            D.under = (uint16_t *)p; p += (size_t)MC_BODY_TASKS * MC_BODY_ROWS * 2;
            D.mix = (uint16_t *)p; p += (size_t)MC_BODY_TASKS * MC_BODY_ROWS * 2;
        }
        D.box = (int16_t(*)[2])p; p += (size_t)nt * 4;
        D.inner = p; p += align4((size_t)rims);
        if (dress) {
            B.mat = p; p += align4((size_t)nt);
            B.rim_mat = p; p += align4((size_t)rims);
            D.acc_tones = (uint32_t *)p; p += (size_t)MC_ACC_TONES * 4;
        }
    }
    /* The fast memory takes the tables that gain the most a byte first, each if it still fits (a table
     * the frame does not have, without depth or dress, is not there to move): the rows' scratch, read
     * and written at every pixel; the vertices, written and read back by every triangle; the colours;
     * and, in a large one, the triangles. Measured one by one on the watch (a dressed avatar spinning,
     * 17.3 frames a second without it): the scratch 18.3, the vertices 18.1, the colours 17.4; the
     * first two together 18.5, and all of them 19.5. */
    {
        uint8_t *q = FAST.mem;
        size_t left = FAST.bytes;
        FAST.used = 0;
#define MOVE(table, size)                                                                              \
    do {                                                                                               \
        const size_t n_ = align4((size_t)(size));                                                      \
        if (q && (table) && left >= n_) { (table) = (void *)q; q += n_; left -= n_; FAST.used += n_; } \
    } while (0)
        MOVE(B.cells, (size_t)MC_BODY_TASKS * MC_BODY_ROWS * 2);
        MOVE(D.owner, (size_t)MC_BODY_TASKS * MC_BODY_ROWS * 2);
        MOVE(D.under, (size_t)MC_BODY_TASKS * MC_BODY_ROWS * 2);
        MOVE(D.mix, (size_t)MC_BODY_TASKS * MC_BODY_ROWS * 2);
        MOVE(D.bits, (size_t)MC_BODY_TASKS * 2 * ROW_WORDS * 4);
        MOVE(B.vx, (size_t)nv * 2);
        MOVE(B.vy, (size_t)nv * 2);
        MOVE(B.vk, (size_t)nv);
        MOVE(D.vz, (size_t)nv * 4);
        MOVE(B.colours, sizeof(mc_body_colours_t));
        MOVE(B.tri, (size_t)nt * sizeof(tri_t));
        MOVE(D.tz, (size_t)nt * sizeof(plane_t));
        MOVE(D.box, (size_t)nt * 4);
        MOVE(B.tri_bands, (size_t)nt * 2);
        MOVE(B.mat, (size_t)nt);
#undef MOVE
    }
    B.hides = B.deep = self_hiding;
    B.dress_cap = dress;
    B.nverts = mesh->nverts; B.ntris = mesh->ntris;
    B.mesh = mesh;
    return true;
}

bool mc_body_can_dress(void) { return B.mesh && B.dress_cap; }

mc_body_colours_t *mc_body_colours(void) { return B.mesh ? B.colours : NULL; }

int mc_body_band_cap(void) { return B.mesh ? B.band_cap : 0; }

uint32_t mc_body_spare_rows(void) { return D.spare_rows; }

const uint16_t *mc_body_mix(const uint16_t *cells)
{
    if (!B.mesh || !B.dressed || !D.mix || cells < B.cells || cells >= B.cells + (size_t)MC_BODY_TASKS * MC_BODY_ROWS) return NULL;
    if (B.row_bare[(size_t)(cells - B.cells) / MC_BODY_ROWS]) return NULL; /* a row no accessory reaches: the body's alone */
    return D.mix + (size_t)(cells - B.cells);
}

bool mc_body_aligned(void)
{
#define A4(q) ((uintptr_t)(const void *)(q) % 4 == 0)
#define A2(q) ((uintptr_t)(const void *)(q) % 2 == 0)
    if (!B.mesh) return true;
    bool ok = A4(B.colours) && A2(B.cells) && A2(B.vx) && A2(B.vy) && A4(B.tri) && A4(B.rim) && A2(B.in_band) && A2(B.tri_bands)
        && A4(B.front);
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

/* Whether a listed triangle's spans hold a point (X in 1/256 px, Y in 1/16 px) at the point's own
 * height, between its top and bottom corners. Its reach across comes first: of a band's triangles all
 * but a few are elsewhere along the row, told from 4 bytes each and not from the whole triangle. */
static inline bool tri_holds(int ti, int X, int Y)
{
    const int16_t *bx = D.box[ti];
    if (X < bx[0] * 16 || X >= bx[1] * 16) return false;
    const tri_t *t = &B.tri[ti];
    if (Y < t->ytop || Y >= t->ybot) return false;
    const int xl = t->xtop * 16 + (int)((float)(Y - t->ytop) * t->s_long);
    const int xs = Y < t->ymid ? t->xtop * 16 + (int)((float)(Y - t->ytop) * t->s_up)
                               : t->xmid * 16 + (int)((float)(Y - t->ymid) * t->s_low);
    return X >= (xl < xs ? xl : xs) && X < (xl < xs ? xs : xl);
}

/* The bands that list every triangle that may hold a point of row py: those of its row and of the rows
 * either side (one holding no centre of the point's row may still cover it). */
static inline void bands_around(int py, int *b0, int *b1)
{
    const int r0 = py - 1 < B.clip[1] ? B.clip[1] : py - 1, r1 = py + 1 >= B.clip[3] ? B.clip[3] - 1 : py + 1;
    *b0 = r0 / BAND; *b1 = r1 / BAND;
}

/* Whether the body covers a point (px): inside any listed triangle. Not inlined: its one caller is
 * the rows' hot code (internal RAM on the watch), which asks it for a few pixels of a frame. */
__attribute__((noinline)) static uint8_t covered_at(float x, float y)
{
    if (!(y >= (float)B.clip[1] && y < (float)B.clip[3] && x >= (float)B.clip[0] && x < (float)B.clip[2])) return 0;
    const int Y = (int)(y * 16.0f), X = (int)(x * 256.0f);
    int b0 = 0, b1 = 0;
    if (B.bands) bands_around((int)y, &b0, &b1);
    for (int band = b0; band <= b1; band++) {
        const int i0 = B.bands ? B.band_at[band] : 0, i1 = B.bands ? B.band_at[band + 1] : B.ntri;
        for (int i = i0; i < i1; i++)
            if (tri_holds(B.bands ? B.in_band[i] : i, X, Y)) return 1;
    }
    return 0;
}

/* How many of a silhouette edge's three points the body covers (covered_at of each). The triangles of
 * the bands around the three are read once (more bands than one point's own change nothing: a point is
 * covered when any listed triangle holds it), and one that reaches none of the three across is told
 * at once. */
static int covered3(const float p[3][2])
{
    int X[3], Y[3], left = 0, on = 0, b0 = BAND_AT, b1 = -1, x0 = INT32_MAX, x1 = INT32_MIN;
    for (int j = 0; j < 3; j++) {
        const float x = p[j][0], y = p[j][1];
        if (!(y >= (float)B.clip[1] && y < (float)B.clip[3] && x >= (float)B.clip[0] && x < (float)B.clip[2])) continue;
        Y[j] = (int)(y * 16.0f); X[j] = (int)(x * 256.0f);
        int a, b;
        bands_around((int)y, &a, &b);
        if (a < b0) b0 = a;
        if (b > b1) b1 = b;
        if (X[j] < x0) x0 = X[j];
        if (X[j] > x1) x1 = X[j];
        left |= 1 << j;
    }
    if (!left) return 0;
    if (!B.bands) b0 = b1 = 0;
    for (int band = b0; band <= b1; band++) {
        const int i0 = B.bands ? B.band_at[band] : 0, i1 = B.bands ? B.band_at[band + 1] : B.ntri;
        for (int i = i0; i < i1; i++) {
            const int ti = B.bands ? B.in_band[i] : i;
            const int16_t *bx = D.box[ti];
            if (x1 < bx[0] * 16 || x0 >= bx[1] * 16) continue;
            for (int j = 0; j < 3; j++) {
                if (!((left >> j) & 1) || !tri_holds(ti, X[j], Y[j])) continue;
                left &= ~(1 << j);
                on++;
            }
            if (!left) return on;
        }
    }
    return on;
}

/* ── The body accessories as pieces of the mesh ──────────────────────────────────────────────── */

bool mc_body_dress(const mc_acc_body_t *head, const mc_acc_body_t *neck, int shape, const float frame[3][3], int track, float at,
                   float height, float hat, const float sway[2])
{
    B.dressed = false;
    B.npieces = 0;
    if (B.mesh) { B.nverts = B.mesh->nverts; B.ntris = B.mesh->ntris; }
    B.deep = B.hides;
    if (!B.mesh || !B.dress_cap || shape < 0 || shape >= MC_AVATAR_SHAPE_COUNT) return false;
    const mc_acc_body_t *const want[MC_PIECES] = {head, neck};
    for (int w = 0; w < MC_PIECES; w++) {
        piece_t *pc = &B.piece[w];
        const mc_acc_body_t *acc = want[w];
        if (!acc || !acc->adj || acc->ntris > acc_need(w)->nt || acc->nverts > acc_need(w)->nv || acc->nparts == 0 ||
            acc->nparts > MC_PIECE_PARTS) {
            pc->acc = NULL;
            continue;
        }
        pc->acc = acc;
        pc->mat = (uint8_t)(1 + 3 * w);
        mc_mount_t mount;
        const bool mounted = mc_acc_mount_at(acc, shape, track, at, &mount);
        float m[3][3], n[3][3], off[3];
        if (w == 0 && mounted) {
            /* the head accessory: its own, lagging stretch in its own frame (accessoryMatrices' `own`);
             * its place on the body's. mc_body_prepare puts the body's stretch on screen after it all, so
             * the rows are taken back by it here (the depth too: the body's is unstretched) */
            const float h = height > 0 && isfinite(height) ? height : 1, sw = sqrtf(h);
            const float back[3] = {sw, 1 / h, sw};
            mc_acc_matrices(frame, h, &mount, hat > 0 && isfinite(hat) ? hat : 1, m, n, off);
            for (int i = 0; i < 3; i++) {
                for (int c = 0; c < 3; c++) m[i][c] *= back[i];
                off[i] *= back[i];
            }
        } else {
            mc_acc_matrices(frame, 1, mounted ? &mount : NULL, 0, m, n, off);
        }
        /* each part: its bend with the head accessory's sway (partFlex), then the accessory's matrices */
        for (int k = 0; k < acc->nparts; k++) {
            part_map_t *pm = &PART_MAP[w][k];
            float a[3][3], b[3];
            mc_acc_baked_flex(sway, &acc->parts[k], a, b);
            mind_cubo_mat_mul(m, a, pm->m);
            mind_cubo_mat_mul(n, a, pm->n);
            mc_mat_apply(m, b, pm->off);
            for (int i = 0; i < 3; i++) pm->off[i] += off[i];
        }
        if (mounted) { pc->set_a = pc->set_b = 0; pc->set_t = 0; }
        else mc_acc_sets_at(acc, shape, track, at, &pc->set_a, &pc->set_b, &pc->set_t);
        B.nverts += acc->nverts;
        B.ntris += acc->ntris;
        B.npieces = w + 1;
        B.dressed = true;
    }
    for (int w = B.npieces; w < MC_PIECES; w++) B.piece[w].acc = NULL;
    if (B.dressed) B.deep = true;
    return B.dressed;
}

/* A dressed frame keeps its materials only on the rows an accessory reaches (a top hat leaves the body
 * below its brim alone): on the rest every surface is the body's, so nothing is shared between two
 * materials and the row is the body's alone (mc_body_mix: NULL), the same pixels for less work. A piece
 * reaches the rows of its vertices and one more either side, as its silhouette's antialiasing does
 * (list_rims). */
#define DRESS_REACH 1
static inline bool rows_dressed(int r0, int r1) /* any of the rows [r0, r1] */
{
    for (int w = 0; w < B.npieces; w++)
        if (r0 <= B.piece_rows[w][1] && r1 >= B.piece_rows[w][0]) return true;
    return false;
}

bool mc_body_dressed(void) { return B.mesh && B.dressed; }

uint8_t mc_body_dressed_pieces(void)
{
    uint8_t worn = 0;
    for (int w = 0; B.mesh && B.dressed && w < MC_PIECES; w++) worn |= (uint8_t)((B.piece[w].acc != NULL) << w);
    return worn;
}

uint32_t *mc_body_acc_tones(void) { return B.mesh && B.dress_cap ? D.acc_tones : NULL; }

/* A piece's vertices on the box, as the body's (mc_body_prepare): from its int16 positions (a set, or
 * two blended), its octahedral normals, its matrices. */
static void piece_vertices(const piece_t *pc, const part_map_t *parts, int base, float kx, float ky, float ox, float oy)
{
    const mc_acc_body_t *acc = pc->acc;
    const int16_t *pa = acc->pos + (size_t)pc->set_a * acc->nverts * 3, *pb = acc->pos + (size_t)pc->set_b * acc->nverts * 3;
    const int8_t *na = acc->nrm + (size_t)pc->set_a * acc->nverts * 2, *nb = acc->nrm + (size_t)pc->set_b * acc->nverts * 2;
    const float t = pc->set_t, unit = 1.0f / (float)MC_ACC_POS_ONE;
    for (int i = 0; i < acc->nverts; i++) {
        float q[3], n[3];
        for (int c = 0; c < 3; c++) q[c] = ((float)pa[3 * i + c] + ((float)pb[3 * i + c] - (float)pa[3 * i + c]) * t) * unit;
        for (int set = 0; set < (t > 0 ? 2 : 1); set++) { /* octDecode, then blended */
            const int8_t *e = set ? nb + 2 * i : na + 2 * i;
            float x = (float)e[0] / 127.0f, y = (float)e[1] / 127.0f;
            const float z = 1 - fabsf(x) - fabsf(y);
            if (z < 0) {
                const float ox_ = (1 - fabsf(y)) * (x >= 0 ? 1.0f : -1.0f), oy_ = (1 - fabsf(x)) * (y >= 0 ? 1.0f : -1.0f);
                x = ox_; y = oy_;
            }
            if (!set) { n[0] = x; n[1] = y; n[2] = z; }
            else { n[0] += (x - n[0]) * t; n[1] += (y - n[1]) * t; n[2] += (z - n[2]) * t; }
        }
        const part_map_t *pm = &parts[acc->part[i] < acc->nparts ? acc->part[i] : 0];
        const float wx = pm->m[0][0] * q[0] + pm->m[0][1] * q[1] + pm->m[0][2] * q[2] + pm->off[0];
        const float wy = pm->m[1][0] * q[0] + pm->m[1][1] * q[1] + pm->m[1][2] * q[2] + pm->off[1];
        const float wz = pm->m[2][0] * q[0] + pm->m[2][1] * q[1] + pm->m[2][2] * q[2] + pm->off[2];
        float tn[3];
        for (int r = 0; r < 3; r++) tn[r] = pm->n[r][0] * n[0] + pm->n[r][1] * n[1] + pm->n[r][2] * n[2];
        const float l2 = tn[0] * tn[0] + tn[1] * tn[1] + tn[2] * tn[2];
        const float nz = l2 > 0 ? tn[2] * mc_rsqrt(l2) : 0;
        const int v = base + i;
        B.vx[v] = vert16((ox + wx * kx) * 16.0f + 0.5f);
        B.vy[v] = vert16((oy - wy * ky) * 16.0f + 0.5f);
        D.vz[v] = wz * DEPTH_Q + DEPTH_MID;
        const float f = 1.0f - (nz < 0 ? 0 : (nz > 1 ? 1 : nz));
        B.vk[v] = (uint8_t)(f * f * f * 255.0f + 0.5f);
    }
}

/* One triangle (its corners' vertices a, b, c: counter-clockwise from outside), listed when it faces
 * the viewer and holds a centre of the clip's rows. */
static inline __attribute__((always_inline)) void list_triangle(int t, int va, int vb_, int vc_, uint8_t mat, int y0, int y1,
                                                                 uint16_t *count, int *listed)
{
    const int32_t ax = B.vx[va], ay = B.vy[va], bx = B.vx[vc_], by = B.vy[vc_], cx = B.vx[vb_], cy = B.vy[vb_];
    /* counter-clockwise from outside, on a y-down screen: negative when it faces the viewer;
     * with two corners swapped, positive */
    const int32_t area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (area <= 0) return;
    B.front[t >> 5] |= 1u << (t & 31);
    int r0, r1;
    /* the corners from the top down (ties: by x, so both triangles at an edge agree) */
    int32_t px[3] = {ax, bx, cx}, py[3] = {ay, by, cy};
    int kk[3] = {B.vk[va], B.vk[vc_], B.vk[vb_]};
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
    if (r0 > r1) return;
    if (B.dressed) B.mat[B.ntri] = mat;
    tri_t *r = &B.tri[B.ntri++];
    r->ytop = (int16_t)py[o0]; r->ymid = (int16_t)py[o1]; r->ybot = (int16_t)py[o2];
    r->xtop = (int16_t)px[o0]; r->xmid = (int16_t)px[o1];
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
        const float za = D.vz[va], zb = D.vz[vc_], zc = D.vz[vb_];
        const float zs[3] = {za, zb, zc};
        const float ia = mc_rcp((float)area);
        float gx = ((zb - za) * (float)(cy - ay) - (zc - za) * (float)(by - ay)) * ia;
        float gy = ((zc - za) * (float)(bx - ax) - (zb - za) * (float)(cx - ax)) * ia;
        plane_t *tz = &D.tz[B.ntri - 1];
        int16_t *tb = D.box[B.ntri - 1];
        tb[0] = (int16_t)((px[0] < px[1] ? (px[0] < px[2] ? px[0] : px[2]) : (px[1] < px[2] ? px[1] : px[2])) - 1);
        tb[1] = (int16_t)((px[0] > px[1] ? (px[0] > px[2] ? px[0] : px[2]) : (px[1] > px[2] ? px[1] : px[2])) + 1);
        if (gx * 16 > -DEPTH_MID && gx * 16 < DEPTH_MID && gy * 16 > -DEPTH_MID && gy * 16 < DEPTH_MID) {
            tz->z = zs[o0]; tz->gx = gx * 16; tz->gy = gy;
        } else {
            tz->z = (za + zb + zc) * (1.0f / 3); tz->gx = tz->gy = 0;
        }
    }
    B.tri_bands[B.ntri - 1] = (uint16_t)((r0 / BAND) | ((r1 / BAND) << 8));
    for (int b = r0 / BAND; b <= r1 / BAND; b++) { count[b]++; (*listed)++; }
}

/* A deep frame: whether the body goes on beyond a silhouette edge, from points 0.6 px out (past the half
 * pixel a pixel's antialiasing reaches; out: where ex qy - ey qx > 0, away from its own triangle) of its
 * ends and its middle: all three on body, none, or some (a cusp's edge). The rows ask it, the first that
 * draws the edge: they are drawn by two tasks at once where preparing the frame is one's, and an edge of
 * rows that are not drawn is never asked. Two tasks may ask the same edge at the same time: both find
 * the same answer. */
__attribute__((noinline)) static uint8_t edge_beyond(int i)
{
    const rim_t *r = &B.rim[i];
    const int ya = B.vy[r->a], yb = B.vy[r->b];
    const float fx = (float)(B.vx[r->b] - B.vx[r->a]) * 0.0625f, fy = (float)(yb - ya) * 0.0625f, l2 = fx * fx + fy * fy;
    const float il = l2 > 1e-6f ? EDGE_OUT * mc_rsqrt(l2) : 0, nx = -fy * il, ny = fx * il;
    const float ax = (float)B.vx[r->a] * 0.0625f, ay = (float)ya * 0.0625f;
    const float out[3][2] = {{ax + nx, ay + ny}, {ax + 0.5f * fx + nx, ay + 0.5f * fy + ny}, {ax + fx + nx, ay + fy + ny}};
    const int on = covered3(out);
    return (uint8_t)(on == 0 ? EDGE_OUTLINE : on == 3 ? EDGE_INNER : EDGE_MIXED);
}

/* The silhouette edges of one piece (its triangles from `t0` in the frame's, its vertices from `v0`). */
#define FRONT(t) ((B.front[(t) >> 5] >> ((t) & 31)) & 1u)
static void list_rims(const uint16_t *tri, const uint16_t *adj, int ntris, int t0, int v0, uint8_t mat0, const mc_acc_body_t *acc,
                      int y0, int y1)
{
    for (int t = 0; t < ntris; t++) {
        if (!FRONT(t0 + t)) continue;
        for (int e = 0; e < 3 && B.nrim < B.rim_cap; e++) {
            const uint16_t o = adj[3 * t + e];
            if (o != 0xFFFF && FRONT(t0 + o)) continue;
            rim_t *r = &B.rim[B.nrim];
            r->a = (uint16_t)(v0 + tri[3 * t + e]); r->b = (uint16_t)(v0 + tri[3 * t + (e == 2 ? 0 : e + 1)]);
            const int ya = B.vy[r->a], yb = B.vy[r->b];
            const int r0 = div_floor(ya < yb ? ya : yb, 16) - 1, r1 = div_floor(ya > yb ? ya : yb, 16) + 1;
            if (r1 < y0 || r0 >= y1) continue;
            r->y0 = (int16_t)r0; r->y1 = (int16_t)r1;
            const float fx = (float)(B.vx[r->b] - B.vx[r->a]) * 0.0625f, fy = (float)(yb - ya) * 0.0625f, l2 = fx * fx + fy * fy;
            r->iy = fy > 1e-6f || fy < -1e-6f ? mc_rcp(fy) : 0;
            r->il2 = l2 > 1e-6f ? mc_rcp(l2) : 0;
            if (B.deep) D.inner[B.nrim] = EDGE_UNKNOWN; /* the rows ask (edge_beyond) */
            if (B.dressed) B.rim_mat[B.nrim] = acc ? (uint8_t)(mat0 + acc->parts[acc->part[tri[3 * t]]].role) : 0;
            B.nrim++;
        }
    }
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
        B.vx[i] = vert16((ox + wx * kx) * 16.0f + 0.5f); /* inside the box: never negative */
        B.vy[i] = vert16((oy - wy * ky) * 16.0f + 0.5f);
        /* the depth needs no stretch: a positive scale keeps the order */
        if (B.deep) D.vz[i] = (m[2][0] * p[0] + m[2][1] * p[1] + m[2][2] * p[2]) * DEPTH_Q + DEPTH_MID;
        /* fresnel, as the WebGL prototype's shader: nothing face-on, all edge-on, cubed */
        const float f = 1.0f - (nz < 0 ? 0 : (nz > 1 ? 1 : nz));
        B.vk[i] = (uint8_t)(f * f * f * 255.0f + 0.5f);
    }
    /* the body accessories: their vertices after the body's (mc_body_dress placed them) */
    int vbase[MC_PIECES], tbase[MC_PIECES];
    for (int w = 0, v = mesh->nverts, t = mesh->ntris; w < B.npieces; w++) {
        vbase[w] = v; tbase[w] = t;
        B.piece_rows[w][0] = 1; B.piece_rows[w][1] = 0;
        if (!B.piece[w].acc) continue;
        piece_vertices(&B.piece[w], PART_MAP[w], v, kx, ky, ox, oy);
        int32_t top = B.vy[v], bottom = B.vy[v];
        for (int i = 1; i < B.piece[w].acc->nverts; i++) {
            const int32_t y = B.vy[v + i];
            if (y < top) top = y;
            if (y > bottom) bottom = y;
        }
        const int r0 = div_floor(top, 16) - DRESS_REACH, r1 = div_floor(bottom, 16) + DRESS_REACH;
        B.piece_rows[w][0] = (int16_t)(r0 < -1 ? -1 : r0); /* the box's rows are 0 .. MC_BODY_ROWS - 1 */
        B.piece_rows[w][1] = (int16_t)(r1 > MC_BODY_ROWS ? MC_BODY_ROWS : r1);
        v += B.piece[w].acc->nverts;
        t += B.piece[w].acc->ntris;
    }
    PROF_ADD(8, tv);
    PROF_T(tt);
    const int nbands = (box + BAND - 1) / BAND;
    uint16_t count[BAND_AT];
    memset(count, 0, sizeof count);
    int listed = 0;
    B.ntri = 0;
    memset(B.front, 0, front_words(B.ntris) * 4);
    for (int t = 0; t < mesh->ntris; t++) {
        const uint16_t *v = &mesh->tri[3 * t];
        list_triangle(t, v[0], v[1], v[2], 0, y0, y1, count, &listed);
    }
    for (int w = 0; w < B.npieces; w++) {
        const piece_t *pc = &B.piece[w];
        if (!pc->acc) continue;
        const mc_acc_body_t *acc = pc->acc;
        for (int t = 0; t < acc->ntris; t++) {
            const uint16_t *v = &acc->tri[3 * t];
            list_triangle(tbase[w] + t, vbase[w] + v[0], vbase[w] + v[1], vbase[w] + v[2],
                          (uint8_t)(pc->mat + acc->parts[acc->part[v[0]]].role), y0, y1, count, &listed);
        }
    }
    /* the triangles of each band */
    B.bands = listed <= B.band_cap;
    if (B.bands) {
        int at = 0;
        for (int b = 0; b <= nbands; b++) { B.band_at[b] = (uint16_t)at; at += b < nbands ? count[b] : 0; }
        memset(count, 0, sizeof count);
        for (int i = 0; i < B.ntri; i++)
            for (int b = B.tri_bands[i] & 255, b1 = B.tri_bands[i] >> 8; b <= b1; b++) B.in_band[B.band_at[b] + count[b]++] = (uint16_t)i;
    }
    PROF_ADD(9, tt);
    PROF_T(ts);
    /* the silhouette */
    B.nrim = 0;
    list_rims(mesh->tri, mesh->adj, mesh->ntris, 0, 0, 0, NULL, y0, y1);
    for (int w = 0; w < B.npieces; w++)
        if (B.piece[w].acc) list_rims(B.piece[w].acc->tri, B.piece[w].acc->adj, B.piece[w].acc->ntris, tbase[w], vbase[w], B.piece[w].mat, B.piece[w].acc, y0, y1);
    /* the edges of each band (their rows clipped to the box's) */
    memset(count, 0, sizeof count);
    listed = 0;
    for (int i = 0; i < B.nrim; i++) {
        const int r0 = B.rim[i].y0 < y0 ? y0 : B.rim[i].y0, r1 = B.rim[i].y1 > y1 - 1 ? y1 - 1 : B.rim[i].y1;
        for (int b = r0 / BAND; b <= r1 / BAND; b++) { count[b]++; listed++; }
    }
    B.rim_bands = listed <= B.rim_band_cap;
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
    if (cy < t->ytop || cy >= t->ybot) return false; /* the rows it was listed for (list_triangle) */
    const int xl = t->xtop * 16 + (int)((float)(cy - t->ytop) * t->s_long);
    const int xs = cy < t->ymid ? t->xtop * 16 + (int)((float)(cy - t->ytop) * t->s_up)
                                : t->xmid * 16 + (int)((float)(cy - t->ymid) * t->s_low);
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

/* Dressed: where a surface of one material lies over one of another (a hat sunk into the head, a scarf
 * behind the body), the line where they cross is antialiased: the front one covers the pixel by 1/2
 * plus its distance (px) to that line, the depths' difference over its gradient, and the rest shows the
 * one under it (mc_body_mix). Out of the hot code: only a dressed row's pixels two surfaces cover. */
__attribute__((noinline)) static void dressed_crossings(int cy, int lo, int hi, uint16_t *cov, const uint16_t *owner,
                                                        const uint16_t *under, const uint32_t *twice, uint16_t *mix)
{
    for (int x = lo; x <= hi;) {
        /* the next pixel two surfaces cover */
        const uint32_t bits = twice[x >> 5] >> (x & 31);
        if (!bits) { x = (x | 31) + 1; continue; }
        x += __builtin_ctz(bits);
        if (x > hi) break;
        /* and the stretch of them with the same two triangles: the depths' difference runs straight
         * along it and its gradient is one, so the line is near only around where it is zero */
        const int o = owner[x], u = under[x], mo = B.mat[o], mu = B.mat[u];
        int e = x + 1;
        while (e <= hi && ((twice[e >> 5] >> (e & 31)) & 1) && owner[e] == o && under[e] == u) e++;
        if (mo != mu) {
            const float gx = D.tz[o].gx - D.tz[u].gx, gy = (D.tz[o].gy - D.tz[u].gy) * 16;
            const float g2 = gx * gx + gy * gy;
            if (g2 > 0) {
                /* farther than the line's reach at both ends, on one side: at every pixel between (0.05
                 * of a depth unit over the reach covers the depths' rounding) */
                const float d0 = depth_f(o, cy, x) - depth_f(u, cy, x), d1 = depth_f(o, cy, e - 1) - depth_f(u, cy, e - 1);
                const float far2 = 0.26f * g2 + 0.05f;
                if (!((d0 > 0) == (d1 > 0) && d0 * d0 > far2 && d1 * d1 > far2)) {
                    const float ig = mc_rsqrt(g2);
                    for (int i = x; i < e; i++) {
                        const float dz = depth_f(o, cy, i) - depth_f(u, cy, i);
                        if (dz * dz >= 0.25f * g2) continue;
                        const int al = (int)((0.5f + dz * ig) * 127.0f + 0.5f);
                        const int v = cov[i];
                        if (al >= ((v >> 8) & 127)) continue;
                        cov[i] = (uint16_t)(0x8000 | (al << 8) | (v & 255));
                        mix[i] = (uint16_t)(0x4000 | (mu << 11) | (mo << 8) | tri_k(u, cy, i));
                    }
                }
            }
        }
        x = e;
    }
}

/* Dressed: a silhouette edge (of material `me`, its ends a and b, `s` along it) at a covered pixel
 * `d2` (its distance squared) from it. On the edge's own side, over a surface of another material under
 * it, the pixel is shared with that one; beyond the edge, over a surface of another material farther
 * than the edge, the edge's surface covers its share of it. Returns false where neither applies (two
 * surfaces of one material, or an edge hidden behind its own: the rules of mc_body_row). */
__attribute__((noinline)) static bool dressed_edge(const rim_t *r, int me, int ka, int kb, float s, float d2, float cr, float il2,
                                                   int cy, int px, uint16_t *cov, const uint16_t *owner, const uint16_t *under,
                                                   const uint32_t *twice, uint16_t *mix)
{
    const int v = cov[px], old = (v >> 8) & 127;
    const bool beyond = cr > 0 && cr * cr * il2 > 1.0f / 1024;
    const int o = owner[px], mo = B.mat[o];
    /* the cheap tests first: most edge pixels are an edge over its own surface, or the body's */
    if (!beyond) {
        if (mo != me || !((twice[px >> 5] >> (px & 31)) & 1) || B.mat[under[px]] == me) return false;
        /* the edge's depth here, against the surface the pixel shows: an edge hidden behind a surface
         * of its own material (a brim's back behind the crown) is no edge between two */
        const float ze = D.vz[r->a] + s * (D.vz[r->b] - D.vz[r->a]), zo = depth_f(o, cy, px);
        const float slack = fabsf(D.tz[o].gx) + 16 * fabsf(D.tz[o].gy) + 8;
        if (!(ze >= zo - slack)) return false;
        const int al = (int)((0.5f + mc_sqrt(d2)) * 127.0f + 0.5f);
        if (al < old) {
            cov[px] = (uint16_t)(0x8000 | (al << 8) | (v & 255));
            mix[px] = (uint16_t)(0x4000 | (B.mat[under[px]] << 11) | (me << 8) | tri_k(under[px], cy, px));
        }
        return true;
    }
    if (mo == me) return false;
    if (D.vz[r->a] + s * (D.vz[r->b] - D.vz[r->a]) <= depth_f(o, cy, px)) return true; /* the edge is behind what the pixel shows */
    const int al = (int)((0.5f - mc_sqrt(d2)) * 127.0f + 0.5f), mx = mix[px];
    /* already shared with an edge: the larger share of that edge's surface stays */
    if (al <= 0 || ((mx & 0x4000) && 127 - old >= al)) return true;
    cov[px] = (uint16_t)(0x8000 | ((127 - al) << 8) | (v & 255));
    mix[px] = (uint16_t)(0x4000 | (me << 11) | (mo << 8) | (int)((float)ka + s * (float)(kb - ka) + 0.5f));
    return true;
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
MC_HOT void mc_body_row(int py, uint16_t *cov, int x0, int x1, int *plo, int *phi)
{
    /* A self-hiding body's row of triangles goes with these cells: the same task's. Only MC_BODY_TASKS
     * tasks (the watch's two cores) have one; a third drawing rows at the same moment brings its own
     * cells on its stack (render_rows_mesh): its rows are drawn the convex way, each pixel by the last
     * triangle over it and every silhouette edge antialiased, so a part behind may show through, for
     * that row only; dressed, it has no materials either (mc_body_mix: NULL), so the accessories' pixels
     * of that row take the body's colour. The watch never has a third; the count says if a build does. */
    const bool own = cov >= B.cells && cov < B.cells + (size_t)MC_BODY_TASKS * MC_BODY_ROWS;
    bool deep = B.deep;
    if (deep && !own) {
        D.spare_rows++;
        deep = false;
    }
    const size_t task = own ? (size_t)(cov - B.cells) / MC_BODY_ROWS : 0;
    uint16_t *const owner = deep ? D.owner + task * MC_BODY_ROWS : NULL;
    /* dressed: what is under each pixel's owner, and the materials (mc_body_mix); only on the rows an
     * accessory reaches (rows_dressed): the others hold the body alone */
    const bool dressed = deep && B.dressed && rows_dressed(py, py);
    if (own) B.row_bare[task] = !dressed;
    /* Which triangle each pixel shows is only asked where two meet on a pixel, or by an accessory's edge.
     * A body that does not hide itself, on a row no accessory reaches, has no such pixel, or a few: the
     * row writes none until a span lands on pixels already covered, and then starts over keeping them. */
    bool owners = dressed || B.hides;
    uint16_t *const under = dressed ? D.under + task * MC_BODY_ROWS : NULL, *const mix = dressed ? D.mix + task * MC_BODY_ROWS : NULL;
    uint32_t *const seen = deep ? D.bits + task * 2 * ROW_WORDS : NULL, *const twice = deep ? seen + ROW_WORDS : NULL;
    const int c0 = x0 > B.clip[0] ? x0 : B.clip[0], c1 = x1 < B.clip[2] ? x1 : B.clip[2];
    if (c0 >= c1) { *plo = 1; *phi = 0; return; }
    int lo = c1, hi = c0 - 1;
    memset(cov + c0, 0, (size_t)(c1 - c0) * 2);
    if (deep) {
        const size_t words = (size_t)(((c1 - 1) >> 5) - (c0 >> 5) + 1) * 4;
        memset(seen + (c0 >> 5), 0, words);
        memset(twice + (c0 >> 5), 0, words);
        if (dressed) memset(mix + c0, 0, (size_t)(c1 - c0) * 2);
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
                if (owners) for (int x = a; x <= b; x++) owner[x] = (uint16_t)ti;
                bits_set(seen, a, b);
                if (dressed && B.mat[ti]) { /* the body's (material 0): already zero from the row's memset */
                    const uint16_t m = (uint16_t)(B.mat[ti] << 8);
                    for (int x = a; x <= b; x++) mix[x] = m;
                }
            }
            continue;
        }
        if (!owners) { /* the first span over another surface: the row again, each pixel with its triangle */
            owners = true;
            memset(cov + c0, 0, (size_t)(c1 - c0) * 2);
            memset(seen + (c0 >> 5), 0, (size_t)(((c1 - 1) >> 5) - (c0 >> 5) + 1) * 4);
            lo = c1; hi = c0 - 1;
            i = i0 - 1;
            continue;
        }
        /* a span over another surface, by stretches. One nothing covers yet is written as a first
         * span's. One a single triangle holds goes whole to the nearer of the two when their depths
         * stay apart along it (DEPTH_APART), which most do: a hat's over the head, a scarf's over the
         * body. Only where they come close (the line where two surfaces cross) is each pixel asked. */
        const uint32_t dk = t->dk, kbase = t->k0 + t->gy * (uint32_t)cy; /* modulo 2^32: see tri_t */
        const bool flat = !(dk | t->gy);
        const uint16_t tm = dressed ? (uint16_t)(B.mat[ti] << 8) : 0;
        float terms_a, terms_b;
        const float za = depth_bound(ti, cy, a, &terms_a), zb = depth_bound(ti, cy, b, &terms_b);
        const float gxn = D.tz[ti].gx, terms_n = terms_a > terms_b ? terms_a : terms_b;
        const bool sure = terms_n <= DEPTH_TERMS && za >= 1 && zb >= 1 && za <= (float)(DEPTH_MAX - 1) && zb <= (float)(DEPTH_MAX - 1);
        for (int x = a; x <= b;) {
            if (!((seen[x >> 5] >> (x & 31)) & 1)) {
                int e = x + 1;
                while (e <= b && !((seen[e >> 5] >> (e & 31)) & 1)) e++;
                tri_cells(t, cy, x, e - 1, cov);
                bits_set(seen, x, e - 1);
                for (int q = x; q < e; q++) owner[q] = (uint16_t)ti;
                if (dressed) for (int q = x; q < e; q++) mix[q] = tm;
                x = e;
                continue;
            }
            const int o = owner[x];
            int e = x + 1;
            while (e <= b && ((seen[e >> 5] >> (e & 31)) & 1) && owner[e] == o) e++;
            int side = 0; /* 1: this triangle nearer all along [x, e), -1: farther; 0: pixel by pixel */
            if (sure && e - x > 1) {
                float terms_o, terms_e;
                const float o0 = depth_bound(o, cy, x, &terms_o), o1 = depth_bound(o, cy, e - 1, &terms_e);
                const float n0 = za + gxn * (float)(x - a), n1 = za + gxn * (float)(e - 1 - a);
                if (terms_o <= DEPTH_TERMS && terms_e <= DEPTH_TERMS && o0 >= 1 && o1 >= 1 && o0 <= (float)(DEPTH_MAX - 1)
                    && o1 <= (float)(DEPTH_MAX - 1)) {
                    if (n0 - o0 > DEPTH_APART && n1 - o1 > DEPTH_APART) side = 1;
                    else if (o0 - n0 > DEPTH_APART && o1 - n1 > DEPTH_APART) side = -1;
                }
            }
            uint32_t kf = kbase + dk * (uint32_t)x;
            if (side > 0) {
                bits_set(twice, x, e - 1);
                for (int q = x; q < e; q++, kf += dk) {
                    const int32_t k = (int32_t)kf;
                    cov[q] = (uint16_t)(0xFF00 | (flat ? (int)(kf >> 12) : (k < 0 ? 0 : (k >> 12 > 255 ? 255 : k >> 12))));
                    owner[q] = (uint16_t)ti;
                }
                if (dressed) for (int q = x; q < e; q++) { under[q] = (uint16_t)o; mix[q] = tm; }
            } else if (side < 0) {
                /* behind: dressed, it may be the surface under the owner */
                if (dressed)
                    for (int q = x; q < e; q++)
                        if (!((twice[q >> 5] >> (q & 31)) & 1) || depth_at(ti, cy, q) > depth_at(under[q], cy, q)) under[q] = (uint16_t)ti;
                bits_set(twice, x, e - 1);
            } else {
                for (int q = x; q < e; q++, kf += dk) {
                    const uint32_t bit = 1u << (q & 31);
                    const bool third = (twice[q >> 5] & bit) != 0;
                    twice[q >> 5] |= bit;
                    if (depth_at(ti, cy, q) <= depth_at(o, cy, q)) {
                        if (dressed && (!third || depth_at(ti, cy, q) > depth_at(under[q], cy, q))) under[q] = (uint16_t)ti;
                        continue;
                    }
                    const int32_t k = (int32_t)kf;
                    cov[q] = (uint16_t)(0xFF00 | (flat ? (int)(kf >> 12) : (k < 0 ? 0 : (k >> 12 > 255 ? 255 : k >> 12))));
                    owner[q] = (uint16_t)ti;
                    if (dressed) { under[q] = (uint16_t)o; mix[q] = tm; }
                }
            }
            x = e;
        }
    }
    PROF_T(tr);
    if (dressed && lo <= hi) dressed_crossings(cy, lo, hi, cov, owner, under, twice, mix);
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
        uint8_t inner = deep ? D.inner[i] : EDGE_OUTLINE; /* not asked yet (EDGE_UNKNOWN): by the first pixel that needs it */
        const int me = dressed ? B.rim_mat[i] : 0;
        for (int px = p0; px <= p1; px++) {
            const float qx = (float)px + 0.5f - ax;
            float s = (qx * ex + qy * ey) * il2;
            s = s < 0 ? 0 : (s > 1 ? 1 : s);
            const float rx = qx - s * ex, ry = qy - s * ey, d2 = rx * rx + ry * ry;
            if (d2 >= 0.25f) continue;
            const int v = cov[px], old = (v >> 8) & 127;
            if (dressed && (v & 0x8000)
                && dressed_edge(r, me, ka, kb, s, d2, ex * qy - ey * qx, il2, cy, px, cov, owner, under, twice, mix)) continue;
            if (v & 0x8000) {
                if (deep) {
                    /* the edge's own triangle lies where ex qy - ey qx < 0 (it faces the viewer:
                     * clockwise on the y-down screen); a covered pixel on the other side, one two
                     * surfaces cover, or any by an edge with body beyond it, is not at the background
                     * (beyond it by more than 1/32 px: a centre on the edge is the edge's own) */
                    const float cr = ex * qy - ey * qx;
                    if ((cr > 0 && cr * cr * il2 > 1.0f / 1024) || ((twice[px >> 5] >> (px & 31)) & 1)) continue;
                    if (inner == EDGE_UNKNOWN) D.inner[i] = inner = edge_beyond(i);
                    if (inner == EDGE_INNER) continue;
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
                if (dressed) mix[px] = (uint16_t)(me << 8);
                if (px < lo) lo = px;
                if (px > hi) hi = px;
            }
        }
    }
    PROF_ADD(11, tr);
    *plo = lo; *phi = hi;
}
