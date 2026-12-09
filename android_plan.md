# Android hosting app for Argus

## Summary

Build a standalone APK for Android 16 that hosts Argus without a computer. Support both shared broadcasts and independent video playback over existing Wi-Fi or the phone’s hotspot.

Target approximately 10 simultaneous viewers using browser-compatible MP4 files. Actual capacity must be measured on the host phone; its model and hotspot client limit are still unknown.

## Implementation

- Add an Android project using Kotlin, Jetpack Compose, and an embedded HTTP server. Keep the existing desktop app operational.
- Provide a minimal host screen: video library, Add video, Start/Stop hosting, Start/Stop broadcast, and Share link/QR. Keep diagnostics expandable.
- Bundle the existing web player and HLS library in the APK. Viewers open the phone’s address in their browser; no installation or internet connection is required.
- Replace Node.js, Docker, and MediaMTX on Android with native hosting components. Use Android-built FFmpeg libraries through JNI for media inspection and segmentation, without launching shell executables.
- Import videos through Android’s file picker into app-owned storage. Accept MP4 with H.264 video and AAC audio, including silent video. Reject incompatible codecs with a clear explanation; defer conversion.
- Prepare HLS segments once per imported video using stream copying. Show preparation progress and allow cancellation; clean up incomplete imports and report insufficient storage.
- Support one looping live broadcast initially. Generate a moving HLS playlist from prepared segments using a monotonic playback clock, increasing sequence numbers and discontinuities at loop boundaries. Viewers join near the current broadcast position; frame-perfect synchronization is outside this version.
- Serve independent playback from the original MP4 with HTTP range support. Stream files from disk without loading whole videos into memory.

## Android lifecycle and connectivity

- Run hosting as a user-started `connectedDevice` foreground service with a persistent Stop action. Acquire the necessary wake lock while hosting and release resources on stop. Follow Android’s [foreground service requirements](https://developer.android.com/develop/background-work/services/fgs/service-types).
- Support existing Wi-Fi and manually enabled system hotspots. Also offer Android’s [local-only hotspot](https://developer.android.com/develop/connectivity/wifi/localonlyhotspot) when available, requesting Nearby devices permission when needed.
- Discover actual interface addresses rather than assuming a hotspot IP. Show the selected network’s watch link and refresh it when connectivity changes.
- Keep library and broadcast controls inside the Android app. Expose viewer endpoints on the network; do not expose remote upload, deletion, or hosting controls.
- Persist imported videos across restarts. After process termination or reboot, return to a stopped state and require the user to restart hosting.
- Build native libraries with [16 KB page-size support](https://developer.android.com/guide/practices/page-sizes). Target SDK 36 and test Android 16 local-network permission denial and opt-in restrictions.

## Interfaces and compatibility

- Preserve the viewer routes and response fields consumed by the existing player: `/watch`, media listing, media streaming/download, status, QR sharing, and `/hls/live/index.m3u8`.
- Add a small player capability response so Android can hide desktop-only Studio links and display supported modes without changing desktop behavior.
- Generate share URLs from the active network address and bound port. Default to port 5000; report a port conflict clearly.
- Package all runtime assets locally and include native dependency notices and reproducible build instructions.

## Validation and delivery

- Test imports, unsupported codecs, silent video, cancellation, storage exhaustion, library persistence, HTTP range requests, and concurrent reads.
- Test live joining, playlist progression, looping, stopping, and broadcast replacement. Verify independent playback and seeking alongside the broadcast.
- Verify screen-off hosting, backgrounding, permission denial, network changes, hotspot shutdown, and notification Stop on a physical Android 16 device.
- Run 10 browser clients for 30 minutes using a 720p H.264/AAC reference video at approximately 2.5 Mbps. Test both all-live and mixed live/on-demand sessions; record buffering, throughput, memory, and temperature.
- Treat 10-viewer support as validated only after physical-device testing. If the phone’s hotspot limits client count, report that limit and test 10 viewers through a router.
- Deliver a sideloadable test APK, build instructions, and measured results. Default to ARM64 hardware, one broadcast channel, and no Play Store publication for this version.
