const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const PROJECT_BIN_DIR = path.join(__dirname, '..', 'bin');

/**
 * Append .exe on Windows when not already present.
 */
function toPlatformExe(name) {
  if (process.platform === 'win32' && !name.toLowerCase().endsWith('.exe')) {
    return `${name}.exe`;
  }
  return name;
}

/**
 * Check candidate directories for a bundled or local binary.
 * Returns the absolute path if found on disk, otherwise null.
 */
function findLocalBinary(name) {
  const exe = toPlatformExe(name);
  const candidates = [];

  if (process.env.ARGUS_BIN_DIR) {
    candidates.push(path.join(process.env.ARGUS_BIN_DIR, exe));
  }
  if (process.env.ARGUS_RESOURCES_DIR) {
    candidates.push(path.join(process.env.ARGUS_RESOURCES_DIR, 'bin', exe));
    candidates.push(path.join(process.env.ARGUS_RESOURCES_DIR, exe));
  }
  candidates.push(path.join(PROJECT_BIN_DIR, exe));

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // ignore inaccessible paths
    }
  }
  return null;
}

/**
 * Check whether a binary exists in system PATH.
 */
function findInPath(name) {
  const exe = toPlatformExe(name);
  const cmd = process.platform === 'win32' ? 'where' : 'which';
  try {
    const out = execFileSync(cmd, [exe], { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
    const firstLine = out.split(/\r?\n/)[0];
    return firstLine || null;
  } catch {
    return null;
  }
}

/**
 * Resolve a binary path: local/bundled directory first, then system PATH,
 * falling back to the bare executable name.
 */
function resolveBinary(name) {
  return findLocalBinary(name) || findInPath(name) || toPlatformExe(name);
}

/**
 * Return true if the binary is available either locally or on PATH.
 */
function isBinaryAvailable(name) {
  return !!(findLocalBinary(name) || findInPath(name));
}

module.exports = {
  PROJECT_BIN_DIR,
  toPlatformExe,
  findLocalBinary,
  findInPath,
  resolveBinary,
  isBinaryAvailable
};
