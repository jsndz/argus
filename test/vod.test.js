const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const express = require('express');

const { MediaLibrary } = require('../lib/media');

test('VOD Streaming: HTTP 206 partial content and full stream delivery', async (t) => {
  const testDir = path.join(os.tmpdir(), `argus-vod-test-${Date.now()}`);
  fs.mkdirSync(testDir, { recursive: true });

  const testFile = path.join(testDir, 'sample_video.mp4');
  // Create 1000 bytes of dummy video data
  const buffer = Buffer.alloc(1000, 0x41); // 'A' repeated 1000 times
  fs.writeFileSync(testFile, buffer);

  const lib = new MediaLibrary(testDir);
  const mediaItem = lib.registerFile({
    filename: 'sample_video.mp4',
    originalname: 'Sample Video.mp4',
    path: testFile,
    size: 1000,
    mimetype: 'video/mp4'
  });

  const app = express();
  app.get('/api/media/:id/stream', (req, res) => {
    const item = lib.getById(req.params.id);
    if (!item || !fs.existsSync(item.path)) {
      return res.status(404).json({ error: 'Media file not found' });
    }

    const stat = fs.statSync(item.path);
    const fileSize = stat.size;
    const range = req.headers.range;

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;

      if (start >= fileSize || end >= fileSize) {
        res.setHeader('Content-Range', `bytes */${fileSize}`);
        return res.status(416).send('Requested range not satisfiable');
      }

      const chunksize = end - start + 1;
      const fileStream = fs.createReadStream(item.path, { start, end });
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunksize,
        'Content-Type': item.mimeType || 'video/mp4'
      });
      fileStream.pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Length': fileSize,
        'Content-Type': item.mimeType || 'video/mp4',
        'Accept-Ranges': 'bytes'
      });
      fs.createReadStream(item.path).pipe(res);
    }
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  t.after(async () => {
    server.close();
    try {
      fs.rmSync(testDir, { recursive: true, force: true });
    } catch (e) {}
  });

  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  // 1. Test Full Stream (200 OK)
  const fullRes = await fetch(`${baseUrl}/api/media/${mediaItem.id}/stream`);
  assert.equal(fullRes.status, 200);
  assert.equal(fullRes.headers.get('content-length'), '1000');
  assert.equal(fullRes.headers.get('accept-ranges'), 'bytes');
  const fullBytes = await fullRes.arrayBuffer();
  assert.equal(fullBytes.byteLength, 1000);

  // 2. Test Range Request: first 200 bytes (0-199)
  const rangeRes1 = await fetch(`${baseUrl}/api/media/${mediaItem.id}/stream`, {
    headers: { Range: 'bytes=0-199' }
  });
  assert.equal(rangeRes1.status, 206);
  assert.equal(rangeRes1.headers.get('content-range'), 'bytes 0-199/1000');
  assert.equal(rangeRes1.headers.get('content-length'), '200');
  const chunk1 = await rangeRes1.arrayBuffer();
  assert.equal(chunk1.byteLength, 200);

  // 3. Test Range Request: middle chunk (500-749)
  const rangeRes2 = await fetch(`${baseUrl}/api/media/${mediaItem.id}/stream`, {
    headers: { Range: 'bytes=500-749' }
  });
  assert.equal(rangeRes2.status, 206);
  assert.equal(rangeRes2.headers.get('content-range'), 'bytes 500-749/1000');
  assert.equal(rangeRes2.headers.get('content-length'), '250');
  const chunk2 = await rangeRes2.arrayBuffer();
  assert.equal(chunk2.byteLength, 250);

  // 4. Test 404 for non-existent video ID
  const notFoundRes = await fetch(`${baseUrl}/api/media/nonexistent-id/stream`);
  assert.equal(notFoundRes.status, 404);

  // 5. Test 416 for out-of-range request
  const outOfRangeRes = await fetch(`${baseUrl}/api/media/${mediaItem.id}/stream`, {
    headers: { Range: 'bytes=2000-3000' }
  });
  assert.equal(outOfRangeRes.status, 416);
});
