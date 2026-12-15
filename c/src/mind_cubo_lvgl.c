/* mind_cubo on LVGL 9 (see mind_cubo_lvgl.h). */
#include "mind_cubo_lvgl.h"
#include "mc_internal.h"

#if defined(ESP_PLATFORM)
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "freertos/idf_additions.h"
#include "esp_heap_caps.h"
#endif

static bool whole_px; /* quiet: the breath in whole pixels */

/* The object: one or two buffers (the second, when the drawing thread starts). */
typedef struct {
    lv_draw_buf_t *buf[2];
    mind_cubo_swap_t sw;        /* which is shown, and the breath's rows */
} cubo_t;

#if defined(ESP_PLATFORM) && !defined(CONFIG_FREERTOS_UNICORE)
/* Both cores take blocks of rows from one counter, so the one with more time draws more. Before the
 * rows, the worker prepares the frame's face while this core prepares its body (mind_cubo_set_helper). */
#define ROWS 8
static SemaphoreHandle_t go, done;
static const mind_cubo_target_t *job;
static int next_row, last_row;
static mind_cubo_job_t side; /* the preparation's job for the worker; NULL: the rows */
static void *side_arg;

static void draw_rows(void)
{
    const mind_cubo_target_t *t = job;
    for (;;) {
        int y = __atomic_fetch_add(&next_row, ROWS, __ATOMIC_RELAXED);
        if (y >= last_row) return;
        mind_cubo_render_rows(t, y, y + ROWS < last_row ? y + ROWS : last_row);
    }
}

static void worker(void *arg)
{
    for (;;) {
        xSemaphoreTake(go, portMAX_DELAY);
        if (side) side(side_arg);
        else draw_rows();
        xSemaphoreGive(done);
    }
}

static void side_run(mind_cubo_job_t fn, void *arg)
{
    side = fn; side_arg = arg;
    xSemaphoreGive(go); /* the semaphore publishes the job */
}

static void side_wait(void)
{
    /* taken back: the worker never woke (its core was busy), and the job is done here */
    if (xSemaphoreTake(go, 0) == pdTRUE) side(side_arg);
    else xSemaphoreTake(done, portMAX_DELAY);
    side = NULL;
}

static bool two_cores(void)
{
    static int state; /* 0 not tried, 1 running, -1 unavailable */
    if (state == 0) {
        go = xSemaphoreCreateBinary();
        done = xSemaphoreCreateBinary();
        int core = 1 - xPortGetCoreID();
        state = go && done && xTaskCreatePinnedToCoreWithCaps(worker, "mind_cubo", 4096, NULL,
                                                      uxTaskPriorityGet(NULL), NULL, core, MALLOC_CAP_SPIRAM) == pdPASS ? 1 : -1;
        if (state > 0) mind_cubo_set_helper(side_run, side_wait);
    }
    return state > 0;
}
#endif

/* The rows of the prepared frame: all, or the few where the face changed (mind_cubo_frame_rows). */
static void render_frame(const mind_cubo_target_t *t)
{
    int y0 = 0, y1 = t->h;
    mind_cubo_frame_rows(t, &y0, &y1);
    if (y0 >= y1) return;
#if defined(ESP_PLATFORM) && !defined(CONFIG_FREERTOS_UNICORE)
    if (two_cores()) {
        job = t;
        last_row = y1;
        __atomic_store_n(&next_row, y0, __ATOMIC_RELAXED);
        xSemaphoreGive(go);                          /* the semaphore publishes the job */
        draw_rows();
        /* taken back: the worker never woke (its core was busy) and there is nobody to wait for */
        if (xSemaphoreTake(go, 0) != pdTRUE) xSemaphoreTake(done, portMAX_DELAY);
        return;
    }
#endif
    mind_cubo_render_rows(t, y0, y1);
}

static void render_into(lv_obj_t *obj, const mind_cubo_scene_t *scene, const mind_cubo_glyph_t *glyph)
{
    const mind_cubo_target_t *t = &((cubo_t *)lv_obj_get_user_data(obj))->sw.t[0];
    int dy = 0;
    /* the breath's whole pixels move the object; only the rest is drawn (and nothing at all when
     * the frame is otherwise the same) */
    if (mind_cubo_prepare_breath(scene, glyph, t, t->w, t->w / 2, t->h / 2, whole_px, &dy)) {
        int y0 = 0, y1 = t->h;
        mind_cubo_frame_rows(t, &y0, &y1);
        render_frame(t);
        if (y0 < y1) {                               /* only the rows drawn again */
            lv_area_t a;
            lv_obj_get_coords(obj, &a);
            a.y2 = a.y1 + y1 - 1; a.y1 += y0;
            lv_obj_invalidate_area(obj, &a);
        }
    }
    if (lv_obj_get_style_translate_y(obj, LV_PART_MAIN) != dy) lv_obj_set_style_translate_y(obj, dy, 0);
}

static void on_draw(lv_event_t *e)
{
    lv_obj_t *obj = lv_event_get_current_target_obj(e);
    const cubo_t *c = lv_event_get_user_data(e);
    lv_draw_image_dsc_t d;
    lv_draw_image_dsc_init(&d);
    d.base.layer = lv_event_get_layer(e);
    lv_obj_init_draw_image_dsc(obj, LV_PART_MAIN, &d);
    d.src = c->buf[c->sw.shown];
    lv_area_t a;
    lv_obj_get_coords(obj, &a);
    a.y1 += c->sw.dy; a.y2 += c->sw.dy;              /* clipped to the object */
    lv_draw_image(d.base.layer, &d, &a);
}

/* Nothing needs drawing under the frame. Before the base class, which would say the contrary (the
 * object has no background), and instead of it. */
static void on_cover(lv_event_t *e)
{
    lv_obj_t *obj = lv_event_get_current_target_obj(e);
    const cubo_t *c = lv_event_get_user_data(e);
    const lv_area_t *q = lv_event_get_cover_area(e);
    lv_area_t a;
    lv_obj_get_coords(obj, &a);
    if (c->sw.dy > 0) a.y1 += c->sw.dy;
    else a.y2 += c->sw.dy;
    if (q->x1 < a.x1 || q->x2 > a.x2 || q->y1 < a.y1 || q->y2 > a.y2
        || lv_obj_get_style_opa(obj, LV_PART_MAIN) < LV_OPA_MAX || lv_obj_get_style_image_opa(obj, LV_PART_MAIN) < LV_OPA_MAX)
        lv_event_set_cover_res(e, LV_COVER_RES_NOT_COVER);
    lv_event_stop_processing(e);
}

static lv_draw_buf_t *black_buf(int box_px)
{
    lv_draw_buf_t *db = lv_draw_buf_create((uint32_t)box_px, (uint32_t)box_px, LV_COLOR_FORMAT_RGB565, 0);
    if (db) lv_draw_buf_clear(db, NULL);
    return db;
}

lv_obj_t *mind_cubo_lv_create(lv_obj_t *parent, int box_px)
{
    cubo_t *c = lv_malloc_zeroed(sizeof *c);
    if (!c) return NULL;
    c->buf[0] = black_buf(box_px);
    if (!c->buf[0]) { lv_free(c); return NULL; }
    mind_cubo_swap_init(&c->sw, c->buf[0]->data, NULL, box_px, box_px, (int)(c->buf[0]->header.stride / 2), MIND_CUBO_RGB565);
    lv_obj_t *obj = lv_obj_create(parent);
    lv_obj_remove_style_all(obj);
    lv_obj_remove_flag(obj, LV_OBJ_FLAG_CLICKABLE | LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_size(obj, box_px, box_px);
    lv_obj_center(obj);
    lv_obj_set_user_data(obj, c);
    lv_obj_add_event_cb(obj, on_draw, LV_EVENT_DRAW_MAIN, c);
    lv_obj_add_event_cb(obj, on_cover, (lv_event_code_t)(LV_EVENT_COVER_CHECK | LV_EVENT_PREPROCESS), c);
    return obj;
}

void mind_cubo_lv_render(lv_obj_t *obj, const mind_cubo_scene_t *scene, const mind_cubo_glyph_t *glyph)
{
    if (obj && scene) render_into(obj, scene, glyph);
}

void mind_cubo_lv_set_quiet(bool on) { whole_px = on; }

static float hold_px, draft_px;
void mind_cubo_lv_set_hold(float px) { hold_px = px; }
void mind_cubo_lv_set_draft(float px) { draft_px = px; }

typedef struct {
    lv_obj_t *obj;
    mind_cubo_anim_t *anim;
    uint32_t last;
} animate_ctx_t;

static void animate_cb(lv_timer_t *timer)
{
    animate_ctx_t *ctx = (animate_ctx_t *)lv_timer_get_user_data(timer);
    uint32_t now = lv_tick_get();
    uint32_t dt = lv_tick_diff(now, ctx->last);
    ctx->last = now;
    mind_cubo_anim_tick(ctx->anim, (float)dt);
    render_into(ctx->obj, mind_cubo_anim_scene(ctx->anim), mind_cubo_anim_glyph(ctx->anim));
}

#if defined(ESP_PLATFORM)
#include <string.h>
#include <math.h>

static struct {
    lv_obj_t *obj;
    cubo_t *c;
    mind_cubo_anim_t *anim;
    uint32_t period;
    volatile uint32_t fastest;                       /* the shortest period, by motion (0: fixed) */
    void (*lock)(void);
    void (*unlock)(void);
    volatile bool paused;
    TaskHandle_t task;
    /* A shape asked for while the task runs (mind_cubo_lv_thread_set_avatar), written and read under `lock`: the
     * task puts it on between two frames, because it draws the rows without the lock. */
    bool avatar_asked;
    int avatar_shape;
    void *avatar_work;
    size_t avatar_bytes;
} th;

#include "esp_timer.h"                               /* not the cycle counter: the CPU's frequency varies */
#define US(a, b) ((uint32_t)((b) - (a)))
static mind_cubo_lv_stats_t st;
void mind_cubo_lv_thread_stats(mind_cubo_lv_stats_t *out) { *out = st; memset(&st, 0, sizeof st); }

/* How far the drawing moved from one frame to the next, in box units (the box is 100 wide): the
 * cube's turn and the head at the cube's radius, the body's stretch, the face's drop and its ride on a
 * turn's wobble, the eyes, a blink, the mouth. */
static float scene_step(const mind_cubo_scene_t *a, const mind_cubo_scene_t *b)
{
    float m = 0;
    for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) m = fmaxf(m, 35 * fabsf(a->orient[i][j] - b->orient[i][j]));
    for (int i = 0; i < 3; i++) {
        m = fmaxf(m, 0.6f * fabsf(a->head[i] - b->head[i]));        /* deg at ~35 units: 0.6 units/deg */
        m = fmaxf(m, 0.4f * fabsf(a->face[i] - b->face[i]));
    }
    m = fmaxf(m, fabsf(a->face_spin[0] - b->face_spin[0]));
    m = fmaxf(m, 0.4f * fmaxf(fabsf(a->face_spin[1] - b->face_spin[1]), fabsf(a->face_spin[2] - b->face_spin[2])));
    for (int i = 0; i < 2; i++) m = fmaxf(m, 0.5f * fmaxf(fabsf(a->look_l[i] - b->look_l[i]), fabsf(a->look_r[i] - b->look_r[i])));
    m = fmaxf(m, 10 * fabsf(a->blink - b->blink));                  /* the eye, about 10 units tall */
    m = fmaxf(m, 6 * fmaxf(fabsf(a->mouth_open - b->mouth_open), fabsf(a->mouth_press - b->mouth_press)));
    m = fmaxf(m, fabsf(a->breath - b->breath));
    m = fmaxf(m, 40 * fabsf(a->stretch_m1 - b->stretch_m1));              /* the body's height, ~40 units out */
    for (int i = 0; i < 3; i++)                                      /* the face's ride on the wobble, at its depth */
        m = fmaxf(m, 28 * fabsf(a->face_turn[i] * a->face_turn[3] - b->face_turn[i] * b->face_turn[3]));
    return m;
}

/* The period for the next frame: enough frames that nothing jumps more than STEP_UNITS (about 6 px)
 * between two of them, from the task's period down to the fastest; quicker up than down (a blink is
 * short, and dropping back slowly avoids hunting). */
#define STEP_UNITS 1.5f
static uint32_t next_period(float step, float dt_ms, bool spin)
{
    static float fps;
    float slow = 1000.0f / th.period, fast = 1000.0f / th.fastest;
    float want = spin ? fast : (dt_ms > 0 ? step / dt_ms * 1000.0f / STEP_UNITS : slow);
    want = fminf(fast, fmaxf(slow, want));
    fps = want > fps ? want : fps + (want - fps) * 0.15f;
    return (uint32_t)(1000.0f / fmaxf(slow, fps) + 0.5f);
}

static void thread_task(void *arg)
{
    static mind_cubo_scene_t scene, before;
    uint32_t period_now = th.period;
    mind_cubo_glyph_t *glyph = heap_caps_malloc(sizeof *glyph, MALLOC_CAP_SPIRAM);
    mind_cubo_swap_t *sw = &th.c->sw;
    TickType_t last = xTaskGetTickCount();
    TickType_t wake = xTaskGetTickCount();
    bool taken = false;                              /* this frame's scene was taken as the last one was shown */
    bool spin = false;
    bool slow = false;                               /* whole frames do not reach the rate asked (mc_frame_slow) */
    uint32_t whole_best = 0;                         /* the quickest whole frame, of whole_seen */
    uint8_t whole_seen = 0;
    uint32_t slow_of = 0;                            /* ... of what: the avatar, what it wears and that rate */
    uint32_t avatars = 0;
    float dt = 0;
    for (;;) {
        int64_t c0 = esp_timer_get_time();
        if (!taken) {
            if (th.paused) { ulTaskNotifyTake(pdTRUE, portMAX_DELAY); wake = xTaskGetTickCount(); }   // without waking the chip
            else {
                uint32_t p = th.fastest ? period_now : th.period;
                wake = mc_frame_wake(xTaskGetTickCount(), wake, pdMS_TO_TICKS(p));   /* behind: a tick from now */
                vTaskDelayUntil(&wake, pdMS_TO_TICKS(p));
            }
            TickType_t now = xTaskGetTickCount();
            dt = (float)pdTICKS_TO_MS(now - last);
            last = now;
            if (th.paused || !glyph) continue;
            c0 = esp_timer_get_time();
            th.lock();                               /* tick and copy the scene: short */
            if (th.avatar_asked) {                   /* no row is being drawn now: the mesh may change */
                th.avatar_asked = false;
                mind_cubo_set_avatar(th.anim, th.avatar_shape, th.avatar_work, th.avatar_bytes);
                avatars++;
            }
            mind_cubo_anim_tick(th.anim, dt);
            before = scene;
            scene = *mind_cubo_anim_scene(th.anim);
            spin = mind_cubo_anim_spin_moving(th.anim);
            memcpy(glyph, mind_cubo_anim_glyph(th.anim), sizeof *glyph);
            th.unlock();
        }
        taken = false;
        if (th.fastest) period_now = next_period(scene_step(&before, &scene), dt, spin);
        int64_t c1 = esp_timer_get_time();
        /* LVGL reads the buffers only under the lock and only the shown one: the hidden one is free */
        mind_cubo_swap_set_hold(sw, hold_px);
        /* Drafts only where whole frames are too slow. Another avatar, other accessories or another
         * rate: not known, so its first frames are drawn whole and timed. */
        const uint32_t period_us = 1000u * (th.fastest ? th.fastest : th.period);
        const mind_cubo_dress_t *d = &scene.dress;
        const uint32_t of = ((avatars * 31u + d->eyes) * 31u + d->face) * 961u + d->head * 31u + d->neck + period_us * 29791u;
        if (of != slow_of) { slow_of = of; slow = false; whole_best = 0; whole_seen = 0; }
        mind_cubo_swap_set_draft(sw, slow ? draft_px : 0);
        bool drawn = mind_cubo_swap_prepare(sw, &scene, glyph, whole_px);
        const int kind = drawn ? mc_frame_kind() : MC_FRAME_PART;
        int64_t c1p = esp_timer_get_time();
        if (drawn) {
            render_frame(&sw->t[!sw->shown]);
            mind_cubo_finish(&sw->t[!sw->shown]);    /* a draft: stretched here, not under the lock */
        }
        int64_t c2 = esp_timer_get_time(), c2l = c2, c2u = c2;
        if (mind_cubo_swap_pending(sw)) {
            th.lock();                               /* switch, and redraw only what changes */
            c2l = esp_timer_get_time();
            int u[4];
            if (mind_cubo_swap_present(sw, u)) {
                lv_area_t c, a;
                lv_obj_get_coords(th.obj, &c);
                a.x1 = c.x1 + u[0]; a.y1 = c.y1 + u[1]; a.x2 = c.x1 + u[2] - 1; a.y2 = c.y1 + u[3] - 1;
                lv_obj_invalidate_area(th.obj, &a);
            }
            /* Behind (the next frame is due): its scene is taken here, with the lock in hand. LVGL's
             * task, woken by the invalidation, keeps the lock while it sends this frame to the panel;
             * the next one is drawn meanwhile instead of waiting for the lock to tick. */
            TickType_t now = xTaskGetTickCount();
            const TickType_t period = pdMS_TO_TICKS(th.fastest ? period_now : th.period);
            if (!th.paused && !th.avatar_asked && (TickType_t)(now - wake) >= period) {
                dt = (float)pdTICKS_TO_MS(now - last);
                last = now;
                wake = mc_frame_chain(now, wake, period);   /* quick frames after a slow one make up for it */
                mind_cubo_anim_tick(th.anim, dt);
                before = scene;
                scene = *mind_cubo_anim_scene(th.anim);
                spin = mind_cubo_anim_spin_moving(th.anim);
                memcpy(glyph, mind_cubo_anim_glyph(th.anim), sizeof *glyph);
                taken = true;
            }
            c2u = esp_timer_get_time();
            th.unlock();                             /* LVGL's task, woken by the invalidation, may draw first */
        }
        int64_t c3 = esp_timer_get_time();
        uint32_t tot = US(c0, c3);
        /* a whole frame says whether the rate asked is within reach without drafts */
        if (kind == MC_FRAME_WHOLE) slow = mc_frame_slow(&whole_best, &whole_seen, tot, period_us);
        st.ticks++; st.drawn += drawn; st.drafts += kind == MC_FRAME_DRAFT; st.us_wait += US(c0, c1); st.us_render += US(c1, c2); st.us_present += US(c2, c3);
        st.us_prepare += US(c1, c1p); st.us_lock += US(c2, c2l); st.us_unlock += US(c2u, c3);
        if (tot > st.us_max) st.us_max = tot;
    }
}

bool mind_cubo_lv_thread_start(lv_obj_t *obj, mind_cubo_anim_t *anim, uint32_t period_ms,
                               void (*lock)(void), void (*unlock)(void))
{
    cubo_t *c = obj ? lv_obj_get_user_data(obj) : NULL;
    if (!c) return false;
    const mind_cubo_target_t t = c->sw.t[0];
    if (!c->buf[1]) c->buf[1] = black_buf(t.w);
    if (!c->buf[1]) return false;
    mind_cubo_swap_init(&c->sw, t.buf, c->buf[1]->data, t.w, t.h, t.stride, t.format);
    th.obj = obj; th.c = c; th.anim = anim; th.period = period_ms; th.lock = lock; th.unlock = unlock;
    /* below the LVGL task, so the touch and the rest of the screen always go first */
    return xTaskCreatePinnedToCoreWithCaps(thread_task, "cubo", 6144, NULL, 3, &th.task, 1, MALLOC_CAP_SPIRAM) == pdPASS;
}

void mind_cubo_lv_thread_fastest(uint32_t fastest_ms) { th.fastest = fastest_ms; }

bool mind_cubo_lv_thread_set_avatar(mind_cubo_anim_t *anim, int shape, void *work, size_t work_bytes)
{
    if (!th.task) return mind_cubo_set_avatar(anim, shape, work, work_bytes);
    if (anim != th.anim || !work || work_bytes < mind_cubo_avatar_work_size()) return false;
    th.avatar_shape = shape; th.avatar_work = work; th.avatar_bytes = work_bytes;
    th.avatar_asked = true;
    return true;
}

void mind_cubo_lv_thread_pause(bool paused)
{
    th.paused = paused;
    if (!paused && th.task) xTaskNotifyGive(th.task);
}
#endif

lv_timer_t *mind_cubo_lv_animate(lv_obj_t *obj, mind_cubo_anim_t *anim, uint32_t period_ms)
{
    static animate_ctx_t ctx; /* one animated cube */
    ctx.obj = obj;
    ctx.anim = anim;
    ctx.last = lv_tick_get();
    return lv_timer_create(animate_cb, period_ms, &ctx);
}
