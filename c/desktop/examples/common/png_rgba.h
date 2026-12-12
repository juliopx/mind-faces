/* A small PNG writer for the examples: 8-bit RGBA, no compression, no dependencies. */
#ifndef PNG_RGBA_H
#define PNG_RGBA_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/** Writes `rgba` (w x h, rows `row_bytes` apart) as a PNG. PNG stores straight alpha: with
 *  `premultiplied` set, each pixel is un-premultiplied on the way out. Returns 0 on success. */
int png_write_rgba(const char *path, const uint8_t *rgba, int w, int h, size_t row_bytes, int premultiplied);

#ifdef __cplusplus
}
#endif

#endif
