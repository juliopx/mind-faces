/* Draws Mind's face for a second and a half of its life, smiling, and writes the last frame to a PPM
 * file over a dark background: face_to_ppm [out.ppm] [size]. */
#include <stdio.h>
#include <stdlib.h>

#include "mind_face.h"

int main(int argc, char **argv)
{
    const char *path = argc > 1 ? argv[1] : "face.ppm";
    mind_face_config config = mind_face_default_config();
    config.size = argc > 2 ? atoi(argv[2]) : 256;
    mind_face *face = mind_face_create(&config);
    if (!face) {
        fprintf(stderr, "face_to_ppm: no face of %d px (1 to %d)\n", config.size, MIND_FACE_MAX_SIZE);
        return 1;
    }
    mind_face_set_expression(face, "^_^");
    for (int frame = 0; frame < 90; frame++) mind_face_advance(face, 1000.0f / 60.0f);

    FILE *out = fopen(path, "wb");
    if (!out) {
        perror(path);
        mind_face_destroy(face);
        return 1;
    }
    /* The pixels are premultiplied RGBA: over a background, colour + background * (1 - alpha). */
    const unsigned char background[3] = {24, 24, 32};
    const int width = mind_face_width(face), height = mind_face_height(face);
    fprintf(out, "P6\n%d %d\n255\n", width, height);
    for (int y = 0; y < height; y++) {
        const uint8_t *row = mind_face_pixels(face) + (size_t)y * mind_face_row_bytes(face);
        for (int x = 0; x < width; x++) {
            const uint8_t *px = row + x * 4;
            for (int c = 0; c < 3; c++) fputc(px[c] + background[c] * (255 - px[3]) / 255, out);
        }
    }
    const int written = fclose(out) == 0;
    mind_face_destroy(face);
    if (!written) {
        perror(path);
        return 1;
    }
    printf("face_to_ppm: wrote %s (%dx%d)\n", path, width, height);
    return 0;
}
