const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { StreamManager, buildFfmpegArgs } = require('../lib/stream');

test('StreamManager manages stream state and sanitizes channel IDs', (t) => {
  const mgr = new StreamManager();
  const testId = `test-video-${Date.now()}`;
  const testPath = path.join(os.tmpdir(), `${testId}.mp4`);
  fs.writeFileSync(testPath, 'dummy video');

  t.after(() => {
    if (fs.existsSync(testPath)) fs.unlinkSync(testPath);
    mgr.stopAll();
  });

  // Verify stream state tracking
  assert.equal(mgr.isStreaming(), false);
  assert.equal(mgr.getActiveStreams().length, 0);

  // Test startStream throws when file doesn't exist
  assert.throws(() => {
    mgr.startStream({ id: 'bad-stream', filePath: '/non/existent/video.mp4' });
  });

  // Test sanitizeStreamId
  assert.equal(mgr._sanitizeStreamId('My Stream #1!'), 'my-stream--1');
  assert.equal(mgr._sanitizeStreamId('  CHANNEL_A  '), 'channel_a');
  assert.equal(mgr._sanitizeStreamId(''), 'live');
});

test('buildFfmpegArgs selects direct-copy for compatible H.264/AAC and transcode otherwise', () => {
  const directWithAudio = buildFfmpegArgs({
    filePath: '/tmp/sample.mp4',
    rtspUrl: 'rtsp://127.0.0.1:8554/live',
    probe: { canDirectCopy: true, audioCodec: 'aac' }
  });
  assert.equal(directWithAudio.mode, 'direct-copy');
  assert.ok(directWithAudio.args.includes('-c:v') && directWithAudio.args.includes('copy'));
  assert.ok(directWithAudio.args.includes('-c:a'));
  assert.ok(!directWithAudio.args.includes('libx264'));

  const directSilent = buildFfmpegArgs({
    filePath: '/tmp/silent.mp4',
    rtspUrl: 'rtsp://127.0.0.1:8554/live',
    probe: { canDirectCopy: true, audioCodec: null }
  });
  assert.equal(directSilent.mode, 'direct-copy');
  assert.ok(directSilent.args.includes('-an'));

  const transcode = buildFfmpegArgs({
    filePath: '/tmp/hevc.mkv',
    rtspUrl: 'rtsp://127.0.0.1:8554/live',
    probe: { canDirectCopy: false, videoCodec: 'hevc', audioCodec: 'ac3' }
  });
  assert.equal(transcode.mode, 'transcode');
  assert.ok(transcode.args.includes('libx264'));
  assert.ok(transcode.args.includes('aac'));

  const hwTranscode = buildFfmpegArgs({
    filePath: '/tmp/hevc.mkv',
    rtspUrl: 'rtsp://127.0.0.1:8554/live',
    probe: { canDirectCopy: false, videoCodec: 'hevc', audioCodec: 'ac3' },
    hwEncoder: 'h264_nvenc'
  });
  assert.equal(hwTranscode.mode, 'transcode');
  assert.ok(hwTranscode.args.includes('h264_nvenc'));
  assert.ok(!hwTranscode.args.includes('libx264'));
});
