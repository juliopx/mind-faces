/*
 * mind_face over the engine (mind_cubo): a face is the motion (mind_cubo_anim_t) and an RGBA buffer
 * the engine draws into, its square filling the buffer. With motion blur the engine draws each
 * sub-frame into a second buffer and the sub-frames are summed per channel (premultiplied, so the
 * mean is the right blend) over the rectangle they cover.
 *
 * Built only with the desktop configuration (Makefile, CMakeLists.txt): it needs MC_ALPHA.
 */
#include "mind_face.h"

#include "mc_internal.h"
#include "mind_face_internal.h"

#include <assert.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>

#if defined(__BYTE_ORDER__) && defined(__ORDER_LITTLE_ENDIAN__) && __BYTE_ORDER__ != __ORDER_LITTLE_ENDIAN__
#error "mind_face writes each pixel as one 32-bit word: little-endian machines only"
#endif
#ifndef MC_ALPHA
#error "mind_face needs the engine's alpha channel: build it with the desktop configuration (MC_ALPHA)"
#endif
typedef char mind_face_clear_fits[MIND_FACE_MAX_SIZE <= MC_DIRTY_ROWS ? 1 : -1];
typedef char mind_face_mesh_fits[MIND_FACE_MAX_MESH_SIZE <= MC_BODY_ROWS ? 1 : -1];
typedef char mind_face_blur_fits[MIND_FACE_MAX_BLUR * 255 <= 65535 ? 1 : -1]; /* the 16-bit sums */
typedef char mind_face_states_match[(int)MIND_FACE_ERROR == (int)MIND_CUBO_ERROR ? 1 : -1];
typedef char mind_face_accessories_match[MIND_FACE_ACCESSORY_COUNT == MIND_CUBO_ACCESSORY_COUNT ? 1 : -1];
typedef char mind_face_avatars_match[MIND_FACE_AVATAR_COUNT == MIND_CUBO_AVATAR_COUNT ? 1 : -1];

/* A rectangle [x0, x1) x [y0, y1); empty when x0 >= x1. */
typedef struct { int x0, y0, x1, y1; } rect_t;

static const rect_t NO_RECT = {0, 0, 0, 0};

static int rect_empty(rect_t r) { return r.x0 >= r.x1 || r.y0 >= r.y1; }

static rect_t rect_union(rect_t a, rect_t b)
{
    if (rect_empty(a)) return b;
    if (rect_empty(b)) return a;
    rect_t u = {a.x0 < b.x0 ? a.x0 : b.x0, a.y0 < b.y0 ? a.y0 : b.y0, a.x1 > b.x1 ? a.x1 : b.x1, a.y1 > b.y1 ? a.y1 : b.y1};
    return u;
}

struct mind_face {
    mind_cubo_anim_t anim;
    mind_cubo_glyph_t check;   /* to tell whether an expression can be drawn */
    int size;
    mind_cubo_target_t out;    /* the pixels the host reads */
    void *mesh_work;           /* the cube's mesh, bare (the mesh body undressed) */
    int mesh_body;             /* created with the mesh body (MIND_FACE_BODY_MESH) */
    void *avatar_work;         /* any shape's work memory (mind_face_set_avatar), from its first call, */
    size_t avatar_bytes;       /* bare, or dressed from the first head or neck accessory on */
    int shape;                 /* the shape set */
    int dressed;               /* a head or neck accessory was worn: the work memory has room for them */
    /* motion blur */
    int blur;                  /* sub-frames per advance (1: off) */
    mind_cubo_target_t sub;    /* the engine's sub-frame */
    uint16_t *sums;            /* per channel, zero outside the sub-frames' rectangle */
    rect_t sub_drawn;          /* what the sub-frame buffer holds now */
    int last_mixed;            /* the last blurred frame mixed different sub-frames */
    /* what changed */
    rect_t drawn;              /* where the output's non-transparent pixels may be */
    rect_t dirty;              /* what the last advance changed */
};

#define MIND_FACE_MAX_STEP_MS 50.0f /* the same cap the engine applies to each step */

static int face_alive; /* one face per process: the engine's state is file-scope */

#define GLYPH_OF(name, glyph, family) glyph,
#define NAME_OF(name, glyph, family) name,
static const char *const GLYPHS[] = {MF_EXPRESSIONS(GLYPH_OF)};
static const char *const NAMES[] = {MF_EXPRESSIONS(NAME_OF)};

mind_face_config mind_face_default_config(void)
{
    mind_face_config c = {512, 1, MIND_FACE_IDLE, MIND_FACE_BODY_FLAT, 0};
    return c;
}

static int config_ok(const mind_face_config *c)
{
    if (!c || c->size < 1 || c->size > MIND_FACE_MAX_SIZE) return 0;
    if (c->body != MIND_FACE_BODY_FLAT && c->body != MIND_FACE_BODY_MESH) return 0;
    if (c->body == MIND_FACE_BODY_MESH && c->size > MIND_FACE_MAX_MESH_SIZE) return 0;
    if ((int)c->state < 0 || (int)c->state >= MIND_CUBO_STATE_COUNT) return 0;
    return c->motion_blur >= 0 && c->motion_blur <= MIND_FACE_MAX_BLUR;
}

static mind_cubo_target_t target_of(void *buf, int size)
{
    mind_cubo_target_t t = {buf, size, size, size, MIND_CUBO_RGBA8888_PREMUL};
    return t;
}

mind_face *mind_face_create(const mind_face_config *config)
{
    if (!config_ok(config)) return NULL;
    if (__atomic_exchange_n(&face_alive, 1, __ATOMIC_ACQ_REL)) return NULL;
    mind_face *f = calloc(1, sizeof *f);
    void *pixels = f ? calloc((size_t)config->size * (size_t)config->size, 4) : NULL;
    if (!pixels) {
        free(f);
        __atomic_store_n(&face_alive, 0, __ATOMIC_RELEASE);
        return NULL;
    }
    f->size = config->size;
    f->out = target_of(pixels, f->size);
    f->blur = 1;
    /* a host texture starts undefined: the first frame reports the whole square, so an app that uploads
     * only the dirty rectangle also writes the transparent pixels around the face */
    f->drawn = (rect_t){0, 0, f->size, f->size};
    f->mesh_body = config->body == MIND_FACE_BODY_MESH;
    if (f->mesh_body) {
        /* bare: a head or neck accessory grows it (dress) */
        const mind_cubo_mesh_t *mesh = mind_cubo_mesh_cube();
        const size_t need = mind_cubo_mesh_work_size(mesh);
        f->mesh_work = malloc(need);
        if (f->mesh_work) mind_cubo_set_mesh(mesh, f->mesh_work, need);
    } else {
        mind_cubo_set_mesh(NULL, NULL, 0); /* also forgets every cached frame */
    }
    if ((config->body == MIND_FACE_BODY_MESH && !f->mesh_work) || !mind_face_set_motion_blur(f, config->motion_blur)) {
        mind_face_destroy(f);
        return NULL;
    }
    mind_cubo_anim_init(&f->anim, (mind_cubo_state_t)config->state, config->seed);
    return f;
}

void mind_face_destroy(mind_face *f)
{
    if (!f) return;
    if (f->mesh_work || f->avatar_work) mind_cubo_set_avatar(NULL, 0, NULL, 0); /* the flat cube: no work memory */
    mind_cubo_invalidate(); /* the engine remembers buffers by address */
    free(f->mesh_work);
    free(f->avatar_work);
    free(f->out.buf);
    free(f->sub.buf);
    free(f->sums);
    free(f);
    __atomic_store_n(&face_alive, 0, __ATOMIC_RELEASE);
}

void mind_face_set_state(mind_face *f, mind_face_state state)
{
    if (f && (int)state >= 0 && (int)state < MIND_CUBO_STATE_COUNT) mind_cubo_anim_set_state(&f->anim, (mind_cubo_state_t)state);
}

int mind_face_set_expression(mind_face *f, const char *utf8)
{
    if (!f || !utf8 || strlen(utf8) >= MIND_CUBO_GLYPH_BYTES || !mind_cubo_glyph_set(&f->check, utf8)) return 0;
    mind_cubo_anim_set_glyph(&f->anim, utf8);
    return 1;
}

int mind_face_expression_count(void) { return (int)(sizeof GLYPHS / sizeof GLYPHS[0]); }

const char *mind_face_expression(int index, const char **name)
{
    if (index < 0 || index >= mind_face_expression_count()) return NULL;
    if (name) *name = NAMES[index];
    return GLYPHS[index];
}

void mind_face_say(mind_face *f, const char *word, const char *full_text)
{
    if (f) mind_cubo_anim_say(&f->anim, word, full_text);
}

void mind_face_word(mind_face *f, const char *word, const char *full_text)
{
    if (f) mind_cubo_anim_word(&f->anim, word, full_text);
}

void mind_face_set_level(mind_face *f, float level)
{
    /* a non-finite level (NaN, ±inf) counts as 0: NaN would leave the mouth at NaN until the reset */
    if (f) mind_cubo_anim_set_level(&f->anim, isfinite(level) ? level : 0.0f);
}

void mind_face_babble(mind_face *f, int on)
{
    if (f) mind_cubo_anim_babble(&f->anim, on != 0);
}

void mind_face_look_at(mind_face *f, float nx, float ny)
{
    if (f) mind_cubo_anim_look_at(&f->anim, nx, ny);
}

void mind_face_blink(mind_face *f)
{
    if (f) mind_cubo_anim_blink(&f->anim);
}

void mind_face_set_spin(mind_face *f, int on)
{
    if (f) mind_cubo_anim_set_spin(&f->anim, on != 0);
}

/* The shape's work memory: the cube's own (bare, the mesh body) or the avatars' buffer, grown to
 * `need` (a new one given to the engine before the old is freed). */
static int set_shape_work(mind_face *f, mind_cubo_anim_t *anim, int shape)
{
    if (shape == 0 && !f->mesh_body) return mind_cubo_set_avatar(anim, 0, NULL, 0); /* the flat cube: never dressed */
    if (shape == 0 && !f->dressed) return mind_cubo_set_avatar(anim, 0, f->mesh_work, mind_cubo_mesh_work_size(mind_cubo_mesh_cube()));
    const size_t need = f->dressed ? mind_cubo_avatar_work_size() : mind_cubo_avatar_work_size_bare();
    if (f->avatar_bytes < need) {
        void *work = malloc(need);
        if (!work) return 0;
        if (!mind_cubo_set_avatar(anim, shape, work, need)) { free(work); return 0; }
        free(f->avatar_work);
        f->avatar_work = work;
        f->avatar_bytes = need;
        return 1;
    }
    return mind_cubo_set_avatar(anim, shape, f->avatar_work, f->avatar_bytes);
}

size_t mind_face_work_bytes(const mind_face *f)
{
    if (!f) return 0;
    if (f->shape == 0 && !f->mesh_body) return 0;
    return f->shape == 0 && !f->dressed ? mind_cubo_mesh_work_size(mind_cubo_mesh_cube()) : f->avatar_bytes;
}

int mind_face_set_accessory(mind_face *f, int slot, int index, uint32_t rgb)
{
    if (!f) return 0;
    const int body = (slot == MIND_CUBO_SLOT_HEAD || slot == MIND_CUBO_SLOT_NECK) && index >= 0 && index < MIND_CUBO_ACCESSORY_COUNT
                     && mind_cubo_accessory_slot(index) == slot;
    if (body && !f->dressed) {
        /* the first body accessory: the work memory grows to hold them (with a mesh drawn now, the same
         * shape set again, the renderer's alone: the motion keeps its turn; the flat cube, from the
         * next shape on) */
        f->dressed = 1;
        if ((f->mesh_body || f->shape != 0) && !set_shape_work(f, NULL, f->shape)) { f->dressed = 0; return 0; }
    }
    return mind_cubo_anim_set_accessory(&f->anim, slot, index, rgb);
}

void mind_face_set_accessory_tint(mind_face *f, int on)
{
    if (f) mind_cubo_anim_set_accessory_tint(&f->anim, on != 0);
}

int mind_face_set_avatar(mind_face *f, int shape)
{
    if (!f) return 0;
    if (shape < 0 || shape >= MIND_CUBO_AVATAR_COUNT) shape = 0; /* as the engine: a newer server's shape is the cube */
    /* the cube as created: flat, or the hand-built mesh (in its own work memory bare, in the avatars'
     * dressed); any other shape in the avatars' work memory */
    if (shape != 0 && f->size > MIND_FACE_MAX_MESH_SIZE) return 0;
    if (!set_shape_work(f, &f->anim, shape)) return 0;
    f->shape = shape;
    return 1;
}

void mind_face_set_palette(mind_face *f, const uint32_t body[6], const uint32_t accent[6])
{
    if (f) mind_cubo_anim_set_palette(&f->anim, body, accent);
}

int mind_face_set_motion_blur(mind_face *f, int samples)
{
    if (!f || samples < 0 || samples > MIND_FACE_MAX_BLUR) return 0;
    if (samples < 1) samples = 1;
    if (samples != f->blur) {
        /* the output was last written by the other path: the engine's record of what it holds is
         * stale, so the next frame clears the whole square, and it counts as a change */
        mind_cubo_invalidate();
        f->last_mixed = 1;
    }
    if (samples == 1) {
        f->blur = 1;
        return 1;
    }
    if (!f->sums) {
        const size_t px = (size_t)f->size * (size_t)f->size;
        void *sub = calloc(px, 4);
        uint16_t *sums = calloc(px * 4, sizeof *sums);
        if (!sub || !sums) { free(sub); free(sums); return 0; }
        f->sub = target_of(sub, f->size);
        f->sums = sums;
        f->sub_drawn = NO_RECT;
    }
    f->blur = samples;
    return 1;
}

/* What the frame the engine just drew covers in a buffer (the rest of it is transparent). */
static rect_t engine_bounds(const mind_cubo_target_t *t)
{
    rect_t r;
    return mind_cubo_bounds(t, &r.x0, &r.y0, &r.x1, &r.y1) ? r : NO_RECT;
}

static bool draw(const mind_face *f, const mind_cubo_target_t *t)
{
    return mind_cubo_render(mind_cubo_anim_scene(&f->anim), mind_cubo_anim_glyph(&f->anim), t, f->size, f->size / 2,
                            f->size / 2);
}

static int advance_sharp(mind_face *f, float dt_ms)
{
    mind_cubo_anim_tick(&f->anim, dt_ms);
    if (!draw(f, &f->out)) return 0;
    const rect_t now = engine_bounds(&f->out);
    f->dirty = rect_union(now, f->drawn); /* the engine also cleared where the last frame was */
    f->drawn = now;
    return 1;
}

static void add_sub_frame(mind_face *f, rect_t r)
{
    const uint8_t *src = f->sub.buf;
    for (int y = r.y0; y < r.y1; y++) {
        const size_t o = ((size_t)y * (size_t)f->size + (size_t)r.x0) * 4, n = (size_t)(r.x1 - r.x0) * 4;
        uint16_t *restrict s = f->sums + o;
        const uint8_t *restrict p = src + o;
        for (size_t i = 0; i < n; i++) s[i] = (uint16_t)(s[i] + p[i]);
    }
}

/* The output over `r`: the sums' rounded mean (zero where no sub-frame drew), the sums cleared. The
 * division by n is a multiplication: with m = ceil(2^20 / n), (x m) >> 20 = x / n for every
 * x <= 255 n + n / 2 (the error, x (m n - 2^20) / 2^20 < x n / 2^20 <= 1/256 of a step, stays under
 * the 1/n gap to the next integer); it vectorises, a division does not. */
static void resolve(mind_face *f, rect_t r)
{
    const uint32_t n = (uint32_t)f->blur, half = n / 2, mul = ((1u << 20) + n - 1) / n;
    uint8_t *dst = f->out.buf;
    for (int y = r.y0; y < r.y1; y++) {
        const size_t o = ((size_t)y * (size_t)f->size + (size_t)r.x0) * 4, len = (size_t)(r.x1 - r.x0) * 4;
        uint16_t *restrict s = f->sums + o;
        uint8_t *restrict d = dst + o;
        for (size_t i = 0; i < len; i++) {
            d[i] = (uint8_t)(((uint32_t)s[i] + half) * mul >> 20);
            s[i] = 0;
        }
    }
}

static int advance_blurred(mind_face *f, float dt_ms)
{
    const float step = dt_ms / (float)f->blur;
    rect_t covered = NO_RECT;
    int any = 0, mixed = 0;
    for (int i = 0; i < f->blur; i++) {
        mind_cubo_anim_tick(&f->anim, step);
        if (draw(f, &f->sub)) {
            f->sub_drawn = engine_bounds(&f->sub);
            any = 1;
            mixed |= i > 0;
        }
        add_sub_frame(f, f->sub_drawn);
        covered = rect_union(covered, f->sub_drawn);
    }
    /* unchanged only when every sub-frame is the last frame's, and that one was not a mix */
    if (!any && !f->last_mixed) {
        resolve(f, covered); /* clears the sums; writes the very bytes already there */
        f->dirty = NO_RECT;
        return 0;
    }
    f->last_mixed = mixed;
    f->dirty = rect_union(covered, f->drawn);
    resolve(f, f->dirty);
    f->drawn = covered;
    return 1;
}

int mind_face_advance(mind_face *f, float dt_ms)
{
    if (!f) return 0;
    assert(mind_cubo_avatar_agrees(&f->anim)); /* one entry point sets both (mind_face_set_avatar) */
    f->dirty = NO_RECT;
    /* as on the web: one advance never moves more than 50 ms, also when split into blur sub-steps */
    if (dt_ms > MIND_FACE_MAX_STEP_MS) dt_ms = MIND_FACE_MAX_STEP_MS;
    return f->blur > 1 ? advance_blurred(f, dt_ms) : advance_sharp(f, dt_ms);
}

const uint8_t *mind_face_pixels(const mind_face *f) { return f ? f->out.buf : NULL; }
int mind_face_width(const mind_face *f) { return f ? f->size : 0; }
int mind_face_height(const mind_face *f) { return f ? f->size : 0; }
size_t mind_face_row_bytes(const mind_face *f) { return f ? (size_t)f->size * 4 : 0; }

int mind_face_dirty_rect(const mind_face *f, int *x, int *y, int *width, int *height)
{
    if (!f || rect_empty(f->dirty)) return 0;
    if (x) *x = f->dirty.x0;
    if (y) *y = f->dirty.y0;
    if (width) *width = f->dirty.x1 - f->dirty.x0;
    if (height) *height = f->dirty.y1 - f->dirty.y0;
    return 1;
}

const mind_cubo_anim_t *mind_face_anim(const mind_face *f) { return f ? &f->anim : NULL; }
