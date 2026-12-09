#!/usr/bin/env node
/**
 * Download the pinned MediaMTX static binary for the current OS/architecture
 * into ./bin/ so Argus can run without Docker.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { PROJECT_BIN_DIR, toPlatformExe, isBinaryAvailable } = require('../lib/binaries');

const MEDIAMTX_VERSION = 'v1.11.3';

function getMediaMtxAsset() {
  const plat = process.platform;
  const arch = process.arch;

  const archMap = {
    x64: 'amd64',
    arm64: 'arm64'
  };
  const mappedArch = archMap[arch];
  if (!mappedArch) {
    throw new Error(`Unsupported CPU architecture: ${arch}`);
  }

  if (plat === 'linux') {
    return { ext: 'tar.gz', filename: `mediamtx_${MEDIAMTX_VERSION}_linux_${mappedArch}.tar.gz` };
  }
  if (plat === 'darwin') {
    return { ext: 'tar.gz', filename: `mediamtx_${MEDIAMTX_VERSION}_darwin_${mappedArch}.tar.gz` };
  }
  if (plat === 'win32') {
    return { ext: 'zip', filename: `mediamtx_${MEDIAMTX_VERSION}_windows_${mappedArch}.zip` };
  }
  throw new Error(`Unsupported OS platform: ${plat}`);
}

async function main() {
  fs.mkdirSync(PROJECT_BIN_DIR, { recursive: true });

  const targetExe = path.join(PROJECT_BIN_DIR, toPlatformExe('mediamtx'));
  if (fs.existsSync(targetExe)) {
    console.log(`[setup:binaries] MediaMTX already present at ${targetExe}`);
  } else {
    const asset = getMediaMtxAsset();
    const url = `https://github.com/bluenviron/mediamtx/releases/download/${MEDIAMTX_VERSION}/${asset.filename}`;
    const archivePath = path.join(PROJECT_BIN_DIR, asset.filename);

    console.log(`[setup:binaries] Downloading ${url} ...`);
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Download failed (${res.status} ${res.statusText})`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(archivePath, buf);

    if (asset.ext === 'tar.gz') {
      execFileSync('tar', ['-xzf', archivePath, '-C', PROJECT_BIN_DIR, toPlatformExe('mediamtx')]);
      fs.chmodSync(targetExe, 0o755);
    } else {
      execFileSync('powershell', [
        '-NoProfile',
        '-Command',
        `Expand-Archive -Path "${archivePath}" -DestinationPath "${PROJECT_BIN_DIR}" -Force`
      ]);
    }

    fs.unlinkSync(archivePath);
    console.log(`[setup:binaries] Installed MediaMTX to ${targetExe}`);
  }

  for (const tool of ['ffmpeg', 'ffprobe']) {
    if (isBinaryAvailable(tool)) {
      console.log(`[setup:binaries] ${tool} detected and ready.`);
    } else {
      console.warn(`[setup:binaries] WARNING: ${tool} not found in ./bin or PATH. Install ${tool} or place it in ${PROJECT_BIN_DIR}.`);
    }
  }
}

main().catch((err) => {
  console.error('[setup:binaries] Error:', err.message);
  process.exit(1);
});
