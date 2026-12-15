/*
 * The engine's pools at the largest face (MIND_FACE_MAX_SIZE), built with its counters (MC_STATS):
 * every built-in expression in several poses (head turned, eyes aside, mouth from pressed to wide
 * open, blinking), bare and wearing a pair of face accessories (every eyewear with every moustache, in
 * turn). A full pool is not counted (the shape that did not fit is left out of it), so
 * the check asks for a quarter of each pool to spare: the edges (a shape would be dropped), the
 * tiles (a shape would be drawn unbinned: the same pixels, slower), the winding's bands (a filled path
 * would ask all its edges: the same pixels, slower) and a row's span masks (a shape would be evaluated
 * pixel by pixel: the same pixels, slower).
 */
#include "mc_internal.h"
#include "mind_face.h"

#include <stdio.h>
#include <stdlib.h>

extern int mc_stat_span_words; /* mc_render.c with MC_STATS */
#ifndef MC_SPAN_POOL
#define MC_SPAN_POOL 64 /* mc_render.c's default */
#endif

#define GLYPH_OF(name, glyph, family) glyph,

/* The n-th pair of face accessories (n mod 9: an eyewear and a moustache), at rest. */
static void dress(mind_cubo_scene_t *s, int n)
{
    static const char *const EYES[] = {"gafas", "gafasdesol", "monoculo"}, *const FACE[] = {"manillar", "morsa", "bigotito"};
    s->dress.eyes = (uint8_t)(mind_cubo_accessory_index(EYES[n % 3]) + 1);
    s->dress.face = (uint8_t)(mind_cubo_accessory_index(FACE[(n / 3) % 3]) + 1);
    for (int c = 0; c < 3; c++) s->dress.eyes_rgb[c] = s->dress.face_rgb[c] = 60;
    s->dress.glasses[1] = 1;
    s->dress.moustache[2] = 1;
}
static const char *const ALL[] = {MF_EXPRESSIONS(GLYPH_OF)};

int main(void)
{
    const int box = MIND_FACE_MAX_SIZE;
    uint8_t *buf = malloc((size_t)box * box * 4);
    if (!buf) return 1;
    mind_cubo_target_t t = {buf, box, box, box, MIND_CUBO_RGBA8888_PREMUL};
    static mind_cubo_glyph_t g;
    int most[4] = {0, 0, 0, 0}, most_wind = 0, wind_size = 0, full = 0;
    for (size_t i = 0; i < sizeof ALL / sizeof ALL[0]; i++) {
        if (!mind_cubo_glyph_set(&g, ALL[i])) continue;
        for (int v = 0; v < 12; v++) {
            mind_cubo_scene_t s;
            mind_cubo_scene_rest(&s, MIND_CUBO_IDLE);
            const int w = v % 6;
            const mind_cubo_pose_t p = {(float)w * 3 - 6, (float)w * 4 - 9, 0, 1, w & 1 ? 1.0f : -1.0f, 0.5f,
                                        (float)(w % 3) * 0.45f, (float)w / 5 * 2 - 1, 1};
            mind_cubo_scene_pose(&s, &p);
            if (v >= 6) dress(&s, (int)i + v);
            mind_cubo_invalidate();
            mind_cubo_render(&s, &g, &t, box, box / 2, box / 2);
            int now[4], wind;
            mc_pool_usage(&now[0], &now[1], &now[2], &now[3]);
            mc_pool_wind(&wind, &wind_size);
            if (wind > most_wind) most_wind = wind;
            full |= mc_pool_full();
            for (int k = 0; k < 4; k++) if (now[k] > most[k]) most[k] = now[k];
        }
    }
    free(buf);
    printf("box %d: edges %d of %d, tiles %d of %d, tile index %d of %d, shapes %d (of 28), winding bands %d of %d, span mask words %d of %d\n",
           box, most[0], MC_EDGE_POOL, most[1], MC_TILE_POOL, most[2], MC_TILE_INDEX_POOL, most[3], most_wind, wind_size, mc_stat_span_words,
           MC_SPAN_POOL);
    const int ok = !full && most[0] * 4 <= MC_EDGE_POOL * 3 && most[1] * 4 <= MC_TILE_POOL * 3 && most[2] * 4 <= MC_TILE_INDEX_POOL * 3
                   && most_wind * 4 <= wind_size * 3 && mc_stat_span_words * 4 <= MC_SPAN_POOL * 3;
    printf(ok ? "pools: a quarter or more to spare\n" : "FAIL: a pool is full at the largest face\n");
    return ok ? 0 : 1;
}
