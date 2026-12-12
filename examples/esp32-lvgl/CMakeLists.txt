# Mind's face on LVGL 9 (main/main.c). main/idf_component.yml brings LVGL and juliopx/mind_faces from the
# ESP Component Registry.
cmake_minimum_required(VERSION 3.16)

# Inside the mind-faces repository the engine is this checkout's c/ folder instead. ESP-IDF names a
# component after its folder, so `override_path` would register c/ as `c`; a link named mind_faces in the
# build directory gives it the registry's name, and the component manager takes a local component of that
# name for juliopx/mind_faces without downloading it. Copied out of the repository, this block does nothing.
set(mind_faces_checkout "${CMAKE_CURRENT_LIST_DIR}/../../c")
if(EXISTS "${mind_faces_checkout}/idf_component.yml")
    set(mind_faces_link "${CMAKE_BINARY_DIR}/components/mind_faces")
    file(MAKE_DIRECTORY "${CMAKE_BINARY_DIR}/components")
    if(NOT EXISTS "${mind_faces_link}")
        file(CREATE_LINK "${mind_faces_checkout}" "${mind_faces_link}" SYMBOLIC)
    endif()
    list(APPEND EXTRA_COMPONENT_DIRS "${mind_faces_link}")
endif()

include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(mind_faces_esp32_lvgl)
