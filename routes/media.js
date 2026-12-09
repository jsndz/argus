const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');

/**
 * Resolve a media item and verify its file exists on disk.
 * Sends a 404 JSON response and returns null when missing.
 */
function resolveMediaFile(mediaLibrary, uploadsDir, id, res) {
  const item = mediaLibrary.getById(id);
  if (!item) {
    res.status(404).json({ error: 'Media file not found' });
    return null;
  }

  const filePath = item.path || path.join(uploadsDir, item.filename);
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'File not found on disk' });
    return null;
  }

  return { item, filePath };
}

/**
 * Stream a file over HTTP with RFC 7233 Range (206 Partial Content) support.
 */
function streamFileWithRange(req, res, filePath, mimeType) {
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  if (!range) {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Content-Type': mimeType,
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*'
    });
    fs.createReadStream(filePath).pipe(res);
    return;
  }

  const parts = range.replace(/bytes=/, '').split('-');
  const start = parseInt(parts[0], 10);
  const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;

  if (Number.isNaN(start) || Number.isNaN(end) || start >= fileSize || end >= fileSize || start > end) {
    res.setHeader('Content-Range', `bytes */${fileSize}`);
    res.status(416).send('Requested range not satisfiable');
    return;
  }

  const chunksize = end - start + 1;
  res.writeHead(206, {
    'Content-Range': `bytes ${start}-${end}/${fileSize}`,
    'Accept-Ranges': 'bytes',
    'Content-Length': chunksize,
    'Content-Type': mimeType,
    'Access-Control-Allow-Origin': '*'
  });
  fs.createReadStream(filePath, { start, end }).pipe(res);
}

function createMediaRouter({ mediaLibrary, streamManager, uploadsDir }) {
  const router = express.Router();

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadsDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname);
      const base = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_-]/g, '_');
      cb(null, `${Date.now()}_${base}${ext}`);
    }
  });

  const upload = multer({
    storage,
    limits: {
      fileSize: 100 * 1024 * 1024 * 1024, // 100 GB per file
      files: 50
    }
  });

  router.post('/upload', (req, res) => {
    if (req.setTimeout) req.setTimeout(0);

    upload.any()(req, res, (err) => {
      if (err) {
        console.error('[Upload Error]', err);
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(413).json({ error: 'File size exceeds maximum allowable limit (100 GB).' });
          }
          return res.status(400).json({ error: `Upload error: ${err.message}` });
        }
        return res.status(500).json({ error: `Server error during upload: ${err.message}` });
      }

      const files = req.files || (req.file ? [req.file] : []);
      if (!files || files.length === 0) {
        return res.status(400).json({ error: 'No video files were received.' });
      }

      const registered = mediaLibrary.registerFiles(files);
      const count = registered.length;
      res.json({
        success: true,
        message: `Successfully uploaded ${count} video file${count > 1 ? 's' : ''}!`,
        files: registered
      });
    });
  });

  router.get('/api/media', (_req, res) => {
    res.json({ media: mediaLibrary.getAll() });
  });

  router.get('/api/media/:id/stream', (req, res) => {
    const resolved = resolveMediaFile(mediaLibrary, uploadsDir, req.params.id, res);
    if (!resolved) return;
    streamFileWithRange(req, res, resolved.filePath, resolved.item.mimeType || 'video/mp4');
  });

  router.get('/api/media/:id/download', (req, res) => {
    const resolved = resolveMediaFile(mediaLibrary, uploadsDir, req.params.id, res);
    if (!resolved) return;
    res.download(resolved.filePath, resolved.item.originalName || resolved.item.filename);
  });

  router.delete('/api/media/:id', (req, res) => {
    const { id } = req.params;
    const item = mediaLibrary.getById(id);
    if (!item) {
      return res.status(404).json({ error: 'Media file not found' });
    }

    for (const s of streamManager.getActiveStreams()) {
      if (s.fileId === id || s.filePath === item.path) {
        streamManager.stopStream(s.id);
      }
    }

    const deleted = mediaLibrary.delete(id);
    res.json({ success: deleted, id });
  });

  return router;
}

module.exports = {
  createMediaRouter,
  resolveMediaFile,
  streamFileWithRange
};
