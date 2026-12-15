# mind_face: Mind's animated face for desktop applications

`mind_face` is a small C library that draws Mind's animated cube face on the CPU into an RGBA buffer.
Your application uploads that buffer into its own texture (Metal, Vulkan, OpenGL or a bitmap) and draws
it over its own background. The library has no GPU code. It is the renderer and the animation of the
Mind watch (`../src`, portable C99), built with a desktop configuration that adds an alpha channel and
allows larger faces. One header: [`include/mind_face.h`](include/mind_face.h), usable from C and C++.

## Build

No dependencies beyond libm and clang or GCC. On macOS and Linux, `make` with clang or GCC works as it
is. On Windows use clang-cl with CMake, or WSL and the `make` below.

The sources use a VLA and the `__atomic` builtins, so MSVC's own compiler cannot build them. The library
exports the symbol prefixes `mind_face_`, `mind_cubo_` and `mc_`: keep your own names off them.

```sh
make                 # build/libmind_face.a
make test            # the library's tests (78 checks; also compiles the header as C++17)
make examples        # build/png_example, and build/metal_example on macOS
make bench           # ms per frame at 256, 512 and 2048 px, motion blur off, 4 and 8
make sizing          # checks the engine's pools at the largest face
make leaks           # the tests under leaks(1), macOS
```

With CMake (3.16 or newer), from a checkout or with `FetchContent` (`SOURCE_SUBDIR c`):

```cmake
add_subdirectory(path/to/mind-faces/c mind_faces)
target_link_libraries(your_app PRIVATE mind_faces::mind_faces)
```

Installed (`cmake --install`), it is the CMake package `mind_faces`: `find_package(mind_faces CONFIG
REQUIRED)` and the same target. `mind_face::mind_face`, the former name, still works with
`add_subdirectory`. [`../README.md`](../README.md) and [`../../examples/desktop-c`](../../examples/desktop-c)
show each way.

Either way the engine's sources are compiled with the desktop configuration (`MC_ALPHA` and five pool
sizes). The two build files list it once each. If you compile the sources yourself, copy those
definitions: `mind_face.c` refuses to compile without `MC_ALPHA`.

### Without make or CMake (Xcode, other build systems)

Compile these thirteen files as C99 (`-std=c99`) and link them with `-lm`. The first twelve are in `../src`
and the last is in `src`:

```
mc_math mc_path mc_glyph mc_render mc_mesh mc_mesh_cube mc_swap mc_anim mc_avatar mc_accessory mc_accface mc_mesh_shapes_l4
```

plus `src/mind_face.c`. Give every file these definitions and include paths:

```sh
-DMC_ALPHA=1 -DMC_DIRTY_ROWS=2048 -DMC_EDGE_POOL=1024 -DMC_TILE_POOL=18432 -DMC_TILE_INDEX_POOL=65535 -DMC_SPAN_POOL=224 -DMC_WIND_POOL=1024 \
-DMC_AVATAR_LEVEL=4 -Ic/desktop/include -Ic/include -Ic/src -Ic/desktop/src
```

(The paths are from the repository root. `make` and `CMakeLists.txt` hold the same list; keep yours in
step with them.) By hand, with the library in `build/`:

```sh
cd c/desktop && mkdir -p build
for f in mc_math mc_path mc_glyph mc_render mc_mesh mc_mesh_cube mc_swap mc_anim mc_avatar mc_accessory mc_accface mc_mesh_shapes_l4; do
  cc -std=c99 -O2 $DEFS -Iinclude -I../include -I../src -c ../src/$f.c -o build/$f.o
done
cc -std=c99 -O2 $DEFS -Iinclude -I../include -I../src -c src/mind_face.c -o build/mind_face.o
ar rcs build/libmind_face.a build/*.o
```

with `DEFS` set to the `-D` list above. Your own code needs only `-Ic/desktop/include` and `-lm`.

In Xcode:

- Add the thirteen `.c` files to your app target (a reference to the folder is enough; do not copy them).
- Build Settings, Preprocessor Macros: add the seven definitions above to Debug and Release.
- Build Settings, Header Search Paths: `c/desktop/include`, `c/include`, `c/src` and `c/desktop/src`.
- C Language Dialect: C99 or newer.

### Swift

Put `#include "mind_face.h"` in the target's bridging header (or in a module map). The C names are then
visible in Swift as they are; a `mind_face *` is an `OpaquePointer`.

```swift
var config = mind_face_default_config()
config.size = 512
guard let face = mind_face_create(&config) else { fatalError("a face exists, or the size is out of range") }
if mind_face_advance(face, 16.0) != 0 {                      // 1: the pixels changed
    let rgba: UnsafePointer<UInt8> = mind_face_pixels(face)  // premultiplied RGBA, mind_face_row_bytes apart
    _ = rgba
}
mind_face_destroy(face)
```

### Plain C, no GPU

```c
#include "mind_face.h"

mind_face_config cfg = mind_face_default_config();
cfg.size = 256;
mind_face *face = mind_face_create(&cfg);              /* NULL on failure */
for (int i = 0; i < 60; i++) {
    if (mind_face_advance(face, 16.0f)) {              /* 1 when the pixels changed */
        const uint8_t *px = mind_face_pixels(face);    /* RGBA8, premultiplied */
        size_t row = mind_face_row_bytes(face);        /* bytes from one row to the next */
        /* row y, column x starts at px + y * row + x * 4 */
    }
}
mind_face_destroy(face);
```

On macOS without Metal, wrap the buffer in a `CGImage`: `CGBitmapContextCreate` over a copy of the pixels
with `kCGImageAlphaPremultipliedLast`, `CGBitmapContextCreateImage`, and draw that image in an `NSView`.

## Integrate it

```objc
#include "mind_face.h"

mind_face_config cfg = mind_face_default_config();
cfg.size = 512;                          // the face's square, in pixels (1..2048)
cfg.motion_blur = 0;                     // 4 or 8 for motion blur
mind_face *face = mind_face_create(&cfg);

// a texture the size of the face: MTLPixelFormatRGBA8Unorm / VK_FORMAT_R8G8B8A8_UNORM / GL_RGBA8
// blending: source One, destination OneMinusSourceAlpha (premultiplied alpha)

void frame(double dt_ms) {
    id<MTLCommandBuffer> cb = [queue commandBuffer];
    int x = 0, y = 0, w = 0, h = 0;
    if (mind_face_advance(face, (float)dt_ms) &&          // returns 1 when the pixels changed,
        mind_face_dirty_rect(face, &x, &y, &w, &h)) {     // and then this reports the rectangle (or upload it all)
        dispatch_semaphore_wait(free_slots, DISPATCH_TIME_FOREVER);   // 3 staging buffers, one per frame in flight
        id<MTLBuffer> slot = staging[ring++ % 3];         // shared storage, the face's size
        size_t row = mind_face_row_bytes(face);
        const uint8_t *first = mind_face_pixels(face) + y * row + x * 4;
        for (int r = 0; r < h; r++) memcpy((uint8_t *)slot.contents + r * w * 4, first + r * row, w * 4);
        [cb addCompletedHandler:^(id<MTLCommandBuffer>) { dispatch_semaphore_signal(free_slots); }];
        id<MTLBlitCommandEncoder> blit = [cb blitCommandEncoder];
        [blit copyFromBuffer:slot sourceOffset:0 sourceBytesPerRow:w * 4 sourceBytesPerImage:w * 4 * h
                  sourceSize:MTLSizeMake(w, h, 1) toTexture:texture destinationSlice:0 destinationLevel:0
           destinationOrigin:MTLOriginMake(x, y, 0)];
        [blit endEncoding];
    }
    draw_quad(cb, texture);                               // over your own background, then [cb commit]
}

// from your app's events:
mind_face_set_state(face, MIND_FACE_SPEAKING);           // idle, listening, thinking, speaking, sleeping, error
mind_face_set_level(face, audio_envelope);               // 0..1 every frame while the voice plays; -1 when it ends
mind_face_set_expression(face, "^_^");                   // or mind_face_expression(i, &name), 79 built in
mind_face_destroy(face);
```

The rule behind it: never write a texture the GPU may still read. `replaceRegion:` is not ordered with the
GPU's reads of earlier frames (a view keeps up to three in flight), so the CPU writes a staging buffer and a
blit in the frame's own command buffer copies it into the texture.

[`examples/metal/main.mm`](examples/metal/main.mm) is a complete Metal host in one file (an `MTKView`, the
staged upload, the blended quad, keys and a demo for every feature). [`examples/png/main.c`](examples/png/main.c)
writes a PNG sequence with no platform code.

Run the Metal example without a window, to check the upload path on a machine nobody is watching:

```sh
build/metal_example --frames 90 --dump /tmp/face.png     # also writes /tmp/face_over.png
```

It reads the texture back and compares it with the CPU buffer byte for byte. It then draws the quad
off-screen over the background and compares the result with the same blend done on the CPU.

## What the face does

| Call | Effect |
|---|---|
| `mind_face_set_state` | The cube rolls to the state's colour. Idle, sleeping and error also put on their own face, and speaking turns on the speech gestures |
| `mind_face_set_expression` | The cube rolls and the face is swapped halfway. Returns 0 if the glyph cannot be drawn |
| `mind_face_set_level` | Moves the mouth from an audio level. Enough when all you have is the audio |
| `mind_face_say`, `mind_face_word` | Moves the mouth word by word (phonemes). The text so far gives the head gestures |
| `mind_face_babble` | Talking with no audio and no text |
| `mind_face_look_at` | The eyes and head turn towards a point of the square |
| `mind_face_blink`, `mind_face_set_spin` | A blink; the loader's tumble |
| `mind_face_set_motion_blur` | N sub-frames per advance, averaged |
| `mind_face_set_avatar` | The body's shape (`MIND_FACE_AVATAR_COUNT`, 0 the cube): its own turns and face layout, at once; every shape but the cube is a level-4 mesh, up to 640 px |
| `mind_face_set_palette` | The six state colours and their dark-mode accents, 0xRRGGBB (NULL: the cube's pastels) |
| `mind_face_set_accessory`, `mind_face_set_accessory_tint` | What the face wears in a slot (`MIND_FACE_ACCESSORY_COUNT`, -1 none). The eyes and face slots are drawn: glasses, sunglasses (they hide the eyes but the brows), a monocle with a swinging cord; three moustaches (the mouth moves down under them). They react to the expression and to talking. The head and neck slots (six hats, a bow tie, a scarf) are drawn with a mesh body (`MIND_FACE_BODY_MESH`, or any shape of `mind_face_set_avatar`), riding its turns, and a hat zooms the view out to 0.8 so it fits; the flat cube does not show them |

The face always breathes, blinks, looks around and moves its head. The same seed and the same sequence of
`dt` and calls give the same bytes.

## Pixels

- RGBA8: memory order R, G, B, A, rows top to bottom, `mind_face_row_bytes` apart.
- **Premultiplied alpha.** Every colour byte is less than or equal to its alpha. Blend with One and
  OneMinusSourceAlpha.
- The values are sRGB-encoded, and the face is composited in that space, as a browser does. Use a
  non-sRGB texture format (`MTLPixelFormatRGBA8Unorm`, not `_sRGB`) and blend into a non-sRGB target, or
  the edges will look different from the watch and the web.
- Outside the cube the pixels are `0 0 0 0`. Over black the image is exactly the watch's own render.
- The cube at rest takes 69.3% of the square's width and 76.6% of its height. The rest of the square is
  room for turns, breathing and rolls.

**The alpha.** The renderer composites alpha as a fourth channel, with the same 8-bit arithmetic as the
colour. Over another background the result is what the original web face gives on a page of that colour.
On the edges of the light and shade, while the cube rolls, alpha is a little higher than the body's bare
coverage (up to 23 of 255 in the tests), as it is in a browser.

## Limits

- **One face per process.** The renderer keeps its prepared frame and caches in file-scope state. While
  a face exists, a second `mind_face_create` returns NULL and the first face is not affected. Two ways
  to lift it:
  - Turn that state into a context passed to every call (about thirty statics in `mc_render.c` and
    `mc_mesh.c`).
  - Share one engine between faces behind a lock, clearing its caches whenever another face draws. Each
    switch then costs a full redraw.
- **Threads.** The library takes no locks. Call a face from one thread at a time. The pixels change only
  inside `mind_face_advance`: upload them between two advances.
- **Size.** 1 to 2048 px. The mesh body (`MIND_FACE_BODY_MESH`) goes up to 640 px, where its triangles
  follow its rounded outline within 2 px (within 4 px at 640, where the rounding's flat facets show). The
  mesh is the rounder cube (motion v2): as wide as the flat body at rest, its corners softer. A larger mesh body needs a finer mesh. A Retina face of 512 pt is
  1024 px: fine with the flat body.
- **Time.** One step is at most 50 ms, as on the web, so after a long stall the face does not jump.
- Little-endian hosts only (every current Mac and PC).

## Cost

Apple M1, one thread, ms per `mind_face_advance` with 16 ms steps (`make bench`):

| Size | Scene | No blur | Blur 4 | Blur 8 |
|---|---|---|---|---|
| 256 | rest | 0.10 | 0.55 | 0.75 |
| 256 | talking | 0.12 | 0.49 | 0.95 |
| 256 | mid-roll | 0.13 | 0.54 | 1.02 |
| 512 | rest | 0.19 | 0.95 | 1.80 |
| 512 | talking | 0.26 | 1.18 | 2.31 |
| 512 | mid-roll | 0.27 | 1.25 | 2.43 |
| 2048 | rest | 1.12 | 10.97 | 20.26 |
| 2048 | talking | 1.50 | 11.97 | 22.44 |
| 2048 | mid-roll | 1.34 | 11.07 | 21.44 |
| 256 | dressed | 0.51 | 2.05 | 4.03 |
| 512 | dressed | 1.09 | 4.55 | 9.04 |
| 2048 | dressed | 6.75 | 33.70 | 65.42 |

`dressed` is talking in glasses and the handlebar moustache, the most accessory shapes at once (measured
apart from the table above, on the same machine). Each accessory shape is computed pixel by pixel over the
band it covers, so a dressed face costs about four times a bare one.

With the body accessories (`make bench`'s `dressed` scene: the ball, talking, a state turn every 960 ms, in
a top hat, a scarf, sunglasses and the handlebar moustache; a mesh body, so up to 640 px):

| Size | Scene | No blur | Blur 4 | Blur 8 |
|---|---|---|---|---|
| 256 | the ball, bare | 0.63 | 2.47 | 4.85 |
| 256 | hat and scarf | 1.33 | 5.35 | 10.70 |
| 256 | hat, scarf, sunglasses, moustache | 1.33 to 1.63 | 5.37 to 6.53 | 10.68 to 13.07 |
| 512 | the ball, bare | 1.27 | 5.23 | 10.45 |
| 512 | hat and scarf | 2.16 | 8.69 | 17.31 |
| 512 | hat, scarf, sunglasses, moustache | 2.14 to 2.77 | 8.67 to 11.26 | 17.58 to 22.45 |

A hat and a scarf are about 1 ms more at 256 px: their triangles join the body's, every pixel of a
silhouette between two of them is shared, and a dressed body always keeps its depth per pixel. (The
ranges are two runs of the same scene.)

Without blur only what changed is drawn: the inside of the cube is filled as runs, and the edges and
features are computed pixel by pixel. With blur, each sub-frame is drawn and summed in full over the
region the cube covers, which is why blur grows with the area. Memory: 4 bytes per pixel, plus 12 bytes
per pixel with blur on. The mesh body needs about 37 KB more (the mesh cube, bare); a shape of `mind_face_set_avatar` 461 KB, its
first time (`mind_cubo_avatar_work_size_bare`). The first head or neck accessory grows either to 570 KB
(`mind_cubo_avatar_work_size`, any shape in any body accessories), once, and the face keeps it.
