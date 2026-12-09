const fs = require('fs');
const path = require('path');
const net = require('net');
const http = require('http');
const { exec, spawn } = require('child_process');
const YAML = require('yaml');
const { findLocalBinary, findInPath } = require('./binaries');
const { getDataDir } = require('./paths');

function getMediaMtxConfigPath() {
  return path.join(getDataDir(), 'mediamtx.yml');
}
const MAX_LOG_LINES = 50;

class MediaMtxManager {
  constructor() {
    this.status = 'unknown'; // 'healthy' | 'starting' | 'error' | 'unknown'
    this.mode = null; // 'native' | 'docker' | null
    this.process = null;
    this.logs = [];
    this.endpoints = {
      rtsp: false,
      hls: false,
      api: false
    };
    this.lastChecked = null;
    this.lastError = null;
  }

  _appendLog(chunk) {
    const lines = chunk.toString().split(/\r?\n/).filter(Boolean);
    if (lines.length === 0) return;
    this.logs.push(...lines);
    if (this.logs.length > MAX_LOG_LINES) {
      this.logs = this.logs.slice(-MAX_LOG_LINES);
    }
  }

  generateConfig(selectedIp, hostname = 'argus.local') {
    const config = {
      logLevel: 'info',
      api: true,
      apiAddress: ':9997',
      authInternalUsers: [
        {
          user: 'any',
          permissions: [
            { action: 'api' },
            { action: 'read' },
            { action: 'publish' }
          ]
        }
      ],
      rtsp: true,
      rtspAddress: ':8554',
      rtspTransports: ['tcp'],
      rtmp: false,
      hls: true,
      hlsAddress: ':8888',
      hlsAlwaysRemux: true,
      hlsSegmentCount: 90,
      hlsSegmentDuration: '2s',
      hlsPartDuration: '500ms',
      webrtc: false,
      paths: {
        live: {},
        all_others: {}
      }
    };

    const configPath = getMediaMtxConfigPath();
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    const yamlStr = YAML.stringify(config);
    fs.writeFileSync(configPath, yamlStr, 'utf-8');
    console.log(`[MediaMTX] Generated ${configPath} with HLS streaming enabled (WebRTC disabled)`);
    return config;
  }

  async startOrRestart() {
    this.status = 'starting';
    this.lastError = null;

    const nativeBin = findLocalBinary('mediamtx') || findInPath('mediamtx');
    if (nativeBin) {
      return this._startNative(nativeBin);
    }

    return this._startDockerFallback();
  }

  async _startNative(binaryPath) {
    await this.stop();
    this.mode = 'native';
    this.logs = [];
    console.log(`[MediaMTX] Starting native MediaMTX binary: ${binaryPath}`);

    return new Promise((resolve) => {
      let settled = false;
      const configPath = getMediaMtxConfigPath();
      const child = spawn(binaryPath, [configPath], {
        cwd: path.dirname(configPath),
        stdio: ['ignore', 'pipe', 'pipe']
      });
      this.process = child;

      child.stdout.on('data', (d) => this._appendLog(d));
      child.stderr.on('data', (d) => this._appendLog(d));

      child.on('error', (err) => {
        const errMsg = `Failed to start native MediaMTX (${binaryPath}): ${err.message}`;
        console.error(`[MediaMTX] ${errMsg}`);
        this.status = 'error';
        this.lastError = errMsg;
        this.process = null;
        if (!settled) {
          settled = true;
          resolve({ success: false, error: errMsg });
        }
      });

      child.on('exit', (code, signal) => {
        this._appendLog(`[exit code=${code} signal=${signal}]`);
        if (this.process === child) {
          this.process = null;
          if (this.status !== 'idle') {
            this.status = 'error';
            this.lastError = this.logs.slice(-3).join(' | ') || `MediaMTX exited with code ${code}`;
          }
        }
      });

      this.verifyHealth(15000).then((health) => {
        if (!settled) {
          settled = true;
          resolve({ success: health.healthy, error: health.error, endpoints: health.endpoints });
        }
      });
    });
  }

  _startDockerFallback() {
    this.mode = 'docker';
    return new Promise((resolve) => {
      console.log('[MediaMTX] Native binary not found; falling back to docker compose...');
      exec('docker compose up -d mediamtx', { cwd: path.join(__dirname, '..') }, async (err, stdout, stderr) => {
        if (err) {
          const errMsg = `MediaMTX binary not found (run "npm run setup:binaries") and Docker fallback failed: ${err.message}. Output: ${stderr || stdout}`;
          console.error(`[MediaMTX] ${errMsg}`);
          this.status = 'error';
          this.lastError = errMsg;
          resolve({ success: false, error: errMsg });
          return;
        }

        console.log('[MediaMTX] Docker compose command finished. Verifying endpoints...');
        const health = await this.verifyHealth(15000);
        resolve({ success: health.healthy, error: health.error, endpoints: health.endpoints });
      });
    });
  }

  async stop() {
    if (!this.process) {
      return;
    }
    const child = this.process;
    this.status = 'idle';
    this.process = null;

    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch {}
        resolve();
      }, 3000);

      child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });

      try {
        child.kill('SIGTERM');
      } catch {
        clearTimeout(timer);
        resolve();
      }
    });
  }

  checkTcpPort(port, host = '127.0.0.1', timeoutMs = 1500) {
    return new Promise((resolve) => {
      const socket = net.createConnection({ port, host, timeout: timeoutMs });
      socket.on('connect', () => {
        socket.destroy();
        resolve(true);
      });
      socket.on('timeout', () => {
        socket.destroy();
        resolve(false);
      });
      socket.on('error', () => {
        resolve(false);
      });
    });
  }

  checkHttpEndpoint(port, endpointPath = '/', timeoutMs = 1500) {
    return new Promise((resolve) => {
      const req = http.get(
        { port, host: '127.0.0.1', path: endpointPath, timeout: timeoutMs },
        (res) => {
          resolve(true);
        }
      );
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
      req.on('error', () => {
        resolve(false);
      });
    });
  }

  async probeEndpoints() {
    const [rtsp, hls, api] = await Promise.all([
      this.checkTcpPort(8554),
      this.checkHttpEndpoint(8888, '/live/'),
      this.checkHttpEndpoint(9997, '/v3/paths/list')
    ]);

    this.endpoints = { rtsp, hls, api };
    this.lastChecked = new Date().toISOString();

    const isHealthy = rtsp && hls && api;
    return {
      healthy: isHealthy,
      endpoints: this.endpoints
    };
  }

  async verifyHealth(timeoutMs = 15000) {
    const startTime = Date.now();
    let lastProbe = null;

    while (Date.now() - startTime < timeoutMs) {
      lastProbe = await this.probeEndpoints();
      if (lastProbe.healthy) {
        this.status = 'healthy';
        this.lastError = null;
        console.log('[MediaMTX] All endpoints verified healthy: RTSP(:8554), HLS(:8888), API(:9997)');
        return {
          healthy: true,
          endpoints: this.endpoints,
          error: null
        };
      }
      await new Promise((r) => setTimeout(r, 600));
    }

    const failed = Object.entries(this.endpoints)
      .filter(([_, ok]) => !ok)
      .map(([name]) => name.toUpperCase());

    const errMsg = `MediaMTX endpoints failed to respond within ${timeoutMs}ms: ${failed.join(', ')}`;
    this.status = 'error';
    this.lastError = errMsg;
    console.error(`[MediaMTX] ${errMsg}`);

    return {
      healthy: false,
      endpoints: this.endpoints,
      error: errMsg
    };
  }

  getStatus() {
    return {
      status: this.status,
      mode: this.mode,
      endpoints: this.endpoints,
      lastChecked: this.lastChecked,
      error: this.lastError,
      logs: this.logs.slice(-10)
    };
  }
}

const mediaMtxManager = new MediaMtxManager();

module.exports = {
  MediaMtxManager,
  mediaMtxManager
};
