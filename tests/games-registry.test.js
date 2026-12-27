'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const GAME_IDS = [
  'asteroid-blast',
  'memory-flip',
  'word-catcher',
  'sequence-bridge',
  'binary-dash',
  'connect-nodes',
  'concept-buckets',
  'chunk-builder',
  'orbit-dial',
  'signal-decode'
];

const ALL_SOURCE_FILES = [
  'scripts/game-registry.js',
  'scripts/game-data-adapter.js',
  'scripts/focus-game-runner.js',
  'styles/games.css',
  ...GAME_IDS.map((id) => `scripts/games/${id}.js`)
];

function createSandbox() {
  const storage = new Map();
  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    TextEncoder,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k)
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);

  const scriptsToLoad = [
    'scripts/game-registry.js',
    'scripts/game-data-adapter.js',
    ...GAME_IDS.map((id) => `scripts/games/${id}.js`)
  ];

  for (const rel of scriptsToLoad) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    vm.runInContext(code, sandbox, { filename: rel });
  }

  return sandbox;
}

test('all 10 games register cleanly and every bundledFallback pack passes validatePayload', () => {
  const env = createSandbox();
  const list = env.MindForgeGames.list();
  assert.equal(list.length, 10);

  for (const id of GAME_IDS) {
    const game = env.MindForgeGames.get(id);
    assert.ok(game, `Game ${id} must be registered`);
    assert.ok(game.bundledFallback, `Game ${id} must include bundledFallback`);

    const topicKeys = Object.keys(game.bundledFallback);
    assert.ok(topicKeys.includes('photosynthesis'), `${id} missing Photosynthesis pack`);
    assert.ok(topicKeys.includes('gravity-orbits'), `${id} missing Gravity & Orbits pack`);
    assert.ok(topicKeys.includes('active-learning'), `${id} missing Active Learning pack`);

    for (const key of topicKeys) {
      const pack = game.bundledFallback[key];
      assert.equal(game.validatePayload(pack), true, `${id} bundledFallback.${key} failed validatePayload`);
    }
  }
});

test('GameDataAdapter calls real 4-arg GeminiService.callAI signature and unwraps { text, providerLabel }', async () => {
  const env = createSandbox();
  const valid = env.MindForgeGames.resolveFallback('asteroid-blast', 'Photosynthesis');
  valid.title = 'Gemini Leaf Blaster';
  let capturedArgs = null;

  env.GeminiService = {
    callAI: async (prompt, img, mime, opts) => {
      capturedArgs = { prompt, img, mime, opts };
      return { text: JSON.stringify(valid), providerLabel: 'Gemini' };
    }
  };

  const first = await env.GameDataAdapter.getPack('Photosynthesis', 'asteroid-blast', 'easy', 'en');
  assert.equal(capturedArgs.img, null);
  assert.equal(capturedArgs.mime, null);
  assert.equal(capturedArgs.opts.json, true);
  assert.equal(typeof capturedArgs.opts.systemInstruction, 'string');
  assert.equal(first.source, 'gemini');
  assert.equal(first.providerLabel, 'Gemini');
  assert.equal(first.pack.title, 'Gemini Leaf Blaster');

  const second = await env.GameDataAdapter.getPack('Photosynthesis', 'asteroid-blast', 'easy', 'en');
  assert.equal(second.source, 'cache');
  assert.equal(second.providerLabel, 'Gemini');
});

test('invalid, XSS, oversized, and wrong-id payloads are rejected', async () => {
  const env = createSandbox();

  for (const id of GAME_IDS) {
    const game = env.MindForgeGames.get(id);
    const valid = env.MindForgeGames.resolveFallback(id, 'Photosynthesis');
    assert.equal(game.validatePayload(valid), true);

    const wrongId = JSON.parse(JSON.stringify(valid));
    wrongId.gameId = 'wrong-game';
    assert.equal(game.validatePayload(wrongId), false);

    const xssScript = JSON.parse(JSON.stringify(valid));
    xssScript.title = '<script>alert(1)</script>';
    assert.equal(game.validatePayload(xssScript), false);

    const xssJsUri = JSON.parse(JSON.stringify(valid));
    xssJsUri.topicTitle = 'javascript:void(0)';
    assert.equal(game.validatePayload(xssJsUri), false);

    const htmlTag = JSON.parse(JSON.stringify(valid));
    htmlTag.title = '<img src=x>';
    assert.equal(game.validatePayload(htmlTag), false);

    const oversized = JSON.parse(JSON.stringify(valid));
    oversized.title = 'A'.repeat(4200);
    assert.equal(game.validatePayload(oversized), false);
  }

  env.GeminiService = {
    callAI: async () => ({
      text: JSON.stringify({
        schemaVersion: '1.0',
        gameId: 'asteroid-blast',
        topicTitle: 'Photosynthesis',
        difficulty: 'easy',
        language: 'en',
        title: '<script>bad()</script>',
        rounds: []
      }),
      providerLabel: 'Gemini'
    })
  };
  const res = await env.GameDataAdapter.getPack('Photosynthesis', 'asteroid-blast', 'easy', 'en');
  assert.equal(res.source, 'bundled');
  assert.equal(env.MindForgeGames.get('asteroid-blast').validatePayload(res.pack), true);
});

test('static security and BDA color scan passes across all game files and CSS', () => {
  const forbiddenCodePatterns = [
    /\binnerHTML\b/,
    /\bouterHTML\b/,
    /\beval\s*\(/,
    /\bnew\s+Function\s*\(/,
    /\bfetch\s*\(/,
    /\bonclick\s*=/i
  ];

  const forbiddenColors = [
    /#fff\b/i,
    /#ffffff\b/i,
    /#000\b/i,
    /#000000\b/i,
    /(?:color|background|background-color|border-color|stroke|fill)\s*:\s*(?:white|black)\b/i
  ];

  for (const rel of ALL_SOURCE_FILES) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    for (const rx of forbiddenCodePatterns) {
      assert.equal(rx.test(content), false, `Forbidden pattern ${rx} found in ${rel}`);
    }
    for (const rx of forbiddenColors) {
      assert.equal(rx.test(content), false, `Forbidden stark color ${rx} found in ${rel}`);
    }
  }
});

test('zero forbidden privacy words appear in Gemini prompt templates', () => {
  const env = createSandbox();
  const forbiddenPrivacy = /\b(camera|face|gaze|distract\w*|attention)\b/i;

  for (const id of GAME_IDS) {
    const game = env.MindForgeGames.get(id);
    const spec = env.GameDataAdapter.buildPromptSpec(game, {
      topicTitle: 'Photosynthesis',
      templateId: id,
      difficulty: 'easy',
      language: 'en'
    });
    assert.equal(forbiddenPrivacy.test(spec.systemInstruction), false, `Privacy word in ${id} systemInstruction`);
    assert.equal(forbiddenPrivacy.test(spec.prompt), false, `Privacy word in ${id} prompt`);
  }
});

test('sw.js pre-caches all 10 games, registry, adapter, and games.css', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  for (const asset of [
    './styles/games.css',
    './scripts/game-registry.js',
    './scripts/game-data-adapter.js',
    ...GAME_IDS.map((id) => `./scripts/games/${id}.js`)
  ]) {
    assert.ok(sw.includes(asset), `sw.js missing ${asset}`);
  }
});
