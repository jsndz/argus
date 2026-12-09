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

## Running Tests

```bash
node --test test/binaries.test.js test/firewall.test.js test/mdns.test.js test/media.test.js test/network.test.js test/stream.test.js test/vod.test.js test/dvr.test.js test/routes.test.js
```

## Guidelines

- Keep modules focused and avoid duplicating logic across routes or helpers.
- Never introduce OS-specific assumptions (like Linux-only `ufw` commands) without branching on `process.platform`.
- Add unit tests under `test/` for any new backend logic or route changes.
- Open an issue first if you are proposing a large architectural change.
