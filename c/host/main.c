/*
 * Host harness for mind_cubo: renders the cases of a cases file to PNGs, benchmarks a frame, and
 * runs the mathematical tests.
 *
 *   cubo_host cases <cases.txt> <outdir> [box_px]
 *   cubo_host bench [box_px] [frames]
 *   cubo_host scenes [box_px]      (bench_s3's scenes, best of 5, without the spans and with them)
 *   cubo_host test
 *   cubo_host goldens <outdir> [box_px]   (the golden images: a sheet per shape, ts/tools/goldens.ts)
 *
 * A case line: `name state glyph [key=value ...]`; keys: rx ry rz (MindFace design degrees),
 * breath ex ey blink mouth amp (mind_cubo_pose_t), roll=to:p:r1:r2:r3 (a state roll at progress p,
 * the roll's three random draws), emo=glyph:p:r1:r2:r3 (an emotion roll), spin=ms (the loader's spin
 * after ms: the cube turned, stretched, the face's drop and wobble, the spin's motion). A roll's
 * variation (motion v2: its wobble, jiggle and length) takes the next nine draws, which cycle through
 * r1 r2 r3 as web/make_page.js's random does; p is the share of the turn's own (varied) length.
 */
#include "mind_cubo.h"
#include "mind_cubo_anim.h"
#include "png.h"
#include "../src/mind_faces.h" /* MF_FACE_WOBBLE_SHARE */

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#ifdef MC_STATS
extern unsigned long mc_stat_circle, mc_stat_path, mc_stat_edge, mc_stat_wind, mc_stat_hull, mc_stat_shade,
    mc_stat_px, mc_stat_run_px, mc_stat_black_px;
#endif

static const char *STATE_NAMES[] = {"idle", "listening", "thinking", "speaking", "sleeping", "error"};

static mind_cubo_state_t state_of(const char *s)
{
    for (int i = 0; i < MIND_CUBO_STATE_COUNT; i++)
        if (!strcmp(s, STATE_NAMES[i])) return (mind_cubo_state_t)i;
    fprintf(stderr, "unknown state %s\n", s);
    return MIND_CUBO_IDLE;
}

/* A roll as the web's CubeRoll draws it from three random numbers (cycled for its variation): the
 * orientation at progress p (the wobble on the left), its stretch and the face's ride on the wobble. */
static void roll_orient(float r1, float r2, float r3, float p, mind_cubo_scene_t *s, float *angle,
                        mind_cubo_turn_variation_t *v)
{
    static const float AX[3][3] = {{1, 0, 0}, {0, 1, 0}, {0, 0, 1}};
    const float r[3] = {r1, r2, r3};
    int a = (int)floorf(r2 * 3);
    if (a > 2) a = 2;
    *angle = (r1 < 0.5f ? -1.0f : 1.0f) * (r3 < 0.2f ? 3.14159265f : 3.14159265f / 2);
    float u[MIND_CUBO_TURN_DRAWS];
    for (int i = 0; i < MIND_CUBO_TURN_DRAWS; i++) u[i] = r[i % 3]; /* draws 4…12: r1 r2 r3 r1 … */
    mind_cubo_turn_variation(u, v);
    float rest[3][3], rot[3][3], rolled[3][3], wob[3][3];
    mind_cubo_rest_matrix(rest);
    mind_cubo_rot_axis(AX[a], *angle * mind_cubo_roll_ease(p), rot);
    mind_cubo_mat_mul(rest, rot, rolled);
    const float w = mind_cubo_turn_wobble(v, p);
    mind_cubo_rot_axis(v->axis, w, wob);
    mind_cubo_mat_mul(wob, rolled, s->orient);
    s->stretch_m1 = mind_cubo_turn_stretch(v, p);
    memcpy(s->face_turn, v->axis, 3 * sizeof(float));
    s->face_turn[3] = w == 0 ? 0 : MF_FACE_WOBBLE_SHARE * w;
}

/* The loader's spin after `ms` (cubeView draw with setSpin): the cube turned about the spin's
 * drifting axis in world space, stretched, the face's drop and wobble at the turn's phase, the spin's
 * motion. */
static void spin_scene(mind_cubo_scene_t *s, float ms)
{
    float rot[3][3], o[3][3];
    float turns = fmodf(ms / 5000.0f, 1.0f);
    mind_cubo_spin_turn(ms, rot);
    memcpy(o, s->orient, sizeof o);
    mind_cubo_mat_mul(rot, o, s->orient);
    s->stretch_m1 = mind_cubo_spin_stretch(ms);
    mind_cubo_face_spin(turns, s->face_spin);
    s->motion = fminf(0.5f, (360.0f / 5000.0f) * 2.4f);
}

typedef struct {
    char name[64];
    mind_cubo_scene_t scene;
    mind_cubo_glyph_t glyph;
} built_case_t;

static int build_case(char *line, built_case_t *bc)
{
    char *save = NULL;
    char *name = strtok_r(line, " \t\r\n", &save);
    char *state = strtok_r(NULL, " \t\r\n", &save);
    char *glyph = strtok_r(NULL, " \t\r\n", &save);
    if (!name || !state || !glyph || name[0] == '#') return 0;
    snprintf(bc->name, sizeof bc->name, "%s", name);
    mind_cubo_state_t st = state_of(state);
    mind_cubo_scene_rest(&bc->scene, st);
    mind_cubo_pose_t pose = {0};
    pose.amplitude = 1;
    bool posed = false;
    char glyph_now[64];
    snprintf(glyph_now, sizeof glyph_now, "%s", glyph);
    char *kv;
    float roll_p = -1, r1 = 0, r2 = 0, r3 = 0, spin_ms = -1;
    char roll_to[32] = "", emo_to[64] = "";
    while ((kv = strtok_r(NULL, " \t\r\n", &save))) {
        char *eq = strchr(kv, '=');
        if (!eq) continue;
        *eq = 0;
        const char *v = eq + 1;
        float f = strtof(v, NULL);
        if (!strcmp(kv, "rx")) { pose.rot_x = f; posed = true; }
        else if (!strcmp(kv, "ry")) { pose.rot_y = f; posed = true; }
        else if (!strcmp(kv, "rz")) { pose.rot_z = f; posed = true; }
        else if (!strcmp(kv, "breath")) { pose.breath = f; posed = true; }
        else if (!strcmp(kv, "ex")) { pose.eye_x = f; posed = true; }
        else if (!strcmp(kv, "ey")) { pose.eye_y = f; posed = true; }
        else if (!strcmp(kv, "blink")) { pose.blink = f; posed = true; }
        else if (!strcmp(kv, "mouth")) { pose.mouth = f; posed = true; }
        else if (!strcmp(kv, "amp")) { pose.amplitude = f; posed = true; }
        else if (!strcmp(kv, "spin")) spin_ms = f;
        else if (!strcmp(kv, "roll") || !strcmp(kv, "emo")) {
            char tmp[96];
            snprintf(tmp, sizeof tmp, "%s", v);
            char *s2 = NULL;
            char *to = strtok_r(tmp, ":", &s2);
            roll_p = strtof(strtok_r(NULL, ":", &s2), NULL);
            r1 = strtof(strtok_r(NULL, ":", &s2), NULL);
            r2 = strtof(strtok_r(NULL, ":", &s2), NULL);
            r3 = strtof(strtok_r(NULL, ":", &s2), NULL);
            if (!strcmp(kv, "roll")) snprintf(roll_to, sizeof roll_to, "%s", to);
            else snprintf(emo_to, sizeof emo_to, "%s", to);
        }
    }
    if (posed) mind_cubo_scene_pose(&bc->scene, &pose);
    if (spin_ms >= 0) spin_scene(&bc->scene, spin_ms);
    if (roll_p >= 0) {
        float angle;
        mind_cubo_turn_variation_t var;
        roll_orient(r1, r2, r3, roll_p, &bc->scene, &angle, &var);
        float e = mind_cubo_roll_ease(roll_p);
        if (roll_to[0]) {
            float a[3], b[3];
            mind_cubo_state_rgb(st, a);
            mind_cubo_state_rgb(state_of(roll_to), b);
            for (int i = 0; i < 3; i++) bc->scene.colour[i] = a[i] + (b[i] - a[i]) * e;
            bc->scene.motion = mind_cubo_roll_motion(roll_p, angle, 1150 * var.length);
        } else {
            float ms = (st == MIND_CUBO_SPEAKING ? 650.0f : 1000.0f) * var.length;
            bc->scene.motion = mind_cubo_roll_motion(roll_p, angle, ms);
            bc->scene.face_opacity = 1 - 0.85f * sinf(roll_p * 3.14159265f);
            if (roll_p >= 0.5f) snprintf(glyph_now, sizeof glyph_now, "%s", emo_to);
        }
    }
    mind_cubo_glyph_set(&bc->glyph, glyph_now);
    return 1;
}

static double now_ms(void)
{
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return ts.tv_sec * 1e3 + ts.tv_nsec / 1e6;
}

static int run_cases(const char *file, const char *outdir, int box)
{
    FILE *f = fopen(file, "r");
    if (!f) { perror(file); return 1; }
    char line[512];
    static built_case_t bc;
    uint8_t *rgb = malloc((size_t)box * (size_t)box * 3);
    int n = 0;
    while (fgets(line, sizeof line, f)) {
        if (!build_case(line, &bc)) continue;
        mind_cubo_target_t t = {rgb, box, box, box, MIND_CUBO_RGB888};
        memset(rgb, 0x55, (size_t)box * (size_t)box * 3); /* proves the renderer clears its box */
        mind_cubo_invalidate();
        if (getenv("F565")) { /* as the watch's screen shows it: through 16 bits */
            static uint16_t px16[640 * 640];
            mind_cubo_target_t t16 = {px16, box, box, box, MIND_CUBO_RGB565};
            memset(px16, 0, sizeof px16);
            mind_cubo_render(&bc.scene, &bc.glyph, &t16, box, box / 2, box / 2);
            for (int i = 0; i < box * box; i++) {
                const int r = px16[i] >> 11, g = (px16[i] >> 5) & 63, b = px16[i] & 31;
                rgb[i * 3] = (uint8_t)((r * 255 + 15) / 31);
                rgb[i * 3 + 1] = (uint8_t)((g * 255 + 31) / 63);
                rgb[i * 3 + 2] = (uint8_t)((b * 255 + 15) / 31);
            }
        } else
        mind_cubo_render(&bc.scene, &bc.glyph, &t, box, box / 2, box / 2);
        char path[512];
        snprintf(path, sizeof path, "%s/%s.png", outdir, bc.name);
        if (png_write_rgb(path, rgb, box, box)) { fprintf(stderr, "cannot write %s\n", path); return 1; }
        n++;
    }
    fclose(f);
    free(rgb);
    printf("rendered %d cases at box %d px\n", n, box);
    return 0;
}

static int bench(int box, int frames)
{
    static uint16_t buf[502 * 410];
    mind_cubo_target_t t = {buf, 410, 502, 410, MIND_CUBO_RGB565};
    static mind_cubo_glyph_t g;
    struct { const char *label, *glyph; float mouth, motion; } runs[] = {
        {"idle •ᴗ• (rest)", "\xE2\x80\xA2\xE1\xB4\x97\xE2\x80\xA2", 0, 0},
        {"•ᴗ• talking, head turning", "\xE2\x80\xA2\xE1\xB4\x97\xE2\x80\xA2", 1, 0},
        {"•ᴗ• mid-roll (shading)", "\xE2\x80\xA2\xE1\xB4\x97\xE2\x80\xA2", 0, 1},
        {"$_$ mouth open (worst glyph)", "$_$", 1, 0},
    };
    for (size_t r = 0; r < sizeof runs / sizeof runs[0]; r++) {
#ifdef MC_STATS
        mc_stat_circle = mc_stat_path = mc_stat_edge = mc_stat_wind = mc_stat_hull = mc_stat_shade = 0;
        mc_stat_px = mc_stat_run_px = mc_stat_black_px = 0;
#endif
        mind_cubo_glyph_set(&g, runs[r].glyph);
        mind_cubo_scene_t s;
        double t0 = now_ms();
        for (int i = 0; i < frames; i++) {
            mind_cubo_scene_rest(&s, MIND_CUBO_IDLE);
            float ph = (float)i * 0.05f;
            if (runs[r].mouth > 0 || runs[r].motion > 0) {
                mind_cubo_pose_t p = {sinf(ph) * 6, cosf(ph) * 9, 0, sinf(ph * 0.7f), 0, 0, 0,
                                      runs[r].mouth * (0.5f + 0.5f * sinf(ph * 3)), 1};
                mind_cubo_scene_pose(&s, &p);
            }
            if (runs[r].motion > 0) {
                static const float X[3] = {1, 0, 0};
                float rest[3][3], rot[3][3];
                mind_cubo_rest_matrix(rest);
                mind_cubo_rot_axis(X, 1.5707963f * (0.2f + 0.6f * (float)(i % 50) / 50.0f), rot);
                mind_cubo_mat_mul(rest, rot, s.orient);
                s.motion = 1;
            }
            mind_cubo_invalidate(); /* measure the drawing, not the identical-frame cache */
            mind_cubo_render(&s, &g, &t, box, 205, 251);
        }
        double dt = (now_ms() - t0) / frames;
        printf("%-34s box %d px (cube %d x %d): %.3f ms/frame\n", runs[r].label, box,
               mind_cubo_cube_width(box), mind_cubo_cube_height(box), dt);
#ifdef MC_STATS
        double n = frames;
        printf("   per frame: circle %.0f path %.0f edge-evals %.0f winding-edges %.0f hull-band %.0f shade-band %.0f "
               "pixels(full) %.0f pixels(run) %.0f black %.0f\n", mc_stat_circle / n, mc_stat_path / n, mc_stat_edge / n,
               mc_stat_wind / n, mc_stat_hull / n, mc_stat_shade / n, mc_stat_px / n, mc_stat_run_px / n, mc_stat_black_px / n);
#endif
    }
    return 0;
}

int cubo_tests(void);

/* A contact sheet of a motion sequence: `n` frames, one every `step` ms, in a grid. */
typedef void (*seq_fn)(mind_cubo_anim_t *a, int frame, float t);

static int sheet(const char *path, seq_fn fn, mind_cubo_state_t start, int n, int cols, float step, float warm)
{
    const int box = 300, cell = 300;
    int rows = (n + cols - 1) / cols;
    int W = cols * cell, H = rows * cell;
    uint8_t *rgb = calloc((size_t)W * H, 3), *one = calloc((size_t)box * box, 3);
    static mind_cubo_anim_t a;
    mind_cubo_anim_init(&a, start, 7);
    for (float t = 0; t < warm; t += 16) mind_cubo_anim_tick(&a, 16);
    float t = 0;
    for (int f = 0; f < n; f++) {
        fn(&a, f, t);
        mind_cubo_target_t tg = {one, box, box, box, MIND_CUBO_RGB888};
        mind_cubo_render(mind_cubo_anim_scene(&a), mind_cubo_anim_glyph(&a), &tg, box, box / 2, box / 2);
        int ox = (f % cols) * cell, oy = (f / cols) * cell;
        for (int y = 0; y < box; y++) memcpy(rgb + ((size_t)(oy + y) * W + ox) * 3, one + (size_t)y * box * 3, (size_t)box * 3);
        /* advance to the next frame in 16 ms steps (the motion at 60 Hz) */
        for (float s = 0; s < step - 1e-3f; s += 16) { mind_cubo_anim_tick(&a, step - s < 16 ? step - s : 16); t += step - s < 16 ? step - s : 16; }
    }
    int rc = png_write_rgb(path, rgb, W, H);
    free(rgb); free(one);
    return rc;
}

static void seq_roll(mind_cubo_anim_t *a, int f, float t) { (void)t; if (f == 1) mind_cubo_anim_set_state(a, MIND_CUBO_LISTENING); }
static void seq_blink(mind_cubo_anim_t *a, int f, float t) { (void)t; if (f == 1) mind_cubo_anim_blink(a); }
static void seq_talk(mind_cubo_anim_t *a, int f, float t)
{
    if (f == 0) mind_cubo_anim_set_state(a, MIND_CUBO_SPEAKING);
    /* a voice-like envelope: syllables at ~5 Hz under a slower phrase */
    float env = 0.5f + 0.5f * sinf(t * 0.0314f);
    float syl = fabsf(sinf(t * 0.016f));
    mind_cubo_anim_set_level(a, env * syl);
}
static void seq_words(mind_cubo_anim_t *a, int f, float t)
{
    (void)t;
    static const char *W[] = {"Hola,", "¡qué", "bien", "verte!", "Hoy", "he", "aprendido", "algo"};
    static char said[160];
    if (f == 0) { mind_cubo_anim_set_state(a, MIND_CUBO_SPEAKING); said[0] = 0; }
    if (f % 3 == 0 && f / 3 < 8) {
        strcat(said, W[f / 3]); strcat(said, " ");
        mind_cubo_anim_say(a, W[f / 3], said);
    }
}
static void seq_emotion(mind_cubo_anim_t *a, int f, float t) { (void)t; if (f == 1) mind_cubo_anim_set_glyph(a, "ᵔᗜᵔ"); }
static void seq_sleep(mind_cubo_anim_t *a, int f, float t) { (void)t; if (f == 1) mind_cubo_anim_set_state(a, MIND_CUBO_SLEEPING); }
static void seq_wake(mind_cubo_anim_t *a, int f, float t) { (void)t; if (f == 1) mind_cubo_anim_set_state(a, MIND_CUBO_IDLE); }
static void seq_knock(mind_cubo_anim_t *a, int f, float t) { (void)t; if (f == 1) mind_cubo_anim_set_state(a, MIND_CUBO_ERROR); }
static void seq_idle(mind_cubo_anim_t *a, int f, float t) { (void)a; (void)f; (void)t; }

static int sequences(const char *dir)
{
    char p[512];
    int rc = 0;
#define SHEET(name, fn, st, n, cols, step, warm) \
    snprintf(p, sizeof p, "%s/%s.png", dir, name); rc |= sheet(p, fn, st, n, cols, step, warm);
    SHEET("seq_roll_idle_to_listening", seq_roll, MIND_CUBO_IDLE, 12, 6, 100, 500)
    SHEET("seq_blink", seq_blink, MIND_CUBO_IDLE, 12, 6, 16, 300)
    SHEET("seq_talk_level", seq_talk, MIND_CUBO_IDLE, 12, 6, 66, 300)
    SHEET("seq_talk_words", seq_words, MIND_CUBO_IDLE, 24, 6, 80, 300)
    SHEET("seq_emotion_roll", seq_emotion, MIND_CUBO_IDLE, 12, 6, 90, 300)
    SHEET("seq_sleep", seq_sleep, MIND_CUBO_IDLE, 12, 6, 250, 300)
    SHEET("seq_wake", seq_wake, MIND_CUBO_SLEEPING, 12, 6, 120, 2000)
    SHEET("seq_knock", seq_knock, MIND_CUBO_IDLE, 12, 6, 100, 300)
    SHEET("seq_idle_life", seq_idle, MIND_CUBO_IDLE, 24, 6, 400, 300)
#undef SHEET
    printf("sequences written to %s\n", dir);
    return rc;
}

/* bench_s3's scenes on the host (one core, 90 frames each, through the breath split, the dirty
 * clear as on the watch): the best of 5 runs per drawn frame, without the spans and with them, and
 * whether every frame came out the same. */
static mind_cubo_anim_t sc_anim;
enum { SC_IDLE, SC_QUIET, SC_BREATH, SC_BREATH_PX, SC_TALK, SC_ROLL, SC_WORST, SC_SPIN, SC_N };
static const char *SC_LABELS[] = {"idle (exact)", "idle (quiet)", "breath only", "breath (px)", "talking", "roll", "$_$ talking", "spinning"};

static void sc_scene(int run)
{
    mind_cubo_anim_init(&sc_anim, MIND_CUBO_IDLE, 1);
    mind_cubo_anim_set_quiet(&sc_anim, run == SC_QUIET);
    for (int i = 0; i < 60; i++) mind_cubo_anim_tick(&sc_anim, 33);
    if (run == SC_TALK) mind_cubo_anim_set_state(&sc_anim, MIND_CUBO_SPEAKING);
    if (run == SC_SPIN) mind_cubo_anim_set_spin(&sc_anim, true);
    if (run == SC_ROLL) mind_cubo_anim_set_glyph(&sc_anim, "\xE1\xB5\x94\xE1\x97\x9C\xE1\xB5\x94");
    if (run == SC_WORST) {
        mind_cubo_anim_set_glyph(&sc_anim, "$_$");
        for (int i = 0; i < 60; i++) mind_cubo_anim_tick(&sc_anim, 33);
        mind_cubo_anim_set_state(&sc_anim, MIND_CUBO_SPEAKING);
    }
    if (run == SC_TALK || run == SC_WORST) for (int i = 0; i < 40; i++) mind_cubo_anim_tick(&sc_anim, 33);
}

static void sc_step(int run, int i)
{
    if (run == SC_BREATH || run == SC_BREATH_PX) {
        mind_cubo_scene_t *s = (mind_cubo_scene_t *)mind_cubo_anim_scene(&sc_anim);
        s->breath = 2.79f * sinf((float)i * 0.13f);
        return;
    }
    if (run == SC_TALK || run == SC_WORST) mind_cubo_anim_set_level(&sc_anim, 0.5f + 0.5f * sinf((float)i * 0.9f));
    if (run == SC_ROLL && i % 35 == 0)
        mind_cubo_anim_set_glyph(&sc_anim, i % 70 ? "\xE2\x80\xA2\xE1\xB4\x97\xE2\x80\xA2" : "\xE1\xB5\x94\xE1\x97\x9C\xE1\xB5\x94");
    mind_cubo_anim_tick(&sc_anim, 1000.0f / 30);
}

static int scenes(int box)
{
    enum { N = 90 };
    static uint16_t buf[640 * 640];
    static uint64_t hash[SC_N][N];
    if (box < 16 || box > 640) return 2;
    mind_cubo_target_t t = {buf, box, box, box, MIND_CUBO_RGB565};
    int same = 1;
    for (int run = 0; run < SC_N; run++) {
        double best[2] = {1e9, 1e9};
        int drawn = 0;
        for (int sp = 0; sp < 2; sp++) {
            mind_cubo_set_spans(sp);
            for (int rep = 0; rep < 5; rep++) {
                memset(buf, 0, sizeof buf);
                mind_cubo_invalidate();
                sc_scene(run);
                double sum = 0;
                drawn = 0;
                for (int i = 0; i < N; i++) {
                    sc_step(run, i);
                    int dy;
                    double t0 = now_ms();
                    drawn += mind_cubo_render_breath(mind_cubo_anim_scene(&sc_anim), mind_cubo_anim_glyph(&sc_anim), &t, box,
                                                     box / 2, box / 2, run == SC_QUIET || run == SC_BREATH_PX, &dy);
                    sum += now_ms() - t0;
                    if (rep == 0) {
                        uint64_t h = 1469598103934665603ull;
                        for (int q = 0; q < box * box; q++) h = (h ^ buf[q]) * 1099511628211ull;
                        if (!sp) hash[run][i] = h;
                        else if (h != hash[run][i]) same = 0;
                    }
                }
                if (sum < best[sp]) best[sp] = sum;
            }
        }
        int d = drawn ? drawn : 1;
        printf("%-13s box %d: %.3f -> %.3f ms per drawn frame (%+.0f%%), drawn %d/%d\n", SC_LABELS[run], box, best[0] / d,
               best[1] / d, 100 * (best[1] / best[0] - 1), drawn, N);
    }
    mind_cubo_set_spans(true);
    printf("spans %s\n", same ? "on = off, every frame the same pixels" : "DIFFER");
    return same ? 0 : 1;
}

/* ── The avatar shapes (block D) ─────────────────────────────────────────────────────────────── */

/* Each shape through a turn (a state change, so a spin for the spinners, a roll for the cube and
 * cojín), talking, at `box`: ms per frame, mean and worst, every frame drawn afresh. */
static int bench_avatars(int box, int frames)
{
    static uint16_t buf[502 * 410];
    mind_cubo_target_t t = {buf, 410, 502, 410, MIND_CUBO_RGB565};
    const size_t need = mind_cubo_avatar_work_size();
    void *work = malloc(need);
    static mind_cubo_anim_t a;
    printf("avatar work memory: %zu bytes\n", need);
    for (int shape = 0; shape < MIND_CUBO_AVATAR_COUNT; shape++) {
        mind_cubo_anim_init(&a, MIND_CUBO_IDLE, 1);
        if (!mind_cubo_set_avatar(&a, shape, work, need)) { printf("shape %d refused\n", shape); return 1; }
        double sum = 0, worst = 0;
        for (int i = 0; i < frames; i++) {
            if (i % 120 == 0) mind_cubo_anim_set_state(&a, (mind_cubo_state_t)(1 + (i / 120) % 3));
            if (i % 120 == 40) mind_cubo_anim_say(&a, "hola", "hola que tal");
            mind_cubo_anim_tick(&a, 16);
            mind_cubo_invalidate();
            const double t0 = now_ms();
            mind_cubo_render(mind_cubo_anim_scene(&a), mind_cubo_anim_glyph(&a), &t, box, 205, 251);
            const double d = now_ms() - t0;
            sum += d;
            if (d > worst) worst = d;
        }
        const mind_cubo_mesh_t *m = mind_cubo_avatar_mesh(shape);
        printf("%-14s %4d verts %4d tris%s: %.3f ms/frame mean, %.3f worst (box %d, %d frames)\n", mind_cubo_avatar_name(shape),
               m->nverts, m->ntris, mind_cubo_avatar_self_hiding(shape) ? " depth" : "      ", sum / frames, worst, box, frames);
    }
    mind_cubo_set_avatar(NULL, 0, NULL, 0);
    free(work);
    return 0;
}

/* The contact sheet: every shape at rest (top row of its pair) and mid-turn (below), at `box` on black,
 * scaled 2x (nearest) to see the pixels; 7 shapes a row. */
static int avatar_sheet(const char *path, int box)
{
    const int cols = 7, rows = 4, W = cols * box, H = rows * box;
    uint8_t *tile = malloc((size_t)box * box * 3), *sheet = calloc((size_t)W * H * 3, 1), *big = malloc((size_t)W * H * 12);
    const size_t need = mind_cubo_avatar_work_size();
    void *work = malloc(need);
    static mind_cubo_anim_t a;
    for (int shape = 0; shape < MIND_CUBO_AVATAR_COUNT; shape++) {
        for (int mid = 0; mid < 2; mid++) {
            mind_cubo_anim_init(&a, MIND_CUBO_IDLE, 3 + (uint32_t)shape);
            mind_cubo_set_avatar(&a, shape, work, need);
            for (int i = 0; i < 20; i++) mind_cubo_anim_tick(&a, 16);
            if (mid) { /* a state change: 40% into its turn */
                mind_cubo_anim_set_state(&a, MIND_CUBO_LISTENING);
                mind_cubo_anim_tick(&a, 16);
                while (a.turning && (a.clock - a.turn_start) < 0.4f * a.turn_ms) mind_cubo_anim_tick(&a, 16);
            }
            mind_cubo_target_t t = {tile, box, box, box, MIND_CUBO_RGB888};
            memset(tile, 0, (size_t)box * box * 3);
            mind_cubo_invalidate();
            mind_cubo_render(mind_cubo_anim_scene(&a), mind_cubo_anim_glyph(&a), &t, box, box / 2, box / 2);
            const int cx = (shape % cols) * box, cy = ((shape / cols) * 2 + mid) * box;
            for (int y = 0; y < box; y++) memcpy(sheet + ((size_t)(cy + y) * W + cx) * 3, tile + (size_t)y * box * 3, (size_t)box * 3);
        }
    }
    for (int y = 0; y < 2 * H; y++)
        for (int x = 0; x < 2 * W; x++) memcpy(big + ((size_t)y * 2 * W + x) * 3, sheet + ((size_t)(y / 2) * W + x / 2) * 3, 3);
    const int rc = png_write_rgb(path, big, 2 * W, 2 * H);
    mind_cubo_set_avatar(NULL, 0, NULL, 0);
    free(work); free(tile); free(sheet); free(big);
    if (!rc) printf("wrote %s (%d x %d)\n", path, 2 * W, 2 * H);
    return rc;
}

/* ── The golden images (ts/tools/goldens.ts compares them) ────────────────────────────────────── */

/* Every shape in every state, at three moments after the state is asked for: one sheet per shape,
 * a column per state (the state enum's order) and a row per moment. Idle has no turn of its own, so
 * its column shows an emotion (alegría) instead; thinking also spins, as the app asks for. The seed,
 * the warm-up and the times are fixed, so the frames are the same on every run. */
#define GOLDEN_SEED 7
#define GOLDEN_WARM_MS 300
#define GOLDEN_STEP_MS 16
static const int GOLDEN_TIMES_MS[] = {400, 1504, 3200};
#define GOLDEN_ROWS ((int)(sizeof GOLDEN_TIMES_MS / sizeof GOLDEN_TIMES_MS[0]))
#define GOLDEN_EMOTION "\xE1\xB5\x94\xE1\x97\x9C\xE1\xB5\x94" /* ᵔᗜᵔ, alegría */

/* A voice-like level for speaking without libm: a triangle wave, 0..1 every 360 ms. */
static float golden_level(int clock_ms)
{
    const int phase = clock_ms % 360;
    return (float)(phase < 180 ? phase : 360 - phase) / 180.0f;
}

static void golden_tick(mind_cubo_anim_t *a, mind_cubo_state_t state, int *clock_ms)
{
    if (state == MIND_CUBO_SPEAKING) mind_cubo_anim_set_level(a, golden_level(*clock_ms));
    mind_cubo_anim_tick(a, GOLDEN_STEP_MS);
    *clock_ms += GOLDEN_STEP_MS;
}

/* layout.txt: the sheets' grid, so the comparison names a failing face by its state and moment. */
static int golden_layout(const char *dir, int box)
{
    char path[512];
    snprintf(path, sizeof path, "%s/layout.txt", dir);
    FILE *f = fopen(path, "w");
    if (!f) { perror(path); return 1; }
    fprintf(f, "box %d\ncolumns", box);
    for (int col = 0; col < MIND_CUBO_STATE_COUNT; col++) fprintf(f, " %s", col == MIND_CUBO_IDLE ? "idle+alegria" : STATE_NAMES[col]);
    fprintf(f, "\nrows");
    for (int row = 0; row < GOLDEN_ROWS; row++) fprintf(f, " %dms", GOLDEN_TIMES_MS[row]);
    fprintf(f, "\n");
    return fclose(f) ? 1 : 0;
}

/* The face accessories' sheets: one per accessory (acc-<id>.png), a column per shape and a row per
 * moment: at rest, mid-turn (a state change 40% into its turn: the cord swings) and reacting (the eyewear
 * to •̀ᴗ•́'s brows, a moustache to speaking); the body accessories' the same way (acc-<id>.png too), their
 * third row the thinking spin a third of a turn in; and combos.png, the prototype's twelve gallery
 * combinations at rest and reacting, their head and neck accessories worn. */
#define ACC_REACT_EYES "\xE2\x80\xA2\xCC\x80\xE1\xB4\x97\xE2\x80\xA2\xCC\x81" /* •̀ᴗ•́ */
#define ACC_REST_MS 700
#define ACC_REACT_MS 1600
#define ACC_SPIN_MS 700

static void acc_wear(mind_cubo_anim_t *a, const char *id)
{
    const int index = mind_cubo_accessory_index(id);
    if (index >= 0) mind_cubo_anim_set_accessory(a, mind_cubo_accessory_slot(index), index, MIND_CUBO_DEFAULT_COLOUR);
}

/* One face of an accessory sheet: `row` 0 at rest, 1 mid-turn, 2 reacting (`talks`: speaking), 3 the
 * thinking spin. */
static void acc_frame(mind_cubo_anim_t *a, int shape, void *work, size_t need, const char *const *wear, int nwear,
                      int row, bool talks, uint8_t *tile, int box)
{
    int clock_ms = 0;
    mind_cubo_anim_init(a, MIND_CUBO_IDLE, GOLDEN_SEED);
    mind_cubo_set_avatar(a, shape, work, need);
    for (int i = 0; i < nwear; i++) acc_wear(a, wear[i]);
    while (clock_ms < ACC_REST_MS) golden_tick(a, MIND_CUBO_IDLE, &clock_ms);
    if (row == 1) {
        mind_cubo_anim_set_state(a, MIND_CUBO_LISTENING);
        mind_cubo_anim_tick(a, GOLDEN_STEP_MS);
        while (a->turning && (a->clock - a->turn_start) < 0.4f * a->turn_ms) mind_cubo_anim_tick(a, GOLDEN_STEP_MS);
    } else if (row == 3) {
        mind_cubo_anim_set_spin(a, true);
        clock_ms = 0;
        while (clock_ms < ACC_SPIN_MS) golden_tick(a, MIND_CUBO_IDLE, &clock_ms);
    } else if (row == 2) {
        const mind_cubo_state_t state = talks ? MIND_CUBO_SPEAKING : MIND_CUBO_IDLE;
        if (talks) mind_cubo_anim_set_state(a, state); else mind_cubo_anim_set_glyph(a, ACC_REACT_EYES);
        clock_ms = 0;
        while (clock_ms < ACC_REACT_MS) golden_tick(a, state, &clock_ms);
    }
    mind_cubo_target_t t = {tile, box, box, box, MIND_CUBO_RGB888};
    mind_cubo_invalidate();
    mind_cubo_render(mind_cubo_anim_scene(a), mind_cubo_anim_glyph(a), &t, box, box / 2, box / 2);
}

static void acc_put(uint8_t *sheet, int W, const uint8_t *tile, int box, int col, int row)
{
    for (int y = 0; y < box; y++)
        memcpy(sheet + ((size_t)(row * box + y) * W + (size_t)col * box) * 3, tile + (size_t)y * box * 3, (size_t)box * 3);
}

static const char *const ACC_FACE_IDS[] = {"gafas", "gafasdesol", "monoculo", "manillar", "morsa", "bigotito"};
#define ACC_FACE_COUNT ((int)(sizeof ACC_FACE_IDS / sizeof ACC_FACE_IDS[0]))
static const char *const ACC_BODY_IDS[] = {"copa", "gorro", "boina", "corona", "lazo", "brote", "pajarita", "bufanda"};
#define ACC_BODY_COUNT ((int)(sizeof ACC_BODY_IDS / sizeof ACC_BODY_IDS[0]))
static const struct { const char *shape, *wear[4]; } ACC_COMBOS[] = {
    {"cubo", {"copa", "manillar", "pajarita"}}, {"bola", {"gorro", "gafas", "bufanda"}},
    {"gota", {"boina", "bigotito"}}, {"tetra", {"corona", "monoculo"}},
    {"nube", {"brote", "gafasdesol"}}, {"konpeito", {"lazo"}},
    {"malvavisco", {"gorro", "bufanda"}}, {"piramide", {"copa", "gafasdesol", "morsa"}},
    {"prismahex", {"corona", "manillar", "bufanda"}}, {"octaedro", {"boina", "gafas"}},
    {"gominola", {"lazo", "pajarita"}}, {"tetrakonpeito", {"brote", "monoculo", "morsa"}},
};
#define ACC_COMBO_COUNT ((int)(sizeof ACC_COMBOS / sizeof ACC_COMBOS[0]))

static int acc_layouts(const char *dir, int box)
{
    char path[512];
    snprintf(path, sizeof path, "%s/layout-acc.txt", dir);
    FILE *f = fopen(path, "w");
    if (!f) { perror(path); return 1; }
    fprintf(f, "box %d\ncolumns", box);
    for (int shape = 0; shape < MIND_CUBO_AVATAR_COUNT; shape++) fprintf(f, " %s", mind_cubo_avatar_name(shape));
    fprintf(f, "\nrows rest mid-turn reacting\n");
    if (fclose(f)) return 1;
    for (int k = 0; k < ACC_BODY_COUNT; k++) { /* the body accessories' third row: the thinking spin */
        snprintf(path, sizeof path, "%s/layout-acc-%s.txt", dir, ACC_BODY_IDS[k]);
        if (!(f = fopen(path, "w"))) { perror(path); return 1; }
        fprintf(f, "box %d\ncolumns", box);
        for (int shape = 0; shape < MIND_CUBO_AVATAR_COUNT; shape++) fprintf(f, " %s", mind_cubo_avatar_name(shape));
        fprintf(f, "\nrows rest mid-turn thinking\n");
        if (fclose(f)) return 1;
    }
    snprintf(path, sizeof path, "%s/layout-combos.txt", dir);
    if (!(f = fopen(path, "w"))) { perror(path); return 1; }
    fprintf(f, "box %d\ncolumns", box);
    for (int i = 0; i < ACC_COMBO_COUNT; i++) {
        fprintf(f, " %s", ACC_COMBOS[i].shape);
        for (int j = 0; j < 4 && ACC_COMBOS[i].wear[j]; j++) fprintf(f, "+%s", ACC_COMBOS[i].wear[j]);
    }
    fprintf(f, "\nrows rest reacting\n");
    return fclose(f) ? 1 : 0;
}

static int acc_goldens(const char *dir, int box, void *work, size_t need)
{
    static mind_cubo_anim_t a;
    uint8_t *tile = malloc((size_t)box * box * 3);
    int rc = 0;
    {
        const int W = MIND_CUBO_AVATAR_COUNT * box, H = 3 * box;
        uint8_t *sheet = malloc((size_t)W * H * 3);
        for (int k = 0; k < ACC_FACE_COUNT && !rc; k++) {
            const bool talks = k >= 3;
            for (int shape = 0; shape < MIND_CUBO_AVATAR_COUNT; shape++)
                for (int row = 0; row < 3; row++) {
                    acc_frame(&a, shape, work, need, &ACC_FACE_IDS[k], 1, row, talks, tile, box);
                    acc_put(sheet, W, tile, box, shape, row);
                }
            char path[512];
            snprintf(path, sizeof path, "%s/acc-%s.png", dir, ACC_FACE_IDS[k]);
            rc = png_write_rgb(path, sheet, W, H);
            if (rc) fprintf(stderr, "cannot write %s\n", path);
        }
        for (int k = 0; k < ACC_BODY_COUNT && !rc; k++) {
            for (int shape = 0; shape < MIND_CUBO_AVATAR_COUNT; shape++)
                for (int row = 0; row < 3; row++) {
                    acc_frame(&a, shape, work, need, &ACC_BODY_IDS[k], 1, row == 2 ? 3 : row, false, tile, box);
                    acc_put(sheet, W, tile, box, shape, row);
                }
            char path[512];
            snprintf(path, sizeof path, "%s/acc-%s.png", dir, ACC_BODY_IDS[k]);
            rc = png_write_rgb(path, sheet, W, H);
            if (rc) fprintf(stderr, "cannot write %s\n", path);
        }
        free(sheet);
    }
    if (!rc) {
        const int W = ACC_COMBO_COUNT * box, H = 2 * box;
        uint8_t *sheet = malloc((size_t)W * H * 3);
        for (int i = 0; i < ACC_COMBO_COUNT; i++) {
            int nwear = 0;
            while (nwear < 4 && ACC_COMBOS[i].wear[nwear]) nwear++;
            bool moustache = false;
            for (int j = 0; j < nwear; j++)
                moustache |= mind_cubo_accessory_slot(mind_cubo_accessory_index(ACC_COMBOS[i].wear[j])) == MIND_CUBO_SLOT_FACE;
            for (int row = 0; row < 2; row++) {
                acc_frame(&a, mind_cubo_avatar_index(ACC_COMBOS[i].shape), work, need, ACC_COMBOS[i].wear, nwear,
                          row ? 2 : 0, moustache, tile, box);
                acc_put(sheet, W, tile, box, i, row);
            }
        }
        char path[512];
        snprintf(path, sizeof path, "%s/combos.png", dir);
        rc = png_write_rgb(path, sheet, W, H);
        if (rc) fprintf(stderr, "cannot write %s\n", path);
        free(sheet);
    }
    free(tile);
    if (!rc) rc = acc_layouts(dir, box);
    return rc;
}

static int goldens(const char *dir, int box)
{
    const int cols = MIND_CUBO_STATE_COUNT, W = cols * box, H = GOLDEN_ROWS * box;
    const size_t need = mind_cubo_avatar_work_size();
    uint8_t *tile = malloc((size_t)box * box * 3), *sheet = malloc((size_t)W * H * 3);
    void *work = malloc(need);
    static mind_cubo_anim_t a;
    int rc = 0;
    for (int shape = 0; shape < MIND_CUBO_AVATAR_COUNT && !rc; shape++) {
        for (int col = 0; col < cols; col++) {
            const mind_cubo_state_t state = (mind_cubo_state_t)col;
            int clock_ms = 0;
            mind_cubo_anim_init(&a, MIND_CUBO_IDLE, GOLDEN_SEED);
            mind_cubo_set_avatar(&a, shape, work, need);
            while (clock_ms < GOLDEN_WARM_MS) golden_tick(&a, MIND_CUBO_IDLE, &clock_ms);
            if (state == MIND_CUBO_IDLE) mind_cubo_anim_set_glyph(&a, GOLDEN_EMOTION);
            else mind_cubo_anim_set_state(&a, state);
            if (state == MIND_CUBO_THINKING) mind_cubo_anim_set_spin(&a, true);
            clock_ms = 0;
            for (int row = 0; row < GOLDEN_ROWS; row++) {
                while (clock_ms < GOLDEN_TIMES_MS[row]) golden_tick(&a, state, &clock_ms);
                mind_cubo_target_t t = {tile, box, box, box, MIND_CUBO_RGB888};
                mind_cubo_invalidate();
                mind_cubo_render(mind_cubo_anim_scene(&a), mind_cubo_anim_glyph(&a), &t, box, box / 2, box / 2);
                for (int y = 0; y < box; y++)
                    memcpy(sheet + ((size_t)(row * box + y) * W + (size_t)col * box) * 3, tile + (size_t)y * box * 3, (size_t)box * 3);
            }
        }
        char path[512];
        snprintf(path, sizeof path, "%s/%s.png", dir, mind_cubo_avatar_name(shape));
        rc = png_write_rgb(path, sheet, W, H);
        if (rc) fprintf(stderr, "cannot write %s\n", path);
    }
    if (!rc) rc = acc_goldens(dir, box, work, need);
    mind_cubo_set_avatar(NULL, 0, NULL, 0);
    free(work); free(tile); free(sheet);
    if (!rc) rc = golden_layout(dir, box);
    if (!rc) printf("goldens: %d shapes x %d states x %d moments, %d face and %d body accessories and %d combinations at box %d px in %s\n",
                    MIND_CUBO_AVATAR_COUNT, cols, GOLDEN_ROWS, ACC_FACE_COUNT, ACC_BODY_COUNT, ACC_COMBO_COUNT, box, dir);
    return rc;
}

int main(int argc, char **argv)
{
    if (getenv("MALLA")) { /* the body as the 3D mesh, in every mode */
        size_t n = mind_cubo_mesh_work_size(mind_cubo_mesh_cube());
        mind_cubo_set_mesh(mind_cubo_mesh_cube(), malloc(n), n);
    }
    if (argc >= 4 && !strcmp(argv[1], "cases")) return run_cases(argv[2], argv[3], argc > 4 ? atoi(argv[4]) : 346);
    if (argc >= 2 && !strcmp(argv[1], "bench"))
        return bench(argc > 2 ? atoi(argv[2]) : 346, argc > 3 ? atoi(argv[3]) : 300);
    if (argc >= 2 && !strcmp(argv[1], "test")) return cubo_tests();
    if (argc >= 2 && !strcmp(argv[1], "scenes")) return scenes(argc > 2 ? atoi(argv[2]) : 404);
    if (argc >= 3 && !strcmp(argv[1], "seq")) return sequences(argv[2]);
    if (argc >= 2 && !strcmp(argv[1], "avatars"))
        return bench_avatars(argc > 2 ? atoi(argv[2]) : 404, argc > 3 ? atoi(argv[3]) : 600);
    if (argc >= 3 && !strcmp(argv[1], "sheet")) return avatar_sheet(argv[2], argc > 3 ? atoi(argv[3]) : 404);
    if (argc >= 3 && !strcmp(argv[1], "goldens")) return goldens(argv[2], argc > 3 ? atoi(argv[3]) : 64);
    fprintf(stderr, "usage: cubo_host cases <file> <outdir> [box] | bench [box] [frames] | scenes [box] | seq <outdir> | test\n"
                    "       cubo_host avatars [box] [frames] | sheet <png> [box] | goldens <outdir> [box]\n");
    return 2;
}
