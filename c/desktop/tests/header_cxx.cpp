// The public header compiles as C++17 (the host application's language), with every warning on.
#include "mind_face.h"

#include <type_traits>

static_assert(std::is_same<decltype(&mind_face_create), mind_face *(*)(const mind_face_config *)>::value,
              "C linkage, the C signature");

int mind_face_header_compiles_as_cxx()
{
    mind_face_config config = mind_face_default_config();
    config.size = 256;
    return config.size + static_cast<int>(MIND_FACE_SPEAKING);
}
