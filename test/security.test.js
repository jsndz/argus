const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const path = require('path');
const { createSecurityMiddleware } = require('../lib/security');
const { getDataDir } = require('../lib/paths');

test('createSecurityMiddleware blocks remote admin routes when readOnlyViewers is true', async (t) => {
  const app = express();
  app.use(createSecurityMiddleware({ readOnlyViewers: true, viewerPin: '' }));
  app.get('/admin', (_req, res) => res.send('ok'));
  app.get('/watch', (_req, res) => res.send('watch'));

  // Simulate non-loopback client via x-forwarded-for / req.ip override isn't needed if we test middleware directly
  let statusCode = 200;
  let body = null;
  const middleware = createSecurityMiddleware({ readOnlyViewers: true });
  middleware(
    { path: '/admin', method: 'GET', ip: '192.168.1.50', headers: {} },
    { status: (c) => { statusCode = c; return { json: (b) => { body = b; } }; } },
    () => { statusCode = 200; }
  );
  assert.equal(statusCode, 403);
  assert.ok(body.error.includes('Host-only'));

  // Loopback is allowed
  let nextCalled = false;
  middleware(
    { path: '/admin', method: 'GET', ip: '127.0.0.1', headers: {} },
    { status: () => ({ json: () => {} }) },
    () => { nextCalled = true; }
  );
  assert.equal(nextCalled, true);
});

test('createSecurityMiddleware enforces viewerPin for remote viewers', () => {
  const middleware = createSecurityMiddleware({ readOnlyViewers: false, viewerPin: '4321' });

  let statusCode = 200;
  middleware(
    { path: '/watch', method: 'GET', ip: '192.168.1.50', query: {}, headers: {} },
    { status: (c) => { statusCode = c; return { json: () => {} }; } },
    () => { statusCode = 200; }
  );
  assert.equal(statusCode, 401);

  let nextCalled = false;
  middleware(
    { path: '/watch', method: 'GET', ip: '192.168.1.50', query: { pin: '4321' }, headers: {} },
    { setHeader: () => {}, status: () => ({ json: () => {} }) },
    () => { nextCalled = true; }
  );
  assert.equal(nextCalled, true);
});

test('getDataDir returns OS-standard user data directory when ARGUS_PACKAGED=1', () => {
  const prev = process.env.ARGUS_PACKAGED;
  const prevData = process.env.ARGUS_DATA_DIR;
  delete process.env.ARGUS_DATA_DIR;
  process.env.ARGUS_PACKAGED = '1';
  try {
    assert.ok(getDataDir('win32').endsWith(path.join('Argus')));
    assert.ok(getDataDir('darwin').endsWith(path.join('Application Support', 'Argus')));
    assert.ok(getDataDir('linux').endsWith('argus'));
  } finally {
    if (prev === undefined) delete process.env.ARGUS_PACKAGED;
    else process.env.ARGUS_PACKAGED = prev;
    if (prevData !== undefined) process.env.ARGUS_DATA_DIR = prevData;
  }
});
