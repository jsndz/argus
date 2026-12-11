#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
TARGET=${1:-$(rustc -vV | sed -n 's/^host: //p')}

npm run setup:binaries
mkdir -p src-tauri/binaries
if [[ "$TARGET" == *"windows"* ]]; then
  bun build --compile index.js --outfile "src-tauri/binaries/argus-server-${TARGET}.exe"
  cp bin/mediamtx.exe "src-tauri/binaries/mediamtx-${TARGET}.exe"
  ffmpeg_dir=$(mktemp -d)
  trap 'rm -rf -- "$ffmpeg_dir"' EXIT
  (
    cd "$ffmpeg_dir"
    curl --fail --location --retry 3 --retry-delay 5 --output ffmpeg.zip \
      https://github.com/GyanD/codexffmpeg/releases/download/7.1.1/ffmpeg-7.1.1-essentials_build.zip
    powershell -NoProfile -Command '$ErrorActionPreference = "Stop"; Expand-Archive -Path ffmpeg.zip -DestinationPath extracted -Force'
  )
  cp "$ffmpeg_dir"/extracted/*/bin/ffmpeg.exe "src-tauri/binaries/ffmpeg-${TARGET}.exe"
  cp "$ffmpeg_dir"/extracted/*/bin/ffprobe.exe "src-tauri/binaries/ffprobe-${TARGET}.exe"
else
  bun build --compile index.js --outfile "src-tauri/binaries/argus-server-${TARGET}"
  cp bin/mediamtx "src-tauri/binaries/mediamtx-${TARGET}"
  cp "$(command -v ffmpeg)" "src-tauri/binaries/ffmpeg-${TARGET}"
  cp "$(command -v ffprobe)" "src-tauri/binaries/ffprobe-${TARGET}"
  chmod +x src-tauri/binaries/*
fi
