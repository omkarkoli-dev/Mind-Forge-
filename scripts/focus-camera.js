/**
 * MINDFORGE V3 - Mode B: Optional On-Device Camera-Assisted Signal Provider (Phase 3 + Live Preview)
 *
 * Strict privacy & safety guarantees:
 * - Off by default. NEVER requests camera permission automatically.
 * - Requests video-only stream (audio: false) ONLY when start() is explicitly invoked.
 * - Processes frames strictly locally in memory (downscaled 64x48 canvas or native FaceDetector).
 * - Optional small live preview window attaches the local MediaStream directly in the browser
 *   (mirrored, muted, zero recording, zero uploads, zero external scripts).
 * - NEVER records, saves, streams, or uploads video frames, screenshots, or facial landmarks.
 * - NEVER performs face recognition, identity matching, emotion inference, or age estimation.
 * - Stops all MediaStreamTracks and releases all resources on stop, mode change,
 *   page hide, track revocation, unload, or any error.
 * - Falls back cleanly to Mode A (browser) on denied permission, missing camera, or errors.
 *
 * Works in both browser (window.FocusCameraProvider) and Node.js (module.exports).
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.FocusCameraProvider = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const SAMPLE_INTERVAL_MS = 500;        // Fast local sampling (2 fps) for responsive tracking preview
  const CONSECUTIVE_AWAY_THRESHOLD = 4;  // ~2s of sustained absence before starting the 20s distraction timer
  const CANVAS_W = 64;
  const CANVAS_H = 48;

  /**
   * Pure helper: evaluate coarse brightness & center-zone contrast from RGBA pixel data.
   * Kept backwards-compatible for unit tests.
   */
  function analyzeLumaFrame(rgbaData, width, height) {
    if (!rgbaData || rgbaData.length < width * height * 4) {
      return { available: false, faceLikelyPresent: false, lightingOk: false };
    }
    let totalLuma = 0;
    let centerLuma = 0;
    let centerSq = 0;
    let centerCount = 0;
    let edgeLuma = 0;
    let edgeCount = 0;

    const cx0 = Math.floor(width * 0.25);
    const cx1 = Math.floor(width * 0.75);
    const cy0 = Math.floor(height * 0.18);
    const cy1 = Math.floor(height * 0.85);

    const pixelCount = width * height;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        const luma = 0.299 * rgbaData[idx] + 0.587 * rgbaData[idx + 1] + 0.114 * rgbaData[idx + 2];
        totalLuma += luma;
        if (x >= cx0 && x <= cx1 && y >= cy0 && y <= cy1) {
          centerLuma += luma;
          centerSq += luma * luma;
          centerCount++;
        } else {
          edgeLuma += luma;
          edgeCount++;
        }
      }
    }

    const meanLuma = totalLuma / pixelCount;
    if (meanLuma < 14 || meanLuma > 246) {
      return { available: false, faceLikelyPresent: false, lightingOk: false };
    }

    const cMean = centerCount ? centerLuma / centerCount : meanLuma;
    const eMean = edgeCount ? edgeLuma / edgeCount : meanLuma;
    const cVariance = centerCount ? Math.max(0, (centerSq / centerCount) - (cMean * cMean)) : 0;
    const cStd = Math.sqrt(cVariance);

    const hasCenterStructure = cStd >= 10 || Math.abs(cMean - eMean) >= 8;
    return {
      available: true,
      faceLikelyPresent: hasCenterStructure,
      lightingOk: true
    };
  }

  /**
   * Upgraded local presence analyzer combining:
   *  - Lighting safety check (dark/covered camera never falsely flags distraction)
   *  - Coarse YCbCr skin-tone presence ratio in the center oval
   *  - Frame-to-frame micro-motion in the center zone
   *  - Baseline background difference so an empty chair/textured wall still reads "away"
   */
  function analyzePresenceFrame(rgbaData, width, height, prevLuma, baselineLuma) {
    if (!rgbaData || rgbaData.length < width * height * 4) {
      return { available: false, faceLikelyPresent: false, lightingOk: false, lumaFrame: null, motion: 0, skinRatio: 0, baselineDiff: 0, statusLabel: 'Camera unavailable' };
    }

    const pixelCount = width * height;
    const lumaFrame = new Float32Array(pixelCount);

    let totalLuma = 0;
    let centerLuma = 0;
    let centerSq = 0;
    let centerCount = 0;
    let edgeLuma = 0;
    let edgeCount = 0;
    let skinCount = 0;
    let motionSum = 0;
    let baselineDiffSum = 0;

    const cx = width * 0.5;
    const cy = height * 0.48;
    const rx = width * 0.30;
    const ry = height * 0.38;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = y * width + x;
        const idx = p * 4;
        const r = rgbaData[idx];
        const g = rgbaData[idx + 1];
        const b = rgbaData[idx + 2];

        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        lumaFrame[p] = luma;
        totalLuma += luma;

        const dx = (x - cx) / rx;
        const dy = (y - cy) / ry;
        const inOval = (dx * dx + dy * dy) <= 1;

        if (inOval) {
          centerLuma += luma;
          centerSq += luma * luma;
          centerCount++;

          // YCbCr coarse skin-tone band (broad coverage across light to deep skin tones)
          const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
          const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
          if (luma > 30 && cb >= 75 && cb <= 130 && cr >= 131 && cr <= 178) {
            skinCount++;
          }

          if (prevLuma && prevLuma.length === pixelCount) {
            motionSum += Math.abs(luma - prevLuma[p]);
          }
          if (baselineLuma && baselineLuma.length === pixelCount) {
            baselineDiffSum += Math.abs(luma - baselineLuma[p]);
          }
        } else {
          edgeLuma += luma;
          edgeCount++;
        }
      }
    }

    const meanLuma = totalLuma / pixelCount;
    if (meanLuma < 14 || meanLuma > 246) {
      return {
        available: false,
        faceLikelyPresent: false,
        lightingOk: false,
        lumaFrame,
        motion: 0,
        skinRatio: 0,
        baselineDiff: 0,
        statusLabel: meanLuma < 14 ? 'Too dark / covered' : 'Too bright'
      };
    }

    const cMean = centerCount ? centerLuma / centerCount : meanLuma;
    const eMean = edgeCount ? edgeLuma / edgeCount : meanLuma;
    const cVariance = centerCount ? Math.max(0, (centerSq / centerCount) - (cMean * cMean)) : 0;
    const cStd = Math.sqrt(cVariance);

    const skinRatio = centerCount ? skinCount / centerCount : 0;
    const motion = (prevLuma && centerCount) ? motionSum / centerCount : 0;
    const baselineDiff = (baselineLuma && centerCount) ? baselineDiffSum / centerCount : 0;

    let faceLikelyPresent;
    let statusLabel;

    if (baselineLuma) {
      // With a seated baseline captured at start:
      // - Clearly present if skin-tone presence is visible OR live micro-motion near seat OR still close to baseline with structure
      const leftSeat = baselineDiff >= 20 && skinRatio < 0.06 && motion < 3.0;
      const flatOrEmpty = cStd < 10 && skinRatio < 0.05 && motion < 2.0;
      if (leftSeat || flatOrEmpty) {
        faceLikelyPresent = false;
        statusLabel = leftSeat ? 'Seat looks empty' : 'Away from frame';
      } else if (skinRatio >= 0.07 || motion >= 2.2) {
        faceLikelyPresent = true;
        statusLabel = 'Tracking active';
      } else {
        faceLikelyPresent = baselineDiff < 16 && cStd >= 10;
        statusLabel = faceLikelyPresent ? 'Still — checking' : 'Away from frame';
      }
    } else {
      const hasCenterStructure = cStd >= 10 || Math.abs(cMean - eMean) >= 8 || skinRatio >= 0.07;
      faceLikelyPresent = hasCenterStructure;
      statusLabel = hasCenterStructure ? 'Tracking active' : 'Away from frame';
    }

    return {
      available: true,
      faceLikelyPresent,
      lightingOk: true,
      lumaFrame,
      motion: Number(motion.toFixed(2)),
      skinRatio: Number(skinRatio.toFixed(3)),
      baselineDiff: Number(baselineDiff.toFixed(1)),
      statusLabel
    };
  }

  function createCameraProvider(deps) {
    const d = deps || {};
    const nav = d.navigator || (typeof navigator !== 'undefined' ? navigator : null);
    const doc = d.document || (typeof document !== 'undefined' ? document : null);
    const win = d.window || (typeof window !== 'undefined' ? window : null);

    let active = false;
    let stream = null;
    let videoEl = null;
    let ownedVideo = false;
    let canvasEl = null;
    let ctx2d = null;
    let faceDetector = null;
    let detectorKind = 'smart-presence';
    let sampleTimer = null;
    let consecutiveAway = 0;
    let prevLuma = null;
    let baselineLuma = null;
    let warmupFrames = 0;
    let lastSignal = null;
    let lastError = null;
    let onSignalCb = typeof d.onSignal === 'function' ? d.onSignal : null;
    let onStatusCb = typeof d.onStatus === 'function' ? d.onStatus : null;

    function isSupported() {
      const secure = !win || win.isSecureContext !== false ||
        (win.location && (win.location.hostname === 'localhost' || win.location.hostname === '127.0.0.1'));
      const hasMedia = Boolean(nav && nav.mediaDevices && typeof nav.mediaDevices.getUserMedia === 'function');
      return { supported: Boolean(secure && hasMedia), secure, hasMedia };
    }

    function emitStatus(status, reason) {
      const payload = {
        active,
        status,
        reason: reason || '',
        detectorKind,
        lastError
      };
      if (onStatusCb) {
        try { onStatusCb(payload); } catch (e) { /* keep resilient */ }
      }
      if (win && typeof win.dispatchEvent === 'function' && typeof win.CustomEvent === 'function') {
        try {
          win.dispatchEvent(new win.CustomEvent('mindforge:camerastatus', { detail: payload }));
        } catch (e) { /* ignore */ }
      }
    }

    function emitSignal(signal) {
      lastSignal = signal;
      if (onSignalCb) {
        try { onSignalCb(signal); } catch (e) { /* keep resilient */ }
      }
    }

    function recalibrate() {
      baselineLuma = null;
      warmupFrames = 0;
      consecutiveAway = 0;
    }

    function cleanupResources(reason) {
      if (sampleTimer) {
        clearInterval(sampleTimer);
        sampleTimer = null;
      }
      if (stream) {
        try {
          const tracks = typeof stream.getTracks === 'function' ? stream.getTracks() : [];
          tracks.forEach((track) => {
            try { track.onended = null; } catch (e) { /* ignore */ }
            try { track.stop(); } catch (e) { /* ignore */ }
          });
        } catch (e) { /* ignore */ }
        stream = null;
      }
      if (videoEl) {
        try { videoEl.pause(); } catch (e) { /* ignore */ }
        try { videoEl.srcObject = null; } catch (e) { /* ignore */ }
        videoEl = null;
        ownedVideo = false;
      }
      if (ctx2d && canvasEl) {
        try { ctx2d.clearRect(0, 0, canvasEl.width, canvasEl.height); } catch (e) { /* ignore */ }
      }
      canvasEl = null;
      ctx2d = null;
      faceDetector = null;
      prevLuma = null;
      baselineLuma = null;
      warmupFrames = 0;
      consecutiveAway = 0;
      active = false;
      emitSignal(null);
      emitStatus('stopped', reason || 'user-stopped');
    }

    async function sampleOnce() {
      if (!active || !videoEl) return;
      if (doc && doc.hidden) {
        cleanupResources('page-hidden');
        return;
      }
      if (videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) {
        emitSignal({ available: false, likelyAway: false, reason: 'video-not-ready', statusLabel: 'Starting camera...' });
        return;
      }

      try {
        // Tier 1: Native browser FaceDetector API (bounding box only; zero landmarks/identity)
        if (faceDetector && typeof faceDetector.detect === 'function') {
          const faces = await faceDetector.detect(videoEl);
          if (!active) return;
          const vw = videoEl.videoWidth || 1;
          const vh = videoEl.videoHeight || 1;

          if (Array.isArray(faces) && faces.length > 0) {
            const box = faces[0].boundingBox || {};
            const normBox = {
              x: Math.max(0, Math.min(1, (box.x || 0) / vw)),
              y: Math.max(0, Math.min(1, (box.y || 0) / vh)),
              width: Math.max(0, Math.min(1, (box.width || 0) / vw)),
              height: Math.max(0, Math.min(1, (box.height || 0) / vh))
            };
            const centerX = normBox.x + normBox.width / 2;
            const centerY = normBox.y + normBox.height / 2;
            const offCenter = centerX < 0.14 || centerX > 0.86 || centerY < 0.10 || centerY > 0.92;

            if (offCenter) {
              consecutiveAway++;
              emitSignal({
                available: true,
                likelyAway: consecutiveAway >= CONSECUTIVE_AWAY_THRESHOLD,
                source: 'face-detector',
                faceBox: normBox,
                statusLabel: 'Looking off-center',
                awayStreak: consecutiveAway
              });
            } else {
              consecutiveAway = 0;
              emitSignal({
                available: true,
                likelyAway: false,
                source: 'face-detector',
                faceBox: normBox,
                statusLabel: 'Face tracked',
                awayStreak: 0
              });
            }
          } else {
            consecutiveAway++;
            emitSignal({
              available: true,
              likelyAway: consecutiveAway >= CONSECUTIVE_AWAY_THRESHOLD,
              source: 'face-detector',
              faceBox: null,
              statusLabel: consecutiveAway >= CONSECUTIVE_AWAY_THRESHOLD ? 'No face detected' : 'Checking frame...',
              awayStreak: consecutiveAway
            });
          }
          return;
        }

        // Tier 2: Zero-dependency local presence estimator (lighting + skin ratio + motion + baseline)
        if (ctx2d && canvasEl) {
          ctx2d.drawImage(videoEl, 0, 0, CANVAS_W, CANVAS_H);
          const img = ctx2d.getImageData(0, 0, CANVAS_W, CANVAS_H);
          ctx2d.clearRect(0, 0, CANVAS_W, CANVAS_H);

          const result = analyzePresenceFrame(img.data, CANVAS_W, CANVAS_H, prevLuma, baselineLuma);
          prevLuma = result.lumaFrame;

          if (!result.available) {
            consecutiveAway = 0;
            emitSignal({
              available: false,
              likelyAway: false,
              source: 'smart-presence',
              faceBox: null,
              statusLabel: result.statusLabel,
              awayStreak: 0
            });
            return;
          }

          // Capture seated baseline after the first couple of clear frames
          if (!baselineLuma && result.lumaFrame) {
            warmupFrames++;
            if (warmupFrames >= 2) {
              baselineLuma = new Float32Array(result.lumaFrame);
            }
            emitSignal({
              available: true,
              likelyAway: false,
              source: 'smart-presence',
              faceBox: null,
              calibrating: true,
              motion: result.motion,
              skinRatio: result.skinRatio,
              statusLabel: 'Calibrating...',
              awayStreak: 0
            });
            return;
          }

          if (result.faceLikelyPresent) {
            consecutiveAway = 0;
            emitSignal({
              available: true,
              likelyAway: false,
              source: 'smart-presence',
              faceBox: null,
              motion: result.motion,
              skinRatio: result.skinRatio,
              baselineDiff: result.baselineDiff,
              statusLabel: result.statusLabel,
              awayStreak: 0
            });
          } else {
            consecutiveAway++;
            emitSignal({
              available: true,
              likelyAway: consecutiveAway >= CONSECUTIVE_AWAY_THRESHOLD,
              source: 'smart-presence',
              faceBox: null,
              motion: result.motion,
              skinRatio: result.skinRatio,
              baselineDiff: result.baselineDiff,
              statusLabel: consecutiveAway >= CONSECUTIVE_AWAY_THRESHOLD ? result.statusLabel : 'Checking frame...',
              awayStreak: consecutiveAway
            });
          }
        }
      } catch (err) {
        consecutiveAway = 0;
        emitSignal({ available: false, likelyAway: false, reason: 'sample-error', statusLabel: 'Frame check paused' });
      }
    }

    async function start(callbacks) {
      if (callbacks) {
        if (typeof callbacks.onSignal === 'function') onSignalCb = callbacks.onSignal;
        if (typeof callbacks.onStatus === 'function') onStatusCb = callbacks.onStatus;
      }
      if (active) return { ok: true, alreadyActive: true, detectorKind };

      lastError = null;
      const support = isSupported();
      if (!support.supported) {
        lastError = !support.secure ? 'insecure-context' : 'unsupported-browser';
        emitStatus('fallback', lastError);
        return { ok: false, reason: lastError };
      }

      if (doc && doc.hidden) {
        lastError = 'page-hidden';
        emitStatus('stopped', lastError);
        return { ok: false, reason: lastError };
      }

      try {
        stream = await nav.mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 320 },
            height: { ideal: 240 },
            frameRate: { ideal: 15, max: 20 }
          },
          audio: false
        });
      } catch (err) {
        const name = (err && err.name) || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          lastError = 'permission-denied';
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          lastError = 'camera-not-found';
        } else if (name === 'NotReadableError' || name === 'TrackStartError') {
          lastError = 'camera-in-use';
        } else {
          lastError = 'camera-error';
        }
        cleanupResources(lastError);
        return { ok: false, reason: lastError };
      }

      const tracks = typeof stream.getTracks === 'function' ? stream.getTracks() : [];
      tracks.forEach((track) => {
        track.onended = () => {
          if (active) {
            lastError = 'track-ended';
            cleanupResources('track-ended');
          }
        };
      });

      // Prefer attaching to the visible local preview <video id="cameraPreviewVideo"> if present
      const previewVideo = (doc && typeof doc.getElementById === 'function')
        ? doc.getElementById('cameraPreviewVideo')
        : null;

      if (previewVideo) {
        videoEl = previewVideo;
        ownedVideo = false;
        videoEl.muted = true;
        videoEl.playsInline = true;
        videoEl.srcObject = stream;
        try { await videoEl.play(); } catch (e) { /* allow headless/mock environments */ }
      } else if (doc && typeof doc.createElement === 'function') {
        videoEl = doc.createElement('video');
        ownedVideo = true;
        videoEl.muted = true;
        videoEl.playsInline = true;
        videoEl.srcObject = stream;
        try { await videoEl.play(); } catch (e) { /* allow headless/mock environments */ }
      }

      if (doc && typeof doc.createElement === 'function') {
        canvasEl = doc.createElement('canvas');
        canvasEl.width = CANVAS_W;
        canvasEl.height = CANVAS_H;
        try {
          ctx2d = canvasEl.getContext('2d', { willReadFrequently: true });
        } catch (e) {
          ctx2d = null;
        }
      }

      detectorKind = 'smart-presence';
      if (win && typeof win.FaceDetector === 'function') {
        try {
          faceDetector = new win.FaceDetector({ fastMode: true, maxDetectedFaces: 2 });
          detectorKind = 'native-face-detector';
        } catch (e) {
          faceDetector = null;
        }
      }

      active = true;
      prevLuma = null;
      baselineLuma = null;
      warmupFrames = 0;
      consecutiveAway = 0;
      emitStatus('active', 'started');

      sampleTimer = setInterval(sampleOnce, SAMPLE_INTERVAL_MS);
      sampleOnce();
      return { ok: true, detectorKind };
    }

    function stop(reason) {
      cleanupResources(reason || 'user-stopped');
    }

    function getState() {
      return {
        active,
        detectorKind,
        lastError,
        lastSignal: lastSignal ? { ...lastSignal } : null,
        ownedVideo
      };
    }

    return {
      isSupported,
      start,
      stop,
      recalibrate,
      sampleOnce,
      getState
    };
  }

  const defaultProvider = typeof window !== 'undefined' ? createCameraProvider() : null;

  if (typeof window !== 'undefined' && defaultProvider) {
    window.addEventListener('pagehide', () => {
      if (defaultProvider.getState().active) defaultProvider.stop('pagehide');
    });
    window.addEventListener('beforeunload', () => {
      if (defaultProvider.getState().active) defaultProvider.stop('beforeunload');
    });
  }

  return {
    SAMPLE_INTERVAL_MS,
    CONSECUTIVE_AWAY_THRESHOLD,
    analyzeLumaFrame,
    analyzePresenceFrame,
    createCameraProvider,
    isSupported: () => (defaultProvider ? defaultProvider.isSupported() : { supported: false, secure: false, hasMedia: false }),
    start: (cb) => (defaultProvider ? defaultProvider.start(cb) : Promise.resolve({ ok: false, reason: 'no-browser' })),
    stop: (reason) => { if (defaultProvider) defaultProvider.stop(reason); },
    recalibrate: () => { if (defaultProvider) defaultProvider.recalibrate(); },
    getState: () => (defaultProvider ? defaultProvider.getState() : { active: false, detectorKind: 'none', lastError: null, lastSignal: null })
  };
});
