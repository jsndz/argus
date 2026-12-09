const express = require('express');

function createStreamsRouter({ mediaLibrary, streamManager, networkManager, mdnsManager, getPort }) {
  const router = express.Router();

  router.get('/api/streams', (_req, res) => {
    res.json({
      streams: streamManager.getAllStreams(),
      activeCount: streamManager.getActiveStreams().length
    });
  });

  router.post('/api/streams/start', (req, res) => {
    const { fileId, streamId, name } = req.body;
    const targetFile = (fileId ? mediaLibrary.getById(fileId) : null) || mediaLibrary.getLatest();

    if (!targetFile) {
      return res.status(400).json({ error: 'No video files available in media library. Upload a video first.' });
    }

    try {
      const channelSlug = streamId && streamId.trim() ? streamId.trim() : streamManager.getNextChannelId();
      const stream = streamManager.startStream({
        id: channelSlug,
        name: name || targetFile.originalName,
        fileId: targetFile.id,
        filePath: targetFile.path,
        fileName: targetFile.originalName
      });

      const port = getPort();
      const selectedIp = networkManager.getSelectedIp();
      const hostname = mdnsManager.hostname || 'argus.local';

      res.json({
        success: true,
        stream,
        watchUrl: `http://${selectedIp}:${port}/watch?stream=${stream.id}`,
        mdnsWatchUrl: `http://${hostname}:${port}/watch?stream=${stream.id}`,
        hlsUrl: `http://${selectedIp}:${port}/hls/${stream.id}/index.m3u8`
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/api/streams/:id/stop', (req, res) => {
    const { id } = req.params;
    const stopped = streamManager.stopStream(id);
    res.json({ success: stopped, id });
  });

  router.post('/api/streams/stop-all', (_req, res) => {
    streamManager.stopAll();
    res.json({ success: true, message: 'All streams stopped.' });
  });

  // Backward-compatible stream controls
  router.post('/start-stream', (_req, res) => {
    const latest = mediaLibrary.getLatest();
    if (!latest) {
      return res.status(400).send('No video uploaded.');
    }

    try {
      streamManager.startStream({
        id: 'live',
        name: latest.originalName,
        fileId: latest.id,
        filePath: latest.path,
        fileName: latest.originalName
      });

      const port = getPort();
      const selectedIp = networkManager.getSelectedIp();
      const hostname = mdnsManager.hostname || 'argus.local';
      res.send(`Streaming started! View at http://${hostname}:${port}/watch or http://${selectedIp}:${port}/watch`);
    } catch (err) {
      res.status(500).send(`Failed to start stream: ${err.message}`);
    }
  });

  router.get('/stop', (_req, res) => {
    streamManager.stopAll();
    res.send('Streaming stopped!');
  });

  return router;
}

module.exports = { createStreamsRouter };
