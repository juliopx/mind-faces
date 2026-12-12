/* Mind's face on LVGL 9 with no particular board: a 240 x 240 display whose flush only counts the
 * frames LVGL sends. To see the face, put your panel's driver in flush() (or create the display with
 * your board's support package, esp_lvgl_port, and drop the one below): the rest stays as it is. */
#include <inttypes.h>
#include <stdio.h>

#include "esp_random.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "lvgl.h"
#include "mind_cubo_lvgl.h"

#define SCREEN_PX 240
#define CUBE_PX 160                  /* the cube's width at rest; its box is larger (mind_cubo_box_for_width) */
#define BUFFER_ROWS 40               /* LVGL draws the screen in bands of this many rows */

static mind_cubo_anim_t anim;
static uint32_t flushed;

/* Your panel goes here: send the RGB565 pixels of `area` to the screen, then tell LVGL it is done. */
static void flush(lv_display_t *display, const lv_area_t *area, uint8_t *pixels)
{
    (void)area;
    (void)pixels;
    flushed++;
    lv_display_flush_ready(display);
}

static uint32_t now_ms(void) { return (uint32_t)(esp_timer_get_time() / 1000); }

/* Every three seconds another state: the cube rolls to its colour (idle, sleeping and error also put on
 * their own face). The timer runs on LVGL's task, the same one that ticks the face. */
static void next_state(lv_timer_t *timer)
{
    static const mind_cubo_state_t STATES[] = {MIND_CUBO_LISTENING, MIND_CUBO_THINKING, MIND_CUBO_SPEAKING, MIND_CUBO_IDLE};
    static unsigned next;
    (void)timer;
    mind_cubo_anim_set_state(&anim, STATES[next++ % (sizeof STATES / sizeof STATES[0])]);
}

void app_main(void)
{
    lv_init();
    lv_tick_set_cb(now_ms);
    static uint8_t buffer[SCREEN_PX * BUFFER_ROWS * 2] __attribute__((aligned(64)));
    lv_display_t *display = lv_display_create(SCREEN_PX, SCREEN_PX);
    lv_display_set_buffers(display, buffer, NULL, sizeof buffer, LV_DISPLAY_RENDER_MODE_PARTIAL);
    lv_display_set_flush_cb(display, flush);

    /* The face draws on black: the breath moves the object, and the rows it leaves are not drawn. */
    lv_obj_set_style_bg_color(lv_screen_active(), lv_color_black(), 0);
    mind_cubo_anim_init(&anim, MIND_CUBO_IDLE, esp_random());
    lv_obj_t *face = mind_cubo_lv_create(lv_screen_active(), mind_cubo_box_for_width(CUBE_PX));
    if (!face) {
        printf("mind_faces: no memory for the face's buffer\n");
        return;
    }
    mind_cubo_lv_animate(face, &anim, 33);   /* about 30 fps, ticked by the real elapsed time */
    lv_timer_create(next_state, 3000, NULL);

    int64_t last_report = esp_timer_get_time();
    for (;;) {
        uint32_t wait_ms = lv_timer_handler();
        vTaskDelay(pdMS_TO_TICKS(wait_ms < 5 ? 5 : wait_ms > 33 ? 33 : wait_ms));
        if (esp_timer_get_time() - last_report >= 1000000) {
            printf("mind_faces: %" PRIu32 " bands flushed in the last second\n", flushed);
            flushed = 0;
            last_report = esp_timer_get_time();
        }
    }
}
