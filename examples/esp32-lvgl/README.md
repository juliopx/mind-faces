# esp32-lvgl: Mind's face on an ESP32 with LVGL 9

An ESP-IDF app that shows Mind's face with the component `juliopx/mind_faces` and its LVGL widget
(`mind_cubo_lvgl.h`), and changes Mind's state every three seconds. It needs no particular board: its
240 x 240 display only counts the bands LVGL flushes and prints how many per second. To see the face, put
your panel's driver in `flush()` in `main/main.c`, or create the display with your board's support package
(or `esp_lvgl_port`) instead of the one there.

ESP-IDF 5.4 or newer; the repository's CI builds it for the ESP32-S3 with 5.4 and 5.5. About 130 KB of free
RAM: the face's buffer (231 x 231 RGB565) and one LVGL band.

```sh
idf.py set-target esp32s3
idf.py build flash monitor
```

- `main/idf_component.yml` brings `lvgl/lvgl` and `juliopx/mind_faces`; the component manager adds both to
  `main`'s requirements. Another component of yours names the face `mind_faces` in `REQUIRES`.
- Inside the mind-faces repository, `CMakeLists.txt` builds against this checkout's `c/` folder instead of
  the registry (it says why there). Copied elsewhere, the app takes the component from the registry.
- `sdkconfig.defaults`: 16-bit colour, LVGL's allocations from the system heap (the face's buffer does not
  fit LVGL's own 64 KB pool), a 1 kHz tick.

The component's guide: [`c/README.md`](../../c/README.md).
