# Argus - Zero-Config LAN Video Streaming Platform

Argus lets anyone share videos or live-loop broadcasts across **phones, laptops, and smart TVs on the same Wi-Fi or mobile hotspot**—with **no internet, no accounts, and no app install required for viewers**.

---

## Quick Start for Everyone

1. **Download & Open:** Grab the installer for **Windows** (`.exe`/`.msi`), **macOS** (`.dmg`), or **Linux** (`.AppImage`/`.deb`) from [GitHub Releases](https://github.com/jsndz/argus/releases).
2. **Drop a Video:** Drag and drop any video file into Argus and click **Start**.
3. **Scan QR & Watch:** Anyone on your Wi-Fi or hotspot scans the QR code (or opens the displayed link) in their browser to watch live or on-demand.

---

## Technical Documentation

Detailed deep-dive architectural documents and post-mortems of real-world problems:
- [**Network Architecture & Troubleshooting Guide**](docs/network.md): Interface scoring, mDNS resolution, firewall detection, single-port reverse proxying, and mobile hotspot handling.
- [**Video Pipeline & Transcoding Guide**](docs/video-pipeline.md): End-to-end pipeline, FFmpeg flags, universal mobile codecs (AAC/H.264), 100GB uploads, and mobile Safari playback post-mortems.
- [**Android Host Plan**](android_plan.md): Standalone Android 16 host architecture (`android/`).

---

## Self-Hosting & Developer Setup

### Prerequisites
- **Node.js**: v18.0.0 or higher
- **FFmpeg & FFprobe**: Required on the host machine (or placed in `./bin/`)
- **MediaMTX**: Downloaded automatically via `npm run setup:binaries` (no Docker required; `docker-compose.yml` remains available as an optional container fallback)

### 1. Install Dependencies & Fetch MediaMTX
```bash
npm install
npm run setup:binaries
```

### 2. Start Argus
```bash
npm start
```

### 3. Optional Security Guardrails
- **Read-Only Viewers:** `ARGUS_READONLY_VIEWERS=1 npm start` (blocks `/admin`, `/upload`, and `DELETE` from remote LAN devices).
- **Viewer PIN:** `ARGUS_VIEWER_PIN=1234 npm start` (requires `?pin=1234` or `x-argus-pin` header for remote viewers).

---

## Network & Resolution Guide

### Connecting from Another Laptop or Smartphone

Viewers on the same Wi-Fi network can watch the stream using either link:

1. **Direct LAN IP (Recommended for Mobile Hotspots)**:
   ```
   http://<YOUR-LAN-IP>:5000/watch
   ```
   *(e.g., `http://10.99.90.197:5000/watch` — shown in the Admin Control Room and terminal banner)*

2. **mDNS Hostname (Home & Office Wi-Fi Routers)**:
   ```
   http://argus.local:5000/watch
   ```

---

## Troubleshooting Common Network Issues

### 1. Other Laptop Says "Unable to Connect" / Times Out
- **Cause**: The host machine's firewall (such as **UFW**) is active and dropping incoming traffic on port 5000.
- **Fix**: Run `sudo ufw allow 5000/tcp` on the host machine. Argus includes an automatic firewall detector that will highlight this warning in both the terminal and the Admin Control Room.

### 2. `argus.local` Fails on Mobile Hotspots (e.g. Android / iPhone Hotspot)
- **Cause**: Mobile phone hotspots deliberately drop or block client-to-client **Multicast UDP (port 5353)** to save phone battery and reduce Wi-Fi airtime.
- **Fix**: When connected via a mobile hotspot, always use the **Direct LAN IP link** (e.g., `http://10.99.90.197:5000/watch`). Direct IP unicast connections are never blocked by mobile hotspots.

### 3. `argus.local` Fails in the Browser on the Host Linux Laptop ("Server Not Found")
- **Cause**: On Arch Linux and systemd-based distributions, `/etc/nsswitch.conf` often lacks the `mdns_minimal` resolver plugin. As a result, the host's own browser delegates resolution to upstream DNS, which returns `NXDOMAIN` for `.local`.
- **Fix**: Add a static entry to your host's `/etc/hosts` file:
  ```bash
  echo "127.0.0.1 argus.local" | sudo tee -a /etc/hosts
  ```
  *(Or navigate to `http://localhost:5000` on the host machine).*

---

## Web Pages & Endpoints

| Route | Method | Description |
| :--- | :---: | :--- |
| `/admin` | `GET` | Admin Control Room: interface picker, video upload, stream controls, health monitors, and firewall warnings. |
| `/watch` | `GET` | Dedicated viewer page: HLS.js player, tap-to-unmute audio, fullscreen, PiP, and QR code sharing. |
| `/hls/index.m3u8` | `GET` | Reverse-proxied HLS master playlist for external media players (VLC, Safari, QuickTime). |
| `/api/status` | `GET` | Real-time JSON telemetry: active NIC, mDNS status, MediaMTX health, firewall status, and active stream file. |
| `/api/network/interfaces` | `GET` | List all detected IPv4 network interfaces with suitability scores. |
| `/api/network/select` | `POST` | Dynamically rebind Argus, mDNS, and MediaMTX to a different NIC. |
| `/api/mediamtx/restart` | `POST` | Restart and re-probe MediaMTX endpoints. |
| `/api/qr` | `GET` | Returns a Base64 PNG QR code for one-scan viewer onboarding (supports `?stream=<id>`). |
| `/upload` | `POST` | Upload multiple video files simultaneously (MP4, MKV, MOV, TS). |
| `/api/media` | `GET` | List all cataloged video files with metadata (size, upload timestamp, name). |
| `/api/media/:id` | `DELETE` | Delete a video file from storage and stop any stream broadcasting it. |
| `/api/streams` | `GET` | List all active streaming channels. |
| `/api/streams/start` | `POST` | Launch an FFmpeg loop stream on a channel (`{ fileId, streamId, name }`). |
| `/api/streams/:id/stop` | `POST` | Stop a specific streaming channel. |
| `/api/streams/stop-all` | `POST` | Stop all active streaming channels. |
| `/start-stream` | `POST` | Backward-compatible: starts stream on `/live` channel. |
| `/stop` | `GET` | Backward-compatible: stops all active streams. |

---

## Testing

Argus includes an automated Node.js test suite verifying network detection, mDNS fallback, MediaMTX configuration, firewall rules, and Express endpoints:

```bash
npm test
```

---

## License

This project is licensed under the MIT License.