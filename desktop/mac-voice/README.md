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
- The page opens a random session on Record. The existing browser capture supplies mono 16 kHz signed 16-bit little-endian PCM. A serial queue runs whisper.cpp. The app starts preparing Metal in the background on launch. macOS may need to compile shaders on first launch or after an update. No audio or conversation models are loaded by that preparation. The multilingual and final Swedish models use Metal when available, with CPU fallback. The Swedish preview stays on Accelerate. The multilingual model identifies Swedish and English and reads English. KB-Whisper Tiny supplies Swedish drafts. KB-Whisper Small supplies Swedish final text.
- Preview samples cover up to 10 seconds. For uninterrupted turns over 28 seconds the Mac buffer can grow up to a single clip (90 seconds in SDP or 120 in Season Review) to resume processing at the next pause. Completed phrases use natural pauses, then the recorder checks their alignment against the encoded clip. Missing or misaligned worklet input uses the complete clip. Only final results go to the editable field. Check names and decisions before saving.
- Stop cancels a speculative draft. The final pass can queue immediately, and quit waits for native work to drain. Closing the editor, revoking access or navigating away discards late replies. The bridge has no file-writing, account or network commands. A failed final run keeps the original recording available for the browser's cached engine or a retry while the editor is open.
- Measure both the first useful phrase and Stop to editable text against the 2–5 second target. Use the same source and reference for both editors. Count latency until the final input is editable and review is unlocked. Check word errors, football terms and the last words against the previous version. An on-screen draft does not count as final text. Long uninterrupted speech, system load and fallback can increase latency.

## Checks

Run `node --test qa/season-review-voice-*.test.mjs` and the shared recorder browser tests. For native integration use a disposable WebKit session, synthetic or consented test clips, and no save. Confirm the first draft, final text, cancellation during model load, retry, and closing during a delayed reply. Check the app signature with `codesign --verify --strict` against the finished bundle. No local app, model, audio, test account or recording belongs in Git.
