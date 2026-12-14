# Argus

<img src="public/logo.svg" width="96" alt="Argus logo" />

Argus shares videos over your local network. Viewers on the same Wi-Fi or mobile hotspot open a link or scan a QR code to watch in their browser. Playback works without internet access, viewer accounts, or a viewer app.

A live broadcast loops a video so viewers join the channel in progress. On-demand playback lets each viewer pick a video and watch at their own pace.

## Quick start

### Desktop host

1. Get the installer for your platform from [GitHub Releases](https://github.com/jsndz/argus/releases). The desktop release workflow targets Windows x64, Linux x64, and Apple silicon Macs.
2. Open Argus and add videos under **Video Library** in Studio.
3. For a live channel, choose **New Broadcast**, select a video, and click **Start Broadcast**. Studio supports multiple live channels. Uploaded videos are also available on demand when the viewer's browser supports their format.
4. Share the **QR Code** or copy the watch link from Studio. Viewers can choose a live channel or browse the on-demand library.

### Android host

1. Get the Android APK from [GitHub Releases](https://github.com/jsndz/argus/releases) and install it on the host device.
2. Tap **Add MP4 Video** and select an MP4 with H.264 video and AAC audio, or a silent H.264 MP4.
3. Tap **Start Hosting** and share the QR code or use **Copy Watch Link**. Viewers can open the on-demand library as soon as hosting starts.
4. To run a single looping live channel, tap **Broadcast** beside a video.

## Self-host from source

Install Node.js 18 or newer. Put `ffmpeg` and `ffprobe` on your `PATH` or in the repository's `bin/` directory.

Run these commands from the repository root.

```bash
npm ci
npm run setup:binaries
npm start
```

`npm run setup:binaries` downloads the pinned MediaMTX binary into `bin/`. Argus starts MediaMTX automatically and can fall back to Docker Compose if a native binary is unavailable.

Open `http://localhost:5000/admin` on the host. Argus uses port 5000 by default and tries higher ports if it's busy. Use the actual port printed in the terminal or shown in Studio.

### Server settings

| Environment variable | Behavior |
| --- | --- |
| `PORT` | Sets the starting HTTP port. Defaults to `5000`. |
| `ARGUS_DATA_DIR` | Sets the directory for server configuration and the default uploads folder. Defaults to the repository root when running from source. |
| `ARGUS_READONLY_VIEWERS=1` | Restricts Studio, uploads, media deletion, broadcast controls, and network changes to loopback connections. Use `localhost` for Studio on the host. |
| `ARGUS_VIEWER_PIN` | Requires a PIN on remote requests to `/watch`, HLS resources, and media playback and download endpoints. Open `/watch?pin=YOUR_PIN` to set the browser cookie, or send the `x-argus-pin` header from an HTTP client. |

## Connect and troubleshoot

- Start with the numeric watch link shown by the host, such as `http://192.168.1.42:5000/watch`. On desktop, `http://argus.local:5000/watch` also works when the viewer's network and device support mDNS. Use the port shown by the host.
- If the numeric link times out, check that the viewer is on the same Wi-Fi or hotspot and that the network allows devices to reach each other. Guest Wi-Fi and some hotspots isolate connected devices.
- If a desktop host still can't be reached, check **Settings** in Studio for the advertised network interface and any firewall warnings. Allow incoming TCP traffic to the Argus HTTP port on the local network.

## Desktop and self-hosted endpoints

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/admin` | Studio for uploads, broadcasts, and network settings. |
| GET | `/`, `/watch` | Browser viewer. Use `?stream=<id>` for a live channel or `?vod=<id>` for an on-demand video. |
| GET | `/hls/<stream-id>/index.m3u8` | Live HLS playlist for a specific channel. |
| GET | `/hls/index.m3u8` | HLS alias for the first active channel, with `live` as the fallback channel. |
| GET | `/api/status` | Port, network, MediaMTX, firewall, library, and broadcast status. |
| GET | `/api/capabilities` | Host platform and supported features. |
| GET | `/api/network/interfaces` | Detected IPv4 interfaces and suitability scores. |
| POST | `/api/network/select` | Select the advertised interface by `address` or `name` and refresh mDNS and MediaMTX. |
| POST | `/api/mediamtx/restart` | Restart MediaMTX and check its health. |
| GET | `/api/qr` | Return a PNG data URL and its target URL. Pass `?text=<encoded-url>` to encode a specific link. |
| POST | `/upload` | Upload one or more video files as multipart form data. |
| GET | `/api/media` | List videos in the library. |
| GET | `/api/media/:id/stream` | Play a video on demand with HTTP byte-range support. |
| GET | `/api/media/:id/download` | Download the original file. |
| DELETE | `/api/media/:id` | Delete a video and stop broadcasts using it. |
| GET | `/api/streams` | List broadcasts and return the active count. |
| POST | `/api/streams/start` | Start a looping broadcast. Accepts `fileId`, `streamId`, and `name`. |
| POST | `/api/streams/:id/stop` | Stop one broadcast. |
| POST | `/api/streams/stop-all` | Stop all broadcasts. |
| POST | `/start-stream` | Legacy endpoint that starts the latest upload on the `live` channel. |
| GET | `/stop` | Legacy endpoint that stops all broadcasts. |

## Development

Run the Node.js test suite with `npm test`. The full suite includes health checks that expect MediaMTX running locally on ports `8554`, `8888`, and `9997`.

See [Contributing](CONTRIBUTING.md) for desktop installer and Android APK build instructions, and the [Android host plan](android_plan.md) for design and validation details.

## License

Argus is licensed under the [ISC License](LICENSE).
