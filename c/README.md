# mind_faces: Mind's face in C

The C engine of [mind-faces](https://github.com/juliopx/mind-faces): Mind's animated face (a soft body,
the cube or one of 13 other shapes, with eyes and a mouth) drawn by a portable C99 software renderer with
no dependencies and no heap allocation. It changes colour with its state, shows expressions, blinks,
breathes, looks around and moves its mouth with speech, as the web library does.

- **On a microcontroller**: the ESP-IDF component, with an optional LVGL 9 widget.
- **In a desktop app**: the `mind_face` library (`desktop/`), which draws RGBA frames for your own
  texture: [`desktop/README.md`](desktop/README.md).

## ESP-IDF

The component is `juliopx/mind_faces` on the ESP Component Registry, for ESP-IDF 5.4 or newer:

```sh
idf.py add-dependency "juliopx/mind_faces^0.1.1" # x-release-please-version
```

The component manager adds it to `main`'s requirements. Another component of yours names it in its
`CMakeLists.txt` as `mind_faces` (its build name is `juliopx__mind_faces`; either works):

```cmake
idf_component_register(SRCS "face.c" REQUIRES mind_faces)
```

The headers are `mind_cubo.h` (the renderer), `mind_cubo_anim.h` (the motion, included by
`mind_cubo.h`) and `mind_cubo_lvgl.h` (the LVGL widget).

**LVGL.** The widget (`mind_cubo_lvgl.h`) is compiled only when the build has LVGL 9 (the registry's
`lvgl/lvgl`): add LVGL to your app (`idf.py add-dependency "lvgl/lvgl^9.2.0"`) and the widget comes with
it. Without LVGL the component is the renderer and the motion alone; draw into any RGB565 buffer with
`mind_cubo_render`.

```c
#include "mind_cubo_lvgl.h"

static mind_cubo_anim_t anim;
mind_cubo_anim_init(&anim, MIND_CUBO_IDLE, esp_random());
lv_obj_set_style_bg_color(lv_screen_active(), lv_color_black(), 0);
lv_obj_t *face = mind_cubo_lv_create(lv_screen_active(), mind_cubo_box_for_width(200));
mind_cubo_lv_animate(face, &anim, 33);                      /* about 30 fps, on LVGL's task */
/* later, from LVGL's task (or under its lock): */
mind_cubo_anim_set_state(&anim, MIND_CUBO_THINKING);
```

A complete app with no particular board: [`examples/esp32-lvgl`](../examples/esp32-lvgl).

**Two cores.** On a dual-core ESP32 the widget draws with both by itself. Drawing on your own, split a
frame the same way: `mind_cubo_prepare` once, then its rows from both tasks (`mind_cubo_render_rows` by
blocks, or `mind_cubo_render_slice`); and with `mind_cubo_set_helper` the second task prepares the face
while the first prepares the body. The frame is the same to the pixel however it is split.

**Only what changed.** From one frame to the next the body usually stays where it was and only the face
moves: a blink, the mouth. Over a buffer that already holds the same body, `mind_cubo_prepare` has the
rows draw only the columns under the shapes of the face that changed (`mind_cubo_frame_rows` gives the
rows to share out), and `mind_cubo_swap_present` returns only the rectangle that differs from the frame
on screen, so less is sent to the panel. The widget and `mind_cubo_swap_*` do both by themselves, and
the frame is the whole redraw's, to the pixel.

**Holding the pose.** At rest the head drifts a fraction of a pixel a frame, and each such frame is a new
body: a whole redraw. `mind_cubo_lv_set_hold(0.35f)` on the widget's thread
(`mind_cubo_swap_set_hold` on your own two buffers) keeps the body as last drawn until the drift has
moved it that many pixels, while the eyes, the mouth and a moustache follow at every frame and the
breath moves by whole rows. It is off by default, because it changes the picture a little: the body
advances in steps of up to a third of a pixel. On the watch, a talking shape with a hat, a scarf,
glasses and a moustache goes from 18 to 28 frames a second with it (the thread asked for up to 30).
On a screen that small and dense a whole pixel (`1.0f`) is not seen either, and the body is then
drawn about half as often.

**Drafts while it moves fast.** A head that turns (the thinking spin) is a new body at every frame, so
the two savings above do not apply. `mind_cubo_lv_set_draft(1.5f)` (`mind_cubo_swap_set_draft` on your
own buffers) draws a frame that moves more than that many pixels from the last one as a draft: the
frame at half its size, then stretched over the box with a bilinear filter (each pixel becomes two by
two, mixed with its neighbours), in place and with no more memory. The first frame after the move is
drawn whole again. Off by default, as it softens the picture while it moves; on the watch the spin goes
from 16 to 24 frames a second, and on a screen that dense the softness is not seen in motion. The task
draws drafts only where they are needed: it times its frames, and while whole ones keep up with the rate
asked (`mind_cubo_lv_thread_fastest`) a fast move is drawn whole too; drafts that come out quick enough
for a whole frame to fit bring whole frames back, so a move that began while the device was busy does
not stay in drafts. On the watch a shape that wears
nothing turns sharp at its cap, 25 or 30 frames a second, and one with sunglasses, or fully dressed, turns
in drafts (`mind_cubo_lv_thread_stats` counts them). With your
own calls to `mind_cubo_prepare` and the rows functions, `mind_cubo_set_draft` asks for a draft and
`mind_cubo_finish` stretches it once its rows are drawn. A draft needs an even box that lies whole
inside the target; any other frame is drawn whole.

**Shapes, accessories and work memory.** The flat cube needs no work memory. A mesh body (the rounder
cube, `mind_cubo_set_mesh`, or one of the 14 shapes, `mind_cubo_set_avatar`) draws in work memory you give
it and keep: `mind_cubo_avatar_work_size()` fits any shape wearing any head and neck accessory, 176,456
bytes on the watch's level of detail (put it in PSRAM). `mind_cubo_avatar_work_size_bare()`, 122,716 there,
draws every shape without its hat or scarf; to dress later, allocate the larger size and call
`mind_cubo_set_avatar` again with it. The face accessories (glasses, moustaches) need none: they are drawn on the face.

**A little fast memory.** PSRAM is slow, and the rows read the work memory at every pixel. Give
`mind_cubo_set_fast_memory(mem, bytes)` some internal RAM before `mind_cubo_set_avatar` and the tables the
rows read the most live there instead: the rows' scratch and the vertices in
`mind_cubo_fast_memory_size()` bytes (19,452 at the watch's level of detail), then the colours (10 KB
more) and the triangles (68 KB more) if it is larger. The work memory stays as large; the frames are
the same, pixel for pixel. On the watch, a dressed avatar spinning in drafts goes from 24.4 frames a
second to 25.1 with those 19 KB, 25.4 with 29 KB and 26.4 with 97 KB; spinning in whole frames, from 17
to 18.2 with 19 KB; talking (already at its cap) does not change. It is optional: without it nothing changes.

**Its own tables on a device.** The engine's fixed tables are static: about 100 KB. Under ESP-IDF, in a
project that lets `.bss` live in PSRAM (`CONFIG_SPIRAM_ALLOW_BSS_SEG_EXTERNAL_MEMORY=y`), only what the
rows read at every pixel stays in internal RAM (36 KB: the frame's edges and tiles). The rest goes to
PSRAM (66 KB): the preparation's scratch, the notes of the last frames, the draft's lines and the mouth's
outline. Without that setting all of it is internal RAM.

**From a git checkout** (a submodule, as Mind's own ESP32-S3 watch firmware uses it; you do not need that
setup): ESP-IDF names a component after its
folder, and this folder is `c`, so give it a name with a link, `components/mind_faces -> <checkout>/c`
(the watch's is `components/mind_cubo`, and it requires `mind_cubo`), or add the link's folder to
`EXTRA_COMPONENT_DIRS`. For the same reason `override_path` cannot point at this folder: the component
would register as `c`.

## Desktop (CMake)

This folder is also a CMake project, outside ESP-IDF: the desktop library as the target
`mind_faces::mind_faces`.

```cmake
include(FetchContent)
FetchContent_Declare(mind_faces
    GIT_REPOSITORY https://github.com/juliopx/mind-faces.git
    GIT_TAG v0.1.1 # x-release-please-version
    SOURCE_SUBDIR c)
FetchContent_MakeAvailable(mind_faces)
target_link_libraries(your_app PRIVATE mind_faces::mind_faces)
```

`add_subdirectory(path/to/mind-faces/c mind_faces)` does the same from a checkout. Installed
(`cmake -S c -B build && cmake --build build && cmake --install build --prefix <prefix>`), it is a CMake
package: `find_package(mind_faces CONFIG REQUIRED)`. A complete app:
[`examples/desktop-c`](../examples/desktop-c).

## Names

One project has several names, each for a different tool:

| Name | What it is |
|---|---|
| `juliopx/mind_faces` | The ESP-IDF component on the ESP Component Registry (build name `juliopx__mind_faces`; `REQUIRES mind_faces`) |
| `mind_faces`, `mind_faces::mind_faces` | The CMake package (`find_package(mind_faces CONFIG REQUIRED)`) and its target; the former `mind_face::mind_face` still works with `add_subdirectory` |
| `mind_face` | The desktop library (`libmind_face.a`): header `mind_face.h`, functions `mind_face_*` |
| `mind_cubo` | The engine under both: headers `mind_cubo.h`, `mind_cubo_anim.h`, `mind_cubo_lvgl.h`; prefixes `mind_cubo_` and `mc_` |
| `mind_faces.h` | The generated header of shared numbers (`src/mind_faces.h`); every name starts `MF_` |

## Licence

Apache License 2.0, as the rest of the repository: [`LICENSE`](../LICENSE) and [`NOTICE`](../NOTICE)
(the registry's package carries both).
