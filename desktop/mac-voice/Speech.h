#pragma once
#include <stdint.h>
#include <stdbool.h>

#ifdef __cplusplus
extern "C" {
#endif
typedef struct FSSpeech FSSpeech;
void fs_prepare_device(void);
FSSpeech *fs_load(const char *model_directory);
void fs_release(FSSpeech *engine);
// All calls except cancellation are serialized on the same private queue.
void fs_cancel(FSSpeech *engine, int32_t request);
const char *fs_recognize(FSSpeech *engine, int32_t request, const void *samples, int count,
                         const int32_t *cuts, int ncuts, bool preview);
void fs_forget_text(FSSpeech *engine);
#ifdef __cplusplus
}
#endif
