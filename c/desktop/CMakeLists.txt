# The desktop library of Mind's face: a static library `mind_face` (target aliases mind_faces::mind_faces
# and mind_face::mind_face) from the engine's core sources plus the wrapper, with no ESP-IDF. Under
# ESP-IDF, ../CMakeLists.txt registers the component and never reads this folder.
#
# Standalone:   cmake -S c/desktop -B build && cmake --build build
# In a project: add_subdirectory(path/to/mind-faces/c) (or FetchContent with SOURCE_SUBDIR c)
#               target_link_libraries(app PRIVATE mind_faces::mind_faces)
# Installed:    cmake --install build --prefix <prefix>, then find_package(mind_faces CONFIG REQUIRED)
cmake_minimum_required(VERSION 3.16)
project(mind_face VERSION 0.4.0 LANGUAGES C) # x-release-please-version

# Tests and examples by default only when this folder is the top-level project.
if(CMAKE_SOURCE_DIR STREQUAL CMAKE_CURRENT_SOURCE_DIR)
    set(MIND_FACE_TOP ON)
else()
    set(MIND_FACE_TOP OFF)
endif()
option(MIND_FACE_EXAMPLES "Build the examples (png everywhere, metal on Apple)" ${MIND_FACE_TOP})
option(MIND_FACE_TESTS "Build the tests" ${MIND_FACE_TOP})
option(MIND_FACE_INSTALL "Install the library and its CMake package (find_package(mind_faces))" ${MIND_FACE_TOP})

set(MIND_CUBO_DIR ${CMAKE_CURRENT_LIST_DIR}/..)
set(MIND_CUBO_CORE mc_math mc_path mc_glyph mc_render mc_mesh mc_mesh_cube mc_swap mc_anim mc_avatar mc_accessory mc_accface mc_mesh_shapes_l4 mc_mesh_accessories_l4)
list(TRANSFORM MIND_CUBO_CORE PREPEND ${MIND_CUBO_DIR}/src/)
list(TRANSFORM MIND_CUBO_CORE APPEND .c)

# The desktop configuration of the engine (keep it in step with the Makefile): the alpha channel,
# the incremental clear up to the largest face, the tile pools and span masks for it, and the avatar
# meshes at level 4.
set(MIND_FACE_ENGINE_DEFS MC_ALPHA=1 MC_DIRTY_ROWS=2048 MC_EDGE_POOL=1024 MC_TILE_POOL=18432 MC_TILE_INDEX_POOL=65535 MC_SPAN_POOL=224 MC_WIND_POOL=1024
    MC_AVATAR_LEVEL=4)

add_library(mind_face STATIC ${MIND_CUBO_CORE} src/mind_face.c)
add_library(mind_faces::mind_faces ALIAS mind_face)
add_library(mind_face::mind_face ALIAS mind_face)
# Installed, the target is mind_faces::mind_faces too (EXPORT_NAME), so one name works every way.
set_target_properties(mind_face PROPERTIES C_STANDARD 99 C_STANDARD_REQUIRED ON C_EXTENSIONS OFF
                                           POSITION_INDEPENDENT_CODE ON EXPORT_NAME mind_faces)
target_compile_definitions(mind_face PRIVATE ${MIND_FACE_ENGINE_DEFS})
target_include_directories(mind_face
    PUBLIC $<BUILD_INTERFACE:${CMAKE_CURRENT_LIST_DIR}/include> $<INSTALL_INTERFACE:include>
    PRIVATE ${MIND_CUBO_DIR}/include ${MIND_CUBO_DIR}/src src)
if(CMAKE_C_COMPILER_ID MATCHES "Clang|GNU")
    target_compile_options(mind_face PRIVATE -O2 -Wall -Wextra -Wpedantic -Wshadow)
endif()
if(UNIX AND NOT APPLE)
    target_link_libraries(mind_face PUBLIC m)
endif()

# The CMake package: lib/cmake/mind_faces/mind_faces-config.cmake (and its version file), the static
# library and the one header. 0.x versions are compatible within a minor version.
if(MIND_FACE_INSTALL)
    include(GNUInstallDirs)
    include(CMakePackageConfigHelpers)
    set(MIND_FACES_CMAKE_DIR ${CMAKE_INSTALL_LIBDIR}/cmake/mind_faces)
    install(TARGETS mind_face EXPORT mind_faces-targets ARCHIVE DESTINATION ${CMAKE_INSTALL_LIBDIR})
    install(FILES include/mind_face.h DESTINATION ${CMAKE_INSTALL_INCLUDEDIR})
    install(EXPORT mind_faces-targets NAMESPACE mind_faces:: DESTINATION ${MIND_FACES_CMAKE_DIR})
    configure_package_config_file(cmake/mind_faces-config.cmake.in
        ${CMAKE_CURRENT_BINARY_DIR}/mind_faces-config.cmake INSTALL_DESTINATION ${MIND_FACES_CMAKE_DIR})
    write_basic_package_version_file(${CMAKE_CURRENT_BINARY_DIR}/mind_faces-config-version.cmake
        VERSION ${PROJECT_VERSION} COMPATIBILITY SameMinorVersion)
    install(FILES ${CMAKE_CURRENT_BINARY_DIR}/mind_faces-config.cmake
                  ${CMAKE_CURRENT_BINARY_DIR}/mind_faces-config-version.cmake
            DESTINATION ${MIND_FACES_CMAKE_DIR})
endif()

if(MIND_FACE_TESTS)
    enable_testing()
    add_executable(test_mind_face tests/test_mind_face.c)
    target_compile_definitions(test_mind_face PRIVATE ${MIND_FACE_ENGINE_DEFS})
    target_include_directories(test_mind_face PRIVATE ${MIND_CUBO_DIR}/include ${MIND_CUBO_DIR}/src src)
    target_link_libraries(test_mind_face PRIVATE mind_face)
    set_target_properties(test_mind_face PROPERTIES C_STANDARD 99)
    add_test(NAME mind_face COMMAND test_mind_face)

    add_executable(bench_mind_face tests/bench_mind_face.c)
    target_link_libraries(bench_mind_face PRIVATE mind_face)

    include(CheckLanguage)
    check_language(CXX)
    if(CMAKE_CXX_COMPILER)
        enable_language(CXX)
        add_library(mind_face_header_cxx OBJECT tests/header_cxx.cpp)
        target_link_libraries(mind_face_header_cxx PRIVATE mind_face)
        set_target_properties(mind_face_header_cxx PROPERTIES CXX_STANDARD 17 CXX_STANDARD_REQUIRED ON)
    endif()
endif()

if(MIND_FACE_EXAMPLES)
    add_library(mind_face_png_rgba STATIC examples/common/png_rgba.c)
    target_include_directories(mind_face_png_rgba PUBLIC examples/common)
    add_executable(png_example examples/png/main.c)
    target_link_libraries(png_example PRIVATE mind_face mind_face_png_rgba)
    if(APPLE)
        enable_language(OBJCXX)
        add_executable(metal_example examples/metal/main.mm)
        set_target_properties(metal_example PROPERTIES CXX_STANDARD 17 OBJCXX_STANDARD 17)
        target_compile_options(metal_example PRIVATE -fobjc-arc)
        target_link_libraries(metal_example PRIVATE mind_face mind_face_png_rgba "-framework Cocoa" "-framework Metal"
                                                    "-framework MetalKit" "-framework QuartzCore")
    endif()
endif()
