#!/bin/bash
# Build the private Mac client in a new directory. Never overwrite an existing app.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
test "$(uname -m)" = arm64 && test "$(uname -s)" = Darwin || exit 1
out=${1:?"Specify a new absolute build directory outside the repository"}
cache=${2:-"$out/cache"}
case "$out" in /*) ;; *) exit 2 ;; esac
mkdir "$out"
mkdir -p "$cache" "$out/whisper" "$out/tools"
fetch() {
  local file="$cache/$1" url="$2" sha="$3"
  if [[ ! -f "$file" ]]; then
    curl --proto '=https' --proto-redir '=https' --location --fail --retry 2 "$url" -o "$file"
  fi
  [[ "$(shasum -a 256 "$file" | cut -d' ' -f1)" = "$sha" ]] || { echo "Checksum mismatch: $1" >&2; exit 3; }
}
fetch cmake.whl https://files.pythonhosted.org/packages/7f/09/516b0d709672bc430eb13278f0316acd34869269447744f5d136daeef689/cmake-3.31.6-py3-none-macosx_10_10_universal2.whl da9d4fd9abd571fd016ddb27da0428b10277010b23bb21e3678f8b9e96e1686e
fetch whisper.tar.gz https://codeload.github.com/ggml-org/whisper.cpp/tar.gz/96ec4d9823e9d0211944172da35f9f29134af990 4d46e659151f31535b3947e322a58b0c604d3cbe93dfb284294e989a19d25ad7
fetch kb-tiny.bin https://huggingface.co/KBLab/kb-whisper-tiny/resolve/76d796af43a50fa34321efa562c9b9887a187463/ggml-model.bin 054187c95948ee0455d428db0c0d6c84d6c6157dab72e86857ced13233118b03
fetch kb-small.bin https://huggingface.co/KBLab/kb-whisper-small/resolve/3564d61a42fc210ceaa55a22a96dd64478959c78/ggml-model.bin de6911330cbdc131362f7a955682b65c8a5a2394caba73e7ea821a9822efb8c6
fetch multi-tiny.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-tiny.bin be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21
fetch whisper-license https://raw.githubusercontent.com/openai/whisper/main/LICENSE b5d65a59060e68c4ff940e1eddfa6f94b2d68fdf58ed7f4dd57721c997e35e9d
unzip -q "$cache/cmake.whl" -d "$out/tools"
tar -xzf "$cache/whisper.tar.gz" -C "$out/whisper" --strip-components=1
cmake="$out/tools/cmake/data/bin/cmake"
"$cmake" -S "$out/whisper" -B "$out/build" -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_OSX_DEPLOYMENT_TARGET=14.0 -DCMAKE_OSX_ARCHITECTURES=arm64 \
  -DBUILD_SHARED_LIBS=OFF -DGGML_METAL=ON -DGGML_METAL_EMBED_LIBRARY=ON -DGGML_NATIVE=OFF -DWHISPER_BUILD_EXAMPLES=OFF \
  -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF -DWHISPER_CURL=OFF
"$cmake" --build "$out/build" --target whisper -j 4

app="$out/Football Science.app"
res="$app/Contents/Resources"
mkdir -p "$res" "$app/Contents/MacOS" "$out/App.iconset"
cp Info.plist "$app/Contents/"
cp "$cache"/{kb-tiny,kb-small,multi-tiny}.bin "$res/"
cp "$cache/whisper-license" "$res/OpenAI-MIT.txt"
cp "$out/whisper/LICENSE" "$res/whisper.cpp-MIT.txt"
cp ../../node_modules/playwright/LICENSE "$res/Apache-2.0.txt"
cp NOTICE.txt "$res/"
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" ../../assets/pwa/icon-512.png --out "$out/App.iconset/icon_${size}x${size}.png" >/dev/null
  if [[ $size != 512 ]]; then
    sips -z "$((size*2))" "$((size*2))" ../../assets/pwa/icon-512.png --out "$out/App.iconset/icon_${size}x${size}@2x.png" >/dev/null
  fi
done
iconutil -c icns "$out/App.iconset" -o "$res/App.icns"
bash link.sh "$out"
