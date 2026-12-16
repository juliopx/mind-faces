/*
 * mind_cubo on LVGL 9: the cube in an object that draws its buffer (RGB565, native byte order: the
 * display driver swaps if the panel needs it). Compiled only when LVGL is part of the build.
 *
 *   lv_obj_set_style_bg_color(lv_screen_active(), lv_color_black(), 0);
 *   static mind_cubo_anim_t anim;
 *   mind_cubo_anim_init(&anim, MIND_CUBO_IDLE, esp_random());
 *   lv_obj_t *cube = mind_cubo_lv_create(lv_screen_active(), mind_cubo_box_for_width(240));
 *   mind_cubo_lv_animate(cube, &anim, 33);            // ~30 fps, on LVGL's task (+ the other core)
 *   ... later, from the LVGL task (or under lvgl_port_lock): mind_cubo_anim_set_state(&anim, ...)
 */
#ifndef MIND_CUBO_LVGL_H
#define MIND_CUBO_LVGL_H

#include "lvgl.h"
#include "mind_cubo.h"

#ifdef __cplusplus
extern "C" {
#endif

/** A black object of box_px x box_px (its draw buffer from LVGL's allocator), centred on the
 *  parent (which must be black: the breath moves the frame, and the rows it leaves are not drawn);
 *  render into it. Its user data is the component's and it must never be deleted. NULL when the
 *  buffer cannot be allocated. */
lv_obj_t *mind_cubo_lv_create(lv_obj_t *parent, int box_px);

/** Renders a scene into the object and invalidates it; the breath's whole pixels move the object
 *  (style translate_y) instead of being drawn, and a frame otherwise unchanged is not drawn. On a
 *  dual-core ESP32 a worker task pinned to the other core prepares the frame's face while this one
 *  prepares its body (mind_cubo_set_helper), and takes blocks of rows too. */
void mind_cubo_lv_render(lv_obj_t *obj, const mind_cubo_scene_t *scene, const mind_cubo_glyph_t *glyph);

/** Quiet (opt-in, for battery): the breath moves in whole pixels, so with the motion's quiet
 *  mode (mind_cubo_anim_set_quiet) the frames between blinks, saccades and head moves are free. */
void mind_cubo_lv_set_quiet(bool on);

/** Holds the pose (opt-in; 0: off), for `mind_cubo_lv_thread_start`: the body is drawn again only when
 *  the idle drift has moved it `px` pixels (a third of a pixel is not seen), and the frames between
 *  draw and send only the rows of the eyes and the mouth; the breath moves by whole pixels meanwhile
 *  (`mind_cubo_swap_set_hold`). A talking face with accessories costs about half as much. */
void mind_cubo_lv_set_hold(float px);

/** Draft frames while the face moves fast (opt-in; 0: never), for `mind_cubo_lv_thread_start`: a frame
 *  that moves more than `px` pixels from the last is drawn at half its size and stretched with a
 *  bilinear filter, and the first one after the move is drawn whole (`mind_cubo_swap_set_draft`).
 *  Only where it is needed: the task times its frames. While whole frames keep up with the rate
 *  asked (`mind_cubo_lv_thread_fastest`; within a quarter of its period) every frame is drawn whole,
 *  so a bare shape turns sharp; three whole frames in a row slower than that and fast moves are
 *  drawn as drafts, as with accessories. Drafts are timed too: quick enough for a whole frame to fit
 *  (drawn in half a period, eight in a row) and it goes back to whole frames, so a move that began
 *  while the device was busy with something else (a radio starting) does not stay in drafts. Another
 *  avatar, other accessories or another rate start from whole frames. */
void mind_cubo_lv_set_draft(float px);

/** An LVGL timer that ticks `anim` by the real elapsed time and renders it every `period_ms`. */
lv_timer_t *mind_cubo_lv_animate(lv_obj_t *obj, mind_cubo_anim_t *anim, uint32_t period_ms);

#if defined(ESP_PLATFORM)
/** The same, but the drawing runs in a task of its own (both cores), never in the LVGL task: LVGL
 *  stays free to read the touch and draw the rest. Each frame: under `lock` it ticks `anim` and copies
 *  the scene (so `anim` may be changed by anyone holding the same lock), draws into the hidden one of
 *  two buffers without the lock, then under `lock` switches them and invalidates what changed. Not to
 *  be mixed with `mind_cubo_lv_render` or `mind_cubo_lv_animate`. Call it with the lock held. */
bool mind_cubo_lv_thread_start(lv_obj_t *obj, mind_cubo_anim_t *anim, uint32_t period_ms,
                               void (*lock)(void), void (*unlock)(void));
/** Frames by motion: the faster something on the cube moves (a roll, the spin, the head, the eyes,
 *  a blink, the mouth), the shorter the period, down to `fastest_ms`; quiet, the task's own period.
 *  0: always the task's period. Spinning or settling from a spin always gets `fastest_ms`. */
void mind_cubo_lv_thread_fastest(uint32_t fastest_ms);
/** The body's shape (mind_cubo_set_avatar, mind_cubo_anim.h) for the cube the task draws. The task draws the rows
 *  without the lock, so a shape set from another task could change the mesh under them: this one asks the task, and
 *  it puts the shape on between two frames, the motion's and the renderer's together (paused, when it resumes).
 *  Call it with the lock held, as for any change of `anim`. Before the task starts it is mind_cubo_set_avatar. Once
 *  it runs, `work` must fit every shape (mind_cubo_avatar_work_size bytes, kept while it is drawn) and `anim` must be
 *  the task's: false otherwise, and nothing changes. */
bool mind_cubo_lv_thread_set_avatar(mind_cubo_anim_t *anim, int shape, void *work, size_t work_bytes);
/** Paused, the task draws nothing (the screen is off, or something covers the cube). */
void mind_cubo_lv_thread_pause(bool paused);
/** What the task did since the last call (and resets it): turns of the loop, frames drawn, and the
 *  microseconds spent ticking (the wait for the lock included), drawing, and switching buffers: the
 *  wait until LVGL lets go of the shown one (it only reads it under the lock). Inside `us_render`,
 *  `us_prepare` is the frame's preparation (one core; the rows share both); inside `us_present`,
 *  `us_lock` is the wait for the lock and `us_unlock` the time from giving it back until the task
 *  runs again: LVGL's task, woken by the invalidation and above this one, often draws the frame on
 *  this core first (8-16 ms on the watch, the other core idle). `drafts`, of the frames drawn, the
 *  ones drawn as drafts (`mind_cubo_lv_set_draft`). */
typedef struct { uint32_t ticks, drawn, us_wait, us_render, us_present, us_max, us_prepare, us_lock, us_unlock, drafts; } mind_cubo_lv_stats_t;
void mind_cubo_lv_thread_stats(mind_cubo_lv_stats_t *out);
#endif

#ifdef __cplusplus
}
#endif

#endif /* MIND_CUBO_LVGL_H */
