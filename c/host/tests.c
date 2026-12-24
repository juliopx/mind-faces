/*
 * Mathematical tests: known values (the web's featureOf, computed by the web code itself), the
 * corner-on hexagon, the SVG path grammar (relative forms, H/V, S/T reflections, arcs), the head's
 * soft limit, the mouth's opening, the face's pose while the cube spins, and the rasterizer's
 * coverage against analytic areas.
 */
#include "../src/mc_internal.h"

#ifndef MC_AVATAR_LEVEL
#define MC_AVATAR_LEVEL_SHOWN 3
#else
#define MC_AVATAR_LEVEL_SHOWN MC_AVATAR_LEVEL
#endif

#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int failures, checks;

#define CHECK(cond, ...) do { checks++; if (!(cond)) { failures++; printf("FAIL %s:%d: ", __FILE__, __LINE__); printf(__VA_ARGS__); printf("\n"); } } while (0)
#define NEAR(a, b, eps) (fabs((double)(a) - (double)(b)) <= (eps))

static void test_palette(void)
{
    /* The web's featureOf on the six pastels (node, the web bundle): unrounded values. */
    static const float want[6][3] = {
        {115.5326f, 87.2853f, 190.6408f}, {173.5780f, 136.2406f, 57.1185f}, {49.3335f, 123.5102f, 174.8251f},
        {78.5579f, 142.2440f, 49.5229f}, {113.6687f, 105.2064f, 148.7735f}, {173.9842f, 52.7567f, 37.6665f},
    };
    for (int s = 0; s < MIND_CUBO_STATE_COUNT; s++) {
        float rgb[3], f[3];
        mind_cubo_state_rgb((mind_cubo_state_t)s, rgb);
        mind_cubo_feature_rgb(rgb, f);
        for (int i = 0; i < 3; i++) CHECK(NEAR(f[i], want[s][i], 2e-3), "featureOf state %d ch %d: %f vs %f", s, i, f[i], want[s][i]);
    }
    float grey[3] = {128, 128, 128}, g[3];
    mind_cubo_feature_rgb(grey, g);
    /* Grey stays grey, MF_FEATURE_DARKEN_L darker in OKLab (the web's featureOf: 76.9008). */
    CHECK(NEAR(g[0], g[1], 1e-3) && NEAR(g[1], g[2], 1e-3) && NEAR(g[0], 76.9008, 2e-3), "grey stays grey: %f %f %f", g[0], g[1], g[2]);
    /* A regression case: the lavender pastel #a9b0fd no longer gets near-navy features. */
    static const float lav_want[3] = {111.2094f, 113.4498f, 220.9196f};
    float lavender[3] = {0xa9, 0xb0, 0xfd}, lf[3];
    mind_cubo_feature_rgb(lavender, lf);
    for (int i = 0; i < 3; i++) CHECK(NEAR(lf[i], lav_want[i], 2e-3), "featureOf #a9b0fd ch %d: %f vs %f", i, lf[i], lav_want[i]);
}

/* The mesh's silhouette against its own rounded box's, in area. The mesh rounds each edge with two flat
 * facets (make_cube_mesh.py, the coarse one: 300 triangles, what the watch can draw at the drawn cube's cost), so it is a
 * little smaller. With the rounder cube (motion v2: radius 14.5 for 11) the facets are larger: 0.42-0.49 %
 * corner-on and near it, up to 0.96 % mid-roll and with the head turned (it was 0.24-0.69 %), about a pixel
 * at the corners at 404 px. This mesh was chosen over the finer one on the watch. */
#define MESH_AREA_TOL 0.011
/* The sheen at the shading threshold (motion 0.01): its share is 0.022, at most 2 % of the way to
 * the pale tone; a level or two on the edges, up to 5 on a dark base (the tone is 224). */
#define MESH_SHEEN_JUMP 5

static void test_rest_hexagon(void)
{
    float m[3][3];
    mind_cubo_rest_matrix(m);
    /* The body diagonal (-1, 1, 1) looks at the viewer; (1,1,1)... the top vertex projects straight up. */
    double maxr = 0;
    int top = 0;
    for (int i = 0; i < 8; i++) {
        float v[3] = {(float)((i & 4) ? 1 : -1), (float)((i & 2) ? 1 : -1), (float)((i & 1) ? 1 : -1)}, w[3];
        mc_mat_apply(m, v, w);
        double r = sqrt((double)w[0] * w[0] + (double)w[1] * w[1]);
        if (r > maxr) maxr = r;
        if (NEAR(w[0], 0, 1e-5) && w[1] > 1.6f) top++;
        CHECK(NEAR(r, 0, 1e-5) || NEAR(r, sqrt(8.0 / 3.0), 1e-5), "vertex %d at radius %f (0 or sqrt(8/3))", i, r);
    }
    CHECK(top == 1, "one vertex at the top (%d)", top);
    CHECK(NEAR(maxr, sqrt(8.0 / 3.0), 1e-5), "circumradius sqrt(8/3): %f", maxr);
    /* orthonormal */
    for (int i = 0; i < 3; i++)
        for (int j = 0; j < 3; j++) {
            double d = (double)m[0][i] * m[0][j] + (double)m[1][i] * m[1][j] + (double)m[2][i] * m[2][j];
            CHECK(NEAR(d, i == j, 1e-6), "REST orthonormal (%d,%d) %f", i, j, d);
        }
    CHECK(mind_cubo_cube_width(346) == 240, "cube width at 346: %d", mind_cubo_cube_width(346));
    CHECK(mind_cubo_box_for_width(240) == 346, "box for 240: %d", mind_cubo_box_for_width(240));
}

static mind_cubo_part_t part;

static void parse(const char *d)
{
    memset(&part, 0, sizeof part);
    CHECK(mc_path_parse(&part, d), "parse '%s'", d);
}

static void test_paths(void)
{
    parse("m1,1 l2,0 0,2 h-2 v-2 z");
    CHECK(part.nsegs == 6, "relative path: %d segments", part.nsegs);
    CHECK(part.segs[1].op == 'L' && NEAR(part.segs[1].p[0], 3, 0) && NEAR(part.segs[1].p[1], 1, 0), "l relative");
    CHECK(part.segs[2].op == 'L' && NEAR(part.segs[2].p[0], 3, 0) && NEAR(part.segs[2].p[1], 3, 0), "implicit l repeat");
    CHECK(NEAR(part.segs[3].p[0], 1, 0) && NEAR(part.segs[3].p[1], 3, 0), "h relative");
    CHECK(NEAR(part.segs[4].p[0], 1, 0) && NEAR(part.segs[4].p[1], 1, 0), "v relative");
    CHECK(part.segs[5].op == 'Z', "z");

    parse("M0,0 Q1,2 2,0 T4,0");
    CHECK(part.nsegs == 3 && part.segs[2].op == 'Q' && NEAR(part.segs[2].p[0], 3, 1e-6) && NEAR(part.segs[2].p[1], -2, 1e-6),
          "T reflects the Q control: (%f, %f)", part.segs[2].p[0], part.segs[2].p[1]);
    parse("M0,0 C1,2 3,4 5,6 s3,4 5,6");
    CHECK(part.nsegs == 3 && NEAR(part.segs[2].p[0], 7, 1e-6) && NEAR(part.segs[2].p[1], 8, 1e-6) && NEAR(part.segs[2].p[4], 10, 1e-6),
          "s reflects the C control and is relative: (%f,%f)", part.segs[2].p[0], part.segs[2].p[1]);
    parse("M1.5.5L-.5-1e1");
    CHECK(NEAR(part.segs[0].p[0], 1.5, 1e-6) && NEAR(part.segs[0].p[1], 0.5, 1e-6) && NEAR(part.segs[1].p[0], -0.5, 1e-6)
          && NEAR(part.segs[1].p[1], -10, 1e-6), "number grammar 1.5.5 / -.5-1e1");
    memset(&part, 0, sizeof part);
    CHECK(!mc_path_parse(&part, "M0,0 L1"), "a missing coordinate is an error");

    /* A circle of radius 10 as two arcs: every flattened point within the tolerance of r = 10. */
    parse("M10,0 A10,10 0 0 1 -10,0 A10,10 0 0 1 10,0Z");
    static mc_flat_t f;
    f.npts = 0; f.nsub = 0;
    mc_flatten(part.segs, part.nsegs, 0.01f, &f);
    double worst = 0, miny = 1e9, maxy = -1e9;
    for (int i = 0; i < f.npts; i++) {
        double r = sqrt((double)f.x[i] * f.x[i] + (double)f.y[i] * f.y[i]);
        if (fabs(r - 10) > worst) worst = fabs(r - 10);
        if (f.y[i] < miny) miny = f.y[i];
        if (f.y[i] > maxy) maxy = f.y[i];
    }
    CHECK(worst < 0.01, "arc circle: worst radius error %f", worst);
    CHECK(NEAR(maxy, 10, 0.02) && NEAR(miny, -10, 0.02), "sweep 1 goes through y=+10 first then y=-10: %f %f", miny, maxy);
    CHECK(f.nsub == 1 && f.sub_closed[0], "one closed subpath");
    /* Large-arc flag: from (10,0) to (0,10), the long way round (270 degrees) clockwise on the
     * y-down screen: about the centre (10,10), through (20,10) and (10,20). */
    parse("M10,0 A10,10 0 1 1 0,10");
    f.npts = 0; f.nsub = 0;
    mc_flatten(part.segs, part.nsegs, 0.01f, &f);
    double maxx = -1e9;
    maxy = -1e9;
    for (int i = 0; i < f.npts; i++) { if (f.x[i] > maxx) maxx = f.x[i]; if (f.y[i] > maxy) maxy = f.y[i]; }
    CHECK(NEAR(maxx, 20, 0.02) && NEAR(maxy, 20, 0.02), "large arc about (10,10): %f %f", maxx, maxy);
    /* Out-of-range radii scale up (F.6.6): a half circle between (-1,0) and (1,0) with r = 0.5. */
    parse("M-1,0 A0.5,0.5 0 0 0 1,0");
    f.npts = 0; f.nsub = 0;
    mc_flatten(part.segs, part.nsegs, 0.001f, &f);
    worst = 0;
    for (int i = 0; i < f.npts; i++) {
        double r = sqrt((double)f.x[i] * f.x[i] + (double)f.y[i] * f.y[i]);
        if (fabs(r - 1) > worst) worst = fabs(r - 1);
    }
    CHECK(worst < 0.002, "radii scaled to 1: worst %f", worst);
}

static void test_soft_limit(void)
{
    float limit = 10, prev = -1e9f;
    for (float x = 0; x < 100; x += 0.25f) {
        float y = mc_soft_limit(x, limit, MC_HEAD_KNEE);
        if (x <= 7) CHECK(y == x, "identity under the knee");
        CHECK(y <= limit && y >= prev, "monotone and within the limit at %f: %f", x, y);
        CHECK(NEAR(mc_soft_limit(-x, limit, MC_HEAD_KNEE), -y, 1e-6), "odd");
        prev = y;
    }
    float d = (mc_soft_limit(7.001f, limit, MC_HEAD_KNEE) - 7.0f) / 0.001f;
    CHECK(NEAR(d, 1, 2e-2), "C1 at the knee: slope %f", d);
    CHECK(mc_soft_limit(5, 0, MC_HEAD_KNEE) == 0 && mc_soft_limit(5, NAN, MC_HEAD_KNEE) == 0, "no reach: 0");
}

static mind_cubo_glyph_t glyph;

/* The 79 default MindEmotions (mind-faces catalogue/expressions.ts DEFAULT_EXPRESSIONS, from
 * mind_faces.h). */
#define EXPRESSION_GLYPH(name, glyph, family) glyph,
static const char *const ALL[] = {MF_EXPRESSIONS(EXPRESSION_GLYPH)};
#undef EXPRESSION_GLYPH

/* The adopted mind-faces header: its tables have the size of the engine's enums and the engine's
 * numbers are the header's (the order of the states is checked at compile time, mc_internal.h). */
static void test_faces_header(void)
{
    CHECK(MF_CUBE_STATE_COUNT == MIND_CUBO_STATE_COUNT, "cube states %d", MF_CUBE_STATE_COUNT);
    CHECK(MF_EXPRESSION_COUNT == 79 && (int)(sizeof ALL / sizeof ALL[0]) == MF_EXPRESSION_COUNT, "79 expressions");
#define COUNT_ROW(...) +1
    CHECK(0 MF_AVATAR_DEFAULT_PALETTE(COUNT_ROW) == MIND_CUBO_STATE_COUNT, "a pastel per state");
    CHECK(0 MF_CUBE_STATE_FACE(COUNT_ROW) == MIND_CUBO_STATE_COUNT, "a face per state");
    CHECK(0 MF_EMPHASIS_ES(COUNT_ROW) == MF_EMPHASIS_ES_COUNT, "Spanish emphasis words");
#undef COUNT_ROW
    static const uint32_t PASTEL[] = {
#define PASTEL_ROW(state, body, accent) body,
        MF_AVATAR_DEFAULT_PALETTE(PASTEL_ROW)
#undef PASTEL_ROW
    };
    for (int s = 0; s < MIND_CUBO_STATE_COUNT; s++) {
        float rgb[3];
        mind_cubo_state_rgb((mind_cubo_state_t)s, rgb);
        CHECK(rgb[0] == (float)(PASTEL[s] >> 16) && rgb[1] == (float)((PASTEL[s] >> 8) & 0xff)
              && rgb[2] == (float)(PASTEL[s] & 0xff), "state %d's colour is MF_AVATAR_DEFAULT_PALETTE's body", s);
    }
    CHECK(!strcmp(mind_cubo_state_glyph(MIND_CUBO_IDLE), "\xE2\x80\xA2\xE1\xB4\x97\xE2\x80\xA2")
          && !strcmp(mind_cubo_state_glyph(MIND_CUBO_SLEEPING), "-.-") && !strcmp(mind_cubo_state_glyph(MIND_CUBO_ERROR), "x_x")
          && !strcmp(mind_cubo_state_glyph(MIND_CUBO_SPEAKING), "\xE2\x80\xA2\xE1\xB4\x97\xE2\x80\xA2"),
          "the state faces: calma, sueño, noqueado");
    CHECK(MC_CUBE_HALF == MF_CUBE_HALF && MC_CORNER_RADIUS == MF_CUBE_CORNER_RADIUS && MC_FACE_WIDTH == MF_FACE_WIDTH
          && MC_FACE_DEPTH == MF_FACE_DEPTH, "cube geometry from MF_");
    CHECK(MC_HEAD_GAIN == MF_HEAD_GAIN && MC_HEAD_REACH == MF_HEAD_REACH && MC_HEAD_KNEE == MF_HEAD_KNEE
          && MC_HEAD_LIMIT_Z == MF_HEAD_LIMIT_Z_DEG, "the rig from MF_");
    CHECK(MC_SACCADE_RANGE_X == MF_SACCADE_RANGE_X_EM && MC_BREATH_MAX_EM == MF_BREATH_MAX_EM
          && MC_EYE_UNITS_PER_MF_EM == MF_EYE_UNITS_PER_MF_EM && MC_MOUTH_MAX_OPEN == MF_MOUTH_MAX_OPEN, "em values from MF_");
    /* derived on the watch in float: within 1 ulp of the header's double-computed literal */
    CHECK(NEAR(MC_BOX_UNITS_PER_MF_EM, MF_BOX_UNITS_PER_MF_EM, 1e-5) && NEAR(MC_CUBE_PERSPECTIVE, MF_CUBE_PERSPECTIVE, 1e-4)
          && NEAR(MC_HEAD_LIMIT_X, MF_HEAD_LIMIT_X_DEG, 1e-5) && NEAR(MC_HEAD_LIMIT_Y, MF_HEAD_LIMIT_Y_DEG, 1e-5),
          "derived values match the header's");
}

static void test_glyphs(void)
{
    int n = (int)(sizeof ALL / sizeof ALL[0]);
    CHECK(n == 79, "79 defaults (%d)", n);
    for (int i = 0; i < n; i++) {
        bool ok = mind_cubo_glyph_set(&glyph, ALL[i]);
        CHECK(ok && glyph.left.drawn && glyph.mouth.drawn && glyph.right.drawn && glyph.left.nshapes > 0
              && glyph.mouth.nshapes > 0 && glyph.right.nshapes > 0, "default %s fully drawn", ALL[i]);
    }
    CHECK(!mind_cubo_glyph_set(&glyph, "abcd"), "four graphemes: not parts");
    CHECK(mind_cubo_glyph_set(&glyph, "•\xCC\x80ᴗ•\xCC\x81") && glyph.left.nshapes == 2 && glyph.left.blinks, "•̀ is a dot under a brow");
    CHECK(mind_cubo_glyph_set(&glyph, "o\xCC\x80ᴗo\xCC\x81") && glyph.left.nshapes == 2 && glyph.left.shapes[0].kind == MC_SHAPE_ELLIPSE
          && glyph.left.shapes[0].rx != glyph.left.shapes[0].ry, "o + grave composes into ò (NFC)");
    CHECK(mind_cubo_glyph_set(&glyph, "QᴗQ") && !glyph.left.drawn, "Q has no drawing");
    /* blink flags and the fill-box */
    mind_cubo_glyph_set(&glyph, "._.");
    CHECK(glyph.left.blinks && NEAR(glyph.left.bbox[1], -2, 1e-5) && NEAR(glyph.left.bbox[3], 8, 1e-5), "'.' eye box y -2..8");
    mind_cubo_glyph_set(&glyph, "ᵔᗜᵔ");
    CHECK(!glyph.left.blinks, "ᵔ does not blink");
    /* The happy arc's true top: the Q apex at t=0.5, y = 0.25*3 + 0.5*(-9) + 0.25*3 = -3 */
    CHECK(NEAR(glyph.left.bbox[1], -3, 1e-3) && NEAR(glyph.left.bbox[3], 3, 1e-6), "ᵔ fill-box y -3..3: %f %f", glyph.left.bbox[1], glyph.left.bbox[3]);
    /* mouth kinds */
    CHECK(glyph.mouth.shapes[0].mouth_kind == MC_MOUTH_STRETCH, "ᗜ stretches");
    mind_cubo_glyph_set(&glyph, "•ᴗ•");
    CHECK(glyph.mouth.shapes[0].mouth_kind == MC_MOUTH_LINE, "ᴗ is a pair of lips");
    mind_cubo_glyph_set(&glyph, "^₃^");
    CHECK(glyph.mouth.shapes[0].mouth_kind == MC_MOUTH_STRETCH, "₃ is upright: stretches");
}

static void test_mouth(void)
{
    static mind_cubo_part_t out;
    mind_cubo_glyph_set(&glyph, "-_-");
    mc_mouth_frame(&glyph.mouth, 0, 0, &out);
    CHECK(out.shapes[0].nseg == glyph.mouth.shapes[0].nseg && !out.shapes[0].fill, "closed mouth is the drawing");
    mc_mouth_frame(&glyph.mouth, 1, 0, &out);
    float maxy = -1e9f;
    for (int i = 0; i < out.nsegs; i++) if (out.segs[i].op == 'L' && out.segs[i].p[1] > maxy) maxy = out.segs[i].p[1];
    CHECK(out.shapes[0].fill && NEAR(maxy, 2 + MC_MOUTH_OPEN_DEPTH, 1e-4), "an 'a' drops the lip by 8 in the middle: %f", maxy);
    CHECK(out.segs[out.nsegs - 1].op == 'Z', "the opening is closed");
    mc_mouth_frame(&glyph.mouth, 0, 1, &out);
    CHECK(NEAR(out.segs[0].p[0], -5 * (1 - MC_MOUTH_PRESS_NARROW), 1e-5), "a labial narrows by 30%%: %f", out.segs[0].p[0]);
    mind_cubo_glyph_set(&glyph, "-ᗝ-");
    mc_mouth_frame(&glyph.mouth, 1, 0, &out);
    CHECK(NEAR(out.shapes[0].ry, 6.2 + 4, 1e-5) && NEAR(out.shapes[0].cy, 1 + 4, 1e-5) && NEAR(out.shapes[0].rx, 4.6 + 2, 1e-5),
          "an oval opens down and wider");
}

/* Without MC_ALPHA the premultiplied RGBA format is refused: nothing is drawn and the buffer is left as it was. */
static void test_alpha_refused(void)
{
#ifndef MC_ALPHA
    enum { BOX = 64 };
    static uint8_t buf[BOX * BOX * 4];
    memset(buf, 0xA5, sizeof buf);
    mind_cubo_target_t t = {buf, BOX, BOX, BOX, MIND_CUBO_RGBA8888_PREMUL};
    mind_cubo_scene_t s;
    mind_cubo_scene_rest(&s, MIND_CUBO_IDLE);
    mind_cubo_glyph_t none;
    memset(&none, 0, sizeof none);
    CHECK(!mind_cubo_render(&s, &none, &t, BOX, BOX / 2, BOX / 2), "without MC_ALPHA: RGBA premultiplied is refused");
    int touched = 0;
    for (size_t i = 0; i < sizeof buf; i++) touched += buf[i] != 0xA5;
    CHECK(touched == 0, "without MC_ALPHA: the target is left untouched (%d bytes changed)", touched);
#endif
}

static void mesh_shape(const mind_cubo_mesh_t *mesh, float *core, float *radius);

/* Rasterizer coverage against analytic areas. */
static void test_coverage(void)
{
    const int box = 400;
    uint8_t *rgb = malloc((size_t)box * box * 3);
    mind_cubo_target_t t = {rgb, box, box, box, MIND_CUBO_RGB888};
    mind_cubo_scene_t s;
    mind_cubo_scene_rest(&s, MIND_CUBO_IDLE);
    s.colour[0] = s.colour[1] = s.colour[2] = 255;
    mind_cubo_glyph_t none;
    memset(&none, 0, sizeof none);
    mind_cubo_render(&s, &none, &t, box, box / 2, box / 2);
    double sum = 0;
    for (int i = 0; i < box * box; i++) sum += rgb[3 * i] / 255.0;
    /* the drawn body's rounded box, or (MALLA=1) the mesh's rounder one */
    const bool mesh_on = mc_body_colours() != NULL;
    float core = MC_CUBE_HALF - MC_CORNER_RADIUS / sqrtf(2.0f), radius = MC_CORNER_RADIUS;
    if (mesh_on) mesh_shape(mind_cubo_mesh_cube(), &core, &radius);
    double k = box / 100.0, r = radius * k;
    double R0 = sqrt(8.0 / 3.0) * core * k;
    double area = 1.5 * sqrt(3.0) * R0 * R0 + 6 * R0 * r + M_PI * r * r;
    /* the mesh rounds the corners with flat facets: its own tolerance (see test_mesh) */
    CHECK(fabs(sum - area) / area < (mc_body_colours() ? MESH_AREA_TOL : 0.002), "rounded hexagon area: %f vs %f (%.4f%%)", sum, area, 100 * (sum - area) / area);
    CHECK(rgb[0] == 0 && rgb[3 * (box * box - 1)] == 0, "black outside the cube");
    /* the rounded hexagon's extent: 69.3 wide, 76.6 tall (box units) */
    int minx = box, maxx = -1, miny = box, maxy = -1;
    for (int y = 0; y < box; y++)
        for (int x = 0; x < box; x++)
            if (rgb[3 * (y * box + x)] > 127) {
                if (x < minx) minx = x;
                if (x > maxx) maxx = x;
                if (y < miny) miny = y;
                if (y > maxy) maxy = y;
            }
    /* the mesh's rounder cube is as wide, and shorter: 2 (sqrt(8/3) core + radius) */
    const int want_h = mesh_on ? (int)lround(2 * (R0 + r)) : mind_cubo_cube_height(box);
    CHECK(abs((maxx - minx + 1) - mind_cubo_cube_width(box)) <= 1 && abs((maxy - miny + 1) - want_h) <= 1,
          "extent %d x %d vs %d x %d", maxx - minx + 1, maxy - miny + 1, mind_cubo_cube_width(box), want_h);

    uint8_t *base = malloc((size_t)box * box * 3);
    /* Three dots: two eyes (r 9 at 1.08) and the mouth (r 2.8 at 1.12), white on black cube? The
     * feature colour over the cube colour: measure the darkening. */
    mind_cubo_glyph_set(&glyph, "•.•");
    mind_cubo_scene_rest(&s, MIND_CUBO_IDLE);
    s.colour[0] = s.colour[1] = s.colour[2] = 255; /* feature of white: l > .75 -> l .6 grey */
    float fc[3];
    mind_cubo_feature_rgb(s.colour, fc);
    double f8 = floor(fc[0] + 0.5);
    {
        mind_cubo_target_t tb = {base, box, box, box, MIND_CUBO_RGB888};
        mind_cubo_render(&s, &none, &tb, box, box / 2, box / 2);
    }
    mind_cubo_render(&s, &glyph, &t, box, box / 2, box / 2);
    double cov = 0;
    for (int i = 0; i < box * box; i++) cov += (base[3 * i] - (double)rgb[3 * i]) / ((255 - f8) * MC_FEATURE_ALPHA);
    double u = 0.693 * k;
    double want = 2 * M_PI * pow(9 * 1.08 * u, 2) + M_PI * pow(2.8 * 1.12 * u, 2);
    CHECK(fabs(cov - want) / want < 0.01, "dot areas: %f vs %f (%.3f%%)", cov, want, 100 * (cov - want) / want);

    /* A stroke: '-' eyes are 16 long, 3.8 wide, round caps: area 16*3.8 + pi*1.9^2 each. */
    mind_cubo_glyph_set(&glyph, "-.-");
    mind_cubo_render(&s, &glyph, &t, box, box / 2, box / 2);
    cov = 0;
    for (int i = 0; i < box * box; i++) cov += (base[3 * i] - (double)rgb[3 * i]) / ((255 - f8) * MC_FEATURE_ALPHA);
    double e = 1.08 * u;
    want = 2 * (16 * 3.8 + M_PI * 1.9 * 1.9) * e * e + M_PI * pow(2.8 * 1.12 * u, 2);
    CHECK(fabs(cov - want) / want < 0.01, "stroke areas: %f vs %f (%.3f%%)", cov, want, 100 * (cov - want) / want);

    /* A blink squashes the dot eyes to 0.1: the area scales by 0.1 exactly. */
    mind_cubo_glyph_set(&glyph, "•.•");
    s.blink = 0.1f;
    mind_cubo_render(&s, &glyph, &t, box, box / 2, box / 2);
    cov = 0;
    for (int i = 0; i < box * box; i++) cov += (base[3 * i] - (double)rgb[3 * i]) / ((255 - f8) * MC_FEATURE_ALPHA);
    want = 0.1 * 2 * M_PI * pow(9 * 1.08 * u, 2) + M_PI * pow(2.8 * 1.12 * u, 2);
    CHECK(fabs(cov - want) / want < 0.02, "blinked areas: %f vs %f (%.3f%%)", cov, want, 100 * (cov - want) / want);
    free(rgb);
    free(base);
}

static void test_pack(void)
{
    int bad = 0;
    for (int v = 0; v < 256; v++) {
        if (((v * 249 + 1014) >> 11) != (v * 31 + 127) / 255) bad++;
        if (((v * 253 + 505) >> 10) != (v * 63 + 127) / 255) bad++;
    }
    CHECK(bad == 0, "division-free RGB565 rounding exact for 0..255 (%d mismatches)", bad);
}

/* Incremental frames (only the stale black rewritten) equal fresh renders, through a roll. */
static void test_dirty(void)
{
    const int W = 300, H = 320, box = 280;
    uint8_t *a = malloc((size_t)W * H * 3), *b = malloc((size_t)W * H * 3);
    memset(a, 0, (size_t)W * H * 3);
    mind_cubo_invalidate();
    mind_cubo_glyph_set(&glyph, "•ᴗ•");
    int mismatches = 0;
    for (int f = 0; f <= 12; f++) {
        mind_cubo_scene_t s;
        mind_cubo_scene_rest(&s, MIND_CUBO_IDLE);
        static const float Z[3] = {0, 0, 1};
        float rest[3][3], rot[3][3];
        mind_cubo_rest_matrix(rest);
        mind_cubo_rot_axis(Z, 1.5707963f * (float)f / 12.0f, rot);
        mind_cubo_mat_mul(rest, rot, s.orient);
        s.motion = 0.8f;
        s.breath = (float)(f % 5) - 2.0f;
        mind_cubo_target_t ta = {a, W, H, W, MIND_CUBO_RGB888}, tb = {b, W, H, W, MIND_CUBO_RGB888};
        mind_cubo_render(&s, &glyph, &ta, box, W / 2, H / 2);
        memset(b, 0, (size_t)W * H * 3);
        mind_cubo_render(&s, &glyph, &tb, box, W / 2, H / 2);
        if (memcmp(a, b, (size_t)W * H * 3)) mismatches++;
    }
    CHECK(mismatches == 0, "incremental frames equal fresh ones (%d differ)", mismatches);
    free(a); free(b);
}

/* Rows on demand: two threads taking blocks from one counter draw what one thread draws, in two
 * alternating buffers (the dirty rows are written by both too). */
static struct { mind_cubo_target_t t; int next, block; } rows_job;

static void *rows_thread(void *arg)
{
    for (;;) {
        int y = __atomic_fetch_add(&rows_job.next, rows_job.block, __ATOMIC_RELAXED);
        if (y >= rows_job.t.h) return arg;
        mind_cubo_render_rows(&rows_job.t, y, y + rows_job.block);
    }
}

static void test_rows_on_demand(void)
{
    const int W = 404, H = 404, box = 404;
    uint16_t *a[2] = {calloc((size_t)W * H, 2), calloc((size_t)W * H, 2)}, *b = malloc((size_t)W * H * 2);
    static mind_cubo_anim_t an;
    static mind_cubo_scene_t sc[60];
    static mind_cubo_glyph_t gl[60];
    static const int BLOCKS[] = {1, 3, 7, 8, 16, 64, 404};
    mind_cubo_anim_init(&an, MIND_CUBO_IDLE, 11);
    for (int f = 0; f < 60; f++) {
        if (f == 5) mind_cubo_anim_set_state(&an, MIND_CUBO_SPEAKING);
        if (f == 35) mind_cubo_anim_set_glyph(&an, "\xE1\xB5\x94\xE1\x97\x9C\xE1\xB5\x94");
        mind_cubo_anim_set_level(&an, 0.5f + 0.5f * sinf((float)f));
        mind_cubo_anim_tick(&an, 33);
        sc[f] = *mind_cubo_anim_scene(&an);
        gl[f] = *mind_cubo_anim_glyph(&an);
    }
    int bad = 0;
    mind_cubo_invalidate();
    for (int f = 0; f < 60; f++) {
        rows_job.t = (mind_cubo_target_t){a[f & 1], W, H, W, MIND_CUBO_RGB565};
        rows_job.block = BLOCKS[f % 7];
        __atomic_store_n(&rows_job.next, 0, __ATOMIC_RELAXED);
        if (mind_cubo_prepare(&sc[f], &gl[f], &rows_job.t, box, W / 2, H / 2)) {
            pthread_t th;
            CHECK(!pthread_create(&th, NULL, rows_thread, NULL), "thread");
            rows_thread(NULL);
            pthread_join(th, NULL);
        }
    }
    /* the last two frames, against serial fresh ones */
    for (int f = 58; f < 60; f++) {
        mind_cubo_target_t tb = {b, W, H, W, MIND_CUBO_RGB565};
        memset(b, 0x55, (size_t)W * H * 2);
        mind_cubo_invalidate();
        mind_cubo_render(&sc[f], &gl[f], &tb, box, W / 2, H / 2);
        if (memcmp(a[f & 1], b, (size_t)W * H * 2)) bad++;
    }
    /* every frame, fresh by blocks against fresh serial */
    for (int f = 0; f < 60; f++) {
        mind_cubo_target_t tb = {b, W, H, W, MIND_CUBO_RGB565};
        mind_cubo_invalidate();
        mind_cubo_render(&sc[f], &gl[f], &tb, box, W / 2, H / 2);
        mind_cubo_invalidate();
        rows_job.t = (mind_cubo_target_t){a[0], W, H, W, MIND_CUBO_RGB565};
        rows_job.block = BLOCKS[(f + 3) % 7];
        __atomic_store_n(&rows_job.next, 0, __ATOMIC_RELAXED);
        mind_cubo_prepare(&sc[f], &gl[f], &rows_job.t, box, W / 2, H / 2);
        pthread_t th;
        CHECK(!pthread_create(&th, NULL, rows_thread, NULL), "thread");
        rows_thread(NULL);
        pthread_join(th, NULL);
        if (memcmp(a[0], b, (size_t)W * H * 2)) bad++;
    }
    CHECK(bad == 0, "rows on demand by two threads = serial (%d frames differ)", bad);
    free(a[0]); free(a[1]); free(b);
}

/* The swap (two buffers alternated, the hidden one drawn) against the former way (one private
 * buffer, copied into the screen's with the breath's rows) and against fresh frames: the same
 * screen, refreshing only the rectangles `present` gives, with refreshes that come late. */
#define SW_N 260
#define SW_W 300
#define SW_H 300
static mind_cubo_scene_t sw_scene[SW_N];
static mind_cubo_glyph_t sw_glyph[SW_N];

static void sw_sequence(unsigned seed, bool quiet)
{
    static mind_cubo_anim_t an;
    mind_cubo_anim_init(&an, MIND_CUBO_IDLE, seed);
    mind_cubo_anim_set_quiet(&an, quiet);
    for (int f = 0; f < SW_N; f++) {
        if (f == 20) mind_cubo_anim_set_state(&an, MIND_CUBO_SPEAKING);
        if (f >= 20 && f < 60) mind_cubo_anim_set_level(&an, 0.5f + 0.5f * sinf((float)f));
        if (f == 40) mind_cubo_anim_set_glyph(&an, "\xE1\xB5\x94\xE1\x97\x9C\xE1\xB5\x94");
        if (f == 80) mind_cubo_anim_set_state(&an, MIND_CUBO_SLEEPING);
        if (f == 130) mind_cubo_anim_set_state(&an, MIND_CUBO_ERROR);
        if (f == 160) mind_cubo_anim_set_state(&an, MIND_CUBO_IDLE);
        mind_cubo_anim_tick(&an, f < 100 ? 100 : 33);
        sw_scene[f] = *mind_cubo_anim_scene(&an);
        sw_glyph[f] = *mind_cubo_anim_glyph(&an);
        if (f >= 200 && f < 220) { /* A B A B, A moved by whole rows, and a frozen frame */
            sw_scene[f] = sw_scene[150 + (f & 1) * 20];
            sw_glyph[f] = sw_glyph[150 + (f & 1) * 20];
        } else if (f >= 220 && f < 240) {
            sw_scene[f] = sw_scene[150];
            sw_glyph[f] = sw_glyph[150];
            sw_scene[f].breath += (float)((f * 7) % 5 - 2) * 100.0f / SW_W;
        } else if (f >= 240 && f < 245) {
            sw_scene[f] = sw_scene[239];
            sw_glyph[f] = sw_glyph[239];
        }
    }
}

static uint64_t sw_hash(const uint16_t *p)
{
    uint64_t h = 1469598103934665603u;
    for (size_t i = 0; i < (size_t)SW_W * SW_H; i++) h = (h ^ p[i]) * 1099511628211u;
    return h;
}

/* What the display does with a rectangle: the frame moved by dy, black elsewhere. */
static void sw_blit(uint16_t *screen, const uint16_t *buf, int dy, const int r[4])
{
    for (int y = r[1]; y < r[3]; y++)
        for (int x = r[0]; x < r[2]; x++)
            screen[y * SW_W + x] = y - dy >= 0 && y - dy < SW_H ? buf[(y - dy) * SW_W + x] : 0;
}

static const int SW_ALL[4] = {0, 0, SW_W, SW_H};

static void test_swap(unsigned seed, bool quiet)
{
    static uint16_t a[SW_W * SW_H], b[SW_W * SW_H], screen[SW_W * SW_H];
    static uint64_t h_new[SW_N], h_old[SW_N], h_fresh[SW_N];
    static mind_cubo_glyph_t g;
    sw_sequence(seed, quiet);
    /* the swap: a late refresh joins the rectangles, as LVGL does */
    static mind_cubo_swap_t sw;
    memset(a, 0, sizeof a); memset(b, 0, sizeof b); memset(screen, 0, sizeof screen);
    mind_cubo_swap_init(&sw, a, b, SW_W, SW_H, SW_W, MIND_CUBO_RGB565);
    int drawn = 0, switched = 0, px = 0, wrong_buf = 0, pend[4] = {SW_W, SW_H, 0, 0};
    for (int f = 0; f < SW_N; f++) {
        g = sw_glyph[f];
        int was = sw.shown, dy_was = sw.dy;
        uint64_t before = sw_hash(sw.t[was].buf);
        if (mind_cubo_swap_prepare(&sw, &sw_scene[f], &g, quiet)) {
            mind_cubo_render_rows(&sw.t[!sw.shown], 0, SW_H);
            drawn++;
        }
        if (sw.shown != was || sw.dy != dy_was || sw_hash(sw.t[was].buf) != before) wrong_buf++; /* only the hidden one */
        int u[4];
        if (mind_cubo_swap_present(&sw, u)) {
            for (int i = 0; i < 2; i++) { if (u[i] < pend[i]) pend[i] = u[i]; if (u[i + 2] > pend[i + 2]) pend[i + 2] = u[i + 2]; }
            px += (u[2] - u[0]) * (u[3] - u[1]);
        }
        switched += sw.shown != was;
        CHECK(!mind_cubo_swap_pending(&sw), "presented");
        if (f % 5 == 3) { h_new[f] = 0; continue; } /* LVGL was late */
        sw_blit(screen, sw.t[sw.shown].buf, sw.dy, pend);
        pend[0] = SW_W; pend[1] = SW_H; pend[2] = pend[3] = 0;
        h_new[f] = sw_hash(screen);
    }
    /* the former way */
    memset(a, 0, sizeof a); memset(screen, 0, sizeof screen);
    mind_cubo_invalidate();
    mind_cubo_target_t t = {a, SW_W, SW_H, SW_W, MIND_CUBO_RGB565};
    for (int f = 0; f < SW_N; f++) {
        int dy;
        g = sw_glyph[f];
        if (mind_cubo_prepare_breath(&sw_scene[f], &g, &t, SW_W, SW_W / 2, SW_H / 2, quiet, &dy)) mind_cubo_render_rows(&t, 0, SW_H);
        sw_blit(screen, a, dy, SW_ALL);
        h_old[f] = sw_hash(screen);
    }
    /* fresh */
    for (int f = 0; f < SW_N; f++) {
        int dy;
        memset(a, 0x55, sizeof a);
        mind_cubo_invalidate();
        mind_cubo_prepare_breath(&sw_scene[f], &sw_glyph[f], &t, SW_W, SW_W / 2, SW_H / 2, quiet, &dy);
        mind_cubo_render_rows(&t, 0, SW_H);
        sw_blit(screen, a, dy, SW_ALL);
        h_fresh[f] = sw_hash(screen);
    }
    int bad_old = 0, bad_new = 0;
    for (int f = 0; f < SW_N; f++) {
        if (h_old[f] != h_fresh[f]) bad_old++;
        if (h_new[f] && h_new[f] != h_fresh[f]) bad_new++;
    }
    CHECK(bad_old == 0, "the former way = fresh (%d frames differ)", bad_old);
    CHECK(bad_new == 0, "two buffers alternated = fresh (%d frames differ)", bad_new);
    CHECK(wrong_buf == 0, "the shown buffer is never drawn (%d)", wrong_buf);
    CHECK(switched >= drawn && drawn > 60 && drawn < SW_N - 30, "identical frames are not drawn (%d drawn, %d switches)", drawn, switched);
    printf("   swap%s: %d of %d frames drawn, %d switches, %d%% of the box redrawn per frame\n", quiet ? " (quiet)" : "",
           drawn, SW_N, switched, (int)(100.0 * px / SW_N / SW_W / SW_H));
}

/* The drawing thread and a display that reads the shown buffer under the lock (-fsanitize=thread). */
static struct {
    pthread_mutex_t mx;
    mind_cubo_swap_t sw;
    int pend[4], refreshes;
    bool over;
    uint16_t screen[SW_W * SW_H];
} disp = {.mx = PTHREAD_MUTEX_INITIALIZER};

static void *display_thread(void *arg)
{
    for (bool over = false; !over;) {
        pthread_mutex_lock(&disp.mx);
        over = disp.over;
        if (disp.pend[0] < disp.pend[2]) {
            sw_blit(disp.screen, disp.sw.t[disp.sw.shown].buf, disp.sw.dy, disp.pend);
            disp.pend[0] = SW_W; disp.pend[1] = SW_H; disp.pend[2] = disp.pend[3] = 0;
            disp.refreshes++;
        }
        pthread_mutex_unlock(&disp.mx);
    }
    return arg;
}

/* The drawing task's next wake (mc_frame_wake): on time, a period after the last; behind, a tick from
 * now, never a whole period after a slow frame and never a burst; across the tick counter's wrap. */
static void test_frame_wake(void)
{
    CHECK(mc_frame_wake(130, 100, 40) == 100, "on time: the next wake a period after the last");
    CHECK(mc_frame_wake(139, 100, 40) == 100, "a tick short of the period: still on time");
    CHECK(mc_frame_wake(140, 100, 40) + 40 == 141, "a frame of exactly the period: the next a tick from now");
    CHECK(mc_frame_wake(143, 100, 40) + 40 == 144, "a frame a hair longer than the period: the next a tick from now, not 40 later");
    CHECK(mc_frame_wake(400, 100, 40) + 40 == 401, "far behind: one frame a tick from now, no burst to catch up");
    CHECK(mc_frame_wake(5, 0xFFFFFFF0u, 40) == 0xFFFFFFF0u && mc_frame_wake(50, 0xFFFFFFF0u, 40) + 40 == 51,
          "across the tick counter's wrap");
    /* the next frame started at once after a late one (mc_frame_chain): the schedule keeps the late
     * frame's due time, so quick frames after it bring the rate back; never more than a period */
    CHECK(mc_frame_chain(155, 100, 33) == 133, "a frame 22 late: the schedule stays where it was");
    CHECK(mc_frame_chain(165, 100, 33) == 133 && mc_frame_chain(166, 100, 33) == 133, "up to a period late: the same");
    CHECK(mc_frame_chain(400, 100, 33) == 367, "far behind: a period's worth is made up, no more");
    CHECK(mc_frame_chain(20, 0xFFFFFFF0u, 33) == 17 && mc_frame_chain(200, 0xFFFFFFF0u, 33) == 167, "across the wrap");
    {   /* a slow frame every fifth among quick ones: thirty frames a second all the same */
        uint32_t now = 0, wake = 0;
        int frames = 0, chained = 0;
        bool taken = false;
        while (now < 10000) {
            if (!taken) { wake = mc_frame_wake(now, wake, 33); if (now < wake + 33) now = wake + 33; wake += 33; }
            now += frames % 5 == 0 ? 55 : 18;
            frames++;
            taken = now - wake >= 33;
            if (taken) { wake = mc_frame_chain(now, wake, 33); chained++; }
        }
        CHECK(frames >= 300 && frames <= 304 && chained > 100, "55 ms every fifth frame, 18 the rest, a period of 33: %d frames in 10 s (%d started at once)", frames, chained);
    }
}

/* Whether whole frames are too slow for the rate asked (mc_frame_slow): what the drawing task goes by
 * to draw a fast move as drafts. Times in microseconds, against a period of 40 ms. */
static void test_frame_slow(void)
{
    enum { P = 40000 };
    uint8_t run = 0;
    bool slow = false;
#define WHOLE(us) (slow = mc_frame_slow(slow, &run, MC_FRAME_WHOLE, (us), (us) - 5000, P))
#define DRAFT(draw) (slow = mc_frame_slow(slow, &run, MC_FRAME_DRAFT, (draw) + 8000, (draw), P))
#define PART() (slow = mc_frame_slow(slow, &run, MC_FRAME_PART, 20000, 18000, P))
    CHECK(!WHOLE(20000) && !WHOLE(40000), "whole frames in time: no drafts");
    CHECK(!WHOLE(50000) && run == 0, "up to a quarter over the period: still none, and not counted");
    CHECK(!WHOLE(61000) && !WHOLE(75000) && run == 2, "two whole frames far over the period: not yet");
    CHECK(!PART() && run == 2, "a frame of the face's rows between them tells nothing");
    CHECK(!WHOLE(30000) && run == 0, "one in time: the count starts again");
    CHECK(!WHOLE(93000) && !WHOLE(272000) && !WHOLE(20000) && !WHOLE(84000) && run == 1,
          "late frames now and then (the device busy) are not three in a row");
    CHECK(!WHOLE(61000) && WHOLE(75000) && run == 0, "three in a row far over the period: drafts");
    CHECK(DRAFT(40000) && DRAFT(36000) && run == 0, "drafts that take about the period: a whole frame would not fit, drafts stay");
    CHECK(WHOLE(61000) && WHOLE(45000), "a whole frame after the move, late or nearly in time: still slow");
    CHECK(DRAFT(20001) && run == 0, "a draft a hair over half the period: not quick");
    for (int i = 0; i < 7; i++) DRAFT(11000);
    CHECK(slow && run == 7, "seven quick drafts in a row: not yet");
    CHECK(DRAFT(25000) && run == 0 && DRAFT(11000), "a slower one among them starts the count again");
    for (int i = 0; i < 6; i++) DRAFT(11000);
    CHECK(slow && !DRAFT(20000) && run == 0, "eight quick drafts in a row: a whole frame fits, whole frames again");
    CHECK(!DRAFT(11000) && !DRAFT(40000), "a draft while not slow (the last of a move) tells nothing");
    WHOLE(61000); WHOLE(61000); WHOLE(61000);
    CHECK(slow && !WHOLE(39000), "slow, and one whole frame in time: whole frames at once");
#undef WHOLE
#undef DRAFT
#undef PART
    run = 0;
    CHECK(!mc_frame_slow(false, &run, MC_FRAME_WHOLE, 41250, 40000, 33000) && run == 0
          && !mc_frame_slow(false, &run, MC_FRAME_WHOLE, 41251, 40000, 33000) && run == 1,
          "against a period of 33 ms, 41.25 ms is within a quarter over it and a hair more is late");
    run = 0;
    CHECK(mc_frame_slow(true, &run, MC_FRAME_DRAFT, 20000, 16501, 33000) && run == 0
          && mc_frame_slow(true, &run, MC_FRAME_DRAFT, 20000, 16500, 33000) && run == 1,
          "and a draft of 16.5 ms is quick, a hair more is not");
}

static void test_swap_threads(void)
{
    static uint16_t a[SW_W * SW_H], b[SW_W * SW_H];
    sw_sequence(5, false);
    memset(a, 0, sizeof a); memset(b, 0, sizeof b); memset(disp.screen, 0, sizeof disp.screen); /* it runs twice */
    disp.over = false; disp.refreshes = 0;
    mind_cubo_swap_init(&disp.sw, a, b, SW_W, SW_H, SW_W, MIND_CUBO_RGB565);
    disp.pend[0] = SW_W; disp.pend[1] = SW_H; disp.pend[2] = disp.pend[3] = 0;
    pthread_t th, w;
    CHECK(!pthread_create(&th, NULL, display_thread, NULL), "thread");
    for (int f = 0; f < SW_N; f++) {
        static mind_cubo_glyph_t g;
        g = sw_glyph[f];
        if (mind_cubo_swap_prepare(&disp.sw, &sw_scene[f], &g, false)) {
            rows_job.t = disp.sw.t[!disp.sw.shown];
            rows_job.block = 8;
            __atomic_store_n(&rows_job.next, 0, __ATOMIC_RELAXED);
            CHECK(!pthread_create(&w, NULL, rows_thread, NULL), "thread");
            rows_thread(NULL);
            pthread_join(w, NULL);
        }
        pthread_mutex_lock(&disp.mx);
        int u[4];
        if (mind_cubo_swap_present(&disp.sw, u))
            for (int i = 0; i < 2; i++) { if (u[i] < disp.pend[i]) disp.pend[i] = u[i]; if (u[i + 2] > disp.pend[i + 2]) disp.pend[i + 2] = u[i + 2]; }
        pthread_mutex_unlock(&disp.mx);
    }
    pthread_mutex_lock(&disp.mx);
    disp.over = true;
    pthread_mutex_unlock(&disp.mx);
    pthread_join(th, NULL);
    int dy;
    mind_cubo_target_t t = {a, SW_W, SW_H, SW_W, MIND_CUBO_RGB565};
    mind_cubo_invalidate();
    mind_cubo_prepare_breath(&sw_scene[SW_N - 1], &sw_glyph[SW_N - 1], &t, SW_W, SW_W / 2, SW_H / 2, false, &dy);
    mind_cubo_render_rows(&t, 0, SW_H);
    sw_blit(b, a, dy, SW_ALL);
    CHECK(!memcmp(b, disp.screen, sizeof b), "the screen ends with the last frame (%d refreshes)", disp.refreshes);
}

/* The motion: rolls land exactly corner-on; the colour lands on the state's; the face swaps; the
 * knock holds still; a long run stays finite and inside the reach. */
static int corner_on(const float m[3][3])
{
    float rest[3][3], rt[3][3], q[3][3];
    mind_cubo_rest_matrix(rest);
    for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) rt[i][j] = rest[j][i];
    mind_cubo_mat_mul(rt, m, q);
    for (int i = 0; i < 3; i++) {
        int ones = 0;
        for (int j = 0; j < 3; j++) {
            if (fabsf(fabsf(q[i][j]) - 1) < 1e-4f) ones++;
            else if (fabsf(q[i][j]) >= 1e-4f) return 0;
        }
        if (ones != 1) return 0;
    }
    return 1;
}

static void test_anim(void)
{
    static mind_cubo_anim_t a;
    mind_cubo_anim_init(&a, MIND_CUBO_IDLE, 42);
    static const mind_cubo_state_t seq[] = {MIND_CUBO_LISTENING, MIND_CUBO_THINKING, MIND_CUBO_SPEAKING,
        MIND_CUBO_IDLE, MIND_CUBO_SLEEPING, MIND_CUBO_IDLE, MIND_CUBO_ERROR, MIND_CUBO_IDLE};
    int bad_corner = 0, bad_colour = 0, nonfinite = 0;
    float maxhead = 0;
    for (size_t i = 0; i < sizeof seq / sizeof seq[0]; i++) {
        mind_cubo_anim_set_state(&a, seq[i]);
        for (int f = 0; f < 200; f++) {           /* 3.2 s: the roll (and the speaking dwell) lands */
            mind_cubo_anim_tick(&a, 16);
            const mind_cubo_scene_t *s = mind_cubo_anim_scene(&a);
            for (int k = 0; k < 3; k++) {
                if (!isfinite(s->head[k]) || !isfinite(s->face[k]) || !isfinite(s->colour[k])) nonfinite++;
                if (fabsf(s->head[k]) > maxhead) maxhead = fabsf(s->head[k]);
            }
        }
        const mind_cubo_scene_t *s = mind_cubo_anim_scene(&a);
        if (!corner_on(a.base) || mind_cubo_anim_rolling(&a)) bad_corner++;
        float want[3];
        mind_cubo_state_rgb(seq[i], want);
        for (int k = 0; k < 3; k++) if (fabsf(s->colour[k] - want[k]) > 1e-3f) bad_colour++;
        if (seq[i] == MIND_CUBO_ERROR)
            CHECK(!strcmp(a.glyph_now, "x_x") && fabsf(s->head[0]) < 0.01f && fabsf(s->head[1]) < 0.01f && s->blink == 1,
                  "knocked: x_x, head still, eyes open (%s %f %f %f)", a.glyph_now, s->head[0], s->head[1], s->blink);
        if (seq[i] == MIND_CUBO_SLEEPING)
            CHECK(!strcmp(a.glyph_now, "-.-") && s->breath == s->breath, "asleep: -.-");
    }
    CHECK(bad_corner == 0, "every roll lands corner-on (%d did not)", bad_corner);
    CHECK(bad_colour == 0, "every roll lands on the state's colour (%d channels off)", bad_colour);
    CHECK(nonfinite == 0, "finite throughout");
    CHECK(maxhead <= MC_HEAD_LIMIT_Y + 1e-3f, "the drawn head stays in its reach: %f", maxhead);
    /* an emotion swaps the face at the halfway point of its roll, the face dipping */
    mind_cubo_anim_set_glyph(&a, "ᵔᗜᵔ");
    float min_op = 1, turn_ms = 0;
    int swapped_at = -1;
    for (int f = 0; f < 140; f++) {
        mind_cubo_anim_tick(&a, 10);
        if (turn_ms == 0 && a.turning) turn_ms = a.turn_ms;
        if (mind_cubo_anim_scene(&a)->face_opacity < min_op) min_op = mind_cubo_anim_scene(&a)->face_opacity;
        if (swapped_at < 0 && !strcmp(a.glyph_now, "ᵔᗜᵔ")) swapped_at = f;
    }
    /* motion v2: the 1 s roll lasts 1 s × its drawn length (0.85-1.2) */
    CHECK(turn_ms >= 850 && turn_ms < 1200, "the emotion roll lasts 1 s x its length: %f ms", turn_ms);
    CHECK(fabsf(swapped_at - turn_ms / 20) <= 2, "the face swaps halfway through the roll (frame %d of %.0f ms)", swapped_at, turn_ms);
    CHECK(min_op < 0.16f && min_op > 0.14f, "the face dips to 0.15: %f", min_op);
    /* the level driver opens the mouth; a negative level closes it */
    mind_cubo_anim_set_level(&a, 1);
    for (int f = 0; f < 30; f++) mind_cubo_anim_tick(&a, 16);
    CHECK(mind_cubo_anim_scene(&a)->mouth_open > 0.99f, "level 1 opens to an 'a': %f", mind_cubo_anim_scene(&a)->mouth_open);
    mind_cubo_anim_set_level(&a, -1);
    mind_cubo_anim_tick(&a, 16);
    CHECK(mind_cubo_anim_scene(&a)->mouth_open == 0, "a negative level closes the mouth");
    /* words move the head while speaking on the level, and only then */
    mind_cubo_anim_set_state(&a, MIND_CUBO_IDLE);
    for (int f = 0; f < 250; f++) mind_cubo_anim_tick(&a, 16);
    mind_cubo_anim_set_state(&a, MIND_CUBO_SPEAKING);
    mind_cubo_anim_set_level(&a, 0.5f);
    for (int f = 0; f < 120; f++) mind_cubo_anim_tick(&a, 16);
    float still = 0, moved = 0, h0[3];
    memcpy(h0, mind_cubo_anim_scene(&a)->head, sizeof h0);
    for (int f = 0; f < 120; f++) {
        mind_cubo_anim_tick(&a, 16);
        for (int k = 0; k < 2; k++) if (fabsf(mind_cubo_anim_scene(&a)->head[k] - h0[k]) > still) still = fabsf(mind_cubo_anim_scene(&a)->head[k] - h0[k]);
    }
    for (int w = 0; w < 30; w++) {
        mind_cubo_anim_word(&a, "mucho", w % 5 == 4 ? "es mucho." : "es mucho");
        for (int f = 0; f < 20; f++) {
            mind_cubo_anim_tick(&a, 16);
            for (int k = 0; k < 2; k++) if (fabsf(mind_cubo_anim_scene(&a)->head[k] - h0[k]) > moved) moved = fabsf(mind_cubo_anim_scene(&a)->head[k] - h0[k]);
        }
    }
    CHECK(moved > 3 && moved > 2 * still, "words move the head: %f (without: %f)", moved, still);
    CHECK(mind_cubo_anim_scene(&a)->mouth_open > 0, "and the mouth keeps the level");
    mind_cubo_anim_word(&a, "no", NULL);
    mind_cubo_anim_word(&a, NULL, "no");
    /* a huge or bogus dt is clamped */
    mind_cubo_anim_tick(&a, 1e9f);
    mind_cubo_anim_tick(&a, NAN);
    CHECK(isfinite(mind_cubo_anim_scene(&a)->head[0]), "dt clamped");
}

/* The breath as a translation: the split render, shifted by its whole pixels, is the full render;
 * an identical frame is not drawn again; quiet idle frames repeat. */
static void test_breath_and_cache(void)
{
    const int W = 360, H = 400, box = 346;
    uint8_t *a = calloc((size_t)W * H, 3), *b = calloc((size_t)W * H, 3);
    mind_cubo_target_t ta = {a, W, H, W, MIND_CUBO_RGB888}, tb = {b, W, H, W, MIND_CUBO_RGB888};
    mind_cubo_invalidate();
    mind_cubo_glyph_set(&glyph, "•ᴗ•");
    mind_cubo_scene_t s;
    mind_cubo_scene_rest(&s, MIND_CUBO_THINKING);
    mind_cubo_pose_t p = {4, -9, 1, 0.83f, 0.3f, -0.2f, 0.2f, 0.6f, 1};
    mind_cubo_scene_pose(&s, &p);
    s.motion = 0.4f;
    mind_cubo_render(&s, &glyph, &ta, box, W / 2, H / 2);
    int dy = 0;
    mind_cubo_render_breath(&s, &glyph, &tb, box, W / 2, H / 2, false, &dy);
    int diff = 0, worst = 0;
    for (int y = 0; y < H; y++)
        for (int x = 0; x < W; x++) {
            int ys = y - dy;
            for (int k = 0; k < 3; k++) {
                int va = a[((size_t)y * W + x) * 3 + k], vb = ys >= 0 && ys < H ? b[((size_t)ys * W + x) * 3 + k] : 0;
                if (va != vb) { diff++; if (abs(va - vb) > worst) worst = abs(va - vb); }
            }
        }
    CHECK(dy != 0 && worst <= 1 && diff < 20, "breath split = full render shifted by %d rows (%d channels differ, worst %d)", dy, diff, worst);
    CHECK(!mind_cubo_render_breath(&s, &glyph, &tb, box, W / 2, H / 2, false, &dy), "the same frame again: not drawn");
    mind_cubo_glyph_set(&glyph, "•ᴗ•");
    CHECK(mind_cubo_render_breath(&s, &glyph, &tb, box, W / 2, H / 2, false, &dy), "a new glyph version: drawn");
    /* quiet idle: most frames repeat */
    static mind_cubo_anim_t an;
    mind_cubo_anim_init(&an, MIND_CUBO_IDLE, 3);
    mind_cubo_anim_set_quiet(&an, true);
    for (int i = 0; i < 120; i++) mind_cubo_anim_tick(&an, 33);
    int drawn = 0;
    for (int i = 0; i < 300; i++) {
        mind_cubo_anim_tick(&an, 33);
        drawn += mind_cubo_render_breath(mind_cubo_anim_scene(&an), mind_cubo_anim_glyph(&an), &tb, box, W / 2, H / 2, true, &dy);
    }
    printf("   quiet idle: %d of 300 frames drawn (10 s at 30 fps)\n", drawn);
    CHECK(drawn < 225, "quiet idle skips the repeated frames (%d of 300 drawn)", drawn);
    /* dressed, the same: the springs land and the frames repeat */
    mind_cubo_anim_init(&an, MIND_CUBO_IDLE, 3);
    mind_cubo_anim_set_quiet(&an, true);
    mind_cubo_anim_set_accessory(&an, MIND_CUBO_SLOT_EYES, mind_cubo_accessory_index("monoculo"), MIND_CUBO_DEFAULT_COLOUR);
    mind_cubo_anim_set_accessory(&an, MIND_CUBO_SLOT_FACE, mind_cubo_accessory_index("morsa"), MIND_CUBO_DEFAULT_COLOUR);
    mind_cubo_anim_set_accessory(&an, MIND_CUBO_SLOT_HEAD, mind_cubo_accessory_index("gorro"), MIND_CUBO_DEFAULT_COLOUR); /* its sway lands too */
    for (int i = 0; i < 120; i++) mind_cubo_anim_tick(&an, 33);
    int dressed = 0;
    for (int i = 0; i < 300; i++) {
        mind_cubo_anim_tick(&an, 33);
        dressed += mind_cubo_render_breath(mind_cubo_anim_scene(&an), mind_cubo_anim_glyph(&an), &tb, box, W / 2, H / 2, true, &dy);
    }
    printf("   quiet idle, dressed: %d of 300 frames drawn\n", dressed);
    CHECK(dressed <= drawn + 15, "dressed, quiet idle still skips the repeated frames (%d of 300 drawn, %d bare)", dressed, drawn);
    free(a); free(b);
}


/* ── The face while the cube spins (cubeRig faceSpinPose) ─────────────────────────────────── */

static void test_face_spin(void)
{
    float f[3];
    mind_cubo_face_spin(0, f);
    CHECK(f[0] == 0 && fabsf(f[1]) < 1e-6f && fabsf(f[2]) < 1e-6f, "at corner-on the face is at rest: %f %f %f", f[0], f[1], f[2]);
    mind_cubo_face_spin(0.25f, f);
    CHECK(NEAR(f[0], 6.3 / 2, 1e-5), "a quarter turn: half the drop (%f)", f[0]);
    mind_cubo_face_spin(0.5f, f);
    CHECK(NEAR(f[0], 6.3, 1e-5) && fabsf(f[1]) < 1e-4f && fabsf(f[2]) < 1e-4f, "half a turn: all the drop, no wobble (%f %f %f)", f[0], f[1], f[2]);
    /* the eyes' middle, relative to the cube's centre: FACE_LAYOUT eyeY x 0.693 + the drop, -8.3 -> -2.0 */
    CHECK(NEAR(MC_EYE_Y * MC_FACE_WIDTH / 100 + f[0], -2.0, 0.02), "the eyes' middle comes down to -2.0 (%f)", MC_EYE_Y * MC_FACE_WIDTH / 100 + f[0]);
    mind_cubo_face_spin(1.0f / 3, f);
    CHECK(NEAR(f[1], -14, 1e-4) && NEAR(f[2], -4.2, 1e-4) && NEAR(f[0], 6.3 * 0.75, 1e-4),
          "the wobble's peak at a third: rotY -14, rotZ -4.2 (right eye up first), drop 3/4 (%f %f %f)", f[1], f[2], f[0]);
    mind_cubo_face_spin(2.0f / 3, f);
    CHECK(NEAR(f[1], 14, 1e-4) && NEAR(f[2], 4.2, 1e-4), "and the other way at two thirds (%f %f)", f[1], f[2]);
    /* in phase (rotY/rotZ = 14/4.2 everywhere), bounded, periodic, smooth */
    float worst = 0, prev[3];
    mind_cubo_face_spin(0, prev);
    bool bounded = true, phase = true, periodic = true;
    for (int i = 1; i <= 2000; i++) {
        float p = (float)i / 1000.0f, g[3];
        mind_cubo_face_spin(p, f);
        mind_cubo_face_spin(p - 1, g);
        for (int j = 0; j < 3; j++) {
            float d = fabsf(f[j] - prev[j]);
            if (d > worst) worst = d;
            if (!NEAR(f[j], g[j], 1e-4)) periodic = false;
        }
        if (f[0] < -1e-6f || f[0] > 6.3f + 1e-5f || fabsf(f[1]) > 14 + 1e-4f || fabsf(f[2]) > 4.2f + 1e-4f) bounded = false;
        if (!NEAR(f[1] * 4.2f, f[2] * 14, 1e-3)) phase = false;
        memcpy(prev, f, sizeof prev);
    }
    CHECK(bounded, "drop in [0, 6.3], |rotY| <= 14, |rotZ| <= 4.2");
    CHECK(phase, "roll and vertical turn in phase");
    CHECK(periodic, "periodic in the phase");
    /* the steepest is rotY's at half a turn: 14 / (sqrt3/2 * 3/4) * 2pi per turn */
    CHECK(worst <= 0.1355f, "smooth (Lipschitz 135.4 deg per turn): at most %f per thousandth of a turn", worst);
    mind_cubo_face_spin(NAN, f);
    CHECK(f[0] == 0 && fabsf(f[1]) < 1e-6f && fabsf(f[2]) < 1e-6f, "a phase that is not a number: at rest");
}

/* The motion layer: spinning, the scene carries faceSpinPose at the spin's phase; stopped part way
 * it finishes the turn (motion v2) with no jump, the same at any frame rate. */
static mind_cubo_anim_t spin_anim;

static void spin_run(float dt, float spin_ms, float after_ms, float out[3])
{
    mind_cubo_anim_init(&spin_anim, MIND_CUBO_IDLE, 3);
    mind_cubo_anim_set_spin(&spin_anim, true);
    for (float t = 0; t < spin_ms - 1e-3f; t += dt) mind_cubo_anim_tick(&spin_anim, fminf(dt, spin_ms - t));
    mind_cubo_anim_set_spin(&spin_anim, false);
    for (float t = 0; t < after_ms - 1e-3f; t += dt) mind_cubo_anim_tick(&spin_anim, fminf(dt, after_ms - t));
    memcpy(out, mind_cubo_anim_scene(&spin_anim)->face_spin, 3 * sizeof(float));
}

static void test_spin_motion(void)
{
    const float dt = 1000.0f / 60;
    mind_cubo_anim_init(&spin_anim, MIND_CUBO_IDLE, 3);
    mind_cubo_anim_set_spin(&spin_anim, true);
    float t = 0, worst = 0, last[3] = {0, 0, 0};
    bool follows = true;
    for (int i = 0; i < 600; i++) { /* two turns */
        mind_cubo_anim_tick(&spin_anim, dt);
        t += dt;
        const float *fs = mind_cubo_anim_scene(&spin_anim)->face_spin;
        float want[3];
        mind_cubo_face_spin(fmodf(t, 5000) / 5000, want);
        for (int j = 0; j < 3; j++) {
            if (!NEAR(fs[j], want[j], 2e-3)) follows = false;
            if (fabsf(fs[j] - last[j]) > worst) worst = fabsf(fs[j] - last[j]);
            last[j] = fs[j];
        }
    }
    CHECK(follows, "spinning, the face takes faceSpinPose at the turn's phase");
    CHECK(worst <= 0.452f, "and moves smoothly (135.4 / 300): at most %f per 60 Hz frame", worst);

    /* stopped at 0.37 of a turn (near the roll's peak), motion v2: the face goes on following the
     * turn to its end, where it is at rest (faceSpinPose(1) = 0): no jump, no easing back */
    mind_cubo_anim_init(&spin_anim, MIND_CUBO_IDLE, 3);
    mind_cubo_anim_set_spin(&spin_anim, true);
    for (t = 0; t < 1850; t += dt) mind_cubo_anim_tick(&spin_anim, dt);
    float before[3];
    memcpy(before, mind_cubo_anim_scene(&spin_anim)->face_spin, sizeof before);
    CHECK(before[0] > 4 && before[2] < -3.5f, "near the peak: drop %f, roll %f", before[0], before[2]);
    mind_cubo_anim_set_spin(&spin_anim, false);
    bool still_follows = true;
    float rest_at = -1, step_worst = 0, prev[3];
    memcpy(prev, before, sizeof prev);
    for (int i = 1; i <= 240; i++) {
        mind_cubo_anim_tick(&spin_anim, dt);
        const float *fs = mind_cubo_anim_scene(&spin_anim)->face_spin;
        if (spin_anim.spin_clock > 0) {
            float want[3];
            mind_cubo_face_spin(spin_anim.spin_clock / 5000, want);
            for (int j = 0; j < 3; j++) if (!NEAR(fs[j], want[j], 2e-3)) still_follows = false;
        }
        for (int j = 0; j < 3; j++) { step_worst = fmaxf(step_worst, fabsf(fs[j] - prev[j])); prev[j] = fs[j]; }
        if (rest_at < 0 && fs[0] == 0 && fs[1] == 0 && fs[2] == 0) rest_at = (float)i * dt;
    }
    CHECK(still_follows, "stopped, the face follows the turn to its end");
    CHECK(step_worst <= 0.452f, "with no jump: at most %f per 60 Hz frame", step_worst);
    CHECK(rest_at > 3100 && rest_at < 3200, "exactly at rest when the turn ends, 3150 ms later: %f ms", rest_at);
    CHECK(mind_cubo_anim_scene(&spin_anim)->face_spin[0] == 0 && !mind_cubo_anim_spin_moving(&spin_anim), "and stays there");

    /* on again before it stops: it simply goes on (the clock runs on, no restart) */
    mind_cubo_anim_init(&spin_anim, MIND_CUBO_IDLE, 3);
    mind_cubo_anim_set_spin(&spin_anim, true);
    for (int i = 0; i < 60; i++) mind_cubo_anim_tick(&spin_anim, 20);
    mind_cubo_anim_set_spin(&spin_anim, false);
    mind_cubo_anim_tick(&spin_anim, 20);
    mind_cubo_anim_set_spin(&spin_anim, true);
    mind_cubo_anim_tick(&spin_anim, 20);
    CHECK(NEAR(spin_anim.spin_clock, 62 * 20, 1e-2), "off and on again mid-turn, the clock runs on: %f", spin_anim.spin_clock);
    for (int i = 0; i < 300; i++) mind_cubo_anim_tick(&spin_anim, 20);
    CHECK(mind_cubo_anim_spin_moving(&spin_anim) && NEAR(spin_anim.spin_clock, 362 * 20 - 5000, 1e-1),
          "and on, it does not stop at the whole turn: %f", spin_anim.spin_clock);

    /* frame-rate independent: the same pose after the same time at 100, 60 and 20 fps */
    float a[3], b[3], c[3];
    spin_run(10, 1850, 300, a);
    spin_run(dt, 1850, 300, b);
    spin_run(50, 1850, 300, c);
    CHECK(NEAR(a[0], c[0], 2e-3 * fabs(a[0]) + 1e-4) && NEAR(a[2], c[2], 2e-3 * fabs(a[2]) + 1e-4)
          && NEAR(a[0], b[0], 2e-3 * fabs(a[0]) + 1e-4), "finishing: %f %f %f (drop at 100/60/20 fps)", a[0], b[0], c[0]);

    /* the spin's clock wraps at whole turns: an hour of spin is still exact */
    mind_cubo_anim_init(&spin_anim, MIND_CUBO_IDLE, 3);
    mind_cubo_anim_set_spin(&spin_anim, true);
    for (int i = 0; i < 72000 + 33; i++) mind_cubo_anim_tick(&spin_anim, 50);
    CHECK(spin_anim.spin_clock >= 0 && spin_anim.spin_clock < 5000 && NEAR(spin_anim.spin_clock, 33 * 50, 0.5),
          "the clock after an hour and 1650 ms: %f", spin_anim.spin_clock);
}

/* Rendered: the drop lowers the features by drop x px-per-unit; the roll's negative turn lifts the
 * right eye (anticlockwise on the y-down screen). */
static void feature_centroids(const uint8_t *rgb, int box, const float cube[3], float *ly, float *ry, float *all_y)
{
    double sl = 0, nl = 0, sr = 0, nr = 0;
    for (int y = 0; y < box; y++)
        for (int x = 0; x < box; x++) {
            const uint8_t *p = rgb + 3 * ((size_t)y * box + x);
            int d = abs(p[0] - (int)lroundf(cube[0])) + abs(p[1] - (int)lroundf(cube[1])) + abs(p[2] - (int)lroundf(cube[2]));
            float ux = (float)x + 0.5f - box / 2.0f, uy = (float)y + 0.5f - box / 2.0f;
            if (ux * ux + uy * uy > (0.31f * box) * (0.31f * box)) continue; /* the hull's edge is further out */
            if (d < 6) continue; /* the cube's own colour */
            double w = 1; /* any feature pixel */
            if (x < box / 2) { sl += w * y; nl += w; } else { sr += w * y; nr += w; }
        }
    *ly = nl > 0 ? (float)(sl / nl) : 0;
    *ry = nr > 0 ? (float)(sr / nr) : 0;
    *all_y = nl + nr > 0 ? (float)((sl + sr) / (nl + nr)) : 0;
}

/* Stopped part way the body finishes its turn (motion v2: the whole turn, at the spin's own speed, no
 * easing back): no frame jumps, it stops on the frame that completes the turn, and it ends exactly at
 * the rest orientation (the same as never having spun). */
static float orient_gap(const float a[3][3], const float b[3][3])
{
    float m = 0;
    for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) m = fmaxf(m, fabsf(a[i][j] - b[i][j]));
    return m;
}

static void spin_stop_at(float stop_ms, float dt)
{
    static mind_cubo_anim_t still;
    mind_cubo_anim_init(&still, MIND_CUBO_IDLE, 3);
    mind_cubo_anim_set_quiet(&still, true);
    mind_cubo_anim_init(&spin_anim, MIND_CUBO_IDLE, 3);
    mind_cubo_anim_set_quiet(&spin_anim, true);
    mind_cubo_anim_set_spin(&spin_anim, true);
    for (float t = 0; t < stop_ms; t += dt) { mind_cubo_anim_tick(&spin_anim, dt); mind_cubo_anim_tick(&still, dt); }
    float prev[3][3];
    memcpy(prev, mind_cubo_anim_scene(&spin_anim)->orient, sizeof prev);
    const float clock = spin_anim.spin_clock;
    const float ms = fminf(dt, 50); /* the motion's clock steps at most 50 ms a tick (MAX_STEP_MS) */
    mind_cubo_anim_set_spin(&spin_anim, false);
    float worst = 0, stopped_after = -1;
    for (int i = 1; i <= (int)(5100 / ms) + 2; i++) {
        mind_cubo_anim_tick(&spin_anim, dt); mind_cubo_anim_tick(&still, dt);
        const float (*o)[3] = (const float (*)[3])mind_cubo_anim_scene(&spin_anim)->orient;
        worst = fmaxf(worst, orient_gap(o, (const float (*)[3])prev));
        memcpy(prev, o, sizeof prev);
        if (stopped_after < 0 && !mind_cubo_anim_spin_moving(&spin_anim)) stopped_after = (float)i * ms;
    }
    /* a frame's turn: at most 1.25x the nominal 2 pi / 5 s (the drifting axis), an entry at most that */
    const float step = 1.25f * 2 * MC_PI / 5000 * ms;
    CHECK(worst < 1.1f * step + 1e-3f, "stopped at %.0f ms at %.0f ms/frame, the body goes on at the spin's speed: worst step %f of %f",
          stop_ms, dt, worst, step);
    CHECK(stopped_after > 0 && stopped_after >= 5000 - clock - 1e-2f && stopped_after < 5000 - clock + ms + 1e-2f,
          "it stops on the frame that ends the turn: %.1f ms after %.1f ms into it", stopped_after, clock);
    CHECK(orient_gap((const float (*)[3])mind_cubo_anim_scene(&spin_anim)->orient,
                     (const float (*)[3])mind_cubo_anim_scene(&still)->orient) == 0,
          "and it ends exactly where a cube that never spun is (stopped at %.0f ms)", stop_ms);
    CHECK(spin_anim.scene.stretch_m1 == 0 && spin_anim.scene.face_spin[0] == 0 && spin_anim.scene.face_spin[1] == 0
          && spin_anim.scene.face_spin[2] == 0, "with no stretch and the face at rest");
}

static void test_spin_stop_body(void)
{
    static const float stops[] = {100, 1850, 2400, 2600, 4000, 4950};   /* just after corner-on .. just before it */
    for (size_t i = 0; i < sizeof stops / sizeof stops[0]; i++) {
        spin_stop_at(stops[i], 1000.0f / 60);
        spin_stop_at(stops[i], 1000.0f / 10);                          /* the watch's 10 fps */
    }
}

static void test_spin_render(void)
{
    const int box = 404;
    static uint8_t rgb[404 * 404 * 3];
    static mind_cubo_glyph_t g;
    mind_cubo_glyph_set(&g, "•_•"); /* no mouth below the eyes to blur the halves: '_' is centred */
    mind_cubo_target_t tg = {rgb, box, box, box, MIND_CUBO_RGB888};
    mind_cubo_scene_t s;
    mind_cubo_scene_rest(&s, MIND_CUBO_IDLE);
    mind_cubo_invalidate();
    mind_cubo_render(&s, &g, &tg, box, box / 2, box / 2);
    float l0, r0, y0;
    feature_centroids(rgb, box, s.colour, &l0, &r0, &y0);
    s.face_spin[0] = 6.3f;
    mind_cubo_invalidate();
    mind_cubo_render(&s, &g, &tg, box, box / 2, box / 2);
    float l1, r1, y1;
    feature_centroids(rgb, box, s.colour, &l1, &r1, &y1);
    CHECK(NEAR(y1 - y0, 6.3 * box / 100.0, 0.3), "the drop lowers the face %f px (want %f)", y1 - y0, 6.3 * box / 100.0);
    CHECK(NEAR(l0, r0, 0.05), "at rest both eyes at one height (%f %f)", l0, r0);
    s.face_spin[0] = 0; s.face_spin[2] = -4.2f;
    mind_cubo_invalidate();
    mind_cubo_render(&s, &g, &tg, box, box / 2, box / 2);
    float l2, r2, y2;
    feature_centroids(rgb, box, s.colour, &l2, &r2, &y2);
    CHECK(r2 < l2 - 2, "rotZ -4.2: the right eye rises (left %f, right %f)", l2, r2);
    /* the wobble turns the plane in place: it does not carry the face round the cube */
    s.face_spin[2] = 0; s.face_spin[1] = -14;
    mind_cubo_invalidate();
    mind_cubo_render(&s, &g, &tg, box, box / 2, box / 2);
    float l3, r3, y3;
    feature_centroids(rgb, box, s.colour, &l3, &r3, &y3);
    CHECK(NEAR(y3, y0, 1.0), "rotY alone keeps the face's height (%f vs %f)", y3, y0);
}

/* Motion v2: every turn a little different. The variation's maths against known
 * cases and the library's draws; the wobble and the jiggle vanish at both ends of a turn and the roll
 * still lands exactly corner-on; the spin's axis drifts and a whole turn is still the identity; the
 * renderer stretches the body (height x h, width x 1/sqrt h) and carries the face on the wobble. */
static float v2_axis_gap(const float a[3], const float b[3])
{
    return fmaxf(fabsf(a[0] - b[0]), fmaxf(fabsf(a[1] - b[1]), fabsf(a[2] - b[2])));
}

static void test_motion_v2(void)
{
    /* the draws in the library's order (cubeRoll.test.ts: the same nine numbers, the same answer) */
    mind_cubo_turn_variation_t v;
    const float u0[MIND_CUBO_TURN_DRAWS] = {0.5f, 0.7f, 0.99f, 0.5f, 0.25f, 0, 0.2f, 1 - 1e-7f, 0};
    mind_cubo_turn_variation(u0, &v);
    const float up[3] = {0, 1, 0};
    CHECK(NEAR(v.jiggle, 0.12, 1e-6) && v.waves == 6 && v2_axis_gap(v.axis, up) < 1e-6f && NEAR(v.wobble, -0.12, 1e-6)
          && NEAR(v.harmonic, 0.45, 1e-6) && NEAR(v.length, 0.85, 1e-6),
          "the draws' order: jiggle %f, waves %d, axis (%f %f %f), wobble %f, harmonic %f, length %f",
          v.jiggle, v.waves, v.axis[0], v.axis[1], v.axis[2], v.wobble, v.harmonic, v.length);

    unsigned r = 777;
    int bad_range = 0, bad_ends = 0, bad_volume = 0;
    for (int n = 0; n < 500; n++) {
        float u[MIND_CUBO_TURN_DRAWS];
        for (int i = 0; i < MIND_CUBO_TURN_DRAWS; i++) { r = r * 1103515245u + 12345u; u[i] = (float)((r >> 8) & 0xffffff) / 16777216.0f; }
        mind_cubo_turn_variation(u, &v);
        const float len = sqrtf(v.axis[0] * v.axis[0] + v.axis[1] * v.axis[1] + v.axis[2] * v.axis[2]);
        if (fabsf(v.jiggle) < 0.09f || fabsf(v.jiggle) >= 0.15f || v.waves < 4 || v.waves > 6 || fabsf(len - 1) > 1e-5f
            || fabsf(v.wobble) < 0.12f || fabsf(v.wobble) >= 0.3f || fabsf(v.harmonic) > 0.45f || v.length < 0.85f || v.length >= 1.2f)
            bad_range++;
        if (mind_cubo_turn_wobble(&v, 0) != 0 || mind_cubo_turn_wobble(&v, 1) != 0 || mind_cubo_turn_stretch(&v, 0) != 0
            || mind_cubo_turn_stretch(&v, 1) != 0 || mind_cubo_turn_wobble(&v, NAN) != 0 || mind_cubo_turn_stretch(&v, 1.5f) != 0)
            bad_ends++;
        for (int k = 1; k < 100; k++) {
            const float p = k / 100.0f, h = 1 + mind_cubo_turn_stretch(&v, p);
            if (fabsf(h - 1) > fabsf(v.jiggle) + 1e-6f
                || fabsf(mind_cubo_turn_wobble(&v, p)) > fabsf(v.wobble) * (1 + fabsf(v.harmonic)) + 1e-6f)
                bad_volume++;
        }
    }
    CHECK(bad_range == 0, "every variation in its ranges, its axis unit (%d not)", bad_range);
    CHECK(bad_ends == 0, "the wobble is 0 and the jiggle 1 at q = 0 and q = 1, and outside (%d not)", bad_ends);
    CHECK(bad_volume == 0, "between, within their sizes (%d samples not)", bad_volume);

    /* a roll with its wobble lands exactly corner-on, with no stretch and no face turn left */
    int bad_land = 0, mid_corner = 0, bad_face = 0;
    for (unsigned seed = 1; seed <= 30; seed++) {
        static mind_cubo_anim_t a;
        mind_cubo_anim_init(&a, MIND_CUBO_IDLE, seed);
        mind_cubo_anim_set_quiet(&a, true);
        mind_cubo_anim_set_state(&a, MIND_CUBO_LISTENING);
        mind_cubo_anim_tick(&a, 16);
        for (int f = 0; f < 200 && a.turning; f++) {
            const float p = fminf(1, (a.clock + 16 - a.turn_start) / a.turn_ms);
            mind_cubo_anim_tick(&a, 16);
            const mind_cubo_scene_t *sc = mind_cubo_anim_scene(&a);
            if (a.turning) {
                if (corner_on(sc->orient) && p > 0.2f && p < 0.8f) mid_corner++;
                if (fabsf(sc->face_turn[3] - 0.6f * mind_cubo_turn_wobble(&a.turn_var, p)) > 1e-5f) bad_face++;
            }
        }
        const mind_cubo_scene_t *sc = mind_cubo_anim_scene(&a);
        if (a.turning || !corner_on(sc->orient) || memcmp(sc->orient, a.base, sizeof a.base) || sc->stretch_m1 != 0 || sc->face_turn[3] != 0)
            bad_land++;
    }
    CHECK(bad_land == 0, "every roll lands exactly corner-on, the stretch and face turn gone (%d not)", bad_land);
    CHECK(mid_corner == 0, "and is not corner-on mid-turn (%d frames were)", mid_corner);
    CHECK(bad_face == 0, "the face rides 0.6 of the wobble (%d frames not)", bad_face);

    /* the spin: the identity at whole turns, whatever the drift; the axis drifts */
    int bad_whole = 0;
    for (int n = 0; n <= 12; n++) {
        float m[3][3];
        mind_cubo_spin_turn(5000.0f * n, m);
        for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) if (m[i][j] != (i == j ? 1.0f : 0.0f)) bad_whole++;
        if (mind_cubo_spin_stretch(5000.0f * n) != 0 || fabsf(mind_cubo_spin_stretch(5000.0f * n + 2500)) > 1e-5f) bad_whole++;
    }
    CHECK(bad_whole == 0, "the spin is exactly the identity at every whole turn, unstretched at whole and half turns");
    CHECK(NEAR(mind_cubo_spin_stretch(625), 0.035, 1e-6) && NEAR(mind_cubo_spin_stretch(1875), -0.035, 1e-6),
          "and stretches 3.5%% twice a turn: %f %f", mind_cubo_spin_stretch(625), mind_cubo_spin_stretch(1875));
    float axis_at[2][3];
    const float times[2] = {1250, 10000 + 1250};
    for (int k = 0; k < 2; k++) {
        float m[3][3];
        mind_cubo_spin_turn(times[k], m); /* a quarter turn: the axis from the antisymmetric part */
        float ax[3] = {m[2][1] - m[1][2], m[0][2] - m[2][0], m[1][0] - m[0][1]};
        const float l = sqrtf(ax[0] * ax[0] + ax[1] * ax[1] + ax[2] * ax[2]);
        const float x = 0.35f + 0.2f * sinf(times[k] / 1900), z = 0.3f + 0.2f * cosf(times[k] / 2700), n = sqrtf(x * x + 1 + z * z);
        const float want[3] = {x / n, 1 / n, z / n};
        for (int i = 0; i < 3; i++) axis_at[k][i] = ax[i] / l;
        CHECK(v2_axis_gap(axis_at[k], want) < 1e-4f, "the spin's axis at %.0f ms is (0.35 + 0.2 sin t/1900, 1, 0.3 + 0.2 cos t/2700)", times[k]);
    }
    CHECK(v2_axis_gap(axis_at[0], axis_at[1]) > 0.1f, "and it drifts: %f apart 10 s later", v2_axis_gap(axis_at[0], axis_at[1]));

    /* rendered: the stretch scales the body about the box's centre, the volume kept; exactly with the
     * mesh, and the flat body's outline within its round corners' approximation */
    const int box = 404;
    static uint8_t rgb[404 * 404 * 3];
    static mind_cubo_glyph_t g;
    mind_cubo_glyph_set(&g, "•_•");
    mind_cubo_target_t tg = {rgb, box, box, box, MIND_CUBO_RGB888};
    const bool mesh_was_on = mc_body_colours() != NULL; /* MALLA=1: main set a mesh, put back at the end */
    const mind_cubo_mesh_t *mesh = mind_cubo_mesh_cube();
    const size_t need = mind_cubo_mesh_work_size(mesh);
    void *work = malloc(need); /* malloc: aligned for any type, as the mesh asks (4 bytes) */
    for (int body = 0; body < 2; body++) {
        if (body) mind_cubo_set_mesh(mesh, work, need); else mind_cubo_set_mesh(NULL, NULL, 0);
        CHECK(work && (mc_body_colours() != NULL) == (body == 1), "the body is the %s one", body ? "mesh" : "flat");
        float ext[2][4];
        for (int k = 0; k < 2; k++) {
            mind_cubo_scene_t sc;
            mind_cubo_scene_rest(&sc, MIND_CUBO_IDLE);
            sc.stretch_m1 = k ? 0.12f : 0;
            memset(rgb, 0, sizeof rgb);
            mind_cubo_invalidate();
            mind_cubo_render(&sc, &g, &tg, box, box / 2, box / 2);
            float x0 = box, x1 = -1, y0 = box, y1 = -1;
            for (int y = 0; y < box; y++)
                for (int x = 0; x < box; x++) {
                    const uint8_t *px = rgb + 3 * ((size_t)y * box + x);
                    if (px[0] + px[1] + px[2] < 3 * 64) continue; /* half covered or more */
                    if (x < x0) x0 = (float)x;
                    if (x > x1) x1 = (float)x;
                    if (y < y0) y0 = (float)y;
                    if (y > y1) y1 = (float)y;
                }
            ext[k][0] = x0; ext[k][1] = x1; ext[k][2] = y0; ext[k][3] = y1;
        }
        const float h0 = ext[0][3] - ext[0][2] + 1, h1 = ext[1][3] - ext[1][2] + 1, w0 = ext[0][1] - ext[0][0] + 1, w1 = ext[1][1] - ext[1][0] + 1;
        /* the flat body: (1.12 x 27.3 + 11 sqrt(1.12 / sqrt 1.12)) / 38.3 tall, its width likewise */
        const double tol = body ? 0.01 : 0.035;
        CHECK(NEAR(h1 / h0, 1.12, tol) && NEAR(w1 / w0, 1 / sqrt(1.12), tol), "%s body stretched 1.12: height x %f, width x %f (want 1.12, %f)",
              body ? "the mesh" : "the flat", h1 / h0, w1 / w0, 1 / sqrt(1.12));
        CHECK(NEAR((ext[1][2] + ext[1][3]) / 2, (ext[0][2] + ext[0][3]) / 2, 1) && NEAR((ext[1][0] + ext[1][1]) / 2, (ext[0][0] + ext[0][1]) / 2, 1),
              "about the box's centre");
    }
    if (mesh_was_on) mind_cubo_set_mesh(mesh, work, need); /* as main() left it (this buffer then never freed) */
    else { mind_cubo_set_mesh(NULL, NULL, 0); free(work); }

    /* rendered: a wobble about the vertical carries the face sideways by FACE_DEPTH sin(angle): the
     * mouth '_' (on the plane's vertical axis, so the plane's own turn leaves it there) moves by that */
    float cx[2];
    int mouth_row = -1;
    for (int k = 0; k < 2; k++) {
        mind_cubo_scene_t sc;
        mind_cubo_scene_rest(&sc, MIND_CUBO_IDLE);
        if (k) { sc.face_turn[1] = 1; sc.face_turn[3] = 0.2f; }
        mind_cubo_invalidate();
        mind_cubo_render(&sc, &g, &tg, box, box / 2, box / 2);
        const int c0 = (int)lroundf(sc.colour[0]), c1 = (int)lroundf(sc.colour[1]), c2 = (int)lroundf(sc.colour[2]);
#define FEATURE(x, y) (abs(rgb[3 * ((size_t)(y) * box + (x))] - c0) + abs(rgb[3 * ((size_t)(y) * box + (x)) + 1] - c1) \
                       + abs(rgb[3 * ((size_t)(y) * box + (x)) + 2] - c2) >= 40)
        if (k == 0) { /* at rest the mouth is all there is within 30 px of the centre's column */
            int top = -1, bottom = -1;
            for (int y = 0; y < box; y++)
                for (int x = box / 2 - 30; x < box / 2 + 30; x++)
                    if (FEATURE(x, y)) { if (top < 0) top = y; bottom = y; break; }
            mouth_row = (top + bottom) / 2;
        }
        int best = 0, best_x0 = 0;
        const int lo = box / 2 - box / 4, hi = box / 2 + box / 4; /* inside the cube, off its black surround */
        for (int x = lo; x < hi;) { /* the longest run of feature on the mouth's row */
            if (!FEATURE(x, mouth_row)) { x++; continue; }
            int x1 = x;
            while (x1 < hi && FEATURE(x1, mouth_row)) x1++;
            if (x1 - x > best) { best = x1 - x; best_x0 = x; }
            x = x1;
        }
#undef FEATURE
        cx[k] = best_x0 + best / 2.0f;
    }
    const float want_dx = MC_FACE_DEPTH * sinf(0.2f) * box / 100.0f;
    CHECK(mouth_row > 0 && NEAR(cx[1] - cx[0], want_dx, 1.5), "the wobble carries the face %f px to the right (want %f)", cx[1] - cx[0], want_dx);
}

/* The spans (rows skipping the pixels away from the features' edges and the hull's corners) draw
 * the very same pixels as without them: every default glyph in random poses (turned, rolled with
 * the shading, spun, blinking down to the limit, looking, the mouth open or pressed, the face
 * dipped, the breath's fractions), at several boxes, both formats, the box partly off the target. */
static unsigned spans_rng = 12345;
static float spans_rand(void)
{
    spans_rng = spans_rng * 1664525u + 1013904223u;
    return (float)(spans_rng >> 8) / 16777216.0f;
}

static void test_spans(void)
{
    static const int BOXES[] = {404, 346, 500, 211, 404};
    static uint8_t a[520 * 520 * 3], b[520 * 520 * 3];
    static mind_cubo_glyph_t g;
    int n = (int)(sizeof ALL / sizeof ALL[0]), frames = 0, bad = 0, worst = 0, bounds_bad = 0;
    for (int i = 0; i < n; i++) {
        CHECK(mind_cubo_glyph_set(&g, ALL[i]), "glyph %s", ALL[i]);
        for (int k = 0; k < 7; k++) {
            mind_cubo_scene_t s;
            mind_cubo_scene_rest(&s, (mind_cubo_state_t)((i + k) % MIND_CUBO_STATE_COUNT));
            mind_cubo_pose_t p = {(spans_rand() - 0.5f) * 30, (spans_rand() - 0.5f) * 40, (spans_rand() - 0.5f) * 10,
                                  spans_rand() * 2 - 1, spans_rand() * 2 - 1, spans_rand() * 2 - 1,
                                  k == 3 ? 1.0f : spans_rand(), spans_rand() * 2 - 1, 0.5f + spans_rand()};
            mind_cubo_scene_pose(&s, &p);
            if (k % 2) { /* rolled, with the light and shade */
                float axis[3] = {spans_rand() - 0.5f, spans_rand() - 0.5f, spans_rand() - 0.5f}, rest[3][3], rot[3][3];
                mind_cubo_rest_matrix(rest);
                mind_cubo_rot_axis(axis, spans_rand() * 3.0f, rot);
                mind_cubo_mat_mul(rest, rot, s.orient);
                s.motion = spans_rand();
            }
            if (k == 5) mind_cubo_face_spin(spans_rand(), s.face_spin);
            if (k == 6) s.face_opacity = spans_rand();
            const int box = BOXES[k % 5], W = box + 8, H = box + 8;
            const bool rgb = k == 2;
            const int cx = k == 4 ? box / 3 : W / 2, cy = k == 4 ? H - box / 3 : H / 2; /* partly off */
            mind_cubo_target_t ta = {a, W, H, W, rgb ? MIND_CUBO_RGB888 : MIND_CUBO_RGB565};
            mind_cubo_target_t tb = {b, W, H, W, rgb ? MIND_CUBO_RGB888 : MIND_CUBO_RGB565};
            size_t bytes = (size_t)W * H * (rgb ? 3 : 2);
            memset(a, 0x55, bytes);
            memset(b, 0x55, bytes);
            int ra[4] = {0, 0, 0, 0}, rb[4] = {0, 0, 0, 0};
            mind_cubo_set_spans(false);
            mind_cubo_invalidate();
            mind_cubo_render(&s, &g, &ta, box, cx, cy);
            bool ka = mind_cubo_bounds(&ta, &ra[0], &ra[1], &ra[2], &ra[3]);
            mind_cubo_set_spans(true);
            mind_cubo_invalidate();
            mind_cubo_render(&s, &g, &tb, box, cx, cy);
            bool kb = mind_cubo_bounds(&tb, &rb[0], &rb[1], &rb[2], &rb[3]);
            /* and the same drawn rectangle: the damage areas (what the display refreshes) too */
            if (ka != kb || memcmp(ra, rb, sizeof ra)) bounds_bad++;
            frames++;
            if (memcmp(a, b, bytes)) {
                int d = 0;
                for (size_t q = 0; q < bytes; q++) d += a[q] != b[q];
                if (d > worst) worst = d;
                if (!bad) printf("   spans differ: %s pose %d box %d (%d bytes)\n", ALL[i], k, box, d);
                bad++;
            }
        }
    }
    CHECK(bad == 0, "spans on = spans off, pixel for pixel (%d of %d frames differ, worst %d bytes)", bad, frames, worst);
    CHECK(bounds_bad == 0, "spans on = spans off, the same drawn rectangle (%d of %d frames differ)", bounds_bad, frames);

    /* an animated run through two alternated buffers (the incremental clear, the breath split):
     * every frame's hash, without the spans and with them */
    static mind_cubo_anim_t an;
    static uint16_t buf[2][404 * 404];
    static uint64_t hash[240];
    int sbad = 0, drawn = 0;
    for (int on = 0; on < 2; on++) {
        mind_cubo_set_spans(on);
        mind_cubo_anim_init(&an, MIND_CUBO_IDLE, 7);
        memset(buf, 0, sizeof buf);
        mind_cubo_invalidate();
        for (int f = 0; f < 240; f++) {
            if (f == 20) mind_cubo_anim_set_state(&an, MIND_CUBO_SPEAKING);
            if (f == 80) mind_cubo_anim_set_glyph(&an, "$_$");
            if (f == 120) mind_cubo_anim_set_spin(&an, true);
            if (f == 170) mind_cubo_anim_set_spin(&an, false);
            if (f == 200) mind_cubo_anim_blink(&an);
            mind_cubo_anim_set_level(&an, 0.5f + 0.5f * sinf((float)f * 0.7f));
            mind_cubo_anim_tick(&an, 40);
            mind_cubo_target_t t = {buf[f & 1], 404, 404, 404, MIND_CUBO_RGB565};
            int dy;
            drawn += mind_cubo_render_breath(mind_cubo_anim_scene(&an), mind_cubo_anim_glyph(&an), &t, 404, 202, 202, false, &dy);
            uint64_t h = 1469598103934665603ull;
            for (int q = 0; q < 404 * 404; q++) h = (h ^ buf[f & 1][q]) * 1099511628211ull;
            int r[4] = {-1, -1, -1, -1};
            mind_cubo_bounds(&t, &r[0], &r[1], &r[2], &r[3]);
            for (int q = 0; q < 4; q++) h = (h ^ (uint64_t)(r[q] + 1)) * 1099511628211ull;
            if (!on) hash[f] = h;
            else sbad += h != hash[f];
        }
    }
    CHECK(sbad == 0 && drawn > 400, "an animated run draws the same frames and rectangles with the spans (%d of 240 differ, %d drawn)", sbad, drawn);
    mind_cubo_set_spans(true);
}


/* ── The body as a mesh (mc_mesh.c) against the drawn cube ──────────────────────────────────── */
#define MB 404 /* the box, and the target, in px */
#define MB_PX ((size_t)MB * MB)
static const char MESH_GLYPH[] = "\xE1\xB5\x94\xE1\x97\x9C\xE1\xB5\x94";
static const float MESH_BASE[3] = {105, 84, 187}; /* every channel under the sheen's tone (224): the sheen only lightens */

typedef struct { const char *name; mind_cubo_scene_t s; } mesh_pose_t;

/* The mesh's own shape, read from its vertices: a box of half-side `core` rounded by `radius`. The
 * vertex facing +z is core + radius out; the one facing the corner (1, 1, 1)/sqrt3 is core +
 * radius/sqrt3 along each axis. (Motion v2's rounder cube: the mesh is no longer the drawn cube's
 * shape, so the tests measure it against its own.) */
static void mesh_shape(const mind_cubo_mesh_t *mesh, float *core, float *radius)
{
    float outer = 0, corner = 0;
    const float third = 1 / sqrtf(3.0f);
    for (int i = 0; i < mesh->nverts; i++) {
        const float *p = &mesh->pos[3 * i], *n = &mesh->nrm[3 * i];
        if (n[2] > 0.9999f && p[2] > outer) outer = p[2];
        if (fabsf(n[0] - third) < 1e-4f && fabsf(n[1] - third) < 1e-4f && fabsf(n[2] - third) < 1e-4f && p[0] > corner) corner = p[0];
    }
    *radius = (outer - corner) / (1 - third);
    *core = outer - *radius;
}

/* A rounded box's outline on screen, as the renderer places the body: the hull of its core's eight
 * corners (head x orientation, orthographic, y down, about the box's centre and the breath) grown by
 * the radius. */
typedef struct { float x[8], y[8], r; int n; } outline_t;

static void outline_of(const mind_cubo_scene_t *sc, int box, float core, float radius, outline_t *o)
{
    float head[3][3], m[3][3];
    mc_head_matrix(sc->head[0], sc->head[1], sc->head[2], head);
    mind_cubo_mat_mul(head, sc->orient, m);
    const float k = (float)box / 100.0f, ox = (float)(box / 2 - box / 2) + (float)box / 2, oy = ox + sc->breath * k;
    float px[8], py[8];
    for (int i = 0; i < 8; i++) {
        const float v[3] = {(i & 1) ? core : -core, (i & 2) ? core : -core, (i & 4) ? core : -core};
        px[i] = ox + (m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2]) * k;
        py[i] = oy - (m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2]) * k;
    }
    /* the hull, gift wrapping from the leftmost point: counter-clockwise in (x, y) */
    int start = 0;
    for (int i = 1; i < 8; i++) if (px[i] < px[start] || (px[i] == px[start] && py[i] < py[start])) start = i;
    int cur = start;
    o->n = 0;
    do {
        o->x[o->n] = px[cur]; o->y[o->n] = py[cur]; o->n++;
        int next = (cur + 1) % 8;
        for (int i = 0; i < 8; i++) {
            const float c = (px[next] - px[cur]) * (py[i] - py[cur]) - (py[next] - py[cur]) * (px[i] - px[cur]);
            const float dn = hypotf(px[next] - px[cur], py[next] - py[cur]), di = hypotf(px[i] - px[cur], py[i] - py[cur]);
            if (c < -1e-4f || (fabsf(c) <= 1e-4f && di > dn)) next = i;
        }
        cur = next;
    } while (cur != start && o->n < 8);
    o->r = radius * k;
}

/* Signed distance (px) from a point to the outline: negative inside. */
static float outline_dist(const outline_t *o, float x, float y)
{
    float d = 1e9f;
    bool inside = o->n >= 3;
    for (int i = 0; i < o->n; i++) {
        const float ax = o->x[i], ay = o->y[i], bx = o->x[(i + 1) % o->n], by = o->y[(i + 1) % o->n];
        const float ex = bx - ax, ey = by - ay, l2 = ex * ex + ey * ey;
        if (ex * (y - ay) - ey * (x - ax) < 0) inside = false;
        float t = l2 > 0 ? ((x - ax) * ex + (y - ay) * ey) / l2 : 0;
        t = t < 0 ? 0 : (t > 1 ? 1 : t);
        d = fminf(d, hypotf(x - ax - t * ex, y - ay - t * ey));
    }
    return inside ? -d - o->r : d - o->r;
}

/* Its area (px): the hull's, plus its perimeter times the radius, plus the disk (Steiner). */
static double outline_area(const outline_t *o)
{
    double a = 0, per = 0;
    for (int i = 0; i < o->n; i++) {
        const int j = (i + 1) % o->n;
        a += (double)o->x[i] * o->y[j] - (double)o->x[j] * o->y[i];
        per += hypot(o->x[j] - o->x[i], o->y[j] - o->y[i]);
    }
    return fabs(a) / 2 + per * o->r + M_PI * (double)o->r * o->r;
}

/* The cube turned `p` of the way through a roll of `angle` about an axis, as the web's CubeRoll (main.c). */
static void mesh_roll_pose(mesh_pose_t *o, const char *name, int axis, float angle, float p)
{
    float ax[3] = {0, 0, 0}, rest[3][3], rot[3][3];
    ax[axis] = 1;
    mind_cubo_scene_rest(&o->s, MIND_CUBO_IDLE);
    mind_cubo_rest_matrix(rest);
    mind_cubo_rot_axis(ax, angle * mind_cubo_roll_ease(p), rot);
    mind_cubo_mat_mul(rest, rot, o->s.orient);
    o->s.motion = mind_cubo_roll_motion(p, angle, 600.0f);
    o->name = name;
}

static int mesh_poses(mesh_pose_t *o)
{
    int n = 0;
    mind_cubo_scene_rest(&o[n].s, MIND_CUBO_IDLE); o[n++].name = "rest";
    mesh_roll_pose(&o[n++], "roll x 20%", 0, 1.5708f, 0.2f);
    mesh_roll_pose(&o[n++], "roll x 50%", 0, 1.5708f, 0.5f);
    mesh_roll_pose(&o[n++], "roll y 35%", 1, -1.5708f, 0.35f);
    mesh_roll_pose(&o[n++], "roll y 50%", 1, 3.14159f, 0.5f);
    mesh_roll_pose(&o[n++], "roll z 65%", 2, 1.5708f, 0.65f);
    mesh_roll_pose(&o[n++], "roll z 80%", 2, -1.5708f, 0.8f);
    mind_cubo_scene_rest(&o[n].s, MIND_CUBO_IDLE);
    o[n].s.head[0] = 20; o[n].s.head[1] = -25; o[n].s.head[2] = 5;
    o[n].s.face[0] = 14; o[n].s.face[1] = -18; o[n].s.face[2] = 3;
    o[n].s.motion = 0.3f; o[n++].name = "tilted head";
    for (int i = 0; i < n; i++)
        for (int j = 0; j < 3; j++) o[i].s.colour[j] = MESH_BASE[j];
    return n;
}

/* One frame, always fresh; RGB565 comes back as raw 16-bit words. */
static void mesh_render(const mind_cubo_scene_t *sc, const mind_cubo_glyph_t *g, void *buf, mind_cubo_format_t f)
{
    mind_cubo_target_t t = {buf, MB, MB, MB, f};
    memset(buf, 0x55, MB_PX * (f == MIND_CUBO_RGB888 ? 3 : 2)); /* proves the box is cleared */
    mind_cubo_invalidate();
    mind_cubo_render(sc, g, &t, MB, MB / 2, MB / 2);
}

static void mesh_expand565(const uint16_t *src, uint8_t *dst) /* as main.c's F565 */
{
    for (size_t i = 0; i < MB_PX; i++) {
        dst[3 * i] = (uint8_t)(((src[i] >> 11) * 255 + 15) / 31);
        dst[3 * i + 1] = (uint8_t)((((src[i] >> 5) & 63) * 255 + 31) / 63);
        dst[3 * i + 2] = (uint8_t)(((src[i] & 31) * 255 + 15) / 31);
    }
}

static bool mesh_lit(const uint8_t *rgb, int x, int y) /* any channel on: the body (or its edge) is there */
{
    const uint8_t *p = rgb + 3 * ((size_t)y * MB + x);
    return p[0] | p[1] | p[2];
}

/* Whether every pixel within `r` (chessboard) of (x, y) is lit (`lit` true) or unlit (false). */
static bool mesh_around(const uint8_t *rgb, int x, int y, int r, bool lit)
{
    for (int j = y - r; j <= y + r; j++)
        for (int i = x - r; i <= x + r; i++)
            if (i >= 0 && i < MB && j >= 0 && j < MB && mesh_lit(rgb, i, j) != lit) return false;
    return true;
}

static void *mesh_alloc(size_t n)
{
    void *p = malloc(n);
    if (!p) { puts("out of memory"); exit(2); }
    return p;
}

static uint8_t mesh_is_face[MB_PX];

/* The mesh's checks. It turns the mesh on and off itself (`mind_cubo_set_mesh`), and leaves it as it found it. */
static void test_mesh(void)
{
    static const uint8_t CANARY = 0xA5;
    enum { NCANARY = 64 };
    const bool was_on = mc_body_colours() != NULL; /* MALLA=1: main set a mesh, put back at the end */
    const mind_cubo_mesh_t *mesh = mind_cubo_mesh_cube();
    const size_t need = mind_cubo_mesh_work_size(mesh);
    uint8_t *work = mesh_alloc(need + NCANARY);
    float mesh_core, mesh_radius;
    mesh_shape(mesh, &mesh_core, &mesh_radius);
    /* motion v2's rounder cube: the shapes prototype's core 0.137 to radius 0.14, as wide at rest as
     * the drawn cube (its hexagon's inradius core sqrt2 + radius = CUBE_HALF sqrt2) */
    CHECK(NEAR(mesh_core / mesh_radius, 0.137 / 0.14, 1e-4) && NEAR(mesh_core * sqrt(2.0) + mesh_radius, MC_CUBE_HALF * sqrt(2.0), 1e-3),
          "the mesh is the rounder cube: core %f, radius %f", mesh_core, mesh_radius);
    memset(work + need, CANARY, NCANARY);

    static mesh_pose_t poses[16];
    const int np = mesh_poses(poses);
    mind_cubo_glyph_t gl;
    CHECK(mind_cubo_glyph_set(&gl, MESH_GLYPH), "mesh test glyph");
    uint8_t *drawn = mesh_alloc(MB_PX * 3), *mesh8 = mesh_alloc(MB_PX * 3), *flat = mesh_alloc(MB_PX * 3);
    uint8_t *x565 = mesh_alloc(MB_PX * 3), *white_m = mesh_alloc(MB_PX * 3);
    uint16_t *raw = mesh_alloc(MB_PX * 2), *raw_d = mesh_alloc(MB_PX * 2);
    const uint8_t base8[3] = {(uint8_t)(MESH_BASE[0] + 0.5f), (uint8_t)(MESH_BASE[1] + 0.5f), (uint8_t)(MESH_BASE[2] + 0.5f)};
    const float sheen_cap = 0.92f; /* mc_render.c: at most 92 % of the way to the tone at full motion */
    const float tone = 224.0f;     /* MC_SHEEN_TONE */

    for (int pi = 0; pi < np; pi++) {
        const mesh_pose_t *po = &poses[pi];
        mind_cubo_scene_t still = po->s; /* the same turn, not moving: a flat body, and where the face is */
        still.motion = 0;
        const float km = po->s.motion * 2.2f > 1 ? 1 : po->s.motion * 2.2f;
        mind_cubo_scene_t white = still; /* white and still, with no face: the sum of a channel is the coverage */
        for (int j = 0; j < 3; j++) white.colour[j] = 255;

        mind_cubo_set_mesh(NULL, NULL, 0);
        mesh_render(&po->s, &gl, drawn, MIND_CUBO_RGB888);
        mind_cubo_set_mesh(mesh, work, need);
        CHECK(mc_body_colours() != NULL, "%s: the mesh is set", po->name);
        mesh_render(&po->s, &gl, mesh8, MIND_CUBO_RGB888);
        static const mind_cubo_glyph_t no_face; /* no parts: the body alone */
        mesh_render(&white, &no_face, white_m, MIND_CUBO_RGB888);
        mesh_render(&still, &gl, flat, MIND_CUBO_RGB888);

        /* coverage, against the mesh's own rounded box (motion v2: rounder than the drawn cube): no
         * hole 2 px inside its outline, nothing 2 px outside it */
        outline_t ol;
        outline_of(&po->s, MB, mesh_core, mesh_radius, &ol);
        long holes = 0, spill = 0, inside = 0;
        for (int y = 0; y < MB; y++)
            for (int x = 0; x < MB; x++) {
                const float d = outline_dist(&ol, x + 0.5f, y + 0.5f);
                if (d < -2) {
                    inside++;
                    if (!mesh_lit(mesh8, x, y)) holes++;
                } else if (d > 2 && mesh_lit(mesh8, x, y)) spill++;
            }
        CHECK(inside > 20000, "%s: the mesh's outline is there (%ld px inside)", po->name, inside);
        CHECK(holes == 0, "%s: holes in the mesh body: %ld of %ld px inside its outline", po->name, holes, inside);
        CHECK(spill == 0, "%s: mesh pixels more than 2 px outside its outline: %ld", po->name, spill);

        /* area: the white still body's coverage, drawn with no face, against the outline's own */
        double a_mesh = 0;
        for (size_t i = 0; i < MB_PX; i++) a_mesh += white_m[3 * i];
        const double a_want = outline_area(&ol), err = 100 * (a_mesh / 255 - a_want) / a_want;
        CHECK(fabs(err) < 100 * MESH_AREA_TOL, "%s: mesh area %.1f vs its outline's %.1f px (%+.3f%%)", po->name, a_mesh / 255, a_want, err);
        printf("  mesh %-12s area %+.3f%%, holes %ld, spill %ld (%ld px inside)\n", po->name, err, holes, spill, inside);

        /* The face's pixels: where the still mesh frame is not the body colour, and one pixel round them */
        memset(mesh_is_face, 0, sizeof mesh_is_face);
        for (int y = 0; y < MB; y++)
            for (int x = 0; x < MB; x++) {
                const uint8_t *p = flat + 3 * ((size_t)y * MB + x);
                if (!mesh_lit(flat, x, y) || (p[0] == base8[0] && p[1] == base8[1] && p[2] == base8[2])) continue;
                for (int j = y - 1; j <= y + 1; j++)
                    for (int i = x - 1; i <= x + 1; i++)
                        if (i >= 0 && i < MB && j >= 0 && j < MB) mesh_is_face[(size_t)j * MB + i] = 1;
            }
/* a body pixel: 2 px inside both silhouettes (the drawn cube's and the mesh's rounder one), not on the face */
#define BODY(x, y) (!mesh_is_face[(size_t)(y) * MB + (x)] && mesh_around(drawn, (x), (y), 2, true) \
                    && outline_dist(&ol, (x) + 0.5f, (y) + 0.5f) < -2)

        /* flat at rest: exactly the body colour, in 24 bits and in 16 (the drawn cube's 16-bit value) */
        {
            mind_cubo_set_mesh(NULL, NULL, 0);
            mesh_render(&still, &gl, raw_d, MIND_CUBO_RGB565);
            mind_cubo_set_mesh(mesh, work, need);
            mesh_render(&still, &gl, raw, MIND_CUBO_RGB565);
            long bad24 = 0, bad16 = 0, body = 0;
            for (int y = 0; y < MB; y++)
                for (int x = 0; x < MB; x++) {
                    if (!BODY(x, y)) continue;
                    body++;
                    const uint8_t *p = flat + 3 * ((size_t)y * MB + x);
                    if (p[0] != base8[0] || p[1] != base8[1] || p[2] != base8[2]) bad24++;
                    if (raw[(size_t)y * MB + x] != raw_d[(size_t)y * MB + x]) bad16++;
                }
            CHECK(body > 10000, "%s: body pixels at rest: %ld", po->name, body);
            CHECK(bad24 == 0, "%s: still body not exactly the body colour in 24 bits: %ld of %ld px", po->name, bad24, body);
            CHECK(bad16 == 0, "%s: still 16-bit body differs from the drawn cube's value: %ld of %ld px", po->name, bad16, body);
        }

        if (po->s.motion <= 0) continue;

        /* sheen: it varies, never darkens, and stays under the cap */
        {
            long body = 0, dark = 0, over = 0;
            int lo[3] = {255, 255, 255}, hi[3] = {0, 0, 0}, worst_dark = 0;
            float worst_over = -1e9f;
            for (int y = 0; y < MB; y++)
                for (int x = 0; x < MB; x++) {
                    if (!BODY(x, y)) continue;
                    body++;
                    const uint8_t *p = mesh8 + 3 * ((size_t)y * MB + x);
                    for (int j = 0; j < 3; j++) {
                        if (p[j] < lo[j]) lo[j] = p[j];
                        if (p[j] > hi[j]) hi[j] = p[j];
                        if (p[j] < base8[j] - 1) { dark++; if (base8[j] - p[j] > worst_dark) worst_dark = base8[j] - p[j]; }
                        const float cap = (float)base8[j] + (tone - (float)base8[j]) * sheen_cap * km + 1.0f; /* + rounding */
                        if ((float)p[j] > cap) { over++; if ((float)p[j] - cap > worst_over) worst_over = (float)p[j] - cap; }
                    }
                }
            CHECK(body > 10000, "%s: moving body pixels: %ld", po->name, body);
            CHECK(hi[0] > lo[0] || hi[1] > lo[1] || hi[2] > lo[2], "%s: moving body is one colour (%d,%d,%d)", po->name, lo[0], lo[1], lo[2]);
            CHECK(dark == 0, "%s: %ld body channels darker than the base colour (worst %d levels)", po->name, dark, worst_dark);
            CHECK(over == 0, "%s: %ld body channels above the sheen's cap (worst %.1f levels over)", po->name, over, (double)worst_over);
            printf("  mesh %-12s sheen R %d..%d G %d..%d B %d..%d (base %d,%d,%d, share %.2f)\n", po->name, lo[0], hi[0], lo[1], hi[1],
                   lo[2], hi[2], base8[0], base8[1], base8[2], (double)km);
        }

        /* dither: each aligned 4 x 4 block of body pixels, the 16 bits against the 24: the same mean */
        {
            mesh_render(&po->s, &gl, raw, MIND_CUBO_RGB565);
            mesh_expand565(raw, x565);
            long blocks = 0, differ = 0, bad = 0;
            double worst[3] = {0, 0, 0};
            static const double LIM[3] = {8, 4, 8}; /* two levels of the 16-bit format, in 8 bits */
            for (int by = 0; by + 4 <= MB; by += 4)
                for (int bx = 0; bx + 4 <= MB; bx += 4) {
                    bool all = true;
                    double s16[3] = {0, 0, 0}, s24[3] = {0, 0, 0};
                    long d = 0;
                    for (int j = 0; j < 4 && all; j++)
                        for (int i = 0; i < 4; i++) {
                            if (!BODY(bx + i, by + j)) { all = false; break; }
                            const size_t o = 3 * ((size_t)(by + j) * MB + bx + i);
                            for (int c = 0; c < 3; c++) { s16[c] += x565[o + c]; s24[c] += mesh8[o + c]; }
                            if (memcmp(x565 + o, mesh8 + o, 3)) d++;
                        }
                    if (!all) continue;
                    blocks++;
                    differ += d;
                    for (int c = 0; c < 3; c++) {
                        const double e = fabs(s16[c] - s24[c]) / 16;
                        if (e > worst[c]) worst[c] = e;
                        if (e >= LIM[c]) bad++;
                    }
                }
            CHECK(blocks > 500, "%s: 4x4 blocks of body: %ld", po->name, blocks);
            CHECK(bad == 0, "%s: dither biased in %ld block channels (worst mean error R %.2f G %.2f B %.2f; limits 8 4 8)", po->name,
                  bad, worst[0], worst[1], worst[2]);
            CHECK(differ > 0, "%s: the 16-bit body equals the 24-bit one pixel for pixel: no dither", po->name);
            printf("  mesh %-12s dither: %ld blocks, worst mean error R %.2f G %.2f B %.2f, %ld px differ\n", po->name, blocks,
                   worst[0], worst[1], worst[2], differ);
        }
    }

    /* barely moving (a tiny turn, not the breath): under the drawn cube's shading threshold the body
     * is the still one, flat and undithered; at it the sheen starts, with no visible jump */
    {
        long moved = 0, flat_bad = 0;
        int jump = 0;
        mind_cubo_set_mesh(mesh, work, need);
        for (int pi = 0; pi < np; pi++) {
            mind_cubo_scene_t s0 = poses[pi].s, lo = s0, at = s0;
            s0.motion = 0; lo.motion = 0.0099f; at.motion = MC_SHADING_THRESHOLD;
            for (int f = 0; f < 2; f++) {
                const mind_cubo_format_t fmt = f ? MIND_CUBO_RGB888 : MIND_CUBO_RGB565;
                const size_t bytes = MB_PX * (f ? 3 : 2);
                mesh_render(&s0, &gl, f ? (void *)flat : (void *)raw_d, fmt);
                static const float TINY[] = {1e-6f, 1e-4f, 0.005f, 0.0099f};
                for (size_t i = 0; i < sizeof TINY / sizeof TINY[0]; i++) {
                    mind_cubo_scene_t t = s0;
                    t.motion = TINY[i];
                    mesh_render(&t, &gl, f ? (void *)mesh8 : (void *)raw, fmt);
                    if (memcmp(f ? (void *)flat : (void *)raw_d, f ? (void *)mesh8 : (void *)raw, bytes)) flat_bad++;
                }
            }
            /* the jump: 24 bits (16-bit output dithers, so its pixels flip a level by design) */
            mesh_render(&lo, &gl, flat, MIND_CUBO_RGB888);
            mesh_render(&at, &gl, mesh8, MIND_CUBO_RGB888);
            for (size_t i = 0; i < MB_PX * 3; i++) {
                const int d = abs((int)flat[i] - (int)mesh8[i]);
                if (d > jump) jump = d;
                moved += d > 0;
            }
        }
        CHECK(flat_bad == 0, "motion under the threshold changes the still body (%ld of %d frames)", flat_bad, 8 * np);
        CHECK(moved > 0, "at the threshold the sheen starts");
        CHECK(jump <= MESH_SHEEN_JUMP, "the sheen starts with a jump of %d levels (limit %d)", jump, MESH_SHEEN_JUMP);
        printf("  mesh sheen at the threshold: at most %d levels (24 bits) between motion 0.0099 and 0.01, %ld channels move\n",
               jump, moved);
    }

    /* other boxes: the smallest, the largest the mesh is drawn in, and around the watch's: no holes,
     * nothing outside, the band lists always fit, every frame inside the work memory */
    {
        static const int BOXES[] = {1, 2, 24, 346, 404, 430, MC_BODY_ROWS};
        const int nb = (int)(sizeof BOXES / sizeof BOXES[0]);
        long unbanded = 0;
        for (int bi = 0; bi < nb; bi++) {
            const int box = BOXES[bi];
            const size_t px = (size_t)box * box;
            uint8_t *d8 = mesh_alloc(px * 3), *m8 = mesh_alloc(px * 3);
            uint16_t *m16 = mesh_alloc(px * 2);
            long holes = 0, spill = 0, inside = 0;
            for (int pi = 0; pi < np; pi++) {
                outline_t ol;
                outline_of(&poses[pi].s, box, mesh_core, mesh_radius, &ol);
                mind_cubo_target_t td = {d8, box, box, box, MIND_CUBO_RGB888}, tm = {m8, box, box, box, MIND_CUBO_RGB888};
                mind_cubo_target_t t16 = {m16, box, box, box, MIND_CUBO_RGB565};
                mind_cubo_set_mesh(NULL, NULL, 0);
                memset(d8, 0x55, px * 3);
                mind_cubo_render(&poses[pi].s, &gl, &td, box, box / 2, box / 2);
                mind_cubo_set_mesh(mesh, work, need);
                memset(m8, 0x55, px * 3);
                mind_cubo_render(&poses[pi].s, &gl, &tm, box, box / 2, box / 2);
                unbanded += !mc_body_banded();
                mind_cubo_render(&poses[pi].s, &gl, &t16, box, box / 2, box / 2);
                unbanded += !mc_body_banded();
                /* inside by 2 px, or by the facets' sag where it is more (the largest boxes): a patch of
                 * 22.5 x 22.5 degrees of the rounding is flat, its middle R (1 - cos 15.9) = 0.038 R in */
                const float in = fmaxf(2.0f, 0.04f * ol.r);
                for (int y = 0; y < box; y++)
                    for (int x = 0; x < box; x++) {
                        const float d = outline_dist(&ol, x + 0.5f, y + 0.5f);
                        const uint8_t *q = m8 + 3 * ((size_t)y * box + x);
                        const bool lit = q[0] | q[1] | q[2];
                        if (d < -in) { inside++; holes += !lit; }
                        else if (d > 2) spill += lit;
                    }
            }
            CHECK(box < 24 || inside > (long)np * box * box / 8, "box %d: the mesh's outline is there (%ld px inside)", box, inside);
            CHECK(holes == 0, "box %d: holes in the mesh body: %ld of %ld px inside its outline", box, holes, inside);
            CHECK(spill == 0, "box %d: mesh pixels more than 2 px outside its outline: %ld", box, spill);
            printf("  mesh box %3d: holes %ld, spill %ld (%ld px inside, %d poses)\n", box, holes, spill, inside, np);
            free(d8); free(m8); free(m16);
        }
        /* the band lists' bound: many turns at the largest box and at the watch's */
        unsigned seed = 7;
        for (int i = 0; i < 400; i++) {
            const int box = i & 1 ? MC_BODY_ROWS : 404;
            mind_cubo_scene_t s;
            mind_cubo_scene_rest(&s, MIND_CUBO_IDLE);
            float ax[3], l = 0;
            for (int j = 0; j < 3; j++) { seed = seed * 1103515245u + 12345u; ax[j] = (float)((seed >> 8) & 0xFFFF) / 65535.0f - 0.5f; l += ax[j] * ax[j]; }
            l = sqrtf(l) + 1e-6f;
            for (int j = 0; j < 3; j++) ax[j] /= l;
            seed = seed * 1103515245u + 12345u;
            mind_cubo_rot_axis(ax, (float)((seed >> 8) & 0xFFFF) / 65535.0f * 6.2832f, s.orient);
            s.motion = 0.5f;
            mind_cubo_target_t t = {raw, box > MB ? MB : box, box > MB ? MB : box, MB, MIND_CUBO_RGB565};
            mind_cubo_invalidate();
            mind_cubo_render(&s, &gl, &t, box, t.w / 2, t.h / 2);
            unbanded += !mc_body_banded();
        }
        CHECK(unbanded == 0, "the band lists did not fit in %ld frames (every row then reads every triangle)", unbanded);
    }

    /* a third task at once, with both rows of cells taken: its row on its own stack, the same pixels */
    {
        mind_cubo_set_mesh(mesh, work, need);
        mesh_render(&poses[2].s, &gl, raw_d, MIND_CUBO_RGB565);
        uint16_t *c0 = mc_body_cells_take(), *c1 = mc_body_cells_take();
        CHECK(c0 && c1 && c0 != c1 && !mc_body_cells_take(), "two rows of cells, then none");
        mesh_render(&poses[2].s, &gl, raw, MIND_CUBO_RGB565);
        CHECK(!memcmp(raw, raw_d, MB_PX * 2), "a third task draws the same pixels");
        if (c0) mc_body_cells_give(c0);
        if (c1) mc_body_cells_give(c1);
    }

    /* two threads drawing the rows of one frame, with the mesh on (each takes its own row of cells) */
    mind_cubo_set_mesh(mesh, work, need);
    test_swap_threads();
    CHECK(mc_body_colours() != NULL, "the mesh stays set through the threads");

    /* deterministic: the same frame twice; the rows in two halves, in either order (the watch's two cores) */
    {
        uint8_t *a = mesh_alloc(MB_PX * 3), *b = mesh_alloc(MB_PX * 3);
        long same_bad = 0, half_bad = 0;
        mind_cubo_set_mesh(mesh, work, need);
        for (int pi = 0; pi < np; pi++)
            for (int f = 0; f < 2; f++) {
                const mind_cubo_format_t fmt = f ? MIND_CUBO_RGB888 : MIND_CUBO_RGB565;
                const size_t bytes = MB_PX * (f ? 3 : 2);
                mesh_render(&poses[pi].s, &gl, a, fmt);
                mesh_render(&poses[pi].s, &gl, b, fmt);
                if (memcmp(a, b, bytes)) same_bad++;
                for (int order = 0; order < 2; order++) {
                    mind_cubo_target_t t = {b, MB, MB, MB, fmt};
                    memset(b, 0x55, bytes);
                    mind_cubo_invalidate();
                    CHECK(mind_cubo_prepare(&poses[pi].s, &gl, &t, MB, MB / 2, MB / 2), "%s: prepare draws", poses[pi].name);
                    if (order) { mind_cubo_render_rows(&t, MB / 2, MB); mind_cubo_render_rows(&t, 0, MB / 2); }
                    else { mind_cubo_render_rows(&t, 0, MB / 2); mind_cubo_render_rows(&t, MB / 2, MB); }
                    if (memcmp(a, b, bytes)) half_bad++;
                }
            }
        CHECK(same_bad == 0, "the same frame drawn twice differs (%ld of %d)", same_bad, 2 * np);
        CHECK(half_bad == 0, "rows in two halves differ from the whole frame (%ld of %d)", half_bad, 4 * np);
        free(a); free(b);
    }

    /* memory: the canary after a work buffer of exactly the size asked for is intact after every frame above */
    {
        long hurt = 0;
        for (int i = 0; i < NCANARY; i++) hurt += work[need + i] != CANARY;
        CHECK(hurt == 0, "mesh work memory: %ld canary bytes after the %zu-byte buffer were overwritten", hurt, need);
    }

    /* a buffer one byte short, or none, is refused: the drawn cube stays */
    {
        mind_cubo_set_mesh(NULL, NULL, 0);
        mesh_render(&poses[2].s, &gl, drawn, MIND_CUBO_RGB888);
        mind_cubo_set_mesh(mesh, work, need - 1);
        CHECK(mc_body_colours() == NULL, "a work buffer one byte short is accepted");
        mesh_render(&poses[2].s, &gl, mesh8, MIND_CUBO_RGB888);
        CHECK(!memcmp(drawn, mesh8, MB_PX * 3), "a refused mesh does not leave the drawn cube");
        mind_cubo_set_mesh(mesh, NULL, need);
        CHECK(mc_body_colours() == NULL, "a NULL work buffer is accepted");
    }

    /* fallback: unset, the old path byte for byte, even right after a mesh frame */
    {
        long bad = 0;
        for (int pi = 0; pi < np; pi++) {
            mind_cubo_set_mesh(NULL, NULL, 0);
            mesh_render(&poses[pi].s, &gl, drawn, MIND_CUBO_RGB888);
            mesh_render(&poses[pi].s, &gl, raw_d, MIND_CUBO_RGB565);
            mind_cubo_set_mesh(mesh, work, need);
            mesh_render(&poses[pi].s, &gl, mesh8, MIND_CUBO_RGB888); /* leaves the mesh's cached colours behind */
            mesh_render(&poses[pi].s, &gl, raw, MIND_CUBO_RGB565);
            mind_cubo_set_mesh(NULL, NULL, 0);
            mesh_render(&poses[pi].s, &gl, flat, MIND_CUBO_RGB888);
            mesh_render(&poses[pi].s, &gl, raw, MIND_CUBO_RGB565);
            if (memcmp(drawn, flat, MB_PX * 3) || memcmp(raw_d, raw, MB_PX * 2)) bad++;
        }
        CHECK(bad == 0, "with the mesh unset the output differs from the drawn cube in %ld of %d poses", bad, np);
    }

    mind_cubo_set_mesh(NULL, NULL, 0);
    if (was_on) mind_cubo_set_mesh(mesh, mesh_alloc(need), need); /* as main() left it (that buffer is never freed) */
    free(work);
    free(drawn); free(mesh8); free(flat); free(x565); free(white_m); free(raw); free(raw_d);
}

/* ── Motion v2: every turn a little different, the thinking spin ─────────── */

#ifndef MC_PARITY_TABLE
#define MC_PARITY_TABLE "motion_parity.txt"
#endif

static int parity_state(const char *name)
{
    static const char *const NAMES[] = {"idle", "listening", "thinking", "speaking", "sleeping", "error"};
    for (int i = 0; i < MIND_CUBO_STATE_COUNT; i++)
        if (!strcmp(name, NAMES[i])) return i;
    return -1;
}

/* The library's parity table (ts/c/parity.ts), replayed: the same seed, the same script of states,
 * emotions and spins, and every frame the same body (the orientation with its wobble, the stretch, the
 * face's turn, the spin's face pose, the motion, the face's opacity and glyph). The turns draw the
 * same numbers in the same order on both sides; the C engine's floats against the library's doubles
 * (and its 24-bit draws against 32) stay well inside these tolerances. */
/* One run of the parity table: the cube's, or a shape's (`shape <id> <index>`), each with its seed,
 * its events and its frames from 0. */
typedef struct {
    int shape, nev, frames, rows, expect, bad_rows, bad_glyph, first_bad;
    char name[24];
    unsigned long seed;
    float dt;
    struct { int frame, state, spin; char glyph[MIND_CUBO_GLYPH_BYTES]; } ev[64];
} parity_run_t;

static void parity_run_done(const parity_run_t *r)
{
    CHECK(r->frames > 0 && r->rows == r->frames && r->nev > 0, "%s: the whole run was replayed: %d of %d frames, %d events",
          r->name, r->rows, r->frames, r->nev);
    CHECK(r->bad_rows == 0, "%s: TS and C agree frame by frame: %d of %d frames differ (first %d; %d glyphs)", r->name,
          r->bad_rows, r->rows, r->first_bad, r->bad_glyph);
}

/* The face accessories' rows of the parity table (after `accessories`): faceTraits of the defaults and a
 * few made-up glyphs, the springs through a scripted face (its inputs on each row, free of random
 * numbers), each accessory's part matrices at a fixed pose and look, and the monocle cord's dots. */
static void parity_mounts(FILE *f, char *line, size_t cap);
static void parity_motion(FILE *f, char *line, size_t cap);

static void parity_accessories(FILE *f, char *line, size_t cap)
{
    bool mounts = false;
    int ntraits = 0, nacc = 0, nparts = 0, ncord = 0, bad_traits = 0, bad_acc = 0, bad_parts = 0, bad_cord = 0, first_acc = -1;
    double worst[4] = {0, 0, 0, 0}; /* traits, springs, parts, cord */
    static const double TOL[4] = {1e-5, 2e-4, 1e-5, 1e-4};
    float spring[MC_ACCESSORY_SPRINGS][2], last_y = 0;
    uint8_t seen = 0;
    mc_accessory_springs_reset(spring, &seen);
    float pose[11] = {0}, look_l[2] = {0, 0}, look_r[2] = {0, 0};
    static mc_accface_part_t parts[MC_ACC_PARTS];
    const mind_cubo_seg_t *cord = NULL;
    float bead[2] = {0, 0};
    int ncord_pts = 0;
#define DIFF(i, g, w) do { const double d_ = fabs((double)(g) - (double)(w)); if (d_ > worst[i]) worst[i] = d_; if (!(d_ <= TOL[i])) ok = false; } while (0)
    while (fgets(line, (int)cap, f)) {
        line[strcspn(line, "\r\n")] = 0;
        char *save = NULL, *tok = strtok_r(line, " ", &save);
        if (!tok) continue;
        float v[24];
        int nv = 0;
        if (!strcmp(tok, "traits")) {
            const char *gl = strtok_r(NULL, " ", &save);
            for (char *x; nv < 24 && (x = strtok_r(NULL, " ", &save)); ) v[nv++] = strtof(x, NULL);
            float tr[MC_FACE_TRAITS];
            mc_face_traits(gl, tr);
            bool ok = nv == MC_FACE_TRAITS;
            for (int i = 0; ok && i < MC_FACE_TRAITS; i++) DIFF(0, tr[i], v[i]);
            if (!ok) { bad_traits++; printf("   traits differ: %s\n", gl ? gl : "?"); }
            ntraits++;
        } else if (!strcmp(tok, "acc")) {
            const int frame = atoi(strtok_r(NULL, " ", &save));
            const float dt = strtof(strtok_r(NULL, " ", &save), NULL);
            const char *gl = strtok_r(NULL, " ", &save);
            for (char *x; nv < 24 && (x = strtok_r(NULL, " ", &save)); ) v[nv++] = strtof(x, NULL);
            bool ok = nv == 13;
            if (ok) {
                float tr[MC_FACE_TRAITS];
                mc_face_traits(gl, tr);
                mind_cubo_dress_t d;
                memset(&d, 0, sizeof d);
                mc_accessory_springs_step(spring, &last_y, &seen, tr, dt, v[0], v[1], false, &d);
                const float got[11] = {d.glasses[0], d.glasses[1], d.glasses[2], d.glasses[3], d.glasses[4], d.glasses[5],
                                       d.glasses[6], d.moustache[0], d.moustache[1], d.moustache[2], d.sway};
                for (int i = 0; i < 11; i++) DIFF(1, got[i], v[2 + i]);
            }
            if (!ok) { bad_acc++; if (first_acc < 0) first_acc = frame; }
            nacc++;
        } else if (!strcmp(tok, "pose")) {
            for (char *x; nv < 24 && (x = strtok_r(NULL, " ", &save)); ) v[nv++] = strtof(x, NULL);
            CHECK(nv == 14, "the parts' pose row has the pose and the look (%d)", nv);
            memcpy(pose, v, sizeof pose);
            look_l[0] = v[11]; look_r[0] = v[12]; look_l[1] = look_r[1] = v[13];
        } else if (!strcmp(tok, "part")) {
            const char *id = strtok_r(NULL, " ", &save);
            const int at = atoi(strtok_r(NULL, " ", &save));
            for (char *x; nv < 24 && (x = strtok_r(NULL, " ", &save)); ) v[nv++] = strtof(x, NULL);
            const int index = id ? mind_cubo_accessory_index(id) : -1;
            mind_cubo_dress_t d;
            memset(&d, 0, sizeof d);
            const bool eyes = index >= 0 && mind_cubo_accessory_slot(index) == MIND_CUBO_SLOT_EYES;
            if (eyes) d.eyes = (uint8_t)(index + 1); else d.face = (uint8_t)(index + 1);
            memcpy(d.glasses, pose, sizeof d.glasses);
            memcpy(d.moustache, pose + 7, sizeof d.moustache);
            d.sway = pose[10];
            const int n = mc_accface_parts(&d, look_l, look_r, parts);
            bool ok = index >= 0 && nv == 6 && at < n;
            for (int i = 0; ok && i < 6; i++) DIFF(2, parts[at].m[i], v[i]);
            if (!ok) { bad_parts++; printf("   part differs: %s %d\n", id ? id : "?", at); }
            if (ok && index >= 0 && !strcmp(id, "monoculo") && at == 1) {
                cord = parts[1].shapes[0].segs;
                ncord_pts = parts[1].shapes[0].shape.nseg;
                bead[0] = parts[1].shapes[1].shape.cx; bead[1] = parts[1].shapes[1].shape.cy;
            }
            nparts++;
        } else if (!strcmp(tok, "cord")) {
            for (char *x; nv < 24 && (x = strtok_r(NULL, " ", &save)); ) v[nv++] = strtof(x, NULL);
            bool ok = cord && nv == 2 * (ncord_pts + 1);
            for (int i = 0; ok && i < ncord_pts; i++) { DIFF(3, cord[i].p[0], v[2 * i]); DIFF(3, cord[i].p[1], v[2 * i + 1]); }
            if (ok) { DIFF(3, bead[0], v[nv - 2]); DIFF(3, bead[1], v[nv - 1]); }
            if (!ok) bad_cord++;
            ncord++;
        } else if (!strcmp(tok, "mounts")) {
            mounts = true;
            break;
        } else {
            CHECK(0, "an unknown row among the accessories: %s", tok);
        }
    }
#undef DIFF
    CHECK(ntraits >= 40 && bad_traits == 0, "faceTraits agree: %d of %d glyphs differ", bad_traits, ntraits);
    CHECK(nacc >= 400 && bad_acc == 0, "the accessory springs agree frame by frame: %d of %d differ (first %d)", bad_acc, nacc, first_acc);
    CHECK(nparts >= 14 && bad_parts == 0, "the accessories' parts agree: %d of %d differ", bad_parts, nparts);
    CHECK(ncord == 1 && bad_cord == 0, "the monocle cord agrees");
    printf("   parity (accessories): %d traits, %d frames, %d parts; worst |C - TS|: traits %.2g, springs %.2g, parts %.2g, cord %.2g\n",
           ntraits, nacc, nparts, worst[0], worst[1], worst[2], worst[3]);
    CHECK(mounts, "the table has the body accessories' mounts");
    if (mounts) parity_mounts(f, line, cap);
}

/* The body accessories' mounts (after `mounts`): scripted turns, free of random numbers (their draws are
 * on the `path` row), replayed through the motion itself (mc_anim_body with the turn put in place), so
 * the ride each frame is what mind_cubo_anim_tick hands the renderer; and on some frames, accessories
 * placed with it from the mounts on the row (the library's level of detail's: the arithmetic is
 * compared, not this build's tables). */
static void parity_mounts(FILE *f, char *line, size_t cap)
{
    static mind_cubo_anim_t a;
    int npaths = 0, nrides = 0, nplaces = 0, bad_rides = 0, bad_places = 0, first_bad = -1, tracked = 0, frames = 0, expect = 0;
    float dt = 16, height = 1, frame[3][3] = {{1, 0, 0}, {0, 1, 0}, {0, 0, 1}}, at = 0;
    int track = -1, path_shape = -1, blended[2] = {0, 0}; /* placed between two different samples: cubo, cojín */
    bool motion = false;
    double worst[3] = {0, 0, 0}; /* ride, track phase, placed */
    static const double TOL[3] = {5e-5, 2e-4, 2e-4};
#define DIFF(i, g, w) do { const double d_ = fabs((double)(g) - (double)(w)); if (d_ > worst[i]) worst[i] = d_; if (!(d_ <= TOL[i])) ok = false; } while (0)
    while (fgets(line, (int)cap, f)) {
        line[strcspn(line, "\r\n")] = 0;
        char *save = NULL, *tok = strtok_r(line, " ", &save);
        if (!tok) continue;
        float v[64];
        int nv = 0;
        if (!strcmp(tok, "path")) {
            const char *id = strtok_r(NULL, " ", &save);
            const int shape = atoi(strtok_r(NULL, " ", &save));
            path_shape = shape;
            for (char *x; nv < 64 && (x = strtok_r(NULL, " ", &save)); ) v[nv++] = strtof(x, NULL);
            CHECK(id && mind_cubo_avatar_index(id) == shape && nv == 4 + 4 + 9 + 9, "a scripted path of a known shape (%s, %d numbers)", id ? id : "?", nv);
            if (nv != 26) break;
            mind_cubo_anim_init(&a, MIND_CUBO_IDLE, 1);
            mc_anim_set_avatar(&a, shape);
            if (v[0] != 0) mind_cubo_anim_set_spin(&a, true);
            const float ms = v[1];
            dt = v[2];
            frames = (int)v[3];
            for (int i = 0; i < 3; i++) a.turn_axis[i] = v[4 + i];
            a.turn_angle = v[7];
            const mc_avatar_shape_t *sh = mc_avatar_shape(shape);
            const bool hop = !sh->rolls && a.turn_angle == 0;
            mc_turn_variation(&v[8], hop, &a.turn_var);
            for (int i = 0; i < 9; i++) a.base[i / 3][i % 3] = v[17 + i];
            a.turning = 1;
            a.turn_start = 0;
            a.clock = 0;
            a.turn_ms = ms;
            a.turn_has_face = 0;
            memcpy(a.turn_from, a.colour, sizeof a.colour);
            memcpy(a.turn_to, a.colour, sizeof a.colour);
            expect = 0;
            npaths++;
        } else if (!strcmp(tok, "ride")) {
            const int n = atoi(strtok_r(NULL, " ", &save));
            for (char *x; nv < 64 && (x = strtok_r(NULL, " ", &save)); ) v[nv++] = strtof(x, NULL);
            bool ok = nv == 12 && n == expect && n < frames;
            expect++;
            if (ok) {
                a.clock += dt;
                mc_body_t b;
                mc_anim_body(&a, dt, &b);
                for (int i = 0; i < 9; i++) DIFF(0, b.ride[i / 3][i % 3], v[i]);
                DIFF(0, 1 + b.stretch_m1, v[9]);
                if (b.track != (int)v[10]) ok = false;
                else if (b.track >= 0) { DIFF(1, b.track_at, v[11]); tracked++; }
                memcpy(frame, b.ride, sizeof frame);
                height = 1 + b.stretch_m1;
                track = b.track;
                at = b.track_at;
            }
            if (!ok) { bad_rides++; if (first_bad < 0) first_bad = nrides; }
            nrides++;
        } else if (!strcmp(tok, "place")) {
            strtok_r(NULL, " ", &save); /* the frame */
            const char *id = strtok_r(NULL, " ", &save);
            for (char *x; nv < 64 && (x = strtok_r(NULL, " ", &save)); ) v[nv++] = strtof(x, NULL);
            bool ok = id && mind_cubo_accessory_index(id) >= 0 && nv == 9 + 9 + 1 + 21;
            if (ok) {
                mc_acc_mount_t ia, ib;
                for (int i = 0; i < 3; i++) { ia.p[i] = (int16_t)v[i]; ib.p[i] = (int16_t)v[9 + i]; }
                for (int i = 0; i < 4; i++) { ia.q[i] = (int16_t)v[3 + i]; ib.q[i] = (int16_t)v[12 + i]; }
                for (int i = 0; i < 2; i++) { ia.s[i] = (int16_t)v[7 + i]; ib.s[i] = (int16_t)v[16 + i]; }
                mc_mount_t ma, mb, m;
                mc_acc_mount_of(&ia, &ma);
                mc_acc_mount_of(&ib, &mb);
                /* the blend's t is this build's, from the ride row's phase (the library's is on the row) */
                float t = v[18];
                if (track >= 0) { const float k = floorf(at); t = at - (k > MC_ACC_TRACK_STEPS - 1 ? MC_ACC_TRACK_STEPS - 1 : k); }
                DIFF(1, t, v[18]);
                mc_acc_mount_blend(&ma, &mb, t, &m);
                const int ts = mc_acc_track_shape(path_shape);
                if (ts >= 0 && t > 0.05f && t < 0.95f && memcmp(&ia, &ib, sizeof ia)) blended[ts]++;
                float M[3][3], N[3][3], o[3];
                mc_acc_matrices(frame, height, &m, 0, M, N, o);
                for (int i = 0; i < 9; i++) DIFF(2, M[i / 3][i % 3], v[19 + i]);
                for (int i = 0; i < 9; i++) DIFF(2, N[i / 3][i % 3], v[28 + i]);
                for (int i = 0; i < 3; i++) DIFF(2, o[i], v[37 + i]);
            }
            if (!ok) { bad_places++; printf("   placed differently: %s\n", id ? id : "?"); }
            nplaces++;
        } else if (!strcmp(tok, "motion")) {
            motion = true;
            break;
        } else {
            CHECK(0, "an unknown row among the mounts: %s", tok);
        }
    }
#undef DIFF
    CHECK(npaths >= 4 && nrides >= 150 && bad_rides == 0, "the rides agree frame by frame: %d of %d differ (first %d)", bad_rides, nrides, first_bad);
    CHECK(tracked >= 80, "the rolls' frames are on their tracks (%d)", tracked);
    CHECK(nplaces >= 60 && bad_places == 0, "the placed accessories agree: %d of %d differ", bad_places, nplaces);
    CHECK(blended[0] >= 6 && blended[1] >= 6, "the rolls place between two different samples of their tracks (cubo %d, cojin %d)", blended[0], blended[1]);
    printf("   parity (mounts): %d paths, %d frames, %d placed; worst |C - TS|: ride %.2g, track %.2g, placed %.2g\n",
           npaths, nrides, nplaces, worst[0], worst[1], worst[2]);
    CHECK(motion, "the table has the body accessories' secondary motion");
    if (motion) parity_motion(f, line, cap);
}

/* The body accessories' secondary motion (after `motion`, ts/c/parity.ts renderSecondaryMotion): scripted
 * turns under a scripted head, a head accessory worn. Each frame the motion itself (mc_anim_body, the
 * turn put in place) gives the ride and the hat's lagging stretch; the sway is stepped from the hat's
 * anchor under the row's head (mc_acc_sway_*, as the anim's dress does); and on some frames the hat is
 * placed with its own stretch and each of this build's parts bent at the sway. */
static void parity_motion(FILE *f, char *line, size_t cap)
{
    static mind_cubo_anim_t a;
    int npaths = 0, nframes = 0, nlags = 0, nbends = 0, bad = 0, first_bad = -1, expect = 0, frames = 0, swung = 0, rang = 0;
    int turn_frames = 0, uneven = 0, eased = 0;
    float dt = 16, last_dt = 16, height = 1, hat = 1, ride[3][3] = {{1, 0, 0}, {0, 1, 0}, {0, 0, 1}}, sway[2] = {0, 0};
    float spring[2][2] = {{0, 0}, {0, 0}}, hist[3][3] = {{0, 0, 0}, {0, 0, 0}, {0, 0, 0}}, gaps[2] = {0, 0};
    uint8_t n = 0;
    const mc_acc_body_t *acc = NULL;
    mc_mount_t mount;
    bool have_mount = false;
    double worst[4] = {0, 0, 0, 0}; /* hat stretch, sway, lag placed, bends */
    static const double TOL[4] = {5e-5, 1e-4, 2e-4, 1e-4};
#define DIFF(i, g, w) do { const double d_ = fabs((double)(g) - (double)(w)); if (d_ > worst[i]) worst[i] = d_; if (!(d_ <= TOL[i])) ok = false; } while (0)
    while (fgets(line, (int)cap, f)) {
        line[strcspn(line, "\r\n")] = 0;
        char *save = NULL, *tok = strtok_r(line, " ", &save);
        if (!tok) continue;
        float v[64];
        int nv = 0;
        bool ok = true;
        if (!strcmp(tok, "swaypath")) {
            const char *shape_id = strtok_r(NULL, " ", &save);
            const int shape = atoi(strtok_r(NULL, " ", &save));
            const char *id = strtok_r(NULL, " ", &save);
            for (char *x; nv < 64 && (x = strtok_r(NULL, " ", &save)); ) v[nv++] = strtof(x, NULL);
            const int index = id ? mind_cubo_accessory_index(id) : -1;
            acc = index >= 0 ? mc_acc_body_of(index) : NULL;
            CHECK(shape_id && mind_cubo_avatar_index(shape_id) == shape && acc && nv == 4 + 4 + 9 + 9,
                  "a scripted head path of a known shape and hat (%s, %s, %d numbers)", shape_id ? shape_id : "?", id ? id : "?", nv);
            if (!acc || nv != 26) break;
            mind_cubo_anim_init(&a, MIND_CUBO_IDLE, 1);
            mc_anim_set_avatar(&a, shape);
            if (v[0] != 0) mind_cubo_anim_set_spin(&a, true);
            turn_frames = (int)v[2];
            frames = (int)v[2] + (int)v[3];
            for (int i = 0; i < 3; i++) a.turn_axis[i] = v[4 + i];
            a.turn_angle = v[7];
            const mc_avatar_shape_t *sh = mc_avatar_shape(shape);
            mc_turn_variation(&v[8], !sh->rolls && a.turn_angle == 0, &a.turn_var);
            for (int i = 0; i < 9; i++) a.base[i / 3][i % 3] = v[17 + i];
            a.turning = 1;
            a.turn_start = 0;
            a.clock = 0;
            a.turn_ms = v[1];
            a.turn_has_face = 0;
            memcpy(a.turn_from, a.colour, sizeof a.colour);
            memcpy(a.turn_to, a.colour, sizeof a.colour);
            mc_acc_sway_reset(spring, &n);
            expect = 0;
            npaths++;
            continue;
        } else if (!strcmp(tok, "sway")) {
            const int fr = atoi(strtok_r(NULL, " ", &save));
            const char *dts = strtok_r(NULL, " ", &save);
            dt = dts ? strtof(dts, NULL) : -1;
            for (char *x; nv < 64 && (x = strtok_r(NULL, " ", &save)); ) v[nv++] = strtof(x, NULL);
            ok = acc && dt >= 0 && nv == 3 + 9 + 9 + 1 + 3 && fr == expect && fr < frames;
            uneven += fr > 0 && (dt != last_dt || dt == 0);
            last_dt = dt;
            expect++;
            if (ok) {
                a.clock += dt;
                mc_body_t b;
                mc_anim_body(&a, dt, &b);
                DIFF(0, 1 + b.hat_m1, v[22]);
                eased += fr >= turn_frames && fabsf(v[22] - 1) > 1e-4f; /* landed, the hat's lag easing out */
                memcpy(ride, b.ride, sizeof ride);
                height = 1 + b.stretch_m1;
                hat = 1 + b.hat_m1;
                mc_acc_mount_t ia, ib;
                for (int i = 0; i < 3; i++) { ia.p[i] = (int16_t)v[3 + i]; ib.p[i] = (int16_t)v[12 + i]; }
                for (int i = 0; i < 4; i++) { ia.q[i] = (int16_t)v[6 + i]; ib.q[i] = (int16_t)v[15 + i]; }
                for (int i = 0; i < 2; i++) { ia.s[i] = (int16_t)v[10 + i]; ib.s[i] = (int16_t)v[19 + i]; }
                mc_mount_t ma, mb;
                mc_acc_mount_of(&ia, &ma);
                mc_acc_mount_of(&ib, &mb);
                float t = 0;
                if (b.track >= 0) { const float k = floorf(b.track_at); t = b.track_at - (k > MC_ACC_TRACK_STEPS - 1 ? MC_ACC_TRACK_STEPS - 1 : k); }
                mc_acc_mount_blend(&ma, &mb, t, &mount);
                have_mount = true;
                float head[3][3], carry[3][3], anchor[3], frame[3][3];
                mc_head_matrix(v[0], v[1], v[2], head);
                mind_cubo_mat_mul(head, b.ride, carry);
                mc_acc_sway_anchor(carry, &mount, anchor, frame);
                mc_acc_sway_step(spring, hist, gaps, &n, anchor, frame, dt, false, sway);
                DIFF(1, sway[0], v[23]);
                DIFF(1, sway[1], v[24]);
                if (fabsf(sway[0]) + fabsf(sway[1]) > 0.01f) swung++;
                if (b.track < 0 && fr >= frames - 10 && fabsf(sway[0]) + fabsf(sway[1]) > 1e-4f) rang++;
            }
            nframes++;
        } else if (!strcmp(tok, "lag")) {
            strtok_r(NULL, " ", &save);
            for (char *x; nv < 64 && (x = strtok_r(NULL, " ", &save)); ) v[nv++] = strtof(x, NULL);
            ok = have_mount && nv == 21;
            if (ok) {
                float M[3][3], N[3][3], o[3];
                mc_acc_matrices(ride, height, &mount, hat, M, N, o);
                for (int i = 0; i < 9; i++) DIFF(2, M[i / 3][i % 3], v[i]);
                for (int i = 0; i < 9; i++) DIFF(2, N[i / 3][i % 3], v[9 + i]);
                for (int i = 0; i < 3; i++) DIFF(2, o[i], v[18 + i]);
            }
            nlags++;
        } else if (!strcmp(tok, "bend")) {
            strtok_r(NULL, " ", &save);
            const int k = atoi(strtok_r(NULL, " ", &save));
            for (char *x; nv < 64 && (x = strtok_r(NULL, " ", &save)); ) v[nv++] = strtof(x, NULL);
            ok = acc && k >= 0 && k < acc->nparts && nv == 12;
            if (ok) {
                float A[3][3], B[3];
                mc_acc_baked_flex(sway, &acc->parts[k], A, B);
                for (int i = 0; i < 9; i++) DIFF(3, A[i / 3][i % 3], v[i]);
                for (int i = 0; i < 3; i++) DIFF(3, B[i], v[9 + i]);
            }
            nbends++;
        } else {
            CHECK(0, "an unknown row in the secondary motion: %s", tok);
            continue;
        }
        if (!ok) { bad++; if (first_bad < 0) first_bad = nframes + nlags + nbends; }
    }
#undef DIFF
    CHECK(npaths >= 4 && uneven >= 20 && eased >= 4, "the paths run on uneven frames (%d) and ease the hat's lag out after landing (%d frames)",
          uneven, eased);
    CHECK(npaths >= 3 && nframes >= 250 && nlags >= 50 && nbends >= 120 && bad == 0,
          "the secondary motion agrees: %d paths, %d frames, %d placed, %d bends, %d rows differ (first %d)", npaths, nframes, nlags, nbends, bad, first_bad);
    CHECK(swung >= 40, "the hats sway on the scripted paths (%d frames past 0.01 rad)", swung);
    printf("   parity (secondary motion): %d paths, %d frames, %d placed, %d bends; worst |C - TS|: hat %.2g, sway %.2g, placed %.2g, bends %.2g (%d frames still ringing at the end)\n",
           npaths, nframes, nlags, nbends, worst[0], worst[1], worst[2], worst[3], rang);
}

/* The face accessories beyond the parity table: an accented eye's brow is tagged (the one shape
 * sunglasses leave), only sunglasses hide the eyes, each accessory's parts come in drawing order, and
 * the anim fills the scene's dress from what it wears, its springs at rest when it is put on. */
/* The watch's pools (the default sizes) at its 500-px box hold every expression in every eyewear and
 * moustache pair, head turned and eyes aside: no shape dropped or drawn unbinned, and a fifth of the
 * edges and the tiles to spare (the tile index has 18%: a full index only draws a shape unbinned), and
 * of the winding's bands; no row's span masks overflow their pool either. Then the same dressed: the
 * cube's mesh wearing each head and neck accessory too (the view zoomed out), its band lists never
 * overflowing. */
static void test_accessory_pools(void)
{
    enum { BOX = 500 };
    static uint8_t buf[BOX * BOX * 3];
    mind_cubo_target_t t = {buf, BOX, BOX, BOX, MIND_CUBO_RGB888};
    static const char *const EYES[] = {"gafas", "gafasdesol", "monoculo"}, *const FACE[] = {"manillar", "morsa", "bigotito"};
    static const char *const HEAD[] = {"copa", "gorro", "boina", "corona", "lazo", "brote"}, *const NECK[] = {"pajarita", "bufanda"};
    static mind_cubo_glyph_t g;
    const bool was_on = mc_body_colours() != NULL;
    const size_t need = mind_cubo_avatar_work_size();
    void *work = mesh_alloc(need);
    for (int dressed = 0; dressed < 2; dressed++) {
        int most[4] = {0, 0, 0, 0}, most_wind = 0, wind_size = 0, full = 0, frames = 0, unbanded = 0, undressed = 0;
        if (dressed) mind_cubo_set_avatar(NULL, 0, work, need);
        for (size_t i = 0; i < sizeof ALL / sizeof ALL[0]; i++) {
            if (!mind_cubo_glyph_set(&g, ALL[i])) continue;
            for (int pair = 0; pair < 9; pair++) {
                mind_cubo_scene_t s;
                mind_cubo_scene_rest(&s, MIND_CUBO_IDLE);
                const int v = (int)(i + (size_t)pair) % 6;
                const mind_cubo_pose_t p = {(float)v * 3 - 6, (float)v * 4 - 9, 0, 1, v & 1 ? 1.0f : -1.0f, 0.5f,
                                            (float)(v % 3) * 0.45f, (float)v / 5 * 2 - 1, 1};
                mind_cubo_scene_pose(&s, &p);
                s.dress.eyes = (uint8_t)(mind_cubo_accessory_index(EYES[pair % 3]) + 1);
                s.dress.face = (uint8_t)(mind_cubo_accessory_index(FACE[pair / 3]) + 1);
                s.dress.glasses[1] = 1; s.dress.moustache[2] = 1;
                if (dressed) {
                    s.dress.head = (uint8_t)(mind_cubo_accessory_index(HEAD[(i + (size_t)pair) % 6]) + 1);
                    s.dress.neck = (uint8_t)(mind_cubo_accessory_index(NECK[(i + (size_t)pair / 2) % 2]) + 1);
                    for (int r = 0; r < 3; r++)
                        for (int c = 0; c < 3; c++) { s.dress.head_rgb[r][c] = 60.0f + 60 * r; s.dress.neck_rgb[r][c] = 200.0f - 50 * r; }
                    s.motion = (float)v / 5; /* some sheen */
                }
                mind_cubo_invalidate();
                mind_cubo_render(&s, &g, &t, BOX, BOX / 2, BOX / 2);
                int now[4], wind;
                mc_pool_usage(&now[0], &now[1], &now[2], &now[3]);
                mc_pool_wind(&wind, &wind_size);
                if (wind > most_wind) most_wind = wind;
                full |= mc_pool_full(); /* after the frame's rows: their span masks' pool too */
                if (dressed) { unbanded += !mc_body_banded(); undressed += !mc_body_dressed(); }
                for (int k = 0; k < 4; k++) if (now[k] > most[k]) most[k] = now[k];
                frames++;
            }
        }
        printf("   accessory pools at %d px%s: edges %d, tiles %d, tile index %d, shapes %d, winding bands %d (%d frames)\n", BOX,
               dressed ? ", dressed" : "", most[0], most[1], most[2], most[3], most_wind, frames);
        CHECK(frames > 600 && full == 0, "%s, no pool runs out at the watch's box (full 0x%x)", dressed ? "body accessories too" : "the face accessories on", full);
        CHECK(unbanded == 0 && undressed == 0, "wearing the body accessories, the mesh draws them with its band lists (%d unbanded, %d undressed)",
              unbanded, undressed);
        int size[4];
        mc_pool_sizes(&size[0], &size[1], &size[2], &size[3]);
        CHECK(most[0] * 5 <= size[0] * 4 && most[1] * 5 <= size[1] * 4 && most[2] < size[2] && most[3] <= size[3],
              "a fifth of the edges and the tiles to spare: edges %d of %d, tiles %d of %d, index %d of %d, shapes %d of %d", most[0], size[0],
              most[1], size[1], most[2], size[2], most[3], size[3]);
        CHECK(most_wind > 0 && most_wind * 5 <= wind_size * 4, "and of the winding's bands: %d of %d", most_wind, wind_size);
    }
    if (was_on) {
        size_t n = mind_cubo_mesh_work_size(mind_cubo_mesh_cube());
        mind_cubo_set_mesh(mind_cubo_mesh_cube(), malloc(n), n);
    } else {
        mind_cubo_set_mesh(NULL, NULL, 0);
    }
    free(work);
}

/* The body accessories drawn with the mesh (mc_mesh.c, mc_body_dress): every one on every shape is
 * drawn (its colours on screen, the band lists fitting); an undressed frame is the same with the larger
 * work memory as without; with too little for them the dress is not drawn, nor the view zoomed; a head
 * accessory frames the view with the shape's head row of MF_AVATAR_FRAMING; and where
 * a hat meets the body the pixels are shared between the two colours. */
static void test_body_accessories(void)
{
    const bool was_on = mc_body_colours() != NULL;
    const size_t need = mind_cubo_avatar_work_size();
    void *work = mesh_alloc(need);
    uint8_t *a = mesh_alloc(MB_PX * 3), *b = mesh_alloc(MB_PX * 3);
    mind_cubo_glyph_t gl;
    mind_cubo_glyph_set(&gl, MESH_GLYPH);
    static const float RGB[3][3] = {{230, 40, 40}, {40, 40, 230}, {40, 230, 40}}; /* main, dark, accent: far from the body's */
    int missing = 0, unbanded = 0, unaligned = 0, differs = 0, dressed_small = 0, total = 0, least = 1 << 30;
    for (int s = 0; s < MIND_CUBO_AVATAR_COUNT; s++) {
        const mind_cubo_mesh_t *mesh = mind_cubo_avatar_mesh(s);
        mind_cubo_scene_t sc;
        mind_cubo_scene_rest(&sc, MIND_CUBO_IDLE);
        mc_avatar_rest(s, sc.orient);
        memcpy(sc.colour, MESH_BASE, sizeof sc.colour);
        mind_cubo_scene_t turned = sc;
        float r[3][3];
        static const float AXIS[3] = {0.3f, 0.9f, 0.3f};
        mind_cubo_rot_axis(AXIS, 0.7f, r);
        mind_cubo_mat_mul(r, sc.orient, turned.orient);
        turned.motion = 0.6f;
        /* undressed: the same frame with the room for the accessories as without */
        for (int pose = 0; pose < 2; pose++) {
            const mind_cubo_scene_t *x = pose ? &turned : &sc;
            CHECK(mind_cubo_set_avatar(NULL, s, work, need), "shape %d set", s);
            mesh_render(x, &gl, a, MIND_CUBO_RGB888);
            CHECK(mind_cubo_set_avatar(NULL, s, work, mc_body_work_size(mesh, mind_cubo_avatar_self_hiding(s))), "shape %d, less memory", s);
            mesh_render(x, &gl, b, MIND_CUBO_RGB888);
            differs += memcmp(a, b, MB_PX * 3) != 0;
        }
        /* every accessory, on that shape */
        for (int i = 0; i < MC_ACC_BODY_COUNT; i++) {
            const int index = mc_acc_bodies()[i].accessory, slot = mind_cubo_accessory_slot(index);
            mind_cubo_scene_t d = i % 2 ? turned : sc;
            if (slot == MIND_CUBO_SLOT_HEAD) { d.dress.head = (uint8_t)(index + 1); memcpy(d.dress.head_rgb, RGB, sizeof RGB); }
            else { d.dress.neck = (uint8_t)(index + 1); memcpy(d.dress.neck_rgb, RGB, sizeof RGB); }
            CHECK(mind_cubo_set_avatar(NULL, s, work, need), "shape %d set", s);
            mesh_render(&d, &gl, a, MIND_CUBO_RGB888);
            unbanded += !mc_body_banded() || !mc_body_dressed();
            unaligned += !mc_body_aligned();
            int n = 0;
            for (size_t p = 0; p < MB_PX; p++) {
                const uint8_t *c = a + 3 * p;
                for (int k = 0; k < 3; k++)
                    if (abs(c[0] - (int)RGB[k][0]) + abs(c[1] - (int)RGB[k][1]) + abs(c[2] - (int)RGB[k][2]) < 60) { n++; break; }
            }
            if (n < least) least = n;
            missing += n < 40;
            if (n < 40) printf("   %s on %s: %d px of its colours\n", mind_cubo_accessory_name(index), mind_cubo_avatar_name(s), n);
            /* too little memory for them: undressed, not zoomed */
            CHECK(mind_cubo_set_avatar(NULL, s, work, mc_body_work_size(mesh, mind_cubo_avatar_self_hiding(s))), "shape %d, less memory", s);
            mesh_render(&d, &gl, b, MIND_CUBO_RGB888);
            mind_cubo_scene_t plain = d;
            memset(&plain.dress, 0, sizeof plain.dress);
            mesh_render(&plain, &gl, a, MIND_CUBO_RGB888);
            dressed_small += memcmp(a, b, MB_PX * 3) != 0 || mc_body_dressed();
            total++;
        }
    }
    CHECK(missing == 0 && unbanded == 0 && unaligned == 0, "each body accessory drawn on each shape (%d of %d missing, the fewest %d px; %d unbanded, %d unaligned)",
          missing, total, least, unbanded, unaligned);
    CHECK(differs == 0, "an undressed frame does not change with the room for the accessories (%d differ)", differs);
    CHECK(dressed_small == 0, "without the room for them, the body accessories are not drawn nor the view zoomed (%d drawn)", dressed_small);

    /* the framing: the ball's lowest pixel at rest, bare and with a woolly hat (c + zoom h bare, and
     * c + drop + zoom' h with the hat) */
    {
        mind_cubo_scene_t sc;
        mind_cubo_scene_rest(&sc, MIND_CUBO_IDLE);
        memcpy(sc.colour, MESH_BASE, sizeof sc.colour);
        mind_cubo_set_avatar(NULL, 1, work, need);
        int low[2] = {0, 0};
        const int gorro = mind_cubo_accessory_index("gorro");
        float zoom[2], drop[2];
        mc_avatar_view(-1, -1, &zoom[0], &drop[0]);
        mc_avatar_view(gorro, -1, &zoom[1], &drop[1]);
        {
            float zs, ds, zb, db;
            mc_avatar_view(gorro, mind_cubo_accessory_index("bufanda"), &zs, &ds);
            mc_avatar_view(gorro, mind_cubo_accessory_index("pajarita"), &zb, &db);
            CHECK(zs < zoom[1] && zb == zoom[1] && db == drop[1], "a hat over a scarf leaves room for its tails, over a bow tie it does not (%.3f, %.3f, %.3f)", zs, zb, zoom[1]);
        }
        CHECK(zoom[0] > 1.05f && zoom[1] < zoom[0] && zoom[1] > 0.9f && drop[0] == 0 && drop[1] > 5,
              "the ball is framed to the cube's size, and makes room for a woolly hat (%.3f; %.3f, %.2f)", zoom[0], zoom[1], drop[1]);
        for (int hat = 0; hat < 2; hat++) {
            if (hat) { sc.dress.head = (uint8_t)(gorro + 1); memcpy(sc.dress.head_rgb, RGB, sizeof RGB); }
            mesh_render(&sc, &gl, a, MIND_CUBO_RGB888);
            for (int y = 0; y < MB; y++)
                for (int x = 0; x < MB; x++) if (a[3 * ((size_t)y * MB + x) + 2] > 100) low[hat] = y;
        }
        const float c = MB / 2.0f, k = MB / 100.0f, want = c + drop[1] * k + zoom[1] / zoom[0] * ((float)low[0] + 0.5f - c);
        CHECK(fabsf((float)low[1] + 0.5f - want) < 1.5f, "a hat reframes the view: the bottom at %d px, %.1f wanted (bare %d)",
              low[1], want, low[0]);
        /* where the beret meets the body, pixels shared between them (mc_body_mix) */
        uint16_t *cells = mc_body_cells_take();
        int shared = 0;
        for (int y = 0; y < MB && cells; y++) {
            int lo, hi;
            mc_body_row(y, cells, 0, MC_BODY_ROWS, &lo, &hi);
            const uint16_t *mix = mc_body_mix(cells);
            for (int x = lo; mix && x <= hi; x++) shared += (mix[x] & 0x4000) && ((mix[x] >> 8) & 7) != ((mix[x] >> 11) & 7);
        }
        if (cells) mc_body_cells_give(cells);
        CHECK(shared > 40, "the beret's edge over the body is antialiased between the two (%d px shared)", shared);
        printf("   body accessories: %d drawn, the fewest %d px of their colours; a hat's zoom puts the bottom at %d px (%.1f); %d px shared\n",
               total, least, low[1], want, shared);
    }
    free(a); free(b); free(work);
    if (was_on) {
        size_t n = mind_cubo_mesh_work_size(mind_cubo_mesh_cube());
        mind_cubo_set_mesh(mind_cubo_mesh_cube(), malloc(n), n);
    } else {
        mind_cubo_set_mesh(NULL, NULL, 0);
    }
}

/* The body accessories' secondary motion (accessoryMotion.ts; the parity table replays its numbers):
 * through the anim a turn swings a hat and lags its jiggle, it settles at rest and lands in quiet mode
 * (the dress repeats byte for byte), another hat or another body starts it over; drawn, a sway bends the
 * parts that flex (the pompom more than the crown, the bow tie a little, the scarf not at all) and the
 * hat's own stretch is drawn instead of the body's. */
static int px_differ(const uint8_t *a, const uint8_t *b)
{
    int n = 0;
    for (size_t p = 0; p < MB_PX; p++) n += memcmp(a + 3 * p, b + 3 * p, 3) != 0;
    return n;
}

static void test_accessory_motion(void)
{
    static mind_cubo_anim_t a;
    const int gorro = mind_cubo_accessory_index("gorro");
    for (int i = 0; i < MC_ACC_BODY_COUNT; i++)
        CHECK(mc_acc_bodies()[i].nparts > 0 && mc_acc_bodies()[i].nparts <= MF_ACCESSORY_PARTS_MAX, "%s: its parts fit the pieces' maps (%d)",
              mind_cubo_accessory_name(mc_acc_bodies()[i].accessory), mc_acc_bodies()[i].nparts);
    /* uneven frames (a dropped one, a frame of no time) on an anchor at a steady speed: no sway */
    {
        static const float DTS[] = {16, 33, 16, 0, 25, 50, 9, 16, 33, 16};
        float spring[2][2] = {{0, 0}, {0, 0}}, hist[3][3], gaps[2], out[2], t = 0, most = 0;
        static const float I[3][3] = {{1, 0, 0}, {0, 1, 0}, {0, 0, 1}};
        uint8_t n = 0;
        for (int f = 0; f < 200; f++) {
            const float dt = DTS[f % 10];
            t += dt / 1000;
            const float anchor[3] = {3 + 400 * t, 50 - 100 * t, 1 + 250 * t};
            mc_acc_sway_step(spring, hist, gaps, &n, anchor, I, dt, false, out);
            most = fmaxf(most, fabsf(out[0]) + fabsf(out[1]));
        }
        CHECK(most < 1e-4f, "a steady speed on uneven frames does not sway the hat (%.2g rad at most)", most);
    }
    /* a spin swings the hat and lags its jiggle */
    mind_cubo_anim_init(&a, MIND_CUBO_IDLE, 7);
    mc_anim_set_avatar(&a, mind_cubo_avatar_index("bola"));
    mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_HEAD, gorro, MIND_CUBO_DEFAULT_COLOUR);
    for (int i = 0; i < 30; i++) mind_cubo_anim_tick(&a, 16);
    mind_cubo_anim_set_state(&a, MIND_CUBO_THINKING);
    float most = 0;
    int lagging = 0, frames = 0;
    for (int i = 0; i < 120 && (i < 2 || a.turning); i++, frames++) {
        mind_cubo_anim_tick(&a, 16);
        const mind_cubo_dress_t *d = &a.scene.dress;
        most = fmaxf(most, fabsf(d->hat_sway[0]) + fabsf(d->hat_sway[1]));
        lagging += fabsf(d->hat_stretch_m1) > 1e-3f; /* the hat's over the body's */
    }
    CHECK(most > 0.02f, "a spin swings the hat (%.3f rad at most)", most);
    CHECK(lagging > frames / 3, "the hat's jiggle lags the body's (%d of %d frames differ)", lagging, frames);
    /* landed, the hat's lag eases out over HAT_LAG of the turn, then the hat stretches as the body */
    const float at_landing = a.scene.dress.hat_stretch_m1;
    int easing = 0;
    for (int i = 0; i < 20; i++) {
        mind_cubo_anim_tick(&a, 16);
        easing += a.scene.dress.hat_stretch_m1 != 0;
    }
    CHECK(!a.turning && at_landing != 0 && easing >= 1 && easing < 10 && a.scene.dress.hat_stretch_m1 == 0,
          "landed, the hat's lag eases out (%g at landing, %d frames) and it stretches as the body (%g)", at_landing, easing,
          a.scene.dress.hat_stretch_m1);
    /* another hat starts its sway over; none leaves it at 0 */
    mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_HEAD, mind_cubo_accessory_index("copa"), MIND_CUBO_DEFAULT_COLOUR);
    CHECK(a.sway_n == 0 && a.sway_spring[0][0] == 0 && a.sway_spring[1][1] == 0, "another hat: the sway at rest");
    mind_cubo_anim_tick(&a, 16);
    mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_HEAD, -1, MIND_CUBO_DEFAULT_COLOUR);
    mind_cubo_anim_tick(&a, 16);
    CHECK(a.scene.dress.hat_sway[0] == 0 && a.scene.dress.hat_sway[1] == 0 && a.sway_n == 0, "no hat: no sway");
    mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_HEAD, gorro, MIND_CUBO_DEFAULT_COLOUR);
    for (int i = 0; i < 5; i++) mind_cubo_anim_tick(&a, 16);
    mc_anim_set_avatar(&a, 0);
    CHECK(a.sway_n == 0, "another body: the hat's anchor starts over");

    /* quiet: after a turn the springs land and the dress repeats */
    mind_cubo_anim_init(&a, MIND_CUBO_IDLE, 3);
    mind_cubo_anim_set_quiet(&a, true);
    mc_anim_set_avatar(&a, mind_cubo_avatar_index("bola"));
    mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_HEAD, gorro, MIND_CUBO_DEFAULT_COLOUR);
    mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_NECK, mind_cubo_accessory_index("pajarita"), MIND_CUBO_DEFAULT_COLOUR);
    for (int i = 0; i < 30; i++) mind_cubo_anim_tick(&a, 33);
    mind_cubo_anim_set_state(&a, MIND_CUBO_LISTENING);
    for (int i = 0; i < 90; i++) mind_cubo_anim_tick(&a, 33);
    int held = 0, landed = 0;
    mind_cubo_dress_t last = a.scene.dress;
    for (int i = 0; i < 300; i++) {
        mind_cubo_anim_tick(&a, 33);
        held += !memcmp(&last, &a.scene.dress, sizeof last);
        landed += a.scene.dress.hat_sway[0] == 0 && a.scene.dress.hat_sway[1] == 0;
        last = a.scene.dress;
    }
    printf("   quiet, in a hat: the dress held on %d of 300 frames, the sway exactly 0 on %d\n", held, landed);
    CHECK(held > 150 && landed > 150, "quiet, a hat's sway lands and the dress repeats (%d held, %d landed of 300)", held, landed);

    /* drawn: the bends and the hat's own stretch */
    const bool was_on = mc_body_colours() != NULL;
    const size_t need = mind_cubo_avatar_work_size();
    void *work = mesh_alloc(need);
    uint8_t *x = mesh_alloc(MB_PX * 3), *y = mesh_alloc(MB_PX * 3);
    mind_cubo_glyph_t gl;
    mind_cubo_glyph_set(&gl, MESH_GLYPH);
    static const float RGB[3][3] = {{230, 40, 40}, {40, 40, 230}, {40, 230, 40}}; /* main, dark, accent */
    mind_cubo_scene_t sc;
    mind_cubo_scene_rest(&sc, MIND_CUBO_IDLE);
    const int bola = mind_cubo_avatar_index("bola");
    mc_avatar_rest(bola, sc.orient);
    memcpy(sc.colour, MESH_BASE, sizeof sc.colour);
    CHECK(mind_cubo_set_avatar(NULL, bola, work, need), "bola set");
    sc.dress.head = (uint8_t)(gorro + 1);
    memcpy(sc.dress.head_rgb, RGB, sizeof RGB);
    mesh_render(&sc, &gl, x, MIND_CUBO_RGB888);
    mind_cubo_scene_t bent = sc;
    bent.dress.hat_sway[0] = 0.15f; bent.dress.hat_sway[1] = -0.25f;
    mesh_render(&bent, &gl, y, MIND_CUBO_RGB888);
    /* the pompom (accent) moves further than the crown: count each colour's moved pixels */
    int moved[3] = {0, 0, 0};
    for (size_t p = 0; p < MB_PX; p++) {
        const uint8_t *c0 = x + 3 * p, *c1 = y + 3 * p;
        for (int k = 0; k < 3; k++) {
            const bool in0 = abs(c0[0] - (int)RGB[k][0]) + abs(c0[1] - (int)RGB[k][1]) + abs(c0[2] - (int)RGB[k][2]) < 60;
            const bool in1 = abs(c1[0] - (int)RGB[k][0]) + abs(c1[1] - (int)RGB[k][1]) + abs(c1[2] - (int)RGB[k][2]) < 60;
            moved[k] += in0 != in1;
        }
    }
    const int bend_px = px_differ(x, y);
    CHECK(bend_px > 200 && moved[2] > 40 && moved[0] > 40, "a sway bends the beanie and its pompom (%d px; main %d, dark %d, accent %d moved)",
          bend_px, moved[0], moved[1], moved[2]);
    /* the bow tie bends a little with it; the scarf not at all */
    mind_cubo_scene_t neck = sc;
    neck.dress.head = 0;
    neck.dress.neck = (uint8_t)(mind_cubo_accessory_index("pajarita") + 1);
    memcpy(neck.dress.neck_rgb, RGB, sizeof RGB);
    mesh_render(&neck, &gl, x, MIND_CUBO_RGB888);
    neck.dress.hat_sway[0] = 0.15f; neck.dress.hat_sway[1] = -0.25f;
    mesh_render(&neck, &gl, y, MIND_CUBO_RGB888);
    const int tie_px = px_differ(x, y);
    neck.dress.neck = (uint8_t)(mind_cubo_accessory_index("bufanda") + 1);
    neck.dress.hat_sway[0] = neck.dress.hat_sway[1] = 0;
    mesh_render(&neck, &gl, x, MIND_CUBO_RGB888);
    neck.dress.hat_sway[0] = 0.15f; neck.dress.hat_sway[1] = -0.25f;
    mesh_render(&neck, &gl, y, MIND_CUBO_RGB888);
    const int scarf_px = px_differ(x, y);
    CHECK(tie_px > 0 && tie_px < bend_px && scarf_px == 0, "the bow tie bends a little (%d px), the scarf not at all (%d px)", tie_px, scarf_px);
    /* the hat's own stretch, over the body's: 0 stretches it as the body (a scene built by hand), 1 / 1.12 - 1
     * leaves it as at rest */
    mind_cubo_scene_t tall = sc;
    tall.stretch_m1 = 0.12f;
    tall.dress.hat_stretch_m1 = 0;
    mesh_render(&tall, &gl, x, MIND_CUBO_RGB888);
    tall.dress.hat_stretch_m1 = 1 / 1.12f - 1;
    mesh_render(&tall, &gl, y, MIND_CUBO_RGB888);
    const int own_px = px_differ(x, y);
    CHECK(own_px > 100, "a 0 hat stretch follows the body's, another is the hat's own (%d px differ)", own_px);
    printf("   accessory motion: a spin sways the hat %.3f rad; drawn bends %d px (pompom %d), bow tie %d, scarf %d; own stretch %d px\n",
           most, bend_px, moved[2], tie_px, scarf_px, own_px);
    free(x); free(y); free(work);
    if (was_on) {
        size_t n = mind_cubo_mesh_work_size(mind_cubo_mesh_cube());
        mind_cubo_set_mesh(mind_cubo_mesh_cube(), malloc(n), n);
    } else {
        mind_cubo_set_mesh(NULL, NULL, 0);
    }
}

/* The accessories' tones and the 16-bit dither: one rule with the body's. The dither's two halves
 * (mc_dither_565, mc_dither_px) give the formula's pixel at every tone and threshold; an accessory's
 * tone at every fresnel is the body table's for the same colour; a moving dressed frame in RGB565 and
 * RGB565_SWAPPED has, block by block, the RGB888 frame's mean, as the body's (test_mesh_body). */
static void test_accessory_tones(void)
{
    {
        long bad = 0;
        for (int c = 0; c <= 4080; c++) {
            const int sets[2][3] = {{c, c, c}, {c, 4080 - c, (c * 37) % 4081}};
            for (int q = 0; q < 2; q++) {
                const int *c16 = sets[q];
                const uint32_t e = mc_dither_565(c16);
                for (int th = 1; th < 32; th += 2) {
                    const uint16_t want = (uint16_t)((((c16[0] * 249 + th * 1024) >> 15) << 11) | (((c16[1] * 253 + th * 512) >> 14) << 5)
                                                     | ((c16[2] * 249 + th * 1024) >> 15));
                    bad += mc_dither_px(e, th, false) != want || mc_dither_px(e, th, true) != (uint16_t)((want >> 8) | (want << 8));
                }
            }
        }
        int seen[32] = {0}, th_bad = 0;
        for (int y = 0; y < 4; y++)
            for (int x = 0; x < 4; x++) {
                const int th = mc_dither_th(x, y);
                th_bad += th < 1 || th > 31 || !(th & 1) || seen[th]++ || mc_dither_th(x + 4, y + 8) != th;
            }
        CHECK(bad == 0 && th_bad == 0, "the dither's entry and pixel are the formula's at every tone and threshold (%ld wrong, %d bad thresholds)", bad, th_bad);
    }
    {
        static const uint8_t COLOURS[][3] = {{0, 0, 0}, {255, 255, 255}, {224, 224, 224}, {230, 40, 40}, {40, 40, 230}, {13, 177, 90}, {120, 60, 200}};
        static const float KM[] = {0, 0.01f, 0.137f, 0.3f, 0.5f, 0.77f, 1};
        int worst = 0;
        long n = 0;
        for (size_t c = 0; c < sizeof COLOURS / sizeof COLOURS[0]; c++)
            for (size_t m = 0; m < sizeof KM / sizeof KM[0]; m++)
                for (int k = 0; k < 256; k++) {
                    int body[3], acc[3];
                    mc_render_tone16(COLOURS[c], KM[m], k, body, acc);
                    for (int j = 0; j < 3; j++) { const int d = abs(body[j] - acc[j]); if (d > worst) worst = d; }
                    n++;
                }
        CHECK(worst <= 1, "an accessory's tone is the body table's for its colour, every fresnel and share (worst %d/16 of a level in %ld)", worst, n);
    }
    {
        const size_t need = mind_cubo_avatar_work_size();
        void *work = mesh_alloc(need);
        uint8_t *x888 = mesh_alloc(MB_PX * 3), *x565 = mesh_alloc(MB_PX * 3);
        uint16_t *r565 = mesh_alloc(MB_PX * 2), *rsw = mesh_alloc(MB_PX * 2);
        uint16_t *mats = mesh_alloc(MB_PX * 2); /* per pixel: 1 a whole accessory pixel */
        mind_cubo_glyph_t gl;
        mind_cubo_glyph_set(&gl, MESH_GLYPH);
        static const float RGB[3][3] = {{230, 40, 40}, {40, 40, 230}, {40, 230, 40}};
        long blocks = 0, acc_blocks = 0, bad = 0, differ = 0, swapped = 0;
        double worst[3] = {0, 0, 0};
        static const double LIM[3] = {8, 4, 8}; /* two levels of the 16-bit format, in 8 bits */
        static const int SHAPES[] = {0, 1, 7};
        for (size_t si = 0; si < sizeof SHAPES / sizeof SHAPES[0]; si++) {
            CHECK(mind_cubo_set_avatar(NULL, SHAPES[si], work, need), "shape %d set", SHAPES[si]);
            mind_cubo_scene_t sc;
            mind_cubo_scene_rest(&sc, MIND_CUBO_IDLE);
            mc_avatar_rest(SHAPES[si], sc.orient);
            memcpy(sc.colour, MESH_BASE, sizeof sc.colour);
            float r[3][3], rest[3][3];
            static const float AXIS[3] = {0.3f, 0.9f, 0.3f};
            mind_cubo_rot_axis(AXIS, 0.7f, r);
            memcpy(rest, sc.orient, sizeof rest);
            mind_cubo_mat_mul(r, rest, sc.orient);
            sc.motion = 0.25f;
            sc.dress.head = (uint8_t)(mind_cubo_accessory_index(si == 1 ? "copa" : "boina") + 1);
            sc.dress.neck = (uint8_t)(mind_cubo_accessory_index("bufanda") + 1);
            memcpy(sc.dress.head_rgb, RGB, sizeof RGB);
            memcpy(sc.dress.neck_rgb, RGB, sizeof RGB);
            mesh_render(&sc, &gl, x888, MIND_CUBO_RGB888);
            /* which pixels are whole accessory pixels: the rows of this frame again */
            memset(mats, 0, MB_PX * 2);
            uint16_t *cells = mc_body_cells_take();
            for (int y = 0; y < MB && cells; y++) {
                int lo, hi;
                mc_body_row(y, cells, 0, MC_BODY_ROWS, &lo, &hi);
                const uint16_t *mix = mc_body_mix(cells);
                for (int x = lo; mix && x <= hi; x++) mats[(size_t)y * MB + x] = cells[x] >= 0xFF00 && ((mix[x] >> 8) & 7);
            }
            if (cells) mc_body_cells_give(cells);
            mesh_render(&sc, &gl, r565, MIND_CUBO_RGB565);
            mesh_render(&sc, &gl, rsw, MIND_CUBO_RGB565_SWAPPED);
            for (size_t i = 0; i < MB_PX; i++) swapped += rsw[i] != (uint16_t)((r565[i] >> 8) | (r565[i] << 8));
            mesh_expand565(r565, x565);
            for (int by = 0; by + 4 <= MB; by += 4)
                for (int bx = 0; bx + 4 <= MB; bx += 4) {
                    bool lit = true, acc = true;
                    double s16[3] = {0, 0, 0}, s24[3] = {0, 0, 0};
                    for (int j = 0; j < 4 && lit; j++)
                        for (int i = 0; i < 4; i++) {
                            if (!mesh_lit(x888, bx + i, by + j)) { lit = false; break; }
                            const size_t p = (size_t)(by + j) * MB + bx + i;
                            acc = acc && mats[p];
                            for (int c = 0; c < 3; c++) { s16[c] += x565[3 * p + c]; s24[c] += x888[3 * p + c]; }
                            differ += acc && memcmp(x565 + 3 * p, x888 + 3 * p, 3);
                        }
                    if (!lit) continue;
                    blocks++;
                    acc_blocks += acc;
                    for (int c = 0; c < 3; c++) {
                        const double e = fabs(s16[c] - s24[c]) / 16;
                        if (acc && e > worst[c]) worst[c] = e;
                        if (e >= LIM[c]) bad++;
                    }
                }
        }
        CHECK(acc_blocks > 300, "dressed frames: %ld 4x4 blocks of whole accessory pixels (of %ld lit)", acc_blocks, blocks);
        CHECK(bad == 0, "dressed frames: RGB565 biased against RGB888 in %ld block channels (accessories' worst mean error R %.2f G %.2f B %.2f; limits 8 4 8)",
              bad, worst[0], worst[1], worst[2]);
        CHECK(differ > 0, "dressed frames: the 16-bit accessories equal the 24-bit ones pixel for pixel: no dither");
        CHECK(swapped == 0, "dressed frames: RGB565_SWAPPED is RGB565 byte-swapped (%ld px differ)", swapped);
        printf("   accessory tones: %ld accessory blocks of %ld, worst mean error R %.2f G %.2f B %.2f, %ld px dithered\n", acc_blocks, blocks,
               worst[0], worst[1], worst[2], differ);

        /* a phase that is not a number is the track's start */
        CHECK(mind_cubo_set_avatar(NULL, 0, work, need), "cube set");
        mind_cubo_scene_t sc;
        mind_cubo_scene_rest(&sc, MIND_CUBO_IDLE);
        memcpy(sc.colour, MESH_BASE, sizeof sc.colour);
        sc.dress.head = (uint8_t)(mind_cubo_accessory_index("copa") + 1);
        memcpy(sc.dress.head_rgb, RGB, sizeof RGB);
        sc.dress.track = 1;
        sc.dress.track_at = 0;
        mesh_render(&sc, &gl, x888, MIND_CUBO_RGB888);
        static const float ODD[] = {NAN, INFINITY, -INFINITY, -3};
        int odd = 0;
        for (size_t i = 0; i < sizeof ODD / sizeof ODD[0]; i++) {
            sc.dress.track_at = ODD[i];
            mesh_render(&sc, &gl, x565, MIND_CUBO_RGB888);
            odd += !mc_body_dressed() || (i != 1 && memcmp(x888, x565, MB_PX * 3));
        }
        CHECK(odd == 0, "a track phase that is not a number, infinite or negative is drawn as its start (%d differ)", odd);
        free(x888); free(x565); free(r565); free(rsw); free(mats); free(work);
        mind_cubo_set_mesh(NULL, NULL, 0);
    }
}

/* The accessories' baked adjacency (mc_acc_body_t.adj): on every vertex set, each triangle edge's
 * neighbour is the one with its two places the other way round, the first in triangle order. */
static void test_accessory_adjacency(void)
{
    long bad = 0, open = 0, edges = 0;
    for (int i = 0; i < MC_ACC_BODY_COUNT; i++) {
        const mc_acc_body_t *acc = &mc_acc_bodies()[i];
        const int n = acc->ntris;
        uint16_t *adj = malloc((size_t)n * 6);
        for (int set = 0; set < acc->nsets; set++) {
            const int16_t *pos = acc->pos + (size_t)set * acc->nverts * 3;
#define SAME(p, q) (pos[3 * (p)] == pos[3 * (q)] && pos[3 * (p) + 1] == pos[3 * (q) + 1] && pos[3 * (p) + 2] == pos[3 * (q) + 2])
            for (int j = 0; j < 3 * n; j++) adj[j] = 0xFFFF;
            for (int t = 0; t < n; t++)
                for (int e = 0; e < 3; e++) {
                    if (adj[3 * t + e] != 0xFFFF) continue;
                    const int a = acc->tri[3 * t + e], b = acc->tri[3 * t + (e == 2 ? 0 : e + 1)];
                    for (int u = t + 1; u < n && adj[3 * t + e] == 0xFFFF; u++)
                        for (int f = 0; f < 3; f++) {
                            if (adj[3 * u + f] != 0xFFFF) continue;
                            const int c = acc->tri[3 * u + f], d = acc->tri[3 * u + (f == 2 ? 0 : f + 1)];
                            if (SAME(c, b) && SAME(d, a)) { adj[3 * t + e] = (uint16_t)u; adj[3 * u + f] = (uint16_t)t; break; }
                        }
                }
#undef SAME
            for (int j = 0; j < 3 * n; j++) { bad += adj[j] != acc->adj[j]; open += set == 0 && acc->adj[j] == 0xFFFF; }
        }
        edges += 3 * n;
        free(adj);
    }
    CHECK(bad == 0, "the accessories' baked adjacency is the weld's on every vertex set (%ld edges differ)", bad);
    CHECK(open == 0, "every accessory edge has a triangle across it (%ld of %ld open)", open, edges);
}

/* The anim's wiring of the face accessories (mind_cubo_anim_tick): a moustache moves with the talking
 * mouth, the monocle's cord swings when the head turns, and a happy face lifts the glasses. */
static void test_accessory_anim(void)
{
    static mind_cubo_anim_t a;
    mind_cubo_anim_init(&a, MIND_CUBO_IDLE, 5);
    mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_EYES, mind_cubo_accessory_index("monoculo"), MIND_CUBO_DEFAULT_COLOUR);
    mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_FACE, mind_cubo_accessory_index("morsa"), MIND_CUBO_DEFAULT_COLOUR);
    for (int i = 0; i < 60; i++) mind_cubo_anim_tick(&a, 16);
    mind_cubo_anim_set_state(&a, MIND_CUBO_SPEAKING);
    float lo = 1e9f, hi = -1e9f;
    for (int i = 0; i < 200; i++) {
        mind_cubo_anim_set_level(&a, (float)(i % 20) / 19.0f);
        mind_cubo_anim_tick(&a, 16);
        if (i > 100) {
            const float dy = a.scene.dress.moustache[0];
            if (dy < lo) lo = dy;
            if (dy > hi) hi = dy;
        }
    }
    CHECK(hi - lo > 0.3f, "speaking, the moustache moves with the mouth (%.3f .. %.3f)", lo, hi);
    mind_cubo_anim_init(&a, MIND_CUBO_IDLE, 5);
    mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_EYES, mind_cubo_accessory_index("monoculo"), MIND_CUBO_DEFAULT_COLOUR);
    for (int i = 0; i < 30; i++) mind_cubo_anim_tick(&a, 16);
    mind_cubo_anim_look_at(&a, 1, 0);
    float sway = 0;
    for (int i = 0; i < 40; i++) {
        mind_cubo_anim_tick(&a, 16);
        if (fabsf(a.scene.dress.sway) > fabsf(sway)) sway = a.scene.dress.sway;
    }
    CHECK(fabsf(sway) > 0.02f, "a head turn swings the monocle's cord (%.3f)", sway);
    mind_cubo_anim_init(&a, MIND_CUBO_IDLE, 5);
    mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_EYES, mind_cubo_accessory_index("gafas"), MIND_CUBO_DEFAULT_COLOUR);
    mind_cubo_anim_set_glyph(&a, "\xE1\xB5\x94\xE1\x97\x9C\xE1\xB5\x94"); /* ᵔᗜᵔ */
    for (int i = 0; i < 200; i++) mind_cubo_anim_tick(&a, 16);
    CHECK(fabsf(a.scene.dress.glasses[0] - MF_ACCESSORY_GLASSES_HAPPY_DY) < 0.05f, "a happy face lifts the glasses (%.3f)",
          a.scene.dress.glasses[0]);
}

static void test_face_accessories(void)
{
    static mind_cubo_glyph_t g;
    CHECK(mind_cubo_glyph_set(&g, "\xE2\x80\xA2\xCC\x80\xE1\xB4\x97\xE2\x80\xA2\xCC\x81"), "•̀ᴗ•́ has parts");
    int brows = 0;
    for (int i = 0; i < g.left.nshapes; i++) brows += g.left.shapes[i].brow;
    for (int i = 0; i < g.right.nshapes; i++) brows += g.right.shapes[i].brow;
    CHECK(brows == 2 && g.left.shapes[g.left.nshapes - 1].brow, "each accented eye's brow, and only it, is tagged (%d)", brows);
    mind_cubo_glyph_set(&g, "\xE2\x80\xA2\xE1\xB4\x97\xE2\x80\xA2"); /* •ᴗ• */
    CHECK(!g.left.shapes[0].brow, "a plain eye has no brow");
    mind_cubo_dress_t d;
    memset(&d, 0, sizeof d);
    int counts[6];
    static const char *const IDS[6] = {"gafas", "gafasdesol", "monoculo", "manillar", "morsa", "bigotito"};
    bool hides[6];
    static mc_accface_part_t parts[MC_ACC_PARTS];
    const float look[2] = {0, 0};
    for (int k = 0; k < 6; k++) {
        memset(&d, 0, sizeof d);
        d.glasses[1] = 1; d.moustache[2] = 1;
        const int ix = mind_cubo_accessory_index(IDS[k]);
        if (k < 3) d.eyes = (uint8_t)(ix + 1); else d.face = (uint8_t)(ix + 1);
        counts[k] = mc_accface_parts(&d, look, look, parts);
        hides[k] = mc_dress_hides_eyes(&d);
    }
    CHECK(counts[0] == 3 && counts[1] == 3 && counts[2] == 2 && counts[3] == 2 && counts[4] == 2 && counts[5] == 2,
          "the parts: a pair's lenses and frame, the monocle and its cord, a moustache's halves");
    CHECK(!hides[0] && hides[1] && !hides[2] && !hides[3], "only sunglasses hide the eyes");
    memset(&d, 0, sizeof d);
    d.face = (uint8_t)(mind_cubo_accessory_index("morsa") + 1);
    const bool moustache = mc_dress_has_moustache(&d);
    d.face = (uint8_t)(mind_cubo_accessory_index("gafas") + 1); /* not a face accessory: no moustache */
    CHECK(moustache && !mc_dress_has_moustache(&d), "only a moustache lowers the mouth");
    static mind_cubo_anim_t a;
    mind_cubo_anim_init(&a, MIND_CUBO_IDLE, 3);
    for (int i = 0; i < 10; i++) mind_cubo_anim_tick(&a, 16);
    CHECK(!a.scene.dress.eyes && !a.scene.dress.face, "a bare anim wears nothing");
    mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_EYES, mind_cubo_accessory_index("gafas"), 0x102030u);
    mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_FACE, mind_cubo_accessory_index("morsa"), MIND_CUBO_DEFAULT_COLOUR);
    mind_cubo_anim_tick(&a, 16);
    const mind_cubo_dress_t *s = &a.scene.dress;
    CHECK(s->eyes == mind_cubo_accessory_index("gafas") + 1 && s->face == mind_cubo_accessory_index("morsa") + 1
              && fabsf(s->eyes_rgb[0] - 0x10) < 0.5f && fabsf(s->eyes_rgb[2] - 0x30) < 0.5f,
          "the scene wears them, in their colours");
    CHECK(fabsf(s->glasses[1] - 1) < 0.01f && fabsf(s->moustache[2] - 1) < 0.01f && s->sway == 0,
          "put on, their springs start at rest");
    for (int i = 0; i < 100; i++) mind_cubo_anim_tick(&a, 16);
    const uint8_t live = a.acc_live;
    CHECK(!mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_EYES, mind_cubo_accessory_index("monoculo"), 0x1000000u)
              && a.acc_live == live && mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_EYES, mind_cubo_accessory_index("gafas"), 0x405060u)
              && a.acc_live == live,
          "a refused request, or a new colour alone, keeps the springs");
    mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_FACE, -1, 0);
    mind_cubo_anim_tick(&a, 16);
    CHECK(a.scene.dress.face == 0 && a.scene.dress.eyes, "taken off, the slot is bare again");
}

static void test_parity(void)
{
    const char *path = getenv("MC_PARITY_TABLE") ? getenv("MC_PARITY_TABLE") : MC_PARITY_TABLE;
    FILE *f = fopen(path, "r");
    CHECK(f != NULL, "the motion parity table is readable: %s", path);
    if (!f) return;
    static parity_run_t r;
    memset(&r, 0, sizeof r);
    snprintf(r.name, sizeof r.name, "cubo");
    r.frames = -1; r.first_bad = -1;
    int runs = 0, rows = 0, shapes_seen = 0;
    bool accessories = false;
    double worst[6] = {0, 0, 0, 0, 0, 0}; /* orientation, stretch, face turn, drop, face rotY/rotZ, motion/opacity */
    static const double TOL[6] = {2e-5, 2e-5, 2e-5, 1e-4, 1e-3, 2e-5};
    static mind_cubo_anim_t a;
    static char line[1024];
    while (fgets(line, sizeof line, f)) {
        line[strcspn(line, "\r\n")] = 0;
        char *save = NULL, *tok = strtok_r(line, " ", &save);
        if (!tok || tok[0] == '#') continue;
        if (!strcmp(tok, "shape")) { /* the next run: a shape's */
            parity_run_done(&r);
            runs++; rows += r.rows;
            const char *id = strtok_r(NULL, " ", &save), *ix = strtok_r(NULL, " ", &save);
            memset(&r, 0, sizeof r);
            r.frames = -1; r.first_bad = -1;
            snprintf(r.name, sizeof r.name, "%s", id ? id : "?");
            r.shape = ix ? atoi(ix) : -1;
            CHECK(id && r.shape > 0 && r.shape < MIND_CUBO_AVATAR_COUNT && mind_cubo_avatar_index(id) == r.shape,
                  "a run of a known shape: %s %d", r.name, r.shape);
            shapes_seen++;
            continue;
        }
        if (!strcmp(tok, "accessories")) { accessories = true; parity_accessories(f, line, sizeof line); break; }
        if (!strcmp(tok, "seed")) { r.seed = strtoul(strtok_r(NULL, " ", &save), NULL, 10); continue; }
        if (!strcmp(tok, "dt")) { r.dt = strtof(strtok_r(NULL, " ", &save), NULL); continue; }
        if (!strcmp(tok, "frames")) { r.frames = atoi(strtok_r(NULL, " ", &save)); continue; }
        if (!strcmp(tok, "start")) {
            const char *st = strtok_r(NULL, " ", &save), *gl = strtok_r(NULL, " ", &save);
            CHECK(st && gl && parity_state(st) == MIND_CUBO_IDLE && !strcmp(gl, mind_cubo_state_glyph(MIND_CUBO_IDLE)),
                  "the table starts idle with the idle face");
            continue;
        }
        if (!strcmp(tok, "event")) {
            if (r.nev >= (int)(sizeof r.ev / sizeof r.ev[0])) { CHECK(0, "too many events in the table"); break; }
            r.ev[r.nev].frame = atoi(strtok_r(NULL, " ", &save));
            const char *kind = strtok_r(NULL, " ", &save), *x = strtok_r(NULL, " ", &save);
            if (kind && x && !strcmp(kind, "spin")) { r.ev[r.nev].spin = !strcmp(x, "on") ? 1 : 0; r.ev[r.nev].state = -1; }
            else if (kind && x && !strcmp(kind, "target")) {
                const char *gl = strtok_r(NULL, " ", &save);
                r.ev[r.nev].spin = -1;
                r.ev[r.nev].state = parity_state(x);
                snprintf(r.ev[r.nev].glyph, sizeof r.ev[r.nev].glyph, "%s", gl ? gl : "");
                CHECK(r.ev[r.nev].state >= 0 && gl, "event %d: a known state and a glyph", r.ev[r.nev].frame);
            } else { CHECK(0, "an unknown event in the table"); continue; }
            r.nev++;
            continue;
        }
        /* a frame: replay up to it, then compare */
        const int n = atoi(tok);
        if (n != r.expect) { CHECK(0, "%s: the run's frames are consecutive (%d after %d)", r.name, n, r.expect - 1); break; }
        if (n == 0) {
            mind_cubo_anim_init(&a, MIND_CUBO_IDLE, 1);
            mc_anim_set_avatar(&a, r.shape); /* the motion alone */
            a.rng = (uint32_t)r.seed;
        }
        r.expect++;
        for (int i = 0; i < r.nev; i++) {
            if (r.ev[i].frame != n) continue;
            if (r.ev[i].spin >= 0) mind_cubo_anim_set_spin(&a, r.ev[i].spin != 0);
            else { a.target_state = (mind_cubo_state_t)r.ev[i].state; snprintf(a.target_glyph, sizeof a.target_glyph, "%s", r.ev[i].glyph); }
        }
        a.clock += r.dt;
        mc_body_t b;
        mc_anim_body(&a, r.dt, &b);
        const char *glyph_want = strtok_r(NULL, " ", &save);
        float want[19];
        int nw = 0;
        for (char *v; nw < 19 && (v = strtok_r(NULL, " ", &save)); ) want[nw++] = strtof(v, NULL);
        if (nw != 18 || !glyph_want) { CHECK(0, "%s frame %d: 18 numbers and a glyph (%d)", r.name, n, nw); break; }
        float got[18];
        for (int i = 0; i < 9; i++) got[i] = b.orient[i / 3][i % 3];
        got[9] = 1 + b.stretch_m1;
        for (int i = 0; i < 3; i++) got[10 + i] = b.face_turn[i] * b.face_turn[3];
        for (int i = 0; i < 3; i++) got[13 + i] = b.face_spin[i];
        got[16] = b.motion;
        got[17] = b.face_opacity;
        static const int GROUP[18] = {0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 2, 2, 3, 4, 4, 5, 5};
        bool ok = true;
        for (int i = 0; i < 18; i++) {
            const double d = fabs((double)got[i] - (double)want[i]);
            if (d > worst[GROUP[i]]) worst[GROUP[i]] = d;
            if (!(d <= TOL[GROUP[i]])) ok = false;
        }
        if (strcmp(glyph_want, a.glyph_now)) { r.bad_glyph++; ok = false; }
        if (!ok) { r.bad_rows++; if (r.first_bad < 0) r.first_bad = n; }
        r.rows++;
    }
    fclose(f);
    parity_run_done(&r);
    runs++; rows += r.rows;
    CHECK(shapes_seen >= 4, "the table has the shapes' runs too (%d)", shapes_seen);
    CHECK(accessories, "the table has the face accessories' rows");
    printf("   parity: %d runs, %d frames, worst |C - TS|: orientation %.2g, stretch %.2g, face turn %.2g rad, drop %.2g, face deg %.2g, motion/opacity %.2g\n",
           runs, rows, worst[0], worst[1], worst[2], worst[3], worst[4], worst[5]);
}

/* ── The avatar shapes (mc_avatar.c, block D) ─────────────────────────────────────────────────── */

/* A brute-force picture of a mesh at an orientation, for the cells mc_body_row draws (AB, box 404,
 * k 4.04, centred): every front triangle rasterised on its own (each pixel centre, and a 4 x 4 grid of
 * samples per pixel), with its depth and fresnel by barycentric interpolation, from the very vertices
 * the renderer rounds to 1/16 px. Per pixel: how many front triangles cover its centre, the nearest's
 * depth and fresnel, the next depth, and whether the centre is within 0.05 px of a front edge (there
 * the two sides may round either way). */
#define AB 404
#define AB_SS 4
typedef struct {
    uint8_t n[AB * AB], ambiguous[AB * AB], ss[AB * AB]; /* ss: samples covered, of AB_SS^2 */
    float z1[AB * AB], z2[AB * AB], k1[AB * AB];
} avatar_ref_t;

static void avatar_reference(const mind_cubo_mesh_t *mesh, const float m[3][3], float sy, avatar_ref_t *r)
{
    const float k = AB / 100.0f, sx = sy == 1 ? 1.0f : 1 / sqrtf(sy), kx = k * sx, ky = k * sy, ox = AB / 2, oy = AB / 2;
    static double vx[4096], vy[4096], vz[4096], vk[4096];
    memset(r->n, 0, sizeof r->n);
    memset(r->ambiguous, 0, sizeof r->ambiguous);
    memset(r->ss, 0, sizeof r->ss);
    for (int i = 0; i < AB * AB; i++) { r->z1[i] = r->z2[i] = -1e9f; r->k1[i] = 0; }
    for (int i = 0; i < mesh->nverts; i++) {
        const float *p = &mesh->pos[3 * i], *nn = &mesh->nrm[3 * i];
        const float wx = m[0][0] * p[0] + m[0][1] * p[1] + m[0][2] * p[2];
        const float wy = m[1][0] * p[0] + m[1][1] * p[1] + m[1][2] * p[2];
        const float nz = m[2][0] * nn[0] + m[2][1] * nn[1] + m[2][2] * nn[2];
        vx[i] = (double)(int32_t)((ox + wx * kx) * 16.0f + 0.5f) / 16; /* as mc_body_prepare */
        vy[i] = (double)(int32_t)((oy - wy * ky) * 16.0f + 0.5f) / 16;
        vz[i] = (double)m[2][0] * p[0] + (double)m[2][1] * p[1] + (double)m[2][2] * p[2];
        const float f = 1.0f - (nz < 0 ? 0 : (nz > 1 ? 1 : nz));
        vk[i] = (uint8_t)(f * f * f * 255.0f + 0.5f);
    }
    for (int t = 0; t < mesh->ntris; t++) {
        const uint16_t *v = &mesh->tri[3 * t];
        const int a = v[0], b = v[2], c = v[1]; /* as the renderer: area > 0 faces the viewer */
        const double area = (vx[b] - vx[a]) * (vy[c] - vy[a]) - (vx[c] - vx[a]) * (vy[b] - vy[a]);
        if (area <= 0) continue;
        const int P[3] = {a, b, c};
        double el[3];
        for (int e = 0; e < 3; e++) el[e] = hypot(vx[P[(e + 1) % 3]] - vx[P[e]], vy[P[(e + 1) % 3]] - vy[P[e]]);
        const double x0 = fmin(vx[a], fmin(vx[b], vx[c])), x1 = fmax(vx[a], fmax(vx[b], vx[c]));
        const double y0 = fmin(vy[a], fmin(vy[b], vy[c])), y1 = fmax(vy[a], fmax(vy[b], vy[c]));
        for (int py = (int)floor(y0) - 1; py <= (int)ceil(y1); py++) {
            if (py < 0 || py >= AB) continue;
            for (int px = (int)floor(x0) - 1; px <= (int)ceil(x1); px++) {
                if (px < 0 || px >= AB) continue;
                const int at = py * AB + px;
                for (int s = -1; s < AB_SS * AB_SS; s++) { /* -1: the centre */
                    const double X = s < 0 ? px + 0.5 : px + (s % AB_SS + 0.5) / AB_SS;
                    const double Y = s < 0 ? py + 0.5 : py + (s / AB_SS + 0.5) / AB_SS;
                    double w[3], dmin = 1e9;
                    bool in = true;
                    for (int e = 0; e < 3; e++) { /* w[e]: the weight of the corner opposite edge e+1 */
                        const int i = P[e], j = P[(e + 1) % 3];
                        const double cr = (vx[j] - vx[i]) * (Y - vy[i]) - (vy[j] - vy[i]) * (X - vx[i]);
                        w[(e + 2) % 3] = cr / area; /* the corner opposite this edge */
                        const double d = cr / (el[e] > 0 ? el[e] : 1);
                        if (d < 0) in = false;
                        if (d < dmin) dmin = d;
                    }
                    if (s >= 0) { if (in) r->ss[at]++; continue; }
                    if (dmin > -0.05 && dmin < 0.05) r->ambiguous[at] = 1;
                    if (!in) continue;
                    const double z = w[0] * vz[a] + w[1] * vz[b] + w[2] * vz[c];
                    const double kk = w[0] * vk[a] + w[1] * vk[b] + w[2] * vk[c];
                    r->n[at] = (uint8_t)(r->n[at] < 255 ? r->n[at] + 1 : 255);
                    if (z > r->z1[at]) { r->z2[at] = r->z1[at]; r->z1[at] = (float)z; r->k1[at] = (float)kk; }
                    else if (z > r->z2[at]) r->z2[at] = (float)z;
                }
                if (r->ss[at] > AB_SS * AB_SS) r->ss[at] = AB_SS * AB_SS; /* samples on a shared edge */
            }
        }
    }
}

/* The cells of a whole box, row by row, as the renderer asks for them. */
static void avatar_cells(const float m[3][3], float sy, uint16_t *out)
{
    const float sx = sy == 1 ? 1.0f : 1 / sqrtf(sy);
    CHECK(mc_body_prepare(m, sx, sy, AB / 100.0f, AB / 2, AB / 2, AB, 0, 0, AB, AB), "the body prepares");
    uint16_t *cells = mc_body_cells_take();
    for (int y = 0; y < AB; y++) {
        int lo, hi;
        mc_body_row(y, cells, 0, MC_BODY_ROWS, &lo, &hi);
        for (int x = 0; x < AB; x++) out[y * AB + x] = x >= lo && x <= hi ? cells[x] : 0;
    }
    mc_body_cells_give(cells);
}

typedef struct { float m[3][3], sy; const char *what; } avatar_pose_t;

static float avatar_rand(uint32_t *x) /* mulberry32 */
{
    uint32_t t = (*x += 0x6D2B79F5u);
    t = (t ^ (t >> 15)) * (t | 1u);
    t ^= t + (t ^ (t >> 7)) * (t | 61u);
    return (float)((t ^ (t >> 14)) >> 8) / 16777216.0f;
}

/* The poses a shape is checked at: its rest pose, a third and three quarters of a turn about each of
 * its turns' axes (a roll's: its own x, y and z; a spin's: its world axes), a hop's squash, and six
 * orientations from a seeded source (uniform quaternions). */
static int avatar_poses(int shape, avatar_pose_t *o)
{
    const mc_avatar_shape_t *sh = mc_avatar_shape(shape);
    float rest[3][3];
    mc_avatar_rest(shape, rest);
    int n = 0;
    memcpy(o[n].m, rest, sizeof rest); o[n].sy = 1; o[n++].what = "rest";
    static const float UNIT[3][3] = {{1, 0, 0}, {0, 1, 0}, {0, 0, 1}};
    const int naxes = sh->rolls ? 3 : sh->naxes;
    for (int a = 0; a < naxes; a++)
        for (int q = 0; q < 2; q++) {
            const float ang = q ? 4.71f : 2.09f, *axis = sh->rolls ? UNIT[a] : sh->axes[a];
            float r[3][3];
            mind_cubo_rot_axis(axis, ang, r);
            if (sh->rolls) mind_cubo_mat_mul(rest, r, o[n].m); /* its own axis */
            else mind_cubo_mat_mul(r, rest, o[n].m);           /* a world axis */
            o[n].sy = 1; o[n++].what = "turned";
        }
    memcpy(o[n].m, rest, sizeof rest); o[n].sy = 1 - MF_HOP_SQUASH; o[n++].what = "squashed";
    uint32_t seed = 0x5eed0000u + (uint32_t)shape;
    for (int i = 0; i < 6; i++) {
        float q[4], l = 0;
        for (int c = 0; c < 4; c++) { /* a normal deviate per component, Box-Muller on mulberry32 */
            const float u1 = avatar_rand(&seed) + 1e-7f, u2 = avatar_rand(&seed);
            q[c] = sqrtf(-2 * logf(u1)) * cosf(2 * MC_PI * u2);
            l += q[c] * q[c];
        }
        l = 1 / sqrtf(l);
        const float w = q[0] * l, x = q[1] * l, y = q[2] * l, z = q[3] * l;
        const float R[3][3] = {{1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)},
                               {2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)},
                               {2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)}};
        memcpy(o[n].m, R, sizeof R); o[n].sy = 1; o[n++].what = "random";
    }
    return n;
}

typedef char accessory_count_matches_table[MIND_CUBO_ACCESSORY_COUNT == MF_AVATAR_ACCESSORY_COUNT ? 1 : -1];
typedef char accessory_slots_match_table[MIND_CUBO_SLOT_COUNT == MF_AVATAR_ACCESSORY_SLOT_COUNT ? 1 : -1];

/* The accessory catalogue: ids, slots, what is worn, and the colours (values from the library's accessoryColours). */
static void test_accessories(void)
{
    static const char *const ids[MIND_CUBO_ACCESSORY_COUNT] = {"copa", "gorro", "boina", "corona", "lazo", "brote", "gafas",
                                                              "gafasdesol", "monoculo", "manillar", "morsa", "bigotito",
                                                              "pajarita", "bufanda"};
    static const int slots[MIND_CUBO_ACCESSORY_COUNT] = {0, 0, 0, 0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3};
    int round_trip = 1;
    for (int i = 0; i < MIND_CUBO_ACCESSORY_COUNT; i++)
        round_trip &= mind_cubo_accessory_index(ids[i]) == i && !strcmp(mind_cubo_accessory_name(i), ids[i])
                      && mind_cubo_accessory_slot(i) == slots[i];
    CHECK(round_trip, "each accessory's id, index and slot agree with the library's list");
    CHECK(mind_cubo_accessory_index("GafasDeSol") == 7 && mind_cubo_accessory_index("sol") == -1
              && mind_cubo_accessory_index("gafa") == -1 && mind_cubo_accessory_index("gafasx") == -1
              && mind_cubo_accessory_index("") == -1 && mind_cubo_accessory_index(NULL) == -1,
          "ids by name: any case, whole words only");
    CHECK(!mind_cubo_accessory_name(-1) && !mind_cubo_accessory_name(MIND_CUBO_ACCESSORY_COUNT)
              && mind_cubo_accessory_slot(-1) == -1 && mind_cubo_accessory_slot(MIND_CUBO_ACCESSORY_COUNT) == -1,
          "out of range: no name, no slot");

    static mind_cubo_anim_t a;
    mind_cubo_anim_init(&a, MIND_CUBO_IDLE, 1);
    int none = 1;
    for (int s = 0; s < MIND_CUBO_SLOT_COUNT; s++) none &= mind_cubo_anim_accessory(&a, s) == -1;
    CHECK(none && mind_cubo_anim_accessory(&a, -1) == -1 && mind_cubo_anim_accessory(&a, MIND_CUBO_SLOT_COUNT) == -1,
          "a new anim wears nothing");
    CHECK(mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_HEAD, 1, MIND_CUBO_DEFAULT_COLOUR)
              && mind_cubo_anim_accessory(&a, MIND_CUBO_SLOT_HEAD) == 1
              && mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_NECK, 13, 0x123456)
              && mind_cubo_anim_accessory(&a, MIND_CUBO_SLOT_NECK) == 13 && mind_cubo_anim_accessory(&a, MIND_CUBO_SLOT_EYES) == -1,
          "an accessory goes on in its slot (index 0 too: slots store index + 1)");
    CHECK(mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_HEAD, 0, MIND_CUBO_DEFAULT_COLOUR)
              && mind_cubo_anim_accessory(&a, MIND_CUBO_SLOT_HEAD) == 0,
          "copa, index 0, is worn and not mistaken for none");
    CHECK(!mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_HEAD, 6, MIND_CUBO_DEFAULT_COLOUR)
              && !mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_HEAD, MIND_CUBO_ACCESSORY_COUNT, MIND_CUBO_DEFAULT_COLOUR)
              && !mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_HEAD, -2, MIND_CUBO_DEFAULT_COLOUR)
              && !mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_COUNT, 0, MIND_CUBO_DEFAULT_COLOUR)
              && !mind_cubo_anim_set_accessory(&a, -1, 0, MIND_CUBO_DEFAULT_COLOUR)
              && !mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_HEAD, 0, 0x1000000u)
              && mind_cubo_anim_accessory(&a, MIND_CUBO_SLOT_HEAD) == 0,
          "an index of another slot, out of range, a bad slot or a bad colour is refused and changes nothing");
    CHECK(mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_NECK, -1, MIND_CUBO_DEFAULT_COLOUR)
              && mind_cubo_anim_accessory(&a, MIND_CUBO_SLOT_NECK) == -1 && !mind_cubo_anim_set_accessory(&a, 9, -1, 0),
          "-1 takes a slot's accessory off");

    /* the colours, for the idle body (166, 152, 221) */
    const float body[3] = {166, 152, 221};
    float c[3][3];
    CHECK(!mind_cubo_anim_accessory_colours(&a, MIND_CUBO_SLOT_EYES, body, c), "an empty slot has no colours");
    mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_HEAD, 0, MIND_CUBO_DEFAULT_COLOUR);
    CHECK(mind_cubo_anim_accessory_colours(&a, MIND_CUBO_SLOT_HEAD, body, c) && NEAR(c[0][0], 236, 1e-3) && NEAR(c[0][1], 227, 1e-3)
              && NEAR(c[0][2], 213, 1e-3) && NEAR(c[1][0], 208.0295, 2e-3) && NEAR(c[1][1], 185.7803, 2e-3)
              && NEAR(c[1][2], 151.1705, 2e-3) && NEAR(c[2][0], 58, 1e-3) && NEAR(c[2][1], 51, 1e-3) && NEAR(c[2][2], 70, 1e-3),
          "the catalogue's colours: the top hat's");
    mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_HEAD, 1, 0x336699);
    CHECK(mind_cubo_anim_accessory_colours(&a, MIND_CUBO_SLOT_HEAD, body, c) && NEAR(c[0][0], 51, 1e-3) && NEAR(c[0][1], 102, 1e-3)
              && NEAR(c[0][2], 153, 1e-3) && NEAR(c[1][0], 40.8, 2e-3) && NEAR(c[1][1], 81.6, 2e-3) && NEAR(c[1][2], 122.4, 2e-3)
              && NEAR(c[2][0], 248, 1e-3) && NEAR(c[2][1], 237, 1e-3) && NEAR(c[2][2], 221, 1e-3),
          "a picked colour is the main one; the accent stays the catalogue's");
    mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_HEAD, 1, MIND_CUBO_DEFAULT_COLOUR);
    CHECK(mind_cubo_anim_accessory_colours(&a, MIND_CUBO_SLOT_HEAD, body, c) && NEAR(c[0][0], 238, 1e-3),
          "the default colour again clears the pick");
    mind_cubo_anim_set_accessory(&a, MIND_CUBO_SLOT_NECK, 13, MIND_CUBO_DEFAULT_COLOUR);
    mind_cubo_anim_set_accessory_tint(&a, true);
    CHECK(mind_cubo_anim_accessory_colours(&a, MIND_CUBO_SLOT_NECK, body, c) && NEAR(c[0][0], 115.5326, 2e-2) && NEAR(c[0][1], 87.2853, 2e-2)
              && NEAR(c[0][2], 190.6408, 2e-2) && NEAR(c[1][0], 83.1775, 2e-2) && NEAR(c[1][1], 57.8063, 2e-2)
              && NEAR(c[1][2], 150.6383, 2e-2) && NEAR(c[2][0], 214.95, 1e-3) && NEAR(c[2][1], 208.65, 1e-3)
              && NEAR(c[2][2], 239.7, 1e-3),
          "tinted: the body's feature colour, its darker one, the whitened accent");
    mind_cubo_anim_set_accessory_tint(&a, false);
    CHECK(mind_cubo_anim_accessory_colours(&a, MIND_CUBO_SLOT_NECK, body, c) && NEAR(c[0][0], 0xe5, 1e-3), "tint off: the own colours again");
}

static void test_avatars(void)
{
    const bool was_on = mc_body_colours() != NULL;
    /* the table: ids, the cube's rest pose to the bit, unit spin axes, rest poses that are rotations */
    CHECK(mind_cubo_avatar_index("cubo") == 0 && mind_cubo_avatar_index("Nube") == 6 && mind_cubo_avatar_index("tetrakonpeito") == 13
          && mind_cubo_avatar_index("estrella") == -1 && mind_cubo_avatar_index(NULL) == -1 && mind_cubo_avatar_index("cub") == -1,
          "the shapes by id");
    int names_ok = mind_cubo_avatar_name(-1) == NULL && mind_cubo_avatar_name(MIND_CUBO_AVATAR_COUNT) == NULL;
    for (int s = 0; s < MIND_CUBO_AVATAR_COUNT; s++) names_ok &= mind_cubo_avatar_index(mind_cubo_avatar_name(s)) == s;
    CHECK(names_ok, "each shape's name is its id in the table");
    float cube_rest[3][3];
    mind_cubo_rest_matrix(cube_rest);
    float cube_table[3][3];
    mc_avatar_rest(0, cube_table);
    bool rest_near = true;
    for (int i = 0; i < 9; i++) rest_near &= NEAR(cube_rest[i / 3][i % 3], mc_avatar_shape(0)->rest[i / 3][i % 3], 2e-7);
    CHECK(rest_near && !memcmp(cube_rest, cube_table, sizeof cube_rest),
          "the table's cube rests as mind_cubo_rest_matrix (to an ulp), and the motion takes the latter, to the bit");
    int bad_table = 0;
    for (int s = 0; s < MIND_CUBO_AVATAR_COUNT; s++) {
        const mc_avatar_shape_t *sh = mc_avatar_shape(s);
        float rt[3][3], q[3][3];
        for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) rt[i][j] = sh->rest[j][i];
        mind_cubo_mat_mul(rt, sh->rest, q);
        for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) bad_table += !NEAR(q[i][j], i == j, 1e-6);
        bad_table += sh->rolls != (s == 0 || s == 2) || (sh->rolls ? sh->naxes != 0 : sh->naxes < 1 || sh->naxes > MF_AVATAR_MAX_SPIN_AXES);
        for (int a = 0; a < sh->naxes; a++) bad_table += !NEAR(hypotf(sh->axes[a][0], hypotf(sh->axes[a][1], sh->axes[a][2])), 1, 1e-6);
        bad_table += !(sh->face_s > 0.5f && sh->face_s < 1.1f && sh->face_d > 15 && sh->face_d < 40 && sh->face_y >= 0 && sh->face_y < 10);
        const mind_cubo_mesh_t *mesh = mind_cubo_avatar_mesh(s);
        bad_table += !mesh || mind_cubo_avatar_work_size() < mc_body_work_size(mesh, mind_cubo_avatar_self_hiding(s));
        bad_table += (s != 0 && (mesh->nverts != 642 || mesh->ntris != 1280)) || mind_cubo_avatar_baked_mesh(s)->nverts != 642;
        bad_table += mind_cubo_avatar_self_hiding(s) != (s == 2 || s == 6 || s == 7 || s == 13);
    }
    CHECK(bad_table == 0 && !mind_cubo_avatar_mesh(-1) && !mind_cubo_avatar_mesh(MIND_CUBO_AVATAR_COUNT),
          "the table: rotations, the turn sets, unit axes, the face layouts, the level 3 meshes (%d wrong)", bad_table);
    CHECK(mind_cubo_avatar_mesh(0) == mind_cubo_mesh_cube(), "the cube is still the hand-built cube");

    /* every shape against its brute-force picture */
    const size_t need = mind_cubo_avatar_work_size();
    enum { NCANARY = 64 };
    uint8_t *work = mesh_alloc(need + NCANARY);
    memset(work + need, 0xA5, NCANARY);
    static avatar_ref_t ref;
    static uint16_t cells[AB * AB];
    static avatar_pose_t poses[24];
    int total_poses = 0;
    long all_depth_n = 0;
    double worst_aa = 0, sum_aa = 0;
    long n_aa = 0;
    for (int s = 0; s < MIND_CUBO_AVATAR_COUNT; s++) {
        CHECK(mind_cubo_set_avatar(NULL, s, work, need) && mind_cubo_avatar_drawn() == s && mc_body_aligned(), "shape %d is set, its work memory aligned", s);
        const mind_cubo_mesh_t *mesh = mind_cubo_avatar_mesh(s);
        const bool hides = mind_cubo_avatar_self_hiding(s);
        const int np = avatar_poses(s, poses);
        long inside_bad = 0, depth_bad = 0, depth_n = 0, fringe_bad = 0, overlap = 0, aa_bad = 0, edge_px = 0;
        for (int p = 0; p < np; p++, total_poses++) {
            avatar_reference(mesh, poses[p].m, poses[p].sy, &ref);
            avatar_cells(poses[p].m, poses[p].sy, cells);
            for (int y = 1; y < AB - 1; y++)
                for (int x = 1; x < AB - 1; x++) {
                    const int at = y * AB + x;
                    const uint16_t c = cells[at];
                    const int cov = (c >> 8) & 127;
                    const bool in = (c & 0x8000) != 0;
                    if (ref.n[at] >= 2 && !ref.ambiguous[at]) overlap++;
                    if (!ref.ambiguous[at] && in != (ref.n[at] >= 1)) inside_bad++;
                    /* the nearest surface shows, where the two are clearly apart (0.25 box units) */
                    if (hides && ref.n[at] >= 2 && !ref.ambiguous[at] && ref.z1[at] - ref.z2[at] > 0.25f) {
                        depth_n++;
                        if (fabsf((float)(c & 255) - ref.k1[at]) > 2.5f) depth_bad++;
                    }
                    /* no dark seam inside: a pixel whose 3 x 3 is all body is whole */
                    bool all = true;
                    for (int j = -1; j <= 1 && all; j++)
                        for (int i = -1; i <= 1 && all; i++) all = ref.ss[at + j * AB + i] == AB_SS * AB_SS;
                    if (all && (!in || cov != 127)) fringe_bad++;
                    /* the outline's antialiasing, against the samples (where either is partial) */
                    const double want = ref.ss[at] / (double)(AB_SS * AB_SS), got = (in || cov) ? cov / 127.0 : 0;
                    if ((ref.ss[at] > 0 && ref.ss[at] < AB_SS * AB_SS) || (cov > 0 && cov < 127)) {
                        const double d = fabs(got - want);
                        edge_px++;
                        sum_aa += d; n_aa++;
                        if (d > worst_aa) worst_aa = d;
                        if (d > 0.4) aa_bad++;
                    }
                }
        }
        CHECK(inside_bad == 0, "shape %d: the cells cover what the triangles cover (%ld pixels differ)", s, inside_bad);
        /* drawn without depth, a shape covers itself at most at a fold of its rim, a pixel or two a
         * pose (malvavisco's rounded rim seen edge-on: the later triangle shows, both edge-on) */
        CHECK(hides || overlap <= 3L * np, "shape %d is drawn without depth: it covers itself only at its rim's folds (%ld pixels in %d poses)", s, overlap, np);
        CHECK(!hides || depth_bad * 1000 <= depth_n,
              "shape %d: the nearest surface shows where it covers itself (%ld of %ld pixels wrong)", s, depth_bad, depth_n);
        CHECK(fringe_bad == 0, "shape %d: no seam inside the body (%ld pixels dimmed)", s, fringe_bad);
        /* the outline's distance antialiasing against the area: off by more than 0.4 only at the
         * silhouette's folds and sharp tips (a pixel or so a pose; never the cube) */
        CHECK(aa_bad * 100 <= edge_px && (s != 0 || aa_bad == 0),
              "shape %d: the outline's coverage within 0.4 of the area but at folds (%ld of %ld pixels beyond)", s, aa_bad, edge_px);
        if (hides) { all_depth_n += depth_n; }
        if (getenv("AV_STATS")) printf("   shape %2d: overlap %ld, depth %ld/%ld, aa>0.4 %ld/%ld\n", s, overlap, depth_bad, depth_n, aa_bad, edge_px);
    }
    CHECK(all_depth_n > 1000, "the self-hiding shapes cover themselves at these poses (%ld pixels checked for depth)", all_depth_n);
    CHECK(n_aa > 0 && sum_aa / n_aa < 0.06, "the outlines' coverage against a 4 x 4 sampling: mean error %.3f, worst %.3f, %ld pixels, %d poses",
          sum_aa / (n_aa ? n_aa : 1), worst_aa, n_aa, total_poses);
    printf("   avatars: 14 shapes, %d poses: outline coverage vs 4x4 samples, mean %.3f, worst %.3f (%ld px)\n",
           total_poses, sum_aa / (n_aa ? n_aa : 1), worst_aa, n_aa);

    /* the depth path draws a body that never covers itself exactly as the convex one */
    {
        const mind_cubo_mesh_t *mesh = mind_cubo_avatar_mesh(2);
        float rest[3][3];
        mc_avatar_rest(2, rest);
        static uint16_t flat[AB * AB];
        CHECK(mc_body_set_mesh(mesh, false, work, need), "cojín without depth");
        avatar_cells(rest, 1, flat);
        CHECK(mc_body_set_mesh(mesh, true, work, need), "cojín with depth");
        avatar_cells(rest, 1, cells);
        int ndiff = 0;
        for (int i = 0; i < AB * AB; i++)
            if (flat[i] != cells[i]) {
                ndiff++;
            }
        CHECK(ndiff == 0, "cojín at rest: the same cells with and without depth (%d differ)", ndiff);
        /* a third task's row (cells of its own, no depth): drawn the convex way, and counted */
        static uint16_t own[MC_BODY_ROWS];
        const uint32_t spare = mc_body_spare_rows();
        int lo, hi, same = 1;
        mc_body_row(202, own, 0, MC_BODY_ROWS, &lo, &hi);
        for (int x = lo; x <= hi; x++) same &= own[x] == flat[202 * AB + x];
        CHECK(mc_body_spare_rows() == spare + 1 && same && lo <= hi, "a third task's row is the convex row, counted (%u)", mc_body_spare_rows());
    }

    /* the swap: any order, the same work memory, nothing written past it; a short one refused */
    int swaps_bad = 0;
    mind_cubo_scene_t sc;
    mind_cubo_scene_rest(&sc, MIND_CUBO_IDLE);
    mind_cubo_glyph_t gl;
    mind_cubo_glyph_set(&gl, MESH_GLYPH);
    uint16_t *buf = mesh_alloc(MB_PX * 2);
    for (int i = 0; i < 40; i++) {
        const int s = (i * 5 + 3) % MIND_CUBO_AVATAR_COUNT;
        swaps_bad += !mind_cubo_set_avatar(NULL, s, work, need);
        mc_avatar_rest(s, sc.orient);
        mind_cubo_target_t t = {buf, MB, MB, MB, MIND_CUBO_RGB565};
        swaps_bad += mind_cubo_render(&sc, &gl, &t, MB, MB / 2, MB / 2) == 0;
    }
    bool canary = true;
    for (int i = 0; i < NCANARY; i++) canary &= work[need + i] == 0xA5;
    CHECK(swaps_bad == 0 && canary, "40 swaps in one work memory, each drawn (%d wrong), nothing past it", swaps_bad);
    {
        static mind_cubo_anim_t an;
        mind_cubo_anim_init(&an, MIND_CUBO_IDLE, 1);
        CHECK(mind_cubo_set_avatar(&an, 7, work, need) && mind_cubo_avatar_agrees(&an), "konpeito set for both");
        const int before = mind_cubo_avatar_drawn();
        CHECK(!mind_cubo_set_avatar(&an, 6, work, mc_body_work_size(mind_cubo_avatar_mesh(6), true) - 1) && mc_body_colours() != NULL
                  && mind_cubo_avatar_drawn() == before && an.avatar == 7 && mind_cubo_avatar_agrees(&an),
              "a work memory one byte short is refused: nothing changes, the motion's shape neither");
        CHECK(mind_cubo_set_avatar(&an, 99, work, need) && mind_cubo_avatar_drawn() == 0 && an.avatar == 0 && mc_body_colours() != NULL,
              "an unknown shape draws the cube, a success");
        CHECK(mind_cubo_set_avatar(&an, -1, NULL, 0) && mc_body_colours() == NULL && mind_cubo_avatar_agrees(&an),
              "an unknown shape with no work memory: the flat cube");
        CHECK(!mind_cubo_set_avatar(&an, 1, NULL, 0) && mind_cubo_avatar_agrees(&an), "any other shape needs its work memory");
        mind_cubo_set_avatar(&an, 6, work, need);
        mind_cubo_anim_init(&an, MIND_CUBO_IDLE, 1);
        CHECK(!mind_cubo_avatar_agrees(&an), "re-initialised, the motion is the cube's again: the check sees it");
        mind_cubo_set_avatar(&an, 6, work, need);
        mind_cubo_set_mesh(mind_cubo_avatar_baked_mesh(6), work, need);
        CHECK(mind_cubo_avatar_drawn() == MIND_CUBO_AVATAR_CUSTOM && !mind_cubo_avatar_agrees(&an),
              "set_mesh with a cloud draws a custom mesh with the cube's face, and says so");
        mind_cubo_set_mesh(mind_cubo_avatar_baked_mesh(0), work, need);
        CHECK(mind_cubo_avatar_drawn() == 0, "set_mesh with the baked cube is the cube");
        mind_cubo_set_avatar(&an, 0, NULL, 0);
    }
    {
        /* an odd band list (a few of the cube's triangles, open edges) keeps the depth arrays aligned */
        static uint16_t adj[3 * 300];
        memset(adj, 0xFF, sizeof adj);
        int odd = 0;
        for (int n = 1; n <= 40 && !odd; n++) {
            mind_cubo_mesh_t piece = *mind_cubo_mesh_cube();
            piece.ntris = n;
            piece.adj = adj;
            const size_t bytes = mc_body_work_size(&piece, true);
            CHECK(bytes <= need && mc_body_set_mesh(&piece, true, work, need), "part of the cube, %d triangles, with depth", n);
            if (mc_body_band_cap() % 2) { odd = n; CHECK(mc_body_aligned(), "an odd band list (%d) keeps the work memory aligned", mc_body_band_cap()); }
        }
        CHECK(odd > 0, "an odd band list was found (%d triangles)", odd);
        mind_cubo_set_avatar(NULL, 0, NULL, 0);
    }
    CHECK(need == 177364, "the level 3 work memory is the header's 177,364 bytes (%zu)", need);
    CHECK(mind_cubo_avatar_work_size_bare() == 122716, "the level 3 bare work memory is the header's 122,716 bytes (%zu)",
          mind_cubo_avatar_work_size_bare());
    for (int s = 0; s < MIND_CUBO_AVATAR_COUNT; s++) {
        CHECK(mind_cubo_set_avatar(NULL, s, work, mind_cubo_avatar_work_size_bare()), "shape %d set with the bare work memory", s);
        const bool room = mc_body_dressed_work_size(mind_cubo_avatar_mesh(s)) <= mind_cubo_avatar_work_size_bare();
        CHECK(mc_body_can_dress() == room, "shape %d: the bare work memory has room for the body accessories only if it fits them", s);
    }
    printf("   avatars: work memory %zu bytes dressed, %zu bare (level %d)\n", need, mind_cubo_avatar_work_size_bare(), MC_AVATAR_LEVEL_SHOWN);
    free(buf);
    free(work);
    if (was_on) {
        size_t n = mind_cubo_mesh_work_size(mind_cubo_mesh_cube());
        mind_cubo_set_mesh(mind_cubo_mesh_cube(), malloc(n), n);
    } else {
        mind_cubo_set_mesh(NULL, NULL, 0);
    }
}

/* The avatar's motion: the palette, the accent, a shape set mid-turn, cojín's rolls landing on its own
 * rest poses, the spinners' turns landing where they started. */
static void test_avatar_anim(void)
{
    static mind_cubo_anim_t a;
    mind_cubo_anim_init(&a, MIND_CUBO_IDLE, 3);
    float c[3];
    mind_cubo_state_rgb(MIND_CUBO_IDLE, c);
    CHECK(!memcmp(c, a.colour, sizeof c), "the default palette is the cube's pastels");
    mind_cubo_anim_accent(&a, c);
    CHECK(c[0] == 0xb1 && c[1] == 0x9c && c[2] == 0xd9, "the idle accent is the default palette's");
    const uint32_t body[6] = {0x102030, 0x405060, 0x708090, 0xa0b0c0, 0xd0e0f0, 0x010203};
    const uint32_t accent[6] = {0x111111, 0x222222, 0x333333, 0x444444, 0x555555, 0x666666};
    mind_cubo_anim_set_palette(&a, body, accent);
    CHECK(a.colour[0] == 0x10 && a.colour[1] == 0x20 && a.colour[2] == 0x30, "a new palette shows at once");
    mind_cubo_anim_set_state(&a, MIND_CUBO_LISTENING);
    float mid[3] = {0, 0, 0}, mid_acc[3] = {0, 0, 0};
    for (int f = 0; f < 200; f++) {
        mind_cubo_anim_tick(&a, 16);
        if (a.turning && mid[0] == 0) {
            const float p = (a.clock - a.turn_start) / a.turn_ms;
            if (p > 0.45f) { memcpy(mid, a.scene.colour, sizeof mid); mind_cubo_anim_accent(&a, mid_acc); }
        }
    }
    CHECK(a.colour[0] == 0x40 && a.colour[1] == 0x50 && a.colour[2] == 0x60, "the state turn goes to the palette's colour");
    CHECK(mid_acc[0] > 0x11 && mid_acc[0] < 0x22 && mid[0] > 0x10 && mid[0] < 0x40, "the accent crossfades with the body (%f, %f)", mid_acc[0], mid[0]);
    mind_cubo_anim_accent(&a, c);
    CHECK(c[0] == 0x22, "landed, the accent is the state's");
    mind_cubo_anim_set_palette(&a, NULL, NULL);
    mind_cubo_state_rgb(MIND_CUBO_LISTENING, c);
    CHECK(!memcmp(c, a.colour, sizeof c), "NULL puts the default palette back");

    /* a shape set mid-turn: the turn's colour and face, the new rest pose, no turn */
    mind_cubo_anim_init(&a, MIND_CUBO_IDLE, 5);
    mind_cubo_anim_set_state(&a, MIND_CUBO_THINKING);
    for (int f = 0; f < 6; f++) mind_cubo_anim_tick(&a, 16);
    CHECK(a.turning, "turning");
    mc_anim_set_avatar(&a, 6);
    float rest[3][3];
    mc_avatar_rest(6, rest);
    mind_cubo_state_rgb(MIND_CUBO_THINKING, c);
    CHECK(!a.turning && a.avatar == 6 && !memcmp(a.base, rest, sizeof rest) && !memcmp(a.colour, c, sizeof c),
          "set mid-turn: the turn stops where it went, at the cloud's rest pose");
    mc_anim_set_avatar(&a, 42);
    mind_cubo_rest_matrix(rest);
    CHECK(a.avatar == 0 && !memcmp(a.base, rest, sizeof rest), "an unknown shape is the cube");

    /* each shape through a run of states and faces: lands exactly at rest (a spinner) or on a rest
     * pose of its own (cojín); a spin is >= SPIN_TURN_MIN_MS; a hop has no turn and keeps the colour
     * (leaving speaking, the face goes first: a hop on a state step) */
    static const struct { mind_cubo_state_t st; const char *g; } STEPS[] = {
        {MIND_CUBO_LISTENING, NULL}, {MIND_CUBO_LISTENING, "\xE1\xB5\x94\xE1\x97\x9C\xE1\xB5\x94"}, {MIND_CUBO_THINKING, NULL},
        {MIND_CUBO_SPEAKING, NULL}, {MIND_CUBO_IDLE, NULL}, {MIND_CUBO_ERROR, NULL}, {MIND_CUBO_IDLE, NULL}};
    int bad = 0, spins = 0, hops = 0;
    for (int s = 0; s < MIND_CUBO_AVATAR_COUNT; s++) {
        mind_cubo_anim_init(&a, MIND_CUBO_IDLE, 100 + (uint32_t)s);
        mc_anim_set_avatar(&a, s);
        const mc_avatar_shape_t *sh = mc_avatar_shape(s);
        mc_avatar_rest(s, rest);
        for (size_t k = 0; k < sizeof STEPS / sizeof STEPS[0]; k++) {
            if (STEPS[k].g) { snprintf(a.target_glyph, sizeof a.target_glyph, "%s", STEPS[k].g); a.target_state = STEPS[k].st; }
            else mind_cubo_anim_set_state(&a, STEPS[k].st);
            bool saw = false;
            for (int f = 0; f < 400; f++) {
                mind_cubo_anim_tick(&a, 16);
                if (a.turning && !saw) {
                    saw = true;
                    if (!sh->rolls && a.turn_angle != 0) { spins++; bad += a.turn_ms < MF_SPIN_TURN_MIN_MS; }
                    if (!sh->rolls && a.turn_angle == 0) { hops++; bad += a.turn_from_state != a.roll_state; } /* a face's own */
                }
            }
            if (sh->rolls) {
                float rt[3][3], q[3][3];
                for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) rt[i][j] = rest[j][i];
                mind_cubo_mat_mul(rt, a.base, q);
                for (int i = 0; i < 9; i++) bad += !NEAR(fabsf(q[i / 3][i % 3]) * (1 - fabsf(q[i / 3][i % 3])), 0, 1e-6);
            } else {
                bad += memcmp(a.base, rest, sizeof rest) != 0;
                bad += memcmp(a.scene.orient, rest, sizeof rest) != 0; /* at rest after the turn */
            }
            bad += a.turning;
        }
    }
    CHECK(bad == 0 && spins >= 12 * 5 && hops >= 24, "every shape lands at rest (or on a rest pose of its own): %d wrong, %d spins, %d hops", bad, spins, hops);
    /* 11316 with the avatars; the face accessories add 228: their springs, the scene's dress and the
     * shapes' brow flag; the body accessories 116: the dress's six colours, the ride and the track; their
     * secondary motion 88: the sway's springs, anchors and their dts, the lag a landed turn left the hat,
     * and the dress's sway and hat stretch */
    CHECK(sizeof(mind_cubo_anim_t) <= 11748, "the motion's state is no bigger than with the body accessories' motion (%zu bytes)", sizeof(mind_cubo_anim_t));
}

/* A feature pixel on idle's pastel: some blue (not the black around) and darker than the body (sum
 * 539; the features, OKLab 0.18 darker at 0.92 opacity, sum about 405). */
#define AVATAR_FEATURE_PX(p) ((p)[2] > 60 && (p)[0] + (p)[1] + (p)[2] < 450)

/* The eyes of a frame (RGB888, MB x MB): the two largest connected sets of feature pixels, side by
 * side; their centres. */
static bool avatar_eyes(const uint8_t *rgb, float c[2][2])
{
    static int label[MB_PX], stack[MB_PX];
    memset(label, 0, sizeof label);
    int best[2] = {0, 0}, bestl[2] = {0, 0}, nl = 0;
    static double sx[4096], sy[4096];
    static int cnt[4096];
    for (int i = 0; i < (int)MB_PX && nl < 4095; i++) {
        const uint8_t *p = rgb + 3 * (size_t)i;
        const bool dark = AVATAR_FEATURE_PX(p); /* the features on the pastel, not the black around */
        if (!dark || label[i]) continue;
        nl++;
        sx[nl] = sy[nl] = 0; cnt[nl] = 0;
        int top = 0;
        stack[top++] = i; label[i] = nl;
        while (top) {
            const int q = stack[--top], x = q % MB, y = q / MB;
            sx[nl] += x; sy[nl] += y; cnt[nl]++;
            const int nb[4] = {x > 0 ? q - 1 : -1, x < MB - 1 ? q + 1 : -1, y > 0 ? q - MB : -1, y < MB - 1 ? q + MB : -1};
            for (int k = 0; k < 4; k++) {
                const int r = nb[k];
                if (r < 0 || label[r]) continue;
                const uint8_t *pr = rgb + 3 * (size_t)r;
                if (AVATAR_FEATURE_PX(pr)) { label[r] = nl; stack[top++] = r; }
            }
        }
        if (cnt[nl] > best[0]) { best[1] = best[0]; bestl[1] = bestl[0]; best[0] = cnt[nl]; bestl[0] = nl; }
        else if (cnt[nl] > best[1]) { best[1] = cnt[nl]; bestl[1] = nl; }
    }
    if (!bestl[1]) return false;
    for (int e = 0; e < 2; e++) { c[e][0] = (float)(sx[bestl[e]] / cnt[bestl[e]]); c[e][1] = (float)(sy[bestl[e]] / cnt[bestl[e]]); }
    if (c[0][0] > c[1][0]) { float t[2] = {c[0][0], c[0][1]}; c[0][0] = c[1][0]; c[0][1] = c[1][1]; c[1][0] = t[0]; c[1][1] = t[1]; }
    return true;
}

/* The face layout: on each shape at rest the eyes sit as its row says, against the cube's: their
 * spacing times its scale, their height times its scale plus its drop, all of it at the shape's framing
 * (the face plane faces the viewer at rest, so only the perspective's fraction of a pixel is left). */
static void test_avatar_face(void)
{
    const bool was_on = mc_body_colours() != NULL;
    const size_t need = mind_cubo_avatar_work_size();
    void *work = mesh_alloc(need);
    uint8_t *rgb = mesh_alloc(MB_PX * 3);
    mind_cubo_glyph_t gl;
    mind_cubo_glyph_set(&gl, "\xE2\x80\xA2\xE1\xB4\x97\xE2\x80\xA2"); /* •ᴗ•: two round eyes */
    float cube[2][2] = {{0, 0}, {0, 0}};
    int bad = 0;
    double worst = 0;
    const float k = MB / 100.0f;
    for (int s = 0; s < MIND_CUBO_AVATAR_COUNT; s++) {
        mind_cubo_set_avatar(NULL, s, work, need);
        mind_cubo_scene_t sc;
        mind_cubo_scene_rest(&sc, MIND_CUBO_IDLE);
        mc_avatar_rest(s, sc.orient);
        mesh_render(&sc, &gl, rgb, MIND_CUBO_RGB888);
        float e[2][2];
        if (!avatar_eyes(rgb, e)) { bad++; continue; }
        if (s == 0) { memcpy(cube, e, sizeof e); continue; }
        const mc_avatar_shape_t *sh = mc_avatar_shape(s);
        const float c = MB / 2.0f;
        float zoom, drop;
        mc_avatar_view(-1, -1, &zoom, &drop); /* the shape's framing: all of it at its zoom about the centre */
        const float want_gap = (cube[1][0] - cube[0][0]) * sh->face_s * zoom;
        const float want_y = c + (((cube[0][1] + cube[1][1]) / 2 - c) * sh->face_s + sh->face_y * k) * zoom + drop * k;
        const double dg = fabs((e[1][0] - e[0][0]) - want_gap), dy = fabs((e[0][1] + e[1][1]) / 2 - want_y);
        if (dg > worst) worst = dg;
        if (dy > worst) worst = dy;
        bad += dg > 1.0 || dy > 1.0;
    }
    CHECK(bad == 0, "each shape's eyes where its face layout puts them (%d wrong, worst %.2f px)", bad, worst);
    printf("   avatars: the eyes within %.2f px of each face layout\n", worst);
    free(rgb);
    free(work);
    if (was_on) {
        size_t n = mind_cubo_mesh_work_size(mind_cubo_mesh_cube());
        mind_cubo_set_mesh(mind_cubo_mesh_cube(), malloc(n), n);
    } else {
        mind_cubo_set_mesh(NULL, NULL, 0);
    }
}

/* A deep frame's rows find whether the body goes on beyond each silhouette edge, the first that draws
 * it (mc_mesh.c, edge_beyond): two threads drawing the rows of a self-hiding body, and of a dressed
 * one, by blocks from one counter, draw what one thread draws. */
static void test_edges_in_rows(void)
{
    const int W = 404, H = 404, box = 404;
    uint16_t *a = calloc((size_t)W * H, 2), *b = malloc((size_t)W * H * 2);
    static const int BLOCKS[] = {1, 3, 8, 64}, SHAPES[] = {6, 3, 7, 11}; /* nube, malvavisco, konpeito, prismahex */
    static mind_cubo_glyph_t g;
    const bool was_on = mc_body_colours() != NULL;
    const size_t need = mind_cubo_avatar_work_size();
    void *work = mesh_alloc(need);
    int bad = 0, frames = 0, deep = 0;
    CHECK(mind_cubo_glyph_set(&g, ALL[0]), "a glyph");
    for (int k = 0; k < 4; k++) {
        CHECK(mind_cubo_set_avatar(NULL, SHAPES[k], work, need), "shape %d", SHAPES[k]);
        for (int v = 0; v < 10; v++) {
            mind_cubo_scene_t s;
            mind_cubo_scene_rest(&s, MIND_CUBO_IDLE);
            const mind_cubo_pose_t p = {(float)v * 3 - 13, (float)v * 5 - 21, (float)(v % 3) - 1, 1, v & 1 ? 1.0f : -1.0f, 0.5f,
                                        (float)(v % 3) * 0.45f, (float)v / 5 - 1, 1};
            mind_cubo_scene_pose(&s, &p);
            const bool dressed = (v & 1) || !mind_cubo_avatar_self_hiding(SHAPES[k]);
            if (dressed) {
                s.dress.head = (uint8_t)(mind_cubo_accessory_index(v % 4 < 2 ? "copa" : "gorro") + 1);
                s.dress.neck = (uint8_t)(mind_cubo_accessory_index(v % 3 ? "bufanda" : "pajarita") + 1);
                for (int r = 0; r < 3; r++)
                    for (int c = 0; c < 3; c++) { s.dress.head_rgb[r][c] = 60.0f + 60 * r; s.dress.neck_rgb[r][c] = 200.0f - 50 * r; }
            }
            mind_cubo_target_t tb = {b, W, H, W, MIND_CUBO_RGB565};
            memset(b, 0x55, (size_t)W * H * 2);
            mind_cubo_invalidate();
            mind_cubo_render(&s, &g, &tb, box, W / 2, H / 2);
            deep += dressed ? mc_body_dressed() : 1;
            mind_cubo_invalidate();
            rows_job.t = (mind_cubo_target_t){a, W, H, W, MIND_CUBO_RGB565};
            rows_job.block = BLOCKS[(v + k) % 4];
            __atomic_store_n(&rows_job.next, 0, __ATOMIC_RELAXED);
            CHECK(mind_cubo_prepare(&s, &g, &rows_job.t, box, W / 2, H / 2), "shape %d, pose %d: prepare draws", SHAPES[k], v);
            pthread_t th;
            CHECK(!pthread_create(&th, NULL, rows_thread, NULL), "thread");
            rows_thread(NULL);
            pthread_join(th, NULL);
            if (memcmp(a, b, (size_t)W * H * 2)) bad++;
            frames++;
        }
    }
    CHECK(frames == 40 && deep == frames, "every frame keeps a depth per pixel: self-hiding or dressed (%d of %d)", deep, frames);
    CHECK(bad == 0, "a deep body's rows by two threads = serial (%d of %d frames differ)", bad, frames);
    if (was_on) {
        size_t n = mind_cubo_mesh_work_size(mind_cubo_mesh_cube());
        mind_cubo_set_mesh(mind_cubo_mesh_cube(), malloc(n), n);
    } else {
        mind_cubo_set_mesh(NULL, NULL, 0);
    }
    free(work); free(a); free(b);
}

/* The preparation with a helper (mind_cubo_set_helper): the face prepared by another thread while the
 * caller prepares the body, or before it, draws the frame the caller alone draws. */
static struct { mind_cubo_job_t fn; void *arg; pthread_t th; bool thread; int runs, waits; } helper_job;
static void *helper_main(void *arg)
{
    (void)arg;
    helper_job.fn(helper_job.arg);
    return NULL;
}
static void helper_run(mind_cubo_job_t fn, void *arg)
{
    helper_job.runs++;
    helper_job.fn = fn; helper_job.arg = arg;
    if (!helper_job.thread) fn(arg); /* at once: the face before the body */
    else if (pthread_create(&helper_job.th, NULL, helper_main, NULL)) helper_job.thread = false, fn(arg);
}
static void helper_wait(void)
{
    helper_job.waits++;
    if (helper_job.thread) pthread_join(helper_job.th, NULL);
}
static void test_prepare_helper(void)
{
    const int W = 404, H = 404, box = 404;
    uint16_t *a = calloc((size_t)W * H, 2), *b = malloc((size_t)W * H * 2);
    static const int SHAPES[] = {-1, 0, 3, 6}; /* the cube without a mesh, cubo, malvavisco, nube */
    static const char *const EYES[] = {"gafasdesol", "gafas", "monoculo"}, *const FACE[] = {"manillar", "morsa", "bigotito"};
    static mind_cubo_glyph_t g;
    const bool was_on = mc_body_colours() != NULL;
    const size_t need = mind_cubo_avatar_work_size();
    void *work = mesh_alloc(need);
    int bad = 0, frames = 0;
    for (int k = 0; k < 4; k++) {
        if (SHAPES[k] < 0) mind_cubo_set_mesh(NULL, NULL, 0);
        else CHECK(mind_cubo_set_avatar(NULL, SHAPES[k], work, need), "shape %d", SHAPES[k]);
        for (int v = 0; v < 9; v++) {
            CHECK(mind_cubo_glyph_set(&g, ALL[v % 5]), "a glyph");
            mind_cubo_scene_t s;
            mind_cubo_scene_rest(&s, MIND_CUBO_IDLE);
            const mind_cubo_pose_t p = {(float)v * 4 - 15, (float)v * 6 - 22, (float)(v % 3) - 1, 1, v & 1 ? 1.0f : -1.0f, 0.5f,
                                        (float)(v % 3) * 0.45f, (float)v / 5 - 1, 1};
            mind_cubo_scene_pose(&s, &p);
            if (v % 3) {
                s.dress.eyes = (uint8_t)(mind_cubo_accessory_index(EYES[v % 3]) + 1);
                s.dress.face = (uint8_t)(mind_cubo_accessory_index(FACE[(v / 3) % 3]) + 1);
            }
            if (SHAPES[k] >= 0 && (v & 1)) {
                s.dress.head = (uint8_t)(mind_cubo_accessory_index("copa") + 1);
                s.dress.neck = (uint8_t)(mind_cubo_accessory_index("bufanda") + 1);
                for (int r = 0; r < 3; r++)
                    for (int c = 0; c < 3; c++) { s.dress.head_rgb[r][c] = 60.0f + 60 * r; s.dress.neck_rgb[r][c] = 200.0f - 50 * r; }
            }
            mind_cubo_target_t ta = {a, W, H, W, MIND_CUBO_RGB565}, tb = {b, W, H, W, MIND_CUBO_RGB565};
            mind_cubo_set_helper(NULL, NULL);
            memset(b, 0x55, (size_t)W * H * 2);
            mind_cubo_invalidate();
            mind_cubo_render(&s, &g, &tb, box, W / 2, H / 2);
            for (int way = 0; way < 2; way++) {
                helper_job.thread = way == 1;
                mind_cubo_set_helper(helper_run, helper_wait);
                memset(a, 0xAA, (size_t)W * H * 2);
                mind_cubo_invalidate();
                mind_cubo_render(&s, &g, &ta, box, W / 2, H / 2);
                if (memcmp(a, b, (size_t)W * H * 2)) bad++;
                frames++;
            }
        }
    }
    mind_cubo_set_helper(helper_run, NULL); /* half a helper is none */
    const int runs = helper_job.runs;
    mind_cubo_scene_t s;
    mind_cubo_scene_rest(&s, MIND_CUBO_IDLE);
    mind_cubo_target_t ta = {a, W, H, W, MIND_CUBO_RGB565};
    mind_cubo_invalidate();
    mind_cubo_render(&s, &g, &ta, box, W / 2, H / 2);
    CHECK(helper_job.runs == runs, "a helper without its wait is not used");
    mind_cubo_set_helper(NULL, NULL);
    CHECK(frames == 72 && helper_job.runs == frames && helper_job.waits == frames, "the helper runs once per frame and is waited for (%d runs, %d waits, %d frames)",
          helper_job.runs, helper_job.waits, frames);
    CHECK(bad == 0, "the face prepared by a helper = by the caller (%d of %d frames differ)", bad, frames);
    if (was_on) {
        size_t n = mind_cubo_mesh_work_size(mind_cubo_mesh_cube());
        mind_cubo_set_mesh(mind_cubo_mesh_cube(), malloc(n), n);
    } else {
        mind_cubo_set_mesh(NULL, NULL, 0);
    }
    free(work); free(a); free(b);
}

/* The mean of two pixels, a channel at a time, rounded down (RGB565 as the machine reads it, or 4 bytes). */
static uint32_t px_mean(mind_cubo_format_t f, uint32_t a, uint32_t b)
{
    if (f == MIND_CUBO_RGB565) {
        const uint32_t r = ((a >> 11) + (b >> 11)) >> 1, g = (((a >> 5) & 63) + ((b >> 5) & 63)) >> 1, bl = ((a & 31) + (b & 31)) >> 1;
        return (r << 11) | (g << 5) | bl;
    }
    uint32_t v = 0;
    for (int c = 0; c < 32; c += 8) v |= ((((a >> c) & 255) + ((b >> c) & 255)) >> 1) << c;
    return v;
}
static uint32_t px_get(mind_cubo_format_t f, const uint8_t *buf, size_t i)
{
    if (f == MIND_CUBO_RGB565) { uint16_t v; memcpy(&v, buf + 2 * i, 2); return v; }
    uint32_t v;
    memcpy(&v, buf + 4 * i, 4);
    return v;
}
static void px_put(mind_cubo_format_t f, uint8_t *buf, size_t i, uint32_t v)
{
    if (f == MIND_CUBO_RGB565) { const uint16_t w = (uint16_t)v; memcpy(buf + 2 * i, &w, 2); }
    else memcpy(buf + 4 * i, &v, 4);
}

/* A draft as the docs describe it, made apart (RGB565 or XRGB8888): the scene drawn at half the box's
 * size at the box's top left corner (into `small`), then each of its pixels as two by two in `out`:
 * itself, its mean with the next one, its mean with the one below, and the mean of the four, with
 * black beyond the half-size frame. Forgets what the engine knows of every buffer. */
static void draft_ref(const mind_cubo_scene_t *sc, const mind_cubo_glyph_t *face, mind_cubo_format_t f, uint8_t *small, uint8_t *out,
                      int w, int h, int box)
{
    const int left = w / 2 - box / 2, top = h / 2 - box / 2, half = box / 2;
    const size_t bytes = f == MIND_CUBO_RGB565 ? 2 : 4;
    const uint32_t black = f == MIND_CUBO_XRGB8888 ? 0xFF000000u : 0;
    const mind_cubo_target_t t = {small, w, h, w, f};
    memset(small, 0, (size_t)w * (size_t)h * bytes);
    memset(out, 0, (size_t)w * (size_t)h * bytes);
    mind_cubo_invalidate();
    mind_cubo_render(sc, face, &t, half, left + half / 2, top + half / 2);
    mind_cubo_invalidate();
#define SMALL(i, j) ((i) < half && (j) < half ? px_get(f, small, (size_t)(top + (j)) * (size_t)w + (size_t)(left + (i))) : black)
    for (int j = 0; j < half; j++)
        for (int i = 0; i < half; i++) {
            const uint32_t p = SMALL(i, j), q = SMALL(i + 1, j), r = SMALL(i, j + 1), u = SMALL(i + 1, j + 1);
            const uint32_t pq = px_mean(f, p, q), ru = px_mean(f, r, u);
            const size_t at = (size_t)(top + 2 * j) * (size_t)w + (size_t)(left + 2 * i);
            px_put(f, out, at, p); px_put(f, out, at + 1, pq);
            px_put(f, out, at + (size_t)w, px_mean(f, p, r)); px_put(f, out, at + (size_t)w + 1, px_mean(f, pq, ru));
        }
#undef SMALL
}

static uint64_t frame_hash(const uint16_t *p, size_t n)
{
    uint64_t h = 1469598103934665603ull;
    for (size_t i = 0; i < n; i++) { h ^= p[i]; h *= 1099511628211ull; }
    return h;
}

static uint64_t bytes_hash(const uint8_t *p, size_t n)
{
    uint64_t h = 1469598103934665603ull;
    for (size_t i = 0; i < n; i++) { h ^= p[i]; h *= 1099511628211ull; }
    return h;
}

/* Only the rows where the face changed are drawn again (mind_cubo_frame_rows), over the body the buffer
 * holds; the frame is the whole redraw's, and mind_cubo_frames_differ boxes what changed. */
static void test_changed_rows(void)
{
    enum { W = 404, H = 404, box = 404, STEPS = 15 };
    const size_t px = (size_t)W * H;
    uint16_t *buf[2] = {calloc(px, 2), calloc(px, 2)}, *ref = malloc(px * 2);
    static const int SHAPES[] = {-1, 0, 3, 6}; /* the cube without a mesh, cubo, malvavisco, nube */
    static const char *const OUTFIT[4][4] = {{0}, {"gafasdesol", "manillar"}, {"monoculo", "bigotito"}, {"gafas", "morsa", "copa", "bufanda"}};
    static mind_cubo_glyph_t g[2];
    const bool was_on = mc_body_colours() != NULL;
    const size_t need = mind_cubo_avatar_work_size();
    void *work = mesh_alloc(need);
    int bad = 0, frames = 0, wide = 0, narrow = 0, outside = 0, unknown = 0, whole_wrong = 0, held_wrong = 0, stretch_bad = 0, stretches = 0;
    for (int k = 0; k < 4; k++) {
        if (SHAPES[k] < 0) mind_cubo_set_mesh(NULL, NULL, 0);
        else CHECK(mind_cubo_set_avatar(NULL, SHAPES[k], work, need), "shape %d", SHAPES[k]);
        for (int o = 0; o < 4; o++) {
            CHECK(mind_cubo_glyph_set(&g[0], ALL[(k + o) % 5]) && mind_cubo_glyph_set(&g[1], ALL[(k + o + 2) % 5]), "two glyphs");
            mind_cubo_scene_t s[STEPS];
            const mind_cubo_glyph_t *gl[STEPS];
            mind_cubo_scene_rest(&s[0], MIND_CUBO_IDLE);
            const mind_cubo_pose_t p = {(float)o * 5 - 9, (float)k * 7 - 12, (float)(o % 3) - 1, 1, 1, 0.5f, 0.4f, 0.2f, 1};
            mind_cubo_scene_pose(&s[0], &p);
            for (int i = 0; i < 4 && OUTFIT[o][i]; i++) {
                const int index = mind_cubo_accessory_index(OUTFIT[o][i]);
                const mind_cubo_slot_t slot = mind_cubo_accessory_slot(index);
                if (slot == MIND_CUBO_SLOT_EYES) s[0].dress.eyes = (uint8_t)(index + 1);
                else if (slot == MIND_CUBO_SLOT_FACE) s[0].dress.face = (uint8_t)(index + 1);
                else if (SHAPES[k] >= 0 && slot == MIND_CUBO_SLOT_HEAD) s[0].dress.head = (uint8_t)(index + 1);
                else if (SHAPES[k] >= 0) s[0].dress.neck = (uint8_t)(index + 1);
            }
            for (int r = 0; r < 3; r++)
                for (int c = 0; c < 3; c++) { s[0].dress.head_rgb[r][c] = 60.0f + 60 * r; s[0].dress.neck_rgb[r][c] = 200.0f - 50 * r; }
            /* the face alone changes (2 .. 9), then the body (10: both buffers draw it whole), the face
             * again (12, and 13 in the other buffer) and nothing (14) */
            for (int i = 1; i < STEPS; i++) s[i] = s[i - 1];
            for (int i = 0; i < STEPS; i++) gl[i] = &g[i >= 7];
#define FROM(i, change) do { for (int q = (i); q < STEPS; q++) { mind_cubo_scene_t *const t = &s[q]; change; } } while (0)
            FROM(2, t->mouth_open = 0.6f);
            FROM(3, (t->mouth_open = 0.9f, t->mouth_press = 0.2f));
            FROM(4, t->blink = 0.2f);
            FROM(5, (t->look_l[0] += 1.5f, t->look_r[1] -= 1.0f));
            FROM(6, t->face_opacity = 0.5f);
            FROM(8, (t->dress.moustache[0] += 0.6f, t->dress.glasses[0] += 0.5f, t->dress.sway = 0.4f));
            FROM(9, (t->face[1] += 3, t->face_spin[0] += 0.3f));
            FROM(10, t->head[1] += 2);
            FROM(11, t->mouth_open = 0.3f);
            FROM(12, t->mouth_open = 0.5f);
#undef FROM
            uint64_t got[STEPS];
            int rows[STEPS];
            memset(buf[0], 0, px * 2); memset(buf[1], 0, px * 2);
            mind_cubo_invalidate();
            for (int i = 0; i < STEPS; i++) {
                const mind_cubo_target_t t = {buf[i & 1], W, H, W, MIND_CUBO_RGB565}, other = {buf[!(i & 1)], W, H, W, MIND_CUBO_RGB565};
                rows[i] = 0;
                if (mind_cubo_prepare(&s[i], gl[i], &t, box, W / 2, H / 2)) {
                    int y0 = 0, y1 = 0;
                    CHECK(mind_cubo_frame_rows(&t, &y0, &y1) && y0 <= y1, "a prepared frame has its rows");
                    rows[i] = y1 - y0;
                    mind_cubo_render_rows(&t, 0, H / 3);       /* in pieces, as two cores take them */
                    mind_cubo_render_rows(&t, H / 3, H);
                } else if (i != 14) {
                    held_wrong++;
                }
                got[i] = frame_hash(buf[i & 1], px);
                /* where this frame differs from the one before it, in the other buffer */
                int x0, y0, x1, y1;
                if (i >= 1 && mind_cubo_frames_differ(&other, &t, &x0, &y0, &x1, &y1)) {
                    for (int y = 0; y < H; y++)
                        for (int x = 0; x < W; x++)
                            if (buf[0][y * W + x] != buf[1][y * W + x] && (x < x0 || x >= x1 || y < y0 || y >= y1)) outside++;
                } else if (i >= 2 && i != 10) {
                    unknown++;
                }
            }
            /* the body's rows: all, in the first two frames and when the body changes (10, 11) */
            if (rows[0] < 200 || rows[1] != rows[0] || rows[10] != rows[0] || rows[11] != rows[0]) whole_wrong++;
            if (rows[14] != 0) held_wrong++;
            for (int i = 2; i < STEPS; i++) {
                if (i == 10 || i == 11 || i == 14) continue;
                if (rows[i] >= rows[0]) wide++;
                if ((i <= 4 || i >= 12) && rows[i] * 2 < rows[0]) narrow++; /* a mouth or a blink: under half of the rows */
            }
            for (int i = 0; i < STEPS; i++) {
                const mind_cubo_target_t t = {ref, W, H, W, MIND_CUBO_RGB565};
                memset(ref, 0, px * 2);
                mind_cubo_invalidate();
                mind_cubo_render(&s[i], gl[i], &t, box, W / 2, H / 2);
                if (frame_hash(ref, px) != got[i]) bad++;
                frames++;
            }
            /* the body's cells of a stretch of a row's columns are the whole row's there */
            uint16_t *const cells = SHAPES[k] >= 0 ? mc_body_cells_take() : NULL;
            if (cells) {
                static uint16_t all[MC_BODY_ROWS], all_mix[MC_BODY_ROWS];
                uint32_t seed = (uint32_t)(k * 4 + o + 1);
                for (int y = 3; y < H; y += 7) {
                    int lo, hi;
                    mc_body_row(y, cells, 0, MC_BODY_ROWS, &lo, &hi);
                    const uint16_t *const mix = mc_body_mix(cells);
                    memcpy(all, cells, W * 2);
                    if (mix) memcpy(all_mix, mix, W * 2);
                    for (int n = 0; n < 4; n++) {
                        const int a = (int)(avatar_rand(&seed) * (W - 1)), b0 = a + 1 + (int)(avatar_rand(&seed) * 120), b = b0 > W ? W : b0;
                        int l2, h2;
                        mc_body_row(y, cells, a, b, &l2, &h2);
                        const uint16_t *const m2 = mc_body_mix(cells);
                        if ((mix != NULL) != (m2 != NULL)) stretch_bad++;
                        if (l2 <= h2 && (l2 < a || h2 >= b || l2 < lo || h2 > hi)) stretch_bad++;
                        for (int x = a; x < b; x++) {
                            stretches++;
                            if (cells[x] != all[x] || (mix && m2 && cells[x] && m2[x] != all_mix[x])) stretch_bad++;
                            if (cells[x] && (x < l2 || x > h2)) stretch_bad++;
                        }
                    }
                }
                mc_body_cells_give(cells);
            }
        }
    }
    CHECK(stretch_bad == 0 && stretches > 100000, "a stretch of a row's cells is the whole row's (%d of %d cells differ)", stretch_bad, stretches);
    CHECK(bad == 0, "the face's rows alone = every row (%d of %d frames differ)", bad, frames);
    CHECK(whole_wrong == 0, "a new body draws every row (%d sequences did not)", whole_wrong);
    CHECK(held_wrong == 0, "the same frame is not drawn again, and no other is skipped (%d)", held_wrong);
    CHECK(wide == 0, "a face that changes over the same body draws fewer rows (%d frames drew them all)", wide);
    CHECK(narrow == 16 * 5, "a mouth or a blink draws under half of the rows (%d of %d frames)", narrow, 16 * 5);
    CHECK(outside == 0, "frames_differ holds every pixel that changed (%d outside)", outside);
    CHECK(unknown == 0, "frames_differ knows two frames of the same body (%d times it did not)", unknown);

    /* through the two buffers (mind_cubo_swap_*): a dressed avatar that keeps still talks, blinks and
     * breathes by whole pixels, and its body turns once. What changes on the screen is inside the
     * rectangle each present returns, a mouth sends a small one, the frame after the turn draws only
     * the face's rows (the other buffer catches up with a copy), and every frame is the whole redraw's.
     * With 16-bit pixels and with 32-bit ones (the copy takes whole pixels). */
    for (int deep = 0; deep < 2; deep++) {
        enum { N = 40, TURN = 20 };
        const mind_cubo_format_t format = deep ? MIND_CUBO_XRGB8888 : MIND_CUBO_RGB565;
        const size_t bytes = deep ? 4 : 2, line = (size_t)W * bytes;
        static mind_cubo_anim_t anim;
        static mind_cubo_scene_t want[N];
        uint64_t got[N];
        uint8_t *two[2] = {calloc(px, bytes), calloc(px, bytes)}, *whole_ref = malloc(px * bytes);
        uint8_t *screen[2] = {calloc(px, bytes), calloc(px, bytes)};
        int whole = 0, small = 0, unsent = 0, bad_frames = 0, moved = 0;
        mind_cubo_anim_init(&anim, MIND_CUBO_IDLE, 7);
        CHECK(mind_cubo_set_avatar(&anim, 3, work, need), "malvavisco");
        static const char *const WEAR[] = {"copa", "bufanda", "gafasdesol", "manillar"};
        for (int i = 0; i < 4; i++) {
            const int index = mind_cubo_accessory_index(WEAR[i]);
            mind_cubo_anim_set_accessory(&anim, mind_cubo_accessory_slot(index), index, MIND_CUBO_DEFAULT_COLOUR);
        }
        mind_cubo_anim_set_state(&anim, MIND_CUBO_SPEAKING);
        for (int i = 0; i < 90; i++) mind_cubo_anim_tick(&anim, 33);
        const mind_cubo_glyph_t *const face = mind_cubo_anim_glyph(&anim);
        mind_cubo_scene_t sc = *mind_cubo_anim_scene(&anim);
        const float open = sc.blink;
        mind_cubo_swap_t sw;
        mind_cubo_invalidate();
        mind_cubo_swap_init(&sw, two[0], two[1], W, H, W, format);
        for (int i = 0; i < N; i++) {
            sc.mouth_open = 0.5f + 0.4f * sinf((float)i * 0.9f);
            sc.blink = i % 7 == 3 ? 0.2f : open;
            sc.breath = 0.4f * sinf((float)i * 0.3f);
            if (i == TURN) sc.head[1] += 2;
            const int dy = sw.dy;
            if (mind_cubo_swap_prepare(&sw, &sc, face, true)) {
                const mind_cubo_target_t *const t = &sw.t[!sw.shown];
                int y0 = 0, y1 = 0;
                mind_cubo_frame_rows(t, &y0, &y1);
                whole += y1 - y0 > 200;
                mind_cubo_render_rows(t, 0, H);
            }
            int u[4] = {0, 0, 0, 0};
            const bool sent = mind_cubo_swap_pending(&sw) && mind_cubo_swap_present(&sw, u);
            moved += sw.dy != dy;
            if (sent && sw.dy == dy && (u[2] - u[0]) * (u[3] - u[1]) * 8 < (int)px) small++;
            mc_split_breath(&sc, box, true, &want[i]);
            got[i] = bytes_hash(two[sw.shown], px * bytes);
            if (deep) continue;
            /* the screen: the shown buffer `dy` rows down; what changed on it was sent */
            uint8_t *const now = screen[1], *const before = screen[0];
            for (int y = 0; y < H; y++) {
                const int from = y - sw.dy;
                if (from >= 0 && from < H) memcpy(&now[(size_t)y * line], &two[sw.shown][(size_t)from * line], line);
                else memset(&now[(size_t)y * line], 0, line);
            }
            for (int y = 0; y < H; y++)
                for (int x = 0; x < W; x++)
                    if (memcmp(&now[(size_t)y * line + (size_t)x * bytes], &before[(size_t)y * line + (size_t)x * bytes], bytes)
                        && (!sent || x < u[0] || x >= u[2] || y < u[1] || y >= u[3])) unsent++;
            screen[0] = now; screen[1] = before;
        }
        for (int i = 0; i < N; i++) {
            const mind_cubo_target_t t = {whole_ref, W, H, W, format};
            memset(whole_ref, 0, px * bytes);
            mind_cubo_invalidate();
            mind_cubo_render(&want[i], face, &t, box, W / 2, H / 2);
            if (bytes_hash(whole_ref, px * bytes) != got[i]) bad_frames++;
        }
        CHECK(whole == 3, "%d-bit: the body is drawn whole in each buffer once and when it turns, not the frame after (%d times)", (int)bytes * 8, whole);
        CHECK(bad_frames == 0, "%d-bit: a frame shown from two buffers = the whole redraw (%d of %d differ)", (int)bytes * 8, bad_frames, N);
        CHECK(unsent == 0, "what changes on the screen is in the rectangle sent (%d pixels outside)", unsent);
        CHECK(moved >= 4 && small * 2 > N, "a mouth sends under an eighth of the screen (%d of %d frames; the breath moved %d times)", small, N, moved);
        free(two[0]); free(two[1]); free(whole_ref); free(screen[0]); free(screen[1]);
    }

    /* the pose held (mind_cubo_swap_set_hold): a dressed avatar talks; the body is drawn again only when
     * its drift would show, the frames between draw the face's rows, and each frame shown is the whole
     * redraw of the pose held with the frame's own eyes and mouth; what is sent holds what changed */
    {
        enum { N = 150 };
        static mind_cubo_anim_t anim;
        static mind_cubo_scene_t want[N];
        uint64_t got[N];
        uint16_t *screen[2] = {calloc(px, 2), calloc(px, 2)};
        int whole[2] = {0, 0}, bad_frames = 0, far_breath = 0, unsent = 0;
        for (int with = 0; with < 2; with++) {
            mind_cubo_anim_init(&anim, MIND_CUBO_IDLE, 7);
            CHECK(mind_cubo_set_avatar(&anim, 3, work, need), "malvavisco");
            static const char *const WEAR[] = {"copa", "bufanda", "gafasdesol", "manillar"};
            for (int i = 0; i < 4; i++) {
                const int index = mind_cubo_accessory_index(WEAR[i]);
                mind_cubo_anim_set_accessory(&anim, mind_cubo_accessory_slot(index), index, MIND_CUBO_DEFAULT_COLOUR);
            }
            mind_cubo_anim_set_state(&anim, MIND_CUBO_SPEAKING);
            for (int i = 0; i < 90; i++) mind_cubo_anim_tick(&anim, 33);
            const mind_cubo_glyph_t *const face = mind_cubo_anim_glyph(&anim);
            mind_cubo_swap_t sw;
            memset(buf[0], 0, px * 2); memset(buf[1], 0, px * 2);
            mind_cubo_invalidate();
            mind_cubo_swap_init(&sw, buf[0], buf[1], W, H, W, MIND_CUBO_RGB565);
            mind_cubo_swap_set_hold(&sw, with ? 0.35f : 0);
            memset(screen[0], 0, px * 2);
            for (int i = 0; i < N; i++) {
                mind_cubo_anim_set_level(&anim, 0.5f + 0.5f * sinf((float)i * 0.9f));
                mind_cubo_anim_tick(&anim, 40);
                const mind_cubo_scene_t *const sc = mind_cubo_anim_scene(&anim);
                if (mind_cubo_swap_prepare(&sw, sc, face, false)) {
                    const mind_cubo_target_t *const t = &sw.t[!sw.shown];
                    int y0 = 0, y1 = 0;
                    mind_cubo_frame_rows(t, &y0, &y1);
                    whole[with] += y1 - y0 > 200;
                    mind_cubo_render_rows(t, 0, H);
                }
                int u[4] = {0, 0, 0, 0};
                const bool sent = mind_cubo_swap_pending(&sw) && mind_cubo_swap_present(&sw, u);
                if (!with) continue;
                /* the scene it shows: the pose held, with this frame's features */
                mind_cubo_scene_t split;
                mc_split_breath(sc, box, false, &split);
                want[i] = sw.pose;
                memcpy(want[i].look_l, split.look_l, sizeof split.look_l);
                memcpy(want[i].look_r, split.look_r, sizeof split.look_r);
                want[i].blink = split.blink; want[i].mouth_open = split.mouth_open; want[i].mouth_press = split.mouth_press;
                want[i].face_opacity = split.face_opacity;
                memcpy(want[i].dress.moustache, split.dress.moustache, sizeof split.dress.moustache);
                want[i].dress.sway = split.dress.sway;
                got[i] = frame_hash(buf[sw.shown], px);
                /* the breath, within a pixel of its place */
                const float at = sc->breath * (float)box / 100.0f, drawn_at = (float)sw.dy + sw.pose.breath * (float)box / 100.0f;
                if (fabsf(at - drawn_at) > 0.51f) far_breath++;
                /* the screen: the shown buffer `dy` rows down; what changed on it was sent */
                uint16_t *const now = screen[1], *const before = screen[0];
                for (int y = 0; y < H; y++) {
                    const int from = y - sw.dy;
                    if (from >= 0 && from < H) memcpy(&now[(size_t)y * W], &buf[sw.shown][(size_t)from * W], (size_t)W * 2);
                    else memset(&now[(size_t)y * W], 0, (size_t)W * 2);
                }
                for (int y = 0; y < H; y++)
                    for (int x = 0; x < W; x++)
                        if (now[y * W + x] != before[y * W + x] && (!sent || x < u[0] || x >= u[2] || y < u[1] || y >= u[3])) unsent++;
                screen[0] = now; screen[1] = before;
            }
        }
        for (int i = 0; i < N; i++) {
            const mind_cubo_target_t t = {ref, W, H, W, MIND_CUBO_RGB565};
            memset(ref, 0, px * 2);
            mind_cubo_invalidate();
            mind_cubo_render(&want[i], mind_cubo_anim_glyph(&anim), &t, box, W / 2, H / 2);
            if (frame_hash(ref, px) != got[i]) bad_frames++;
        }
        CHECK(whole[0] == N, "without a hold every frame of the drift draws the body (%d of %d)", whole[0], N);
        CHECK(whole[1] * 3 < N, "a held pose draws the body in under a third of the frames (%d of %d)", whole[1], N);
        CHECK(bad_frames == 0, "a frame over a held pose = the whole redraw of that pose (%d of %d differ)", bad_frames, N);
        CHECK(far_breath == 0, "the breath of a held pose stays within half a pixel of its place (%d frames)", far_breath);
        CHECK(unsent == 0, "what changes on the screen is in the rectangle sent (%d pixels outside)", unsent);
        free(screen[0]); free(screen[1]);
    }
    /* drafts (mind_cubo_set_draft): the frame at half its size, stretched over the box (draft_ref),
     * whatever the buffer held; the same scene without the draft is then drawn whole. For the cube
     * without a mesh and for a dressed avatar, in 16 and 32 bits, the rows in pieces as two tasks would
     * take them (an odd cut). */
    {
        static mind_cubo_anim_t anim;
        uint8_t *const small = malloc(px * 4), *const want = malloc(px * 4), *const got = malloc(px * 4), *const whole_ref = malloc(px * 4);
        int draft_bad = 0, second_bad = 0, redraw_bad = 0, not_whole = 0, rows_bad = 0, unfinished_bad = 0;
        for (int k = 0; k < 4; k++) {
            const mind_cubo_format_t format = k & 2 ? MIND_CUBO_XRGB8888 : MIND_CUBO_RGB565;
            const size_t bytes = k & 2 ? 4 : 2;
            mind_cubo_anim_init(&anim, MIND_CUBO_IDLE, 11);
            if (!(k & 1)) mind_cubo_set_mesh(NULL, NULL, 0);
            else {
                CHECK(mind_cubo_set_avatar(&anim, 3, work, need), "malvavisco");
                static const char *const WEAR[] = {"copa", "bufanda", "gafasdesol", "manillar"};
                for (int i = 0; i < 4; i++) {
                    const int index = mind_cubo_accessory_index(WEAR[i]);
                    mind_cubo_anim_set_accessory(&anim, mind_cubo_accessory_slot(index), index, MIND_CUBO_DEFAULT_COLOUR);
                }
            }
            for (int i = 0; i < 60; i++) mind_cubo_anim_tick(&anim, 33);
            const mind_cubo_scene_t sc = *mind_cubo_anim_scene(&anim);
            mind_cubo_scene_t turned = sc;
            turned.head[1] += 25;
            const mind_cubo_glyph_t *const face = mind_cubo_anim_glyph(&anim);
            const mind_cubo_target_t t = {got, W, H, W, format}, full = {whole_ref, W, H, W, format};
            mind_cubo_invalidate();
            memset(whole_ref, 0, px * bytes);
            mind_cubo_render(&sc, face, &full, box, W / 2, H / 2);
            draft_ref(&sc, face, format, small, want, W, H, box);
            memset(got, 0x5a, px * bytes); /* whatever was there */
            mind_cubo_invalidate();
            mind_cubo_set_draft(true);
            CHECK(mind_cubo_prepare(&sc, face, &t, box, W / 2, H / 2), "a draft is prepared");
            mind_cubo_set_draft(false);
            int y0 = -1, y1 = -1;
            if (!mind_cubo_frame_rows(&t, &y0, &y1) || y0 != 0 || y1 != H) rows_bad++;
            mind_cubo_render_rows(&t, 0, 101);
            mind_cubo_render_rows(&t, 101, 250);
            mind_cubo_render_rows(&t, 250, H);
            mind_cubo_finish(&t);
            mind_cubo_finish(&t);
            if (memcmp(got, want, px * bytes)) draft_bad++;
            /* another draft over it, of the head turned: only that one is left */
            mind_cubo_set_draft(true);
            mind_cubo_render(&turned, face, &t, box, W / 2, H / 2);
            mind_cubo_set_draft(false);
            draft_ref(&turned, face, format, small, want, W, H, box); /* (forgets what the buffers hold) */
            if (memcmp(got, want, px * bytes)) second_bad++;
            /* the scene again, not as a draft: every row, and the whole redraw */
            memset(got, 0x5a, px * bytes);
            mind_cubo_set_draft(true);
            mind_cubo_render(&turned, face, &t, box, W / 2, H / 2);
            mind_cubo_set_draft(false);
            if (!mind_cubo_prepare(&sc, face, &t, box, W / 2, H / 2) || !mind_cubo_frame_rows(&t, &y0, &y1) || y1 - y0 < 200) not_whole++;
            mind_cubo_render_rows(&t, 0, H);
            if (memcmp(got, whole_ref, px * bytes)) redraw_bad++;
            /* a draft nobody finished: the next frame stretches it before it draws */
            mind_cubo_set_draft(true);
            mind_cubo_prepare(&turned, face, &t, box, W / 2, H / 2);
            mind_cubo_set_draft(false);
            mind_cubo_render_rows(&t, 0, H);
            mind_cubo_render(&sc, face, &t, box, W / 2, H / 2);
            if (memcmp(got, whole_ref, px * bytes)) unfinished_bad++;
        }
        CHECK(rows_bad == 0, "a draft's rows are all the box's (%d are not)", rows_bad);
        CHECK(draft_bad == 0, "a draft is the frame at half its size, stretched (%d of 4 differ)", draft_bad);
        CHECK(second_bad == 0, "a draft over a draft leaves only itself (%d of 4 differ)", second_bad);
        CHECK(not_whole == 0 && redraw_bad == 0, "over a draft the same scene is drawn whole, and is the whole redraw (%d, %d)", not_whole, redraw_bad);
        CHECK(unfinished_bad == 0, "a frame over a draft nobody finished is the whole redraw (%d of 4 differ)", unfinished_bad);
        /* an odd box, or one that does not fit the target: no draft, the whole frame */
        {
            const mind_cubo_scene_t sc = *mind_cubo_anim_scene(&anim);
            const mind_cubo_glyph_t *const face = mind_cubo_anim_glyph(&anim);
            const mind_cubo_target_t t = {got, W, H, W, MIND_CUBO_RGB565}, full = {whole_ref, W, H, W, MIND_CUBO_RGB565};
            int same = 0;
            static const int BOX[2] = {box - 1, box + 40};
            for (int i = 0; i < 2; i++) {
                memset(whole_ref, 0, px * 2); memset(got, 0, px * 2);
                mind_cubo_invalidate();
                mind_cubo_render(&sc, face, &full, BOX[i], W / 2, H / 2);
                mind_cubo_invalidate();
                mind_cubo_set_draft(true);
                mind_cubo_render(&sc, face, &t, BOX[i], W / 2, H / 2);
                mind_cubo_set_draft(false);
                same += !memcmp(got, whole_ref, px * 2);
            }
            CHECK(same == 2, "an odd box or one beyond the target is drawn whole, not as a draft (%d of 2)", same);
        }
        free(small); free(want); free(got); free(whole_ref);
    }

    /* drafts through the two buffers (mind_cubo_swap_set_draft): a dressed avatar talks and its head
     * turns fast for a while. The frames of the turn are drafts, the first frame after it is the whole
     * redraw, the next draws only the face's rows, and what changes on the screen is in what is sent. */
    {
        enum { N = 24, FROM = 6, TO = 14 };
        static mind_cubo_anim_t anim;
        static mind_cubo_scene_t want[N];
        uint64_t got[N];
        uint16_t *screen[2] = {calloc(px, 2), calloc(px, 2)};
        uint8_t *const small = malloc(px * 2), *const stretched = malloc(px * 2);
        int whole = 0, bad_drafts = 0, bad_frames = 0, unsent = 0;
        int kinds[3] = {0, 0, 0};
        mind_cubo_anim_init(&anim, MIND_CUBO_IDLE, 7);
        CHECK(mind_cubo_set_avatar(&anim, 3, work, need), "malvavisco");
        static const char *const WEAR[] = {"copa", "bufanda", "gafasdesol", "manillar"};
        for (int i = 0; i < 4; i++) {
            const int index = mind_cubo_accessory_index(WEAR[i]);
            mind_cubo_anim_set_accessory(&anim, mind_cubo_accessory_slot(index), index, MIND_CUBO_DEFAULT_COLOUR);
        }
        mind_cubo_anim_set_state(&anim, MIND_CUBO_SPEAKING);
        for (int i = 0; i < 90; i++) mind_cubo_anim_tick(&anim, 33);
        const mind_cubo_glyph_t *const face = mind_cubo_anim_glyph(&anim);
        mind_cubo_scene_t sc = *mind_cubo_anim_scene(&anim);
        sc.breath = 0;
        mind_cubo_swap_t sw;
        memset(buf[0], 0, px * 2); memset(buf[1], 0, px * 2);
        mind_cubo_invalidate();
        mind_cubo_swap_init(&sw, buf[0], buf[1], W, H, W, MIND_CUBO_RGB565);
        mind_cubo_swap_set_draft(&sw, 1.5f);
        for (int i = 0; i < N; i++) {
            sc.mouth_open = 0.5f + 0.4f * sinf((float)i * 0.9f);
            if (i >= FROM && i < TO) sc.head[1] += 3; /* about 7 px a frame */
            if (mind_cubo_swap_prepare(&sw, &sc, face, true)) {
                const mind_cubo_target_t *const t = &sw.t[!sw.shown];
                int y0 = 0, y1 = 0;
                mind_cubo_frame_rows(t, &y0, &y1);
                whole += y1 - y0 > 200;
                kinds[mc_frame_kind()]++;
                mind_cubo_render_rows(t, 0, 101);
                mind_cubo_render_rows(t, 101, H);
            }
            int u[4] = {0, 0, 0, 0};
            const bool sent = mind_cubo_swap_pending(&sw) && mind_cubo_swap_present(&sw, u);
            const uint16_t *const shown = buf[sw.shown];
            want[i] = sc;
            got[i] = frame_hash(shown, px);
            uint16_t *const now = screen[1], *const before = screen[0];
            memcpy(now, shown, px * 2);
            for (int y = 0; y < H; y++)
                for (int x = 0; x < W; x++)
                    if (now[y * W + x] != before[y * W + x] && (!sent || x < u[0] || x >= u[2] || y < u[1] || y >= u[3])) unsent++;
            screen[0] = now; screen[1] = before;
        }
        for (int i = 0; i < N; i++) {
            if (i >= FROM && i < TO) { /* a draft */
                draft_ref(&want[i], face, MIND_CUBO_RGB565, small, stretched, W, H, box);
                if (frame_hash((const uint16_t *)(const void *)stretched, px) != got[i]) bad_drafts++;
                continue;
            }
            const mind_cubo_target_t t = {ref, W, H, W, MIND_CUBO_RGB565};
            memset(ref, 0, px * 2);
            mind_cubo_invalidate();
            mind_cubo_render(&want[i], face, &t, box, W / 2, H / 2);
            if (frame_hash(ref, px) != got[i]) bad_frames++;
        }
        CHECK(whole == 2 + (TO - FROM) + 1, "the turn's frames and the first after it draw every row, the next only the face's (%d whole)", whole);
        CHECK(kinds[MC_FRAME_DRAFT] == TO - FROM && kinds[MC_FRAME_WHOLE] == 3 && kinds[MC_FRAME_PART] == N - (TO - FROM) - 3,
              "each frame says how it is drawn (mc_frame_kind): %d drafts, %d whole (each buffer's first and the first after the turn), %d the face's rows",
              kinds[MC_FRAME_DRAFT], kinds[MC_FRAME_WHOLE], kinds[MC_FRAME_PART]);
        CHECK(bad_drafts == 0, "the frames of a fast turn are drafts: half the size, stretched (%d of %d differ)", bad_drafts, TO - FROM);
        CHECK(bad_frames == 0, "around a fast turn every other frame = the whole redraw (%d of %d differ)", bad_frames, N - (TO - FROM));
        CHECK(unsent == 0, "with drafts, what changes on the screen is in the rectangle sent (%d pixels outside)", unsent);
        free(screen[0]); free(screen[1]); free(small); free(stretched);
    }

    if (was_on) {
        size_t n = mind_cubo_mesh_work_size(mind_cubo_mesh_cube());
        mind_cubo_set_mesh(mind_cubo_mesh_cube(), malloc(n), n);
    } else {
        mind_cubo_set_mesh(NULL, NULL, 0);
    }
    free(work); free(buf[0]); free(buf[1]); free(ref);
}

/* The fast memory (mind_cubo_set_fast_memory): the tables every row reads live in a second memory, as
 * many as fit. The frames are the same whatever that memory held, wherever it starts and however little
 * of it there is; nothing is written outside it; without it, nothing changes. */
static void test_fast_memory(void)
{
    enum { W = 240, H = 240, box = 240, SCENES = 4, GUARD = 64, BIG = 256 * 1024 };
    const size_t px = (size_t)W * H;
    uint16_t *buf = malloc(px * 2);
    static const int SHAPES[] = {0, 3, 6}; /* cubo, malvavisco, nube (which hides parts of itself) */
    static const char *const OUTFIT[] = {"gafasdesol", "manillar", "copa", "bufanda"};
    static const size_t SIZES[] = {0 /* mind_cubo_fast_memory_size() */, BIG, 3000, 1};
    static mind_cubo_glyph_t g;
    const bool was_on = mc_body_colours() != NULL;
    const size_t need = mind_cubo_avatar_work_size(), bare = mind_cubo_avatar_work_size_bare();
    const size_t small = mind_cubo_fast_memory_size();
    void *work = mesh_alloc(need);
    uint8_t *mem = mesh_alloc(GUARD + BIG + GUARD);
    CHECK(small == 19452, "the level 3 fast memory is the header's 19,452 bytes (%zu)", small);
    CHECK(mind_cubo_glyph_set(&g, ALL[1]), "a glyph");
    int differ = 0, frames = 0, spilled = 0, unaligned = 0, over = 0, sets = 0, unused = 0;
    for (int k = 0; k < 3; k++) {
        const mind_cubo_mesh_t *mesh = mind_cubo_avatar_mesh(SHAPES[k]);
        mind_cubo_scene_t s[SCENES];
        for (int i = 0; i < SCENES; i++) {
            mind_cubo_scene_rest(&s[i], MIND_CUBO_IDLE);
            const mind_cubo_pose_t p = {(float)i * 11 - 16, (float)k * 7 - 12, (float)(i % 3) - 1, 1, 1, 0.5f, 0.4f, 0.2f, 1};
            mind_cubo_scene_pose(&s[i], &p);
            for (int o = 0; o < 4; o++) {
                const int index = mind_cubo_accessory_index(OUTFIT[o]);
                const mind_cubo_slot_t slot = mind_cubo_accessory_slot(index);
                if (slot == MIND_CUBO_SLOT_EYES) s[i].dress.eyes = (uint8_t)(index + 1);
                else if (slot == MIND_CUBO_SLOT_FACE) s[i].dress.face = (uint8_t)(index + 1);
                else if (slot == MIND_CUBO_SLOT_HEAD) s[i].dress.head = (uint8_t)(index + 1);
                else s[i].dress.neck = (uint8_t)(index + 1);
            }
            for (int r = 0; r < 3; r++)
                for (int c = 0; c < 3; c++) { s[i].dress.head_rgb[r][c] = 60.0f + 60 * r; s[i].dress.neck_rgb[r][c] = 200.0f - 50 * r; }
            s[i].mouth_open = 0.3f * (float)i;
        }
        for (int dressed = 0; dressed < 2; dressed++) {
            const size_t bytes = dressed ? need : bare;
            const size_t first = dressed ? mc_body_dressed_fast_size(mesh) : 0;
            uint64_t want[SCENES];
            /* variant 0: no fast memory (the reference); the last: none again, after there was one */
            for (int v = 0; v <= 9; v++) {
                const bool none = v == 0 || v == 9;
                const size_t size = SIZES[(v - 1) / 2 % 4] ? SIZES[(v - 1) / 2 % 4] : small;
                const int odd = (v - 1) % 2; /* a start that is not 4-byte aligned */
                memset(mem, 0xA5 ^ v, GUARD + BIG + GUARD);
                if (none) mind_cubo_set_fast_memory(NULL, 0);
                else mind_cubo_set_fast_memory(mem + GUARD + odd, size);
                CHECK(mind_cubo_set_avatar(NULL, SHAPES[k], work, bytes), "shape %d is set with a fast memory", SHAPES[k]);
                sets++;
                unaligned += !mc_body_aligned();
                const size_t used = mc_body_fast_used();
                if (none) over += used != 0;
                else {
                    over += used > size - (odd ? 3 : 0);
                    if (size == 1) over += used != 0;
                    if (size == 3000) over += used == 0; /* a table that fits moves, though the first does not */
                    if (size == small && !odd && dressed) over += used < first; /* its first tables all fit */
                    if (size == BIG) over += used <= small + 9984;               /* the colours and the triangles, in a large one */
                }
                for (int i = 0; i < SCENES; i++, frames++) {
                    const mind_cubo_target_t t = {buf, W, H, W, MIND_CUBO_RGB565};
                    memset(buf, 0, px * 2);
                    mind_cubo_invalidate();
                    mind_cubo_render(&s[i], &g, &t, box, W / 2, H / 2);
                    const uint64_t got = frame_hash(buf, px);
                    if (v == 0) want[i] = got;
                    else differ += got != want[i];
                }
                /* what lies around the memory given is as it was, and the frames wrote in what they took of it */
                const size_t from = none ? 0 : GUARD + (size_t)odd, to = none ? 0 : from + size;
                size_t written = 0;
                for (size_t b = 0; b < GUARD + BIG + GUARD; b++) {
                    if ((b < from || b >= to) && mem[b] != (uint8_t)(0xA5 ^ v)) spilled++;
                    if (b >= from && b < to && mem[b] != (uint8_t)(0xA5 ^ v)) written++;
                }
                unused += used > 0 && written < used / 8;
            }
        }
    }
    CHECK(differ == 0, "with a fast memory the frames are the same, pixel for pixel (%d of %d differ)", differ, frames);
    CHECK(spilled == 0, "nothing is written outside the fast memory (%d bytes)", spilled);
    CHECK(unaligned == 0, "the tables in the fast memory are aligned (%d of %d sets)", unaligned, sets);
    CHECK(unused == 0, "the frames are drawn through the fast memory: they write in it (%d sets did not)", unused);
    CHECK(over == 0, "the fast memory holds what fits of it: the first tables in the smallest, the colours and the triangles in a large one, nothing in none (%d)", over);
    mind_cubo_set_fast_memory(NULL, 0);
    if (was_on) {
        const mind_cubo_mesh_t *cube = mind_cubo_mesh_cube();
        const size_t n = mind_cubo_mesh_work_size(cube);
        mind_cubo_set_mesh(cube, mesh_alloc(n), n); /* as main() left it (that buffer is never freed) */
    } else {
        mind_cubo_set_mesh(NULL, NULL, 0);
    }
    free(mem);
    free(work);
    free(buf);
}

int cubo_tests(void)
{
    test_parity();
    test_face_accessories();
    test_accessory_pools();
    test_edges_in_rows();
    test_prepare_helper();
    test_changed_rows();
    test_accessory_anim();
    test_motion_v2();
    test_spans();
    test_face_spin();
    test_spin_motion();
    test_spin_stop_body();
    test_spin_render();
    test_rows_on_demand();
    for (unsigned s = 1; s <= 4; s++) test_swap(s, s > 2);
    test_swap_threads();
    test_frame_wake();
    test_frame_slow();
    test_fast_memory();
    test_breath_and_cache();
    test_anim();
    test_dirty();
    test_pack();
    test_palette();
    test_rest_hexagon();
    test_paths();
    test_soft_limit();
    test_faces_header();
    test_glyphs();
    test_mouth();
    test_coverage();
    test_alpha_refused();
    test_mesh();
    test_accessories();
    test_avatars();
    test_avatar_anim();
    test_avatar_face();
    test_body_accessories();
    test_accessory_tones();
    test_accessory_adjacency();
    test_accessory_motion();
    printf("%d checks, %d failed\n", checks, failures);
    return failures ? 1 : 0;
}
