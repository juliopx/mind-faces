/*
 * mind_cubo — Mind's cube face (the MindFace cube of Mind's web app, private) as a portable C99
 * software renderer. No ESP-IDF or LVGL dependency in the core; no heap allocation.
 *
 * Source of truth: the mind-faces library, ts/src/cube/ (cubeView.ts,
 * cubeGeometry.ts, cubeDrawings.ts, cubeMouth.ts, cubePalette.ts, cubeRig.ts, cubeRoll.ts). Ported
 * faithfully, with one intended difference: no blur at all — the hull and the
 * shading are crisp, antialiased, flat tones. Its numbers come from the header the library
 * generates (ts/c/mind_faces.h), copied untouched into src/mind_faces.h by
 * host/sync_faces.sh; the watch's exceptions are named where they are used (mc_anim.c).
 *
 * Spaces (as in the web):
 *   - the BOX: the face's square box, 100 "box units" across, origin at its centre, y down. The
 *     cube at rest is a rounded pointy-top hexagon 69.3 units wide and 76.6 tall; the box leaves
 *     room for the head's turn, the breath and the rolls. One box unit = box_px / 100 pixels.
 *   - the FACE PLANE: 69.3% of the box, its own 100-unit viewBox; eyes in a 24-unit box at
 *     (+-24, -12) scaled 1.08, the mouth in an 18-unit box at (0, -4) scaled 1.12.
 *
 * Use:
 *   static mind_cubo_glyph_t g;   mind_cubo_glyph_set(&g, "•ᴗ•");
 *   mind_cubo_scene_t s;           mind_cubo_scene_rest(&s, MIND_CUBO_IDLE);
 *   mind_cubo_target_t t = { buf, 410, 502, 410, MIND_CUBO_RGB565 };
 *   mind_cubo_render(&s, &g, &t, mind_cubo_box_for_width(240), 205, 251);
 *
 * Or let the motion layer (mind_cubo_anim_*) drive the scene every frame.
 */
#ifndef MIND_CUBO_H
#define MIND_CUBO_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* ── States and colours (cubePalette.ts) ──────────────────────────────────────────────────── */

typedef enum {
    MIND_CUBO_IDLE = 0,
    MIND_CUBO_LISTENING,
    MIND_CUBO_THINKING,
    MIND_CUBO_SPEAKING,
    MIND_CUBO_SLEEPING,
    MIND_CUBO_ERROR,
    MIND_CUBO_STATE_COUNT
} mind_cubo_state_t;

/** The pastel of a state (#a698dd, #eebf5e, #5fb4f2, #8ec479, #a7a2c0, #ec6f5c), 0-255. */
void mind_cubo_state_rgb(mind_cubo_state_t state, float rgb[3]);
/** The features' colour for a cube colour (the web's `featureOf`): in OKLCH, the same hue, the
 *  lightness MF_FEATURE_DARKEN_L lower, the chroma the body's x MF_FEATURE_CHROMA_GAIN, at most
 *  MF_FEATURE_MAX_CHROMA and MF_FEATURE_GAMUT_SHARE of what sRGB holds there. 0-255, unrounded. */
void mind_cubo_feature_rgb(const float rgb[3], float out[3]);
/** The default face of a state in the web app: calma •ᴗ• (idle; listening, thinking and speaking
 *  keep the face on show, calma by default), sueño -.- (sleeping), noqueado x_x (error). UTF-8. */
const char *mind_cubo_state_glyph(mind_cubo_state_t state);

/* ── Glyphs (cubeDrawings.ts, cubeMouth.ts) ───────────────────────────────────────────────── */

#define MIND_CUBO_MAX_SHAPES 6   /* per part (eye or mouth) */
#define MIND_CUBO_MAX_SEGS 112   /* per part (the spiral eye 80, an open wavy mouth 71) */

/** One drawn shape: a path (segments in the part's pool) or an ellipse/circle. */
typedef struct {
    uint8_t kind;        /* 0 path, 1 ellipse (a circle is rx == ry) */
    uint8_t fill;        /* filled with the feature colour */
    uint8_t round_cap;   /* open subpaths end in round caps (joins are always round) */
    uint8_t mouth_kind;  /* mouth only: 0 static, 1 line, 2 stretch, 3 ellipse */
    uint8_t brow;        /* eyes only: the brow of an accented eye, the one shape sunglasses leave */
    float stroke;        /* stroke width, part units; 0 = no stroke */
    float cx, cy, rx, ry;
    float box[4];        /* mouth: the path's sampled box (minX, minY, maxX, maxY) */
    uint16_t seg0, nseg;
} mind_cubo_shape_t;

/** A path segment, absolute: op 'M' 'L' 'Q' 'C' 'Z'; p = control points then end point. */
typedef struct {
    char op;
    float p[6];
} mind_cubo_seg_t;

typedef struct {
    uint8_t nshapes;
    bool drawn;          /* false: the character has no drawing (the web sets it as text; not
                          * ported, nothing is drawn) */
    bool blinks;         /* eyes: an open eye closes in a blink; a line eye does not */
    float bbox[4];       /* geometry bbox, no stroke (the blink's fill-box centre) */
    mind_cubo_shape_t shapes[MIND_CUBO_MAX_SHAPES];
    uint16_t nsegs;
    mind_cubo_seg_t segs[MIND_CUBO_MAX_SEGS];
} mind_cubo_part_t;

typedef struct {
    bool parts;          /* exactly three graphemes: eye, mouth, eye */
    uint32_t version;    /* changes at every mind_cubo_glyph_set (the renderer's frame cache) */
    mind_cubo_part_t left, mouth, right;
} mind_cubo_glyph_t;

/** Prepares a glyph (UTF-8, NFC; a grapheme is a base character plus its combining marks
 *  U+0300-U+036F). Returns false when it is not three graphemes (the web then draws the whole
 *  glyph as text: not ported, nothing is drawn). Every character of the 79 default MindEmotions
 *  has a drawing. */
bool mind_cubo_glyph_set(mind_cubo_glyph_t *glyph, const char *utf8);

/* ── The scene: everything one frame draws (resolved, in drawing units) ───────────────────── */

/** The accessories a frame draws (docs/design.md, "Accessories"). The face's (the eyewear and the
 *  moustache, in front of the features): their colours and how the face moves them. The body's (a hat,
 *  a bow or a sprout on the head; a bow tie or a scarf at the neck), drawn with the body by the mesh
 *  renderer (mind_cubo_set_avatar's work memory; a custom mesh or the drawn cube shows none): their three
 *  colours and the frame they ride. mind_cubo_anim_tick fills it every frame from what the anim wears
 *  (mind_cubo_anim_set_accessory); all 0 is nothing worn. A dress built by hand (a scene of your own)
 *  must set the scale fields too: glasses[1] and moustache[2] are 1 at rest, and 0 draws the accessory
 *  with no size; its `ride` all 0 is the identity. */
typedef struct {
    uint8_t eyes, face;      /* the eyes and face slots' accessory: its MF_AVATAR_ACCESSORIES index + 1
                              * (gafas, gafasdesol, monoculo; manillar, morsa, bigotito), 0 none */
    uint8_t head, neck;      /* the head and neck slots' (copa, gorro, boina, corona, lazo, brote;
                              * pajarita, bufanda), the same way. A head accessory makes room in the
                              * view: a zoom and a drop per shape (MF_AVATAR_FRAMING) */
    float eyes_rgb[3];       /* each one's main colour, 0-255 */
    float face_rgb[3];
    float glasses[7];        /* the glasses' pose (cube/accessoryFace.ts GlassesPose): drop, scale, turn
                              * (rad), shift, each lens's tilt (rad, left, right) and the bridge's rise */
    float moustache[3];      /* the moustache's drop, turn (rad) and width (1 as drawn) */
    float sway;              /* the monocle cord's swing (-1.2 .. 1.2) */
    float head_rgb[3][3];    /* the head and neck accessories' main, dark and accent colours, 0-255 */
    float neck_rgb[3][3];
    float ride[3][3];        /* the frame the body accessories ride, between the head and their mount
                              * (cube/accessoryMount.ts): the thinking spin times the turn's wobble (and a
                              * spin's turn); all 0 is the identity, at rest */
    float track_at;          /* a roll's place on the body's track (0 .. 8, MC_ACC_TRACK_STEPS) */
    uint8_t track;           /* the track: the rest frame's axis + 1 (1, 2, 3), 0 none (at rest, or a
                              * body that does not roll) */
    uint8_t pad[3];          /* 0: the scene is compared byte by byte */
    float hat_sway[2];       /* the head accessory's sway (rad, about its own x and z axes): each part of
                              * the head and neck accessories bends with it by its baked flex; 0 0 still */
    float hat_stretch_m1;    /* the head accessory's height scale over the body's, minus 1: its lagging
                              * jiggle, drawn along its own axis at (1 + stretch_m1) x (1 + this). 0:
                              * it stretches as the body does (a scene built by hand can leave it 0) */
} mind_cubo_dress_t;

typedef struct {
    float orient[3][3];  /* the cube's orientation before the head (the roll with its wobble, the
                          * spin on its left); REST at rest */
    float head[3];       /* the drawn head, deg (rotX, rotY, rotZ; already x1.5 and soft-limited) */
    float face[3];       /* the face plane's angles, deg (the head's lagging copy) */
    float face_spin[3];  /* the loader's spin on the face (cubeRig faceSpinPose): drop (box units,
                          * down), rotY, rotZ (deg, added to the plane's turn only: the plane's
                          * place on the cube comes from `face` alone); 0 0 0 off the spin */
    float face_turn[4];  /* a turn's wobble on the face (motion v2): a unit axis (x, y, z in the cube's
                          * y-up space) and an angle (rad), on the left of the face's own turn, which
                          * it also carries round the cube; angle 0 (all 0) at rest */
    float stretch_m1;    /* the body's height scale minus 1 (a turn's jiggle, the spin's stretch): the
                          * height x (1 + stretch_m1), the width (and depth) x 1/sqrt(1 + stretch_m1), so
                          * the volume holds; about the box's centre, on screen; the face is not
                          * scaled. 0 at rest */
    float motion;        /* 0..1: light and shade (0: the flat hexagon) */
    float breath;        /* the breath's translateY, box units */
    float colour[3];     /* the cube's colour, 0-255 */
    float face_opacity;  /* the face's dip during an emotion roll, 0..1 */
    float look_l[2];     /* eye translate (saccades), face units */
    float look_r[2];
    float blink;         /* blinking eyes' scaleY: 1 open .. 0.1 closed */
    float mouth_open;    /* the mouth's aperture (cubeMouth.ts): open 0..1, press 0..1 */
    float mouth_press;
    mind_cubo_dress_t dress; /* the face accessories (a moustache also lowers the mouth); zeroed: none */
} mind_cubo_scene_t;

/** The face at rest in a state: corner-on, flat, the face centred, the mouth as drawn. */
void mind_cubo_scene_rest(mind_cubo_scene_t *scene, mind_cubo_state_t state);

/** A still pose, in MindFace's units (the web's FacePose + mouth scale, normalised). */
typedef struct {
    float rot_x, rot_y, rot_z; /* MindFace design degrees (CSS rotateX/Y/Z): the cube turns 1.5x
                                * that at amplitude 1, eased into its reach (cubeRig drawnHead) */
    float breath;              /* -1..1 of the breath's reach */
    float eye_x, eye_y;        /* saccade, -1..1 of MindFace's range (divergence applied) */
    float blink;               /* 0 open .. 1 closed (scaleY 1 .. 0.1) */
    float mouth;               /* -1 lips pressed (a labial) .. 0 rest .. 1 open (an 'a') */
    float amplitude;           /* the size's amplitude: 1 = the call's / loader's big face */
} mind_cubo_pose_t;

/** Applies a still pose to a scene (cubeView.draw's first frame: the face on the head, no
 *  motion). */
void mind_cubo_scene_pose(mind_cubo_scene_t *scene, const mind_cubo_pose_t *pose);

/* ── Rendering ────────────────────────────────────────────────────────────────────────────── */

typedef enum {
    MIND_CUBO_RGB565 = 0,      /* uint16_t, native endian */
    MIND_CUBO_RGB565_SWAPPED,  /* uint16_t, bytes swapped (SPI/QSPI panels fed raw) */
    MIND_CUBO_RGB888,          /* 3 bytes R, G, B (host tests) */
    MIND_CUBO_XRGB8888,        /* uint32_t 0xFFRRGGBB (LVGL ARGB8888 / XRGB8888) */
    MIND_CUBO_RGBA8888_PREMUL  /* 4 bytes R, G, B, A, premultiplied; the box is transparent (0 0 0 0).
                                * Only in a build with MC_ALPHA (the desktop library, desktop/): the
                                * other builds draw nothing in it (prepare returns false). The colour
                                * bytes are those of MIND_CUBO_RGB888: over black it is the same image. */
} mind_cubo_format_t;

typedef struct {
    void *buf;
    int w, h;
    int stride;                /* in pixels */
    mind_cubo_format_t format;
} mind_cubo_target_t;

/** The box size (px) that makes the cube at rest `cube_px` wide (the cube is 69.3% of the box). */
int mind_cubo_box_for_width(int cube_px);
/** The cube at rest in a box: width 69.3%, height 76.6% of box_px (the drawn body; the mesh body,
 *  rounder since motion v2, is as wide and 75.5% tall). */
int mind_cubo_cube_width(int box_px);
int mind_cubo_cube_height(int box_px);

/** Renders one frame: the box of `box_px` centred at (cx, cy) in the target becomes pure black
 *  with the cube drawn in it (clipped to the target; nothing outside the box is touched). The cube
 *  never leaves its box. */
bool mind_cubo_render(const mind_cubo_scene_t *scene, const mind_cubo_glyph_t *glyph,
                      const mind_cubo_target_t *target, int box_px, int cx, int cy);
/* Returns whether it drew: a buffer that already holds the very same frame (scene, glyph version,
 * box and place) is left as it is, for free. */

/** The breath is a pure vertical translation: this renders the frame without the breath's whole
 *  pixels and returns them in *dy for the display to apply (move the canvas by dy rows; LVGL:
 *  translate_y). The pixels are the same as `mind_cubo_render` with the full breath, shifted
 *  (translation invariance), and a frame that changes only by whole pixels of breath costs
 *  nothing. `whole_px` also drops the sub-pixel part (quiet mode: the breath moves in 1-px steps,
 *  a small look change for battery). Returns whether it drew. */
bool mind_cubo_render_breath(const mind_cubo_scene_t *scene, const mind_cubo_glyph_t *glyph,
                             const mind_cubo_target_t *target, int box_px, int cx, int cy,
                             bool whole_px, int *dy);

/** The same in two steps, to split the rows between tasks (both cores): prepare once (geometry,
 *  flattening, binning; one prepared frame per process; false: nothing to draw, the buffer holds
 *  this frame), then render ALL its rows, once each, as disjoint ranges [y0, y1) (in any order: the
 *  blocks may be taken on demand) or interleaved slices, concurrently. `mind_cubo_render` = prepare + all rows. */
bool mind_cubo_prepare(const mind_cubo_scene_t *scene, const mind_cubo_glyph_t *glyph,
                       const mind_cubo_target_t *target, int box_px, int cx, int cy);
bool mind_cubo_prepare_breath(const mind_cubo_scene_t *scene, const mind_cubo_glyph_t *glyph,
                              const mind_cubo_target_t *target, int box_px, int cx, int cy,
                              bool whole_px, int *dy);
void mind_cubo_render_rows(const mind_cubo_target_t *target, int y0, int y1);
/** The rectangle [x0, x1) x [y0, y1) the last rendered frame drew in `target` (all else is black).
 *  False when nothing was drawn or the target is not the last prepared one. */
bool mind_cubo_bounds(const mind_cubo_target_t *target, int *x0, int *y0, int *x1, int *y1);
/** The rows y = slice (mod nslices) of the prepared frame: interleaved slices balance the work
 *  between cores (the face lies in the cube's upper half). */
void mind_cubo_render_slice(const mind_cubo_target_t *target, int slice, int nslices);

/** The rows the prepared frame draws, [*y0, *y1): all of the box's, or fewer. When the target's buffer
 *  holds a frame with the same body (the scenes differ only in the face: its plane's angles, the
 *  eyes, the mouth, its accessories), only the pixels under the shapes of the face that changed are
 *  drawn again (on each row, the columns of those shapes' boxes), and the rest of the buffer is left
 *  as it is: the same pixels as drawing every row. The rows functions skip the others by themselves;
 *  this is for sharing the work out. False: no frame is prepared for this target. */
bool mind_cubo_frame_rows(const mind_cubo_target_t *target, int *y0, int *y1);

/** Draft frames (opt-in; off by default). While on, `mind_cubo_prepare` prepares a draft: the rows
 *  functions draw the frame at half its size (at the box's top left corner), and
 *  `mind_cubo_finish` stretches it over the box: each pixel becomes two by two, itself and its means
 *  with the next one, the one below and the four (a bilinear filter), in place. For the frames of a
 *  fast move, where the eye does not tell a sharp picture from a soft one. `mind_cubo_frame_rows`
 *  and the rows functions keep speaking of the box's rows: rows 2j and 2j + 1 stand for the draft's
 *  row j. A buffer left with a draft counts as holding no frame, so the next frame that is not a
 *  draft draws it whole. Only for an even box that lies whole inside the target (and no larger than
 *  the engine records, 640 px unless built for more): any other frame is drawn whole.
 *  `mind_cubo_swap_set_draft` turns this on and off by how fast the drawing moves. */
void mind_cubo_set_draft(bool on);
/** After all the rows of a frame, before it is shown or its bounds are asked for: stretches a draft
 *  over its box. Nothing for a frame that is not a draft. `mind_cubo_render` and
 *  `mind_cubo_swap_present` call it, and so does the next `mind_cubo_prepare` if nobody did. */
void mind_cubo_finish(const mind_cubo_target_t *target);

/** Where the frames two buffers hold differ, as a box [*x0, *x1) x [*y0, *y1) (empty, all 0: nowhere),
 *  when they were drawn for the same view and hold the same body, so only shapes of the face differ.
 *  False: not known (other bodies, another view, a buffer never drawn): take it all to differ. For
 *  showing a new frame by sending only what changed (`mind_cubo_swap_present` does). */
bool mind_cubo_frames_differ(const mind_cubo_target_t *a, const mind_cubo_target_t *b, int *x0, int *y0, int *x1, int *y1);
/** A helper for the preparation (optional; a second core): with one, `mind_cubo_prepare` has it prepare
 *  the face while the caller prepares the body, and the frame is the same to the pixel. `run(fn, arg)`
 *  starts `fn(arg)` on another thread and returns at once; `wait()` returns once that call has ended (it
 *  may itself call `fn(arg)` if the thread never started it). `mind_cubo_prepare` calls `wait` once for
 *  every `run`, before it returns. Both NULL (the default): no helper. Set it while no frame is being
 *  prepared. */
typedef void (*mind_cubo_job_t)(void *arg);
void mind_cubo_set_helper(void (*run)(mind_cubo_job_t fn, void *arg), void (*wait)(void));

/** The renderer remembers, per target buffer (two), which pixels of the box it drew, and only
 *  blackens again where the cube was: the box must stay as it left it. Call this after anything
 *  else drew into the box (or to force a full clear on the next frame). */
void mind_cubo_invalidate(void);

/** Spans (on unless built with MC_SPANS=0): the rows skip, as runs, the pixels away from the
 *  features' edges and the hull's rounded corners. The pixels are the same either way (only the
 *  time changes); read at the next prepare. */
void mind_cubo_set_spans(bool on);

/** Whether the target's buffer already holds this very frame (as `mind_cubo_prepare_breath` would
 *  find it), without preparing anything; *dy as there. */
bool mind_cubo_holds_breath(const mind_cubo_scene_t *scene, const mind_cubo_glyph_t *glyph,
                            const mind_cubo_target_t *target, int box_px, int cx, int cy,
                            bool whole_px, int *dy);

/** Two black buffers of the same size, the box filling them: each frame is drawn in the hidden one
 *  and shown by switching, with no copy. Draw: `prepare`, and when it returns true render all the
 *  rows of `t[!shown]`; then, with the display locked, `present`. The screen shows `t[shown]` moved
 *  down `dy` rows (black where that leaves nothing), and only `present` changes the two. */
typedef struct {
    mind_cubo_target_t t[2];
    int shown, dy;
    int next, next_dy;         /* what the next present does */
    bool known[2];
    int bounds[2][4];          /* what each buffer holds, the breath's whole rows apart */
    float hold;                /* mind_cubo_swap_set_hold */
    bool posed;
    mind_cubo_scene_t pose;    /* the last body drawn (its breath's part of a pixel in it) */
    float draft;               /* mind_cubo_swap_set_draft */
    bool seen;
    mind_cubo_scene_t last;    /* the last frame's scene */
} mind_cubo_swap_t;
void mind_cubo_swap_init(mind_cubo_swap_t *sw, void *buf0, void *buf1, int w, int h, int stride,
                         mind_cubo_format_t format);
bool mind_cubo_swap_prepare(mind_cubo_swap_t *sw, const mind_cubo_scene_t *scene, const mind_cubo_glyph_t *glyph,
                            bool whole_px);
/** Holds the pose (opt-in; 0, the default: off). The idle drift moves the whole drawing a fraction of a
 *  pixel a frame, and every such frame costs a whole redraw. With a hold of `px` pixels the body (and
 *  the face's plane, and what the accessories ride) stays as last drawn while no point of it would be
 *  more than `px` from where it belongs; only then is it drawn again, where it belongs. The eyes, the
 *  mouth and a moustache follow at every frame over the held body, so those frames draw and show only
 *  their rows (`mind_cubo_frame_rows`); the breath moves by whole rows meanwhile. A small change of
 *  look: the drift advances in steps of at most `px` (a third of a pixel is not seen). */
void mind_cubo_swap_set_hold(mind_cubo_swap_t *sw, float px);
/** Draft frames while the drawing moves fast (opt-in; 0, the default: never). A frame whose pose is
 *  more than `px` pixels from the last frame's is drawn as a draft (`mind_cubo_set_draft`: at half its
 *  size, stretched with a bilinear filter), and the first frame after the move is drawn whole. A
 *  turning head at half its size is hard to tell from a sharp one on a small, dense screen, and it
 *  turns at half as many frames a second again. */
void mind_cubo_swap_set_draft(mind_cubo_swap_t *sw, float px);
/** Whether `present` has anything to do. */
bool mind_cubo_swap_pending(const mind_cubo_swap_t *sw);
/** Switches; the rectangle [x0, x1) x [y0, y1) that changed on the screen. False: nothing did. */
bool mind_cubo_swap_present(mind_cubo_swap_t *sw, int area[4]);

/* ── The body as a 3D mesh ────────────────────────────────────────────────────────────────── */

/** A body: a closed surface of triangles. Loaded once (the tables are read every frame and must
 *  outlive it); what changes per frame is only how it is turned. Box units, y up, z towards the
 *  viewer, the centre at the origin. */
typedef struct {
    uint16_t nverts, ntris;
    const float *pos;      /* nverts x 3 */
    const float *nrm;      /* nverts x 3, unit: the surface's direction at each vertex */
    const uint16_t *tri;   /* ntris x 3, counter-clockwise seen from outside */
    const uint16_t *adj;   /* ntris x 3: the triangle across the edge from corner i to corner i + 1 */
} mind_cubo_mesh_t;

/** Mind's cube as a mesh: a rounder cube than the drawn one (motion v2: the shapes
 *  prototype's core 0.137 to radius 0.14 for the drawn cube's 0.167 to 0.11), as wide at rest. */
const mind_cubo_mesh_t *mind_cubo_mesh_cube(void);
/** The work memory a mesh needs: its vertices and triangles as one frame sees them, the triangles
 *  of each band of rows (room for the largest box a mesh is drawn in, 640 px), the body's colours
 *  (the 16-bit dither table among them) and a row of cells for each of the two tasks that may draw
 *  rows at once. The same at every box: the watch's cube is 36,604 bytes, at 404 px too; the desktop
 *  library's (MC_AVATAR_LEVEL 4) 229,624. It
 *  grows with the mesh, about 77 bytes per triangle and 5 per vertex over a fixed 13 KB. */
size_t mind_cubo_mesh_work_size(const mind_cubo_mesh_t *mesh);
/** Draws the cube's body from a mesh instead of its flat faces (for another shape, see
 *  mind_cubo_set_avatar: this one always gives the face the cube's layout, so a mesh that is not a cube
 *  is drawn as MIND_CUBO_AVATAR_CUSTOM, which no motion agrees with): the colour is flat while it is
 *  still and, the more it moves (the scene's `motion`), the more of a fresnel sheen it takes: what
 *  faces the viewer keeps the colour, what turns edge-on pales. The face is drawn in front, as
 *  before. `work` (4-byte aligned, the caller's, kept while the mesh is set) is read by every row:
 *  the faster the memory, the faster the frame. NULL: the cube as before. Call it while no frame is
 *  being drawn. With a mesh, up to two tasks draw rows at once with their rows of cells there; a
 *  third at the same time puts its row on its own stack (2 bytes per pixel of the box). */
void mind_cubo_set_mesh(const mind_cubo_mesh_t *mesh, void *work, size_t work_bytes);

/* ── Avatars (docs/design.md): the body's shape ───────────────────────────────────────────── */

/** The approved shapes (MF_AVATAR_SHAPES, the library's AVATAR_SHAPES, append-only): 0 cubo, 1 bola,
 *  2 cojin, 3 malvavisco, 4 gominola, 5 gota, 6 nube, 7 konpeito, 8 tetra, 9 piramide, 10 prismatri,
 *  11 prismahex, 12 octaedro, 13 tetrakonpeito. */
#define MIND_CUBO_AVATAR_COUNT 14
/** The shape set by mind_cubo_set_avatar (mind_cubo_anim.h: it sets the motion's and the renderer's
 *  together). A shape's index from its id ("nube"; ASCII, any case), -1 when this build does not know
 *  it (a newer server's: mind_cubo_set_avatar then draws the cube). */
int mind_cubo_avatar_index(const char *id);
/** A shape's id ("nube"), NULL out of range. */
const char *mind_cubo_avatar_name(int shape);
/** The mesh a shape is drawn with: its baked mesh at this build's level (3 on the watch, 642 vertices
 *  and 1,280 triangles in flash; 4 in the desktop library); for the cube, the hand-built cube
 *  (mind_cubo_mesh_cube), unless the build sets MC_AVATAR_BAKED_CUBE. NULL out of range. */
const mind_cubo_mesh_t *mind_cubo_avatar_mesh(int shape);
/** The baked mesh itself, the cube's included (the S3 bench weighs it against the hand-built one). */
const mind_cubo_mesh_t *mind_cubo_avatar_baked_mesh(int shape);
/** Whether a shape hides parts of itself when it turns (cojín, nube, konpeito, tetra konpeito): it is
 *  drawn with a depth per pixel of its row, and that needs a little more work memory. */
bool mind_cubo_avatar_self_hiding(int shape);
/** The work memory any shape fits in wearing any body accessories (the largest mesh with its depth, and
 *  room for the largest head and neck accessories and their tones): allocate it once (PSRAM on the
 *  watch) and give it to every mind_cubo_set_avatar. Level 3: 177,364 bytes (the host tests hold it). */
size_t mind_cubo_avatar_work_size(void);
/** The work memory any shape fits in bare: with it mind_cubo_set_avatar draws every shape, without its
 *  body accessories (a dress is ignored, the view not zoomed). Level 3: 122,716 bytes (the host tests
 *  hold it). Grow it to mind_cubo_avatar_work_size and call mind_cubo_set_avatar again to dress. */
size_t mind_cubo_avatar_work_size_bare(void);
/** A second, faster memory for a mesh body (optional; none by default). Where the work memory is slow
 *  (an ESP32-S3's PSRAM, read through a small cache that the screen's refresh fights for), the tables
 *  the rows read the most can live in a smaller, faster one (internal RAM): the rows' scratch and the
 *  vertices, which `mind_cubo_fast_memory_size()` bytes hold for any shape wearing anything (19,452
 *  at level 3; the host tests hold it) and which give most of the gain; then, if it is larger, the
 *  colours (10 KB more) and the triangles (68 KB more). Each table moves whole, in that order, if it
 *  still fits; the rest stay in the work memory, which is given as large as without this. The frames
 *  are the same, pixel for pixel. It takes effect at the next `mind_cubo_set_avatar` or
 *  `mind_cubo_set_mesh`: call it before them, keep the memory while a mesh is set, and set the mesh
 *  again after changing it. NULL or 0 bytes: none. */
void mind_cubo_set_fast_memory(void *mem, size_t bytes);
size_t mind_cubo_fast_memory_size(void);
/** The shape the renderer draws (mind_cubo_set_avatar's), or MIND_CUBO_AVATAR_CUSTOM after
 *  mind_cubo_set_mesh with a mesh that is not a cube. */
#define MIND_CUBO_AVATAR_CUSTOM (-1)
int mind_cubo_avatar_drawn(void);

/* ── Avatar accessories (docs/design.md, "Accessories"): the catalogue ──────────────────────── */

/** The accessories (MF_AVATAR_ACCESSORIES, the library's AVATAR_ACCESSORIES, append-only): 0 copa, 1 gorro,
 *  2 boina, 3 corona, 4 lazo, 5 brote, 6 gafas, 7 gafasdesol, 8 monoculo, 9 manillar, 10 morsa, 11 bigotito,
 *  12 pajarita, 13 bufanda. A compile-time check holds the count to the generated table. */
#define MIND_CUBO_ACCESSORY_COUNT 14
/** Where an accessory is worn (ACCESSORY_SLOTS): a Mind wears at most one accessory per slot. */
typedef enum { MIND_CUBO_SLOT_HEAD, MIND_CUBO_SLOT_EYES, MIND_CUBO_SLOT_FACE, MIND_CUBO_SLOT_NECK, MIND_CUBO_SLOT_COUNT } mind_cubo_slot_t;
/** An accessory's index from its id ("gafasdesol"; ASCII, any case), -1 when this build does not know it. */
int mind_cubo_accessory_index(const char *id);
/** An accessory's id, NULL out of range. */
const char *mind_cubo_accessory_name(int index);
/** The slot an accessory is worn in, -1 out of range. */
int mind_cubo_accessory_slot(int index);

/* ── Math helpers (cubeGeometry.ts), for callers that build scenes themselves ─────────────── */

/** Corner-on: a vertex at the top, the view down the body diagonal. */
void mind_cubo_rest_matrix(float m[3][3]);
/** Rodrigues' rotation by `angle` radians about a unit axis. */
void mind_cubo_rot_axis(const float axis[3], float angle, float m[3][3]);
/** out = a * b (out may alias neither). */
void mind_cubo_mat_mul(const float a[3][3], const float b[3][3], float out[3][3]);
/** The face while the loader spins (cubeRig faceSpinPose), at the phase p of the spin's turn (0..1,
 *  0 at corner-on, where the spin starts): out = {drop (box units, down), rotY, rotZ (deg)}. With
 *  dip = (1 - cos 2pi p) / 2 and wobble = sin 2pi p * dip / (sqrt3/2 * 3/4) (its peak, at p = 1/3,
 *  is 1): drop 6.3 dip, rotY -14 wobble, rotZ -4.2 wobble. Periodic; 0 0 0 at p = 0. */
void mind_cubo_face_spin(float phase, float out[3]);
/** The roll's ease (cubic in-out) and its motion at progress p for an angle and a length (ms). */
float mind_cubo_roll_ease(float p);
float mind_cubo_roll_motion(float p, float angle, float ms);

/** Motion v2 (cubeGeometry.ts): every turn a little different. A turn draws
 *  MIND_CUBO_TURN_DRAWS uniforms in [0, 1) after its own three, in this order: the jiggle's size,
 *  its sign, its waves; the wobble axis's height z and azimuth; the wobble's size, its sign; the
 *  harmonic; the length (drawTurnVariation). */
#define MIND_CUBO_TURN_DRAWS 9
typedef struct {
    float jiggle;        /* e: the jiggle's size, signed */
    int waves;           /* n: 4, 5 or 6 */
    float axis[3];       /* the wobble's unit axis (world, y up) */
    float wobble;        /* a: its amplitude, rad, signed */
    float harmonic;      /* h: its third harmonic */
    float length;        /* the factor on the turn's length */
} mind_cubo_turn_variation_t;
void mind_cubo_turn_variation(const float u[MIND_CUBO_TURN_DRAWS], mind_cubo_turn_variation_t *v);
/** The wobble's angle (rad) at progress p: a (sin pi p + h sin 3 pi p); 0 at p <= 0 and p >= 1. It
 *  turns the body on the left of its orientation, and the face by 0.6 of it, about `axis`. */
float mind_cubo_turn_wobble(const mind_cubo_turn_variation_t *v, float p);
/** The jiggle at progress p, as the scene's `stretch` (height scale minus 1):
 *  e sin(n pi p) (1 - p)^1.1; 0 at p <= 0 and p >= 1. */
float mind_cubo_turn_stretch(const mind_cubo_turn_variation_t *v, float p);
/** The thinking spin after t ms of spin (cubeGeometry.ts spinMatrix): the turn 2 pi (t / 5000 mod 1)
 *  about the drifting axis (0.35 + 0.2 sin(t/1900), 1, 0.3 + 0.2 cos(t/2700)), normalised; applied
 *  on the left of the orientation. The identity at every whole turn. And its stretch, as the
 *  scene's: 0.035 sin(4 pi phase). */
void mind_cubo_spin_turn(float t_ms, float m[3][3]);
float mind_cubo_spin_stretch(float t_ms);

/* ── Motion (faceMotion.ts, faceLoop.ts, cubeRoll.ts, cubeRig.ts, mouth from a level) ──────── */

#include "mind_cubo_anim.h"

#ifdef __cplusplus
}
#endif

#endif /* MIND_CUBO_H */
