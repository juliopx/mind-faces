# desktop-c: Mind's face in a desktop C app

A CMake app that draws Mind's face with the desktop library (`mind_face.h`, the target
`mind_faces::mind_faces`) and writes one frame to a PPM file, then exits.

```sh
cmake -S . -B build
cmake --build build
./build/face_to_ppm face.ppm 256     # writes face.ppm, 256 x 256
```

`CMakeLists.txt` takes the library with `FetchContent` from the repository's `c/` folder
(`SOURCE_SUBDIR c`), pinned to a release tag. Inside the mind-faces repository it uses this checkout
instead, with no download; elsewhere, `-DFETCHCONTENT_SOURCE_DIR_MIND_FACES=<a checkout>` does the same.

From an installed copy instead:

```sh
cmake -S path/to/mind-faces/c -B build-lib && cmake --build build-lib
cmake --install build-lib --prefix "$HOME/.local"
cmake -S . -B build -DMIND_FACES_FROM_PACKAGE=ON -DCMAKE_PREFIX_PATH="$HOME/.local"
```

or with `add_subdirectory(path/to/mind-faces/c mind_faces)` in your own project. The library's API,
its pixels (premultiplied RGBA) and its limits: [`c/desktop/README.md`](../../c/desktop/README.md).
