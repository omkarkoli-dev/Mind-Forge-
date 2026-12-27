/**
 * MINDFORGE V3 - Unit & Integration Tests for Phases 1 & 2
 * Covers:
 * - Default preference migration (Mode A default, camera off, existing settings preserved)
 * - Mode switching (Mode A, Mode B inactive opt-in, Manual mode)
 * - Indian DPDP Act 2023 age-group & guardian consent normalization + privacy.html serving
 * - Conservative FocusDecisionEngine: hidden tabs, settling period, short inactivity,
 *   grace periods, cooldowns, per-session cap, critical-task/audio suppression,
 *   student overrides ("I'm focused, continue", "Don't interrupt me"), and Manual mode.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const FocusEngine = require('../scripts/focus-engine');
const { resolveStatic } = require('../dev-server');

const ROOT = path.resolve(__dirname, '..');

/* -------------------------------------------------------------------------- */
/* Helpers to test StorageService in an isolated VM context                    */
/* -------------------------------------------------------------------------- */

function loadStorageServiceWithMockBrowser(initialLocalStorage) {
  const store = new Map(Object.entries(initialLocalStorage || {}));
  const session = new Map();
  const dispatched = [];

  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    Object,
    Array,
    Number,
    String,
    Boolean,
    CustomEvent: function (name, init) {
      this.type = name;
      this.detail = init && init.detail;
    },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
      get length() { return store.size; },
      key: (i) => Array.from(store.keys())[i] || null
    },
    sessionStorage: {
      getItem: (k) => (session.has(k) ? session.get(k) : null),
      setItem: (k, v) => { session.set(k, String(v)); },
      removeItem: (k) => { session.delete(k); },
      clear: () => { session.clear(); }
    },
    document: {
      readyState: 'complete',
      documentElement: {
        setAttribute: () => {},
        style: { setProperty: () => {} }
      },
      getElementById: () => null,
      addEventListener: () => {}
    },
    FocusDecisionEngine: FocusEngine
  };
  sandbox.window = sandbox;
  sandbox.dispatchEvent = (ev) => dispatched.push(ev);

  const code = fs.readFileSync(path.join(ROOT, 'scripts/storage.js'), 'utf8');
  vm.runInNewContext(code, sandbox);
  return { StorageService: sandbox.StorageService, store, dispatched };
}

/* -------------------------------------------------------------------------- */
/* Phase 1: Preference migration, defaults, and DPDP consent                   */
/* -------------------------------------------------------------------------- */

test('Phase 1: new user defaults to Mode A (browser), ask intervention, camera off', () => {
  const { StorageService } = loadStorageServiceWithMockBrowser();
  const profile = StorageService.getProfile();
  assert.equal(profile.focus.mode, 'browser');
  assert.equal(profile.focus.intervention, 'ask');
  assert.equal(profile.focus.sensitivity, 'balanced');
  assert.equal(profile.privacyConsent.ageGroup, 'unset');
  assert.equal(profile.privacyConsent.guardianConfirmed, false);
});

test('Phase 1: existing user migration preserves reading settings & reports while defaulting to Mode A', () => {
  const legacyProfile = {
    theme: 'dark-comfort',
    font: 'opendyslexic',
    fontSize: 22,
    letterSpacing: 0.18,
    hasOnboarded: true
  };
  const { StorageService } = loadStorageServiceWithMockBrowser({
    mindforge_brain_profile: JSON.stringify(legacyProfile),
    mindforge_saved_masterpieces: JSON.stringify([{ id: 'n1', title: 'My Science Notes' }])
  });

  const profile = StorageService.getProfile();
  assert.equal(profile.theme, 'dark-comfort');
  assert.equal(profile.font, 'opendyslexic');
  assert.equal(profile.fontSize, 22);
  assert.equal(profile.focus.mode, 'browser');
  assert.equal(profile.focus.intervention, 'ask');
  assert.equal(StorageService.getSavedNotes().length, 1);
  assert.equal(StorageService.getSavedNotes()[0].title, 'My Science Notes');
});

test('Phase 1: switching modes persists in the existing store and rejects invalid modes', () => {
  const { StorageService } = loadStorageServiceWithMockBrowser();
  StorageService.saveFocusPreferences({ mode: 'manual', intervention: 'none' });
  assert.equal(StorageService.getFocusPreferences().mode, 'manual');
  assert.equal(StorageService.getFocusPreferences().intervention, 'none');

  // Invalid mode falls back safely to browser (never camera)
  StorageService.saveFocusPreferences({ mode: 'spyware' });
  assert.equal(StorageService.getFocusPreferences().mode, 'browser');
});

test('Phase 1: Indian DPDP age-group and guardian confirmation normalization', () => {
  const { StorageService } = loadStorageServiceWithMockBrowser();
  const minorConfirmed = StorageService.savePrivacyConsent({ ageGroup: 'under_18', guardianConfirmed: true });
  assert.equal(minorConfirmed.ageGroup, 'under_18');
  assert.equal(minorConfirmed.guardianConfirmed, true);

  // Switching to adult_18_plus clears guardianConfirmed cleanly
  const adult = StorageService.savePrivacyConsent({ ageGroup: 'adult_18_plus', guardianConfirmed: true });
  assert.equal(adult.ageGroup, 'adult_18_plus');
  assert.equal(adult.guardianConfirmed, false);
});

test('Phase 1: privacy.html is served by dev-server and contains DPDP Act 2023 + non-medical notices', () => {
  assert.ok(resolveStatic('/privacy.html'), 'dev-server must allow /privacy.html');
  assert.ok(resolveStatic('/scripts/focus-engine.js'), 'dev-server must allow /scripts/focus-engine.js');
  assert.ok(resolveStatic('/scripts/focus-signals.js'), 'dev-server must allow /scripts/focus-signals.js');

  const html = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
  assert.match(html, /Digital Personal Data Protection Act, 2023/i);
  assert.match(html, /under <strong>18 years of age<\/strong>/i);
  assert.match(html, /Grievance Officer/i);
  assert.match(html, /not<\/strong> a medical device/i);
});

test('Phase 1/2: no getUserMedia call exists in focus-engine.js or focus-signals.js', () => {
  const engineSrc = fs.readFileSync(path.join(ROOT, 'scripts/focus-engine.js'), 'utf8');
  const signalsSrc = fs.readFileSync(path.join(ROOT, 'scripts/focus-signals.js'), 'utf8');
  assert.ok(!/getUserMedia\s*\(/.test(engineSrc), 'focus-engine.js must not call getUserMedia');
  assert.ok(!/getUserMedia\s*\(/.test(signalsSrc), 'focus-signals.js must not call getUserMedia in Phase 2');
  assert.ok(!engineSrc.includes('fetch('), 'focus-engine.js must make zero network calls');
});

/* -------------------------------------------------------------------------- */
/* Phase 2: Mode A Decision Engine State Machine                               */
/* -------------------------------------------------------------------------- */

test('Phase 2: Manual mode stays disabled and never triggers suggestions', () => {
  let suggested = 0;
  const engine = FocusEngine.createEngine({ mode: 'manual', intervention: 'ask' }, {
    onSuggestionReady: () => { suggested++; }
  });
  const t0 = 100000;
  engine.startSession(t0);
  engine.updateContext({ windowFocused: false, inLearningSurface: true }, t0 + 1000);
  for (let s = 2; s <= 180; s += 3) {
    engine.tick(t0 + s * 1000);
  }
  assert.equal(engine.getSnapshot(t0 + 180000).state, FocusEngine.STATES.DISABLED);
  assert.equal(suggested, 0);
});

test('Phase 2: hidden-page time never counts as active distraction time and returning enforces settling period', () => {
  let suggested = 0;
  const engine = FocusEngine.createEngine({ mode: 'browser', graceSeconds: 45, settlingSeconds: 12 }, {
    onSuggestionReady: () => { suggested++; }
  });
  let t = 100000;
  engine.startSession(t);

  // Page hidden for 5 minutes
  t += 5000;
  engine.updateContext({ pageHidden: true }, t);
  for (let i = 0; i < 100; i++) {
    t += 3000;
    engine.tick(t);
  }
  assert.equal(engine.getSnapshot(t).state, FocusEngine.STATES.TEMPORARILY_UNAVAILABLE);
  assert.equal(engine.getSnapshot(t).sustainedMs, 0);
  assert.equal(suggested, 0);

  // Page becomes visible again -> settling period (12s) must prevent immediate prompt
  engine.updateContext({ pageHidden: false, windowFocused: true }, t);
  t += 6000;
  engine.tick(t);
  assert.equal(engine.getSnapshot(t).state, FocusEngine.STATES.TEMPORARILY_UNAVAILABLE);
  assert.equal(suggested, 0);
});

test('Phase 2: short inactivity does not trigger suggestions; sustained context+idle exceeds grace period', () => {
  const suggestions = [];
  const engine = FocusEngine.createEngine({ mode: 'browser', graceSeconds: 45, cooldownSeconds: 600 }, {
    onSuggestionReady: (d) => suggestions.push(d)
  });
  let t = 100000;
  engine.startSession(t);

  // 20 seconds of quiet focused reading -> no suggestion
  for (let i = 0; i < 7; i++) {
    t += 3000;
    engine.tick(t);
  }
  assert.equal(suggestions.length, 0);
  assert.equal(engine.getSnapshot(t).state, FocusEngine.STATES.OBSERVING);

  // Window loses focus (context signal) and stays idle beyond 45s grace window
  engine.updateContext({ windowFocused: false }, t);
  for (let i = 0; i < 20; i++) {
    t += 3000;
    engine.tick(t);
  }
  assert.equal(suggestions.length, 1);
  assert.equal(engine.getSnapshot(t).state, FocusEngine.STATES.SUGGESTION_SHOWN);
});

test('Phase 2: active read-aloud audio or critical task suppresses suggestions', () => {
  let suggested = 0;
  const engine = FocusEngine.createEngine({ mode: 'browser', graceSeconds: 30 }, {
    onSuggestionReady: () => { suggested++; }
  });
  let t = 100000;
  engine.startSession(t);
  engine.updateContext({ audioPlaying: true, windowFocused: false }, t + 1000);
  for (let s = 3; s <= 120; s += 3) {
    engine.tick(t + s * 1000);
  }
  assert.equal(suggested, 0);
  assert.equal(engine.getSnapshot(t + 120000).state, FocusEngine.STATES.TEMPORARILY_UNAVAILABLE);
});

test('Phase 2: dismiss enters cooldown and respects per-session suggestion cap', () => {
  let suggested = 0;
  const engine = FocusEngine.createEngine({
    mode: 'browser',
    graceSeconds: 30,
    cooldownSeconds: 600,
    maxSuggestionsPerSession: 2
  }, {
    onSuggestionReady: () => { suggested++; }
  });

  let t = 100000;
  engine.startSession(t);
  engine.updateContext({ windowFocused: false }, t);

  // Trigger #1
  for (let i = 0; i < 20; i++) { t += 3000; engine.tick(t); }
  assert.equal(suggested, 1);

  // Student clicks "I'm focused, continue" -> enters 10-min cooldown
  engine.dismissSuggestion(t);
  assert.equal(engine.getSnapshot(t).state, FocusEngine.STATES.COOLDOWN);

  // During cooldown, no new suggestion even if idle + blurred
  engine.updateContext({ windowFocused: false }, t + 3000);
  for (let i = 0; i < 60; i++) { t += 3000; engine.tick(t); }
  assert.equal(suggested, 1);

  // Advance past 600s cooldown and trigger #2
  t += 500000;
  engine.tick(t);
  engine.updateContext({ windowFocused: false }, t);
  for (let i = 0; i < 25; i++) { t += 3000; engine.tick(t); }
  assert.equal(suggested, 2);

  // Dismiss #2 -> even after cooldown expires, session cap (2 per 60m) prevents #3
  engine.dismissSuggestion(t);
  t += 700000;
  engine.updateContext({ windowFocused: false }, t);
  for (let i = 0; i < 25; i++) { t += 3000; engine.tick(t); }
  assert.equal(suggested, 2);
});

test('Phase 2: "Don\'t interrupt me" mutes suggestions for the rest of the session', () => {
  let suggested = 0;
  const engine = FocusEngine.createEngine({ mode: 'browser', graceSeconds: 30 }, {
    onSuggestionReady: () => { suggested++; }
  });
  let t = 100000;
  engine.startSession(t);
  engine.muteForSession(t + 1000);
  engine.updateContext({ windowFocused: false }, t + 2000);
  for (let i = 0; i < 40; i++) { t += 3000; engine.tick(t); }
  assert.equal(suggested, 0);
  assert.equal(engine.getSnapshot(t).state, FocusEngine.STATES.DISABLED);
});

test('Mode B regression: returning to focused window with ML face tracked resets timer and clears stale context shift', () => {
  let suggested = 0;
  const engine = FocusEngine.createEngine({ mode: 'camera', graceSeconds: 15 }, {
    onSuggestionReady: () => { suggested++; }
  });
  let t = 100000;
  engine.startSession(t);

  // Brief window blur (e.g., Chrome camera permission popup / tab switch) sets hadRecentContextShift and starts timer
  engine.updateContext({ windowFocused: false, visual: { available: true, likelyAway: true } }, t);
  t += 5000;
  let snap = engine.tick(t);
  assert.equal(snap.sustainedMs, 5000);
  assert.equal(snap.state, FocusEngine.STATES.POSSIBLE_DISENGAGEMENT);

  // Student clicks back into MindForge and looks straight at the ML Face Mesh camera
  engine.updateContext({ windowFocused: true, visual: { available: true, likelyAway: false } }, t + 1000);
  snap = engine.getSnapshot(t + 1000);
  assert.equal(snap.sustainedMs, 0);
  assert.equal(snap.state, FocusEngine.STATES.OBSERVING);
  assert.equal(snap.weakSignalActive, false);

  // Even reading quietly for 2 full minutes with ML face tracked NEVER triggers distraction
  for (let i = 0; i < 120; i++) {
    t += 1000;
    snap = engine.tick(t);
  }
  assert.equal(suggested, 0);
  assert.equal(snap.sustainedMs, 0);
  assert.equal(snap.state, FocusEngine.STATES.OBSERVING);
});
