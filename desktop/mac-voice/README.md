# Football Science for Mac

Open Football Science.app and sign in to the same Live account. Use Record in Season Review or More → SDP. The Mac app has its own WebKit sign-in session. The platform remains responsible for owner access, administrator access, consent, editing and saving. Ordinary browsers keep their existing on-device recognizer.

## Local build

Use Apple silicon, macOS 14 or later, Apple Command Line Tools with a current SDK and the repository's installed dependencies. From the repository root run

```sh
bash desktop/mac-voice/build.sh "$TMPDIR/fs-voice-build-$(date +%s)"
```

Choose a fresh output directory. The optional second argument points to an absolute download cache. The build checks SHA-256 before using downloaded tools, source or weights. The resulting app contains three unmodified models and the licence texts. Its ad hoc signature is for local use. It is not a notarized download. Move the finished bundle into your own Applications directory. A rebuild or signature change may cause macOS to ask for microphone access again.

## Operation

- Only the top-level page at https://footballscience.xyz can send version 1 messages. WebKit and the JS client both check the origin. There is no local server or custom URL scheme.
- The page opens a random session on Record. The existing browser capture supplies mono 16 kHz signed 16-bit little-endian PCM. A serial queue runs whisper.cpp with Accelerate. The multilingual model identifies Swedish and English and reads English. KB-Whisper Tiny supplies Swedish drafts. KB-Whisper Small supplies Swedish final text.
- Preview samples cover up to 10 seconds. Completed phrases use natural pauses, then the recorder checks their alignment against the encoded clip. Missing or misaligned worklet input uses the complete clip. Only final results go to the editable field. Check names and decisions before saving.
- Stop cancels a speculative draft. Closing the editor, revoking access or navigating away discards late replies. The bridge has no file-writing, account or network commands. A failed final run keeps the original recording available for the browser's cached engine or a retry while the editor is open.
- The timing target is 2–5 seconds to the first useful phrase. Benchmark with a known recording, include warm-up, record time from Stop to editable text separately, and check the final words. Long uninterrupted speech, system load and fallback can increase latency.

## Checks

Run `node --test qa/season-review-voice-*.test.mjs` and the shared recorder browser tests. For native integration use a disposable WebKit session, synthetic or consented test clips, and no save. Confirm the first draft, final text, cancellation during model load, retry, and closing during a delayed reply. Check the app signature with `codesign --verify --strict` against the finished bundle. No local app, model, audio, test account or recording belongs in Git.
