/* PNG writer: 8-bit RGBA, filter 0, a zlib stream of stored (uncompressed) deflate blocks. */
#include "png_rgba.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static uint32_t crc32_of(uint32_t c, const uint8_t *b, size_t n)
{
    static uint32_t table[256];
    if (!table[1])
        for (uint32_t i = 0; i < 256; i++) {
            uint32_t v = i;
            for (int k = 0; k < 8; k++) v = v & 1 ? 0xEDB88320u ^ (v >> 1) : v >> 1;
            table[i] = v;
        }
    c ^= 0xFFFFFFFFu;
    for (size_t i = 0; i < n; i++) c = table[(c ^ b[i]) & 0xFF] ^ (c >> 8);
    return c ^ 0xFFFFFFFFu;
}

static void be32(uint8_t *p, uint32_t v)
{
    p[0] = (uint8_t)(v >> 24); p[1] = (uint8_t)(v >> 16); p[2] = (uint8_t)(v >> 8); p[3] = (uint8_t)v;
}

static int chunk(FILE *f, const char *type, const uint8_t *data, uint32_t len)
{
    uint8_t head[8], tail[4];
    be32(head, len);
    memcpy(head + 4, type, 4);
    be32(tail, crc32_of(crc32_of(0, (const uint8_t *)type, 4), data, len));
    return fwrite(head, 1, 8, f) == 8 && (len == 0 || fwrite(data, 1, len, f) == len) && fwrite(tail, 1, 4, f) == 4 ? 0 : -1;
}

int png_write_rgba(const char *path, const uint8_t *rgba, int w, int h, size_t row_bytes, int premultiplied)
{
    if (w <= 0 || h <= 0) return -1;
    const size_t line = (size_t)w * 4 + 1, raw_len = line * (size_t)h;
    const size_t blocks = (raw_len + 65534) / 65535, z_len = 2 + raw_len + blocks * 5 + 4;
    if (z_len > 0x7FFFFFFFu) return -1;
    uint8_t *raw = malloc(raw_len), *z = malloc(z_len);
    if (!raw || !z) { free(raw); free(z); return -1; }
    for (int y = 0; y < h; y++) {
        uint8_t *o = raw + (size_t)y * line;
        const uint8_t *p = rgba + (size_t)y * row_bytes;
        o[0] = 0;
        for (int x = 0; x < w; x++, p += 4) {
            const unsigned a = p[3];
            for (int k = 0; k < 3; k++)
                o[1 + 4 * x + k] = premultiplied && a > 0 && a < 255 ? (uint8_t)((p[k] * 255u + a / 2) / a) : p[k];
            o[1 + 4 * x + 3] = (uint8_t)a;
        }
    }
    /* zlib: header, stored blocks, adler32 */
    size_t at = 0;
    z[at++] = 0x78; z[at++] = 0x01;
    for (size_t done = 0; done < raw_len;) {
        const size_t n = raw_len - done > 65535 ? 65535 : raw_len - done;
        z[at++] = done + n == raw_len;
        z[at++] = (uint8_t)n; z[at++] = (uint8_t)(n >> 8);
        z[at++] = (uint8_t)~n; z[at++] = (uint8_t)(~n >> 8);
        memcpy(z + at, raw + done, n);
        at += n;
        done += n;
    }
    uint32_t s1 = 1, s2 = 0;
    for (size_t i = 0; i < raw_len; i++) { s1 = (s1 + raw[i]) % 65521; s2 = (s2 + s1) % 65521; }
    be32(z + at, (s2 << 16) | s1);
    at += 4;
    uint8_t ihdr[13];
    be32(ihdr, (uint32_t)w);
    be32(ihdr + 4, (uint32_t)h);
    ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = ihdr[11] = ihdr[12] = 0; /* 8 bits, RGBA */
    FILE *f = fopen(path, "wb");
    static const uint8_t SIGNATURE[8] = {137, 80, 78, 71, 13, 10, 26, 10};
    int err = !f || fwrite(SIGNATURE, 1, 8, f) != 8 || chunk(f, "IHDR", ihdr, 13) || chunk(f, "IDAT", z, (uint32_t)at)
              || chunk(f, "IEND", NULL, 0);
    if (f && fclose(f)) err = 1;
    free(raw);
    free(z);
    return err ? -1 : 0;
}
