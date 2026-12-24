# mind_faces: Mind's face, a portable C99 renderer (core: no ESP-IDF or LVGL dependency). This file is
# two things:
# - under ESP-IDF (ESP_PLATFORM), the component: the ESP Component Registry's juliopx/mind_faces
#   (build name juliopx__mind_faces, required as mind_faces), or a local folder that gives it its
#   name (the watch's components/mind_cubo link, the bench's build-dir link);
# - anywhere else, a plain CMake project for desktop apps: the desktop library (desktop/, the target
#   mind_faces::mind_faces), for add_subdirectory(), FetchContent (SOURCE_SUBDIR c) or an install
#   that find_package(mind_faces) reads.
if(ESP_PLATFORM)
    idf_component_register(SRCS src/mc_math.c src/mc_path.c src/mc_glyph.c src/mc_render.c src/mc_mesh.c src/mc_mesh_cube.c src/mc_swap.c src/mc_anim.c
                                src/mc_avatar.c src/mc_accessory.c src/mc_accface.c src/mc_mesh_shapes_l3.c src/mc_mesh_accessories_l3.c
                           INCLUDE_DIRS include)
    # The renderer is float-heavy: optimise it for speed whatever the project's level.
    target_compile_options(${COMPONENT_LIB} PRIVATE -O2 -Wall -Wextra -Wno-unused-parameter)

    # The LVGL glue, only when LVGL is part of the build (as esp_lvgl_port adds its optional parts:
    # build components are known only after registration, so the glue is a library of its own).
    idf_build_get_property(build_components BUILD_COMPONENTS)
    set(mind_cubo_lvgl_dep "")
    if("lvgl__lvgl" IN_LIST build_components)
        set(mind_cubo_lvgl_dep lvgl__lvgl)
    elseif("lvgl" IN_LIST build_components)
        set(mind_cubo_lvgl_dep lvgl)
    endif()
    if(mind_cubo_lvgl_dep)
        add_library(mind_cubo_lvgl STATIC src/mind_cubo_lvgl.c)
        target_include_directories(mind_cubo_lvgl PUBLIC include)
        target_compile_options(mind_cubo_lvgl PRIVATE -O2 -Wall -Wextra -Wno-unused-parameter)
        target_link_libraries(mind_cubo_lvgl PUBLIC idf::${mind_cubo_lvgl_dep} ${COMPONENT_LIB})
        target_link_libraries(mind_cubo_lvgl PRIVATE idf::esp_timer)   # the stats (LVGL needs it too)
        target_link_libraries(${COMPONENT_LIB} INTERFACE mind_cubo_lvgl)
    endif()
else()
    cmake_minimum_required(VERSION 3.16)
    project(mind_faces VERSION 0.4.0 LANGUAGES C) # x-release-please-version

    # Tests, examples and the install rules by default only when this folder is the top-level project
    # (FetchContent and add_subdirectory leave them out).
    if(CMAKE_SOURCE_DIR STREQUAL CMAKE_CURRENT_SOURCE_DIR)
        set(MIND_FACES_TOP ON)
    else()
        set(MIND_FACES_TOP OFF)
    endif()
    option(MIND_FACES_TESTS "Build the desktop library's tests" ${MIND_FACES_TOP})
    option(MIND_FACES_EXAMPLES "Build the desktop library's examples" ${MIND_FACES_TOP})
    option(MIND_FACES_INSTALL "Install the desktop library and its CMake package (find_package(mind_faces))" ${MIND_FACES_TOP})
    set(MIND_FACE_TESTS ${MIND_FACES_TESTS})
    set(MIND_FACE_EXAMPLES ${MIND_FACES_EXAMPLES})
    set(MIND_FACE_INSTALL ${MIND_FACES_INSTALL})
    if(MIND_FACES_TESTS)
        enable_testing()
    endif()
    add_subdirectory(desktop)
endif()
