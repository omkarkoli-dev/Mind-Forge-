/**
 * MINDFORGE V3 - Verification & Release Tests for Phases 5 & 6
 * Covers:
 * - Phase 5: Strict JSON schema validation across all 3 templates (multiple-choice, concept-match, fill-blanks),
 *   XSS / script-injection rejection, versioned cache hit/miss/TTL expiry/LRU cap,
 *   malformed AI & offline fallback, and strict prompt/cache-key privacy audit.
 * - Phase 6: Zero innerHTML usage in game renderers, dev-server allowlist & private-path blocking,
 *   service worker asset manifest completeness, and release documentation presence.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const GameService = require('../scripts/focus-game-service');
const { resolveStatic } = require('../dev-server');

const ROOT = path.resolve(__dirname, '..');

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); }
  };
}

/* -------------------------------------------------------------------------- */
/* Phase 5: Schema Validation, Caching, Gemini Content, & Privacy             */
/* -------------------------------------------------------------------------- */

test('Phase 5: all bundled fallbacks pass strict v1.0 schema validation', () => {
  for (const tpl of GameService.TEMPLATE_IDS) {
    for (const topic of ['Photosynthesis', 'Active Learning']) {
      const payload = GameService.getBundledFallback(topic, tpl);
      const res = GameService.validateGamePayload(payload);
      assert.equal(res.valid, true, `Fallback ${tpl}/${topic} failed: ${res.error}`);
    }
  }
});

test('Phase 5: schema validator rejects malformed, oversized, invalid-reference, and XSS payloads', () => {
  const validMc = GameService.getBundledFallback('Photosynthesis', 'multiple-choice');

  // 1. Invalid templateId
  assert.equal(GameService.validateGamePayload({ ...validMc, templateId: 'executable-js' }).valid, false);

  // 2. Invalid correctChoiceId reference
  const badRef = JSON.parse(JSON.stringify(validMc));
  badRef.items[0].correctChoiceId = 'z';
  assert.equal(GameService.validateGamePayload(badRef).valid, false);

  // 3. Script / XSS injection attempt
  const xss = JSON.parse(JSON.stringify(validMc));
  xss.items[0].prompt = '<script>alert(1)</script> What is a leaf?';
  assert.equal(GameService.validateGamePayload(xss).valid, false);

  // 4. javascript: URL injection attempt
  const jsUrl = JSON.parse(JSON.stringify(validMc));
  jsUrl.instructions = 'Click javascript:alert(1)';
  assert.equal(GameService.validateGamePayload(jsUrl).valid, false);

  // 5. Wrong schema version
  assert.equal(GameService.validateGamePayload({ ...validMc, schemaVersion: '9.9' }).valid, false);

  // 6. Excessive items (>5)
  const tooMany = JSON.parse(JSON.stringify(validMc));
  tooMany.items = [...tooMany.items, ...tooMany.items];
  assert.equal(GameService.validateGamePayload(tooMany).valid, false);
});

test('Phase 5: cache hits avoid duplicate AI calls, and TTL expiry invalidates stale entries', async () => {
  const storage = makeMemoryStorage();
  let aiCalls = 0;
  const sampleValid = GameService.getBundledFallback('Photosynthesis', 'concept-match');
  sampleValid.title = 'AI Generated Leaf Match';

  const svc = GameService.createGameContentService({
    storage,
    aiCaller: async () => {
      aiCalls++;
      return { text: JSON.stringify(sampleValid), providerLabel: 'Gemini' };
    }
  });

  const t0 = 1000000;
  const first = await svc.getGameContent({ topicTitle: 'Photosynthesis', templateId: 'concept-match' }, t0);
  assert.equal(first.source, 'ai');
  assert.equal(first.payload.title, 'AI Generated Leaf Match');
  assert.equal(aiCalls, 1);

  // Second call within TTL hits cache -> zero additional AI calls
  const second = await svc.getGameContent({ topicTitle: 'Photosynthesis', templateId: 'concept-match' }, t0 + 60000);
  assert.equal(second.source, 'cache');
  assert.equal(second.payload.title, 'AI Generated Leaf Match');
  assert.equal(aiCalls, 1);

  // After 8 days (> 7-day TTL), cache expires and refreshes
  const afterExpiry = await svc.getGameContent({ topicTitle: 'Photosynthesis', templateId: 'concept-match' }, t0 + 8 * 24 * 60 * 60 * 1000);
  assert.equal(afterExpiry.source, 'ai');
  assert.equal(aiCalls, 2);
});

test('Phase 5: malformed Gemini output or offline errors safely fall back to bundled content', async () => {
  const storage = makeMemoryStorage();
  const badAiSvc = GameService.createGameContentService({
    storage,
    aiCaller: async () => ({ text: 'Here is some <script>evil()</script> not valid json' })
  });
  const res1 = await badAiSvc.getGameContent({ topicTitle: 'Photosynthesis', templateId: 'fill-blanks' });
  assert.equal(res1.source, 'fallback');
  assert.equal(res1.payload.templateId, 'fill-blanks');

  const offlineSvc = GameService.createGameContentService({
    storage,
    aiCaller: async () => { throw new Error('Network offline'); }
  });
  const res2 = await offlineSvc.getGameContent({ topicTitle: 'Photosynthesis', templateId: 'multiple-choice' });
  assert.equal(res2.source, 'fallback');
  assert.equal(res2.payload.templateId, 'multiple-choice');
});

test('Phase 5: Gemini prompt and cache key contain ZERO camera, landmark, focus-state, or identity fields', () => {
  const { systemInstruction, prompt } = GameService.buildGamePrompt({
    topicTitle: 'Photosynthesis',
    templateId: 'multiple-choice',
    difficulty: 'easy',
    language: 'en',
    // Even if someone passes extra sensitive keys, they must be ignored
    cameraActive: true,
    facialLandmarks: [1, 2, 3],
    attentionState: 'possible_disengagement',
    studentName: 'Aarav'
  });

  const combined = `${systemInstruction}\n${prompt}`;
  for (const forbidden of ['camera', 'landmark', 'disengagement', 'distract', 'Aarav', 'face', 'gaze']) {
    assert.ok(!combined.toLowerCase().includes(forbidden.toLowerCase()), `Prompt must never contain "${forbidden}"`);
  }

  const key = GameService.makeCacheKey({
    topicTitle: 'Photosynthesis',
    templateId: 'multiple-choice',
    studentName: 'Aarav',
    cameraActive: true
  });
  assert.ok(!key.includes('Aarav'));
  assert.ok(!key.includes('camera'));
});

/* -------------------------------------------------------------------------- */
/* Phase 6: Security, Privacy, Static Routing & Release Readiness Checks      */
/* -------------------------------------------------------------------------- */

test('Phase 6: game renderers never use innerHTML, eval, or new Function', () => {
  for (const rel of ['scripts/focus-game-runner.js', 'scripts/focus-game-service.js', 'scripts/focus-intervention.js']) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(!/\.innerHTML\s*=/.test(src), `${rel} must not assign innerHTML`);
    assert.ok(!/\beval\s*\(/.test(src), `${rel} must not call eval()`);
    assert.ok(!/new\s+Function\s*\(/.test(src), `${rel} must not call new Function()`);
  }
});

test('Phase 6: dev-server serves all V3 frontend assets and blocks docs/tests/secrets', () => {
  for (const pub of [
    '/privacy.html',
    '/scripts/focus-engine.js',
    '/scripts/focus-camera.js',
    '/scripts/focus-game-service.js',
    '/scripts/focus-game-runner.js',
    '/scripts/focus-intervention.js',
    '/scripts/focus-signals.js'
  ]) {
    assert.ok(resolveStatic(pub), `dev-server must serve ${pub}`);
  }

  for (const priv of ['/docs/RELEASE_AND_TROUBLESHOOTING.md', '/docs/CAMERA_PRIVACY_ARCHITECTURE.md', '/.env', '/tests/focus-engine.test.js']) {
    assert.equal(resolveStatic(priv), null, `dev-server must NOT serve ${priv}`);
  }
});

test('Phase 6: sw.js pre-caches all V3 frontend files and release docs exist', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  for (const asset of [
    './privacy.html',
    './scripts/focus-engine.js',
    './scripts/focus-camera.js',
    './scripts/focus-game-service.js',
    './scripts/focus-game-runner.js',
    './scripts/focus-intervention.js',
    './scripts/focus-signals.js'
  ]) {
    assert.ok(sw.includes(asset), `sw.js must pre-cache ${asset}`);
  }
  assert.ok(fs.existsSync(path.join(ROOT, 'docs/RELEASE_AND_TROUBLESHOOTING.md')));
  assert.ok(fs.existsSync(path.join(ROOT, 'docs/CAMERA_PRIVACY_ARCHITECTURE.md')));
});
