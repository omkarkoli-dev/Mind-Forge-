/**
 * MINDFORGE V3 - Mode B: On-Device ML Face Landmarker & Head-Pose Tracker
 *
 * Primary engine (Tier 1, lazy-loaded ONLY on explicit user opt-in):
 *   - Google MediaPipe Tasks Vision FaceLandmarker (478 3D face landmarks + head pose matrix)
 *   - Runs 100% locally in WebAssembly / WebGL inside the browser.
 *   - Detects: no face visible (e.g., looking straight down at phone / left seat),
 *              head pitch (looking down/up > 20°), and head yaw (looking left/right > 24°).
 *
 * Fallbacks (offline or if CDN/WASM unavailable):
 *   - Tier 2: Native browser FaceDetector API (if available).
 *   - Tier 3: Wall-compensated smart-presence tracker (discounts beige/warm wall pixels,
 *             does NOT treat dark hair/top-of-head alone as "focused").
 *
 * Strict privacy & safety guarantees:
 * - Off by default. NEVER requests camera permission automatically.
 * - Requests video-only stream (audio: false) ONLY when start() is explicitly invoked.
 * - NEVER records, saves, streams, or uploads video frames, screenshots, or facial landmarks.
 * - Zero network upload calls; model weights are downloaded locally only (read-only GET).
 * - Stops all MediaStreamTracks and releases all resources on stop, mode change,
 *   page hide, track revocation, unload, or any error.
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

  const SAMPLE_INTERVAL_MS = 250;        // 4 fps responsive ML tracking dots & immediate pose response
  const CONSECUTIVE_AWAY_THRESHOLD = 4;  // ~1s debounce before starting the distraction timer
  const CONSECUTIVE_FOCUSED_THRESHOLD = 2; // ~0.5s crisp recovery back to Focused
  const CALIBRATION_FRAMES = 6;          // ~1.5s multi-frame neutral posture average
  const CANVAS_W = 64;
  const CANVAS_H = 48;

  const MEDIAPIPE_BUNDLE_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
  const MEDIAPIPE_WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
  const MEDIAPIPE_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
  const MEDIAPIPE_OBJECT_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite';

  // Head-pose & eye-gaze deviation thresholds (relative to calibrated neutral laptop posture)
  const MAX_YAW_DEG = 24;
  const MAX_PITCH_DEG = 20;
  const MAX_GAZE_DOWN_DELTA = 0.42;
  const MAX_GAZE_SIDE = 0.58;
  const BLINK_IGNORE_THRESHOLD = 0.55;

  // Sleep / drowsiness thresholds (tuned to ignore normal 150-350ms blinks)
  const EAR_CLOSED_THRESHOLD = 0.21;
  const MAR_YAWN_THRESHOLD = 0.55;
  const JAW_OPEN_YAWN_THRESHOLD = 0.58;
  const EYES_CLOSED_FRAMES = 6;          // 6 x 250ms = 1.5s sustained eye closure
  const YAWN_FRAMES = 4;                 // 4 x 250ms = 1.0s sustained yawn
  const PERCLOS_WINDOW_FRAMES = 80;      // Rolling 20s window (80 x 250ms)
  const PERCLOS_SLEEPY_THRESHOLD = 0.35; // Eyes closed >= 35% of the last 20s
  const PERCLOS_MIN_SAMPLES = 16;        // Wait at least 4s before evaluating PERCLOS

  // Mobile / phone distraction thresholds
  const PHONE_SCORE_THRESHOLD = 0.40;
  const PHONE_CHECK_EVERY = 4;           // Check every 4th face frame (~1s) to stay battery-friendly
  const PHONE_CONSECUTIVE_AWAY = 2;      // 2 checks (~2s) of visible phone -> distracted

  // Compact subset of MediaPipe's 478 landmarks for crisp, low-clutter face tracking dots
  const MESH_KEY_INDICES = Object.freeze([
    { idx: 10, kind: 'crown' },
    { idx: 33, kind: 'eye' }, { idx: 133, kind: 'eye' }, { idx: 159, kind: 'eye' }, { idx: 145, kind: 'eye' },
    { idx: 263, kind: 'eye' }, { idx: 362, kind: 'eye' }, { idx: 386, kind: 'eye' }, { idx: 374, kind: 'eye' },
    { idx: 468, kind: 'iris' }, { idx: 473, kind: 'iris' },
    { idx: 70, kind: 'brow' }, { idx: 105, kind: 'brow' }, { idx: 300, kind: 'brow' }, { idx: 334, kind: 'brow' },
    { idx: 1, kind: 'nose' }, { idx: 6, kind: 'nose' }, { idx: 4, kind: 'nose' },
    { idx: 61, kind: 'mouth' }, { idx: 291, kind: 'mouth' }, { idx: 13, kind: 'mouth' }, { idx: 14, kind: 'mouth' },
    { idx: 234, kind: 'jaw' }, { idx: 454, kind: 'jaw' },
    { idx: 172, kind: 'jaw' }, { idx: 397, kind: 'jaw' },
    { idx: 152, kind: 'chin' }
  ]);

  /**
   * Pure helper: decompose MediaPipe's 4x4 column-major facialTransformationMatrix into Euler degrees.
   * Returns { yawDeg, pitchDeg, rollDeg }. Neutral facing straight at camera ≈ { 0, 0, 0 }.
   */
  function extractHeadPoseFromMatrix(matrixData) {
    if (!matrixData || matrixData.length < 16) return null;
    const m = matrixData;
    // Column-major 3x3 upper-left rotation submatrix
    const r00 = m[0];
    const r10 = m[1];
    const r20 = m[2];
    const r21 = m[6];
    const r22 = m[10];

    const sy = Math.max(-1, Math.min(1, -r20));
    const yawDeg = (Math.asin(sy) * 180) / Math.PI;
    const pitchDeg = (Math.atan2(r21, r22) * 180) / Math.PI;
    const rollDeg = (Math.atan2(r10, r00) * 180) / Math.PI;

    if (!Number.isFinite(yawDeg) || !Number.isFinite(pitchDeg) || !Number.isFinite(rollDeg)) return null;
    return {
      yawDeg: Math.round(yawDeg),
      pitchDeg: Math.round(pitchDeg),
      rollDeg: Math.round(rollDeg)
    };
  }

  /**
   * Pure helper: estimate coarse head pose (yaw/pitch degrees) from MediaPipe landmarks
   * when no transformation matrix is available.
   */
  function estimateHeadPoseFromLandmarks(lm) {
    if (!Array.isArray(lm) || lm.length < 455) return null;
    const nose = lm[1];
    const leftEye = lm[33];
    const rightEye = lm[263];
    const top = lm[10];
    const chin = lm[152];
    const leftCheek = lm[234];
    const rightCheek = lm[454];
    if (!nose || !leftEye || !rightEye || !top || !chin || !leftCheek || !rightCheek) return null;

    const faceW = Math.max(0.04, Math.hypot(rightCheek.x - leftCheek.x, rightCheek.y - leftCheek.y));
    const faceH = Math.max(0.04, Math.hypot(chin.x - top.x, chin.y - top.y));
    const midCheekX = (leftCheek.x + rightCheek.x) / 2;
    const eyeY = (leftEye.y + rightEye.y) / 2;

    const yawRatio = (nose.x - midCheekX) / faceW;
    const eyeToNose = (nose.y - eyeY) / faceH;
    const noseToChin = Math.max(0.04, (chin.y - nose.y) / faceH);
    const pitchRatio = eyeToNose / noseToChin;

    // Neutral facing camera: yawRatio ≈ 0, pitchRatio ≈ 0.85
    const yawDeg = Math.round(yawRatio * 145);
    const pitchDeg = Math.round((pitchRatio - 0.85) * 62);
    return { yawDeg, pitchDeg, rollDeg: 0 };
  }

  /**
   * Pure helper: extract true eye-gaze metrics from MediaPipe FaceLandmarker blendshapes.
   * Ignores eye-down spikes during natural blinking.
   */
  function extractEyeGazeMetrics(blendshapesList) {
    const categories = Array.isArray(blendshapesList) && blendshapesList[0] && Array.isArray(blendshapesList[0].categories)
      ? blendshapesList[0].categories
      : null;
    if (!categories) return null;

    const map = {};
    for (let i = 0; i < categories.length; i++) {
      const c = categories[i];
      if (c && c.categoryName && Number.isFinite(c.score)) {
        map[c.categoryName] = c.score;
      }
    }

    const blink = ((map.eyeBlinkLeft || 0) + (map.eyeBlinkRight || 0)) / 2;
    const jawOpen = map.jawOpen || 0;
    const gazeDown = ((map.eyeLookDownLeft || 0) + (map.eyeLookDownRight || 0)) / 2;
    const gazeUp = ((map.eyeLookUpLeft || 0) + (map.eyeLookUpRight || 0)) / 2;
    const gazeRight = ((map.eyeLookOutRight || 0) + (map.eyeLookInLeft || 0)) / 2;
    const gazeLeft = ((map.eyeLookOutLeft || 0) + (map.eyeLookInRight || 0)) / 2;
    const gazeSide = Math.max(gazeLeft, gazeRight);

    return {
      blink: Number(blink.toFixed(3)),
      jawOpen: Number(jawOpen.toFixed(3)),
      gazeDown: Number(gazeDown.toFixed(3)),
      gazeUp: Number(gazeUp.toFixed(3)),
      gazeSide: Number(gazeSide.toFixed(3)),
      isBlinking: blink >= BLINK_IGNORE_THRESHOLD
    };
  }

  /**
   * Pure helper: Eye Aspect Ratio (EAR) from MediaPipe 478 landmarks (geometric fallback for sleep check).
   */
  function computeEyeAspectRatio(lm) {
    if (!Array.isArray(lm) || lm.length < 388) return null;
    const dist = (a, b) => (a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0);
    const earOne = (p1, p2, p3, p4, p5, p6) => {
      const horiz = dist(lm[p1], lm[p4]);
      if (horiz < 0.005) return null;
      return (dist(lm[p2], lm[p6]) + dist(lm[p3], lm[p5])) / (2 * horiz);
    };
    const left = earOne(33, 160, 158, 133, 153, 144);
    const right = earOne(263, 387, 385, 362, 380, 373);
    if (left === null && right === null) return null;
    const val = (left !== null && right !== null) ? (left + right) / 2 : (left !== null ? left : right);
    return Number(val.toFixed(3));
  }

  /**
   * Pure helper: Mouth Aspect Ratio (MAR) for yawn detection.
   */
  function computeMouthAspectRatio(lm) {
    if (!Array.isArray(lm) || lm.length < 292) return null;
    const top = lm[13], bot = lm[14], left = lm[61], right = lm[291];
    if (!top || !bot || !left || !right) return null;
    const w = Math.hypot(right.x - left.x, right.y - left.y);
    if (w < 0.01) return null;
    return Number((Math.hypot(bot.x - top.x, bot.y - top.y) / w).toFixed(3));
  }

  /**
   * Pure helper: classify sleep/drowsiness conservatively (ignores normal blinks).
   */
  function evaluateDrowsiness(input) {
    const d = input || {};
    const closedStreak = Number(d.closedStreak) || 0;
    const yawnStreak = Number(d.yawnStreak) || 0;
    const perclos = Number(d.perclos) || 0;
    const perclosSamples = Number(d.perclosSamples) || 0;
    const isHeadDown = Boolean(d.isHeadDown);
    const eyesClosedNow = Boolean(d.eyesClosedNow);

    if (isHeadDown && closedStreak >= 3) {
      return { drowsy: true, reason: 'Nodding off — quick break?', kind: 'nod' };
    }
    if (closedStreak >= EYES_CLOSED_FRAMES) {
      return { drowsy: true, reason: 'Eyes closed — sleepy?', kind: 'eyes-closed' };
    }
    if (yawnStreak >= YAWN_FRAMES) {
      return { drowsy: true, reason: 'Yawning — stretch break?', kind: 'yawn' };
    }
    if (perclosSamples >= PERCLOS_MIN_SAMPLES && perclos >= PERCLOS_SLEEPY_THRESHOLD && eyesClosedNow) {
      return { drowsy: true, reason: 'Feeling sleepy — break?', kind: 'perclos' };
    }
    if (perclosSamples >= PERCLOS_MIN_SAMPLES && perclos >= PERCLOS_SLEEPY_THRESHOLD + 0.07) {
      return { drowsy: true, reason: 'Feeling sleepy — break?', kind: 'perclos' };
    }
    return { drowsy: false, reason: '', kind: 'alert' };
  }

  /**
   * Pure helper: parse MediaPipe ObjectDetector output for 'cell phone' boxes (normalized 0..1).
   */
  function evaluatePhoneDetections(detections, videoW, videoH) {
    if (!Array.isArray(detections) || !videoW || !videoH) {
      return { phoneDetected: false, confidence: 0, box: null };
    }
    let best = null;
    for (let i = 0; i < detections.length; i++) {
      const det = detections[i];
      if (!det || !Array.isArray(det.categories) || !det.boundingBox) continue;
      for (let j = 0; j < det.categories.length; j++) {
        const cat = det.categories[j];
        const name = String((cat && cat.categoryName) || '').toLowerCase();
        const score = Number(cat && cat.score) || 0;
        if ((name === 'cell phone' || name === 'mobile phone' || name === 'phone') && score >= PHONE_SCORE_THRESHOLD) {
          if (!best || score > best.score) {
            const bb = det.boundingBox;
            best = {
              score,
              box: {
                x: Math.max(0, Math.min(1, (bb.originX || 0) / videoW)),
                y: Math.max(0, Math.min(1, (bb.originY || 0) / videoH)),
                width: Math.max(0, Math.min(1, (bb.width || 0) / videoW)),
                height: Math.max(0, Math.min(1, (bb.height || 0) / videoH))
              }
            };
          }
        }
      }
    }
    if (!best) return { phoneDetected: false, confidence: 0, box: null };
    return {
      phoneDetected: true,
      confidence: Math.round(best.score * 100),
      box: best.box
    };
  }

  /**
   * Pure helper: evaluate a MediaPipe FaceLandmarker result into a conservative focus signal
   * fusing face presence, 3D head pose, and eye-gaze blendshapes.
   */
  function evaluateMediaPipeResult(landmarksList, matrixList, neutralPose, blendshapesList) {
    if (!Array.isArray(landmarksList) || landmarksList.length === 0 || !Array.isArray(landmarksList[0])) {
      return {
        faceDetected: false,
        lookingAway: true,
        pose: null,
        gaze: null,
        faceBox: null,
        trackPoints: [],
        reason: 'No face visible'
      };
    }

    const lm = landmarksList[0];
    let minX = 1, minY = 1, maxX = 0, maxY = 0;
    for (let i = 0; i < lm.length; i++) {
      const pt = lm[i];
      if (!pt) continue;
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }

    const faceBox = {
      x: Math.max(0, minX),
      y: Math.max(0, minY),
      width: Math.max(0, Math.min(1, maxX) - Math.max(0, minX)),
      height: Math.max(0, Math.min(1, maxY) - Math.max(0, minY))
    };

    const trackPoints = [];
    for (let i = 0; i < MESH_KEY_INDICES.length; i++) {
      const spec = MESH_KEY_INDICES[i];
      const pt = lm[spec.idx];
      if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
        trackPoints.push({
          x: Math.max(0.01, Math.min(0.99, pt.x)),
          y: Math.max(0.01, Math.min(0.99, pt.y)),
          kind: spec.kind
        });
      }
    }

    const rawMat = Array.isArray(matrixList) && matrixList[0] && matrixList[0].data
      ? matrixList[0].data
      : null;
    const pose = extractHeadPoseFromMatrix(rawMat) || estimateHeadPoseFromLandmarks(lm);
    const gaze = extractEyeGazeMetrics(blendshapesList);
    const ear = computeEyeAspectRatio(lm);
    const mar = computeMouthAspectRatio(lm);
    const eyesClosedNow = Boolean(
      (gaze && gaze.blink >= BLINK_IGNORE_THRESHOLD) ||
      (ear !== null && ear < EAR_CLOSED_THRESHOLD)
    );
    const yawningNow = Boolean(
      (gaze && gaze.jawOpen >= JAW_OPEN_YAWN_THRESHOLD) ||
      (mar !== null && mar >= MAR_YAWN_THRESHOLD)
    );

    const nYaw = (neutralPose && Number.isFinite(neutralPose.yawDeg)) ? neutralPose.yawDeg : 0;
    const nPitch = (neutralPose && Number.isFinite(neutralPose.pitchDeg)) ? neutralPose.pitchDeg : 0;
    const nGazeDown = (neutralPose && Number.isFinite(neutralPose.gazeDown)) ? neutralPose.gazeDown : 0.15;

    const offFrame = (faceBox.x + faceBox.width / 2) < 0.10 ||
      (faceBox.x + faceBox.width / 2) > 0.90 ||
      (faceBox.y + faceBox.height / 2) < 0.08 ||
      (faceBox.y + faceBox.height / 2) > 0.92;

    if (offFrame) {
      return { faceDetected: true, lookingAway: true, pose, gaze, ear, mar, eyesClosedNow, yawningNow, faceBox, trackPoints, reason: 'Head off-center', category: 'gaze' };
    }

    if (pose) {
      const dYaw = pose.yawDeg - nYaw;
      const dPitch = pose.pitchDeg - nPitch;
      if (Math.abs(dYaw) > MAX_YAW_DEG) {
        return {
          faceDetected: true,
          lookingAway: true,
          pose,
          gaze,
          ear,
          mar,
          eyesClosedNow,
          yawningNow,
          faceBox,
          trackPoints,
          reason: `Looking side (${Math.abs(Math.round(dYaw))}°)`,
          category: 'gaze'
        };
      }
      if (Math.abs(dPitch) > MAX_PITCH_DEG) {
        return {
          faceDetected: true,
          lookingAway: true,
          pose,
          gaze,
          ear,
          mar,
          eyesClosedNow,
          yawningNow,
          faceBox,
          trackPoints,
          reason: `Head tilted away (${Math.abs(Math.round(dPitch))}°)`,
          category: 'gaze'
        };
      }
    }

    // True eye-gaze check (only when eyes are open — ignores natural blinks)
    if (gaze && !gaze.isBlinking) {
      const dGazeDown = gaze.gazeDown - nGazeDown;
      if (dGazeDown > MAX_GAZE_DOWN_DELTA) {
        return {
          faceDetected: true,
          lookingAway: true,
          pose,
          gaze,
          ear,
          mar,
          eyesClosedNow,
          yawningNow,
          faceBox,
          trackPoints,
          reason: 'Eyes looking down',
          category: 'gaze'
        };
      }
      if (gaze.gazeSide > MAX_GAZE_SIDE) {
        return {
          faceDetected: true,
          lookingAway: true,
          pose,
          gaze,
          ear,
          mar,
          eyesClosedNow,
          yawningNow,
          faceBox,
          trackPoints,
          reason: 'Eyes looking aside',
          category: 'gaze'
        };
      }
    }

    return {
      faceDetected: true,
      lookingAway: false,
      pose,
      gaze,
      ear,
      mar,
      eyesClosedNow,
      yawningNow,
      faceBox,
      trackPoints,
      reason: `Focused · ${trackPoints.length} dots`,
      category: 'focused'
    };
  }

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
   * Upgraded offline fallback analyzer (Tier 3).
   * Discounts warm beige walls by comparing center skin ratio vs background edge skin ratio,
   * and does NOT treat top-of-head dark hair or slight wobble alone as "face present".
   */
  function analyzePresenceFrame(rgbaData, width, height, prevLuma, baselineLuma) {
    if (!rgbaData || rgbaData.length < width * height * 4) {
      return { available: false, faceLikelyPresent: false, lightingOk: false, lumaFrame: null, motion: 0, skinRatio: 0, baselineDiff: 0, faceBox: null, trackPoints: [], statusLabel: 'Camera unavailable' };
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
    let edgeSkinCount = 0;
    let skinSumX = 0;
    let skinSumY = 0;
    let skinSumX2 = 0;
    let skinSumY2 = 0;
    let motionSum = 0;
    let baselineDiffSum = 0;

    const cx = width * 0.5;
    const cy = height * 0.48;
    const rx = width * 0.36;
    const ry = height * 0.44;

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

        const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
        const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
        const isSkinHue = luma > 30 && cb >= 75 && cb <= 130 && cr >= 131 && cr <= 178;

        const dx = (x - cx) / rx;
        const dy = (y - cy) / ry;
        const inOval = (dx * dx + dy * dy) <= 1;

        if (inOval) {
          centerLuma += luma;
          centerSq += luma * luma;
          centerCount++;
          if (isSkinHue) {
            skinCount++;
            skinSumX += x;
            skinSumY += y;
            skinSumX2 += x * x;
            skinSumY2 += y * y;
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
          if (isSkinHue) edgeSkinCount++;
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
        faceBox: null,
        trackPoints: [],
        statusLabel: meanLuma < 14 ? 'Too dark / covered' : 'Too bright'
      };
    }

    const cMean = centerCount ? centerLuma / centerCount : meanLuma;
    const eMean = edgeCount ? edgeLuma / edgeCount : meanLuma;
    const cVariance = centerCount ? Math.max(0, (centerSq / centerCount) - (cMean * cMean)) : 0;
    const cStd = Math.sqrt(cVariance);

    const skinRatio = centerCount ? skinCount / centerCount : 0;
    const edgeSkinRatio = edgeCount ? edgeSkinCount / edgeCount : 0;
    const skinContrast = skinRatio - edgeSkinRatio;
    const motion = (prevLuma && centerCount) ? motionSum / centerCount : 0;
    const baselineDiff = (baselineLuma && centerCount) ? baselineDiffSum / centerCount : 0;

    let faceBox = null;
    let trackPoints = [];
    // Require skin pixels in center to exceed background beige wall bias
    const looksLikeFace = skinCount >= 22 && skinRatio >= 0.08 && (edgeSkinRatio < 0.25 || skinContrast >= 0.03);
    if (looksLikeFace) {
      const meanX = skinSumX / skinCount;
      const meanY = skinSumY / skinCount;
      const stdX = Math.sqrt(Math.max(1, (skinSumX2 / skinCount) - (meanX * meanX)));
      const stdY = Math.sqrt(Math.max(1, (skinSumY2 / skinCount) - (meanY * meanY)));

      const ncx = Math.max(0.14, Math.min(0.86, meanX / width));
      const ncy = Math.max(0.14, Math.min(0.86, meanY / height));
      const halfW = Math.max(0.10, Math.min(0.24, (stdX * 2.05) / width));
      const halfH = Math.max(0.14, Math.min(0.32, (stdY * 2.15) / height));

      faceBox = {
        x: Math.max(0, ncx - halfW),
        y: Math.max(0, ncy - halfH),
        width: Math.min(1, halfW * 2),
        height: Math.min(1, halfH * 2)
      };

      const clamp = (v) => Math.max(0.03, Math.min(0.97, v));
      trackPoints = [
        { x: clamp(ncx), y: clamp(ncy - halfH * 0.72), kind: 'crown' },
        { x: clamp(ncx - halfW * 0.38), y: clamp(ncy - halfH * 0.20), kind: 'eye' },
        { x: clamp(ncx + halfW * 0.38), y: clamp(ncy - halfH * 0.20), kind: 'eye' },
        { x: clamp(ncx), y: clamp(ncy + halfH * 0.06), kind: 'nose' },
        { x: clamp(ncx - halfW * 0.74), y: clamp(ncy + halfH * 0.12), kind: 'jaw' },
        { x: clamp(ncx + halfW * 0.74), y: clamp(ncy + halfH * 0.12), kind: 'jaw' },
        { x: clamp(ncx - halfW * 0.30), y: clamp(ncy + halfH * 0.40), kind: 'mouth' },
        { x: clamp(ncx), y: clamp(ncy + halfH * 0.44), kind: 'mouth' },
        { x: clamp(ncx + halfW * 0.30), y: clamp(ncy + halfH * 0.40), kind: 'mouth' },
        { x: clamp(ncx), y: clamp(ncy + halfH * 0.84), kind: 'chin' }
      ];
    }

    let faceLikelyPresent;
    let statusLabel;

    if (baselineLuma) {
      const leftSeat = baselineDiff >= 20 && !looksLikeFace;
      const headDownOrAway = !looksLikeFace && cMean < 95; // Dark hair / top of head looking down at phone
      if (leftSeat) {
        faceLikelyPresent = false;
        faceBox = null;
        trackPoints = [];
        statusLabel = 'Seat looks empty';
      } else if (headDownOrAway) {
        faceLikelyPresent = false;
        faceBox = null;
        trackPoints = [];
        statusLabel = 'No face visible';
      } else if (looksLikeFace) {
        faceLikelyPresent = true;
        statusLabel = `Face tracked (${trackPoints.length} dots)`;
      } else {
        faceLikelyPresent = false;
        faceBox = null;
        trackPoints = [];
        statusLabel = 'No face visible';
      }
    } else {
      const hasCenterStructure = looksLikeFace || (skinRatio >= 0.08 && Math.abs(cMean - eMean) >= 8);
      faceLikelyPresent = hasCenterStructure;
      statusLabel = hasCenterStructure ? (trackPoints.length ? `Face tracked (${trackPoints.length} dots)` : 'Tracking active') : 'No face visible';
    }

    return {
      available: true,
      faceLikelyPresent,
      lightingOk: true,
      lumaFrame,
      motion: Number(motion.toFixed(2)),
      skinRatio: Number(skinRatio.toFixed(3)),
      baselineDiff: Number(baselineDiff.toFixed(1)),
      faceBox,
      trackPoints,
      statusLabel
    };
  }

  // Dynamic ES module loader kept behind a helper (allows clean fallback if offline)
  async function loadMediaPipeFaceLandmarker() {
    const mod = await import(/* @vite-ignore */ MEDIAPIPE_BUNDLE_URL);
    if (!mod || !mod.FilesetResolver || !mod.FaceLandmarker) {
      throw new Error('MediaPipe exports unavailable');
    }
    const vision = await mod.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
    let faceLandmarker;
    try {
      faceLandmarker = await mod.FaceLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MEDIAPIPE_MODEL_URL, delegate: 'GPU' },
        runningMode: 'VIDEO',
        numFaces: 1,
        minFaceDetectionConfidence: 0.5,
        minFacePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: true
      });
    } catch (gpuErr) {
      faceLandmarker = await mod.FaceLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MEDIAPIPE_MODEL_URL, delegate: 'CPU' },
        runningMode: 'VIDEO',
        numFaces: 1,
        minFaceDetectionConfidence: 0.5,
        minFacePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: true
      });
    }
    return { mod, vision, faceLandmarker };
  }

  async function loadMediaPipeObjectDetector(bundle) {
    if (!bundle || !bundle.mod || !bundle.mod.ObjectDetector || !bundle.vision) return null;
    try {
      return await bundle.mod.ObjectDetector.createFromOptions(bundle.vision, {
        baseOptions: { modelAssetPath: MEDIAPIPE_OBJECT_MODEL_URL, delegate: 'GPU' },
        runningMode: 'VIDEO',
        categoryAllowlist: ['cell phone'],
        scoreThreshold: PHONE_SCORE_THRESHOLD,
        maxResults: 2
      });
    } catch (gpuErr) {
      return await bundle.mod.ObjectDetector.createFromOptions(bundle.vision, {
        baseOptions: { modelAssetPath: MEDIAPIPE_OBJECT_MODEL_URL, delegate: 'CPU' },
        runningMode: 'VIDEO',
        categoryAllowlist: ['cell phone'],
        scoreThreshold: PHONE_SCORE_THRESHOLD,
        maxResults: 2
      });
    }
  }

  function createCameraProvider(deps) {
    const d = deps || {};
    const nav = d.navigator || (typeof navigator !== 'undefined' ? navigator : null);
    const doc = d.document || (typeof document !== 'undefined' ? document : null);
    const win = d.window || (typeof window !== 'undefined' ? window : null);
    const mpLoader = typeof d.mediaPipeLoader === 'function'
      ? d.mediaPipeLoader
      : (typeof window !== 'undefined' && !d.navigator ? loadMediaPipeFaceLandmarker : null);

    let active = false;
    let stream = null;
    let videoEl = null;
    let ownedVideo = false;
    let canvasEl = null;
    let ctx2d = null;
    let mpLandmarker = null;
    let mpObjectDetector = null;
    let faceDetector = null;
    let detectorKind = 'smart-presence';
    let sampleTimer = null;
    let consecutiveAway = 0;
    let consecutiveFocused = 0;
    let isCurrentlyAway = false;
    let closedStreak = 0;
    let yawnStreak = 0;
    let eyeClosedHistory = [];
    let frameCounter = 0;
    let phoneStreak = 0;
    let lastPhone = { phoneDetected: false, confidence: 0, box: null };
    let smoothedPoints = null;
    let smoothedPose = null;
    let calibSamples = [];
    let lastVideoTime = -1;
    let lastPose = null;
    let lastGaze = null;
    let neutralPose = null;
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
      consecutiveFocused = 0;
      isCurrentlyAway = false;
      calibSamples = [];
      neutralPose = lastPose
        ? { yawDeg: lastPose.yawDeg, pitchDeg: lastPose.pitchDeg, gazeDown: (lastGaze && !lastGaze.isBlinking) ? lastGaze.gazeDown : 0.15 }
        : null;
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
      if (mpLandmarker && typeof mpLandmarker.close === 'function') {
        try { mpLandmarker.close(); } catch (e) { /* ignore */ }
      }
      if (mpObjectDetector && typeof mpObjectDetector.close === 'function') {
        try { mpObjectDetector.close(); } catch (e) { /* ignore */ }
      }
      mpLandmarker = null;
      mpObjectDetector = null;
      canvasEl = null;
      ctx2d = null;
      faceDetector = null;
      lastVideoTime = -1;
      lastPose = null;
      lastGaze = null;
      neutralPose = null;
      smoothedPoints = null;
      smoothedPose = null;
      calibSamples = [];
      closedStreak = 0;
      yawnStreak = 0;
      eyeClosedHistory = [];
      frameCounter = 0;
      phoneStreak = 0;
      lastPhone = { phoneDetected: false, confidence: 0, box: null };
      prevLuma = null;
      baselineLuma = null;
      warmupFrames = 0;
      consecutiveAway = 0;
      consecutiveFocused = 0;
      isCurrentlyAway = false;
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
        // Tier 1: Real on-device ML MediaPipe FaceLandmarker (478 landmarks + 3D head pose + eye-gaze blendshapes)
        if (mpLandmarker && typeof mpLandmarker.detectForVideo === 'function') {
          const curTime = videoEl.currentTime;
          if (curTime === lastVideoTime && curTime > 0) return;
          lastVideoTime = curTime;
          const nowMs = (typeof performance !== 'undefined' && typeof performance.now === 'function')
            ? performance.now()
            : Date.now();
          const res = mpLandmarker.detectForVideo(videoEl, nowMs);
          if (!active) return;

          const evaluated = evaluateMediaPipeResult(
            res && res.faceLandmarks,
            res && res.facialTransformationMatrixes,
            neutralPose,
            res && res.faceBlendshapes
          );
          if (evaluated.gaze) lastGaze = evaluated.gaze;

          // Rolling sleep / drowsiness tracking (ignores normal blinks)
          if (evaluated.faceDetected) {
            if (evaluated.eyesClosedNow) closedStreak++; else closedStreak = 0;
            if (evaluated.yawningNow) yawnStreak++; else yawnStreak = 0;
            eyeClosedHistory.push(evaluated.eyesClosedNow ? 1 : 0);
            if (eyeClosedHistory.length > PERCLOS_WINDOW_FRAMES) eyeClosedHistory.shift();
          } else {
            closedStreak = 0;
            yawnStreak = 0;
          }
          const perclosSamples = eyeClosedHistory.length;
          const perclos = perclosSamples
            ? eyeClosedHistory.reduce((s, v) => s + v, 0) / perclosSamples
            : 0;

          // Run on-device mobile phone detector every ~1s (every 4th face frame)
          frameCounter++;
          if (mpObjectDetector && typeof mpObjectDetector.detectForVideo === 'function' && (frameCounter % PHONE_CHECK_EVERY === 1)) {
            try {
              const objRes = mpObjectDetector.detectForVideo(videoEl, nowMs);
              if (active) {
                lastPhone = evaluatePhoneDetections(
                  objRes && objRes.detections,
                  videoEl.videoWidth || 1,
                  videoEl.videoHeight || 1
                );
                if (lastPhone.phoneDetected) phoneStreak++; else phoneStreak = 0;
              }
            } catch (e) {
              // Keep face/sleep tracking running on transient detector error
            }
          }

          // EMA smooth head pose to ignore micro-nod jitter
          if (evaluated.pose) {
            if (!smoothedPose) {
              smoothedPose = { ...evaluated.pose };
            } else {
              smoothedPose = {
                yawDeg: smoothedPose.yawDeg + (evaluated.pose.yawDeg - smoothedPose.yawDeg) * 0.45,
                pitchDeg: smoothedPose.pitchDeg + (evaluated.pose.pitchDeg - smoothedPose.pitchDeg) * 0.45,
                rollDeg: smoothedPose.rollDeg + (evaluated.pose.rollDeg - smoothedPose.rollDeg) * 0.45
              };
            }
            lastPose = smoothedPose;
          }

          // EMA smooth the 27 live tracking dots for silky rendering
          let outPoints = evaluated.trackPoints;
          if (outPoints && outPoints.length > 0) {
            if (!smoothedPoints || smoothedPoints.length !== outPoints.length) {
              smoothedPoints = outPoints.map((pt) => ({ ...pt }));
            } else {
              smoothedPoints = outPoints.map((pt, idx) => ({
                x: smoothedPoints[idx].x + (pt.x - smoothedPoints[idx].x) * 0.55,
                y: smoothedPoints[idx].y + (pt.y - smoothedPoints[idx].y) * 0.55,
                kind: pt.kind
              }));
            }
            outPoints = smoothedPoints;
          } else {
            smoothedPoints = null;
          }

          // Multi-frame neutral posture calibration (averages first 6 comfortable reading frames)
          if (evaluated.faceDetected && !neutralPose && evaluated.pose && Math.abs(evaluated.pose.yawDeg) < 28 && Math.abs(evaluated.pose.pitchDeg) < 28) {
            calibSamples.push({
              yawDeg: evaluated.pose.yawDeg,
              pitchDeg: evaluated.pose.pitchDeg,
              gazeDown: (evaluated.gaze && !evaluated.gaze.isBlinking) ? evaluated.gaze.gazeDown : 0.15
            });
            if (calibSamples.length >= CALIBRATION_FRAMES) {
              const avg = (k) => calibSamples.reduce((s, x) => s + x[k], 0) / calibSamples.length;
              neutralPose = {
                yawDeg: Math.round(avg('yawDeg')),
                pitchDeg: Math.round(avg('pitchDeg')),
                gazeDown: Number(avg('gazeDown').toFixed(3))
              };
            } else {
              emitSignal({
                available: true,
                likelyAway: false,
                calibrating: true,
                source: detectorKind,
                faceBox: evaluated.faceBox,
                phoneBox: lastPhone.box,
                phoneConfidence: lastPhone.confidence,
                trackPoints: outPoints,
                pose: lastPose,
                statusLabel: `Calibrating pose (${calibSamples.length}/${CALIBRATION_FRAMES})`,
                category: 'focused',
                awayStreak: 0
              });
              return;
            }
          }

          const nPitch = neutralPose ? neutralPose.pitchDeg : 0;
          const nGazeDown = neutralPose ? neutralPose.gazeDown : 0.15;
          const isHeadSlightlyDown = Boolean(
            (lastPose && (Math.abs(lastPose.pitchDeg - nPitch) > 12)) ||
            (evaluated.gaze && !evaluated.gaze.isBlinking && (evaluated.gaze.gazeDown - nGazeDown) > 0.25)
          );

          const sleepEval = evaluateDrowsiness({
            closedStreak,
            yawnStreak,
            perclos,
            perclosSamples,
            eyesClosedNow: evaluated.eyesClosedNow,
            isHeadDown: isHeadSlightlyDown
          });

          const phoneDistracted = Boolean(
            (phoneStreak >= PHONE_CONSECUTIVE_AWAY) ||
            (phoneStreak >= 1 && isHeadSlightlyDown) ||
            (phoneStreak >= 1 && !evaluated.faceDetected)
          );

          let frameDistracted = evaluated.lookingAway;
          let frameReason = evaluated.reason;
          let category = evaluated.category || 'gaze';

          if (phoneDistracted) {
            frameDistracted = true;
            category = 'phone';
            frameReason = isHeadSlightlyDown || !evaluated.faceDetected
              ? `Looking at phone (${lastPhone.confidence}%)`
              : `Phone detected (${lastPhone.confidence}%)`;
          } else if (sleepEval.drowsy) {
            frameDistracted = true;
            category = 'sleep';
            frameReason = sleepEval.reason;
          }

          // Asymmetric hysteresis: ~1s to enter distracted, ~0.5s crisp recovery back to focused
          if (frameDistracted) {
            consecutiveAway++;
            consecutiveFocused = 0;
            if (phoneDistracted || consecutiveAway >= CONSECUTIVE_AWAY_THRESHOLD) {
              isCurrentlyAway = true;
            }
            emitSignal({
              available: true,
              likelyAway: isCurrentlyAway,
              source: detectorKind,
              faceBox: evaluated.faceBox,
              phoneBox: lastPhone.box,
              phoneConfidence: lastPhone.confidence,
              trackPoints: outPoints,
              pose: lastPose,
              gaze: evaluated.gaze,
              perclos: Math.round(perclos * 100),
              category: isCurrentlyAway ? category : 'focused',
              statusLabel: isCurrentlyAway ? frameReason : 'Checking gaze...',
              awayStreak: consecutiveAway
            });
          } else {
            consecutiveAway = 0;
            consecutiveFocused++;
            if (consecutiveFocused >= CONSECUTIVE_FOCUSED_THRESHOLD) isCurrentlyAway = false;
            emitSignal({
              available: true,
              likelyAway: isCurrentlyAway,
              source: detectorKind,
              faceBox: evaluated.faceBox,
              phoneBox: lastPhone.box,
              phoneConfidence: lastPhone.confidence,
              trackPoints: outPoints,
              pose: lastPose,
              gaze: evaluated.gaze,
              perclos: Math.round(perclos * 100),
              category: isCurrentlyAway ? category : 'focused',
              statusLabel: evaluated.reason,
              awayStreak: 0
            });
          }
          return;
        }

        // Tier 2: Native browser FaceDetector API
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

            let trackPoints = [];
            if (Array.isArray(faces[0].landmarks) && faces[0].landmarks.length > 0) {
              faces[0].landmarks.forEach((lm) => {
                (lm.locations || []).forEach((pt) => {
                  if (Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
                    trackPoints.push({
                      x: Math.max(0, Math.min(1, pt.x / vw)),
                      y: Math.max(0, Math.min(1, pt.y / vh)),
                      kind: lm.type || 'point'
                    });
                  }
                });
              });
            }
            if (trackPoints.length === 0) {
              const hw = normBox.width / 2;
              const hh = normBox.height / 2;
              trackPoints = [
                { x: centerX, y: centerY - hh * 0.72, kind: 'crown' },
                { x: centerX - hw * 0.36, y: centerY - hh * 0.18, kind: 'eye' },
                { x: centerX + hw * 0.36, y: centerY - hh * 0.18, kind: 'eye' },
                { x: centerX, y: centerY + hh * 0.06, kind: 'nose' },
                { x: centerX - hw * 0.74, y: centerY + hh * 0.12, kind: 'jaw' },
                { x: centerX + hw * 0.74, y: centerY + hh * 0.12, kind: 'jaw' },
                { x: centerX - hw * 0.28, y: centerY + hh * 0.40, kind: 'mouth' },
                { x: centerX, y: centerY + hh * 0.44, kind: 'mouth' },
                { x: centerX + hw * 0.28, y: centerY + hh * 0.40, kind: 'mouth' },
                { x: centerX, y: centerY + hh * 0.84, kind: 'chin' }
              ];
            }

            if (offCenter) {
              consecutiveAway++;
              emitSignal({
                available: true,
                likelyAway: consecutiveAway >= CONSECUTIVE_AWAY_THRESHOLD,
                source: 'face-detector',
                faceBox: normBox,
                trackPoints,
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
                trackPoints,
                statusLabel: `Face tracked (${trackPoints.length} dots)`,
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
              trackPoints: [],
              statusLabel: consecutiveAway >= CONSECUTIVE_AWAY_THRESHOLD ? 'No face visible' : 'Checking frame...',
              awayStreak: consecutiveAway
            });
          }
          return;
        }

        // Tier 3: Wall-compensated offline smart-presence fallback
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
              trackPoints: [],
              statusLabel: result.statusLabel,
              awayStreak: 0
            });
            return;
          }

          if (!baselineLuma && result.lumaFrame) {
            warmupFrames++;
            if (warmupFrames >= 2) {
              baselineLuma = new Float32Array(result.lumaFrame);
            }
            emitSignal({
              available: true,
              likelyAway: false,
              source: 'smart-presence',
              faceBox: result.faceBox,
              trackPoints: result.trackPoints,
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
              faceBox: result.faceBox,
              trackPoints: result.trackPoints,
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
              trackPoints: [],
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
            frameRate: { ideal: 15, max: 24 }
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

      active = true;
      prevLuma = null;
      baselineLuma = null;
      warmupFrames = 0;
      consecutiveAway = 0;
      lastPose = null;
      neutralPose = null;
      lastVideoTime = -1;

      // Start fallback immediately so preview works right away while MediaPipe ML loads in background
      detectorKind = 'smart-presence';
      if (win && typeof win.FaceDetector === 'function') {
        try {
          faceDetector = new win.FaceDetector({ fastMode: true, maxDetectedFaces: 2 });
          detectorKind = 'native-face-detector';
        } catch (e) {
          faceDetector = null;
        }
      }

      emitStatus('active', 'started');
      sampleTimer = setInterval(sampleOnce, SAMPLE_INTERVAL_MS);
      sampleOnce();

      // Upgrade seamlessly to real MediaPipe 3D ML FaceLandmarker + ObjectDetector (phone check)
      if (mpLoader) {
        mpLoader()
          .then((bundle) => {
            const lm = (bundle && bundle.faceLandmarker) ? bundle.faceLandmarker : bundle;
            if (!active) {
              if (lm && typeof lm.close === 'function') try { lm.close(); } catch (e) { /* ignore */ }
              return;
            }
            mpLandmarker = lm;
            detectorKind = 'mediapipe-face-landmarker';
            consecutiveAway = 0;
            consecutiveFocused = 0;
            isCurrentlyAway = false;
            neutralPose = null;
            calibSamples = [];
            closedStreak = 0;
            yawnStreak = 0;
            eyeClosedHistory = [];
            phoneStreak = 0;
            lastPhone = { phoneDetected: false, confidence: 0, box: null };
            lastVideoTime = -1;
            emitStatus('active', 'ml-ready');

            // Load EfficientDet-Lite0 phone detector alongside FaceLandmarker (non-blocking)
            if (bundle && bundle.mod && bundle.vision) {
              loadMediaPipeObjectDetector(bundle)
                .then((objDet) => {
                  if (!active) {
                    if (objDet && typeof objDet.close === 'function') try { objDet.close(); } catch (e) { /* ignore */ }
                    return;
                  }
                  if (objDet) {
                    mpObjectDetector = objDet;
                    detectorKind = 'mediapipe-face-and-phone';
                    emitStatus('active', 'ml-phone-ready');
                  }
                })
                .catch(() => { /* Face + sleep ML still active without phone detector */ });
            }
          })
          .catch(() => {
            // Silently keep Tier 2/3 offline tracker running if CDN/WASM is blocked
          });
      }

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
    CONSECUTIVE_FOCUSED_THRESHOLD,
    CALIBRATION_FRAMES,
    MAX_YAW_DEG,
    MAX_PITCH_DEG,
    MAX_GAZE_DOWN_DELTA,
    MAX_GAZE_SIDE,
    EAR_CLOSED_THRESHOLD,
    MAR_YAWN_THRESHOLD,
    EYES_CLOSED_FRAMES,
    YAWN_FRAMES,
    PERCLOS_SLEEPY_THRESHOLD,
    PHONE_SCORE_THRESHOLD,
    extractHeadPoseFromMatrix,
    extractEyeGazeMetrics,
    computeEyeAspectRatio,
    computeMouthAspectRatio,
    evaluateDrowsiness,
    evaluatePhoneDetections,
    estimateHeadPoseFromLandmarks,
    evaluateMediaPipeResult,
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
