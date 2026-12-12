#include "mind_cubo.h"

static mind_cubo_anim_t anim;

void face_start(void) {
    mind_cubo_anim_init(&anim, MIND_CUBO_IDLE, esp_random());
}

/* The state comes from the app, over wifi or Bluetooth:
   the body turns to the state's colour. */
void face_state(mind_cubo_state_t state) {
    mind_cubo_anim_set_state(&anim, state);
}

/* The mouth says the word, letter by letter. */
void face_say(const char *word, const char *text) {
    mind_cubo_anim_say(&anim, word, text);
}
