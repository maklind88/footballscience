#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
out="$1"
app="$out/Football Science.app"
libs="$out/build/ggml/src"
xcrun clang++ -O3 -DNDEBUG -std=c++17 -target arm64-apple-macosx14.0 \
  -I"$out/whisper/include" -I"$out/whisper/ggml/include" -c Speech.cpp -o "$out/Speech.o"
xcrun swiftc -O -swift-version 5 -parse-as-library -target arm64-apple-macosx14.0 \
  -import-objc-header Speech.h App.swift VoiceBridge.swift "$out/Speech.o" \
  "$out/build/src/libwhisper.a" "$libs/libggml.a" "$libs/libggml-cpu.a" \
  "$libs/ggml-blas/libggml-blas.a" "$libs/ggml-metal/libggml-metal.a" "$libs/libggml-base.a" \
  -framework Accelerate -framework Metal -framework MetalKit -lc++ \
  -o "$app/Contents/MacOS/FootballScienceVoice"
codesign --force --sign - --options runtime --entitlements Voice.entitlements "$app"
codesign --verify --strict "$app"
