#!/usr/bin/env bash
set -euo pipefail

# Cross-compile minimal FFmpeg (libavformat, libavcodec, libavutil) for Android
# with 16 KB page alignment for MP4 -> HLS (.ts) stream-copy segmentation.

FFMPEG_VERSION="${FFMPEG_VERSION:-7.1.1}"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ANDROID_SDK="${ANDROID_HOME:-$HOME/Android/Sdk}"
NDK_DIR="${ANDROID_NDK_HOME:-$(ls -d "$ANDROID_SDK"/ndk/* 2>/dev/null | sort -V | tail -n 1)}"

if [[ -z "${NDK_DIR:-}" || ! -d "$NDK_DIR" ]]; then
  echo "Error: Android NDK not found under $ANDROID_SDK/ndk"
  exit 1
fi

HOST_TAG="linux-x86_64"
TOOLCHAIN="$NDK_DIR/toolchains/llvm/prebuilt/$HOST_TAG"
API=26
WORK_DIR="/tmp/argus-ffmpeg-build"
SRC_DIR="$WORK_DIR/ffmpeg-$FFMPEG_VERSION"

mkdir -p "$WORK_DIR"
if [[ ! -d "$SRC_DIR" ]]; then
  TARBALL="$WORK_DIR/ffmpeg-$FFMPEG_VERSION.tar.xz"
  if [[ ! -f "$TARBALL" ]]; then
    echo "[FFmpeg] Downloading FFmpeg $FFMPEG_VERSION..."
    curl -L -o "$TARBALL" "https://ffmpeg.org/releases/ffmpeg-$FFMPEG_VERSION.tar.xz"
  fi
  echo "[FFmpeg] Extracting..."
  tar -xf "$TARBALL" -C "$WORK_DIR"
fi

build_abi() {
  local ABI="$1"
  local ARCH="$2"
  local TARGET_PREFIX="$3"

  local OUT_DIR="$REPO_ROOT/android/app/src/main/cpp/ffmpeg/$ABI"
  local JNILIBS_DIR="$REPO_ROOT/android/app/src/main/jniLibs/$ABI"
  local CC="$TOOLCHAIN/bin/${TARGET_PREFIX}${API}-clang"
  local CXX="$TOOLCHAIN/bin/${TARGET_PREFIX}${API}-clang++"
  local AR="$TOOLCHAIN/bin/llvm-ar"
  local RANLIB="$TOOLCHAIN/bin/llvm-ranlib"
  local STRIP="$TOOLCHAIN/bin/llvm-strip"

  echo "[FFmpeg] Building $ABI ($ARCH)..."
  pushd "$SRC_DIR" >/dev/null
  make distclean >/dev/null 2>&1 || true

  ./configure \
    --prefix="$OUT_DIR" \
    --enable-cross-compile \
    --target-os=android \
    --arch="$ARCH" \
    --cc="$CC" \
    --cxx="$CXX" \
    --ar="$AR" \
    --ranlib="$RANLIB" \
    --strip="$STRIP" \
    --sysroot="$TOOLCHAIN/sysroot" \
    --extra-ldflags="-Wl,-z,max-page-size=16384" \
    --enable-shared \
    --disable-static \
    --disable-doc \
    --disable-programs \
    --disable-everything \
    --enable-avformat \
    --enable-avcodec \
    --enable-avutil \
    --enable-demuxer=mov \
    --enable-muxer=hls,mpegts \
    --enable-protocol=file \
    --enable-bsf=h264_mp4toannexb,aac_adtstoasc \
    --disable-asm

  make -j"$(nproc)"
  make install
  popd >/dev/null

  mkdir -p "$JNILIBS_DIR"
  cp "$OUT_DIR/lib/libavformat.so" "$OUT_DIR/lib/libavcodec.so" "$OUT_DIR/lib/libavutil.so" "$JNILIBS_DIR/"
  echo "[FFmpeg] Installed $ABI into $OUT_DIR and $JNILIBS_DIR"
}

build_abi "arm64-v8a" "aarch64" "aarch64-linux-android"
build_abi "x86_64" "x86_64" "x86_64-linux-android"

echo "[FFmpeg] Done! Now rebuild Android APK with: cd android && ./gradlew assembleDebug"
