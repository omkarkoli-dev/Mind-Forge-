/**
 * MINDFORGE V3 - Adaptive Focus Engine (Local Decision Engine)
 *
 * Pure, deterministic, local-only state machine for conservative focus support.
 * - Does NOT call Gemini, analytics, or any network endpoint.
 * - Does NOT access the camera directly (optional coarse visual signals can be
 *   fed in Phase 3 via updateSignals without changing the core state machine).
 * - Does NOT diagnose ADHD or compute a clinical attention score.
 *
 * Works in both browser (window.FocusDecisionEngine) and Node.js (module.exports).
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.FocusDecisionEngine = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const VALID_MODES = ['browser', 'camera', 'manual'];
  const VALID_INTERVENTIONS = ['ask', 'game', 'break', 'reminder', 'none'];
  const VALID_SENSITIVITIES = ['low', 'balanced', 'high'];

  const STATES = Object.freeze({
    DISABLED: 'disabled',
    OBSERVING: 'observing',
    TEMPORARILY_UNAVAILABLE: 'temporarily_unavailable',
    POSSIBLE_DISENGAGEMENT: 'possible_disengagement',
    SUGGESTION_SHOWN: 'suggestion_shown',
    COOLDOWN: 'cooldown'
  });

  // Responsive usability-testing defaults (NOT clinical thresholds)
  const SENSITIVITY_GRACE_SECONDS = Object.freeze({
    low: 35,
    balanced: 20,
    high: 15
  });

  const DEFAULT_FOCUS_PREFERENCES = Object.freeze({
    mode: 'browser',                  // Mode A (Privacy-first) is the default
    intervention: 'ask',              // Gentle student-controlled prompt / 20s quick game
    sensitivity: 'balanced',          // 'low' | 'balanced' | 'high'
    graceSeconds: 20,                 // 20s distraction timer before generating/opening reset game
    settlingSeconds: 8,               // Settling window after returning to a hidden tab
    cooldownSeconds: 120,             // 2-minute cooldown after dismiss/accept
    maxSuggestionsPerSession: 4,      // Max 4 automatic resets per 60-minute window
    sessionWindowSeconds: 3600        // 60-minute rolling window for suggestion cap
  });

  const DEFAULT_PRIVACY_CONSENT = Object.freeze({
    ageGroup: 'unset',                // 'unset' | 'under_18' | 'adult_18_plus'
    guardianConfirmed: false,         // Verifiable parent/guardian confirmation for under-18 users
    policyVersion: '1.0-IN',
    policyAcceptedAt: null,
    cameraOptInNoticeRead: false
  });

  /**
   * Normalize and sanitize focus preferences safely, preserving defaults for
   * existing users during migration and never silently enabling camera mode.
   */
  function normalizeFocusPreferences(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const mode = VALID_MODES.includes(src.mode) ? src.mode : DEFAULT_FOCUS_PREFERENCES.mode;
    const intervention = VALID_INTERVENTIONS.includes(src.intervention)
      ? src.intervention
      : DEFAULT_FOCUS_PREFERENCES.intervention;
    const sensitivity = VALID_SENSITIVITIES.includes(src.sensitivity)
      ? src.sensitivity
      : DEFAULT_FOCUS_PREFERENCES.sensitivity;

    const defaultGrace = SENSITIVITY_GRACE_SECONDS[sensitivity] || DEFAULT_FOCUS_PREFERENCES.graceSeconds;
    const graceSeconds = Number.isFinite(Number(src.graceSeconds))
      ? Math.max(10, Math.min(300, Math.round(Number(src.graceSeconds))))
      : defaultGrace;

    const settlingSeconds = Number.isFinite(Number(src.settlingSeconds))
      ? Math.max(5, Math.min(60, Math.round(Number(src.settlingSeconds))))
      : DEFAULT_FOCUS_PREFERENCES.settlingSeconds;

    const cooldownSeconds = Number.isFinite(Number(src.cooldownSeconds))
      ? Math.max(60, Math.min(3600, Math.round(Number(src.cooldownSeconds))))
      : DEFAULT_FOCUS_PREFERENCES.cooldownSeconds;

    const maxSuggestionsPerSession = Number.isFinite(Number(src.maxSuggestionsPerSession))
      ? Math.max(0, Math.min(10, Math.round(Number(src.maxSuggestionsPerSession))))
      : DEFAULT_FOCUS_PREFERENCES.maxSuggestionsPerSession;

    const sessionWindowSeconds = Number.isFinite(Number(src.sessionWindowSeconds))
      ? Math.max(300, Math.min(14400, Math.round(Number(src.sessionWindowSeconds))))
      : DEFAULT_FOCUS_PREFERENCES.sessionWindowSeconds;

    return {
      mode,
      intervention,
      sensitivity,
      graceSeconds,
      settlingSeconds,
      cooldownSeconds,
      maxSuggestionsPerSession,
      sessionWindowSeconds
    };
  }

  function normalizePrivacyConsent(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const validAges = ['unset', 'under_18', 'adult_18_plus'];
    const ageGroup = validAges.includes(src.ageGroup) ? src.ageGroup : DEFAULT_PRIVACY_CONSENT.ageGroup;
    return {
      ageGroup,
      guardianConfirmed: ageGroup === 'under_18' ? Boolean(src.guardianConfirmed) : false,
      policyVersion: typeof src.policyVersion === 'string' && src.policyVersion ? src.policyVersion : DEFAULT_PRIVACY_CONSENT.policyVersion,
      policyAcceptedAt: Number.isFinite(Number(src.policyAcceptedAt)) ? Number(src.policyAcceptedAt) : null,
      cameraOptInNoticeRead: Boolean(src.cameraOptInNoticeRead)
    };
  }

  /**
   * Create a new local Focus Decision Engine instance.
   * All time is passed in (or defaults to Date.now()) so tests can run deterministically.
   */
  function createEngine(initialPrefs, options) {
    const opts = options || {};
    let prefs = normalizeFocusPreferences(initialPrefs);
    const onStateChange = typeof opts.onStateChange === 'function' ? opts.onStateChange : null;
    const onSuggestionReady = typeof opts.onSuggestionReady === 'function' ? opts.onSuggestionReady : null;

    let sessionMuted = false;
    let sessionStarted = false;
    let state = (prefs.mode === 'manual' || prefs.intervention === 'none') ? STATES.DISABLED : STATES.OBSERVING;

    // Signals (strictly in-memory, never persisted or transmitted)
    const signals = {
      pageHidden: false,
      windowFocused: true,
      criticalTaskActive: false,
      audioPlaying: false,
      inLearningSurface: true,
      lastInteractionAt: 0,
      returnedVisibleAt: 0,
      hadRecentContextShift: false,
      // Optional Phase 3 coarse visual signal (null when Mode B is inactive)
      visual: null
    };

    // Timers and rolling counters
    let lastTickAt = 0;
    let sustainedMs = 0;
    let cooldownUntil = 0;
    let suggestionTimestamps = []; // timestamps within sessionWindowSeconds

    function emitState(prevState, reason, now) {
      if (prevState !== state && onStateChange) {
        try {
          onStateChange({
            previousState: prevState,
            state,
            reason,
            timestamp: now
          });
        } catch (e) { /* keep engine resilient */ }
      }
    }

    function setState(nextState, reason, now) {
      const prev = state;
      state = nextState;
      emitState(prev, reason, now);
    }

    function pruneSuggestionWindow(now) {
      const windowMs = prefs.sessionWindowSeconds * 1000;
      suggestionTimestamps = suggestionTimestamps.filter((ts) => (now - ts) < windowMs);
    }

    function isMonitoringAllowed() {
      if (sessionMuted) return false;
      if (prefs.mode === 'manual') return false;
      if (prefs.intervention === 'none') return false;
      if (prefs.maxSuggestionsPerSession <= 0) return false;
      return true;
    }

    function getGraceMs() {
      return prefs.graceSeconds * 1000;
    }

    function startSession(now) {
      const t = Number.isFinite(now) ? now : Date.now();
      sessionStarted = true;
      signals.lastInteractionAt = t;
      lastTickAt = t;
      sustainedMs = 0;
      if (!isMonitoringAllowed()) {
        setState(STATES.DISABLED, 'monitoring-disabled', t);
      } else if (signals.pageHidden || signals.criticalTaskActive || signals.audioPlaying) {
        setState(STATES.TEMPORARILY_UNAVAILABLE, 'context-paused', t);
      } else {
        setState(STATES.OBSERVING, 'session-started', t);
      }
      return getSnapshot(t);
    }

    function recordInteraction(kind, now) {
      const t = Number.isFinite(now) ? now : Date.now();
      signals.lastInteractionAt = t;
      signals.hadRecentContextShift = false;
      sustainedMs = 0;
      if (!sessionStarted) sessionStarted = true;
      lastTickAt = t;

      if (!isMonitoringAllowed()) {
        setState(STATES.DISABLED, 'monitoring-disabled', t);
        return getSnapshot(t);
      }

      if (state === STATES.POSSIBLE_DISENGAGEMENT) {
        setState(STATES.OBSERVING, 'student-reengaged:' + (kind || 'interaction'), t);
      }
      return getSnapshot(t);
    }

    function updateContext(patch, now) {
      const t = Number.isFinite(now) ? now : Date.now();
      const p = patch && typeof patch === 'object' ? patch : {};

      const wasHidden = signals.pageHidden;
      const wasFocused = signals.windowFocused;
      if (typeof p.pageHidden === 'boolean') signals.pageHidden = p.pageHidden;
      if (typeof p.windowFocused === 'boolean') {
        if (signals.windowFocused && !p.windowFocused) {
          signals.hadRecentContextShift = true;
        } else if (!wasFocused && p.windowFocused && !signals.pageHidden) {
          // Returning focus directly to MindForge clears stale blur shift immediately
          signals.hadRecentContextShift = false;
          signals.lastInteractionAt = t;
        }
        signals.windowFocused = p.windowFocused;
      }
      if (typeof p.criticalTaskActive === 'boolean') signals.criticalTaskActive = p.criticalTaskActive;
      if (typeof p.audioPlaying === 'boolean') signals.audioPlaying = p.audioPlaying;
      if (typeof p.inLearningSurface === 'boolean') signals.inLearningSurface = p.inLearningSurface;
      if (p.visual !== undefined) {
        signals.visual = p.visual;
        // When live ML camera confirms student is actively looking at the screen and window is focused,
        // clear stale context-shift flags & reset distraction counter immediately.
        if (
          prefs.mode === 'camera' &&
          signals.windowFocused &&
          !signals.pageHidden &&
          signals.visual &&
          signals.visual.available &&
          signals.visual.likelyAway === false
        ) {
          signals.hadRecentContextShift = false;
          signals.lastInteractionAt = t;
          if (sustainedMs > 0) {
            sustainedMs = 0;
            if (state === STATES.POSSIBLE_DISENGAGEMENT) {
              setState(STATES.OBSERVING, 'visual-focus-restored', t);
            }
          }
        }
      }

      // Transition from hidden -> visible starts a settling period and never counts hidden time
      if (wasHidden && !signals.pageHidden) {
        signals.returnedVisibleAt = t;
        signals.hadRecentContextShift = true;
        sustainedMs = 0;
        lastTickAt = t;
      }

      // Transition to hidden pauses/resets accumulation immediately
      if (!wasHidden && signals.pageHidden) {
        sustainedMs = 0;
        lastTickAt = t;
        if (isMonitoringAllowed() && state !== STATES.COOLDOWN) {
          setState(STATES.TEMPORARILY_UNAVAILABLE, 'page-hidden', t);
        }
      }

      if ((signals.criticalTaskActive || signals.audioPlaying) && isMonitoringAllowed() && state !== STATES.COOLDOWN && state !== STATES.SUGGESTION_SHOWN) {
        sustainedMs = 0;
        setState(STATES.TEMPORARILY_UNAVAILABLE, signals.audioPlaying ? 'audio-playing' : 'critical-task', t);
      }

      return getSnapshot(t);
    }

    function tick(now) {
      const t = Number.isFinite(now) ? now : Date.now();
      if (!lastTickAt) lastTickAt = t;
      const dt = Math.max(0, t - lastTickAt);
      lastTickAt = t;

      if (!isMonitoringAllowed()) {
        sustainedMs = 0;
        setState(STATES.DISABLED, 'monitoring-disabled', t);
        return getSnapshot(t);
      }

      if (!sessionStarted) {
        return getSnapshot(t);
      }

      // Never change state while suggestion is already visible (unless page became hidden -> keep suppressed/reset)
      if (state === STATES.SUGGESTION_SHOWN) {
        return getSnapshot(t);
      }

      // Check cooldown
      if (cooldownUntil > 0) {
        if (t < cooldownUntil) {
          sustainedMs = 0;
          if (state !== STATES.COOLDOWN) setState(STATES.COOLDOWN, 'cooldown-active', t);
          return getSnapshot(t);
        }
        cooldownUntil = 0;
        sustainedMs = 0;
        setState(STATES.OBSERVING, 'cooldown-ended', t);
      }

      // Respect per-session suggestion cap
      pruneSuggestionWindow(t);
      if (suggestionTimestamps.length >= prefs.maxSuggestionsPerSession) {
        sustainedMs = 0;
        if (state !== STATES.COOLDOWN) setState(STATES.COOLDOWN, 'session-cap-reached', t);
        return getSnapshot(t);
      }

      // Unsuitable contexts: hidden tab, critical task, active read-aloud audio, or non-learning screen
      if (signals.pageHidden || signals.criticalTaskActive || signals.audioPlaying || !signals.inLearningSurface) {
        sustainedMs = 0;
        if (state !== STATES.TEMPORARILY_UNAVAILABLE) {
          const why = signals.pageHidden
            ? 'page-hidden'
            : signals.audioPlaying
              ? 'audio-playing'
              : signals.criticalTaskActive
                ? 'critical-task'
                : 'outside-learning-surface';
          setState(STATES.TEMPORARILY_UNAVAILABLE, why, t);
        }
        return getSnapshot(t);
      }

      // Settling period after tab becomes visible again
      const settlingMs = prefs.settlingSeconds * 1000;
      if (signals.returnedVisibleAt > 0 && (t - signals.returnedVisibleAt) < settlingMs) {
        sustainedMs = 0;
        if (state !== STATES.TEMPORARILY_UNAVAILABLE) {
          setState(STATES.TEMPORARILY_UNAVAILABLE, 'settling-after-return', t);
        }
        return getSnapshot(t);
      }

      // Ready to observe
      if (state === STATES.TEMPORARILY_UNAVAILABLE) {
        setState(STATES.OBSERVING, 'context-available', t);
      }

      const idleMs = Math.max(0, t - (signals.lastInteractionAt || t));
      const graceMs = getGraceMs();

      // Conservative Mode A / Mode B signal combination:
      // 1. Short periods of inactivity (< 15s) NEVER accumulate.
      // 2. Reading quietly with window focused does NOT trigger at the base grace window;
      //    it requires either a context signal (window blur or tab return without re-engaging)
      //    OR optional Mode B visual disengagement signal (Phase 3), OR extended stillness (2.5x grace).
      const hasVisualFocus = Boolean(
        prefs.mode === 'camera' &&
        signals.visual &&
        signals.visual.available &&
        signals.visual.likelyAway === false
      );
      const hasVisualDisengagement = Boolean(
        prefs.mode === 'camera' &&
        signals.visual &&
        signals.visual.available &&
        signals.visual.likelyAway === true
      );
      const hasContextSignal = !signals.windowFocused || signals.hadRecentContextShift;

      const quietReadingThresholdMs = Math.round(graceMs * 2.5);

      let weakSignalActive = false;
      if (hasVisualFocus && signals.windowFocused) {
        // ML model actively sees student focused on screen -> never falsely count distraction
        signals.hadRecentContextShift = false;
        signals.lastInteractionAt = t;
        sustainedMs = 0;
        weakSignalActive = false;
        if (state === STATES.POSSIBLE_DISENGAGEMENT) {
          setState(STATES.OBSERVING, 'visual-focus-restored', t);
        }
      } else if (hasVisualDisengagement) {
        weakSignalActive = true;
      } else if (!signals.windowFocused) {
        weakSignalActive = true;
      } else if (hasContextSignal) {
        weakSignalActive = true;
      } else if (idleMs >= quietReadingThresholdMs) {
        weakSignalActive = true;
      }

      if (weakSignalActive) {
        sustainedMs += dt;
        if (state === STATES.OBSERVING && sustainedMs >= 1000) {
          setState(STATES.POSSIBLE_DISENGAGEMENT, 'distraction-timer-running', t);
        }
      } else {
        // Hysteresis decay so brief interruptions don't snap-trigger
        sustainedMs = Math.max(0, sustainedMs - dt * 2);
        if (state === STATES.POSSIBLE_DISENGAGEMENT && sustainedMs === 0) {
          setState(STATES.OBSERVING, 'distraction-cleared', t);
        }
      }

      if (sustainedMs >= graceMs) {
        setState(STATES.POSSIBLE_DISENGAGEMENT, 'sustained-weak-signals', t);
        // Immediately transition to suggestion_shown if a listener handles showing it
        suggestionTimestamps.push(t);
        sustainedMs = 0;
        setState(STATES.SUGGESTION_SHOWN, 'offering-student-choice', t);
        if (onSuggestionReady) {
          try {
            onSuggestionReady({
              intervention: prefs.intervention,
              mode: prefs.mode,
              timestamp: t
            });
          } catch (e) { /* keep engine resilient */ }
        }
      }

      return getSnapshot(t);
    }

    function dismissSuggestion(now) {
      const t = Number.isFinite(now) ? now : Date.now();
      sustainedMs = 0;
      signals.lastInteractionAt = t;
      signals.hadRecentContextShift = false;
      cooldownUntil = t + prefs.cooldownSeconds * 1000;
      setState(STATES.COOLDOWN, 'student-dismissed', t);
      return getSnapshot(t);
    }

    function acceptIntervention(action, now) {
      const t = Number.isFinite(now) ? now : Date.now();
      sustainedMs = 0;
      signals.lastInteractionAt = t;
      signals.hadRecentContextShift = false;
      cooldownUntil = t + prefs.cooldownSeconds * 1000;
      setState(STATES.COOLDOWN, 'student-accepted:' + (action || 'intervention'), t);
      return getSnapshot(t);
    }

    function muteForSession(now) {
      const t = Number.isFinite(now) ? now : Date.now();
      sessionMuted = true;
      sustainedMs = 0;
      setState(STATES.DISABLED, 'muted-for-session', t);
      return getSnapshot(t);
    }

    function unmuteForSession(now) {
      const t = Number.isFinite(now) ? now : Date.now();
      sessionMuted = false;
      if (isMonitoringAllowed()) {
        signals.lastInteractionAt = t;
        sustainedMs = 0;
        setState(STATES.OBSERVING, 'unmuted', t);
      }
      return getSnapshot(t);
    }

    function setPreferences(newPrefs, now) {
      const t = Number.isFinite(now) ? now : Date.now();
      prefs = normalizeFocusPreferences({ ...prefs, ...(newPrefs || {}) });
      sustainedMs = 0;
      if (!isMonitoringAllowed()) {
        setState(STATES.DISABLED, 'preferences-updated', t);
      } else if (state === STATES.DISABLED) {
        signals.lastInteractionAt = t;
        setState(STATES.OBSERVING, 'preferences-enabled', t);
      }
      return getSnapshot(t);
    }

    function getSnapshot(now) {
      const t = Number.isFinite(now) ? now : Date.now();
      pruneSuggestionWindow(t);
      return {
        state,
        preferences: { ...prefs },
        sessionMuted,
        sessionStarted,
        sustainedMs,
        graceMs: getGraceMs(),
        weakSignalActive: Boolean(
          !(prefs.mode === 'camera' && signals.windowFocused && signals.visual && signals.visual.available && signals.visual.likelyAway === false) &&
          ((prefs.mode === 'camera' && signals.visual && signals.visual.available && signals.visual.likelyAway === true) ||
          !signals.windowFocused ||
          signals.hadRecentContextShift)
        ),
        cooldownRemainingMs: cooldownUntil > t ? (cooldownUntil - t) : 0,
        suggestionsInWindow: suggestionTimestamps.length,
        maxSuggestionsPerSession: prefs.maxSuggestionsPerSession,
        pageHidden: signals.pageHidden,
        windowFocused: signals.windowFocused,
        criticalTaskActive: signals.criticalTaskActive,
        audioPlaying: signals.audioPlaying
      };
    }

    return {
      startSession,
      recordInteraction,
      updateContext,
      tick,
      dismissSuggestion,
      acceptIntervention,
      muteForSession,
      unmuteForSession,
      setPreferences,
      getSnapshot
    };
  }

  return {
    STATES,
    VALID_MODES,
    VALID_INTERVENTIONS,
    VALID_SENSITIVITIES,
    SENSITIVITY_GRACE_SECONDS,
    DEFAULT_FOCUS_PREFERENCES,
    DEFAULT_PRIVACY_CONSENT,
    normalizeFocusPreferences,
    normalizePrivacyConsent,
    createEngine
  };
});
