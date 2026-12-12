const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');

const publicDir = fs.mkdtempSync(path.join(os.tmpdir(), '.mount_ArgusTest-'));
test.after(() => fs.rmSync(publicDir, { recursive: true, force: true }));
fs.cpSync(path.join(__dirname, '..', 'public'), publicDir, { recursive: true });
process.env.ARGUS_PUBLIC_DIR = publicDir;
const { createApp, listenWithFallback } = require('../index');

test('Modular Express app serves /api/capabilities, /api/status, /api/qr, and 404s missing media', async (t) => {
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  t.after(() => {
    server.closeAllConnections?.();
    server.close();
  });

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const capRes = await fetch(`${baseUrl}/api/capabilities`);
  assert.equal(capRes.status, 200);
  const cap = await capRes.json();
  assert.equal(cap.platform, 'desktop');
  assert.equal(cap.studio, true);

  const statusRes = await fetch(`${baseUrl}/api/status`);
  assert.equal(statusRes.status, 200);
  const status = await statusRes.json();
  assert.ok(Array.isArray(status.streams));
  assert.ok(status.capabilities);

  const qrRes = await fetch(`${baseUrl}/api/qr`);
  assert.equal(qrRes.status, 200);
  const qr = await qrRes.json();
  assert.ok(qr.qr.startsWith('data:image/png;base64,'));

  const missingStream = await fetch(`${baseUrl}/api/media/does-not-exist/stream`);
  assert.equal(missingStream.status, 404);

  const missingDownload = await fetch(`${baseUrl}/api/media/does-not-exist/download`);
  assert.equal(missingDownload.status, 404);

  const loadingRes = await fetch(`${baseUrl}/loading.html`);
  assert.equal(loadingRes.status, 200);

  for (const [route, page] of [['/admin?desktop=1', 'admin.html'], ['/watch', 'watch.html'], ['/', 'watch.html']]) {
    const response = await fetch(`${baseUrl}${route}`);
    assert.equal(response.status, 200, route);
    assert.equal(await response.text(), fs.readFileSync(path.join(publicDir, page), 'utf8'), route);
  }
});

test('listenWithFallback automatically falls back to next port on EADDRINUSE', async (t) => {
  const blocker = express().listen(0, '0.0.0.0');
  await new Promise((resolve) => blocker.once('listening', resolve));
  const occupiedPort = blocker.address().port;

  t.after(() => {
    blocker.closeAllConnections?.();
    blocker.close();
  });

  const app = createApp();
  const { server, port } = await listenWithFallback(app, occupiedPort, 5);
  t.after(() => {
    server.closeAllConnections?.();
    server.close();
  });

  assert.equal(port, occupiedPort + 1);
});
