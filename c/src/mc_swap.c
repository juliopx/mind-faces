/* Two buffers: the frame is drawn in the hidden one and shown by switching (see mind_cubo.h). */
#include "mc_internal.h"

#include <string.h>

enum { KEEP = 0, SWITCH, DRAWN }; /* what the next present does with the buffers */

void mind_cubo_swap_init(mind_cubo_swap_t *sw, void *buf0, void *buf1, int w, int h, int stride,
                         mind_cubo_format_t format)
{
    memset(sw, 0, sizeof *sw);
    sw->t[0] = (mind_cubo_target_t){buf0, w, h, stride, format};
    sw->t[1] = (mind_cubo_target_t){buf1, w, h, stride, format};
    mind_cubo_invalidate();
}

bool mind_cubo_swap_prepare(mind_cubo_swap_t *sw, const mind_cubo_scene_t *scene, const mind_cubo_glyph_t *glyph,
                            bool whole_px)
{
    const mind_cubo_target_t *shown = &sw->t[sw->shown], *hidden = &sw->t[!sw->shown];
    const int box = shown->w < shown->h ? shown->w : shown->h, cx = shown->w / 2, cy = shown->h / 2;
    sw->next = KEEP;
    sw->next_dy = 0;
    if (!scene) return false;
    mind_cubo_scene_t s;
    sw->next_dy = mc_split_breath(scene, box, whole_px, &s);
    /* the same frame as on the screen: only the breath's whole rows may change */
    if (mc_frame_held(&s, glyph, shown, box, cx, cy)) return false;
    if (mc_frame_held(&s, glyph, hidden, box, cx, cy)) {
        sw->next = SWITCH; /* the hidden buffer has it already */
        return false;
    }
    /* the shown buffer has this body and the hidden one another (the body was drawn again last frame):
     * a copy, and only the face's rows are left to draw */
    mc_frame_catch_up(&s, shown, hidden);
    if (!mind_cubo_prepare(&s, glyph, hidden, box, cx, cy)) return false;
    sw->known[!sw->shown] = false;
    sw->next = DRAWN;
    return true;
}

bool mind_cubo_swap_pending(const mind_cubo_swap_t *sw) { return sw->next != KEEP || sw->next_dy != sw->dy; }

/* Grows r to hold what buffer i shows at the breath dy. False: not known. */
static bool grow(const mind_cubo_swap_t *sw, int i, int dy, int r[4])
{
    if (!sw->known[i]) return false;
    const int *b = sw->bounds[i];
    if (b[0] < r[0]) r[0] = b[0];
    if (b[1] + dy < r[1]) r[1] = b[1] + dy;
    if (b[2] > r[2]) r[2] = b[2];
    if (b[3] + dy > r[3]) r[3] = b[3] + dy;
    return true;
}

bool mind_cubo_swap_present(mind_cubo_swap_t *sw, int area[4])
{
    if (!mind_cubo_swap_pending(sw)) return false;
    const int w = sw->t[0].w, h = sw->t[0].h, old = sw->shown, old_dy = sw->dy;
    if (sw->next == DRAWN) {
        int *b = sw->bounds[!old];
        sw->known[!old] = mind_cubo_bounds(&sw->t[!old], &b[0], &b[1], &b[2], &b[3]);
    }
    if (sw->next != KEEP) sw->shown = !old;
    sw->dy = sw->next_dy;
    sw->next = KEEP;
    int r[4] = {w, h, 0, 0};
    if (!grow(sw, old, old_dy, r) || !grow(sw, sw->shown, sw->dy, r)) {
        r[0] = r[1] = 0;
        r[2] = w; r[3] = h;
    }
    area[0] = r[0] < 0 ? 0 : r[0]; area[1] = r[1] < 0 ? 0 : r[1];
    area[2] = r[2] > w ? w : r[2]; area[3] = r[3] > h ? h : r[3];
    /* the other buffer over the same body, at the same breath: only where the face changed */
    int c[4];
    if (sw->shown != old && old_dy == sw->dy
        && mind_cubo_frames_differ(&sw->t[old], &sw->t[sw->shown], &c[0], &c[1], &c[2], &c[3])) {
        c[1] += sw->dy; c[3] += sw->dy;
        if (c[0] > area[0]) area[0] = c[0];
        if (c[1] > area[1]) area[1] = c[1];
        if (c[2] < area[2]) area[2] = c[2];
        if (c[3] < area[3]) area[3] = c[3];
    }
    return area[0] < area[2] && area[1] < area[3];
}

uint32_t mc_frame_wake(uint32_t now, uint32_t wake, uint32_t period)
{
    return now - wake < period ? wake : now + 1 - period;
}

uint32_t mc_frame_chain(uint32_t now, uint32_t wake, uint32_t period)
{
    return now - wake < 2 * period ? wake + period : now - period;
}
