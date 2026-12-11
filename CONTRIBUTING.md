# Contributing to Argus

Thank you for helping make Argus simple, reliable, and usable for everyone!

## Development Setup

```bash
git clone https://github.com/jsndz/argus.git
cd argus
npm install
npm run setup:binaries   # Downloads pinned MediaMTX binary into ./bin/
npm start
```

Ensure `ffmpeg` and `ffprobe` are available on your `PATH` (or placed in `./bin/`).

## Test desktop installers locally

Run this from the repository root on the OS you want to test. Use Git Bash on Windows. Install [Tauri's platform prerequisites](https://v2.tauri.app/start/prerequisites/) and Bun first. On Linux and macOS, install FFmpeg so `ffmpeg` and `ffprobe` are on your `PATH`. The preparation script downloads the Windows copies.

```bash
npm ci
npm install --no-save @tauri-apps/cli
bash scripts/prepare-desktop-binaries.sh
npm run tauri:build
```

The release workflow uses the same preparation script. Open the installer from `src-tauri/target/release/bundle/`, launch the installed app, and try playing a video. A Windows VM on Linux can run the Windows build and installer checks. Use macOS for the macOS installer check.

For Android on Linux, use JDK 17 and install SDK 36, build tools 36.0.0, NDK 27.2.12479018, and CMake 3.22.1. Set `ANDROID_NDK_HOME` to that NDK if you have multiple versions installed.

Build the APK at `android/app/build/outputs/apk/debug/app-debug.apk`.

```bash
bash scripts/build-android-ffmpeg.sh
(cd android && bash gradlew assembleDebug)
```

## Running Tests

```bash
node --test test/binaries.test.js test/firewall.test.js test/mdns.test.js test/media.test.js test/network.test.js test/stream.test.js test/vod.test.js test/dvr.test.js test/routes.test.js
```

## Guidelines

- Keep modules focused and avoid duplicating logic across routes or helpers.
- Never introduce OS-specific assumptions (like Linux-only `ufw` commands) without branching on `process.platform`.
- Add unit tests under `test/` for any new backend logic or route changes.
- Open an issue first if you are proposing a large architectural change.
