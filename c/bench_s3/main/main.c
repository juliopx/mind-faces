/* mind_cubo on the S3: per scene, the average frame (over 3 s at 30 fps, frames with nothing to
 * draw included) on one core and split over both (prepare once, interleaved rows), through the
 * same breath split as the LVGL glue; at the watch's box (the cube 280 px wide: 404) without the
 * spans and with them (the same pixels: only the time differs); the frame buffer in PSRAM (as an
 * LVGL canvas), and at a box that fits, PSRAM against internal RAM. With MC_PROFILE, the cycles
 * per stage on one core (shapes: the features' coverage and the spans' row masks).
 * Then the avatar shapes (docs/design.md): each shape's state turns, talking and the
 * spin, its work memory in PSRAM (one allocation, every shape swapped into it), and the baked cube
 * against the hand-built one (the plan keeps the hand-built cube unless the baked one is within
 * 1.25x). Then dressed, the worst case: each shape talking in a top hat, a scarf, sunglasses and a
 * moustache, a state turn every 1.5 s. Repeats every few seconds (read it over the serial port). The
 * LVGL glue is referenced so it links too. */
#include <stdio.h>
#include <string.h>
#include "esp_heap_caps.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "mind_cubo.h"
#include "mind_cubo_lvgl.h"

#ifdef MC_PROFILE
extern uint32_t mc_prof[12]; /* MC_PROF_SLOTS (src/mc_internal.h) */
#endif

static mind_cubo_anim_t anim;
static mind_cubo_target_t tgt;
static int avatar = -1;       /* the body's shape the scenes start with (mind_cubo_set_avatar); -1: the
                               * mesh set by hand (the cube's runs) */
static void *avatar_work;     /* its work memory, in PSRAM */
static size_t avatar_n;
static SemaphoreHandle_t go, done;

/* The second core: its half of the rows, or the preparation's job (mind_cubo_set_helper), as the
 * LVGL binding's worker. */
static mind_cubo_job_t side;
static void *side_arg;

static void second_core(void *arg)
{
    for (;;) {
        xSemaphoreTake(go, portMAX_DELAY);
        if (side) side(side_arg);
        else mind_cubo_render_slice(&tgt, 1, 2);
        xSemaphoreGive(done);
    }
}

static void side_run(mind_cubo_job_t fn, void *arg)
{
    side = fn; side_arg = arg;
    xSemaphoreGive(go);
}

static void side_wait(void)
{
    xSemaphoreTake(done, portMAX_DELAY);
    side = NULL;
}

enum { IDLE, QUIET, BREATH, BREATH_PX, TALK, ROLL, WORST, SPIN, TURNS, DRESSED, NSCENES };
static const char *LABELS[] = {"idle (exact)", "idle (quiet)", "breath only", "breath (px)", "talking", "roll", "$_$ talking", "spinning",
                               "state turns", "dressed"};

static void wear(const char *id)
{
    const int index = mind_cubo_accessory_index(id);
    mind_cubo_anim_set_accessory(&anim, mind_cubo_accessory_slot(index), index, MIND_CUBO_DEFAULT_COLOUR);
}

static void scene(int run)
{
    mind_cubo_anim_init(&anim, MIND_CUBO_IDLE, 1);
    if (avatar >= 0) mind_cubo_set_avatar(&anim, avatar, avatar_work, avatar_n); /* again after every init */
    mind_cubo_anim_set_quiet(&anim, run == QUIET);
    for (int i = 0; i < 60; i++) mind_cubo_anim_tick(&anim, 33); /* settle: 2 s of life */
    if (run == DRESSED) { wear("copa"); wear("bufanda"); wear("gafasdesol"); wear("manillar"); }
    if (run == TALK || run == DRESSED) mind_cubo_anim_set_state(&anim, MIND_CUBO_SPEAKING);
    if (run == SPIN) mind_cubo_anim_set_spin(&anim, true); /* the loader's spin: shading every frame, the face's wobble */
    if (run == ROLL) mind_cubo_anim_set_glyph(&anim, "\xE1\xB5\x94\xE1\x97\x9C\xE1\xB5\x94");
    if (run == WORST) {
        mind_cubo_anim_set_glyph(&anim, "$_$");
        for (int i = 0; i < 60; i++) mind_cubo_anim_tick(&anim, 33);
        mind_cubo_anim_set_state(&anim, MIND_CUBO_SPEAKING);
    }
    if (run == TALK || run == WORST || run == DRESSED) for (int i = 0; i < 40; i++) mind_cubo_anim_tick(&anim, 33);
}

static void step(int run, int i)
{
    if (run == BREATH || run == BREATH_PX) { /* the motion frozen but for the breath */
        mind_cubo_scene_t *s = (mind_cubo_scene_t *)mind_cubo_anim_scene(&anim);
        s->breath = 2.79f * __builtin_sinf((float)i * 0.13f);
        return;
    }
    if (run == TALK || run == WORST || run == DRESSED) mind_cubo_anim_set_level(&anim, 0.5f + 0.5f * __builtin_sinf((float)i * 0.9f));
    if (run == DRESSED && i % 45 == 0) mind_cubo_anim_set_state(&anim, (i / 45) % 2 ? MIND_CUBO_LISTENING : MIND_CUBO_SPEAKING);
    if (run == ROLL && i % 35 == 0) mind_cubo_anim_set_glyph(&anim, i % 70 ? "\xE2\x80\xA2\xE1\xB4\x97\xE2\x80\xA2" : "\xE1\xB5\x94\xE1\x97\x9C\xE1\xB5\x94");
    /* a state change every 1.5 s: a spinner goes once round (>= 1.5 s), the cube and cojín roll */
    if (run == TURNS && i % 45 == 0) mind_cubo_anim_set_state(&anim, (i / 45) % 2 ? MIND_CUBO_THINKING : MIND_CUBO_LISTENING);
    mind_cubo_anim_tick(&anim, 1000.0f / 30);
}

static void bench(void *buf, int box, const char *where, int only, bool spans)
{
    mind_cubo_set_spans(spans);
    tgt = (mind_cubo_target_t){buf, box, box, box, MIND_CUBO_RGB565};
    memset(buf, 0, (size_t)box * box * 2);
    for (int run = 0; run < NSCENES; run++) {
        if (only >= 0 && run != only) continue;
        const int n = 90;
        bool px = run == QUIET || run == BREATH_PX;
        int64_t one = 0, two = 0;
        int drawn = 0, dy;
#ifdef MC_PROFILE
        memset(mc_prof, 0, sizeof mc_prof);
#endif
        mind_cubo_invalidate();
        scene(run);
        for (int i = 0; i < n; i++) {
            step(run, i);
            int64_t t0 = esp_timer_get_time();
            drawn += mind_cubo_render_breath(mind_cubo_anim_scene(&anim), mind_cubo_anim_glyph(&anim), &tgt, box, box / 2, box / 2, px, &dy);
            one += esp_timer_get_time() - t0;
        }
#ifdef MC_PROFILE
        uint32_t p[12];
        memcpy(p, mc_prof, sizeof p);
#endif
        mind_cubo_invalidate();
        scene(run);
        mind_cubo_set_helper(side_run, side_wait); /* two cores: the face prepared beside the body */
        for (int i = 0; i < n; i++) {
            step(run, i);
            int64_t t1 = esp_timer_get_time();
            if (mind_cubo_prepare_breath(mind_cubo_anim_scene(&anim), mind_cubo_anim_glyph(&anim), &tgt, box, box / 2, box / 2, px, &dy)) {
                xSemaphoreGive(go);
                mind_cubo_render_slice(&tgt, 0, 2);
                xSemaphoreTake(done, portMAX_DELAY);
            }
            two += esp_timer_get_time() - t1;
        }
        mind_cubo_set_helper(NULL, NULL);
        printf("mind_cubo %-6s %-13s box %d spans %-3s: one core %6.2f ms, two cores %6.2f ms (drawn %2d/%d)", where,
               LABELS[run], box, spans ? "on" : "off", one / 1000.0 / n, two / 1000.0 / n, drawn, n);
#ifdef MC_PROFILE
        const double ms = 1.0 / 240000.0 / n;
        printf("  | prepare %.2f rows %.2f (shapes %.2f runs %.2f hull %.2f black %.2f featpx %.2f loop %.2f)", p[0] * ms,
               p[1] * ms, p[2] * ms, p[3] * ms, p[4] * ms, p[5] * ms, p[6] * ms, p[7] * ms);
        printf(" mesh: vertices %.2f triangles %.2f silhouette %.2f, its pixels in hull %.2f", p[8] * ms, p[9] * ms,
               p[10] * ms, p[11] * ms);
#endif
        printf("\n");
    }
}

/* The mesh with its tables copied out of flash. */
static mind_cubo_mesh_t copia(const mind_cubo_mesh_t *m, uint32_t caps)
{
    mind_cubo_mesh_t c = *m;
    const size_t nv = (size_t)m->nverts * 3 * sizeof(float), nt = (size_t)m->ntris * 3 * sizeof(uint16_t);
    uint8_t *p = heap_caps_malloc(2 * nv + 2 * nt, caps);
    if (!p) { c.pos = NULL; return c; }
    memcpy(p, m->pos, nv); c.pos = (const float *)p;
    memcpy(p + nv, m->nrm, nv); c.nrm = (const float *)(p + nv);
    memcpy(p + 2 * nv, m->tri, nt); c.tri = (const uint16_t *)(p + 2 * nv);
    memcpy(p + 2 * nv + nt, m->adj, nt); c.adj = (const uint16_t *)(p + 2 * nv + nt);
    return c;
}

void app_main(void)
{
    const int box = mind_cubo_box_for_width(280); /* the watch's cube: 280 px wide */
    go = xSemaphoreCreateBinary();
    done = xSemaphoreCreateBinary();
    xTaskCreatePinnedToCore(second_core, "cubo1", 4096, NULL, uxTaskPriorityGet(NULL), NULL, 1);
    void *ext = heap_caps_malloc((size_t)box * box * 2, MALLOC_CAP_SPIRAM);
    const size_t malla_n = mind_cubo_mesh_work_size(mind_cubo_mesh_cube());
    void *malla = heap_caps_malloc(malla_n, MALLOC_CAP_SPIRAM);
    void *malla_in = heap_caps_malloc(malla_n, MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
    mind_cubo_mesh_t en_ram = copia(mind_cubo_mesh_cube(), MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
    mind_cubo_mesh_t en_psram = copia(mind_cubo_mesh_cube(), MALLOC_CAP_SPIRAM);
    printf("mesh: %d vertices, %d triangles, %u bytes of work memory\n", mind_cubo_mesh_cube()->nverts, mind_cubo_mesh_cube()->ntris, (unsigned)malla_n);
    const size_t internal_at_start = heap_caps_get_free_size(MALLOC_CAP_INTERNAL);
    avatar_n = mind_cubo_avatar_work_size();
    avatar_work = heap_caps_malloc(avatar_n, MALLOC_CAP_SPIRAM);
    printf("avatars: %d shapes, %u bytes of work memory in PSRAM%s\n", MIND_CUBO_AVATAR_COUNT, (unsigned)avatar_n, avatar_work ? "" : " (NOT allocated)");
    for (int round = 0;; round++) {
        printf("--- round %d\n", round);
        /* the cube as drawn, then its body as the 3D mesh (the cover map in PSRAM) */
        if (ext) bench(ext, box, "psram", -1, true);
        if (ext && malla) {
            mind_cubo_set_mesh(mind_cubo_mesh_cube(), malla, malla_n);
            bench(ext, box, "mesh", -1, true);
        }
        if (ext && malla_in) { /* ... its work memory in internal RAM */
            mind_cubo_set_mesh(mind_cubo_mesh_cube(), malla_in, malla_n);
            bench(ext, box, "meshi", ROLL, true);
        }
        if (ext && malla_in && en_ram.pos) { /* ... and the mesh's own tables out of flash, in internal RAM */
            mind_cubo_set_mesh(&en_ram, malla_in, malla_n);
            bench(ext, box, "meshr", ROLL, true);
        }
        if (ext && malla && en_psram.pos) { /* the tables and the work memory in PSRAM */
            mind_cubo_set_mesh(&en_psram, malla, malla_n);
            bench(ext, box, "meshp", ROLL, true);
        }
        mind_cubo_set_mesh(NULL, NULL, 0);
        /* the avatar shapes: every one swapped into the same work memory in PSRAM, its meshes read
         * from flash where they are (level 3: 642 vertices, 1,280 triangles) */
        if (ext && avatar_work) {
            for (int shape = 0; shape < MIND_CUBO_AVATAR_COUNT; shape++) {
                if (!mind_cubo_set_avatar(&anim, shape, avatar_work, avatar_n)) { printf("avatar %d refused\n", shape); continue; }
                avatar = shape;
                char where[16];
                snprintf(where, sizeof where, "a%02d", shape);
                printf("avatar %2d %-13s%s\n", shape, mind_cubo_avatar_name(shape), mind_cubo_avatar_self_hiding(shape) ? " (depth)" : "");
                bench(ext, box, where, TURNS, true);
                bench(ext, box, where, TALK, true);
                bench(ext, box, where, SPIN, true);
                bench(ext, box, where, DRESSED, true);
            }
            /* the baked cube (its rounder shape, 642 vertices) against the hand-built one (152): the
             * plan swaps them only within 1.25x */
            avatar = -1;
            mind_cubo_set_mesh(mind_cubo_avatar_baked_mesh(0), avatar_work, avatar_n);
            bench(ext, box, "cubeB", TURNS, true);
            bench(ext, box, "cubeB", TALK, true);
            mind_cubo_set_mesh(mind_cubo_mesh_cube(), avatar_work, avatar_n);
            bench(ext, box, "cubeH", TURNS, true);
            bench(ext, box, "cubeH", TALK, true);
            mind_cubo_set_avatar(&anim, 0, NULL, 0);
            printf("internal RAM free: %u (at start %u), PSRAM free: %u\n", (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL),
                   (unsigned)internal_at_start, (unsigned)heap_caps_get_free_size(MALLOC_CAP_SPIRAM));
        }
        vTaskDelay(pdMS_TO_TICKS(2000));
    }
    (void)mind_cubo_lv_create; (void)mind_cubo_lv_animate; (void)mind_cubo_lv_render; (void)mind_cubo_lv_set_quiet;
}
