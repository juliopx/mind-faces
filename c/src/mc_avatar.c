/*
 * The avatar shapes (docs/design.md): the table of each shape's rest pose, turn set and
 * face layout (MF_AVATAR_SHAPES, generated from ts/src/avatar/shapes.ts into mind_faces.h), the baked
 * meshes of this build's level, and the switch between them.
 *
 * The level is the build's (MC_AVATAR_LEVEL): 3 by default (the watch, and the host tests), whose
 * tables are in mc_mesh_shapes_l3.c; 4 in the desktop library (mc_mesh_shapes_l4.c). A build compiles
 * only its own level's source, so the watch never carries the desktop's tables. Every table is const:
 * in flash on the watch, read where it is.
 */
#include "mc_internal.h"
#include "mc_mesh_shapes.h"
#include "mind_cubo_anim.h"

#include <string.h>

#ifndef MC_AVATAR_LEVEL
#define MC_AVATAR_LEVEL 3
#endif
#if MC_AVATAR_LEVEL == 4
#define MC_AVATAR_MESHES mc_avatar_meshes_l4
#define MC_ACC_BODIES mc_acc_bodies_l4
#elif MC_AVATAR_LEVEL == 3
#define MC_AVATAR_MESHES mc_avatar_meshes_l3
#define MC_ACC_BODIES mc_acc_bodies_l3
#else
#error "MC_AVATAR_LEVEL is 3 (the watch) or 4 (the desktop library)"
#endif

typedef char mc_avatar_count_check[MIND_CUBO_AVATAR_COUNT == MF_AVATAR_SHAPE_COUNT && MC_AVATAR_SHAPE_COUNT == MF_AVATAR_SHAPE_COUNT ? 1 : -1];

/* The table, row by row: ROLL rolls, SPIN spins (an identifier of the X-macro, turned into a flag). */
enum { MC_TURNS_ROLL = 1, MC_TURNS_SPIN = 0 };
#define MC_AVATAR_ROW(id, r00, r01, r02, r10, r11, r12, r20, r21, r22, turns, n, a0x, a0y, a0z, a1x, a1y, a1z, a2x, a2y, a2z, \
                      s, y, d, size)                                                                                     \
    {{{r00, r01, r02}, {r10, r11, r12}, {r20, r21, r22}}, {{a0x, a0y, a0z}, {a1x, a1y, a1z}, {a2x, a2y, a2z}},           \
     MC_TURNS_##turns, n, s, y, d},
static const mc_avatar_shape_t SHAPES[MF_AVATAR_SHAPE_COUNT] = {MF_AVATAR_SHAPES(MC_AVATAR_ROW)};
#undef MC_AVATAR_ROW

/* The framing (core/avatarFraming.ts AVATAR_FRAMING): each shape's zoom bare, then a zoom and a drop per
 * head accessory, in MF_AVATAR_ACCESSORIES order: block 0 with no neck accessory that needs room, then a
 * block over each of MF_AVATAR_FRAMED_NECKS (a scarf's tails hang under the body). */
typedef struct {
    float zoom;
    float head[(1 + MF_AVATAR_FRAMED_NECK_COUNT) * 2 * MF_AVATAR_HEAD_ACCESSORY_COUNT];
} mc_framing_t;
#define MC_FRAMED_NECK(accessory) accessory,
static const int FRAMED_NECKS[MF_AVATAR_FRAMED_NECK_COUNT] = {MF_AVATAR_FRAMED_NECKS(MC_FRAMED_NECK)};
#undef MC_FRAMED_NECK
#define MC_FRAMING_ROW(id, zoom, ...) {zoom, {__VA_ARGS__}},
static const mc_framing_t FRAMING[MF_AVATAR_SHAPE_COUNT] = {MF_AVATAR_FRAMING(MC_FRAMING_ROW)};
#undef MC_FRAMING_ROW


#define MC_AVATAR_ID(id, ...) #id,
static const char *const IDS[MF_AVATAR_SHAPE_COUNT] = {MF_AVATAR_SHAPES(MC_AVATAR_ID)};
#undef MC_AVATAR_ID
/* The ids as the library writes them (the table's, in lower case: the tests hold them to it). */
static const char *const NAMES[MF_AVATAR_SHAPE_COUNT] = {"cubo", "bola", "cojin", "malvavisco", "gominola", "gota", "nube",
                                                         "konpeito", "tetra", "piramide", "prismatri", "prismahex",
                                                         "octaedro", "tetrakonpeito"};

const char *mind_cubo_avatar_name(int shape)
{
    return shape >= 0 && shape < MF_AVATAR_SHAPE_COUNT ? NAMES[shape] : NULL;
}

const mc_avatar_shape_t *mc_avatar_shape(int shape)
{
    return &SHAPES[shape >= 0 && shape < MF_AVATAR_SHAPE_COUNT ? shape : 0];
}

void mc_avatar_rest(int shape, float m[3][3])
{
    if (shape <= 0 || shape >= MF_AVATAR_SHAPE_COUNT) mind_cubo_rest_matrix(m); /* the cube's, as ever */
    else memcpy(m, SHAPES[shape].rest, 9 * sizeof(float));
}

int mind_cubo_avatar_index(const char *id)
{
    if (!id) return -1;
    for (int i = 0; i < MF_AVATAR_SHAPE_COUNT; i++) {
        const char *a = IDS[i], *b = id;
        while (*a && *b && (*a == *b || *a == (*b & ~0x20))) { a++; b++; } /* the table's ids are upper case */
        if (!*a && !*b) return i;
    }
    return -1;
}

const mind_cubo_mesh_t *mind_cubo_avatar_baked_mesh(int shape)
{
    return shape >= 0 && shape < MF_AVATAR_SHAPE_COUNT ? &MC_AVATAR_MESHES[shape].mesh : NULL;
}

const mind_cubo_mesh_t *mind_cubo_avatar_mesh(int shape)
{
#ifndef MC_AVATAR_BAKED_CUBE
    if (shape == 0) return mind_cubo_mesh_cube(); /* the hand-built cube, until the S3 bench says otherwise */
#endif
    return mind_cubo_avatar_baked_mesh(shape);
}

bool mind_cubo_avatar_self_hiding(int shape)
{
    return shape >= 0 && shape < MF_AVATAR_SHAPE_COUNT && MC_AVATAR_MESHES[shape].self_hiding;
}

const mc_acc_body_t *mc_acc_bodies(void) { return MC_ACC_BODIES; }

/* Every shape, wearing any head and neck accessory (with less, mind_cubo_set_avatar still draws the
 * shape, undressed). */
size_t mind_cubo_avatar_work_size(void)
{
    size_t most = 0;
    for (int i = 0; i < MF_AVATAR_SHAPE_COUNT; i++) {
        const size_t n = mc_body_dressed_work_size(mind_cubo_avatar_mesh(i));
        if (n > most) most = n;
    }
    return most;
}

/* Every shape, bare: the largest mesh with its depth when it hides parts of itself. */
size_t mind_cubo_fast_memory_size(void)
{
    size_t most = 0;
    for (int i = 0; i < MF_AVATAR_SHAPE_COUNT; i++) {
        const size_t n = mc_body_dressed_fast_size(mind_cubo_avatar_mesh(i));
        if (n > most) most = n;
    }
    return most;
}

size_t mind_cubo_avatar_work_size_bare(void)
{
    size_t most = 0;
    for (int i = 0; i < MF_AVATAR_SHAPE_COUNT; i++) {
        const size_t n = mc_body_work_size(mind_cubo_avatar_mesh(i), mind_cubo_avatar_self_hiding(i));
        if (n > most) most = n;
    }
    return most;
}

/* The shape the renderer draws (0, the cube, after a bss start: no mesh is the flat cube). */
static MC_COLD struct { int8_t drawn; } R;

int mind_cubo_avatar_drawn(void) { return R.drawn; }

void mc_avatar_view(int head_accessory, int neck_accessory, float *zoom, float *drop)
{
    /* A custom mesh is framed as the cube, the shape every other one matches. */
    const mc_framing_t *row = &FRAMING[R.drawn >= 0 && R.drawn < MF_AVATAR_SHAPE_COUNT ? R.drawn : 0];
    *zoom = row->zoom;
    *drop = 0;
    if (head_accessory < 0 || head_accessory >= MF_AVATAR_ACCESSORY_COUNT || mind_cubo_accessory_slot(head_accessory) != MIND_CUBO_SLOT_HEAD) return;
    int column = 0, block = 0;
    for (int i = 0; i < head_accessory; i++) column += mind_cubo_accessory_slot(i) == MIND_CUBO_SLOT_HEAD;
    for (int i = 0; i < MF_AVATAR_FRAMED_NECK_COUNT; i++)
        if (FRAMED_NECKS[i] == neck_accessory) block = i + 1;
    const float *at = row->head + 2 * (block * MF_AVATAR_HEAD_ACCESSORY_COUNT + column);
    *zoom = at[0];
    *drop = at[1];
}

void mc_avatar_mesh_set(const mind_cubo_mesh_t *mesh)
{
    R.drawn = !mesh || mesh == mind_cubo_mesh_cube() || mesh == mind_cubo_avatar_baked_mesh(0) ? 0 : MIND_CUBO_AVATAR_CUSTOM;
}

bool mind_cubo_avatar_agrees(const mind_cubo_anim_t *anim)
{
    return anim && (int)anim->avatar == R.drawn;
}

bool mind_cubo_set_avatar(mind_cubo_anim_t *anim, int shape, void *work, size_t work_bytes)
{
    if (shape < 0 || shape >= MF_AVATAR_SHAPE_COUNT) shape = 0; /* a newer server's shape: the cube, a success */
    const mind_cubo_mesh_t *mesh = mind_cubo_avatar_mesh(shape);
    const bool hides = mind_cubo_avatar_self_hiding(shape);
    if (shape == 0 && !work) {
        mc_body_set_mesh(NULL, false, NULL, 0); /* the cube drawn flat */
    } else {
        if (!work || work_bytes < mc_body_work_size(mesh, hides)) return false; /* nothing changed */
        mc_body_set_mesh(mesh, hides, work, work_bytes);
    }
    /* the cube keeps today's face (MF_FACE_DEPTH, 28.175: the drawn cube's, a hair deeper than the
     * prototype's 0.28 in its row); every other shape takes its row's layout */
    if (shape == 0) mc_render_face_layout(1, 0, MC_FACE_DEPTH);
    else mc_render_face_layout(SHAPES[shape].face_s, SHAPES[shape].face_y, SHAPES[shape].face_d);
    R.drawn = (int8_t)shape;
    if (anim) mc_anim_set_avatar(anim, shape);
    return true;
}
