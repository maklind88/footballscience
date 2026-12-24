#include "Speech.h"
#include "whisper.h"
#include "ggml-backend.h"
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdlib>
#include <memory>
#include <string>
#include <vector>

namespace {
constexpr int rate = 16000;
constexpr int threads = 4;
using Model = std::unique_ptr<whisper_context, decltype(&whisper_free)>;

Model model(const std::string &path, bool accelerate = true) {
    auto params = whisper_context_default_params();
    params.use_gpu = accelerate;
    Model context(whisper_init_from_file_with_params(path.c_str(), params), whisper_free);
    if (!context && accelerate) return model(path, false);
    return context;
}
}

struct FSSpeech {
    Model multi, draft, swedish;
    std::atomic<int32_t> cancelled{0};
    int32_t request = 0;
    std::string result;

    explicit FSSpeech(const std::string &root)
        : multi(model(root + "/multi-tiny.bin")), draft(model(root + "/kb-tiny.bin", false)),
          swedish(model(root + "/kb-small.bin")) {}
    bool stopped() const { return cancelled.load() >= request; }

    // Language detection is restricted to the two languages of the shared
    // recorder. A football term in a short Swedish turn can sound English.
    struct Scores {
        float sv, en;
        // Match the two-logit margin of the web accuracy profile.
        bool swedish() const { return sv * std::exp(2.f) > en; }
    };

    bool detect(const float *samples, int count, Scores &out) {
        if (stopped() || whisper_pcm_to_mel(multi.get(), samples, count, threads)) return false;
        std::vector<float> scores(whisper_lang_max_id() + 1);
        if (whisper_lang_auto_detect(multi.get(), 0, threads, scores.data()) < 0) return false;
        out = {scores[whisper_lang_id("sv")], scores[whisper_lang_id("en")]};
        return !stopped();
    }

    bool decode(const float *samples, int count, int language, bool preview) {
        auto *ctx = language ? (preview ? draft : swedish).get() : multi.get();
        auto p = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
        p.n_threads = threads;
        p.language = language ? "sv" : "en";
        p.translate = false;
        p.greedy.best_of = 1;
        p.no_context = true;
        // Without timestamps Whisper advances a fixed 30 seconds even when
        // the first chunk ended early. Let it seek for uninterrupted speech.
        p.single_segment = count <= 28 * rate;
        p.no_timestamps = p.single_segment;
        p.print_special = p.print_realtime = p.print_timestamps = p.print_progress = false;
        p.temperature_inc = 0;
        p.abort_callback_user_data = this;
        p.abort_callback = [](void *data) { return static_cast<FSSpeech *>(data)->stopped(); };
        if (stopped() || whisper_full(ctx, p, samples, count) || stopped()) return false;
        std::string phrase;
        for (int i = 0; i < whisper_full_n_segments(ctx); i++) {
            phrase += whisper_full_get_segment_text(ctx, i);
        }
        if (phrase.find_first_not_of(" \r\n\t") == std::string::npos) return false;
        if (!result.empty() && phrase.front() != ' ') result += ' ';
        result += phrase;
        return true;
    }
};

void fs_prepare_device() {
    // Initialise the Metal backend once. Model weights and microphone input
    // remain scoped to a recording session.
    whisper_log_set([](ggml_log_level, const char *, void *) {}, nullptr);
    // Let macOS reclaim idle pages on low-memory Macs. ggml otherwise
    // keeps the entire GPU working set resident for three minutes.
    setenv("GGML_METAL_NO_RESIDENCY", "1", 0);
    ggml_backend_dev_count();
}

FSSpeech *fs_load(const char *directory) {
    auto engine = std::make_unique<FSSpeech>(directory);
    if (!engine->multi || !engine->draft || !engine->swedish) return nullptr;
    return engine.release();
}

void fs_release(FSSpeech *engine) { delete engine; }
void fs_cancel(FSSpeech *engine, int32_t request) { engine->cancelled.store(request); }
void fs_forget_text(FSSpeech *engine) { engine->result.clear(); }

const char *fs_recognize(FSSpeech *engine, int32_t request, const void *input, int count,
                         const int32_t *cuts, int ncuts, bool preview) {
    if (!engine || !input || count < 1 || count > rate * (preview ? 10 : 121) ||
        ncuts < 0 || ncuts > 13 || (ncuts && !cuts)) return nullptr;
    engine->request = request;
    engine->result.clear();
    if (engine->stopped()) return nullptr;
    const auto *pcm = static_cast<const uint8_t *>(input);
    std::vector<float> audio(count);
    int audible = 0;
    for (int i = 0; i < count; i++) {
        const auto value = int16_t(pcm[2*i] | int(pcm[2*i+1]) << 8);
        audio[i] = value / 32768.f;
        if (std::abs(audio[i]) > .003f) audible++;
    }
    if (audible < rate / 20) return "";
    std::vector<FSSpeech::Scores> turns(ncuts + 1);
    bool hasSwedish = false, disputed = false;
    for (int i = 0; i <= ncuts; i++) {
        const int start = i ? cuts[i-1] : 0;
        const int end = i == ncuts ? count : cuts[i];
        if (end <= start || end > count || (ncuts && end - start < rate / 4)) return nullptr;
        if (!engine->detect(audio.data() + start, end - start, turns[i])) return nullptr;
        if (turns[i].swedish()) hasSwedish = true;
        else if (turns[i].en < .90f) disputed = true;
    }
    // Short turns can be misheard as English. Resolve only disputed
    // switches against the whole window. Keep confident English intact.
    bool swedishContext = false;
    if (hasSwedish && disputed && count <= 28 * rate) {
        FSSpeech::Scores context;
        if (!engine->detect(audio.data(), count, context)) return nullptr;
        swedishContext = context.sv > .60f && context.en < .10f;
    }

    // Preserve context and use a single decoder pass for neighbouring turns
    // in the same language, including the original pauses and final words.
    int from = 0, start = 0, language = -1;
    for (int i = 0; i <= ncuts; i++) {
        const int end = i == ncuts ? count : cuts[i];
        const int next = turns[i].swedish() || (swedishContext && turns[i].en < .90f);
        // If the worklet was unavailable, avoid merging turns beyond a
        // model window. Split at an actual pause with enough context left.
        const bool split = count - from > 28 * rate && (start - from >= 17 * rate || end - from > 27 * rate);
        if (language >= 0 && (next != language || split)) {
            if (!engine->decode(audio.data() + from, start - from, language, preview)) return nullptr;
            from = start;
        }
        language = next;
        start = end;
    }
    if (!engine->decode(audio.data() + from, count - from, language, preview)) return nullptr;
    return engine->result.c_str();
}
