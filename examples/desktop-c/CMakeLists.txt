# A desktop app that draws Mind's face once and writes it to a PPM file. The library comes from
# FetchContent (the repository's c/ folder, target mind_faces::mind_faces); inside the mind-faces
# repository it is this checkout instead, and with -DMIND_FACES_FROM_PACKAGE=ON an installed copy
# (find_package, CMAKE_PREFIX_PATH pointing at its prefix).
cmake_minimum_required(VERSION 3.16)
project(mind_faces_desktop_example LANGUAGES C)

option(MIND_FACES_FROM_PACKAGE "Use an installed mind_faces (find_package) instead of FetchContent" OFF)

if(MIND_FACES_FROM_PACKAGE)
    find_package(mind_faces CONFIG REQUIRED)
else()
    include(FetchContent)
    # Inside the repository: this checkout, with no download.
    if(NOT DEFINED FETCHCONTENT_SOURCE_DIR_MIND_FACES AND EXISTS "${CMAKE_CURRENT_LIST_DIR}/../../c/CMakeLists.txt")
        set(FETCHCONTENT_SOURCE_DIR_MIND_FACES "${CMAKE_CURRENT_LIST_DIR}/../..")
    endif()
    FetchContent_Declare(mind_faces
        GIT_REPOSITORY https://github.com/juliopx/mind-faces.git
        GIT_TAG v0.1.1 # x-release-please-version
        GIT_SHALLOW TRUE
        SOURCE_SUBDIR c)
    FetchContent_MakeAvailable(mind_faces)
endif()

add_executable(face_to_ppm main.c)
set_target_properties(face_to_ppm PROPERTIES C_STANDARD 99 C_STANDARD_REQUIRED ON)
target_link_libraries(face_to_ppm PRIVATE mind_faces::mind_faces)
