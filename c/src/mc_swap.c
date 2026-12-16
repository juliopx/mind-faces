/* Two buffers: the frame is drawn in the hidden one and shown by switching (see mind_cubo.h). */
#include "mc_internal.h"

#include <math.h>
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

void mind_cubo_swap_set_hold(mind_cubo_swap_t *sw, float px) { sw->hold = px > 0 ? px : 0; }
void mind_cubo_swap_set_draft(mind_cubo_swap_t *sw, float px) { sw->draft = px > 0 ? px : 0; }

/* What moves fast on a face that keeps still: the eyes, the mouth, the moustache that talks with it,
 * a monocle's cord and the face's fade. A held pose follows them at every frame. */
static void features(mind_cubo_scene_t *to, const mind_cubo_scene_t *from)
{
    memcpy(to->look_l, from->look_l, sizeof to->look_l);
    memcpy(to->look_r, from->look_r, sizeof to->look_r);
    to->blink = from->blink;
    to->mouth_open = from->mouth_open; to->mouth_press = from->mouth_press;
    to->face_opacity = from->face_opacity;
    memcpy(to->dress.moustache, from->dress.moustache, sizeof to->dress.moustache);
    to->dress.sway = from->dress.sway;
}

/* The pose: what drifts slowly (the body's and the face's turns, the stretch, the shading, what the
 * accessories ride and their sway). */
static void pose(mind_cubo_scene_t *to, const mind_cubo_scene_t *from)
{
    memcpy(to->orient, from->orient, sizeof to->orient);
    memcpy(to->head, from->head, sizeof to->head);
    memcpy(to->face, from->face, sizeof to->face);
    memcpy(to->face_spin, from->face_spin, sizeof to->face_spin);
    memcpy(to->face_turn, from->face_turn, sizeof to->face_turn);
    to->stretch_m1 = from->stretch_m1;
    to->motion = from->motion;
    memcpy(to->dress.glasses, from->dress.glasses, sizeof to->dress.glasses);
    memcpy(to->dress.ride, from->dress.ride, sizeof to->dress.ride);
    memcpy(to->dress.hat_sway, from->dress.hat_sway, sizeof to->dress.hat_sway);
    to->dress.hat_stretch_m1 = from->dress.hat_stretch_m1;
}

/* A value's move times what it moves on the screen (box units a unit); not a number: far. */
static inline float far(float m, float a, float b, float units)
{
    const float d = fabsf(a - b) * units;
    return d == d ? (d > m ? d : m) : INFINITY;
}

/* How far the drawing moves from one pose to another, in box units (the box is 100 wide): a turn at the
 * body's radius (35) and at the face's, the stretch at the body's height, the shading as an eighth of
 * the box a whole step, the accessories at their own reach. */
static float pose_step(const mind_cubo_scene_t *a, const mind_cubo_scene_t *b)
{
    float m = 0;
    for (int i = 0; i < 3; i++) {
        for (int j = 0; j < 3; j++) {
            m = far(m, a->orient[i][j], b->orient[i][j], 35);
            m = far(m, a->dress.ride[i][j], b->dress.ride[i][j], 35);
        }
        m = far(m, a->head[i], b->head[i], 0.6f);        /* deg at ~35 units */
        m = far(m, a->face[i], b->face[i], 0.4f);
        m = far(m, a->face_spin[i], b->face_spin[i], i ? 0.4f : 1.0f);
        m = far(m, a->face_turn[i] * a->face_turn[3], b->face_turn[i] * b->face_turn[3], 28);
    }
    m = far(m, a->stretch_m1, b->stretch_m1, 40);
    m = far(m, a->motion, b->motion, 12);
    for (int i = 0; i < 7; i++) m = far(m, a->dress.glasses[i], b->dress.glasses[i], 30);
    for (int i = 0; i < 2; i++) m = far(m, a->dress.hat_sway[i], b->dress.hat_sway[i], 35); /* rad at the hat's reach */
    m = far(m, a->dress.hat_stretch_m1, b->dress.hat_stretch_m1, 40);
    return m;
}

/* Holds the pose (mind_cubo_swap_set_hold): `s`, the scene to draw (its breath's whole pixels apart),
 * keeps the pose of the last body drawn while the drawing would move less than the hold and nothing
 * but the pose, the features and the breath changed; the breath then moves by whole rows from where
 * that body was drawn. Otherwise `s` is the new pose. (No copy of a scene on the stack: the pose kept
 * takes the frame's features, which is how it is drawn.) */
static void hold(mind_cubo_swap_t *sw, const mind_cubo_scene_t *scene, mind_cubo_scene_t *s, int box, bool whole_px)
{
    const float k = (float)box / 100.0f;
    if (sw->posed && pose_step(&sw->pose, s) * k < sw->hold) {
        const float rows = (scene->breath - sw->pose.breath) * k;
        features(&sw->pose, s);
        pose(s, &sw->pose);
        s->breath = sw->pose.breath;
        if (!memcmp(s, &sw->pose, sizeof *s) && rows == rows && fabsf(rows) < 32000) {
            sw->next_dy = (int)floorf(rows + 0.5f);
            return;
        }
        sw->next_dy = mc_split_breath(scene, box, whole_px, s); /* something else changed: the scene as it is */
    }
    sw->pose = *s;
    sw->posed = true;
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
    bool draft = false;
    if (sw->draft > 0) { /* how far the drawing moved since the last frame: fast, a draft */
        draft = sw->seen && pose_step(&sw->last, &s) * ((float)box / 100.0f) > sw->draft;
        sw->last = s;
        sw->seen = true;
    }
    if (sw->hold > 0) hold(sw, scene, &s, box, whole_px);
    /* the same frame as on the screen: only the breath's whole rows may change */
    if (mc_frame_held(&s, glyph, shown, box, cx, cy)) return false;
    if (mc_frame_held(&s, glyph, hidden, box, cx, cy)) {
        sw->next = SWITCH; /* the hidden buffer has it already */
        return false;
    }
    /* the shown buffer has this body and the hidden one another (the body was drawn again last frame):
     * a copy, and only the face's rows are left to draw */
    if (!draft) mc_frame_catch_up(&s, shown, hidden);
    mind_cubo_set_draft(draft);
    const bool prepared = mind_cubo_prepare(&s, glyph, hidden, box, cx, cy);
    mind_cubo_set_draft(false);
    if (!prepared) return false;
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
        mind_cubo_finish(&sw->t[!old]); /* a draft: stretched (if the caller has not) */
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

bool mc_frame_slow(bool slow, uint8_t *run, int kind, uint32_t us, uint32_t draw_us, uint32_t period_us)
{
    if (kind == MC_FRAME_WHOLE) {
        if (us <= period_us) { *run = 0; return false; }                   /* in time: whole frames */
        if (slow || us <= period_us + period_us / 4) { *run = 0; return slow; }
        if (++*run < 3) return false;                                      /* late, but not yet three in a row */
        *run = 0;
        return true;
    }
    if (kind == MC_FRAME_DRAFT && slow) {
        if (draw_us * 2 > period_us) { *run = 0; return true; }            /* a whole one would not fit */
        if (++*run < 8) return true;
        *run = 0;
        return false;
    }
    return slow;
}
