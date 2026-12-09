const os = require('os');
const path = require('path');

const REPO_ROOT = path.join(__dirname, '..');

/**
 * Return the base directory for runtime config and uploaded media.
 * Uses OS-standard user data directories when packaged (ARGUS_PACKAGED=1)
 * or when ARGUS_DATA_DIR is explicitly set; otherwise uses the repo root.
 */
function getDataDir(platform = process.platform) {
  if (process.env.ARGUS_DATA_DIR) {
    return process.env.ARGUS_DATA_DIR;
  }

  if (process.env.ARGUS_PACKAGED === '1') {
    if (platform === 'win32') {
      return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Argus');
    }
    if (platform === 'darwin') {
      return path.join(os.homedir(), 'Library', 'Application Support', 'Argus');
    }
    return path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'argus');
  }

  return REPO_ROOT;
}

function getConfigPath() {
  return process.env.ARGUS_CONFIG_PATH || path.join(getDataDir(), 'argus-config.json');
}

function getUploadsDir() {
  return process.env.ARGUS_UPLOADS_DIR || path.join(getDataDir(), 'uploads');
}

module.exports = {
  REPO_ROOT,
  getDataDir,
  getConfigPath,
  getUploadsDir
};
