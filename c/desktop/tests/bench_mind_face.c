/*
 * Cost of a frame through the library, one thread: ms per mind_face_advance (the motion, the drawing
 * and, with blur, the sums) at several sizes, for three scenes, with motion blur off, 4 and 8.
 *   rest:      idle, breathing and blinking
 *   talking:   speaking, the mouth from a level that changes every frame
 *   mid-roll:  the cube rolling between states the whole time (the light and shade on)
 *   glasses:   talking in glasses and a moustache (gafas, manillar: the most face accessory shapes)
 *   dressed:   the worst dressed: bola (the mesh body, level 4) talking in a top hat, a scarf,
 *              sunglasses and a moustache, a state turn every 960 ms (a mesh body only: up to 640 px)
 *   usage: bench_mind_face [frames] [size ...]
 */
#define _POSIX_C_SOURCE 200809L /* clock_gettime */
#include "mind_cubo.h"
#include "mind_face.h"

#include <stdio.h>
#include <stdlib.h>
#include <time.h>

static double now_ms(void)
{
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return (double)t.tv_sec * 1e3 + (double)t.tv_nsec / 1e6;
}

enum { REST, TALKING, ROLLING, GLASSES, DRESSED, SCENES };
static const char *const SCENE_NAMES[SCENES] = {"rest", "talking", "mid-roll", "glasses", "dressed"};

static void wear(mind_face *f, const char *id)
{
    const int index = mind_cubo_accessory_index(id);
    mind_face_set_accessory(f, mind_cubo_accessory_slot(index), index, 0xffffffffu);
}

static double run(int size, int scene, int blur, int frames)
{
    mind_face_config c = mind_face_default_config();
    c.size = size;
    c.motion_blur = blur;
    const int talks = scene == TALKING || scene == GLASSES || scene == DRESSED;
    c.state = talks ? MIND_FACE_SPEAKING : MIND_FACE_IDLE;
    mind_face *f = mind_face_create(&c);
    if (!f) return -1;
    if (scene == GLASSES) { wear(f, "gafas"); wear(f, "manillar"); }
    if (scene == DRESSED) {
        if (!mind_face_set_avatar(f, mind_cubo_avatar_index("bola"))) { mind_face_destroy(f); return -1; }
        wear(f, "copa"); wear(f, "bufanda"); wear(f, "gafasdesol"); wear(f, "manillar");
    }
    for (int i = 0; i < 30; i++) mind_face_advance(f, 16); /* settle */
    static const mind_face_state ROLL[2] = {MIND_FACE_THINKING, MIND_FACE_LISTENING};
    double total = 0;
    for (int i = 0; i < frames; i++) {
        if (talks) mind_face_set_level(f, 0.5f + 0.5f * (float)((i * 37) % 11) / 10.0f);
        if (scene == ROLLING && i % 20 == 0) mind_face_set_state(f, ROLL[(i / 20) & 1]); /* a roll every 320 ms */
        if (scene == DRESSED && i % 60 == 0) mind_face_set_state(f, i % 120 ? MIND_FACE_LISTENING : MIND_FACE_SPEAKING);
        const double t0 = now_ms();
        mind_face_advance(f, 16);
        total += now_ms() - t0;
    }
    mind_face_destroy(f);
    return total / frames;
}

int main(int argc, char **argv)
{
    const int frames = argc > 1 ? atoi(argv[1]) : 120;
    int sizes[8] = {256, 512, MIND_FACE_MAX_SIZE}, nsizes = 3;
    if (argc > 2) {
        nsizes = 0;
        for (int i = 2; i < argc && nsizes < 8; i++) sizes[nsizes++] = atoi(argv[i]);
    }
    static const int BLURS[3] = {1, 4, 8};
    printf("ms per advance (16 ms steps, %d frames, one thread)\n%6s %-9s %8s %8s %8s\n", frames, "size", "scene",
           "blur 1", "blur 4", "blur 8");
    for (int s = 0; s < nsizes; s++)
        for (int sc = 0; sc < SCENES; sc++) {
            printf("%6d %-9s", sizes[s], SCENE_NAMES[sc]);
            for (int b = 0; b < 3; b++) printf(" %8.3f", run(sizes[s], sc, BLURS[b], frames));
            printf("\n");
            fflush(stdout);
        }
    return 0;
}
