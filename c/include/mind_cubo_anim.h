/*
 * mind_cubo motion: the web cube's animation, per frame (included by mind_cubo.h).
 *
 * Ported from the mind-faces library (ts/src/core and ts/src/cube; its
 * numbers from src/mind_faces.h, generated there): faceMotion.ts (MindFace's motion: blinks, double
 * blinks, saccades with divergence, the ambient head moves with their arcs and micro-corrections,
 * the micro-drift, the breath, look-at-camera, the pointer follow, the speech mode and its head
 * gestures — speechGestures.ts), mouth.ts (the phoneme mouth: a spoken word, or the babble),
 * faceLoop.ts (what a state change does to the motion: the speaking dwell, the blink, the look at
 * the camera, the knock), cubeRoll.ts (the rolls between states and emotions: colour mix, the face
 * swapped halfway with its dip, the speaking dwell, the wake; motion v2: each turn's varied length,
 * its wobble, the elastic jiggle and the face riding the wobble, drawn from the seed in the library's
 * order; and the thinking spin, CubeSpin: the drifting axis, the stretch twice a turn, the last turn
 * finished when it stops) and cubeView.ts draw (the sleeping posture, the 1.5x head eased into its
 * reach, the face lagging behind the head, volume and shade from the angular speed, the slower breath
 * asleep, the wake blink).
 *
 * Port additions for the watch: an audio-level mouth driver (`mind_cubo_anim_set_level`), and the
 * state faces chosen here (calma for idle, sueño asleep, noqueado on error) instead of the app's
 * mood store. Not ported: the size calibration and motion floors (the watch face is the big face,
 * amplitude 1), reduced motion, tab visibility.
 *
 *   static mind_cubo_anim_t anim;
 *   mind_cubo_anim_init(&anim, MIND_CUBO_IDLE, esp_random());
 *   every frame: mind_cubo_anim_tick(&anim, dt_ms);
 *                mind_cubo_render(mind_cubo_anim_scene(&anim), mind_cubo_anim_glyph(&anim), ...);
 */
#ifndef MIND_CUBO_ANIM_H
#define MIND_CUBO_ANIM_H

#define MIND_CUBO_GLYPH_BYTES 32
#define MIND_CUBO_WORD_BYTES 48

typedef struct {
    float target_x, target_y, target_z, duration, start, sx, sy, sz;
} mind_cubo_gesture_t;

/** All of the motion's state; plain data, allocate it statically. The flags are bytes, gathered at the
 *  end of their group, so the avatar's shape and palette (block D) cost the watch no RAM: the struct is
 *  smaller than before them. */
typedef struct mind_cubo_anim {
    uint32_t rng;
    float amplitude;

    /* faceMotion.ts */
    float clock;
    float next_blink, blink_start, eye_scale;
    float eye_x, eye_y, eye_tx, eye_ty, next_saccade, saccade_speed;
    float head_x, head_y, head_z, head_sx, head_sy, head_tx, head_ty;
    float move_start, dur_x, dur_y, next_move, arc_x, arc_y;
    float drift[4];
    mind_cubo_gesture_t queue[2];
    mind_cubo_gesture_t gesture;
    float speech_base_x, speech_base_y, tilt;
    int words_since;
    float follow_x, follow_y, follow_until;
    float breath_phase, breath_rate;
    uint8_t knocked;
    uint8_t blink_phase;      /* 0 idle, 1 closing, 2 closed, 3 opening */
    uint8_t double_blink, correction, speaking, nqueue, has_gesture, following;
    char last_punct;

    /* mouth.ts (+ the level driver) */
    uint8_t mouth_active, babbling, level_mode;
    uint8_t seq_len, seq_pos; /* <= MIND_CUBO_WORD_BYTES */
    uint32_t seq[MIND_CUBO_WORD_BYTES];
    float char_end, mouth_target, mouth_scale;

    /* faceLoop.ts */
    mind_cubo_state_t face_state;      /* the motion's state (after the speaking dwell) */
    mind_cubo_state_t shown_state;     /* the state asked for */
    float pending_at;

    /* cubeRoll.ts */
    float base[3][3];
    float turn_start, turn_ms, turn_axis[3], turn_angle, turn_from[3], turn_to[3], turn_face_from;
    mind_cubo_turn_variation_t turn_var;   /* its wobble, jiggle and length (motion v2) */
    char turn_face[MIND_CUBO_GLYPH_BYTES];
    mind_cubo_state_t roll_state;      /* the cube's state (its colour) */
    float colour[3];
    char glyph_now[MIND_CUBO_GLYPH_BYTES];
    mind_cubo_state_t target_state;
    char target_glyph[MIND_CUBO_GLYPH_BYTES];
    float leaving_at;
    uint8_t pending, turning, turn_has_face, turn_swapped, turn_wakes, leaving, woke;
    uint8_t turn_from_state;           /* the state whose colour (and accent) the running turn leaves */
    uint8_t avatar;                    /* the body's shape: a row of MF_AVATAR_SHAPES (0, the cube) */
    /* The palette (mind_cubo_anim_set_palette): per state, in MF_CUBE_STATES order, the body (0..5)
     * and the dark-mode accent (6..11), 0xRRGGBB. */
    uint8_t palette[2 * MIND_CUBO_STATE_COUNT][3];
    /* The accessories (mind_cubo_anim_set_accessory), per slot: its index + 1 (0: none), its own main colour
     * 0xRRGGBB (used when its bit is set in accessory_custom), and whether they take the body's colour. */
    uint8_t accessory[MIND_CUBO_SLOT_COUNT];
    uint8_t accessory_rgb[MIND_CUBO_SLOT_COUNT][3];
    uint8_t accessory_custom, accessory_tint;
    /* The face accessories' springs (mc_accface.c, FaceAccessoryMotion): position and velocity of the
     * glasses' seven, the moustache's three and the monocle cord; the face's turn last seen; whether the
     * springs are set (0: back to rest at the next frame dressed) and whether a turn was seen. */
    float acc_spring[11][2];
    float acc_last_y;
    uint8_t acc_live, acc_seen;
    /* The head accessory's sway (mc_accessory.c, AccessorySway): its springs about x and z (position,
     * velocity), its anchor's last three places, the ms between them and how many are in. */
    float sway_spring[2][2];
    float sway_hist[3][3];
    float sway_dt[2];
    uint8_t sway_n;
    /* The lag a landed turn left the head accessory (accessoryMotion.ts hatLagLeft): its stretch minus 1
     * at the lagged landing progress, the clock it landed at and the turn's length (0: none). */
    float hat_left, hat_left_at, hat_left_ms;

    /* cubeView.ts draw */
    float sleep_head, sleep_eyes;
    float last_design[3], face[3];
    float spin_clock;          /* ms into the spin's current turn, [0, 5000); 0 at rest. Turned off, the
                                * spin finishes this turn and stops (motion v2) */
    float spin_drift[2];       /* ms of spin for the axis's drift, wrapped at 2 pi x 1900 and 2 pi x 2700 */
    float spin_face[3];        /* the face's drop and wobble from the spin (faceSpinPose at the phase) */
    float sleep_look;          /* 0..1: looks down as it falls asleep (0 = as on the web) */
    uint8_t has_last;
    uint8_t spinning;          /* the spin is asked for */
    uint8_t quiet;

    char mounted[MIND_CUBO_GLYPH_BYTES];
    mind_cubo_glyph_t glyph;
    mind_cubo_scene_t scene;
} mind_cubo_anim_t;

/** Starts the motion at rest in a state, with that state's face; any seed (0 is fine). The cube and
 *  the default palette: set the avatar (mind_cubo_set_avatar, again after every init) and the palette
 *  after it. */
void mind_cubo_anim_init(mind_cubo_anim_t *anim, mind_cubo_state_t state, uint32_t seed);

/* ── The avatar (docs/design.md): one body shape and one set of state colours per Mind ─────────── */

/** The body's shape, set once for the motion and the renderer together, from the next frame on, with
 *  no transition (call it while no frame is being drawn: under the display lock). `shape` is a row of
 *  MF_AVATAR_SHAPES (MIND_CUBO_AVATAR_COUNT of them, mind_cubo_avatar_index); one this build does not
 *  know (a newer server's) draws the cube, and that is a success.
 *  - The renderer: the shape's mesh into `work` (mind_cubo_avatar_work_size bytes fit any shape; the
 *    caller's, kept while the shape is drawn; no allocation) and its face layout (the face plane's
 *    scale, drop and depth; the cube's is today's). The cube with no work memory is the cube drawn
 *    flat.
 *  - The motion (`anim`; NULL for a caller that builds its scenes itself): its rest pose and its turns.
 *    The cube and cojín roll a quarter (or half) turn about their own axes; every other shape goes
 *    once round about one of its axes (world axes, jittered) when the state changes, and hops when
 *    only the face changes (the motion design's turn: the same wobble, jiggle and length, drawn from the seed
 *    in the library's order). A turn under way stops where it is going (its colour and its face), and
 *    the body stands at the new shape's rest pose.
 *  False, and nothing changes (neither the motion nor the renderer): `work` is too small (or NULL) for
 *  a shape that needs a mesh. */
bool mind_cubo_set_avatar(mind_cubo_anim_t *anim, int shape, void *work, size_t work_bytes);
/** Whether the renderer draws the motion's shape (a debug check: they differ only if the motion was
 *  re-initialised, or mind_cubo_set_mesh drew another mesh, after mind_cubo_set_avatar). */
bool mind_cubo_avatar_agrees(const mind_cubo_anim_t *anim);
/** The state colours: per state, in the state enum's order (idle, listening, thinking, speaking,
 *  sleeping, error), the body's colour and the dark-mode accent, 0xRRGGBB (what the app's palette.ts
 *  derives; the watch derives none). NULL: the default (MF_AVATAR_DEFAULT_PALETTE, the cube's pastels).
 *  The body shows the new colour of its state at once; the next state turn mixes the new palette's. */
void mind_cubo_anim_set_palette(mind_cubo_anim_t *anim, const uint32_t body[MIND_CUBO_STATE_COUNT],
                                const uint32_t accent[MIND_CUBO_STATE_COUNT]);
/* ── The accessories (docs/design.md): what a Mind wears; the eyes and face slots are drawn ─────── */

/** `rgb` of mind_cubo_anim_set_accessory: the accessory's own main colour. */
#define MIND_CUBO_DEFAULT_COLOUR 0xffffffffu
/** Puts an accessory on in its slot (replacing what was there), or takes the slot's off with `index` -1.
 *  `index` is a row of MF_AVATAR_ACCESSORIES (mind_cubo_accessory_index); `rgb` is its main colour,
 *  0xRRGGBB, or MIND_CUBO_DEFAULT_COLOUR. False, and nothing changes, for a slot out of range, an index
 *  out of range (a newer server's: ask for -1) or one that belongs to another slot, or a colour that is
 *  neither. The slots are stored as index + 1, so a zeroed anim wears nothing. */
bool mind_cubo_anim_set_accessory(mind_cubo_anim_t *anim, int slot, int index, uint32_t rgb);
/** The index worn in a slot, -1 for none (or a slot out of range). */
int mind_cubo_anim_accessory(const mind_cubo_anim_t *anim, int slot);
/** Every accessory takes the body's colour (its features' colour, deeper) instead of its own. */
void mind_cubo_anim_set_accessory_tint(mind_cubo_anim_t *anim, bool on);
/** The three colours the accessory in `slot` is drawn with for a body colour (0-255), out[0] main,
 *  out[1] dark, out[2] accent: accessoryColours() of the library. False for an empty slot. */
bool mind_cubo_anim_accessory_colours(const mind_cubo_anim_t *anim, int slot, const float body[3], float out[3][3]);

/** The accent of the colour on show (the watch's rings and highlight): its state's, mixed along a state
 *  turn with the same ease as the body (so it crossfades as the body does). 0-255. */
void mind_cubo_anim_accent(const mind_cubo_anim_t *anim, float rgb[3]);

/** Mind's state: rolls the cube to the state's colour; idle, sleeping and error also put on their
 *  face (calma, sueño, noqueado); speaking turns the speech mode on; error knocks the face out
 *  (still, no blink); leaving speaking waits 800 ms (a return within it does nothing). */
void mind_cubo_anim_set_state(mind_cubo_anim_t *anim, mind_cubo_state_t state);
/** An emotion (a MindEmotion glyph, UTF-8): the cube rolls and swaps the face halfway. */
void mind_cubo_anim_set_glyph(mind_cubo_anim_t *anim, const char *utf8);

/** The mouth from an audio level 0..1 (the voice's envelope): 0 is the drawn mouth, 1 an 'a'.
 *  A negative level ends the level driver (the mouth closes). */
void mind_cubo_anim_set_level(mind_cubo_anim_t *anim, float level);
/** The mouth says a word (its last word, phoneme by phoneme); NULL closes the mouth. While
 *  speaking, `full_text` (the text so far) may also queue a head gesture (MindFace's rules). */
void mind_cubo_anim_say(mind_cubo_anim_t *anim, const char *word, const char *full_text);
/* The word that sounds, for the head only (the mouth stays on the level): the text so far tells the punctuation. */
void mind_cubo_anim_word(mind_cubo_anim_t *anim, const char *word, const char *full_text);
/** The text-mode babble: pseudo-words until turned off. */
void mind_cubo_anim_babble(mind_cubo_anim_t *anim, bool on);

/** Look at a point: x right, y down in -1..1 (held 2.5 s after the last call). */
void mind_cubo_anim_look_at(mind_cubo_anim_t *anim, float nx, float ny);
/** A blink on the next frame. */
void mind_cubo_anim_blink(mind_cubo_anim_t *anim);
/** The thinking spin (the loader's tumble). Off, it finishes the turn it is in and stops corner-on;
 *  on again before that, it goes on from where it is. */
void mind_cubo_anim_set_spin(mind_cubo_anim_t *anim, bool on);

/** Quiet mode (opt-in, for battery; a small look change): no micro-drift, and the eased values
 *  (saccades, the face's lag, the sleep posture, the mouth) land exactly instead of creeping, so
 *  between blinks, saccades and head moves the frames repeat; with `mind_cubo_render_breath`
 *  (whole_px) those frames cost nothing. Off by default: the exact web motion. */
void mind_cubo_anim_set_quiet(mind_cubo_anim_t *anim, bool on);

/** Asleep, the head nods a little further and the closed eyes drop: 0 = the web pose, 1 = fully down. */
void mind_cubo_anim_set_sleep_look(mind_cubo_anim_t *anim, float down);

/** Advances by dt milliseconds (clamped to 50 ms, as the web) and updates the scene. */
void mind_cubo_anim_tick(mind_cubo_anim_t *anim, float dt_ms);

static inline const mind_cubo_scene_t *mind_cubo_anim_scene(const mind_cubo_anim_t *anim) { return &anim->scene; }
/** The cube turning: rolling to a new state's colour, spinning, or finishing the spin's last turn.
 *  The moments worth more frames. */
static inline bool mind_cubo_anim_spin_moving(const mind_cubo_anim_t *anim)
{
    return anim->turning || anim->spinning || anim->spin_clock != 0;
}
static inline const mind_cubo_glyph_t *mind_cubo_anim_glyph(const mind_cubo_anim_t *anim) { return &anim->glyph; }
/** Whether a roll is under way (the cube moves). */
static inline bool mind_cubo_anim_rolling(const mind_cubo_anim_t *anim) { return anim->turning != 0; }

#endif /* MIND_CUBO_ANIM_H */
