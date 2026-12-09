const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
const { resolveBinary } = require('./binaries');

const DIRECT_COPY_EXTENSIONS = new Set(['.mp4', '.mov', '.m4v', '.mkv']);
const HW_ENCODER_CANDIDATES = {
  darwin: ['h264_videotoolbox'],
  win32: ['h264_nvenc', 'h264_qsv', 'h264_amf', 'h264_mf'],
  linux: ['h264_nvenc', 'h264_vaapi', 'h264_qsv']
};

/**
 * Probe whether a hardware H.264 encoder is compiled in AND works on this machine.
 */
function detectHardwareEncoder(platform = process.platform) {
  const candidates = HW_ENCODER_CANDIDATES[platform] || [];
  if (candidates.length === 0) return null;

  const ffmpegBin = resolveBinary('ffmpeg');
  let encodersOut = '';
  try {
    encodersOut = execFileSync(ffmpegBin, ['-hide_banner', '-encoders'], {
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore']
    }).toString();
  } catch {
    return null;
  }

  for (const enc of candidates) {
    if (!encodersOut.includes(enc)) continue;
    try {
      const extraArgs = enc === 'h264_vaapi'
        ? ['-vaapi_device', '/dev/dri/renderD128', '-vf', 'format=nv12,hwupload']
        : [];
      execFileSync(
        ffmpegBin,
        ['-f', 'lavfi', '-i', 'nullsrc=s=128x128:d=0.1', ...extraArgs, '-c:v', enc, '-f', 'null', '-'],
        { timeout: 3000, stdio: ['ignore', 'ignore', 'ignore'] }
      );
      return enc;
    } catch {
      // Hardware device not present or driver unavailable; try next candidate
    }
  }
  return null;
}

/**
 * Probe a media file with ffprobe to determine whether it can be stream-copied
 * without CPU-heavy transcoding.
 */
function probeMediaFile(filePath) {
  const ext = path.extname(filePath || '').toLowerCase();
  try {
    const raw = execFileSync(
      resolveBinary('ffprobe'),
      ['-v', 'quiet', '-print_format', 'json', '-show_streams', filePath],
      { timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] }
    ).toString();

    const parsed = JSON.parse(raw);
    const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
    const video = streams.find((s) => s.codec_type === 'video');
    const audio = streams.find((s) => s.codec_type === 'audio');

    const videoCodec = video ? video.codec_name : null;
    const pixFmt = video ? video.pix_fmt : null;
    const audioCodec = audio ? audio.codec_name : null;
    const resolution = video && video.width && video.height ? `${video.width}x${video.height}` : null;

    const videoCompatible = videoCodec === 'h264' && (!pixFmt || pixFmt === 'yuv420p');
    const audioCompatible = !audio || audioCodec === 'aac';
    const containerCompatible = DIRECT_COPY_EXTENSIONS.has(ext);
    const canDirectCopy = Boolean(videoCompatible && audioCompatible && containerCompatible);

    let reason = 'H.264/AAC stream-copy (low CPU)';
    if (!canDirectCopy) {
      const reasons = [];
      if (!videoCompatible) reasons.push(`video=${videoCodec || 'none'}${pixFmt ? `/${pixFmt}` : ''}`);
      if (!audioCompatible) reasons.push(`audio=${audioCodec}`);
      if (!containerCompatible) reasons.push(`container=${ext || 'unknown'}`);
      reason = `Transcoding to H.264/AAC (${reasons.join(', ')})`;
    }

    return {
      probed: true,
      canDirectCopy,
      videoCodec,
      audioCodec,
      resolution,
      reason
    };
  } catch {
    return {
      probed: false,
      canDirectCopy: false,
      videoCodec: null,
      audioCodec: null,
      resolution: null,
      reason: 'Transcoding to H.264/AAC (probe unavailable)'
    };
  }
}

/**
 * Build FFmpeg CLI arguments for either direct stream-copy or transcode mode.
 */
function buildFfmpegArgs({ filePath, rtspUrl, probe, hwEncoder = null }) {
  const base = ['-re', '-stream_loop', '-1', '-i', filePath];

  if (probe && probe.canDirectCopy) {
    const audioArgs = probe.audioCodec ? ['-c:a', 'copy'] : ['-an'];
    return {
      mode: 'direct-copy',
      args: [...base, '-c:v', 'copy', ...audioArgs, '-rtsp_transport', 'tcp', '-f', 'rtsp', rtspUrl]
    };
  }

  const videoArgs = hwEncoder
    ? (hwEncoder === 'h264_vaapi'
        ? ['-vaapi_device', '/dev/dri/renderD128', '-vf', 'format=nv12,hwupload', '-c:v', 'h264_vaapi']
        : ['-c:v', hwEncoder])
    : ['-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency', '-pix_fmt', 'yuv420p'];

  return {
    mode: 'transcode',
    args: [
      ...base,
      ...videoArgs,
      '-g', '60',
      '-keyint_min', '60',
      '-sc_threshold', '0',
      '-c:a', 'aac',
      '-b:a', '160k',
      '-ar', '44100',
      '-ac', '2',
      '-rtsp_transport', 'tcp',
      '-f', 'rtsp',
      rtspUrl
    ]
  };
}

class StreamManager extends EventEmitter {
  constructor() {
    super();
    this.streams = new Map(); // streamId -> StreamRecord
    this.hwEncoder = null;
    this._hwProbed = false;
  }

  getHardwareEncoder() {
    if (!this._hwProbed) {
      this._hwProbed = true;
      this.hwEncoder = detectHardwareEncoder();
      if (this.hwEncoder) {
        console.log(`[StreamManager] Hardware H.264 encoder available: ${this.hwEncoder}`);
      }
    }
    return this.hwEncoder;
  }

  _sanitizeStreamId(id) {
    if (!id || typeof id !== 'string') return 'live';
    const clean = id.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-').replace(/^-+|-+$/g, '');
    return clean || 'live';
  }

  startStream({ id = 'live', name = null, filePath, fileName = null, fileId = null }) {
    const streamId = this._sanitizeStreamId(id);

    if (!filePath || !fs.existsSync(filePath)) {
      throw new Error(`Video file does not exist: ${filePath}`);
    }

    // If stream with this ID is already running, stop it first
    if (this.streams.has(streamId)) {
      this.stopStream(streamId);
    }

    const streamTitle = name && name.trim() ? name.trim() : (fileName || `Stream ${streamId}`);
    const rtspUrl = `rtsp://127.0.0.1:8554/${streamId}`;
    const hlsPath = `/hls/${streamId}/index.m3u8`;

    const probe = probeMediaFile(filePath);
    const hwEncoder = probe.canDirectCopy ? null : this.getHardwareEncoder();
    const { mode, args: ffmpegArgs } = buildFfmpegArgs({ filePath, rtspUrl, probe, hwEncoder });

    console.log(`[StreamManager] Starting stream "${streamTitle}" [${streamId}] (${mode}: ${probe.reason}) -> ${rtspUrl}`);

    const child = spawn(resolveBinary('ffmpeg'), ffmpegArgs);

    const record = {
      id: streamId,
      name: streamTitle,
      fileId: fileId || streamId,
      filePath,
      fileName: fileName || filePath,
      process: child,
      status: 'active',
      mode,
      codecInfo: {
        videoCodec: probe.videoCodec,
        audioCodec: probe.audioCodec,
        resolution: probe.resolution,
        reason: probe.reason
      },
      startedAt: new Date().toISOString(),
      rtspUrl,
      hlsPath,
      error: null
    };

    let lastStderr = '';
    child.stderr.on('data', (d) => {
      lastStderr += d.toString();
      if (lastStderr.length > 2000) {
        lastStderr = lastStderr.slice(-1000);
      }
    });

    child.on('error', (err) => {
      console.error(`[StreamManager] FFmpeg error on [${streamId}]:`, err.message);
      record.status = 'error';
      record.error = err.message;
      this.emit('stream-error', { id: streamId, error: err.message });
    });

    child.on('exit', (code) => {
      console.log(`[StreamManager] FFmpeg [${streamId}] exited with code ${code}`);
      record.status = 'stopped';
      record.process = null;
      if (code !== 0 && code !== null) {
        record.error = lastStderr.trim().slice(-300) || `Process exited with code ${code}`;
      }
      this.emit('stream-exit', { id: streamId, code, error: record.error });
    });

    this.streams.set(streamId, record);
    this.emit('stream-start', this.getStream(streamId));

    return this.getStream(streamId);
  }

  getNextChannelId(base = 'stream') {
    if (!this.streams.has('live')) {
      return 'live';
    }
    let idx = 1;
    while (this.streams.has(`${base}-${idx}`)) {
      idx++;
    }
    return `${base}-${idx}`;
  }

  stopStream(id) {
    const streamId = this._sanitizeStreamId(id);
    const record = this.streams.get(streamId);

    if (!record) return false;

    if (record.process) {
      try {
        record.process.kill('SIGINT');
      } catch (e) {
        try { record.process.kill('SIGKILL'); } catch (err) {}
      }
      record.process = null;
    }

    record.status = 'stopped';
    this.streams.delete(streamId);
    console.log(`[StreamManager] Stopped stream [${streamId}]`);
    this.emit('stream-stop', { id: streamId });
    return true;
  }

  stopAll() {
    console.log(`[StreamManager] Stopping all ${this.streams.size} active stream(s)...`);
    for (const streamId of this.streams.keys()) {
      this.stopStream(streamId);
    }
  }

  getStream(id) {
    const streamId = this._sanitizeStreamId(id);
    const record = this.streams.get(streamId);
    if (!record) return null;

    const { process, ...publicInfo } = record;
    return publicInfo;
  }

  getAllStreams() {
    const list = [];
    for (const record of this.streams.values()) {
      const { process, ...publicInfo } = record;
      list.push(publicInfo);
    }
    return list;
  }

  getActiveStreams() {
    return this.getAllStreams().filter((s) => s.status === 'active');
  }

  isStreaming(id) {
    if (id) {
      const s = this.getStream(id);
      return !!(s && s.status === 'active');
    }
    return this.getActiveStreams().length > 0;
  }
}

const streamManager = new StreamManager();

module.exports = {
  StreamManager,
  streamManager,
  probeMediaFile,
  buildFfmpegArgs,
  detectHardwareEncoder
};
