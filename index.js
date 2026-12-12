const express = require('express');
const fs = require('fs');
const http = require('http');
const path = require('path');

const { networkManager } = require('./lib/network');
const { mdnsManager } = require('./lib/mdns');
const { mediaMtxManager } = require('./lib/mediamtx');
const { firewallDetector } = require('./lib/firewall');
const { mediaLibrary, UPLOADS_DIR } = require('./lib/media');
const { streamManager } = require('./lib/stream');
const { createSecurityMiddleware } = require('./lib/security');

const { createSystemRouter } = require('./routes/system');
const { createMediaRouter } = require('./routes/media');
const { createStreamsRouter } = require('./routes/streams');

try {
  process.loadEnvFile();
} catch (error) {
  if (error.code !== 'ENOENT') {
    throw error;
  }
}

let activePort = Number(process.env.PORT) || 5000;
const getPort = () => activePort;
const PUBLIC_DIR = process.env.ARGUS_PUBLIC_DIR || path.join(__dirname, 'public');

function createApp(securityOptions = {}) {
  const app = express();
  app.use(express.json({ limit: '100mb' }));
  app.use(express.urlencoded({ limit: '100mb', extended: true }));
  app.use(createSecurityMiddleware(securityOptions));
  app.use(express.static(PUBLIC_DIR, { index: false }));

  // Resolve pages relative to the public directory, which may be under an AppImage's hidden mount.
  app.get(['/', '/watch'], (_req, res) => res.sendFile('watch.html', { root: PUBLIC_DIR }));
  app.get('/admin', (_req, res) => res.sendFile('admin.html', { root: PUBLIC_DIR }));

  // Modular API & proxy routers
  app.use(createSystemRouter({
    networkManager,
    mdnsManager,
    mediaMtxManager,
    firewallDetector,
    mediaLibrary,
    streamManager,
    getPort
  }));
  app.use(createMediaRouter({ mediaLibrary, streamManager, uploadsDir: UPLOADS_DIR }));
  app.use(createStreamsRouter({ mediaLibrary, streamManager, networkManager, mdnsManager, getPort }));

  return app;
}

function listenWithFallback(expressApp, startPort, maxAttempts = 10) {
  return new Promise((resolve, reject) => {
    let port = startPort;
    let attempts = 0;

    const tryListen = () => {
      const currentPort = port;
      const server = http.createServer(expressApp);
      server.once('listening', () => resolve({ server, port: currentPort }));
      server.once('error', (err) => {
        if (err.code === 'EADDRINUSE' && attempts < maxAttempts) {
          attempts++;
          console.warn(`[Argus] Port ${currentPort} is in use, trying ${currentPort + 1}...`);
          port++;
          tryListen();
        } else {
          reject(err);
        }
      });
      server.listen(currentPort, '0.0.0.0');
    };

    tryListen();
  });
}

async function startServer() {
  if (process.env.ARGUS_PACKAGED === '1') {
    if (!path.isAbsolute(process.env.ARGUS_PUBLIC_DIR || '')) {
      throw new Error('The packaged Argus server requires an absolute ARGUS_PUBLIC_DIR.');
    }
    for (const page of ['admin.html', 'watch.html']) {
      fs.accessSync(path.join(PUBLIC_DIR, page), fs.constants.R_OK);
    }
  }

  console.log('==============================================');
  console.log('       ARGUS VIDEO STREAMING PLATFORM         ');
  console.log('       Discovery & MediaMTX Init              ');
  console.log('==============================================');

  const netInfo = networkManager.refresh();
  const selectedIp = netInfo.selected ? netInfo.selected.address : '127.0.0.1';
  const ifaceName = netInfo.selected ? netInfo.selected.name : 'unknown';

  console.log(`[Network] Detected ${netInfo.interfaces.length} IPv4 network interfaces.`);
  if (netInfo.recommended) {
    console.log(`[Network] Recommended LAN IP: ${netInfo.recommended.address} (${netInfo.recommended.name})`);
  }
  console.log(`[Network] Selected active IP: ${selectedIp} (${ifaceName})`);

  console.log('[mDNS] Initializing mDNS broadcast for argus.local...');
  const mdnsStatus = await mdnsManager.start(selectedIp, 'argus.local');
  console.log(`[mDNS] Broadcasting ${mdnsStatus.hostname} -> ${selectedIp} (provider: ${mdnsStatus.provider})`);

  console.log('[MediaMTX] Generating configuration with HLS streaming enabled...');
  mediaMtxManager.generateConfig(selectedIp, mdnsStatus.hostname);

  console.log('[MediaMTX] Starting MediaMTX service...');
  const mtxResult = await mediaMtxManager.startOrRestart();
  if (mtxResult.success) {
    console.log('[MediaMTX] MediaMTX initialized and healthy.');
  } else {
    console.error(`[MediaMTX] WARNING: MediaMTX initialization encountered errors: ${mtxResult.error}`);
  }

  const app = createApp();
  const desiredPort = Number(process.env.PORT) || 5000;
  const { port: boundPort } = await listenWithFallback(app, desiredPort);
  activePort = boundPort;
  if (process.env.ARGUS_PACKAGED === '1') {
    console.log(`ARGUS_DESKTOP_READY ${boundPort}`);
  }

  console.log('==============================================');
  console.log('Argus Server running on:');
  console.log(`- Viewer Page: http://${mdnsStatus.hostname}:${activePort}/watch`);
  console.log(`- Admin Room:  http://${mdnsStatus.hostname}:${activePort}/admin`);
  console.log(`- Direct IP:   http://${selectedIp}:${activePort}/watch`);
  console.log('Stream Output:');
  console.log(`- HLS Portal:  http://${selectedIp}:${activePort}/hls/index.m3u8`);
  console.log(`- HLS Direct:  http://${selectedIp}:8888/live/index.m3u8`);
  console.log(`- RTSP Ingest: rtsp://127.0.0.1:8554/live`);
  console.log('==============================================');

  const fwStatus = firewallDetector.checkStatus(activePort);
  if (fwStatus.blocked || fwStatus.warning) {
    console.warn('\n==============================================');
    console.warn('⚠️  [FIREWALL WARNING] ACTION REQUIRED FOR LAN:');
    console.warn(`   ${fwStatus.warning}`);
    if (fwStatus.remedyCommand) {
      console.warn('   👉 Run this command in your terminal to fix:');
      console.warn(`      ${fwStatus.remedyCommand}`);
    }
    console.warn('==============================================\n');
  }
}

async function shutdown() {
  console.log('\n[Argus] Shutting down gracefully...');
  streamManager.stopAll();
  await mediaMtxManager.stop();
  await mdnsManager.stop();
  process.exit(0);
}

if (require.main === module) {
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  startServer().catch((err) => {
    console.error('[Argus] Fatal startup error:', err);
    process.exit(1);
  });
}

module.exports = { createApp, listenWithFallback };
