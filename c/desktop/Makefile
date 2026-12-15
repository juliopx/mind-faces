# The desktop library of Mind's face (libmind_face.a) without CMake: the engine's core sources plus the
# wrapper, built with the desktop configuration below. The ESP-IDF component (../CMakeLists.txt) never
# reads this folder.
#
#   make            the library
#   make test       the wrapper's tests          make leaks   the tests under leaks(1) (macOS)
#   make sizing     the pools at the largest box make bench   ms per frame (sizes, scenes, blur)
#   make examples   examples/png (any platform) and, on macOS, examples/metal
#   make clean
CC ?= cc
CXX ?= c++
OUT ?= build
WARN = -Wall -Wextra -Wpedantic -Wshadow
CFLAGS ?= -O2
# The desktop configuration of the engine: the alpha channel (MIND_CUBO_RGBA8888_PREMUL), the
# incremental clear up to the largest face, and the tile pools and span masks for it (`make sizing`
# measures what 2048 px needs). Keep it in step with CMakeLists.txt.
# The avatar meshes at level 4 (2,562 vertices each; the watch's are level 3).
DESKTOP_DEFS = -DMC_ALPHA=1 -DMC_DIRTY_ROWS=2048 -DMC_EDGE_POOL=1024 -DMC_TILE_POOL=18432 -DMC_TILE_INDEX_POOL=65535 -DMC_SPAN_POOL=224 -DMC_WIND_POOL=1024 \
               -DMC_AVATAR_LEVEL=4
ALL_CFLAGS = -std=c99 $(CFLAGS) $(WARN) $(DESKTOP_DEFS) -Iinclude -I../include -I../src

CORE = mc_math mc_path mc_glyph mc_render mc_mesh mc_mesh_cube mc_swap mc_anim mc_avatar mc_accessory mc_accface mc_mesh_shapes_l4 mc_mesh_accessories_l4
OBJ = $(CORE:%=$(OUT)/%.o) $(OUT)/mind_face.o
HDR = include/mind_face.h src/mind_face_internal.h $(wildcard ../include/*.h ../src/*.h)
LIB = $(OUT)/libmind_face.a

UNAME := $(shell uname -s)

all: $(LIB)

$(OUT):
	mkdir -p $(OUT)

$(OUT)/%.o: ../src/%.c $(HDR) Makefile | $(OUT)
	$(CC) $(ALL_CFLAGS) -c $< -o $@

$(OUT)/mind_face.o: src/mind_face.c $(HDR) Makefile | $(OUT)
	$(CC) $(ALL_CFLAGS) -c $< -o $@

$(LIB): $(OBJ)
	rm -f $@
	ar rcs $@ $(OBJ)

# The tests, and the public header compiled as C++17.
$(OUT)/test_mind_face: tests/test_mind_face.c $(LIB)
	$(CC) $(ALL_CFLAGS) -Isrc $< $(LIB) -lm -o $@

$(OUT)/header_cxx.o: tests/header_cxx.cpp include/mind_face.h | $(OUT)
	$(CXX) -std=c++17 $(CFLAGS) $(WARN) -Iinclude -c $< -o $@

test: $(OUT)/test_mind_face $(OUT)/header_cxx.o
	$(OUT)/test_mind_face

leaks: $(OUT)/test_mind_face
	leaks --atExit -- $(OUT)/test_mind_face

# The pools at the largest face: the engine built again with its counters (MC_STATS).
$(OUT)/sizing: tests/sizing.c $(CORE:%=../src/%.c) $(HDR) Makefile | $(OUT)
	$(CC) $(ALL_CFLAGS) -DMC_STATS $< $(CORE:%=../src/%.c) -lm -o $@

sizing: $(OUT)/sizing
	$(OUT)/sizing

$(OUT)/bench_mind_face: tests/bench_mind_face.c $(LIB)
	$(CC) $(ALL_CFLAGS) -Isrc $< $(LIB) -lm -o $@

bench: $(OUT)/bench_mind_face
	$(OUT)/bench_mind_face

$(OUT)/png_example: examples/png/main.c examples/common/png_rgba.c examples/common/png_rgba.h $(LIB)
	$(CC) $(ALL_CFLAGS) -Iexamples/common examples/png/main.c examples/common/png_rgba.c $(LIB) -lm -o $@

EXAMPLES = $(OUT)/png_example
ifeq ($(UNAME),Darwin)
EXAMPLES += $(OUT)/metal_example
$(OUT)/metal_example: examples/metal/main.mm examples/common/png_rgba.c examples/common/png_rgba.h $(LIB)
	$(CC) $(ALL_CFLAGS) -Iexamples/common -c examples/common/png_rgba.c -o $(OUT)/png_rgba.o
	$(CXX) -std=c++17 -fobjc-arc $(CFLAGS) $(WARN) -Iinclude -Iexamples/common examples/metal/main.mm $(OUT)/png_rgba.o \
		$(LIB) -framework Cocoa -framework Metal -framework MetalKit -framework QuartzCore -o $@
endif

examples: $(EXAMPLES)

clean:
	rm -rf $(OUT)

.PHONY: all test leaks sizing bench examples clean
