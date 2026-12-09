const express = require('express');
const QRCode = require('qrcode');

const CAPABILITIES = Object.freeze({
  platform: 'desktop',
  studio: true,
  upload: true,
  live: true,
  vod: true
});

function createSystemRouter({
  networkManager,
  mdnsManager,
  mediaMtxManager,
  firewallDetector,
  mediaLibrary,
  streamManager,
  getPort
}) {
  const router = express.Router();

  // HLS Stream Proxy (serves all HLS streams dynamically via single Express port)
  router.use('/hls', async (req, res) => {
    try {
      let subPath = req.url;

      if (subPath === '/index.m3u8' || subPath.startsWith('/index.m3u8?')) {
        const active = streamManager.getActiveStreams();
        const targetChannel = active.length > 0 ? active[0].id : 'live';
        subPath = `/${targetChannel}${subPath}`;
      }

      const upstream = await fetch(`http://127.0.0.1:8888${subPath}`);
      if (!upstream.ok) {
        return res.status(upstream.status).send('Stream not available');
      }

      const contentType = upstream.headers.get('content-type');
      if (contentType) res.setHeader('Content-Type', contentType);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.send(Buffer.from(await upstream.arrayBuffer()));
    } catch {
      res.status(502).send('MediaMTX HLS unavailable');
    }
  });

  router.get('/api/qr', async (req, res) => {
    try {
      const selectedIp = networkManager.getSelectedIp();
      const targetUrl = req.query.text || `http://${selectedIp}:${getPort()}/watch`;
      const qrDataUrl = await QRCode.toDataURL(targetUrl, {
        width: 280,
        margin: 2,
        color: { dark: '#0b0f19', light: '#ffffff' }
      });
      res.json({ qr: qrDataUrl, url: targetUrl });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.get('/api/capabilities', (_req, res) => {
    res.json(CAPABILITIES);
  });

  router.get('/api/status', (_req, res) => {
    const port = getPort();
    const activeStreams = streamManager.getActiveStreams();
    const latestMedia = mediaLibrary.getLatest();

    res.json({
      port,
      capabilities: CAPABILITIES,
      network: networkManager.getNetworkInfo(),
      mdns: mdnsManager.getStatus(),
      mediamtx: mediaMtxManager.getStatus(),
      firewall: firewallDetector.checkStatus(port),
      media: mediaLibrary.getAll(),
      streams: streamManager.getAllStreams(),
      activeStreams,
      stream: {
        isStreaming: activeStreams.length > 0,
        filePath: activeStreams.length > 0
          ? activeStreams[0].fileName
          : (latestMedia ? latestMedia.originalName : null)
      }
    });
  });

  router.get('/api/network/interfaces', (_req, res) => {
    res.json(networkManager.getNetworkInfo());
  });

  router.post('/api/network/select', async (req, res) => {
    const { address, name } = req.body;
    const target = address || name;
    if (!target) {
      return res.status(400).json({ error: 'Missing address or interface name' });
    }

    try {
      const updatedNetwork = networkManager.select(target);
      const selectedIp = updatedNetwork.selected.address;
      const mdnsStatus = await mdnsManager.update(selectedIp);
      mediaMtxManager.generateConfig(selectedIp, mdnsStatus.hostname);
      const mtxResult = await mediaMtxManager.startOrRestart();

      res.json({
        success: true,
        network: updatedNetwork,
        mdns: mdnsStatus,
        mediamtx: mediaMtxManager.getStatus(),
        mtxRestart: mtxResult
      });
    } catch (err) {
      console.error('[API /api/network/select] Error:', err.message);
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/api/mediamtx/restart', async (_req, res) => {
    try {
      const selectedIp = networkManager.getSelectedIp();
      mediaMtxManager.generateConfig(selectedIp, mdnsManager.hostname);
      const result = await mediaMtxManager.startOrRestart();
      res.json({
        success: result.success,
        mediamtx: mediaMtxManager.getStatus(),
        error: result.error
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}

module.exports = { createSystemRouter, CAPABILITIES };
