/* Internal declarations shared by the mind_cubo sources. Not part of the public API. */
#ifndef MC_INTERNAL_H
#define MC_INTERNAL_H

#include "mind_cubo.h"
#include "mc_mesh_accessories.h"

#include <math.h>

/* The per-pixel code, kept out of the S3's 16 KB flash instruction cache: in IRAM under ESP-IDF,
 * plain elsewhere. */
#if defined(ESP_PLATFORM) && !defined(MC_HOT)
#include "esp_attr.h"
#define MC_HOT IRAM_ATTR
#endif
#ifndef MC_HOT
#define MC_HOT
#endif

/* Scratch only the preparation uses: in PSRAM under ESP-IDF (when its .bss may go there), plain
 * elsewhere (a host build may name a section, to measure it apart). */
#if defined(ESP_PLATFORM) && !defined(MC_COLD)
#include "esp_attr.h"
#define MC_COLD EXT_RAM_BSS_ATTR
#elif !defined(MC_COLD)
#define MC_COLD
#endif

/* Cycle profile (MC_PROFILE, single-core runs): the caller supplies the clock (the S3's CCOUNT). Slots:
 * 0 prepare, 1 rows, 2 shape coverage (and the spans' row masks), 3 interior runs, 4 hull band (a mesh
 * body's rows), 5 black, 6 the feature pixels' compositing, packing and writing, 7 the pixel loop's
 * bookkeeping (shade runs, feature boxes); a mesh body's preparation (inside 0): 8 its vertices, 9 its
 * triangles and band lists, 10 its silhouette; and inside 4, 11 the silhouette's pixels. */
#define MC_PROF_SLOTS 12
#ifdef MC_PROFILE
#if defined(__XTENSA__)
static inline uint32_t mc_prof_clock(void) { uint32_t c; __asm__ volatile("rsr %0, ccount" : "=r"(c)); return c; }
#else
uint32_t mc_prof_clock(void);
#endif
extern uint32_t mc_prof[MC_PROF_SLOTS];
#define PROF_T(v) uint32_t v = mc_prof_clock()
#define PROF_ADD(slot, v) (mc_prof[slot] += mc_prof_clock() - (v))
#else
#define PROF_T(v) ((void)0)
#define PROF_ADD(slot, v) ((void)0)
#endif

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

#define MC_PI 3.14159265358979f
#define MC_DEG (MC_PI / 180.0f)

/* ── Constants: mind_faces.h ───────────────────────────────────────────────────────────────
 * The face's numbers come from mind_faces.h, the header the mind-faces library generates
 * (ts/c/mind_faces.h; regenerated and copied by host/sync_faces.sh, never edited by hand).
 * Here they only get the engine's names. A value the watch derives from others is still derived,
 * from the MF_ entries, when the header's literal (computed in double) differs by 1 ulp from the
 * watch's float computation: that way the watch draws exactly what it drew before. */
#include "mind_faces.h"

#define MC_CUBE_HALF MF_CUBE_HALF
#define MC_CORNER_RADIUS MF_CUBE_CORNER_RADIUS
#define MC_FACE_WIDTH MF_FACE_WIDTH
#define MC_FACE_DEPTH MF_FACE_DEPTH
#define MC_MAX_LIGHT MF_MAX_LIGHT
#define MC_MAX_SHADE MF_MAX_SHADE
#define MC_SHADING_THRESHOLD MF_SHADING_THRESHOLD
#define MC_FEATURE_ALPHA MF_FEATURE_ALPHA

/* MF: one design em is 48*288/346 face units; x0.693 in box units. MC_BOX_UNITS_PER_MF_EM and
 * MC_CUBE_PERSPECTIVE are derived in float (the header's MF_ values are 1 ulp lower). */
#define MC_EYE_UNITS_PER_MF_EM MF_EYE_UNITS_PER_MF_EM
#define MC_BOX_UNITS_PER_MF_EM (MC_EYE_UNITS_PER_MF_EM * (MC_FACE_WIDTH / 100.0f))
#define MC_MF_PERSPECTIVE_EM MF_PERSPECTIVE_EM
#define MC_CUBE_PERSPECTIVE (MC_MF_PERSPECTIVE_EM * MC_BOX_UNITS_PER_MF_EM)

/* The face while the cube spins (cubeRig.ts FACE_SPIN_*). */
#define MC_FACE_SPIN_DROP MF_FACE_SPIN_DROP
#define MC_FACE_SPIN_ROLL_DEG MF_FACE_SPIN_ROLL_DEG
#define MC_FACE_SPIN_YAW_DEG MF_FACE_SPIN_YAW_DEG
/* The spin axis's drift is sin(t / 1900) and cos(t / 2700): its clocks wrap at these (ms). */
#define MC_SPIN_DRIFT_X_WRAP (2 * MC_PI * MF_SPIN_DRIFT_X_MS)
#define MC_SPIN_DRIFT_Z_WRAP (2 * MC_PI * MF_SPIN_DRIFT_Z_MS)

/* FACE_LAYOUT */
#define MC_EYE_X MF_FACE_EYE_X
#define MC_EYE_Y MF_FACE_EYE_Y
#define MC_EYE_SCALE MF_FACE_EYE_SCALE
#define MC_MOUTH_Y MF_FACE_MOUTH_Y
#define MC_MOUTH_SCALE MF_FACE_MOUTH_SCALE

/* The head (cubeRig.ts): HEAD_GAIN, HEAD_REACH, HEAD_KNEE and the reach per axis
 * ((HEAD_ENVELOPE_DEG + DRIFT_MAX_DEG) * HEAD_REACH; z without drift). x and y are derived in float
 * (MF_HEAD_LIMIT_X_DEG and _Y_DEG are 1 ulp lower); z is the header's, identical. */
#define MC_HEAD_GAIN MF_HEAD_GAIN
#define MC_HEAD_REACH MF_HEAD_REACH
#define MC_HEAD_KNEE MF_HEAD_KNEE
#define MC_HEAD_LIMIT_X ((MF_HEAD_ENVELOPE_X_DEG + MF_DRIFT_MAX_X_DEG) * MC_HEAD_REACH)
#define MC_HEAD_LIMIT_Y ((MF_HEAD_ENVELOPE_Y_DEG + MF_DRIFT_MAX_Y_DEG) * MC_HEAD_REACH)
#define MC_HEAD_LIMIT_Z MF_HEAD_LIMIT_Z_DEG

/* motionConstants.ts (em of MindFace's design: d / 288) */
#define MC_SACCADE_RANGE_X MF_SACCADE_RANGE_X_EM
#define MC_SACCADE_RANGE_Y MF_SACCADE_RANGE_Y_EM
#define MC_BREATH_AMP_EM MF_BREATH_AMP_EM
#define MC_BREATH_HARMONIC_EM MF_BREATH_HARMONIC_EM
#define MC_BREATH_MAX_EM MF_BREATH_MAX_EM
#define MC_EYE_DIV_OUT MF_EYE_DIVERGENCE_OUT
#define MC_EYE_DIV_IN MF_EYE_DIVERGENCE_IN
#define MC_BLINK_CLOSED_SCALE MF_BLINK_CLOSED_SCALE
#define MC_MOUTH_MAX_OPEN MF_MOUTH_MAX_OPEN
#define MC_MOUTH_LABIAL MF_MOUTH_OPEN_LABIAL

/* cubeMouth.ts */
#define MC_MOUTH_OPEN_DEPTH MF_MOUTH_OPEN_DEPTH
#define MC_MOUTH_PRESS_NARROW MF_MOUTH_PRESS_NARROW
#define MC_MOUTH_PRESS_FLAT MF_MOUTH_PRESS_FLAT
#define MC_MOUTH_OVAL_WIDEN MF_MOUTH_OVAL_WIDEN
#define MC_MOUTH_SAMPLES MF_MOUTH_SAMPLES_PER_SEGMENT

/* The engine's state enum (mind_cubo.h) follows the order of MF_CUBE_STATES: each state's palette
 * and face are built from their tables row by row. Checked at compile time (C99: an array of
 * negative size if they differ). */
#define MC_MF_STATE_INDEX(state) MC_MF_STATE_##state,
enum { MF_CUBE_STATES(MC_MF_STATE_INDEX) MC_MF_STATE_COUNT };
#undef MC_MF_STATE_INDEX
#define MC_MF_STATE_CHECK(state) typedef char mc_state_order_##state[MC_MF_STATE_##state == (int)MIND_CUBO_##state ? 1 : -1];
MF_CUBE_STATES(MC_MF_STATE_CHECK)
#undef MC_MF_STATE_CHECK
typedef char mc_state_count[(int)MC_MF_STATE_COUNT == (int)MIND_CUBO_STATE_COUNT && MF_CUBE_STATE_COUNT == (int)MIND_CUBO_STATE_COUNT ? 1 : -1];

/* Mouth kinds (mind_cubo_shape_t.mouth_kind). */
enum { MC_MOUTH_STATIC = 0, MC_MOUTH_LINE, MC_MOUTH_STRETCH, MC_MOUTH_ELLIPSE };
enum { MC_SHAPE_PATH = 0, MC_SHAPE_ELLIPSE = 1 };

/* ── Division-free reciprocal and square roots ────────────────────────────────────────────
 * The S3's compiler turns a float division into a software call (__divsf3) and sqrtf into a
 * library call; these are a bit-trick estimate refined by Newton steps (3 for the reciprocal: the
 * relative error 0.125 -> 6e-8; 2 for 1/sqrt: 1.8e-3 -> 1e-7), the same code on the host and the
 * S3, so both draw the same pixels. Domain: x > 0 (mc_rsqrt(0) is large and finite, mc_sqrt(0)
 * is 0); mc_rcp keeps the sign. */
static inline float mc_rcp(float x)
{
    union { float f; uint32_t i; } u;
    float a = x < 0 ? -x : x;
    u.f = a;
    u.i = 0x7EF311C7u - u.i;
    float y = u.f;
    y = y * (2.0f - a * y);
    y = y * (2.0f - a * y);
    y = y * (2.0f - a * y);
    return x < 0 ? -y : y;
}

static inline float mc_rsqrt(float x)
{
    union { float f; uint32_t i; } u;
    u.f = x;
    u.i = 0x5F375A86u - (u.i >> 1);
    float y = u.f, h = 0.5f * x;
    y = y * (1.5f - h * y * y);
    y = y * (1.5f - h * y * y);
    return y;
}

static inline float mc_sqrt(float x) { return x > 0 ? x * mc_rsqrt(x) : 0.0f; }

/* ── Shared helpers ───────────────────────────────────────────────────────────────────────── */

void mc_mat_apply(const float m[3][3], const float v[3], float out[3]);
void mc_head_matrix(float rx, float ry, float rz, float out[3][3]);
float mc_soft_limit(float x, float limit, float knee);
void mc_drawn_head(const float pose[3], float amplitude, float out[3]);
float mc_clamp01(float v);
/** drawTurnVariation from its nine draws: a hop's wobble from MF_HOP_WOBBLE_*, a turn's from
 *  MF_TURN_WOBBLE_* (mind_cubo_turn_variation is the turn's). */
void mc_turn_variation(const float u[MIND_CUBO_TURN_DRAWS], bool hop, mind_cubo_turn_variation_t *v);
/** sphereDirection: the unit vector (sqrt(1 - z^2) cos phi, sqrt(1 - z^2) sin phi, z), z = 2u - 1,
 *  phi = 2 pi v: uniform on the sphere for uniform u, v. */
void mc_sphere_direction(float u, float v, float out[3]);
/** A spin's swell and a hop's squash at progress p, as height scales minus 1 (0 at both ends and
 *  outside), and a hop's motion. */
float mc_spin_turn_bulge(float p);
float mc_hop_squash(float p);
float mc_hop_motion(float p);

/** The avatar shapes (mc_avatar.c, MF_AVATAR_SHAPES in flash): the rest pose, the turn set and the
 *  face layout of a row. */
typedef struct {
    float rest[3][3];
    float axes[MF_AVATAR_MAX_SPIN_AXES][3]; /* spin axes (unit; `naxes` of them): WORLD axes, the turn on the
                                             * left of the orientation, R(axis) · rest; a roll's axes are
                                             * the body's own, on the right */
    uint8_t rolls, naxes;                   /* rolls: a quarter or half turn about its own axes */
    float face_s, face_y, face_d;           /* the face plane: scale, drop and depth (box units) */
} mc_avatar_shape_t;
/** The motion's half of mind_cubo_set_avatar (mc_anim.c): its rest pose and turn set. The tests
 *  that replay the motion alone call it directly. */
struct mind_cubo_anim;
void mc_anim_set_avatar(struct mind_cubo_anim *anim, int shape);
/** mind_cubo_set_mesh's: which shape that mesh is (the cube's, or MIND_CUBO_AVATAR_CUSTOM). */
void mc_avatar_mesh_set(const mind_cubo_mesh_t *mesh);
/* The drawn shape's framing (core/avatarFraming.ts avatarView): the whole view's zoom about the box's
 * centre and its drop (box units, down), bare or with the head accessory of this index worn (-1: none),
 * over the neck accessory of that index (-1: none). */
void mc_avatar_view(int head_accessory, int neck_accessory, float *zoom, float *drop);
/** A row (an unknown index: the cube's). */
const mc_avatar_shape_t *mc_avatar_shape(int shape);
/** A shape's rest pose: the cube's is mind_cubo_rest_matrix's, to the bit. */
void mc_avatar_rest(int shape, float m[3][3]);

/** The thinking spin at a phase of its turn ([0, 1); the identity at 0), its axis drifted by tx and tz
 *  ms of spin (mind_cubo_spin_turn with its clocks apart, so the motion can wrap them), and its
 *  stretch (height scale minus 1). */
void mc_spin_matrix(float phase, float tx, float tz, float m[3][3]);
float mc_spin_stretch(float phase);

/** The body of one frame of the motion (cubeRoll.ts CubeRoll.step and CubeSpin.step, as cubeView.ts
 *  composes them): what mind_cubo_anim_tick puts in the scene from the roll and the spin. The motion's
 *  clock must already be advanced by dt. Draws from the anim's seed only when a turn starts. The host
 *  tests replay the library's parity table with it. */
typedef struct {
    float orient[3][3], stretch_m1, face_turn[4], face_spin[3], motion, colour[3], face_opacity;
    float ride[3][3];   /* what the body accessories ride before the head: the spin · the turn's ride */
    float hat_m1;       /* the head accessory's own height scale minus 1 (accessoryMotion.ts hatStretch:
                         * the turn's HAT_LAG earlier, its change x HAT_LAG_GAIN, times the spin's) */
    float track_at;     /* a roll's place on its track (0 <= at < MC_ACC_TRACK_STEPS) */
    int8_t track;       /* the track (an axis of the rest frame), -1 none */
    bool woke;
} mc_body_t;
void mc_anim_body(mind_cubo_anim_t *anim, float dt, mc_body_t *out);

/** A part's path, SVG `d`, parsed into absolute M L Q C Z segments appended to the part's pool.
 *  Returns false on a syntax error or a full pool (what was parsed stays). */
bool mc_path_parse(mind_cubo_part_t *part, const char *d);

/** A flattened outline: points, with subpath boundaries. */
#define MC_FLAT_MAX_PTS 512
#define MC_FLAT_MAX_SUB 32
typedef struct {
    int npts;
    float x[MC_FLAT_MAX_PTS], y[MC_FLAT_MAX_PTS];
    int nsub;
    int sub_start[MC_FLAT_MAX_SUB];
    int sub_len[MC_FLAT_MAX_SUB];
    bool sub_closed[MC_FLAT_MAX_SUB];
} mc_flat_t;

/** Flattens segments within `tol` (segment units). Appends to `out`. */
void mc_flatten(const mind_cubo_seg_t *segs, int nseg, float tol, mc_flat_t *out);
/** Samples segments as the web's `sampleSegments`: the M point, then `per` steps per segment. */
int mc_sample_segments(const mind_cubo_seg_t *segs, int nseg, int per, float *xs, float *ys, int cap);

/** The mouth at an aperture: writes the morphed shapes into `out` (same order). */
void mc_mouth_frame(const mind_cubo_part_t *mouth, float open, float press, mind_cubo_part_t *out);

/* ── The body as a 3D mesh (mc_mesh.c) ────────────────────────────────────────────────────── */

#define MC_BODY_ROWS 640 /* the largest box a mesh body is drawn in */
/** Prepares the mesh for a frame: turned by `m`, `k` px per box unit, its centre at (ox, oy) px
 *  from the box's corner, clipped to the columns [x0, x1) and rows [y0, y1) of the box. False: no
 *  mesh, or the box is too large (the caller then draws the cube as before). */
/* The body's colours, in the mesh's work memory (PSRAM on the watch: nothing in internal RAM, and
 * nothing at all without a mesh): per fresnel, the 8-bit colour (the edge pixels' tone), the colour
 * in the target's format and, for the 16-bit targets, one per place in a 4 x 4 dither tile at
 * [((y & 3) << 10) | ((x & 3) << 8) | fresnel]. NULL without a mesh. */
#define MC_BODY_SHADES (16 * 256)
typedef struct {
    uint16_t shades[MC_BODY_SHADES];
    uint32_t px[256];
    uint8_t rgb[256][3];
} mc_body_colours_t;
mc_body_colours_t *mc_body_colours(void);
/* The 16-bit targets' ordered 4 x 4 dither, one rule for the body's colours and the accessories': a
 * tone in 8.4 fixed point (c16, 0..4080) mixes the two RGB565 levels nearest it. mc_dither_565 keeps
 * its lower level and, per channel, how far it is to the next in 32nds; mc_dither_px is the pixel at a
 * place of the tile, a channel one level up where that fraction and the place's threshold (odd, 1..31
 * 32nds: mc_dither_th) reach a whole. The same as (c16 249 + th 1024) >> 15 for red and blue and
 * (c16 253 + th 512) >> 14 for green (host test), no carry past a channel's top. */
static inline int mc_dither_th(int x, int y)
{
    static const uint8_t BAYER[16] = {0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5};
    return 2 * BAYER[((y & 3) << 2) | (x & 3)] + 1;
}
static inline uint32_t mc_dither_565(const int c16[3])
{
    const uint32_t r = (uint32_t)c16[0] * 249, g = (uint32_t)c16[1] * 253, b = (uint32_t)c16[2] * 249;
    return ((r >> 15) << 11) | ((g >> 14) << 5) | (b >> 15) | (((r >> 10) & 31) << 16) | (((g >> 9) & 31) << 21)
        | (((b >> 10) & 31) << 26);
}
static inline uint16_t mc_dither_px(uint32_t e, int th, bool swapped)
{
    const uint32_t t = (uint32_t)th;
    const uint16_t o = (uint16_t)((e & 0xFFFF) + (((((e >> 16) & 31) + t) >> 5) << 11) + (((((e >> 21) & 31) + t) >> 5) << 5)
                                  + ((((e >> 26) & 31) + t) >> 5));
    return swapped ? (uint16_t)((o >> 8) | (o << 8)) : o;
}
/* The body accessories' tones (mc_render.c): per material (1-3 the head accessory's main, dark and
 * accent, 4-6 the neck's) and fresnel, the whole pixel in the target's format, at
 * [(material - 1) * 256 + fresnel] (an RGB565 target's an mc_dither_565 entry); in the dressed work
 * memory, NULL without it. */
#define MC_ACC_TONES (6 * 256)
uint32_t *mc_body_acc_tones(void);
/* A material's tone at a fresnel by the body's rule, 8.4 fixed point: the body's table builds it for
 * the body's colour, the accessories' for theirs. For the host test. */
void mc_render_tone16(const uint8_t rgb[3], float km, int fresnel, int body_c16[3], int acc_c16[3]);
/** A row of cells for `mc_body_row`, one per column of the largest box, from the mesh's work memory:
 *  one for each of the MC_BODY_TASKS tasks that may draw rows at once (the watch's two cores). NULL
 *  when all are taken; give it back with `mc_body_cells_give`. */
#define MC_BODY_TASKS 2
uint16_t *mc_body_cells_take(void);
void mc_body_cells_give(uint16_t *cells);
/** Whether the last prepared frame listed its triangles per band (false: the lists did not fit and
 *  every row looked at every triangle; the host tests require true). */
bool mc_body_banded(void);
/* sx, sy: the body's stretch on screen (the positions' x and y scaled about the centre; the normals
 * keep m's rotation). */
bool mc_body_prepare(const float m[3][3], float sx, float sy, float k, float ox, float oy, int box, int x0, int y0, int x1, int y1);
/** mind_cubo_set_mesh for a body that may hide parts of itself (`self_hiding`): each row keeps a depth
 *  per pixel, and the outline's antialiasing applies only where the body meets the background. The
 *  work memory then also holds a depth per vertex, a depth plane per triangle and a row of depths per
 *  task (mc_body_work_size). */
bool mc_body_set_mesh(const mind_cubo_mesh_t *mesh, bool self_hiding, void *work, size_t work_bytes);
size_t mc_body_work_size(const mind_cubo_mesh_t *mesh, bool self_hiding);
/** The work memory a mesh needs to wear the body accessories too (any head and neck accessory of this
 *  build's level of detail): mc_body_set_mesh given that much can dress it (mc_body_dress). */
size_t mc_body_dressed_work_size(const mind_cubo_mesh_t *mesh);
bool mc_body_can_dress(void);
/** This build's body accessories (the level of detail of MC_AVATAR_LEVEL, mc_avatar.c), in
 *  BODY_ACCESSORIES order. */
const mc_acc_body_t *mc_acc_bodies(void);
/** The body accessories of the next frame (before mc_body_prepare): `head` and `neck` (rows of
 *  mc_acc_bodies, NULL none) on avatar `shape`, riding `frame` (the head times the dress's ride), a
 *  roll's `track` (-1 none) and phase, the body's stretch `height` (the frame's, put on screen by
 *  mc_body_prepare), the head accessory's own `hat` (its lagging stretch, a height scale) and the
 *  head accessory's `sway` (x, z: each part bends with it). False: none is drawn (no mesh, or its work
 *  memory has no room for them). */
bool mc_body_dress(const mc_acc_body_t *head, const mc_acc_body_t *neck, int shape, const float frame[3][3], int track, float at,
                   float height, float hat, const float sway[2]);
/** This build's body accessory for an index of AVATAR_ACCESSORIES, NULL for one that is not. */
const mc_acc_body_t *mc_acc_body_of(int accessory);
/** Whether the frame prepared last wears any. */
bool mc_body_dressed(void);
/** Which it wears: bit 0 the head accessory, bit 1 the neck's. */
uint8_t mc_body_dressed_pieces(void);
/** A dressed frame's row of materials, beside a row of cells from mc_body_cells_take (NULL: not
 *  dressed, or cells of a spare task). Per pixel: bits 8-10 the material in front (0 the body; 1-3 the
 *  head accessory's main, dark, accent; 4-6 the neck's), and with bit 14 set, the cell's cover is
 *  shared with another surface instead of the black around: bits 11-13 its material and 0-7 its
 *  fresnel. */
const uint16_t *mc_body_mix(const uint16_t *cells);
/** The tests': the band list's length, and whether every array in the work memory is aligned to its
 *  type (4 bytes for the floats and ints, 2 for the 16-bit ones). */
int mc_body_band_cap(void);
/** Rows of a self-hiding body drawn without depth, by a task beyond MC_BODY_TASKS (since its mesh was
 *  set): 0 on the watch. */
uint32_t mc_body_spare_rows(void);
bool mc_body_aligned(void);
/* The fast memory (mind_cubo_set_fast_memory): the bytes of it the mesh set uses, and what the first
 * tables of a mesh dressed take (mind_cubo_fast_memory_size). */
size_t mc_body_fast_used(void);
size_t mc_body_dressed_fast_size(const mind_cubo_mesh_t *mesh);

/** The face plane's layout (mind_cubo_set_avatar): its scale (1: the cube's face, 69.3 box units
 *  across), its drop (box units, down) and its depth in front of the centre (box units; the cube's is
 *  MC_FACE_DEPTH). Read at the next prepare. */
void mc_render_face_layout(float s, float y, float d);
/** One row of the prepared body, into `cov` (one cell per column of the box; of the clipped columns,
 *  those in [x0, x1) are written and no other is to be read; the body's among them are [*lo, *hi],
 *  none when lo > hi). A column's cell is the same whatever the others asked with it. A cell: bits 0-7
 *  the fresnel (0 face-on .. 255 edge-on), bits 8-14 how much of the pixel the body covers (0..127),
 *  bit 15 the pixel's centre is in the body. Rows may be asked in any order, from several tasks at once. */
void mc_body_row(int row, uint16_t *cov, int x0, int x1, int *lo, int *hi);

/** The drawing task's next wake, in ticks: `wake` (the last) unchanged while the task is on time
 *  (now - wake < period: it sleeps until wake + period); behind, one tick from now (returns
 *  now + 1 - period). Never a whole period after a frame longer than the period (that halved the frame
 *  rate of a body a hair slower than it), never a burst to catch up, and always a tick for the idle
 *  task (its watchdog). Unsigned: across the counter's wrap. */
uint32_t mc_frame_wake(uint32_t now, uint32_t wake, uint32_t period);
/** The schedule's base when a frame ended late (now - wake >= period) and the next one starts at
 *  once: the late frame's own due time, `wake + period`, and never more than a period before now. A
 *  slow frame among quick ones (a whole body between frames of the mouth alone) is then made up for
 *  by the next ones, each starting as the last ends until they are back on time, so the rate stays
 *  the one asked; a frame far behind is followed by a period's worth of that, not by a burst. */
uint32_t mc_frame_chain(uint32_t now, uint32_t wake, uint32_t period);
/* The drawing task's: whether whole frames are too slow for the rate asked, so that a fast move is
 * worth drawing as drafts. `slow` is what it held and `*run` counts the frames in a row that say
 * otherwise (0 to start again: another avatar, other accessories, another rate). Each frame drawn
 * tells, by its kind (mc_frame_kind): `us` is all its work and `draw_us` the drawing alone, against
 * a period of `period_us`.
 * - A whole frame in time: whole frames, at once. Over a period and a quarter (a fifth of the rate
 *   lost): slow at the third in a row, since something else may make a frame or two late (a radio
 *   that starts). Between the two: what it held.
 * - A draft, while slow: it keeps measuring, since no whole frame is drawn during a move. Drawn in
 *   half a period or less, a whole frame (measured: 1.3 to 2.2 times a draft) would fit: whole
 *   frames again at the eighth such draft in a row. So a move that began in drafts because the
 *   device was busy turns sharp again once it is not; a drawing slow in itself never gets there.
 * - Any other frame (the face's rows alone) tells nothing. */
bool mc_frame_slow(bool slow, uint8_t *run, int kind, uint32_t us, uint32_t draw_us, uint32_t period_us);
/* How the frame just prepared is drawn: its whole box at its whole size, a draft of it, or only the
 * rows where the face changed. */
enum { MC_FRAME_PART, MC_FRAME_WHOLE, MC_FRAME_DRAFT };
int mc_frame_kind(void);

/** The scene without its breath's whole pixels, which it returns (`whole_px`: without any of it). */
int mc_split_breath(const mind_cubo_scene_t *scene, int box_px, bool whole_px, mind_cubo_scene_t *out);
/** Whether the target's buffer already holds this very frame (the scene as it is: its breath drawn). */
bool mc_frame_held(const mind_cubo_scene_t *scene, const mind_cubo_glyph_t *glyph,
                   const mind_cubo_target_t *target, int box_px, int cx, int cy);
/** When `from`'s buffer holds this scene's body (the frames differ only in the face) and `to`'s holds
 *  another, makes `to`'s hold what `from`'s holds: it copies the pixels where either drew and what is
 *  known of them, so the scene's frame is then a few rows of the face in `to` (mind_cubo_frame_rows)
 *  instead of a whole body. False: nothing copied (not that case, or buffers not yet drawn for the
 *  same view). */
bool mc_frame_catch_up(const mind_cubo_scene_t *scene, const mind_cubo_target_t *from, const mind_cubo_target_t *to);

/** Decodes one UTF-8 code point; returns bytes consumed (0 at the end). */
int mc_utf8_next(const char *s, uint32_t *cp);

/** A grapheme: a base character and its combining marks (the first four kept). mc_graphemes splits a
 *  UTF-8 string into up to `cap` of them and returns how many there are (more than cap included). */
typedef struct {
    uint32_t base;
    int nmarks;
    uint32_t marks[4];
} mc_grapheme_t;
int mc_graphemes(const char *s, mc_grapheme_t *out, int cap);
bool mc_grapheme_has_mark(const mc_grapheme_t *g, uint32_t m);

/* ── The body accessories' mounts (mc_accessory.c, cube/accessoryMount.ts) ──────────────────── */

/** A mount, decoded: the point (box units), the rotation (a unit quaternion w, x, y, z) and the scale
 *  across and up. */
typedef struct { float p[3], q[4], s[2]; } mc_mount_t;
/** rollTrackPhase: where a roll of the body from `base` about its own `axis` by angle · ease (q its
 *  progress) is on the body's tracks: the track `*j` (an axis of the rest frame), `*at` on it and the
 *  tip (R(base · axis, MF_ACCESSORY_ROLL_TIP · angle · sin πq)). */
void mc_acc_track_phase(const float rest[3][3], const float base[3][3], const float axis[3], float angle, float ease, float q,
                        int *j, float *at, float tip[3][3]);
/** A baked mount's integers as numbers (mountOfInts: the quaternion normalised). */
void mc_acc_mount_of(const mc_acc_mount_t *m, mc_mount_t *out);
/** blendAccessoryMounts: the point and scale straight, the rotation the shorter way (nlerp). */
void mc_acc_mount_blend(const mc_mount_t *a, const mc_mount_t *b, float t, mc_mount_t *out);
/** accessoryMountAt: a body accessory's mount on `shape` now: the rest mount, or its tracks (a body
 *  that rolls: cubo, cojín) blended at `track` (-1: none) and `at`. False: it has no mounts (the
 *  scarf, built in place). */
bool mc_acc_mount_at(const mc_acc_body_t *acc, int shape, int track, float at, mc_mount_t *out);
/** The scarf's vertex sets for `shape` now: the two sets (`*a`, `*b`) and how far between (`*t`). */
void mc_acc_sets_at(const mc_acc_body_t *acc, int shape, int track, float at, int *a, int *b, float *t);
/** A body that rolls: its index among the bodies with tracks (MC_ACC_TRACK_SHAPE_COUNT), else -1. */
int mc_acc_track_shape(int shape);
/** accessoryMatrices: S · frame · R · diag(sx, sy, sx), its normals' S⁻¹ · frame · R · diag(1/sx, 1/sy,
 *  1/sx) and the offset S · frame · p, S the stretch (height `height`, width 1/√ of it). `mount` NULL: a
 *  mesh built in place (S · frame, no offset). `own` > 0 (a mounted head accessory's own, lagging
 *  stretch): frame · R · diag(sx, sy, sx) · L and frame · R · diag(1/sx, 1/sy, 1/sx) · L⁻¹, L =
 *  diag(1/√own, own, 1/√own), the offset still S · frame · p; 0 or less, or not a number: none. */
void mc_acc_matrices(const float frame[3][3], float height, const mc_mount_t *mount, float own, float m[3][3], float n[3][3],
                     float off[3]);

/* ── The body accessories' secondary motion (mc_accessory.c, cube/accessoryMotion.ts) ───────── */

/** springStep (mc_accface.c): one step of a spring (position, velocity) towards `target`,
 *  semi-implicit Euler in MF_ACCESSORY_SPRING_SUBSTEPS half steps, dt clamped to
 *  MF_ACCESSORY_SPRING_MAX_DT; and quiet mode's landing (close and slow enough: on the target). */
float mc_spring_step(float s[2], float target, float dt, float k, float c);
float mc_spring_land(float s[2], float target, float near_x, float near_v);

/* The sway's state lives in the anim: the springs ([0] about x, [1] about z: position, velocity) and the
 * anchor's last three places (`n` of them, the newest last). */
/** swayAnchor and swayFrame: the point MF_ACCESSORY_SWAY_ANCHOR_UP up a mount's axis where `carry`
 *  (head · spin · ride) puts it, and the frame its acceleration is read in (carry · R(q)). */
void mc_acc_sway_anchor(const float carry[3][3], const mc_mount_t *mount, float anchor[3], float frame[3][3]);
/** AccessorySway.step: the anchor's acceleration (the second difference of the last three anchors,
 *  `gaps` ms apart, each at least MF_ACCESSORY_SWAY_MIN_DT: 2 ((p2 - p1)/d2 - (p1 - p0)/d1) / (d1 + d2))
 *  in `frame` drives the springs, z then x; `quiet` lands them. A frame with no time (dt not positive)
 *  records and moves nothing; an anchor that is not finite starts over. Writes the sway (x, z). */
void mc_acc_sway_step(float spring[2][2], float hist[3][3], float gaps[2], uint8_t *n, const float anchor[3],
                      const float frame[3][3], float dt, bool quiet, float out[2]);
/** AccessorySway.reset. */
void mc_acc_sway_reset(float spring[2][2], uint8_t *n);
/** partFlex: a part's bend at sway (x, z): q → a · q + b in the accessory's frame (box units). The
 *  identity for a part with no flex, or no sway. */
void mc_acc_part_flex(const float sway[2], float flex, float flex2, const float pivot[3], float a[3][3], float b[3]);
/** The same for a baked part (its flex in hundredths, its pivot × MC_ACC_POS_ONE). */
void mc_acc_baked_flex(const float sway[2], const mc_acc_part_t *part, float a[3][3], float b[3]);
/** hatLagLeft, as height scales minus 1: the lag a landed turn left (`lagged_m1`, its stretch at its
 *  lagged landing progress), `since` ms after it landed, eased out over MF_ACCESSORY_HAT_LAG × `turn_ms`. */
float mc_acc_hat_lag_left_m1(float lagged_m1, float since, float turn_ms);
/** hatStretch, as height scales minus 1: 1 + (lagged turn's) × MF_ACCESSORY_HAT_LAG_GAIN, times the spin's. */
float mc_acc_hat_stretch_m1(float lagged_m1, float spin_m1);

/* ── The face accessories (mc_accface.c, cube/accessoryFace.ts) ───────────────────────────── */

/** What a glyph does to the glasses and the moustache (faceTraits): the glasses' seven (as the dress's
 *  `glasses`), then the moustache's curl, lift and width. Neutral for a glyph that is not three
 *  graphemes. */
#define MC_FACE_TRAITS 10
void mc_face_traits(const char *glyph, float traits[MC_FACE_TRAITS]);
/** The springs (FaceAccessoryMotion): eleven positions and velocities (the traits', then the cord's), the
 *  face's turn last seen and whether there was one. At rest: neutral, the cord still. */
#define MC_ACCESSORY_SPRINGS 11
void mc_accessory_springs_reset(float spring[MC_ACCESSORY_SPRINGS][2], uint8_t *seen);
/** One frame of the springs towards `traits`: `face_y` the face plane's turn (deg, drawn), `mouth` MF's
 *  scaleY (1 at rest), `quiet` lands each spring once within MF_ACCESSORY_LAND_*. Writes the dress's
 *  glasses, moustache and sway. */
void mc_accessory_springs_step(float spring[MC_ACCESSORY_SPRINGS][2], float *last_y, uint8_t *seen,
                               const float traits[MC_FACE_TRAITS], float dt, float face_y, float mouth, bool quiet,
                               mind_cubo_dress_t *out);

/** What a shape of an accessory is painted with: its main colour, or white at MF_ACCESSORY_ALPHA_*. */
enum { MC_PAINT_MAIN = 0, MC_PAINT_LENS, MC_PAINT_GLARE, MC_PAINT_SHINE };
#define MC_ACC_PARTS 5        /* the most parts at once: a pair's three and a moustache's two halves */
#define MC_ACC_PART_SHAPES 3
typedef struct {
    mind_cubo_shape_t shape; /* a path's segments are segs[shape.seg0 ..] */
    const mind_cubo_seg_t *segs;
    uint8_t paint;           /* MC_PAINT_* */
    uint8_t slot;            /* whose main colour: MIND_CUBO_SLOT_EYES or MIND_CUBO_SLOT_FACE */
} mc_accface_shape_t;
typedef struct {
    float m[6];              /* part units -> face units, SVG's matrix(a, b, c, d, e, f) */
    int nshapes;
    mc_accface_shape_t shapes[MC_ACC_PART_SHAPES];
} mc_accface_part_t;
/** The parts of what a dress wears, in drawing order (the moustache, then the eyewear), with the eyes
 *  looking by look_l and look_r (eye units: the scene's); faceAccessoryParts. Returns how many. The
 *  frame's and the cord's segments live in this file's scratch until the next call. */
int mc_accface_parts(const mind_cubo_dress_t *dress, const float look_l[2], const float look_r[2],
                     mc_accface_part_t out[MC_ACC_PARTS]);
/** The last prepared frame's pools (mc_render.c): edges, tiles, tile index entries and shapes used, and
 *  which ran out (MC_POOL_* bits; 0: none). MC_POOL_SPANS is set while the frame's rows are drawn: a
 *  row's danger masks did not fit (MC_SPAN_POOL). */
enum { MC_POOL_EDGES = 1, MC_POOL_TILES = 2, MC_POOL_INDEX = 4, MC_POOL_PREPS = 8, MC_POOL_WIND = 16, MC_POOL_SPANS = 32 };
void mc_pool_usage(int *edges, int *tiles, int *index, int *preps);
int mc_pool_full(void);
/** The filled paths' edges by height (the winding's bands): entries used by the last prepared frame, and
 *  the pool's size (MC_WIND_POOL). */
void mc_pool_wind(int *used, int *size);
/** The pools' sizes in this build (MC_EDGE_POOL, MC_TILE_POOL, MC_TILE_INDEX_POOL, MC_MAX_PREP). */
void mc_pool_sizes(int *edges, int *tiles, int *index, int *preps);

/** Whether the dress hides the eyes but their brows (sunglasses). */
bool mc_dress_hides_eyes(const mind_cubo_dress_t *dress);
/** Whether it wears a moustache (the mouth moves down under it). */
bool mc_dress_has_moustache(const mind_cubo_dress_t *dress);

#endif
