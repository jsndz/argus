const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { MediaMtxManager } = require('../lib/mediamtx');

test('DVR / Timeshift: MediaMTX configuration generates sliding window for live streams', () => {
  const mgr = new MediaMtxManager();
  const config = mgr.generateConfig('192.168.1.50', 'argus.local');

  assert.equal(config.hls, true);
  assert.equal(config.hlsSegmentCount, 90, 'HLS segment count should be 90 (3-minute buffer)');
  assert.equal(config.hlsSegmentDuration, '2s', 'HLS segments should be 2 seconds');
  assert.equal(config.hlsPartDuration, '500ms');
});

test('DVR / Timeshift: watch.js client includes live scrubber, timeshift calculation, and prebuffering', () => {
  const watchJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'watch.js'), 'utf-8');

  // Verify seekable live window calculation
  assert.ok(watchJs.includes('getLiveWindow'), 'Should implement getLiveWindow function');
  assert.ok(watchJs.includes('videoEl.seekable'), 'Should use videoEl.seekable for sliding window');
  assert.ok(watchJs.includes('liveEdgeBtn'), 'Should support live edge button indicator and jump');

  // Verify HLS.js buffer configuration for pause pre-buffering
  assert.ok(watchJs.includes('backBufferLength: 180'), 'Should configure backBufferLength for rewind retention');
  assert.ok(watchJs.includes('maxBufferLength: 60'), 'Should configure maxBufferLength for prebuffering on pause');
  assert.ok(watchJs.includes('lowLatencyMode: false'), 'Should allow full buffer fill rather than restricting MSE buffer');

  // Verify Watch History persistence
  assert.ok(watchJs.includes('argus_watch_history'), 'Should store watch history in localStorage');
  assert.ok(watchJs.includes('saveWatchPosition'), 'Should save playback position');
  assert.ok(watchJs.includes('getSavedWatchPosition'), 'Should retrieve saved playback position');
  assert.ok(watchJs.includes('card-progress-bar'), 'Should render progress bars on vault cards');
});

test('DVR / Timeshift: style.css defines live-edge-btn and card-progress-bar', () => {
  const styleCss = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf-8');
  assert.ok(styleCss.includes('.live-edge-btn'), 'Should define live-edge-btn styling');
  assert.ok(styleCss.includes('.card-progress-bar'), 'Should define card-progress-bar styling');
  assert.ok(styleCss.includes('.card-progress-fill'), 'Should define card-progress-fill styling');
});
