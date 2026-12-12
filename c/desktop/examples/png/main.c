/*
 * The smallest use of mind_face, in plain C: a face that wakes up, listens, talks and smiles, written
 * as a PNG sequence (straight alpha, transparent around the cube). No Apple or GPU code.
 *
 *   png_example [out_dir] [size] [frames] [motion_blur]
 *   png_example /tmp/face 384 90 1      -> /tmp/face/frame_000.png ... frame_089.png
 *
 * The output directory must exist.
 */
#include "mind_face.h"
#include "png_rgba.h"

#include <stdio.h>
#include <stdlib.h>

int main(int argc, char **argv)
{
    const char *dir = argc > 1 ? argv[1] : ".";
    mind_face_config config = mind_face_default_config();
    config.size = argc > 2 ? atoi(argv[2]) : 384;
    const int frames = argc > 3 ? atoi(argv[3]) : 90;
    config.motion_blur = argc > 4 ? atoi(argv[4]) : 0;
    config.state = MIND_FACE_SLEEPING;
    config.seed = 2026;

    mind_face *face = mind_face_create(&config);
    if (!face) {
        fprintf(stderr, "mind_face_create failed (size 1..%d, blur 0..%d)\n", MIND_FACE_MAX_SIZE, MIND_FACE_MAX_BLUR);
        return 1;
    }
    const float frame_ms = 1000.0f / 30.0f; /* a 30 fps sequence */
    for (int i = 0; i < frames; i++) {
        /* a little story, by frame */
        if (i == 5) mind_face_set_state(face, MIND_FACE_LISTENING);
        if (i == 25) mind_face_set_state(face, MIND_FACE_SPEAKING);
        if (i >= 28 && i < 60) mind_face_set_level(face, (float)((i * 7) % 10) / 10.0f); /* an audio envelope */
        if (i == 60) mind_face_set_level(face, -1);                                      /* the voice ends */
        if (i == 62) mind_face_set_expression(face, "^_^");
        if (i == 75) mind_face_look_at(face, 0.7f, -0.2f);

        mind_face_advance(face, frame_ms);

        char path[1024];
        snprintf(path, sizeof path, "%s/frame_%03d.png", dir, i);
        if (png_write_rgba(path, mind_face_pixels(face), mind_face_width(face), mind_face_height(face),
                           mind_face_row_bytes(face), 1)) {
            fprintf(stderr, "cannot write %s\n", path);
            mind_face_destroy(face);
            return 1;
        }
    }
    printf("wrote %d frames of %d x %d to %s\n", frames, mind_face_width(face), mind_face_height(face), dir);
    mind_face_destroy(face);
    return 0;
}
