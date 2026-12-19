/*
 * mind_face — Mind's animated cube face as a small desktop library.
 *
 * The face is drawn on the CPU (the portable C99 renderer of the Mind watch) into an RGBA buffer the
 * library owns; the host uploads that buffer into its own texture (Metal, Vulkan, OpenGL, a bitmap)
 * and composites it over its own background. There is no GPU code in the library.
 *
 *   mind_face_config cfg = mind_face_default_config();
 *   cfg.size = 512;                                   // the face's square, in pixels
 *   mind_face *face = mind_face_create(&cfg);         // NULL: see "Limits" below
 *   every frame:
 *       if (mind_face_advance(face, dt_ms))           // the picture changed
 *           upload(mind_face_pixels(face), mind_face_width(face), mind_face_height(face),
 *                  mind_face_row_bytes(face));
 *   mind_face_destroy(face);
 *
 * PIXELS. RGBA8, 4 bytes per pixel in memory order R, G, B, A, PREMULTIPLIED alpha (each colour byte
 * is <= its alpha byte), rows top to bottom, `mind_face_row_bytes` apart. Metal: MTLPixelFormatRGBA8Unorm
 * (not the _sRGB variant: the values are sRGB-encoded and the face is composited in that space, as a
 * browser does), blending source factor One, destination factor OneMinusSourceAlpha. Vulkan:
 * VK_FORMAT_R8G8B8A8_UNORM, the same blend factors. OpenGL: GL_RGBA / GL_UNSIGNED_BYTE,
 * glBlendFunc(GL_ONE, GL_ONE_MINUS_SRC_ALPHA). Outside the cube the pixels are 0 0 0 0. Over black the
 * image is exactly the watch's own render.
 *
 * THE SQUARE. The cube at rest is 69.3% of the square wide and 76.6% tall, centred; the rest is room
 * for the head's turns, the breath and the rolls (the cube never leaves the square).
 *
 * LIMITS.
 *   - One face per process. The renderer keeps one prepared frame and its caches in file-scope state;
 *     a second mind_face_create while a face exists returns NULL and leaves the first untouched.
 *     Lifting it: either move that state (about thirty statics in mc_render.c and mc_mesh.c) into a
 *     context passed to every call, or time-share one engine between faces behind a lock, forgetting
 *     the caches (mind_cubo_invalidate) whenever another face draws (each switch then costs a full
 *     redraw of the square).
 *   - Threads: no locks inside. Call every function of a face from one thread at a time (any thread,
 *     but not two at once). The pixels are written only inside mind_face_advance; read them (upload)
 *     between two advances.
 *   - Size: 1 to MIND_FACE_MAX_SIZE pixels (2048). The mesh body (MIND_FACE_BODY_MESH) only up to
 *     MIND_FACE_MAX_MESH_SIZE (640): its triangles follow the drawn outline within 2 px there, and a
 *     larger mesh body needs a finer mesh. A request beyond a limit returns NULL.
 *   - Time: mind_face_advance clamps a step to 50 ms (as the web face): a long stall does not jump.
 *
 * Little-endian hosts only (every Mac and PC): the pixel is written as one 32-bit word.
 */
#ifndef MIND_FACE_H
#define MIND_FACE_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define MIND_FACE_MAX_SIZE 2048
#define MIND_FACE_MAX_MESH_SIZE 640
#define MIND_FACE_MAX_BLUR 16

/** Mind's state: each has its colour; idle, sleeping and error also have their own face. */
typedef enum {
    MIND_FACE_IDLE = 0,
    MIND_FACE_LISTENING,
    MIND_FACE_THINKING,
    MIND_FACE_SPEAKING,
    MIND_FACE_SLEEPING,
    MIND_FACE_ERROR
} mind_face_state;

/** The body: the flat cube with light and shade, or a triangle mesh with a fresnel sheen when it
 *  moves (since motion v2 a rounder cube than the flat one, as wide at rest). */
typedef enum { MIND_FACE_BODY_FLAT = 0, MIND_FACE_BODY_MESH } mind_face_body;

typedef struct {
    int size;               /* the square, in pixels (width = height) */
    uint32_t seed;          /* the motion's random seed: the same seed and dt sequence give the same bytes */
    mind_face_state state;  /* the state at start */
    mind_face_body body;
    int motion_blur;        /* sub-frames averaged per advance: 0 or 1 = off; up to MIND_FACE_MAX_BLUR */
} mind_face_config;

typedef struct mind_face mind_face;

/** size 512, seed 1, idle, flat body, no motion blur. */
mind_face_config mind_face_default_config(void);

/** Creates the face (the library allocates its buffers). NULL: a face already exists, a value is
 *  out of range, or memory ran out. */
mind_face *mind_face_create(const mind_face_config *config);
void mind_face_destroy(mind_face *face);

/* ── What the face does (each takes effect on the next mind_face_advance) ───────────────────── */

/** Mind's state: the cube rolls to the state's colour; speaking turns the speech mode on. */
void mind_face_set_state(mind_face *face, mind_face_state state);
/** An expression glyph, UTF-8 (three graphemes: eye, mouth, eye, e.g. "^_^"): the cube rolls and the
 *  face is swapped halfway. Returns 0 (nothing changes) when it cannot be drawn. */
int mind_face_set_expression(mind_face *face, const char *utf8);
/** The built-in expressions (79): their glyph and a short name, by index; NULL past the end. */
int mind_face_expression_count(void);
const char *mind_face_expression(int index, const char **name);

/** The mouth says a word, phoneme by phoneme (`full_text`: the text so far, which may also give a
 *  head gesture while speaking); word NULL closes the mouth. */
void mind_face_say(mind_face *face, const char *word, const char *full_text);
/** A word for the head gestures only (the mouth stays on the level driver). */
void mind_face_word(mind_face *face, const char *word, const char *full_text);
/** The mouth from an audio level, 0..1 (the voice's envelope), as often as you have it; a negative
 *  level ends the level driver and the mouth closes. */
void mind_face_set_level(mind_face *face, float level);
/** Pseudo-words until turned off (talking without audio). */
void mind_face_babble(mind_face *face, int on);
/** Look at a point: x right, y down, -1..1 of the square (held 2.5 s after the last call). */
void mind_face_look_at(mind_face *face, float nx, float ny);
/** A blink on the next frame. */
void mind_face_blink(mind_face *face);
/** The loader's steady tumble, on or off. */
void mind_face_set_spin(mind_face *face, int on);

/** The avatar's body shapes (the library's AVATAR_SHAPES, append-only): 0 the cube, 1 bola, 2 cojin,
 *  3 malvavisco, 4 gominola, 5 gota, 6 nube, 7 konpeito, 8 tetra, 9 piramide, 10 prismatri,
 *  11 prismahex, 12 octaedro, 13 tetrakonpeito. */
#define MIND_FACE_AVATAR_COUNT 14
/** The body's shape from the next frame on, with no transition, with its own turns (the cube and
 *  cojín roll; the others go once round on a state change and hop on a face change) and face layout.
 *  Every shape but the cube is a mesh (level 4: 2,562 vertices), so it needs a size up to
 *  MIND_FACE_MAX_MESH_SIZE; the cube keeps the body the face was created with. Its work memory is
 *  allocated on the first such call (bare, or dressed after a head or neck accessory), once. A shape this library does not know (a newer server's)
 *  is the cube, and returns 1. Returns 0 (nothing changes) when the face is too large for a mesh or
 *  memory ran out. */
int mind_face_set_avatar(mind_face *face, int shape);
/** The accessories (the library's AVATAR_ACCESSORIES, append-only): 0 copa, 1 gorro, 2 boina, 3 corona,
 *  4 lazo, 5 brote, 6 gafas, 7 gafasdesol, 8 monoculo, 9 manillar, 10 morsa, 11 bigotito, 12 pajarita,
 *  13 bufanda. The slots: 0 head, 1 eyes, 2 face, 3 neck. */
#define MIND_FACE_ACCESSORY_COUNT 14
/** What the face wears in a slot: an accessory's index (mind_cubo_accessory_index finds it by id), or -1
 *  for none; `rgb` is its main colour 0xRRGGBB, or 0xffffffff for its own. Returns 0, and changes
 *  nothing, for a slot or an index that does not exist or belongs to another slot. The eyes and face
 *  slots are drawn (glasses, sunglasses, a monocle; a moustache, which lowers the mouth) and react to
 *  the face. The head and neck slots (hats, the bow, the sprout; the bow tie, the scarf) are drawn with
 *  a mesh body (MIND_FACE_BODY_MESH, or any shape of mind_face_set_avatar) and ride its turns; the flat
 *  cube shows none. A head accessory zooms the whole face out to 0.8, a little lower, to make room. The
 *  first head or neck accessory grows the mesh's work memory to hold them (mind_cubo_avatar_work_size),
 *  once; returns 0, and changes nothing, when memory ran out. */
int mind_face_set_accessory(mind_face *face, int slot, int index, uint32_t rgb);
/** Every accessory takes the body's colour instead of its own. */
void mind_face_set_accessory_tint(mind_face *face, int on);
/** The state colours, in mind_face_state order: each state's body and its dark-mode accent, 0xRRGGBB
 *  (NULL: the cube's pastels). The body shows its state's new colour at once. */
void mind_face_set_palette(mind_face *face, const uint32_t body[6], const uint32_t accent[6]);
/** Motion blur: `samples` sub-frames spread over each advance's dt and averaged (premultiplied).
 *  0 or 1 = off. Returns 0 when out of range or out of memory (the setting is then unchanged). */
int mind_face_set_motion_blur(mind_face *face, int samples);

/* ── Frames ───────────────────────────────────────────────────────────────────────────────── */

/** Moves the face on by dt milliseconds (at most 50 per call) and draws it. Returns 1 when the pixels
 *  changed; then mind_face_dirty_rect reports a rectangle (it returns 1). The first frame's is the whole
 *  square, so uploading only the rectangle also fills a new texture. */
int mind_face_advance(mind_face *face, float dt_ms);

const uint8_t *mind_face_pixels(const mind_face *face);
int mind_face_width(const mind_face *face);
int mind_face_height(const mind_face *face);
size_t mind_face_row_bytes(const mind_face *face);
/** The rectangle the last advance changed (x, y, width, height), to upload only that. Returns 0 when
 *  nothing changed. */
int mind_face_dirty_rect(const mind_face *face, int *x, int *y, int *width, int *height);

#ifdef __cplusplus
}
#endif

#endif /* MIND_FACE_H */
