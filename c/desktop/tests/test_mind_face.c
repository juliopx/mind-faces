/*
 * Tests of the desktop library (mind_face.h) over the engine: alpha, the image over black and over
 * another colour, premultiplication, determinism, motion blur, the dirty rectangle, the one-face
 * limit and the configuration's limits. `make test` runs it; `make leaks` runs it under leaks(1).
 */
#include "mind_face.h"
#include "mind_face_internal.h"
#include "mind_faces.h"

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int failures, checks;
#define CHECK(cond, ...)                                                    \
    do {                                                                    \
        checks++;                                                           \
        if (!(cond)) {                                                      \
            failures++;                                                     \
            printf("FAIL %s:%d: ", __FILE__, __LINE__);                     \
            printf(__VA_ARGS__);                                            \
            printf("\n");                                                   \
        }                                                                   \
    } while (0)

static uint64_t hash(const uint8_t *p, size_t n)
{
    uint64_t h = 1469598103934665603ull;
    for (size_t i = 0; i < n; i++) h = (h ^ p[i]) * 1099511628211ull;
    return h;
}

static mind_face *make(int size, uint32_t seed, mind_face_body body, int blur)
{
    mind_face_config c = mind_face_default_config();
    c.size = size;
    c.seed = seed;
    c.body = body;
    c.motion_blur = blur;
    return mind_face_create(&c);
}

static size_t bytes_of(const mind_face *f) { return mind_face_row_bytes(f) * (size_t)mind_face_height(f); }

/* A scripted run: states, an expression, words, a level-driven mouth, babble, look-at, blinks and the
 * spin, on an uneven dt sequence. Returns the hash of every frame chained. */
static void script_step(mind_face *f, int i)
{
    switch (i) {
    case 5: mind_face_set_state(f, MIND_FACE_LISTENING); break;
    case 30: mind_face_set_state(f, MIND_FACE_SPEAKING); break;
    case 32: mind_face_say(f, "hola", "hola"); break;
    case 45: mind_face_word(f, "mundo", "hola mundo."); break;
    case 60: mind_face_set_level(f, 0.8f); break;
    case 64: mind_face_set_level(f, 0.2f); break;
    case 70: mind_face_set_level(f, -1); break;
    case 72: mind_face_babble(f, 1); break;
    case 90: mind_face_babble(f, 0); mind_face_look_at(f, 0.6f, -0.3f); break;
    case 95: mind_face_blink(f); break;
    case 100: mind_face_set_expression(f, "^_^"); break;
    case 130: mind_face_set_spin(f, 1); break;
    case 170: mind_face_set_spin(f, 0); mind_face_set_state(f, MIND_FACE_THINKING); break;
    default: break;
    }
}

static float script_dt(int i) { return 8.0f + (float)((i * 7) % 13); } /* 8..20 ms, uneven */

static uint64_t run_script(int size, uint32_t seed, mind_face_body body, int blur, int frames)
{
    mind_face *f = make(size, seed, body, blur);
    if (!f) return 0;
    uint64_t h = 0;
    for (int i = 0; i < frames; i++) {
        script_step(f, i);
        mind_face_advance(f, script_dt(i));
        h = h * 31u + hash(mind_face_pixels(f), bytes_of(f));
    }
    mind_face_destroy(f);
    return h;
}

/* ── The configuration and the one-face limit ───────────────────────────────────────────────── */

static void test_config(void)
{
    mind_face_config c = mind_face_default_config();
    CHECK(c.size == 512 && c.motion_blur == 0 && c.body == MIND_FACE_BODY_FLAT, "default config");
    mind_face *f = mind_face_create(&c);
    CHECK(f != NULL, "default face created");
    if (!f) return;
    CHECK(mind_face_width(f) == 512 && mind_face_height(f) == 512 && mind_face_row_bytes(f) == 512 * 4,
          "geometry %d x %d, %zu bytes per row", mind_face_width(f), mind_face_height(f), mind_face_row_bytes(f));
    mind_face_destroy(f);

    static const struct { int size; mind_face_body body; int blur; int ok; } CASES[] = {
        {0, MIND_FACE_BODY_FLAT, 0, 0},  {-4, MIND_FACE_BODY_FLAT, 0, 0},
        {1, MIND_FACE_BODY_FLAT, 0, 1},  {MIND_FACE_MAX_SIZE, MIND_FACE_BODY_FLAT, 0, 1},
        {MIND_FACE_MAX_SIZE + 1, MIND_FACE_BODY_FLAT, 0, 0},
        {MIND_FACE_MAX_MESH_SIZE, MIND_FACE_BODY_MESH, 0, 1},
        {MIND_FACE_MAX_MESH_SIZE + 1, MIND_FACE_BODY_MESH, 0, 0},
        {64, (mind_face_body)7, 0, 0},   {64, MIND_FACE_BODY_FLAT, -1, 0},
        {64, MIND_FACE_BODY_FLAT, MIND_FACE_MAX_BLUR, 1}, {64, MIND_FACE_BODY_FLAT, MIND_FACE_MAX_BLUR + 1, 0},
    };
    for (size_t i = 0; i < sizeof CASES / sizeof CASES[0]; i++) {
        mind_face *g = make(CASES[i].size, 1, CASES[i].body, CASES[i].blur);
        CHECK((g != NULL) == CASES[i].ok, "size %d body %d blur %d: created %d, expected %d", CASES[i].size,
              (int)CASES[i].body, CASES[i].blur, g != NULL, CASES[i].ok);
        if (g) { mind_face_advance(g, 16); mind_face_destroy(g); }
    }
    CHECK(mind_face_create(NULL) == NULL, "NULL config");
    CHECK(mind_face_expression_count() == 79, "79 built-in expressions, got %d", mind_face_expression_count());
    const char *name = NULL;
    CHECK(mind_face_expression(0, &name) != NULL && name && !strcmp(name, "alegria"), "the first expression");
    CHECK(mind_face_expression(79, &name) == NULL && mind_face_expression(-1, NULL) == NULL, "past the end");
}

static void test_single_instance(void)
{
    const int frames = 120;
    const uint64_t alone = run_script(160, 9, MIND_FACE_BODY_FLAT, 0, frames);
    mind_face *f = make(160, 9, MIND_FACE_BODY_FLAT, 0);
    uint64_t h = 0;
    int second_null = 1;
    for (int i = 0; i < frames; i++) {
        if (i == frames / 2) {
            mind_face *g = make(64, 3, MIND_FACE_BODY_FLAT, 0);
            second_null = g == NULL;
            if (g) mind_face_destroy(g);
        }
        script_step(f, i);
        mind_face_advance(f, script_dt(i));
        h = h * 31u + hash(mind_face_pixels(f), bytes_of(f));
    }
    mind_face_destroy(f);
    CHECK(second_null, "a second face while one exists: NULL");
    CHECK(h == alone, "the first face draws the same bytes with a refused second create in between");
    f = make(64, 1, MIND_FACE_BODY_FLAT, 0);
    CHECK(f != NULL, "after destroy a face can be created again");
    mind_face_destroy(f);
}

/* ── Alpha ──────────────────────────────────────────────────────────────────────────────────── */

typedef struct { long zero, full, mid, premul_bad; } alpha_count_t;

static alpha_count_t count_alpha(const mind_face *f)
{
    alpha_count_t c = {0, 0, 0, 0};
    const uint8_t *p = mind_face_pixels(f);
    const int n = mind_face_width(f) * mind_face_height(f);
    for (int i = 0; i < n; i++, p += 4) {
        if (p[3] == 0) c.zero++;
        else if (p[3] == 255) c.full++;
        else c.mid++;
        if (p[0] > p[3] || p[1] > p[3] || p[2] > p[3]) c.premul_bad++;
    }
    return c;
}

static void test_alpha(mind_face_body body)
{
    const int size = 400;
    mind_face *f = make(size, 5, body, 0);
    if (!f) { CHECK(0, "face"); return; }
    mind_face_advance(f, 16);
    const uint8_t *p = mind_face_pixels(f);
    /* the corners of the square and its border: transparent black */
    long border_bad = 0;
    for (int i = 0; i < size; i++) {
        const int pts[4][2] = {{i, 0}, {i, size - 1}, {0, i}, {size - 1, i}};
        for (int k = 0; k < 4; k++) {
            const uint8_t *q = p + ((size_t)pts[k][1] * size + pts[k][0]) * 4;
            border_bad += (q[0] | q[1] | q[2] | q[3]) != 0;
        }
    }
    CHECK(border_bad == 0, "body %d: the square's border is 0 0 0 0 (%ld pixels are not)", (int)body, border_bad);
    /* well inside (a disc of 28% of the square; the cube's inner radius is 34.6%): opaque */
    long inside = 0, inside_bad = 0;
    for (int y = 0; y < size; y++)
        for (int x = 0; x < size; x++) {
            const float dx = (float)x + 0.5f - size / 2.0f, dy = (float)y + 0.5f - size / 2.0f;
            if (dx * dx + dy * dy > (0.28f * size) * (0.28f * size)) continue;
            inside++;
            inside_bad += p[((size_t)y * size + x) * 4 + 3] != 255;
        }
    CHECK(inside > 0 && inside_bad == 0, "body %d: alpha 255 well inside (%ld of %ld are not)", (int)body, inside_bad, inside);
    alpha_count_t c = count_alpha(f);
    /* the antialiased edge: intermediate alpha, about the outline's length in pixels */
    const long perimeter = (long)(3.3f * size * 0.75f); /* a hexagon 0.69 x 0.77 of the square: ~2.5 size */
    CHECK(c.mid > perimeter / 3 && c.mid < perimeter * 3, "body %d: %ld edge pixels with 0 < alpha < 255 (outline ~%ld)",
          (int)body, c.mid, perimeter);
    CHECK(c.premul_bad == 0, "body %d: premultiplied (colour <= alpha) everywhere; %ld pixels are not", (int)body,
          c.premul_bad);
    printf("  alpha, body %d: %ld transparent, %ld opaque, %ld edge pixels\n", (int)body, c.zero, c.full, c.mid);
    mind_face_destroy(f);
}

/* ── The image over black and over another colour ───────────────────────────────────────────── */

/* The engine's own render (RGB888, opaque black box) of the scene a face drew last. */
static void engine_rgb(const mind_face *f, const mind_cubo_scene_t *scene, uint8_t *rgb)
{
    const int size = mind_face_width(f);
    const mind_cubo_anim_t *a = mind_face_anim(f);
    mind_cubo_target_t t = {rgb, size, size, size, MIND_CUBO_RGB888};
    mind_cubo_render(scene ? scene : mind_cubo_anim_scene(a), mind_cubo_anim_glyph(a), &t, size, size / 2, size / 2);
}

typedef struct { int black, bg_rest, shade_alpha; long alpha_vs_cover; } compare_t;

static int iabs(int v) { return v < 0 ? -v : v; }

/* Compares the face's last frame with the engine: over black (must be the same bytes) and over a
 * second colour against the reference described in compare_over. */
static void compare_frame(const mind_face *f, const uint8_t bg[3], uint8_t *rgb, uint8_t *cover, int mesh, compare_t *out)
{
    const int size = mind_face_width(f);
    const uint8_t *p = mind_face_pixels(f);
    const mind_cubo_anim_t *a = mind_face_anim(f);
    const mind_cubo_scene_t *sc = mind_cubo_anim_scene(a);
    engine_rgb(f, NULL, rgb);
    /* the engine's own coverage of the body: the same scene with a white cube and no face */
    mind_cubo_scene_t white = *sc;
    white.colour[0] = white.colour[1] = white.colour[2] = 255;
    white.face_opacity = 0;
    white.motion = 0; /* no light and shade: the hull alone */
    engine_rgb(f, &white, cover);
    const int shaded = sc->motion > MF_SHADING_THRESHOLD;
    for (int i = 0; i < size * size; i++) {
        const uint8_t *q = p + 4 * (size_t)i, *e = rgb + 3 * (size_t)i;
        for (int k = 0; k < 3; k++) {
            const int d = iabs(q[k] - e[k]);
            if (d > out->black) out->black = d;
        }
        /* the alpha: the engine's coverage of the body, exactly (the flat cube's light and shade,
         * composited over its edge pixels at their coverage, add to it, as they add to the colour) */
        if (q[3] != cover[3 * (size_t)i] && (mesh || !shaded)) out->alpha_vs_cover++;
        if (shaded && q[3] - cover[3 * (size_t)i] > out->shade_alpha) out->shade_alpha = q[3] - cover[3 * (size_t)i];
        if (shaded) continue; /* the light and shade recolour the cube: the reference below is for a flat colour */
        /* over the colour bg: ours is P + bg (255 - A) / 255; the reference is the browser's src-over
         * of the cube on that page, bg + (cube - bg) h, with h the engine's coverage of the hull (the
         * features lie well inside it, where h = 1 and the reference is the engine's pixel). */
        const int h = cover[3 * (size_t)i];
        for (int k = 0; k < 3; k++) {
            const int ours = q[k] + (bg[k] * (255 - q[3]) + 127) / 255;
            int ref;
            if (h == 255) ref = e[k];
            else if (h == 0) ref = bg[k];
            else {
                const float cube = (float)(int)(sc->colour[k] + 0.5f);
                ref = (int)((float)bg[k] + (cube - (float)bg[k]) * (float)h / 255.0f + 0.5f);
            }
            const int d = iabs(ours - ref);
            if (d > out->bg_rest) out->bg_rest = d;
        }
    }
}

static void test_compare(mind_face_body body)
{
    const int size = 300;
    static const uint8_t BG[2][3] = {{40, 200, 120}, {255, 255, 255}};
    uint8_t *rgb = malloc((size_t)size * size * 3), *cover = malloc((size_t)size * size * 3);
    for (int b = 0; b < 2; b++) {
        mind_face *f = make(size, 11, body, 0);
        if (!f) { CHECK(0, "face"); break; }
        compare_t r = {0, 0, 0, 0};
        int frames_shaded = 0;
        for (int i = 0; i < 200; i++) {
            script_step(f, i);
            mind_face_advance(f, script_dt(i));
            if (i % 5) continue;
            compare_frame(f, BG[b], rgb, cover, body == MIND_FACE_BODY_MESH, &r);
            frames_shaded += mind_cubo_anim_scene(mind_face_anim(f))->motion > MF_SHADING_THRESHOLD;
        }
        CHECK(r.black == 0, "body %d: over black the face is the engine's RGB888 render (worst difference %d)", (int)body,
              r.black);
        CHECK(frames_shaded > 0, "the script reaches the light and shade");
        CHECK(r.alpha_vs_cover == 0, "body %d: alpha is the engine's coverage of a white body (%ld pixels differ)", (int)body,
              r.alpha_vs_cover);
        CHECK(r.bg_rest <= 1, "body %d over %d %d %d, unshaded: within 1 level of the reference (worst %d)", (int)body,
              BG[b][0], BG[b][1], BG[b][2], r.bg_rest);
        printf("  body %d over %3d %3d %3d: over black worst %d; over the colour, unshaded frames, worst %d; shaded frames: "
               "alpha above the coverage by up to %d (%d frames)\n",
               (int)body, BG[b][0], BG[b][1], BG[b][2], r.black, r.bg_rest, r.shade_alpha, frames_shaded);
        mind_face_destroy(f);
    }
    free(rgb);
    free(cover);
}

/* ── Determinism, motion blur, the dirty rectangle ──────────────────────────────────────────── */

static void test_determinism(void)
{
    for (int blur = 1; blur <= 4; blur += 3) {
        const uint64_t a = run_script(200, 42, MIND_FACE_BODY_FLAT, blur, 200);
        const uint64_t b = run_script(200, 42, MIND_FACE_BODY_FLAT, blur, 200);
        const uint64_t c = run_script(200, 43, MIND_FACE_BODY_FLAT, blur, 200);
        CHECK(a == b && a != 0, "blur %d: the same seed and dt sequence give the same bytes", blur);
        CHECK(a != c, "blur %d: another seed, other bytes", blur);
    }
    const uint64_t m1 = run_script(200, 42, MIND_FACE_BODY_MESH, 0, 150), m2 = run_script(200, 42, MIND_FACE_BODY_MESH, 0, 150);
    CHECK(m1 == m2, "mesh body: deterministic");
    CHECK(run_script(200, 42, MIND_FACE_BODY_FLAT, 0, 200) == run_script(200, 42, MIND_FACE_BODY_FLAT, 1, 200),
          "blur 1 is no blur");
}

/* Blur N averages N sub-frames: the same as N faces' worth of advances by dt / N, summed by hand. */
static void test_blur_average(int n)
{
    const int size = 160, frames = 140;
    const size_t bytes = (size_t)size * size * 4;
    uint8_t *frame = malloc(bytes);
    uint32_t *sum = malloc(bytes * sizeof(uint32_t));
    uint8_t **want = malloc(sizeof(uint8_t *) * (size_t)frames);
    mind_face *f = make(size, 77, MIND_FACE_BODY_FLAT, 0);
    for (int i = 0; i < frames; i++) {
        memset(sum, 0, bytes * sizeof(uint32_t));
        script_step(f, i);
        for (int s = 0; s < n; s++) {
            mind_face_advance(f, script_dt(i) / (float)n);
            const uint8_t *p = mind_face_pixels(f);
            for (size_t k = 0; k < bytes; k++) sum[k] += p[k];
        }
        want[i] = malloc(bytes);
        for (size_t k = 0; k < bytes; k++) want[i][k] = (uint8_t)((sum[k] + (uint32_t)n / 2) / (uint32_t)n);
    }
    mind_face_destroy(f);
    f = make(size, 77, MIND_FACE_BODY_FLAT, n);
    int same = 0, changed_ok = 1, premul_ok = 1, rect_ok = 1;
    memset(frame, 0, bytes);
    for (int i = 0; i < frames; i++) {
        script_step(f, i);
        const int changed = mind_face_advance(f, script_dt(i));
        const uint8_t *p = mind_face_pixels(f);
        same += !memcmp(p, want[i], bytes);
        if (!changed && memcmp(p, frame, bytes)) changed_ok = 0;
        int rx, ry, rw, rh;
        const int has = mind_face_dirty_rect(f, &rx, &ry, &rw, &rh);
        for (int y = 0; y < size; y++)
            for (int x = 0; x < size; x++) {
                const int in = has && x >= rx && x < rx + rw && y >= ry && y < ry + rh;
                if (!in && memcmp(p + ((size_t)y * size + x) * 4, frame + ((size_t)y * size + x) * 4, 4)) rect_ok = 0;
            }
        if (count_alpha(f).premul_bad) premul_ok = 0;
        memcpy(frame, p, bytes);
    }
    CHECK(same == frames, "blur %d: each frame is the rounded mean of its %d sub-frames (%d of %d)", n, n, same, frames);
    CHECK(changed_ok, "blur: a frame reported unchanged is unchanged");
    CHECK(rect_ok, "blur: nothing changes outside the dirty rectangle");
    CHECK(premul_ok, "blur: still premultiplied");
    mind_face_destroy(f);
    for (int i = 0; i < frames; i++) free(want[i]);
    free(want);
    free(sum);
    free(frame);
}

static void test_dirty_rect(mind_face_body body)
{
    const int size = 240;
    const size_t bytes = (size_t)size * size * 4;
    mind_face *f = make(size, 3, body, 0);
    uint8_t *prev = calloc(bytes, 1);
    int ok = 1, changed_ok = 1, rects = 0;
    for (int i = 0; i < 200; i++) {
        script_step(f, i);
        const int changed = mind_face_advance(f, script_dt(i));
        const uint8_t *p = mind_face_pixels(f);
        int rx, ry, rw, rh;
        const int has = mind_face_dirty_rect(f, &rx, &ry, &rw, &rh);
        if (has != changed) changed_ok = 0;
        if (!changed && memcmp(p, prev, bytes)) changed_ok = 0;
        rects += has;
        if (has && (rx < 0 || ry < 0 || rw <= 0 || rh <= 0 || rx + rw > size || ry + rh > size)) ok = 0;
        for (int y = 0; y < size && ok; y++)
            for (int x = 0; x < size; x++) {
                const int in = has && x >= rx && x < rx + rw && y >= ry && y < ry + rh;
                if (!in && memcmp(p + ((size_t)y * size + x) * 4, prev + ((size_t)y * size + x) * 4, 4)) { ok = 0; break; }
            }
        memcpy(prev, p, bytes);
    }
    CHECK(ok, "body %d: nothing changes outside the dirty rectangle, which lies in the square", (int)body);
    CHECK(changed_ok && rects > 0, "body %d: advance reports a change exactly when there is a rectangle", (int)body);
    mind_face_destroy(f);
    free(prev);
}

/* A host texture starts undefined: the first frame's rectangle is the whole square, sharp or blurred. */
static void test_first_rect(void)
{
    const int size = 200;
    for (int blur = 0; blur <= 4; blur += 4)
        for (int body = 0; body < 2; body++) {
            mind_face *f = make(size, 1, (mind_face_body)body, blur);
            int x = -1, y = -1, w = 0, h = 0;
            const int changed = mind_face_advance(f, 16.0f);
            const int has = mind_face_dirty_rect(f, &x, &y, &w, &h);
            CHECK(changed && has && x == 0 && y == 0 && w == size && h == size,
                  "body %d blur %d: the first frame reports the whole square, got %d,%d %dx%d", body, blur, x, y, w, h);
            mind_face_destroy(f);
        }
}

static void test_calls(void)
{
    mind_face *f = make(128, 1, MIND_FACE_BODY_FLAT, 0);
    CHECK(mind_face_set_expression(f, "^_^") == 1, "a drawable expression");
    CHECK(mind_face_set_expression(f, "hello") == 0, "not three graphemes: refused");
    CHECK(mind_face_set_expression(f, NULL) == 0, "NULL: refused");
    char long_glyph[64];
    memset(long_glyph, 'a', sizeof long_glyph - 1);
    long_glyph[sizeof long_glyph - 1] = 0;
    CHECK(mind_face_set_expression(f, long_glyph) == 0, "too long: refused");
    CHECK(mind_face_set_motion_blur(f, 8) == 1 && mind_face_set_motion_blur(f, 0) == 1, "blur on and off");
    CHECK(mind_face_set_motion_blur(f, MIND_FACE_MAX_BLUR + 1) == 0, "blur out of range: refused");
    mind_face_set_state(f, (mind_face_state)99); /* ignored */
    for (int i = 0; i < 10; i++) mind_face_advance(f, 16);
    mind_face_set_motion_blur(f, 3);
    for (int i = 0; i < 10; i++) mind_face_advance(f, 16);
    mind_face_set_motion_blur(f, 1);
    for (int i = 0; i < 10; i++) mind_face_advance(f, 16);
    CHECK(count_alpha(f).premul_bad == 0, "after switching the blur: premultiplied");
    mind_face_destroy(f);
    mind_face_destroy(NULL); /* allowed */
}

/* A NaN or infinite level counts as 0: the face stays the level-0 face, not a mouth at NaN. */
static void test_level_non_finite(void)
{
    const float bad[] = {NAN, INFINITY, -INFINITY};
    uint64_t want = 0;
    for (int k = -1; k < 3; k++) {
        mind_face *f = make(128, 5, MIND_FACE_BODY_FLAT, 0);
        for (int i = 0; i < 60; i++) {
            if (i == 5) mind_face_set_state(f, MIND_FACE_SPEAKING);
            if (i >= 10 && i < 50) mind_face_set_level(f, k < 0 ? 0.0f : bad[k]);
            mind_face_advance(f, 16);
        }
        const uint64_t h = hash(mind_face_pixels(f), mind_face_row_bytes(f) * (size_t)mind_face_height(f));
        if (k < 0) want = h;
        else CHECK(h == want, "non-finite level %d: the same face as level 0", k);
        mind_face_destroy(f);
    }
}

/* A long advance moves the clock the same with blur as without (capped at 50 ms per call). */
static void test_long_dt_in_step(void)
{
    float clock_of[2];
    const int blur_of[2] = {0, 4};
    for (int k = 0; k < 2; k++) {
        mind_face *f = make(128, 9, MIND_FACE_BODY_FLAT, blur_of[k]);
        mind_face_advance(f, 400);
        clock_of[k] = mind_face_anim(f)->clock;
        mind_face_destroy(f);
    }
    CHECK(clock_of[0] > 0 && clock_of[0] == clock_of[1], "long dt: sharp clock %f, blurred clock %f", clock_of[0], clock_of[1]);
}

/* The accessory catalogue through the desktop entry points: what is worn is kept, and a bad request changes nothing. */
static void test_accessories(void)
{
    mind_face *f = make(404, 7, MIND_FACE_BODY_FLAT, 0);
    CHECK(f && mind_face_set_accessory(f, 0, 3, 0xffffffffu) && mind_cubo_anim_accessory(mind_face_anim(f), 0) == 3
              && mind_face_set_accessory(f, 3, 12, 0x112233) && mind_cubo_anim_accessory(mind_face_anim(f), 3) == 12,
          "an accessory goes on in its slot");
    CHECK(!mind_face_set_accessory(f, 1, 3, 0xffffffffu) && !mind_face_set_accessory(f, 0, MIND_FACE_ACCESSORY_COUNT, 0xffffffffu)
              && !mind_face_set_accessory(NULL, 0, 0, 0xffffffffu) && mind_cubo_anim_accessory(mind_face_anim(f), 1) == -1,
          "a bad slot or index is refused");
    mind_face_set_accessory_tint(f, 1);
    CHECK(mind_face_anim(f)->accessory_tint == 1, "the tint is kept");
    CHECK(mind_face_set_accessory(f, 0, -1, 0) && mind_cubo_anim_accessory(mind_face_anim(f), 0) == -1, "-1 takes it off");
    mind_face_set_accessory_tint(NULL, 1);
    mind_face_destroy(f);
}

/* The face accessories are drawn: each pair of glasses and moustache changes the face's pixels, and
 * taken off, the face is the bare face again, to the byte (one face at a time: the engine draws one). */
static int dressed_diff(const uint8_t *bare, size_t bytes, int eyes, int face, long *diff)
{
    mind_face *f = make(256, 7, MIND_FACE_BODY_FLAT, 0);
    if (!f) return 0;
    const int ok = mind_face_set_accessory(f, 1, eyes, 0xffffffffu) && mind_face_set_accessory(f, 2, face, 0xffffffffu);
    mind_face_advance(f, 500);
    const uint8_t *p = mind_face_pixels(f);
    *diff = 0;
    for (size_t i = 0; i < bytes; i++) *diff += p[i] != bare[i];
    mind_face_destroy(f);
    return ok;
}

static void test_face_accessories(void)
{
    mind_face *f = make(256, 7, MIND_FACE_BODY_FLAT, 0);
    if (!f) { CHECK(0, "a face"); return; }
    const size_t bytes = mind_face_row_bytes(f) * (size_t)mind_face_height(f);
    uint8_t *bare = malloc(bytes);
    mind_face_advance(f, 500);
    memcpy(bare, mind_face_pixels(f), bytes);
    mind_face_destroy(f);
    long diff[3] = {0, 0, 0};
    static const int EYES[3] = {6, 7, 8}, FACE[3] = {9, 10, 11};
    for (int k = 0; k < 3; k++) CHECK(dressed_diff(bare, bytes, EYES[k], FACE[k], &diff[k]), "accessory pair %d goes on", k);
    CHECK(diff[0] > 2000 && diff[1] > 2000 && diff[2] > 2000, "the accessories are drawn: %ld, %ld, %ld bytes differ",
          diff[0], diff[1], diff[2]);
    f = make(256, 7, MIND_FACE_BODY_FLAT, 0);
    if (f) {
        mind_face_set_accessory(f, 1, 7, 0xffffffffu);
        mind_face_set_accessory(f, 1, -1, 0);
        mind_face_advance(f, 500);
        CHECK(!memcmp(bare, mind_face_pixels(f), bytes), "taken off, the bare face again");
        mind_face_destroy(f);
    }
    free(bare);
}

/* The cube here is level 4's, as the other shapes: no edge of its mesh turns the surface more than 8 degrees
 * (the watch's coarse one, 22.5, showed its facets on a phone's screen). */
static void test_cube_is_round(void)
{
    const mind_cubo_mesh_t *m = mind_cubo_mesh_cube();
    float worst = 1.0f;
    for (int t = 0; t < m->ntris; t++)
        for (int e = 0; e < 3; e++) {
            const float *a = m->nrm + 3 * m->tri[3 * t + e], *b = m->nrm + 3 * m->tri[3 * t + (e + 1) % 3];
            const float d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
            if (d < worst) worst = d;
        }
    CHECK(worst > 0.99f, "the cube's mesh turns at most 8 degrees along an edge (cos %f)", (double)worst);
}

/* The body accessories through the desktop entry points: every head and neck accessory changes a
 * mesh body's pixels (the mesh cube's and a shape's, level 4), a head one zooming the face out; the
 * flat cube shows none; taken off, the bare face again. */
static mind_face *body_face(int body)
{
    mind_face *f = make(256, 7, body ? MIND_FACE_BODY_FLAT : MIND_FACE_BODY_MESH, 0);
    if (f && body == 1 && !mind_face_set_avatar(f, 1)) { mind_face_destroy(f); return NULL; }
    return f;
}

static void test_body_accessories(void)
{
    static const int HEAD_NECK[8] = {0, 1, 2, 3, 4, 5, 12, 13};
    static const char *const BODY[3] = {"the mesh cube", "bola", "the flat cube"};
    for (int body = 0; body < 3; body++) {
        mind_face *f = body_face(body);
        if (!f) { CHECK(0, "a face (%s)", BODY[body]); return; }
        const size_t bytes = mind_face_row_bytes(f) * (size_t)mind_face_height(f);
        uint8_t *bare = malloc(bytes);
        mind_face_advance(f, 500);
        memcpy(bare, mind_face_pixels(f), bytes);
        mind_face_destroy(f);
        int drawn = 0;
        for (int i = 0; i < 8; i++) {
            if (!(f = body_face(body))) break;
            const int slot = i < 6 ? 0 : 3;
            CHECK(mind_face_set_accessory(f, slot, HEAD_NECK[i], i % 2 ? 0x2266aa : 0xffffffffu), "accessory %d goes on", HEAD_NECK[i]);
            mind_face_advance(f, 500);
            long diff = 0;
            for (size_t k = 0; k < bytes; k++) diff += mind_face_pixels(f)[k] != bare[k];
            drawn += diff > 1500;
            mind_face_destroy(f);
        }
        if (body < 2) CHECK(drawn == 8, "%s: every head and neck accessory drawn (%d of 8)", BODY[body], drawn);
        else CHECK(drawn == 0, "the flat cube wears none (%d drawn)", drawn);
        if ((f = body_face(body))) {
            mind_face_set_accessory(f, 0, 0, 0xffffffffu);
            mind_face_set_accessory(f, 0, -1, 0);
            mind_face_advance(f, 500);
            CHECK(!memcmp(bare, mind_face_pixels(f), bytes), "%s: taken off, the bare face again", BODY[body]);
            mind_face_destroy(f);
        }
        free(bare);
    }
}

/* The body accessories' work memory: bare until the first head or neck accessory, then grown to the
 * dressed size (mind_cubo_avatar_work_size) and kept; the shape set again for the renderer alone, so a
 * turn goes on. */
static void test_body_accessory_memory(void)
{
    const size_t cube = mind_cubo_mesh_work_size(mind_cubo_mesh_cube()), bare = mind_cubo_avatar_work_size_bare(),
                 dressed = mind_cubo_avatar_work_size();
    CHECK(cube < bare && bare < dressed, "work memory: the cube %zu < any shape bare %zu < dressed %zu", cube, bare, dressed);
    mind_face *f = make(256, 7, MIND_FACE_BODY_MESH, 0);
    if (!f) { CHECK(0, "a mesh face"); return; }
    CHECK(mind_face_work_bytes(f) == cube, "the mesh cube starts bare (%zu)", mind_face_work_bytes(f));
    CHECK(mind_face_set_accessory(f, 1, 6, 0xffffffffu) && mind_face_work_bytes(f) == cube, "glasses need no more (%zu)", mind_face_work_bytes(f));
    const size_t row = mind_face_row_bytes(f) * (size_t)mind_face_height(f);
    uint8_t *before = malloc(row);
    mind_face_advance(f, 300);
    memcpy(before, mind_face_pixels(f), row);
    CHECK(mind_face_set_accessory(f, 0, 0, 0xffffffffu) && mind_face_work_bytes(f) == dressed, "a hat grows it to the dressed size (%zu)",
          mind_face_work_bytes(f));
    mind_face_advance(f, 16);
    long diff = 0;
    for (size_t k = 0; k < row; k++) diff += mind_face_pixels(f)[k] != before[k];
    CHECK(diff > 1500, "the hat is drawn at once (%ld bytes changed)", diff);
    CHECK(mind_face_set_avatar(f, 6) && mind_face_work_bytes(f) == dressed && mind_face_set_avatar(f, 0) && mind_face_work_bytes(f) == dressed,
          "dressed, every shape and the cube keep the dressed work memory");
    mind_face_destroy(f);

    f = make(256, 7, MIND_FACE_BODY_FLAT, 0);
    if (!f) { CHECK(0, "a flat face"); free(before); return; }
    CHECK(mind_face_set_accessory(f, 0, 2, 0xffffffffu) && mind_face_work_bytes(f) == 0, "the flat cube wears a hat with no work memory");
    CHECK(mind_face_set_avatar(f, 6) && mind_face_work_bytes(f) == dressed, "then a shape is set up dressed (%zu)", mind_face_work_bytes(f));
    mind_face_destroy(f);

    f = make(256, 7, MIND_FACE_BODY_FLAT, 0);
    if (!f) { CHECK(0, "a flat face"); free(before); return; }
    CHECK(mind_face_set_avatar(f, 6) && mind_face_work_bytes(f) == bare, "a shape starts bare (%zu)", mind_face_work_bytes(f));
    mind_face_set_state(f, MIND_FACE_THINKING);
    mind_face_advance(f, 120);
    const int turning = mind_face_anim(f)->turning;
    CHECK(turning, "a state change turns the shape");
    CHECK(mind_face_set_accessory(f, 3, 13, 0xffffffffu) && mind_face_work_bytes(f) == dressed, "a scarf grows it (%zu)", mind_face_work_bytes(f));
    CHECK(mind_face_anim(f)->turning == turning && mind_face_anim(f)->avatar == 6, "the turn goes on through the growth");
    mind_face_advance(f, 16);
    CHECK(mind_cubo_avatar_drawn() == 6, "the same shape drawn, dressed");
    mind_face_destroy(f);
    free(before);
}

/* The avatar shapes: each drawn (level 4) and set again with no stale pixels; refused where it must be;
 * back to the cube draws what a face that never left it draws. */
static void test_avatars(void)
{
    mind_face *f = make(404, 7, MIND_FACE_BODY_FLAT, 0);
    CHECK(f && mind_face_set_avatar(f, 6) && mind_face_set_avatar(f, MIND_FACE_AVATAR_COUNT) && mind_face_anim(f)->avatar == 0
              && mind_face_set_avatar(f, -1) && mind_face_anim(f)->avatar == 0,
          "an unknown shape is the cube, as in the engine");
    int drawn = 0;
    for (int s = 0; s < MIND_FACE_AVATAR_COUNT; s++) {
        drawn += mind_face_set_avatar(f, s);
        mind_face_advance(f, 16);
        /* the body is there: opaque pixels at the centre */
        const uint8_t *px = mind_face_pixels(f) + (size_t)202 * mind_face_row_bytes(f) + 202 * 4;
        drawn += px[3] == 255;
    }
    CHECK(drawn == 2 * MIND_FACE_AVATAR_COUNT, "every shape set and drawn (%d of %d)", drawn, 2 * MIND_FACE_AVATAR_COUNT);
    const uint32_t body[6] = {0xff0000, 0xff0000, 0xff0000, 0xff0000, 0xff0000, 0xff0000};
    mind_face_set_palette(f, body, NULL);
    mind_face_advance(f, 16);
    const uint8_t *px = mind_face_pixels(f) + (size_t)140 * mind_face_row_bytes(f) + 202 * 4;
    CHECK(px[0] > 2 * px[1] && px[0] > 2 * px[2], "the palette paints the body (%d %d %d)", px[0], px[1], px[2]);
    mind_face_destroy(f);

    f = make(MIND_FACE_MAX_MESH_SIZE + 1, 7, MIND_FACE_BODY_FLAT, 0);
    CHECK(f && !mind_face_set_avatar(f, 6) && mind_face_set_avatar(f, 0), "a face too large for a mesh keeps the cube");
    mind_face_destroy(f);

    /* the octahedron (the widest) for a while, then the cube: the same bytes as a face that never
     * left the cube (nothing of the octahedron is left, and the motion drew the same numbers) */
    for (int body_kind = 0; body_kind < 2; body_kind++) {
        const mind_face_body kind = body_kind ? MIND_FACE_BODY_MESH : MIND_FACE_BODY_FLAT;
        uint64_t h[2];
        for (int k = 0; k < 2; k++) {
            f = make(404, 11, kind, 0);
            if (k == 0) mind_face_set_avatar(f, 12);
            for (int i = 0; i < 30; i++) mind_face_advance(f, 16);
            if (k == 0) mind_face_set_avatar(f, 0);
            mind_face_advance(f, 16);
            h[k] = hash(mind_face_pixels(f), bytes_of(f));
            mind_face_destroy(f);
        }
        CHECK(h[0] == h[1], "%s body: back to the cube, the bytes of a face that never left it", body_kind ? "mesh" : "flat");
    }
}

int main(void)
{
    test_config();
    test_single_instance();
    test_calls();
    test_level_non_finite();
    test_long_dt_in_step();
    test_alpha(MIND_FACE_BODY_FLAT);
    test_alpha(MIND_FACE_BODY_MESH);
    test_compare(MIND_FACE_BODY_FLAT);
    test_compare(MIND_FACE_BODY_MESH);
    test_determinism();
    test_blur_average(3);
    test_blur_average(4);
    test_blur_average(MIND_FACE_MAX_BLUR);
    test_dirty_rect(MIND_FACE_BODY_FLAT);
    test_dirty_rect(MIND_FACE_BODY_MESH);
    test_first_rect();
    test_cube_is_round();
    test_accessories();
    test_face_accessories();
    test_body_accessories();
    test_body_accessory_memory();
    test_avatars();
    printf("%d checks, %d failed\n", checks, failures);
    return failures ? 1 : 0;
}
