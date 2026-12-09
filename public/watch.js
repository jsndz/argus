let hlsInstance = null;
let currentMode = 'live'; // 'live' or 'vod'
let currentChannel = null;
let currentVodId = null;
let currentVodTitle = 'Video';
let currentLoadedUrl = null;
let isConnecting = false;
let pollingTimer = null;
let controlsTimeout = null;
let isScrubbing = false;

const WATCH_HISTORY_KEY = 'argus_watch_history';

// Watch History Persistence
function getWatchHistory() {
  try {
    return JSON.parse(localStorage.getItem(WATCH_HISTORY_KEY) || '{}');
  } catch (e) {
    return {};
  }
}

function saveWatchPosition(id, type, currentTime, duration, title) {
  if (!id || isNaN(currentTime) || currentTime < 3) return;
  try {
    const history = getWatchHistory();
    const dur = Math.floor(duration || 0);
    const curr = Math.floor(currentTime);
    const percent = dur > 0 ? Math.min(100, Math.round((curr / dur) * 100)) : 0;
    history[id] = {
      id,
      type,
      time: curr,
      duration: dur,
      percent,
      title: title || id,
      timestamp: Date.now()
    };
    localStorage.setItem(WATCH_HISTORY_KEY, JSON.stringify(history));
    if (type === 'vod') {
      localStorage.setItem(`argus_resume_${id}`, curr);
    }
  } catch (e) {}
}

function getSavedWatchPosition(id) {
  const history = getWatchHistory();
  if (history[id]) return history[id];
  const legacy = parseInt(localStorage.getItem(`argus_resume_${id}`), 10);
  if (legacy) return { time: legacy, duration: 0, percent: 0, title: '' };
  return null;
}

function clearWatchPosition(id) {
  try {
    const history = getWatchHistory();
    delete history[id];
    localStorage.setItem(WATCH_HISTORY_KEY, JSON.stringify(history));
    localStorage.removeItem(`argus_resume_${id}`);
  } catch (e) {}
}

const urlParams = new URLSearchParams(window.location.search);
currentChannel = urlParams.get('stream') || null;
currentVodId = urlParams.get('vod') || null;

// DOM Elements
const videoEl = document.getElementById('liveVideo');
const playerFrame = document.getElementById('playerFrame');
const playerControls = document.getElementById('playerControls');
const offlineOverlay = document.getElementById('offlineOverlay');
const overlayTitle = document.getElementById('overlayTitle');
const overlaySubtitle = document.getElementById('overlaySubtitle');
const reconnectText = document.getElementById('reconnect-text');
const statusBadge = document.getElementById('viewer-status-badge');
const unmutePrompt = document.getElementById('unmutePrompt');
const streamNameEl = document.getElementById('streamName');

// Player Controls Elements
const playPauseBtn = document.getElementById('playPauseBtn');
const skipBackBtn = document.getElementById('skipBackBtn');
const skipFwdBtn = document.getElementById('skipFwdBtn');
const progressContainer = document.getElementById('progressContainer');
const progressBuffered = document.getElementById('progressBuffered');
const progressPlayed = document.getElementById('progressPlayed');
const progressTooltip = document.getElementById('progressTooltip');
const timeDisplay = document.getElementById('timeDisplay');
const timeCurrent = document.getElementById('timeCurrent');
const timeDuration = document.getElementById('timeDuration');
const speedBtn = document.getElementById('speedBtn');
const speedMenu = document.getElementById('speedMenu');
const volumeBtn = document.getElementById('volumeBtn');
const volumeSlider = document.getElementById('volumeSlider');
const pipBtn = document.getElementById('pipBtn');
const fullscreenBtn = document.getElementById('fullscreenBtn');
const copyLinkBtn = document.getElementById('copyLinkBtn');

// Resume elements
const resumeBanner = document.getElementById('resumeBanner');
const resumeTimeText = document.getElementById('resumeTimeText');
const resumeConfirmBtn = document.getElementById('resumeConfirmBtn');
const resumeDismissBtn = document.getElementById('resumeDismissBtn');

// Tabs elements
const tabLiveBtn = document.getElementById('tabLiveBtn');
const tabVodBtn = document.getElementById('tabVodBtn');
const liveChannelsSection = document.getElementById('liveChannelsSection');
const vodSection = document.getElementById('vodSection');

// Helpers
function formatTime(seconds) {
  if (isNaN(seconds) || seconds === Infinity || seconds === null) return '00:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
  }
  return `${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
}

function showToast(msg, type = 'info', duration = 3000, action = null) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;

  const textSpan = document.createElement('span');
  textSpan.innerText = msg;
  toast.appendChild(textSpan);

  if (action && action.label && typeof action.callback === 'function') {
    const actBtn = document.createElement('button');
    actBtn.className = 'toast-action';
    actBtn.innerText = action.label;
    actBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      action.callback();
      toast.remove();
    });
    toast.appendChild(actBtn);
  }

  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(6px)';
    toast.style.transition = 'all 0.2s ease-out';
    setTimeout(() => toast.remove(), 200);
  }, duration);
}

function copyToClipboard(text, label = 'Link') {
  navigator.clipboard.writeText(text).then(() => {
    showToast(`${label} copied to clipboard!`, 'success');
  }).catch(() => {
    showToast('Failed to copy', 'error');
  });
}

// Controls Auto-Hide
function showControls() {
  playerControls.classList.remove('controls-hidden');
  clearTimeout(controlsTimeout);
  if (!videoEl.paused) {
    controlsTimeout = setTimeout(() => {
      if (!isScrubbing && speedMenu.style.display !== 'flex') {
        playerControls.classList.add('controls-hidden');
      }
    }, 2800);
  }
}

playerFrame.addEventListener('mousemove', showControls);
playerFrame.addEventListener('mouseenter', showControls);
playerFrame.addEventListener('mouseleave', () => {
  if (!videoEl.paused && !isScrubbing && speedMenu.style.display !== 'flex') {
    playerControls.classList.add('controls-hidden');
  }
});

// Play / Pause Logic
function togglePlay() {
  if (videoEl.paused || videoEl.ended) {
    videoEl.play().catch((e) => console.log('Play interrupted:', e.message));
  } else {
    videoEl.pause();
  }
}

playPauseBtn.addEventListener('click', togglePlay);
videoEl.addEventListener('click', togglePlay);

videoEl.addEventListener('play', () => {
  playPauseBtn.innerHTML = '&#10074;&#10074;';
  showControls();
});

videoEl.addEventListener('pause', () => {
  playPauseBtn.innerHTML = '&#9654;';
  playerControls.classList.remove('controls-hidden');
});

function getLiveWindow() {
  if (videoEl.seekable && videoEl.seekable.length > 0) {
    const start = videoEl.seekable.start(0);
    const end = videoEl.seekable.end(videoEl.seekable.length - 1);
    const duration = Math.max(0, end - start);
    return { start, end, duration };
  }
  return null;
}

// Skip buttons
skipBackBtn.addEventListener('click', () => {
  if (currentMode === 'live') {
    const win = getLiveWindow();
    if (win && win.duration > 0) {
      videoEl.currentTime = Math.max(win.start, videoEl.currentTime - 10);
      showToast('-10 seconds', 'info', 1000);
      return;
    }
  }
  videoEl.currentTime = Math.max(0, videoEl.currentTime - 10);
  showToast('-10 seconds', 'info', 1000);
});

skipFwdBtn.addEventListener('click', () => {
  if (currentMode === 'live') {
    const win = getLiveWindow();
    if (win && win.duration > 0) {
      videoEl.currentTime = Math.min(win.end - 0.2, videoEl.currentTime + 10);
      showToast('+10 seconds', 'info', 1000);
      return;
    }
  }
  videoEl.currentTime = Math.min(videoEl.duration || Infinity, videoEl.currentTime + 10);
  showToast('+10 seconds', 'info', 1000);
});

// Timeline Progress and Scrubber
function updateProgress() {
  if (currentMode === 'live') {
    const win = getLiveWindow();
    if (win && win.duration > 1) {
      const current = videoEl.currentTime;
      const offset = Math.max(0, win.end - current);
      const isAtLive = offset <= 4;
      const playedRatio = Math.max(0, Math.min(1, (current - win.start) / win.duration));

      progressPlayed.style.width = `${playedRatio * 100}%`;

      // Update buffer
      if (videoEl.buffered.length > 0) {
        let maxBuf = 0;
        for (let i = 0; i < videoEl.buffered.length; i++) {
          if (videoEl.buffered.end(i) > maxBuf) maxBuf = videoEl.buffered.end(i);
        }
        const bufRatio = Math.max(0, Math.min(1, (maxBuf - win.start) / win.duration));
        progressBuffered.style.width = `${bufRatio * 100}%`;
      }

      // Live edge button
      if (isAtLive) {
        timeDisplay.innerHTML = '<button id="liveEdgeBtn" class="live-edge-btn at-live-edge" title="Watching at live edge"><span class="badge-dot pulse"></span> LIVE</button>';
      } else {
        timeDisplay.innerHTML = `<button id="liveEdgeBtn" class="live-edge-btn behind-live-edge" title="Click to jump to Live edge"><span class="badge-dot"></span> -${formatTime(offset)} (GO LIVE)</button>`;
        const liveBtn = document.getElementById('liveEdgeBtn');
        if (liveBtn) {
          liveBtn.onclick = (e) => {
            e.stopPropagation();
            videoEl.currentTime = win.end - 0.5;
            videoEl.play();
            showToast('Jumped to live edge', 'info', 1500);
          };
        }
      }
    } else {
      timeDisplay.innerHTML = '<span class="live-indicator"><span class="badge-dot pulse"></span> LIVE</span>';
      progressPlayed.style.width = '100%';
      progressBuffered.style.width = '100%';
    }
    return;
  }

  const current = videoEl.currentTime;
  const duration = videoEl.duration;

  if (duration && duration > 0) {
    const pct = (current / duration) * 100;
    progressPlayed.style.width = `${pct}%`;
    timeCurrent.innerText = formatTime(current);
    timeDuration.innerText = formatTime(duration);

    // Save playback position in watch history
    if (currentVodId && current > 3) {
      saveWatchPosition(currentVodId, 'vod', current, duration, currentVodTitle);
    }
  }

  // Update buffer
  if (videoEl.buffered.length > 0) {
    const bufferedEnd = videoEl.buffered.end(videoEl.buffered.length - 1);
    if (duration > 0) {
      progressBuffered.style.width = `${(bufferedEnd / duration) * 100}%`;
    }
  }
}

videoEl.addEventListener('timeupdate', () => {
  if (!isScrubbing) updateProgress();
});

videoEl.addEventListener('progress', updateProgress);

function seekToPosition(e) {
  const rect = progressContainer.getBoundingClientRect();
  const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));

  if (currentMode === 'live') {
    const win = getLiveWindow();
    if (win && win.duration > 1) {
      const targetTime = win.start + pos * win.duration;
      videoEl.currentTime = Math.min(win.end - 0.2, Math.max(win.start, targetTime));
      progressPlayed.style.width = `${pos * 100}%`;
      const offset = Math.max(0, win.end - targetTime);
      if (offset > 4) {
        showToast(`Timeshift: -${formatTime(offset)}`, 'info', 1000);
      } else {
        showToast('Live edge', 'info', 1000);
      }
    }
    return;
  }

  if (videoEl.duration) {
    videoEl.currentTime = pos * videoEl.duration;
    progressPlayed.style.width = `${pos * 100}%`;
  }
}

progressContainer.addEventListener('mousedown', (e) => {
  isScrubbing = true;
  seekToPosition(e);
});

window.addEventListener('mousemove', (e) => {
  if (isScrubbing) {
    seekToPosition(e);
  }

  // Tooltip
  const rect = progressContainer.getBoundingClientRect();
  if (e.clientY >= rect.top - 20 && e.clientY <= rect.bottom + 20 && e.clientX >= rect.left && e.clientX <= rect.right) {
    const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    progressTooltip.style.display = 'block';
    progressTooltip.style.left = `${(e.clientX - rect.left)}px`;

    if (currentMode === 'live') {
      const win = getLiveWindow();
      if (win && win.duration > 1) {
        const hoverTarget = win.start + pos * win.duration;
        const hoverOffset = win.end - hoverTarget;
        progressTooltip.innerText = hoverOffset <= 4 ? 'LIVE' : `-${formatTime(hoverOffset)}`;
      } else {
        progressTooltip.innerText = 'LIVE';
      }
    } else if (videoEl.duration) {
      const hoverSec = pos * videoEl.duration;
      progressTooltip.innerText = formatTime(hoverSec);
    }
  } else {
    progressTooltip.style.display = 'none';
  }
});

window.addEventListener('mouseup', () => {
  if (isScrubbing) isScrubbing = false;
});

progressContainer.addEventListener('mouseleave', () => {
  progressTooltip.style.display = 'none';
});

// Speed Dropdown
speedBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const isShown = speedMenu.style.display === 'flex';
  speedMenu.style.display = isShown ? 'none' : 'flex';
});

document.querySelectorAll('.speed-option').forEach((opt) => {
  opt.addEventListener('click', () => {
    const rate = parseFloat(opt.dataset.speed);
    videoEl.playbackRate = rate;
    speedBtn.innerText = `${rate}x`;
    document.querySelectorAll('.speed-option').forEach((o) => o.classList.remove('active'));
    opt.classList.add('active');
    speedMenu.style.display = 'none';
    showToast(`Speed: ${rate}x`, 'info', 1000);
  });
});

window.addEventListener('click', () => {
  if (speedMenu) speedMenu.style.display = 'none';
});

// Volume & Mute
function updateVolumeIcon(vol, muted) {
  if (muted || vol === 0) {
    volumeBtn.innerHTML = '&#128263;';
  } else if (vol < 0.5) {
    volumeBtn.innerHTML = '&#128265;';
  } else {
    volumeBtn.innerHTML = '&#128266;';
  }
}

volumeSlider.addEventListener('input', (e) => {
  const vol = parseFloat(e.target.value);
  videoEl.volume = vol;
  videoEl.muted = (vol === 0);
  updateVolumeIcon(vol, videoEl.muted);
});

volumeBtn.addEventListener('click', () => {
  videoEl.muted = !videoEl.muted;
  updateVolumeIcon(videoEl.volume, videoEl.muted);
  if (!videoEl.muted && videoEl.volume === 0) {
    videoEl.volume = 0.5;
    volumeSlider.value = 0.5;
  }
  showToast(videoEl.muted ? 'Muted' : 'Unmuted', 'info', 1000);
});

// Picture in Picture
if (pipBtn) {
  pipBtn.addEventListener('click', async () => {
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (document.pictureInPictureEnabled) {
        await videoEl.requestPictureInPicture();
      }
    } catch (err) {
      showToast('Picture-in-Picture unavailable', 'error');
    }
  });
}

// Fullscreen
if (fullscreenBtn) {
  fullscreenBtn.addEventListener('click', () => {
    if (!document.fullscreenElement) {
      if (playerFrame.requestFullscreen) playerFrame.requestFullscreen();
    } else {
      if (document.exitFullscreen) document.exitFullscreen();
    }
  });
}

// Keyboard Shortcuts
window.addEventListener('keydown', (e) => {
  // Ignore inside text inputs
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

  switch (e.key.toLowerCase()) {
    case ' ':
    case 'k':
      e.preventDefault();
      togglePlay();
      break;
    case 'arrowleft':
    case 'j':
      e.preventDefault();
      skipBackBtn.click();
      break;
    case 'arrowright':
    case 'l':
      e.preventDefault();
      skipFwdBtn.click();
      break;
    case 'arrowup':
      e.preventDefault();
      videoEl.volume = Math.min(1, videoEl.volume + 0.1);
      volumeSlider.value = videoEl.volume;
      videoEl.muted = false;
      updateVolumeIcon(videoEl.volume, false);
      break;
    case 'arrowdown':
      e.preventDefault();
      videoEl.volume = Math.max(0, videoEl.volume - 0.1);
      volumeSlider.value = videoEl.volume;
      updateVolumeIcon(videoEl.volume, videoEl.volume === 0);
      break;
    case 'm':
      e.preventDefault();
      volumeBtn.click();
      break;
    case 'f':
      e.preventDefault();
      fullscreenBtn.click();
      break;
    case 'p':
      e.preventDefault();
      pipBtn.click();
      break;
  }
});

// Unmute Floating Pill
if (unmutePrompt) {
  unmutePrompt.addEventListener('click', () => {
    videoEl.muted = false;
    unmutePrompt.style.display = 'none';
    updateVolumeIcon(videoEl.volume, false);
    showToast('Audio unmuted', 'info', 1500);
  });
}

// Resume Playback Logic
function checkResumePosition(vodId) {
  const saved = getSavedWatchPosition(vodId);
  if (saved && saved.time > 5) {
    let hasResumed = false;
    const attemptResume = () => {
      if (hasResumed) return;
      if (!videoEl.duration || saved.time < videoEl.duration - 8) {
        hasResumed = true;
        videoEl.currentTime = saved.time;
        showToast(`Resumed from ${formatTime(saved.time)}`, 'info', 5000, {
          label: 'Start Over',
          callback: () => {
            videoEl.currentTime = 0;
            clearWatchPosition(vodId);
            showToast('Started from beginning', 'info', 1500);
          }
        });
      }
    };

    videoEl.addEventListener('loadedmetadata', attemptResume, { once: true });
    videoEl.addEventListener('canplay', attemptResume, { once: true });
    // Also try immediately if already ready
    if (videoEl.readyState >= 1) {
      attemptResume();
    }
  }
}

// Clear watch position when video finishes
videoEl.addEventListener('ended', () => {
  if (currentMode === 'vod' && currentVodId) {
    clearWatchPosition(currentVodId);
    showToast('Video finished', 'info', 2000);
  }
});

// Play VOD Video from Vault (HTTP 206 Range Stream)
function startVodPlayback(vodId, title = 'Video') {
  currentMode = 'vod';
  currentVodId = vodId;
  currentVodTitle = title;
  currentChannel = null;

  if (hlsInstance) {
    hlsInstance.destroy();
    hlsInstance = null;
  }

  // Update browser URL
  const newUrl = new URL(window.location.href);
  newUrl.searchParams.set('vod', vodId);
  newUrl.searchParams.delete('stream');
  window.history.replaceState({}, '', newUrl.toString());

  if (streamNameEl) streamNameEl.innerText = title;
  statusBadge.className = 'badge';
  statusBadge.innerHTML = '<span class="badge-dot"></span> ON-DEMAND';

  // Enable scrubber & duration controls
  timeDisplay.innerHTML = '<span id="timeCurrent">00:00</span> / <span id="timeDuration">00:00</span>';
  timeCurrent.innerText = '00:00';
  timeDuration.innerText = '00:00';
  progressPlayed.style.width = '0%';
  progressBuffered.style.width = '0%';

  const vodUrl = `/api/media/${encodeURIComponent(vodId)}/stream`;
  videoEl.src = vodUrl;
  videoEl.load();

  videoEl.play().then(() => {
    offlineOverlay.style.display = 'none';
  }).catch(() => {
    unmutePrompt.style.display = 'inline-flex';
    offlineOverlay.style.display = 'none';
  });

  checkResumePosition(vodId);
  showToast(`Loaded "${title}"`, 'info', 2000);
}

// Start HLS Playback for Live Channel
function startHlsPlayback(channelSlug) {
  currentMode = 'live';
  currentVodId = null;
  currentChannel = channelSlug;

  const hlsUrl = `/hls/${encodeURIComponent(channelSlug)}/index.m3u8`;

  if (currentLoadedUrl === hlsUrl && isConnecting) return;
  currentLoadedUrl = hlsUrl;
  isConnecting = true;
  reconnectText.innerText = `Connecting to channel /${channelSlug}...`;

  if (hlsInstance) {
    hlsInstance.destroy();
    hlsInstance = null;
  }

  // Save last channel for auto-restore
  try {
    localStorage.setItem('argus_last_channel', channelSlug);
  } catch (e) {}

  // Update URL
  const newUrl = new URL(window.location.href);
  newUrl.searchParams.set('stream', channelSlug);
  newUrl.searchParams.delete('vod');
  window.history.replaceState({}, '', newUrl.toString());

  resumeBanner.style.display = 'none';
  timeDisplay.innerHTML = '<button id="liveEdgeBtn" class="live-edge-btn at-live-edge"><span class="badge-dot pulse"></span> LIVE</button>';

  videoEl.muted = true;

  if (typeof Hls !== 'undefined' && Hls.isSupported()) {
    hlsInstance = new Hls({
      liveSyncDurationCount: 3,
      liveMaxLatencyDurationCount: 60,
      backBufferLength: 180,
      maxBufferLength: 60,
      maxMaxBufferLength: 180,
      maxBufferSize: 100 * 1024 * 1024,
      enableWorker: true,
      lowLatencyMode: false,
      liveDurationInfinity: true
    });

    hlsInstance.loadSource(hlsUrl);
    hlsInstance.attachMedia(videoEl);

    hlsInstance.on(Hls.Events.MANIFEST_PARSED, () => {
      videoEl.play().then(() => {
        unmutePrompt.style.display = 'inline-flex';
      }).catch(() => {
        unmutePrompt.style.display = 'inline-flex';
      });

      offlineOverlay.style.display = 'none';
      statusBadge.className = 'badge badge-live';
      statusBadge.innerHTML = `<span class="badge-dot pulse"></span> Live`;
      isConnecting = false;
    });

    hlsInstance.on(Hls.Events.ERROR, (event, data) => {
      if (data.fatal) {
        switch (data.type) {
          case Hls.ErrorTypes.NETWORK_ERROR:
            hlsInstance.startLoad();
            break;
          case Hls.ErrorTypes.MEDIA_ERROR:
            hlsInstance.recoverMediaError();
            break;
          default:
            handleStreamOffline(channelSlug);
            break;
        }
      }
    });
  } else if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
    videoEl.src = hlsUrl;
    videoEl.load();
    videoEl.play().then(() => {
      offlineOverlay.style.display = 'none';
      statusBadge.className = 'badge badge-live';
      statusBadge.innerHTML = `<span class="badge-dot pulse"></span> Live`;
      isConnecting = false;
      unmutePrompt.style.display = 'inline-flex';
    }).catch(() => {
      offlineOverlay.style.display = 'none';
      unmutePrompt.style.display = 'inline-flex';
    });
  }
}

function handleStreamOffline(channelSlug) {
  if (hlsInstance) {
    hlsInstance.destroy();
    hlsInstance = null;
  }
  currentLoadedUrl = null;
  videoEl.src = '';
  unmutePrompt.style.display = 'none';
  offlineOverlay.style.display = 'flex';
  overlayTitle.innerText = `Channel /${channelSlug} is Offline`;
  overlaySubtitle.innerText = 'The broadcaster has stopped streaming this channel. Select another stream or browse on-demand videos.';
  reconnectText.innerText = 'Listening for broadcast on Wi-Fi...';
  statusBadge.className = 'badge badge-idle';
  statusBadge.innerHTML = '<span class="badge-dot"></span> OFFLINE';
  isConnecting = false;
}

// Render VOD Grid
async function loadVodLibrary() {
  const vodGrid = document.getElementById('vodGrid');
  const noVodCard = document.getElementById('noVodCard');
  if (!vodGrid) return;

  try {
    const res = await fetch('/api/media');
    if (!res.ok) return;
    const data = await res.json();
    const media = data.media || [];

    if (media.length === 0) {
      vodGrid.innerHTML = '';
      if (noVodCard) noVodCard.style.display = 'block';
      return;
    }

    if (noVodCard) noVodCard.style.display = 'none';
    vodGrid.innerHTML = '';

    media.forEach((item) => {
      const isCurrent = currentMode === 'vod' && currentVodId === item.id;
      const card = document.createElement('div');
      card.className = `stream-card-1996 ${isCurrent ? 'active-playing' : ''}`;
      const sizeMb = (item.size / (1024 * 1024)).toFixed(1);
      const saved = getSavedWatchPosition(item.id);
      const percent = saved && saved.percent ? saved.percent : 0;
      const progressHtml = percent > 0 ? `
        <div class="card-progress-bar" title="${percent}% watched">
          <div class="card-progress-fill" style="width: ${percent}%;"></div>
        </div>
        <div style="font-family: var(--font-mono); font-size: 10px; color: var(--text-muted); margin-top: 3px;">
          ${percent}% watched (${formatTime(saved.time)})
        </div>
      ` : '';

      card.innerHTML = `
        <div class="stream-card-header">
          <span>ON-DEMAND</span>
          <span style="font-family: var(--font-mono); font-size: 10px; color: var(--text-muted);">${sizeMb} MB</span>
        </div>
        <div class="stream-card-body">
          <div class="stream-card-title">${item.originalName || item.filename}</div>
          <div style="font-size: 11px; color: var(--text-muted); margin-top: 4px;">

          </div>
          ${progressHtml}
        </div>
        <div class="stream-card-actions">
          <button class="btn ${isCurrent ? 'btn-secondary' : 'btn-primary'} btn-sm play-vod-btn" data-id="${item.id}" data-title="${encodeURIComponent(item.originalName || item.filename)}" style="flex: 1;">
            ${isCurrent ? '&#10003; Playing' : (percent > 0 ? '&#9654; Resume' : '&#9654; Watch')}
          </button>
          <a href="/api/media/${item.id}/download" class="btn btn-secondary btn-sm" title="Download video to device">&#8681;</a>
        </div>
      `;
      vodGrid.appendChild(card);
    });
  } catch (err) {
    console.warn('Failed to load VOD library:', err);
  }
}

// Render Live Streams Gallery
function updateStreamsGallery(activeStreams, host) {
  const grid = document.getElementById('activeStreamsGrid');
  const emptyCard = document.getElementById('noStreamsCard');
  if (!grid) return;

  const streams = (activeStreams || []).filter((s) => s.status === 'active');

  if (streams.length === 0) {
    grid.innerHTML = '';
    if (emptyCard) emptyCard.style.display = 'block';
    return;
  }

  if (emptyCard) emptyCard.style.display = 'none';
  grid.innerHTML = '';

  const activeChannelId = currentChannel || (streams[0] ? streams[0].id : null);

  streams.forEach((s) => {
    const isPlaying = currentMode === 'live' && s.id === activeChannelId;
    const card = document.createElement('div');
    card.className = `stream-card-1996 ${isPlaying ? 'active-playing' : ''}`;
    const shareUrl = `http://${host}:5000/watch?stream=${encodeURIComponent(s.id)}`;

    card.innerHTML = `
      <div class="stream-card-header">
        <span style="font-family: var(--font-mono);">/${s.id}</span>
        <span class="badge ${isPlaying ? 'badge-live' : 'badge-idle'}" style="font-size: 10px; padding: 1px 6px;">
          ${isPlaying ? 'PLAYING' : 'LIVE'}
        </span>
      </div>
      <div class="stream-card-body">
        <div class="stream-card-title">${s.name || s.fileName || 'Live Stream'}</div>
        <div style="font-size: 11px; color: var(--text-muted); margin-top: 4px;">
          Video: ${s.fileName || 'Broadcast'}
        </div>
      </div>
      <div class="stream-card-actions">
        <button class="btn ${isPlaying ? 'btn-secondary' : 'btn-primary'} btn-sm switch-channel-btn" data-channel="${s.id}" style="flex: 1;">
          ${isPlaying ? '&#10003; Watching' : '&#9654; Watch'}
        </button>
        <button class="btn btn-secondary btn-sm copy-stream-link-btn" data-url="${shareUrl}" title="Copy Share Link">&#128279;</button>
      </div>
    `;
    grid.appendChild(card);
  });
}

// Render multi-channel selector buttons
function updateChannelBar(activeStreams) {
  const container = document.getElementById('channelBarContainer');
  const btnBox = document.getElementById('channelButtons');
  if (!container || !btnBox) return;

  const streams = activeStreams || [];

  if (streams.length <= 1) {
    container.style.display = 'none';
    return;
  }

  container.style.display = 'block';
  btnBox.innerHTML = '';

  streams.forEach((s) => {
    const btn = document.createElement('button');
    const isCurrent = currentMode === 'live' && s.id === (currentChannel || 'live');
    btn.className = isCurrent ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
    btn.innerHTML = `<span class="badge-dot ${isCurrent ? 'pulse' : ''}"></span> /${s.id}: ${s.name}`;
    btn.addEventListener('click', () => {
      startHlsPlayback(s.id);
      showToast(`Switched to /${s.id}`, 'info');
    });
    btnBox.appendChild(btn);
  });
}

// Poll status
async function checkStreamStatus() {
  try {
    const res = await fetch('/api/status');
    if (!res.ok) return;
    const data = await res.json();
    if (data.capabilities && data.capabilities.studio === false) {
      document.querySelectorAll('a[href="/admin"]').forEach((el) => {
        el.style.display = 'none';
      });
    }
    const activeStreams = data.activeStreams || [];
    const host = (data.network && data.network.selected) ? data.network.selected.address : window.location.hostname;

    updateChannelBar(activeStreams);
    updateStreamsGallery(activeStreams, host);

    // If in VOD mode, we do not auto-force live stream
    if (currentMode === 'vod') {
      return;
    }

    // If explicit channel was specified
    if (currentChannel) {
      const activeStream = activeStreams.find((s) => s.id === currentChannel);
      if (activeStream) {
        if (streamNameEl) streamNameEl.innerText = `${activeStream.name} (/${activeStream.id})`;
        if (!hlsInstance && !isConnecting && !videoEl.src) {
          startHlsPlayback(currentChannel);
        }
      } else {
        handleStreamOffline(currentChannel);
      }
      return;
    }

    // No specific channel or vod in URL: if active streams exist, pick last watched or first
    if (activeStreams.length > 0) {
      const lastChan = localStorage.getItem('argus_last_channel');
      const matched = lastChan ? activeStreams.find((s) => s.id === lastChan) : null;
      const target = matched || activeStreams[0];
      currentChannel = target.id;
      if (streamNameEl) streamNameEl.innerText = `${target.name} (/${target.id})`;
      if (!hlsInstance && !isConnecting && !videoEl.src) {
        startHlsPlayback(target.id);
      }
    } else {
      // No live streams: if offline overlay is showing, suggest VOD
      if (!videoEl.src || currentLoadedUrl) {
        offlineOverlay.style.display = 'flex';
        overlayTitle.innerText = 'Nothing live right now';
        overlaySubtitle.innerText = 'Browse videos below while you wait.';
      }
    }
  } catch (err) {}
}

// Tabs Switcher
tabLiveBtn.addEventListener('click', () => {
  tabLiveBtn.classList.add('active');
  tabVodBtn.classList.remove('active');
  liveChannelsSection.style.display = 'block';
  vodSection.style.display = 'none';
});

tabVodBtn.addEventListener('click', () => {
  tabVodBtn.classList.add('active');
  tabLiveBtn.classList.remove('active');
  liveChannelsSection.style.display = 'none';
  vodSection.style.display = 'block';
  loadVodLibrary();
});

const goToVodBtn = document.getElementById('goToVodBtn');
if (goToVodBtn) {
  goToVodBtn.addEventListener('click', () => {
    tabVodBtn.click();
  });
}

// QR Code Share
async function loadQrCode() {
  try {
    const res = await fetch('/api/status');
    const data = await res.json();
    const host = (data.network && data.network.selected) ? data.network.selected.address : window.location.hostname;
    const url = window.location.href;

    const qrRes = await fetch(`/api/qr?text=${encodeURIComponent(url)}`);
    const qrData = await qrRes.json();

    const qrImg = document.getElementById('qrImage');
    const urlDisplay = document.getElementById('shareUrlDisplay');
    if (qrImg && qrData.qr) qrImg.src = qrData.qr;
    if (urlDisplay) urlDisplay.innerText = url;
  } catch (e) {}
}

// Copy URL Button
if (copyLinkBtn) {
  copyLinkBtn.addEventListener('click', () => {
    copyToClipboard(window.location.href, 'Viewer Link');
  });
}

const copyModalBtn = document.getElementById('copyModalLinkBtn');
if (copyModalBtn) {
  copyModalBtn.addEventListener('click', () => {
    copyToClipboard(window.location.href, 'Viewer Link');
  });
}

// Share Modal
const shareBtn = document.getElementById('share-modal-btn');
const modal = document.getElementById('shareModal');
const closeBtn = document.getElementById('closeModalBtn');

if (shareBtn && modal) {
  shareBtn.addEventListener('click', () => {
    loadQrCode();
    modal.style.display = 'flex';
  });
}

if (closeBtn && modal) {
  closeBtn.addEventListener('click', () => {
    modal.style.display = 'none';
  });
}

if (modal) {
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.style.display = 'none';
  });
}

// Global Delegated Clicks
document.addEventListener('click', (e) => {
  // Play VOD button
  const vodBtn = e.target.closest('.play-vod-btn');
  if (vodBtn) {
    const id = vodBtn.dataset.id;
    const title = decodeURIComponent(vodBtn.dataset.title || 'Video');
    startVodPlayback(id, title);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }

  // Switch Live Channel
  const switchBtn = e.target.closest('.switch-channel-btn');
  if (switchBtn) {
    const channel = switchBtn.dataset.channel;
    if (channel) {
      startHlsPlayback(channel);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      showToast(`Switched to channel /${channel}`, 'info');
    }
    return;
  }

  // Copy channel link
  const copyStreamBtn = e.target.closest('.copy-stream-link-btn');
  if (copyStreamBtn) {
    const url = copyStreamBtn.dataset.url;
    if (url) copyToClipboard(url, 'Channel Link');
    return;
  }
});

// Initialization
document.addEventListener('DOMContentLoaded', () => {
  // If ?vod=<id> was given in URL, start VOD directly!
  if (currentVodId) {
    tabVodBtn.click();
    fetch('/api/media').then((r) => r.json()).then((data) => {
      const match = (data.media || []).find((m) => m.id === currentVodId);
      const title = match ? (match.originalName || match.filename) : 'Video';
      startVodPlayback(currentVodId, title);
    }).catch(() => {
      startVodPlayback(currentVodId, 'Video');
    });
  } else {
    checkStreamStatus();
  }

  pollingTimer = setInterval(checkStreamStatus, 3000);
  loadVodLibrary();
});

window.addEventListener('beforeunload', () => {
  if (hlsInstance) {
    hlsInstance.destroy();
  }
});
