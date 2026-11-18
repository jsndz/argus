---
type: project
category: personal # professional | personal | open-source | experiment
domain: technology
status: active # active | paused | completed | archived
created: 2026-10-20
updated: 2026-11-09
tags:
  - project
  - video-streaming
  - hls
  - rtsp
  - lan
  - zeroconf
  - ffmpeg
  - mediamtx
aliases:
  - Argus
  - Argus Video Systems
  - argus-lan-broadcast
related:
  - "[[MediaMTX]]"
  - "[[FFmpeg]]"
  - "[[Low-Latency HLS]]"
  - "[[mDNS ZeroConf]]"
repo_url: "https://github.com/jsndz/argus"
repo_owner: "jsndz"
repo_name: "argus"
default_branch: master
doc_source: docs/
last_sync_commit: "45d60ed4561860c9fd4b731d7964b7ac8a3d554b"
last_sync_timestamp: "2026-10-23T01:55:08+05:30"
---

# Argus: Zero-Config LAN Video Streaming & Broadcast Platform

## 1. Project Overview
> Argus is a self-hosted, ultra-low latency, zero-configuration video distribution engine and control console engineered specifically for local area networks (LANs). It automates network interface discovery, advertises an mDNS hostname (`argus.local`), manages multi-channel FFmpeg live-loop transcoding pipelines into MediaMTX, and distributes Low-Latency HLS streams accessible across desktop browsers, mobile devices, and smart TVs without internet access or cloud infrastructure.

- **Status**: `active`
- **Category**: `personal`
- **Repository**: [https://github.com/jsndz/argus](https://github.com/jsndz/argus)
- **Lead / Collaborators**: `jsndz`
- **Timeline**: October 2026 – Present

## 2. Problem Statement
> Sharing high-definition video locally across different operating systems and mobile devices typically requires either complex media server deployments (OBS/RTMP/SRT), manual IP configurations, or reliance on commercial cloud platforms (introducing latency, privacy risks, and heavy egress bandwidth costs). Furthermore, local streaming setups frequently fail due to:
> 1. Silent host firewall drops across auxiliary streaming ports.
> 2. Virtual network adapter interference (Docker bridges and VPN adapters hiding real routable Wi-Fi IPs).
> 3. Mobile hotspots blocking Multicast DNS (UDP 5353) to preserve battery.
> 4. Inconsistent codec support across mobile browsers (specifically iOS Safari WebKit restrictions).

Argus eliminates all of these barriers by providing an automated, resilient, single-port reverse-proxied broadcast platform with tactile workstation UX and robust network diagnostics.

## 3. Objectives & Success Criteria
- **Zero-Config Discovery & Adapter Scoring**: Automatically identify, rank, and bind to the host's routable Wi-Fi or Ethernet adapter, broadcasting `argus.local` via native mDNS.
- **Universal Single-Port Access**: Serve web consoles, API telemetry, dynamic QR codes, and HLS video playlists entirely over a single port (`:5000`), eliminating multi-port firewall failures.
- **Multi-Channel Concurrent Broadcasting**: Support independent, multi-video streams running simultaneous FFmpeg loop pipelines over RTSP TCP into MediaMTX.
- **Large-Asset Ingestion**: Ingest high-bitrate 1080p and 4K media files up to 100 GB without socket drops or timeouts.
- **Frictionless Mobile Viewing**: One-touch QR code connection for any smartphone on the Wi-Fi with automatic fallback to direct IP when mDNS is suppressed.
- **Measure of Success / Deliverables**:
  - End-to-end stream latency < 2 seconds across local Wi-Fi.
  - 100% pass rate on the automated Node.js test suite (`npm test`, 14/14 tests).
  - Clean client playback on both MSE-capable browsers (HLS.js) and native mobile WebKit (iOS Safari).

## 4. Tech Stack
- **Languages**: JavaScript (Node.js ES2022+ CommonJS), HTML5, CSS3
- **Frameworks & Libraries**: Express v5.2.1, HLS.js v1.7.3, Multer v2.1.1, multicast-dns v7.2.5, qrcode v1.5.4, yaml v2.9.1
- **Database & Storage**: Flat-file JSON catalog (`argus-config.json`), Multer disk storage (`uploads/`)
- **Infrastructure & Tools**: MediaMTX (`bluenviron/mediamtx:1` via Docker Compose), FFmpeg (host CLI), Avahi daemon (`avahi-publish` CLI), systemd, Linux UFW/iptables

## 5. GitHub Repository & Automation Sync
- **Repository URL**: [https://github.com/jsndz/argus](https://github.com/jsndz/argus)
- **Documentation Source Path**: `docs/`
- **Sync Notes**: Maintained by AI coding agents; sync triggers on release/main push.

## 6. Architecture & System Design
> Argus unifies host discovery, hardware-level process orchestration, media remuxing, and web distribution through a decoupled service pipeline.

```mermaid
flowchart TD
    subgraph Host["Host Machine"]
        subgraph Discovery["Network & System Discovery"]
            NM["NetworkManager (lib/network.js)<br/>NIC Scoring: Eth=100, WiFi=90, Docker=10"]
            MDNS["MdnsManager (lib/mdns.js)<br/>Avahi Daemon + multicast-dns"]
            FW["FirewallDetector (lib/firewall.js)<br/>UFW / iptables Inspector"]
        end

        subgraph Ingestion["Media Ingestion & Catalog"]
            Upload["HTTP POST /upload (Multer 100GB)"]
            ML["MediaLibrary (lib/media.js)<br/>uploads/ Directory Catalog"]
        end

        subgraph Transcoding["Streaming Pipeline"]
            SM["StreamManager (lib/stream.js)<br/>Process Lifecycle & Health"]
            FFMPEG["FFmpeg Loop Worker<br/>-c:v libx264 -c:a aac -f rtsp"]
        end

        subgraph MediaEngine["MediaMTX (Docker)"]
            RTSP["RTSP Server (:8554 TCP)"]
            HLS_ENG["HLS Remux Engine (:8888)"]
        end

        subgraph Server["Express Server (:5000)"]
            AdminUI["Control Room UI (/admin)"]
            WatchUI["Viewer Page (/watch)"]
            HLS_Proxy["HLS Reverse Proxy (/hls/*)"]
            APIs["REST Telemetry & QR APIs"]
        end
    end

    subgraph Clients["LAN Viewers"]
        Phone["Mobile Devices<br/>(iOS Safari Native HLS)"]
        Laptop["Desktop Browsers<br/>(HLS.js MSE Player)"]
        TV["Smart TVs / VLC<br/>Direct Stream URL"]
    end

    NM -->|Selected LAN IP| MDNS
    NM -->|Selected LAN IP| MediaEngine
    NM -->|Telemetry| APIs
    FW -->|Port Diagnostic| AdminUI
    Upload --> ML
    ML --> SM
    SM -->|Spawns| FFMPEG
    FFMPEG -->|RTSP TCP Push| RTSP
    RTSP --> HLS_ENG
    HLS_ENG -->|Internal HLS segments| HLS_Proxy
    Server -->|Port 5000| Phone
    Server -->|Port 5000| Laptop
    Server -->|Port 5000| TV
```

### Data Flow
1. **Network Evaluation**: On startup, `NetworkManager` queries `os.networkInterfaces()`, scores each adapter, filters virtual/Docker bridges, and selects the optimal LAN IP.
2. **mDNS Announcement**: `MdnsManager` spawns `avahi-publish` (falling back to JS `multicast-dns`) to announce `argus.local -> <Selected LAN IP>`.
3. **Firewall Probing**: `FirewallDetector` checks UFW/iptables status for port `5000/tcp` and `5353/udp`, surfacing actionable shell commands if traffic is blocked.
4. **Media Vault**: Videos uploaded via `/upload` are streamed to disk with infinite timeout handling.
5. **Stream Execution**: When a channel is launched, `StreamManager` executes an isolated FFmpeg process continuously looping the video file into `rtsp://127.0.0.1:8554/<streamId>` over TCP.
6. **Remuxing & Distribution**: MediaMTX converts the RTSP feed into Low-Latency HLS chunks on port `8888`. Express intercepts `/hls/*` on port `5000` and reverse-proxies playlists and `.ts`/`.m4s` segments directly to viewers.

## 7. Key Features
- **Intelligent NIC Scoring Heuristic**: Differentiates true physical interfaces (Ethernet = 100, Wi-Fi = 90) from Docker bridges (`172.16.0.0/12` = 10) and loopbacks (0), saving user preferences to `argus-config.json`.
- **Single-Port Reverse Proxy**: Both the administrative dashboard and all video stream segments are served through port `5000`, eliminating cross-origin errors and multi-port firewall issues.
- **Multi-Video Media Vault**: Concurrent upload support with drag-and-drop, real-time XHR speed/percentage tracking, and up to 100 GB payload limits.
- **Dynamic Multi-Channel Architecture**: Broadcasters can launch multiple simultaneous channels (`/live`, `/stage`, `/drone`) with independent streams and instant in-player channel switching.
- **Dual-Engine mDNS & Hotspot Resilience**: Native Linux Avahi daemon integration with automatic fallback to pure JavaScript `multicast-dns`, accompanied by explicit LAN IP callouts when mobile hotspots block multicast UDP.
- **Active Firewall Diagnostics**: Automatically inspects host firewall policies and displays exact remediation commands (`sudo ufw allow 5000/tcp`) in the terminal and web UI.
- **Tactile Dark Retro Workstation UI**: Styled after SGI IRIX and NeXTSTEP workstations with 3D chiseled hardware bevels, CRT phosphor scanline effects, and low-cognitive-load layouts.

## 8. Implementation Details

### Core Modules (`lib/`)
- [`lib/network.js`](file:///home/jsndz/code/projects/argus/lib/network.js): Implements `NetworkManager` and `classifyInterface()`. Scans IPv4 addresses, filters non-routable interfaces, evaluates prefix heuristics (`eth`, `en`, `wlan`, `wl`, `docker`, `br-`, `virbr`, `tun`), and manages persistent selection state.
- [`lib/mdns.js`](file:///home/jsndz/code/projects/argus/lib/mdns.js): Implements `MdnsManager`. Prioritizes `/usr/bin/avahi-publish -a -R` for native D-Bus resolution stability on systemd distributions, gracefully degrading to `multicast-dns` if Avahi is missing.
- [`lib/firewall.js`](file:///home/jsndz/code/projects/argus/lib/firewall.js): Implements `FirewallDetector`. Inspects `ufw status` to verify port access, generating specific CLI commands (`sudo ufw allow 5000/tcp`) when LAN packet drops are detected.
- [`lib/mediamtx.js`](file:///home/jsndz/code/projects/argus/lib/mediamtx.js): Implements `MediaMtxManager`. Programmatically generates `mediamtx.yml`, applies dynamic IP bindings, disables unused protocols, probes active TCP endpoints (RTSP `:8554`, HLS `:8888`, API `:9997`), and handles container lifecycle resets.
- [`lib/media.js`](file:///home/jsndz/code/projects/argus/lib/media.js): Implements `MediaLibrary`. Ingests, inspects, and catalogs video files on disk with sanitization and metadata tracking.
- [`lib/stream.js`](file:///home/jsndz/code/projects/argus/lib/stream.js): Implements `StreamManager`. Manages child FFmpeg processes with sanitized slugs, real-time stderr diagnostics, graceful termination (`SIGTERM`), and automated cleanup.

### Transcoding Command Specification
```bash
ffmpeg -re -stream_loop -1 -i <input_path> \
  -c:v libx264 -preset veryfast -tune zerolatency \
  -pix_fmt yuv420p -g 60 \
  -c:a aac -b:a 160k -ar 44100 -ac 2 \
  -rtsp_transport tcp -f rtsp rtsp://127.0.0.1:8554/<streamId>
```
- `-re`: Reads input at native frame rate to prevent packet flooding.
- `-stream_loop -1`: Seamless infinite looping of video assets.
- `-tune zerolatency`: Eliminates frame buffering inside the encoder.
- `-pix_fmt yuv420p`: Enforces 8-bit 4:2:0 chroma subsampling required for Apple WebKit and Android hardware decoders.
- `-rtsp_transport tcp`: Avoids UDP packet drops and MTU fragmentation across internal loopback interfaces.

## 9. Technical Decisions
- **Single-Port Reverse Proxy over Direct Port Exposure**: `[[Decision: Single-Port Proxy]]` — Rather than exposing MediaMTX's HLS port (`8888`) directly to LAN viewers, Express proxies `/hls/*`. This ensures viewers only require access to port `5000`, bypassing complex firewall configurations.
- **Low-Latency HLS over Raw WebRTC**: `[[Decision: LL-HLS over WebRTC]]` — While WebRTC offers sub-second delivery, it requires bidirectional UDP NAT traversal (STUN/ICE candidates) that routinely fails across unmanaged Wi-Fi routers and guest networks. LL-HLS operates purely over HTTP GET requests, ensuring 100% traversal reliability across all devices.
- **Native Avahi Process over Pure Node UDP Socket**: `[[Decision: Avahi CLI Integration]]` — Node's `multicast-dns` frequently encounters `EADDRINUSE` conflicts when Avahi or systemd-resolved is running on Linux hosts. Spawning `avahi-publish` directly utilizes the host daemon's established mDNS socket.
- **TCP Transport over UDP for RTSP Ingest**: `[[Decision: RTSP TCP Ingest]]` — UDP ingest occasionally dropped keyframes during high-bitrate bursts, causing video stuttering. Enforcing `-rtsp_transport tcp` ensures lossless ingest into MediaMTX.
- **Universal Codec Normalization (H.264 / AAC)**: `[[Decision: Baseline Codec Profile]]` — Videos uploaded with high-profile Opus or AC3 audio or 10-bit HEVC video fail silently on iOS Safari. Transcoding to standard H.264 YUV420p and AAC ensures universal decoding across all browsers.

## 10. Challenges & Solutions
| Challenge | Impact | Chosen Solution |
| :--- | :--- | :--- |
| **Host Firewall Drops** | Viewers on LAN receive connection timeouts when trying to load streams. | Implemented `FirewallDetector` to synchronously check active UFW rules and display copy-paste fix commands (`sudo ufw allow 5000/tcp`) across both terminal and web UI. |
| **Mobile Hotspot Multicast Filtering** | Android and iPhone Wi-Fi hotspots deliberately drop UDP 5353 multicast packets to conserve power, breaking `argus.local`. | Added automatic fallback to direct LAN IP unicast links and integrated on-screen QR codes to guarantee connectivity on mobile hotspots. |
| **Host `.local` Browser Resolution Failure** | Linux hosts without `nss-mdns` fail to resolve `argus.local` in their local browser. | Added `/etc/hosts` automated warning guidance and standardized default browser links to direct IP and localhost. |
| **iOS Safari Audio & WebKit Restrictions** | Stream playback fails on Apple devices due to strict autoplay policies and unaccepted audio codecs. | Added forced `playsinline` attributes, standardized audio transcoding to 44.1kHz AAC stereo, and implemented a retro tactile "Click to Unmute" button. |
| **Multi-Gigabyte Upload Socket Drops** | Uploading 4K / 100GB video files over Wi-Fi exceeded default HTTP socket timeouts. | Configured `req.setTimeout(0)` on Express upload routes and enabled streaming XHR chunking with live upload speed and progress telemetry. |

## 11. Learnings & Retrospective
- **LAN Multicast is Unreliable in the Wild**: Never rely solely on mDNS for device onboarding. Consumer Wi-Fi routers and cellular hotspots frequently disable multicast isolation. A dual strategy combining mDNS with direct IP and dynamic QR codes is essential.
- **Single-Port Consolidation Simplifies Operations**: Multiplexing media delivery through the primary web port dramatically reduces user friction and troubleshooting overhead.
- **Simplicity Outperforms Novelty in UX**: Initial design iterations featured excessive 1996 retro text banners and marquee tickers that distracted from primary tasks. Rebalancing into a symmetrical 2-column workstation layout with clear callouts significantly improved task completion.

## 12. Future Improvements & Roadmap
- [ ] **Hardware-Accelerated Transcoding**: Integrate VAAPI (Intel/AMD) and NVENC (Nvidia) FFmpeg flags to minimize CPU usage during high-resolution transcoding.
- [ ] **Adaptive Bitrate Streaming (ABR)**: Generate multiple HLS variant playlists (1080p, 720p, 480p) to maintain playback over degraded Wi-Fi signals.
- [ ] **Live Camera & OBS Ingest**: Support live RTMP/SRT inputs from external capture cards and broadcast software alongside file playback.
- [ ] **Access Control & Stream Pinning**: Optional PIN or token-based authorization for administrative operations and private broadcast channels.

## 13. Related Concepts & Notes
- Concepts: `[[Low-Latency HLS]]`, `[[mDNS and Zeroconf Networking]]`, `[[MediaMTX Architecture]]`, `[[FFmpeg Video Transcoding]]`, `[[SGI IRIX Workstation UX]]`
- Resources: [MediaMTX Documentation](https://github.com/bluenviron/mediamtx), [HLS.js API Specification](https://github.com/video-dev/hls.js), [Apple HLS Authoring Guidelines](https://developer.apple.com/documentation/http-live-streaming)
- Originating Ideas: Zero-cloud LAN streaming; tactile retro computing control rooms; local offline resilience.
