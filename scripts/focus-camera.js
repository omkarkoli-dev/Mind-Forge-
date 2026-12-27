/**
 * MINDFORGE V3 - Mode B: Optional On-Device Camera-Assisted Signal Provider (Phase 3)
 *
 * Strict privacy & safety guarantees:
 * - Off by default. NEVER requests camera permission automatically.
 * - Requests video-only stream (audio: false) ONLY when start() is explicitly invoked.
 * - Processes frames strictly locally in memory (downscaled 64x48 canvas or native FaceDetector).
 * - NEVER records, saves, streams, or uploads video frames, screenshots, or facial landmarks.
 * - NEVER performs face recognition, identity matching, emotion inference, or age estimation.
 * - NEVER uses eye-to-ear distance as a distraction detector.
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

  const SAMPLE_INTERVAL_MS = 1500;       // Conservative low-rate sampling to protect battery/CPU
  const CONSECUTIVE_AWAY_THRESHOLD = 4;  // ~6s of sustained coarse absence before signaling likelyAway
  const CANVAS_W = 64;
  const CANVAS_H = 48;

  /**
   * Pure helper: evaluate coarse brightness & center-zone contrast from RGBA pixel data.
   * Returns { available, faceLikelyPresent, lightingOk } without storing or transmitting pixels.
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
    // Too dark (covered camera / dark room) or completely washed out -> mark unavailable (never claim distraction)
    if (meanLuma < 14 || meanLuma > 246) {
      return { available: false, faceLikelyPresent: false, lightingOk: false };
    }

    const cMean = centerCount ? centerLuma / centerCount : meanLuma;
    const eMean = edgeCount ? edgeLuma / edgeCount : meanLuma;
    const cVariance = centerCount ? Math.max(0, (centerSq / centerCount) - (cMean * cMean)) : 0;
    const cStd = Math.sqrt(cVariance);

    // Coarse foreground presence heuristic: center region has real visual detail or contrast vs edges
    const hasCenterStructure = cStd >= 10 || Math.abs(cMean - eMean) >= 8;
    return {
      available: true,
      faceLikelyPresent: hasCenterStructure,
      lightingOk: true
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
    let canvasEl = null;
    let ctx2d = null;
    let faceDetector = null;
    let detectorKind = 'luma-presence';
    let sampleTimer = null;
    let consecutiveAway = 0;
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
      }
      if (ctx2d && canvasEl) {
        try { ctx2d.clearRect(0, 0, canvasEl.width, canvasEl.height); } catch (e) { /* ignore */ }
      }
      canvasEl = null;
      ctx2d = null;
      faceDetector = null;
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
        emitSignal({ available: false, likelyAway: false, reason: 'video-not-ready' });
        return;
      }

      try {
        // Tier 1: Native browser FaceDetector API (bounding box only; zero landmarks/identity)
        if (faceDetector && typeof faceDetector.detect === 'function') {
          const faces = await faceDetector.detect(videoEl);
          if (!active) return;
          if (Array.isArray(faces) && faces.length > 0) {
            // Check coarse presence (any face in frame -> present; never identify who)
            consecutiveAway = 0;
            emitSignal({ available: true, likelyAway: false, source: 'face-detector' });
          } else {
            consecutiveAway++;
            emitSignal({
              available: true,
              likelyAway: consecutiveAway >= CONSECUTIVE_AWAY_THRESHOLD,
              source: 'face-detector'
            });
          }
          return;
        }

        // Tier 2: Zero-dependency local downscaled luma presence estimator
        if (ctx2d && canvasEl) {
          ctx2d.drawImage(videoEl, 0, 0, CANVAS_W, CANVAS_H);
          const img = ctx2d.getImageData(0, 0, CANVAS_W, CANVAS_H);
          // Immediately clear canvas after reading pixels into local array
          ctx2d.clearRect(0, 0, CANVAS_W, CANVAS_H);
          const result = analyzeLumaFrame(img.data, CANVAS_W, CANVAS_H);
          if (!result.available) {
            consecutiveAway = 0;
            emitSignal({ available: false, likelyAway: false, source: 'luma-presence' });
            return;
          }
          if (result.faceLikelyPresent) {
            consecutiveAway = 0;
            emitSignal({ available: true, likelyAway: false, source: 'luma-presence' });
          } else {
            consecutiveAway++;
            emitSignal({
              available: true,
              likelyAway: consecutiveAway >= CONSECUTIVE_AWAY_THRESHOLD,
              source: 'luma-presence'
            });
          }
        }
      } catch (err) {
        // Never crash or falsely flag distraction on transient frame read error
        consecutiveAway = 0;
        emitSignal({ available: false, likelyAway: false, reason: 'sample-error' });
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
            frameRate: { ideal: 10, max: 15 }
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

      // Guard against mid-session OS/browser permission revocation
      const tracks = typeof stream.getTracks === 'function' ? stream.getTracks() : [];
      tracks.forEach((track) => {
        track.onended = () => {
          if (active) {
            lastError = 'track-ended';
            cleanupResources('track-ended');
          }
        };
      });

      // Set up hidden in-memory video + tiny canvas (never attached to visible DOM, never recorded)
      if (doc && typeof doc.createElement === 'function') {
        videoEl = doc.createElement('video');
        videoEl.muted = true;
        videoEl.playsInline = true;
        videoEl.srcObject = stream;
        try { await videoEl.play(); } catch (e) { /* allow headless/mock environments */ }

        canvasEl = doc.createElement('canvas');
        canvasEl.width = CANVAS_W;
        canvasEl.height = CANVAS_H;
        try {
          ctx2d = canvasEl.getContext('2d', { willReadFrequently: true });
        } catch (e) {
          ctx2d = null;
        }
      }

      // Use native FaceDetector if available in this browser
      detectorKind = 'luma-presence';
      if (win && typeof win.FaceDetector === 'function') {
        try {
          faceDetector = new win.FaceDetector({ fastMode: true, maxDetectedFaces: 2 });
          detectorKind = 'native-face-detector';
        } catch (e) {
          faceDetector = null;
        }
      }

      active = true;
      consecutiveAway = 0;
      emitStatus('active', 'started');

      sampleTimer = setInterval(sampleOnce, SAMPLE_INTERVAL_MS);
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
        lastSignal: lastSignal ? { ...lastSignal } : null
      };
    }

    return {
      isSupported,
      start,
      stop,
      sampleOnce,
      getState
    };
  }

  // Default singleton for browser runtime
  const defaultProvider = typeof window !== 'undefined' ? createCameraProvider() : null;

  // Always release camera tracks on pagehide / unload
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
    createCameraProvider,
    isSupported: () => (defaultProvider ? defaultProvider.isSupported() : { supported: false, secure: false, hasMedia: false }),
    start: (cb) => (defaultProvider ? defaultProvider.start(cb) : Promise.resolve({ ok: false, reason: 'no-browser' })),
    stop: (reason) => { if (defaultProvider) defaultProvider.stop(reason); },
    getState: () => (defaultProvider ? defaultProvider.getState() : { active: false, detectorKind: 'none', lastError: null, lastSignal: null })
  };
});
