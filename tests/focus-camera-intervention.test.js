/**
 * MINDFORGE V3 - Unit & Privacy Tests for Phases 3 & 4
 * Covers:
 * - Phase 3: Mode B explicit activation, audio:false, permission denial/not-found/in-use/unsupported fallbacks,
 *   full MediaStreamTrack cleanup on stop/page-hide/track-revocation, luma analyzer dark-frame safety,
 *   and zero network/upload code in focus-camera.js.
 * - Phase 4: Learning context snapshot capture/consume/restore, topic-matched sample games,
 *   never auto-opening a game, and integration between Mode B visual signals and FocusDecisionEngine.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const FocusCamera = require('../scripts/focus-camera');
const FocusIntervention = require('../scripts/focus-intervention');
const FocusEngine = require('../scripts/focus-engine');
const { resolveStatic } = require('../dev-server');

const ROOT = path.resolve(__dirname, '..');

function makeMockTrack() {
  return {
    stopped: false,
    onended: null,
    stop() { this.stopped = true; }
  };
}

function makeMockMediaDeps(opts) {
  const o = opts || {};
  const track = makeMockTrack();
  let getUserMediaCalls = [];
  const doc = {
    hidden: Boolean(o.hidden),
    createElement: (tag) => {
      if (tag === 'video') {
        return { muted: false, playsInline: false, srcObject: null, readyState: 4, videoWidth: 320, videoHeight: 240, play: async () => {}, pause: () => {} };
      }
      return {
        width: 64,
        height: 48,
        getContext: () => ({
          drawImage: () => {},
          getImageData: () => ({ data: new Uint8ClampedArray(64 * 48 * 4).fill(128) }),
          clearRect: () => {}
        })
      };
    }
  };
  const nav = o.noMediaDevices ? {} : {
    mediaDevices: {
      getUserMedia: async (constraints) => {
        getUserMediaCalls.push(constraints);
        if (o.rejectWith) throw o.rejectWith;
        return { getTracks: () => [track] };
      }
    }
  };
  const win = {
    isSecureContext: o.insecure ? false : true,
    location: { hostname: o.insecure ? 'example.com' : 'localhost' }
  };
  return { nav, doc, win, track, getUserMediaCalls };
}

/* -------------------------------------------------------------------------- */
/* Phase 3: Mode B Camera Provider & Privacy Verification                     */
/* -------------------------------------------------------------------------- */

test('Phase 3: camera stays off by default and requests video-only (audio: false) on explicit start()', async () => {
  const mock = makeMockMediaDeps();
  const provider = FocusCamera.createCameraProvider({ navigator: mock.nav, document: mock.doc, window: mock.win });

  assert.equal(provider.getState().active, false);
  assert.equal(mock.getUserMediaCalls.length, 0);

  const res = await provider.start();
  assert.equal(res.ok, true);
  assert.equal(provider.getState().active, true);
  assert.equal(mock.getUserMediaCalls.length, 1);
  assert.equal(mock.getUserMediaCalls[0].audio, false, 'Camera mode must never request microphone audio');

  provider.stop('test-done');
  assert.equal(provider.getState().active, false);
  assert.equal(mock.track.stopped, true, 'All MediaStreamTracks must be stopped on stop()');
});

test('Phase 3: denied permission, missing camera, busy camera, and unsupported browser fall back cleanly', async () => {
  const cases = [
    { opt: { rejectWith: Object.assign(new Error('denied'), { name: 'NotAllowedError' }) }, expected: 'permission-denied' },
    { opt: { rejectWith: Object.assign(new Error('missing'), { name: 'NotFoundError' }) }, expected: 'camera-not-found' },
    { opt: { rejectWith: Object.assign(new Error('busy'), { name: 'NotReadableError' }) }, expected: 'camera-in-use' },
    { opt: { noMediaDevices: true }, expected: 'unsupported-browser' },
    { opt: { insecure: true }, expected: 'insecure-context' }
  ];

  for (const c of cases) {
    const mock = makeMockMediaDeps(c.opt);
    const provider = FocusCamera.createCameraProvider({ navigator: mock.nav, document: mock.doc, window: mock.win });
    const res = await provider.start();
    assert.equal(res.ok, false);
    assert.equal(res.reason, c.expected);
    assert.equal(provider.getState().active, false);
  }
});

test('Phase 3: mid-session track revocation and page-hide release all camera tracks immediately', async () => {
  const statuses = [];
  const mock = makeMockMediaDeps();
  const provider = FocusCamera.createCameraProvider({
    navigator: mock.nav,
    document: mock.doc,
    window: mock.win,
    onStatus: (s) => statuses.push(s)
  });

  await provider.start();
  assert.equal(provider.getState().active, true);

  // Simulate OS/browser revoking permission mid-session
  mock.track.onended();
  assert.equal(provider.getState().active, false);
  assert.equal(mock.track.stopped, true);
  assert.ok(statuses.some((s) => s.reason === 'track-ended'));

  // Start again and simulate tab becoming hidden during sampling
  const mock2 = makeMockMediaDeps();
  const provider2 = FocusCamera.createCameraProvider({ navigator: mock2.nav, document: mock2.doc, window: mock2.win });
  await provider2.start();
  mock2.doc.hidden = true;
  await provider2.sampleOnce();
  assert.equal(provider2.getState().active, false);
  assert.equal(mock2.track.stopped, true);
});

test('Phase 3: luma analyzer marks dark/covered frames unavailable and never falsely flags distraction', () => {
  const dark = new Uint8ClampedArray(64 * 48 * 4).fill(5);
  const darkRes = FocusCamera.analyzeLumaFrame(dark, 64, 48);
  assert.equal(darkRes.available, false);
  assert.equal(darkRes.lightingOk, false);

  const flat = new Uint8ClampedArray(64 * 48 * 4).fill(140);
  const flatRes = FocusCamera.analyzeLumaFrame(flat, 64, 48);
  assert.equal(flatRes.available, true);
  assert.equal(flatRes.faceLikelyPresent, false);

  // Textured center region (simulating foreground presence)
  const textured = new Uint8ClampedArray(64 * 48 * 4).fill(160);
  for (let y = 12; y < 36; y++) {
    for (let x = 20; x < 44; x++) {
      const idx = (y * 64 + x) * 4;
      const val = (x + y) % 2 === 0 ? 70 : 190;
      textured[idx] = val; textured[idx + 1] = val; textured[idx + 2] = val; textured[idx + 3] = 255;
    }
  }
  const texRes = FocusCamera.analyzeLumaFrame(textured, 64, 48);
  assert.equal(texRes.available, true);
  assert.equal(texRes.faceLikelyPresent, true);
});

test('Phase 3+: analyzePresenceFrame detects dark frames, seated presence, and empty seat vs baseline', () => {
  const dark = new Uint8ClampedArray(64 * 48 * 4).fill(5);
  assert.equal(FocusCamera.analyzePresenceFrame(dark, 64, 48, null, null).available, false);

  // Seated frame with warm skin-tone patch in center oval
  const seated = new Uint8ClampedArray(64 * 48 * 4);
  for (let i = 0; i < 64 * 48; i++) {
    const x = i % 64;
    const y = Math.floor(i / 64);
    const inFace = x >= 22 && x <= 42 && y >= 12 && y <= 34;
    const idx = i * 4;
    seated[idx] = inFace ? 196 : 160;
    seated[idx + 1] = inFace ? 148 : 165;
    seated[idx + 2] = inFace ? 120 : 175;
    seated[idx + 3] = 255;
  }
  const seatedRes = FocusCamera.analyzePresenceFrame(seated, 64, 48, null, null);
  assert.equal(seatedRes.available, true);
  assert.equal(seatedRes.faceLikelyPresent, true);
  assert.ok(seatedRes.skinRatio > 0.15);
  assert.equal(seatedRes.trackPoints.length, 10);
  assert.ok(seatedRes.faceBox && seatedRes.faceBox.width > 0);

  // Empty chair / wall that differs sharply from seated baseline (no skin tone, no motion)
  const emptyWall = new Uint8ClampedArray(64 * 48 * 4);
  for (let i = 0; i < 64 * 48; i++) {
    const idx = i * 4;
    const stripe = (i % 8 < 4) ? 80 : 115;
    emptyWall[idx] = stripe;
    emptyWall[idx + 1] = stripe + 10;
    emptyWall[idx + 2] = stripe + 25;
    emptyWall[idx + 3] = 255;
  }
  const emptyRes = FocusCamera.analyzePresenceFrame(emptyWall, 64, 48, emptyWall.map((_, i) => i), seatedRes.lumaFrame);
  const emptyStable = FocusCamera.analyzePresenceFrame(emptyWall, 64, 48, null, seatedRes.lumaFrame);
  assert.equal(emptyStable.available, true);
  assert.equal(emptyStable.faceLikelyPresent, false);
  assert.equal(emptyStable.statusLabel, 'Seat looks empty');
  assert.equal(emptyStable.trackPoints.length, 0);
  assert.ok(emptyRes.baselineDiff > 20);
});

test('ML FaceLandmarker: detects missing face, head-down tilt, side turn, and beige-wall/dark-hair fallback', () => {
  // 1. No face (e.g. looking straight down showing only top of head/headphones)
  const noFace = FocusCamera.evaluateMediaPipeResult([], [], null);
  assert.equal(noFace.faceDetected, false);
  assert.equal(noFace.lookingAway, true);
  assert.equal(noFace.reason, 'No face visible');
  assert.equal(noFace.trackPoints.length, 0);

  // 2. Neutral synthetic 478 landmarks centered on screen + identity matrix
  const makeNeutralLm = () => {
    const arr = new Array(478).fill(null).map(() => ({ x: 0.5, y: 0.45, z: 0 }));
    arr[10] = { x: 0.5, y: 0.25, z: 0 };
    arr[152] = { x: 0.5, y: 0.72, z: 0 };
    arr[234] = { x: 0.34, y: 0.48, z: 0 };
    arr[454] = { x: 0.66, y: 0.48, z: 0 };
    arr[33] = { x: 0.42, y: 0.40, z: 0 };
    arr[263] = { x: 0.58, y: 0.40, z: 0 };
    arr[1] = { x: 0.5, y: 0.52, z: -0.05 };
    return arr;
  };
  const identityMat = [1, 0, 0, 0,  0, 1, 0, 0,  0, 0, 1, 0,  0, 0, 0, 1];
  const neutralRes = FocusCamera.evaluateMediaPipeResult([makeNeutralLm()], [{ data: identityMat }], null);
  assert.equal(neutralRes.faceDetected, true);
  assert.equal(neutralRes.lookingAway, false);
  assert.ok(neutralRes.trackPoints.length >= 25);

  // 3. Turned sideways (yaw = 32 deg)
  const yawRad = (32 * Math.PI) / 180;
  const yawMat = [
    Math.cos(yawRad), 0, -Math.sin(yawRad), 0,
    0, 1, 0, 0,
    Math.sin(yawRad), 0, Math.cos(yawRad), 0,
    0, 0, 0, 1
  ];
  const sideRes = FocusCamera.evaluateMediaPipeResult([makeNeutralLm()], [{ data: yawMat }], { yawDeg: 0, pitchDeg: 0 });
  assert.equal(sideRes.lookingAway, true);
  assert.match(sideRes.reason, /Looking side/i);

  // 4. Head tilted down (pitch = 28 deg)
  const pitchRad = (28 * Math.PI) / 180;
  const pitchMat = [
    1, 0, 0, 0,
    0, Math.cos(pitchRad), Math.sin(pitchRad), 0,
    0, -Math.sin(pitchRad), Math.cos(pitchRad), 0,
    0, 0, 0, 1
  ];
  const downRes = FocusCamera.evaluateMediaPipeResult([makeNeutralLm()], [{ data: pitchMat }], { yawDeg: 0, pitchDeg: 0 });
  assert.equal(downRes.lookingAway, true);
  assert.match(downRes.reason, /tilted away/i);

  // 5. Fallback: warm beige wall + dark hair top-of-head (exact real-world screenshot pose)
  const seated = new Uint8ClampedArray(64 * 48 * 4);
  const headDown = new Uint8ClampedArray(64 * 48 * 4);
  for (let i = 0; i < 64 * 48; i++) {
    const x = i % 64;
    const y = Math.floor(i / 64);
    const idx = i * 4;
    // Beige wall everywhere
    seated[idx] = 205; seated[idx + 1] = 186; seated[idx + 2] = 152; seated[idx + 3] = 255;
    headDown[idx] = 205; headDown[idx + 1] = 186; headDown[idx + 2] = 152; headDown[idx + 3] = 255;
    // Dark hair covering center in head-down frame
    const inHair = x >= 18 && x <= 46 && y >= 18 && y <= 46;
    if (inHair) {
      headDown[idx] = 38; headDown[idx + 1] = 30; headDown[idx + 2] = 28; headDown[idx + 3] = 255;
    }
  }
  const downFallback = FocusCamera.analyzePresenceFrame(headDown, 64, 48, null, new Float32Array(64 * 48).fill(180));
  assert.equal(downFallback.faceLikelyPresent, false);
  assert.equal(downFallback.trackPoints.length, 0);
});

test('ML Eye-Gaze blendshapes: ignores natural blinking, catches eyes looking down or aside', () => {
  const makeNeutralLm = () => {
    const arr = new Array(478).fill(null).map(() => ({ x: 0.5, y: 0.45, z: 0 }));
    arr[10] = { x: 0.5, y: 0.25, z: 0 };
    arr[152] = { x: 0.5, y: 0.72, z: 0 };
    arr[234] = { x: 0.34, y: 0.48, z: 0 };
    arr[454] = { x: 0.66, y: 0.48, z: 0 };
    arr[33] = { x: 0.42, y: 0.40, z: 0 };
    arr[263] = { x: 0.58, y: 0.40, z: 0 };
    arr[1] = { x: 0.5, y: 0.52, z: -0.05 };
    return arr;
  };
  const identityMat = [1, 0, 0, 0,  0, 1, 0, 0,  0, 0, 1, 0,  0, 0, 0, 1];
  const neutral = { yawDeg: 0, pitchDeg: 0, gazeDown: 0.12 };
  const bs = (pairs) => [{ categories: Object.entries(pairs).map(([categoryName, score]) => ({ categoryName, score })) }];

  // Natural blink with eyeLookDown spike -> must stay FOCUSED
  const blinkRes = FocusCamera.evaluateMediaPipeResult(
    [makeNeutralLm()],
    [{ data: identityMat }],
    neutral,
    bs({ eyeBlinkLeft: 0.85, eyeBlinkRight: 0.80, eyeLookDownLeft: 0.75, eyeLookDownRight: 0.72 })
  );
  assert.equal(blinkRes.lookingAway, false);

  // Eyes open looking down at phone -> distracted!
  const eyesDownRes = FocusCamera.evaluateMediaPipeResult(
    [makeNeutralLm()],
    [{ data: identityMat }],
    neutral,
    bs({ eyeBlinkLeft: 0.05, eyeBlinkRight: 0.05, eyeLookDownLeft: 0.74, eyeLookDownRight: 0.72 })
  );
  assert.equal(eyesDownRes.lookingAway, true);
  assert.equal(eyesDownRes.reason, 'Eyes looking down');

  // Eyes open looking aside -> distracted!
  const eyesSideRes = FocusCamera.evaluateMediaPipeResult(
    [makeNeutralLm()],
    [{ data: identityMat }],
    neutral,
    bs({ eyeBlinkLeft: 0.05, eyeBlinkRight: 0.05, eyeLookOutLeft: 0.72, eyeLookInRight: 0.70 })
  );
  assert.equal(eyesSideRes.lookingAway, true);
  assert.equal(eyesSideRes.reason, 'Eyes looking aside');
});

test('Sleep/drowsiness & mobile phone detection helpers work conservatively', () => {
  // 1. Brief blink (1-2 frames) must NOT trigger sleep
  assert.equal(FocusCamera.evaluateDrowsiness({ closedStreak: 2, yawnStreak: 0, perclos: 0.1, perclosSamples: 20, eyesClosedNow: true, isHeadDown: false }).drowsy, false);

  // 2. Sustained eyes closed (>= 6 frames / ~1.5s) triggers sleep check
  const closed = FocusCamera.evaluateDrowsiness({ closedStreak: 6, yawnStreak: 0, perclos: 0.2, perclosSamples: 20, eyesClosedNow: true, isHeadDown: false });
  assert.equal(closed.drowsy, true);
  assert.equal(closed.kind, 'eyes-closed');

  // 3. Nodding off (head down + closedStreak >= 3)
  const nod = FocusCamera.evaluateDrowsiness({ closedStreak: 3, yawnStreak: 0, perclos: 0.15, perclosSamples: 20, eyesClosedNow: true, isHeadDown: true });
  assert.equal(nod.drowsy, true);
  assert.equal(nod.kind, 'nod');

  // 4. Yawning (>= 4 frames / ~1.0s)
  const yawn = FocusCamera.evaluateDrowsiness({ closedStreak: 0, yawnStreak: 4, perclos: 0.05, perclosSamples: 20, eyesClosedNow: false, isHeadDown: false });
  assert.equal(yawn.drowsy, true);
  assert.equal(yawn.kind, 'yawn');

  // 5. PERCLOS >= 35% with enough samples
  const perclos = FocusCamera.evaluateDrowsiness({ closedStreak: 1, yawnStreak: 0, perclos: 0.40, perclosSamples: 24, eyesClosedNow: true, isHeadDown: false });
  assert.equal(perclos.drowsy, true);
  assert.equal(perclos.kind, 'perclos');

  // 6. Phone detector filters to 'cell phone' >= 0.40 and normalizes bounding box
  const phoneNone = FocusCamera.evaluatePhoneDetections([
    { categories: [{ categoryName: 'book', score: 0.92 }], boundingBox: { originX: 10, originY: 10, width: 60, height: 80 } },
    { categories: [{ categoryName: 'cell phone', score: 0.25 }], boundingBox: { originX: 10, originY: 10, width: 40, height: 70 } }
  ], 320, 240);
  assert.equal(phoneNone.phoneDetected, false);

  const phoneHit = FocusCamera.evaluatePhoneDetections([
    { categories: [{ categoryName: 'cell phone', score: 0.82 }], boundingBox: { originX: 80, originY: 120, width: 64, height: 96 } }
  ], 320, 240);
  assert.equal(phoneHit.phoneDetected, true);
  assert.equal(phoneHit.confidence, 82);
  assert.equal(phoneHit.box.x, 0.25);
  assert.equal(phoneHit.box.y, 0.5);
  assert.equal(phoneHit.box.width, 0.2);
  assert.equal(phoneHit.box.height, 0.4);
});

test('Phase 3+: default distraction timer is 20s and starts immediately on visual absence or blur', () => {
  assert.equal(FocusEngine.DEFAULT_FOCUS_PREFERENCES.graceSeconds, 20);
  const suggestions = [];
  const engine = FocusEngine.createEngine({ mode: 'camera' }, {
    onSuggestionReady: (d) => suggestions.push(d)
  });
  let t = 100000;
  engine.startSession(t);
  engine.updateContext({ visual: { available: true, likelyAway: true } }, t);
  // After 3s, sustainedMs should ALREADY be accumulating (no 15s delay)
  t += 3000;
  let snap = engine.tick(t);
  assert.equal(snap.sustainedMs, 3000);
  assert.equal(snap.state, FocusEngine.STATES.POSSIBLE_DISENGAGEMENT);
  assert.equal(suggestions.length, 0);

  // At 20s total, suggestion triggers immediately
  for (let s = 4; s <= 20; s++) {
    t += 1000;
    snap = engine.tick(t);
  }
  assert.equal(suggestions.length, 1);
});

test('Phase 3: zero network transmission calls exist in focus-camera.js or focus-intervention.js', () => {
  const camSrc = fs.readFileSync(path.join(ROOT, 'scripts/focus-camera.js'), 'utf8');
  const intSrc = fs.readFileSync(path.join(ROOT, 'scripts/focus-intervention.js'), 'utf8');
  for (const [name, src] of [['focus-camera.js', camSrc], ['focus-intervention.js', intSrc]]) {
    assert.ok(!/\bfetch\s*\(/.test(src), `${name} must not call fetch()`);
    assert.ok(!/XMLHttpRequest/.test(src), `${name} must not use XMLHttpRequest`);
    assert.ok(!/sendBeacon/.test(src), `${name} must not call sendBeacon`);
    assert.ok(!/WebSocket/.test(src), `${name} must not open WebSockets`);
  }
  assert.ok(resolveStatic('/scripts/focus-camera.js'));
  assert.ok(resolveStatic('/scripts/focus-intervention.js'));
});

test('Phase 3: Mode B visual signal integrates conservatively with FocusDecisionEngine', () => {
  const suggestions = [];
  const engine = FocusEngine.createEngine({ mode: 'camera', graceSeconds: 30 }, {
    onSuggestionReady: (d) => suggestions.push(d)
  });
  let t = 100000;
  engine.startSession(t);

  // Unavailable visual signal (e.g. dark lighting) does NOT trigger at 30s
  engine.updateContext({ visual: { available: false, likelyAway: true } }, t);
  for (let i = 0; i < 15; i++) { t += 3000; engine.tick(t); }
  assert.equal(suggestions.length, 0);

  // Sustained available visual likelyAway beyond grace window triggers check-in
  engine.updateContext({ visual: { available: true, likelyAway: true } }, t);
  for (let i = 0; i < 12; i++) { t += 3000; engine.tick(t); }
  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].mode, 'camera');
});

/* -------------------------------------------------------------------------- */
/* Phase 4: Intervention UX & Return-to-Learning Context                      */
/* -------------------------------------------------------------------------- */

test('Phase 4: learning context store captures, peeks, and consumes exact study position', () => {
  const store = FocusIntervention.createContextStore();
  assert.equal(store.peek(), null);

  store.capture({
    tabId: 'tab-read',
    lessonId: 'photosynthesis',
    lessonTitle: 'Photosynthesis: The Green Leaf Factory',
    scrollY: 420,
    activeElementId: 'lessonSelect',
    capturedAt: 123456
  });

  const peeked = store.peek();
  assert.equal(peeked.tabId, 'tab-read');
  assert.equal(peeked.lessonId, 'photosynthesis');
  assert.equal(peeked.scrollY, 420);

  const consumed = store.consume();
  assert.equal(consumed.scrollY, 420);
  assert.equal(store.peek(), null);
});

test('Phase 4: sample mini-game selector matches current lesson topic and falls back safely', () => {
  assert.equal(FocusIntervention.pickSampleGame('Photosynthesis: The Green Leaf Factory').topicTitle, 'Photosynthesis');
  assert.equal(FocusIntervention.pickSampleGame('Gravity and Why the Moon Orbits Earth').topicTitle, 'Gravity and Orbits');
  assert.equal(FocusIntervention.pickSampleGame('Unrelated Topic').topicTitle, 'Active Learning Reset');
});

test('Phase 4: index.html contains camera consent modal, persistent stop banner, game modal, and all 5 prompt actions', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  for (const id of [
    'cameraActiveBanner',
    'btnTopbarStopCamera',
    'btnStartCameraFocus',
    'btnStopCameraFocus',
    'cameraConsentModal',
    'focusGameModal',
    'btnFocusGameReturn',
    'btnFocusSuggestGame',
    'btnFocusSuggestBreak',
    'btnFocusSuggestExplain',
    'btnFocusSuggestContinue',
    'btnFocusSuggestMute'
  ]) {
    assert.ok(html.includes(`id="${id}"`), `index.html must contain #${id}`);
  }
});
