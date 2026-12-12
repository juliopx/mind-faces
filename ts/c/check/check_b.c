/* The second translation unit of the compile check: the header again, and every kind of scalar. */
#include "../mind_faces.h"

float mf_check_scalars(void);

float mf_check_scalars(void)
{
    const double feature = MF_FEATURE_CHROMA_GAIN * MF_FEATURE_DARKEN_L;
    const unsigned shade = MF_SHADE_RGB;
    const char *letters = MF_MOUTH_LETTERS_A MF_BABBLE_CONSONANTS MF_MOUTH_VOWELS;
    return MF_CUBE_HALF + MF_FRAME_MS * (float)MF_MOUTH_SAMPLES_PER_SEGMENT + (float)feature
        + (float)(shade & 0xffu) + (float)letters[0] + MF_HEAD_CORRECTION_LIMIT_X_DEG;
}
