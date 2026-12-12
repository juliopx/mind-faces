/*
 * The SVG path subset: M L H V C S Q T A Z, absolute and relative, parsed into absolute M L Q C Z
 * segments (H/V as L, S as C, T as Q, an arc as up to four cubics per 360 degrees, F.6 of SVG 1.1),
 * and flattened to polylines within a tolerance.
 */
#include "mc_internal.h"

#include <ctype.h>
#include <stdlib.h>

/* ── Number scanning (SVG grammar: "1.5.5" is 1.5 then .5, "1e-3", "-.5", flags as single
 *    digits) ── */

static const char *skip_sep(const char *s)
{
    while (*s == ' ' || *s == ',' || *s == '\t' || *s == '\n' || *s == '\r') s++;
    return s;
}

static bool scan_number(const char **ps, float *out)
{
    const char *s = skip_sep(*ps);
    const char *start = s;
    if (*s == '+' || *s == '-') s++;
    bool digits = false;
    while (isdigit((unsigned char)*s)) { s++; digits = true; }
    if (*s == '.') {
        s++;
        while (isdigit((unsigned char)*s)) { s++; digits = true; }
    }
    if (!digits) return false;
    if (*s == 'e' || *s == 'E') {
        const char *e = s + 1;
        if (*e == '+' || *e == '-') e++;
        if (isdigit((unsigned char)*e)) {
            while (isdigit((unsigned char)*e)) e++;
            s = e;
        }
    }
    char tmp[48];
    size_t n = (size_t)(s - start);
    if (n >= sizeof tmp) return false;
    for (size_t i = 0; i < n; i++) tmp[i] = start[i];
    tmp[n] = 0;
    *out = strtof(tmp, NULL);
    *ps = s;
    return true;
}

static bool scan_flag(const char **ps, float *out)
{
    const char *s = skip_sep(*ps);
    if (*s != '0' && *s != '1') return false;
    *out = (float)(*s - '0');
    *ps = s + 1;
    return true;
}

/* ── Segment pool ─────────────────────────────────────────────────────────────────────────── */

static bool push(mind_cubo_part_t *part, char op, const float *p, int n)
{
    if (part->nsegs >= MIND_CUBO_MAX_SEGS) return false;
    mind_cubo_seg_t *s = &part->segs[part->nsegs++];
    s->op = op;
    for (int i = 0; i < 6; i++) s->p[i] = i < n ? p[i] : 0;
    return true;
}

/* An elliptical arc from (x1, y1) to (x2, y2) as cubics (SVG 1.1 F.6.5 / F.6.6). */
static bool push_arc(mind_cubo_part_t *part, float x1, float y1, float rx, float ry, float phi_deg,
                     bool large, bool sweep, float x2, float y2)
{
    if (x1 == x2 && y1 == y2) return true; /* F.6.2: omitted */
    rx = fabsf(rx); ry = fabsf(ry);
    if (rx == 0 || ry == 0) { float p[2] = {x2, y2}; return push(part, 'L', p, 2); }
    double phi = phi_deg * M_PI / 180, cp = cos(phi), sp = sin(phi);
    double dx = (x1 - x2) / 2.0, dy = (y1 - y2) / 2.0;
    double x1p = cp * dx + sp * dy, y1p = -sp * dx + cp * dy;
    double lambda = (x1p * x1p) / ((double)rx * rx) + (y1p * y1p) / ((double)ry * ry);
    double Rx = rx, Ry = ry;
    if (lambda > 1) { double s = sqrt(lambda); Rx *= s; Ry *= s; }
    double num = Rx * Rx * Ry * Ry - Rx * Rx * y1p * y1p - Ry * Ry * x1p * x1p;
    double den = Rx * Rx * y1p * y1p + Ry * Ry * x1p * x1p;
    double co = den > 0 && num > 0 ? sqrt(num / den) : 0;
    if (large == sweep) co = -co;
    double cxp = co * Rx * y1p / Ry, cyp = -co * Ry * x1p / Rx;
    double cx = cp * cxp - sp * cyp + (x1 + x2) / 2.0, cy = sp * cxp + cp * cyp + (y1 + y2) / 2.0;
    double ux = (x1p - cxp) / Rx, uy = (y1p - cyp) / Ry, vx = (-x1p - cxp) / Rx, vy = (-y1p - cyp) / Ry;
    double t1 = atan2(uy, ux);
    double dt = atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    if (!sweep && dt > 0) dt -= 2 * M_PI;
    else if (sweep && dt < 0) dt += 2 * M_PI;
    int n = (int)ceil(fabs(dt) / (M_PI / 2) - 1e-9);
    if (n < 1) n = 1;
    double step = dt / n, k = 4.0 / 3.0 * tan(step / 4);
    double a = t1;
    for (int i = 0; i < n; i++) {
        double b = a + step;
        double ca = cos(a), sa = sin(a), cb = cos(b), sb = sin(b);
        /* On the unit circle, then scaled, rotated, moved. */
        double ex[4] = {ca, ca - k * sa, cb + k * sb, cb};
        double ey[4] = {sa, sa + k * ca, sb - k * cb, sb};
        float p[6];
        for (int j = 1; j < 4; j++) {
            double px = ex[j] * Rx, py = ey[j] * Ry;
            p[(j - 1) * 2] = (float)(cp * px - sp * py + cx);
            p[(j - 1) * 2 + 1] = (float)(sp * px + cp * py + cy);
        }
        if (i == n - 1) { p[4] = x2; p[5] = y2; } /* land exactly */
        if (!push(part, 'C', p, 6)) return false;
        a = b;
    }
    return true;
}

bool mc_path_parse(mind_cubo_part_t *part, const char *d)
{
    const char *s = d;
    char cmd = 0;
    float cx = 0, cy = 0, sx = 0, sy = 0;     /* current point, subpath start */
    float qx = 0, qy = 0, c2x = 0, c2y = 0;   /* last Q control, last C second control */
    char last = 0;                            /* last command's kind, for S and T */
    for (;;) {
        s = skip_sep(s);
        if (!*s) return true;
        if (isalpha((unsigned char)*s)) {
            cmd = *s++;
        } else if (!cmd) {
            return false;
        }
        bool rel = islower((unsigned char)cmd) != 0;
        char up = (char)toupper((unsigned char)cmd);
        float ox = rel ? cx : 0, oy = rel ? cy : 0;
        float v[7];
        switch (up) {
        case 'Z': {
            if (!push(part, 'Z', NULL, 0)) return false;
            cx = sx; cy = sy; last = 'Z';
            cmd = 0; /* Z takes no arguments; a number after it is an error */
            break;
        }
        case 'M': case 'L': case 'T': {
            if (!scan_number(&s, &v[0]) || !scan_number(&s, &v[1])) return false;
            float x = v[0] + ox, y = v[1] + oy;
            if (up == 'M') {
                float p[2] = {x, y};
                if (!push(part, 'M', p, 2)) return false;
                sx = x; sy = y;
                cmd = rel ? 'l' : 'L'; /* pairs after M are lines */
                last = 'M';
            } else if (up == 'L') {
                float p[2] = {x, y};
                if (!push(part, 'L', p, 2)) return false;
                last = 'L';
            } else {
                float c1x = last == 'Q' ? 2 * cx - qx : cx, c1y = last == 'Q' ? 2 * cy - qy : cy;
                float p[4] = {c1x, c1y, x, y};
                if (!push(part, 'Q', p, 4)) return false;
                qx = c1x; qy = c1y; last = 'Q';
            }
            cx = x; cy = y;
            break;
        }
        case 'H': case 'V': {
            if (!scan_number(&s, &v[0])) return false;
            float x = up == 'H' ? v[0] + ox : cx, y = up == 'V' ? v[0] + oy : cy;
            float p[2] = {x, y};
            if (!push(part, 'L', p, 2)) return false;
            cx = x; cy = y; last = 'L';
            break;
        }
        case 'Q': {
            for (int i = 0; i < 4; i++) if (!scan_number(&s, &v[i])) return false;
            float p[4] = {v[0] + ox, v[1] + oy, v[2] + ox, v[3] + oy};
            if (!push(part, 'Q', p, 4)) return false;
            qx = p[0]; qy = p[1]; cx = p[2]; cy = p[3]; last = 'Q';
            break;
        }
        case 'C': case 'S': {
            int n = up == 'C' ? 6 : 4;
            for (int i = 0; i < n; i++) if (!scan_number(&s, &v[i])) return false;
            float p[6];
            if (up == 'C') {
                for (int i = 0; i < 6; i++) p[i] = v[i] + (i % 2 ? oy : ox);
            } else {
                p[0] = last == 'C' ? 2 * cx - c2x : cx;
                p[1] = last == 'C' ? 2 * cy - c2y : cy;
                p[2] = v[0] + ox; p[3] = v[1] + oy; p[4] = v[2] + ox; p[5] = v[3] + oy;
            }
            if (!push(part, 'C', p, 6)) return false;
            c2x = p[2]; c2y = p[3]; cx = p[4]; cy = p[5]; last = 'C';
            break;
        }
        case 'A': {
            if (!scan_number(&s, &v[0]) || !scan_number(&s, &v[1]) || !scan_number(&s, &v[2])
                || !scan_flag(&s, &v[3]) || !scan_flag(&s, &v[4])
                || !scan_number(&s, &v[5]) || !scan_number(&s, &v[6])) return false;
            float x = v[5] + ox, y = v[6] + oy;
            if (!push_arc(part, cx, cy, v[0], v[1], v[2], v[3] != 0, v[4] != 0, x, y)) return false;
            cx = x; cy = y; last = 'A';
            break;
        }
        default:
            return false;
        }
    }
}

/* ── Flattening ───────────────────────────────────────────────────────────────────────────── */

static void flat_point(mc_flat_t *f, float x, float y)
{
    if (f->npts >= MC_FLAT_MAX_PTS || f->nsub == 0) return;
    f->x[f->npts] = x; f->y[f->npts] = y; f->npts++;
    f->sub_len[f->nsub - 1]++;
}

static void flat_begin(mc_flat_t *f, float x, float y)
{
    if (f->nsub >= MC_FLAT_MAX_SUB) return;
    f->sub_start[f->nsub] = f->npts;
    f->sub_len[f->nsub] = 0;
    f->sub_closed[f->nsub] = false;
    f->nsub++;
    flat_point(f, x, y);
}

static int steps_for(float d2, float tol, float k)
{
    float n = ceilf(sqrtf(k * d2 / tol));
    if (!(n >= 1)) return 1;
    return n > 64 ? 64 : (int)n;
}

void mc_flatten(const mind_cubo_seg_t *segs, int nseg, float tol, mc_flat_t *f)
{
    float cx = 0, cy = 0, sx = 0, sy = 0;
    bool open = false; /* a subpath is under way */
    if (tol < 1e-4f) tol = 1e-4f;
    for (int i = 0; i < nseg; i++) {
        const mind_cubo_seg_t *s = &segs[i];
        if (s->op == 'M') {
            flat_begin(f, s->p[0], s->p[1]);
            cx = sx = s->p[0]; cy = sy = s->p[1];
            open = true;
            continue;
        }
        if (s->op == 'Z') {
            if (open && f->nsub > 0) f->sub_closed[f->nsub - 1] = true;
            cx = sx; cy = sy;
            open = false;
            continue;
        }
        if (!open) { flat_begin(f, cx, cy); sx = cx; sy = cy; open = true; }
        if (s->op == 'L') {
            flat_point(f, s->p[0], s->p[1]);
            cx = s->p[0]; cy = s->p[1];
        } else if (s->op == 'Q') {
            float dx = cx - 2 * s->p[0] + s->p[2], dy = cy - 2 * s->p[1] + s->p[3];
            int n = steps_for(sqrtf(dx * dx + dy * dy), tol, 0.25f);
            for (int k = 1; k <= n; k++) {
                float t = (float)k / n, u = 1 - t;
                flat_point(f, u * u * cx + 2 * u * t * s->p[0] + t * t * s->p[2],
                           u * u * cy + 2 * u * t * s->p[1] + t * t * s->p[3]);
            }
            cx = s->p[2]; cy = s->p[3];
        } else if (s->op == 'C') {
            float ax = cx - 2 * s->p[0] + s->p[2], ay = cy - 2 * s->p[1] + s->p[3];
            float bx = s->p[0] - 2 * s->p[2] + s->p[4], by = s->p[1] - 2 * s->p[3] + s->p[5];
            float la = sqrtf(ax * ax + ay * ay), lb = sqrtf(bx * bx + by * by);
            int n = steps_for(la > lb ? la : lb, tol, 0.75f);
            for (int k = 1; k <= n; k++) {
                float t = (float)k / n, u = 1 - t;
                float a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, e = t * t * t;
                flat_point(f, a * cx + b * s->p[0] + c * s->p[2] + e * s->p[4],
                           a * cy + b * s->p[1] + c * s->p[3] + e * s->p[5]);
            }
            cx = s->p[4]; cy = s->p[5];
        }
    }
}

int mc_sample_segments(const mind_cubo_seg_t *segs, int nseg, int per, float *xs, float *ys, int cap)
{
    int n = 0;
    float cx = 0, cy = 0, sx = 0, sy = 0;
#define PUT(X, Y) do { if (n < cap) { xs[n] = (X); ys[n] = (Y); n++; } } while (0)
    for (int i = 0; i < nseg; i++) {
        const mind_cubo_seg_t *s = &segs[i];
        switch (s->op) {
        case 'M':
            sx = s->p[0]; sy = s->p[1];
            PUT(sx, sy);
            cx = sx; cy = sy;
            break;
        case 'Z':
        case 'L': {
            float ex = s->op == 'Z' ? sx : s->p[0], ey = s->op == 'Z' ? sy : s->p[1];
            for (int k = 1; k <= per; k++) {
                float t = (float)k / per;
                PUT(cx + (ex - cx) * t, cy + (ey - cy) * t);
            }
            cx = ex; cy = ey;
            break;
        }
        case 'Q':
            for (int k = 1; k <= per; k++) {
                float t = (float)k / per, u = 1 - t;
                PUT(u * u * cx + 2 * u * t * s->p[0] + t * t * s->p[2],
                    u * u * cy + 2 * u * t * s->p[1] + t * t * s->p[3]);
            }
            cx = s->p[2]; cy = s->p[3];
            break;
        case 'C':
            for (int k = 1; k <= per; k++) {
                float t = (float)k / per, u = 1 - t;
                float a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, e = t * t * t;
                PUT(a * cx + b * s->p[0] + c * s->p[2] + e * s->p[4],
                    a * cy + b * s->p[1] + c * s->p[3] + e * s->p[5]);
            }
            cx = s->p[4]; cy = s->p[5];
            break;
        }
    }
#undef PUT
    return n;
}

/* ── UTF-8 ────────────────────────────────────────────────────────────────────────────────── */

int mc_utf8_next(const char *s, uint32_t *cp)
{
    const unsigned char *u = (const unsigned char *)s;
    if (!u[0]) return 0;
    if (u[0] < 0x80) { *cp = u[0]; return 1; }
    if ((u[0] & 0xE0) == 0xC0 && (u[1] & 0xC0) == 0x80) {
        *cp = ((uint32_t)(u[0] & 0x1F) << 6) | (u[1] & 0x3F);
        return 2;
    }
    if ((u[0] & 0xF0) == 0xE0 && (u[1] & 0xC0) == 0x80 && (u[2] & 0xC0) == 0x80) {
        *cp = ((uint32_t)(u[0] & 0x0F) << 12) | ((uint32_t)(u[1] & 0x3F) << 6) | (u[2] & 0x3F);
        return 3;
    }
    if ((u[0] & 0xF8) == 0xF0 && (u[1] & 0xC0) == 0x80 && (u[2] & 0xC0) == 0x80 && (u[3] & 0xC0) == 0x80) {
        *cp = ((uint32_t)(u[0] & 0x07) << 18) | ((uint32_t)(u[1] & 0x3F) << 12)
            | ((uint32_t)(u[2] & 0x3F) << 6) | (u[3] & 0x3F);
        return 4;
    }
    *cp = 0xFFFD; /* invalid byte: one replacement character */
    return 1;
}
