/* Private to the library and its tests: the engine state behind a face. Not installed. */
#ifndef MIND_FACE_INTERNAL_H
#define MIND_FACE_INTERNAL_H

#include "mind_cubo.h"
#include "mind_face.h"

#ifdef __cplusplus
extern "C" {
#endif

/** The motion a face draws (its scene and glyph after the last advance). */
const mind_cubo_anim_t *mind_face_anim(const mind_face *face);
/** The work memory the shape set draws from, in bytes (0: the flat cube, none). */
size_t mind_face_work_bytes(const mind_face *face);

#ifdef __cplusplus
}
#endif

#endif
