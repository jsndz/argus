const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { findLocalBinary, resolveBinary, toPlatformExe } = require('../lib/binaries');

test('findLocalBinary prefers ARGUS_BIN_DIR when binary exists', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-bin-'));
  const prevEnv = process.env.ARGUS_BIN_DIR;
  const fakeName = 'argus-test-tool';
  const fakePath = path.join(tmpDir, toPlatformExe(fakeName));
  fs.writeFileSync(fakePath, '#!/bin/sh\nexit 0\n');

  process.env.ARGUS_BIN_DIR = tmpDir;
  t.after(() => {
    if (prevEnv === undefined) delete process.env.ARGUS_BIN_DIR;
    else process.env.ARGUS_BIN_DIR = prevEnv;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  assert.equal(findLocalBinary(fakeName), fakePath);
  assert.equal(resolveBinary(fakeName), fakePath);
});
