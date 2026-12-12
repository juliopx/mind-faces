# On-device benchmark of mind_cubo (core + LVGL glue linked): prints ms per frame per scene on one
# core and split over both, frame buffer in PSRAM and in internal RAM, and (MC_PROFILE) cycles per
# stage. A standalone project; main/idf_component.yml brings LVGL, and the engine (c/) is added
# below under the name the watch gives it:
#   idf.py -C c/bench_s3 -B /tmp/mind_cubo_bench -D IDF_TARGET=esp32s3 -p <port> flash monitor
cmake_minimum_required(VERSION 3.16)

# ESP-IDF names a component after its directory's basename (component.cmake: `component_name` is
# the directory's NAME), whatever key a manifest declares it under, so c/ would register as `c`.
# A link named mind_cubo in the build directory gives the engine its name, as the watch's
# components/mind_cubo link does. It lives in the build directory, not in the source tree, so no
# tool that walks the repository meets a link back to its parent.
set(mind_cubo_link "${CMAKE_BINARY_DIR}/components/mind_cubo")
file(MAKE_DIRECTORY "${CMAKE_BINARY_DIR}/components")
if(NOT EXISTS "${mind_cubo_link}")
    file(CREATE_LINK "${CMAKE_CURRENT_LIST_DIR}/.." "${mind_cubo_link}" SYMBOLIC)
endif()
set(EXTRA_COMPONENT_DIRS "${mind_cubo_link}")

set(COMPONENTS main)
include($ENV{IDF_PATH}/tools/cmake/project.cmake)
idf_build_set_property(COMPILE_DEFINITIONS "MC_PROFILE" APPEND)  # per-stage cycles (a little overhead)
project(mind_cubo_bench)
