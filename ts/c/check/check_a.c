/* Compile check of mind_faces.h (c/check/check.sh): included twice here and once in check_b.c, every
 * table expanded, the scalars read, so a warning anywhere fails the build. */
#include "../mind_faces.h"
#include "../mind_faces.h"

#include <stdio.h>
#include <string.h>

float mf_check_scalars(void);

struct mf_check_expression { const char *name, *glyph, *family; };

#define EXPRESSION_ROW(name, glyph, family) { name, glyph, family },
static const struct mf_check_expression expressions[] = { MF_EXPRESSIONS(EXPRESSION_ROW) };

#define PASTEL_ROW(state, body, accent) body,
static const unsigned long pastel[] = { MF_AVATAR_DEFAULT_PALETTE(PASTEL_ROW) };

#define SHAPE_ROW(id, r00, r01, r02, r10, r11, r12, r20, r21, r22, turns, n, a0x, a0y, a0z, a1x, a1y, a1z, a2x, a2y, a2z, s, y, d, size) \
    { r00 + r01 + r02 + r10 + r11 + r12 + r20 + r21 + r22, n, a0x + a0y + a0z + a1x + a1y + a1z + a2x + a2y + a2z, s + y + d + size },
static const struct { float rest; int n; float axes, face; } shapes[] = { MF_AVATAR_SHAPES(SHAPE_ROW) };

#define STATE_FACE_ROW(state, name, glyph) glyph,
static const char *const state_glyph[] = { MF_CUBE_STATE_FACE(STATE_FACE_ROW) };

#define NAMED_FACE_ROW(name, glyph) name,
static const char *const state_faces[] = { MF_STATE_FACES(NAMED_FACE_ROW) };

#define WORD_ROW(word) word,
static const char *const emphasis_es[] = { MF_EMPHASIS_ES(WORD_ROW) };
static const char *const emphasis_en[] = { MF_EMPHASIS_EN(WORD_ROW) };

/* Two enums, two tables: MF_FACE_STATES has 5 rows (ERROR at 4), MF_CUBE_STATES 6 (ERROR at 5), and the
 * pastel and state-face tables are indexed by the cube's. */
#define FACE_ENUM_ROW(state) MF_CHECK_FACE_##state,
enum mf_check_face_state { MF_FACE_STATES(FACE_ENUM_ROW) MF_CHECK_FACE_STATES };
#define CUBE_ENUM_ROW(state) MF_CHECK_CUBE_##state,
enum mf_check_cube_state { MF_CUBE_STATES(CUBE_ENUM_ROW) MF_CHECK_CUBE_STATES };

#define VERTEX_ROW(x, y, z) { x, y, z },
static const int vertices[][3] = { MF_CUBE_VERTICES(VERTEX_ROW) };

#define FACE_ROW(a, b, c, d, nx, ny, nz) { a, b, c, d, nx, ny, nz },
static const int faces[][7] = { MF_CUBE_FACES(FACE_ROW) };

#define COUNT(array) ((int)(sizeof (array) / sizeof (array)[0]))

/* C99 static assert: a negative array size when the pastel table is not one row per cube state. */
typedef char pastel_has_a_row_per_cube_state[COUNT(pastel) == MF_CHECK_CUBE_STATES ? 1 : -1];
typedef char state_glyph_has_a_row_per_cube_state[COUNT(state_glyph) == MF_CHECK_CUBE_STATES ? 1 : -1];

int main(void)
{
    int bad = 0;
    bad |= COUNT(expressions) != MF_EXPRESSION_COUNT;
    bad |= COUNT(pastel) != MF_CUBE_STATE_COUNT || COUNT(state_glyph) != MF_CUBE_STATE_COUNT;
    bad |= COUNT(state_faces) != MF_STATE_FACE_COUNT;
    bad |= COUNT(emphasis_es) != MF_EMPHASIS_ES_COUNT || COUNT(emphasis_en) != MF_EMPHASIS_EN_COUNT;
    bad |= MF_CHECK_FACE_STATES != MF_FACE_STATE_COUNT;
    bad |= COUNT(vertices) != 8 || COUNT(faces) != 6;
    /* Read every table, not only its size: clang drops (and warns about) an array only sizeof reads. */
    bad |= state_faces[0] == NULL || emphasis_en[0] == NULL;
    for (int f = 0; f < COUNT(faces); f++)
        for (int corner = 0; corner < 4; corner++) bad |= faces[f][corner] < 0 || faces[f][corner] >= COUNT(vertices);
    bad |= vertices[0][0] != -1 || vertices[7][2] != 1;
    bad |= strcmp(emphasis_es[11], "s\xC3\xAD") != 0;
    bad |= pastel[0] != 0xa698ddu;
    bad |= MF_CHECK_FACE_ERROR != 4 || MF_CHECK_CUBE_ERROR != 5;
    bad |= pastel[MF_CHECK_CUBE_ERROR] != 0xec6f5cu;
    bad |= COUNT(shapes) != MF_AVATAR_SHAPE_COUNT || shapes[0].n != 0 || shapes[6].n != MF_AVATAR_MAX_SPIN_AXES;
    bad |= strcmp(expressions[0].glyph, "\xE1\xB5\x94\xE1\x97\x9C\xE1\xB5\x94") != 0;
    bad |= !(mf_check_scalars() > 0);
    printf("expressions %d, first %s, state glyph (sleeping) %s, %s\n", COUNT(expressions), expressions[0].name,
           state_glyph[MF_CHECK_CUBE_SLEEPING], bad ? "MISMATCH" : "ok");
    return bad;
}
