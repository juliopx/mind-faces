/* A tiny PNG writer and reader (stored deflate on write; inflate on read is not needed). */
#ifndef CUBO_PNG_H
#define CUBO_PNG_H
#include <stdint.h>
int png_write_rgb(const char *path, const uint8_t *rgb, int w, int h);
#endif
