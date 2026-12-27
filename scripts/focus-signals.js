/**
 * MINDFORGE V3 - Focus Signals, Mode B Camera Orchestration & Check-in Controller (Phases 2, 3 & 4)
 *
 * Connects:
 * - Mode A browser signals (Page Visibility API, window focus, meaningful in-app interactions)
 * - Mode B optional on-device camera signals (ONLY after explicit user activation via #cameraConsentModal)
 * - Phase 4 student-controlled non-blocking check-in prompt (#focusCheckinPrompt) & return-to-learning flow
 *
 * Strict privacy guarantees:
 * - Camera stays off by default. Selecting Mode B card does NOT request camera permission.
 * - Camera stops immediately on Stop button, mode switch, tab hide, track revocation, or wipe.
 * - Zero network calls, zero Gemini payloads, zero analytics or telemetry logs.
 * - Never auto-opens a game or modal without an explicit student click.
 */

(function (window, document) {
  'use strict';

  const TICK_INTERVAL_MS = 3000;
  const LEARNING_TABS = new Set(['read', 'create', 'generate', 'gym']);

  let engine = null;
  let tickTimer = null;
  let currentTab = 'home';
  let promptVisible = false;
  let initialized = false;

  function getPrefsFromStorage() {
    if (window.StorageService && typeof window.StorageService.getFocusPreferences === 'function') {
      return window.StorageService.getFocusPreferences();
    }
    return window.FocusDecisionEngine
      ? { ...window.FocusDecisionEngine.DEFAULT_FOCUS_PREFERENCES }
      : { mode: 'browser', intervention: 'ask' };
  }

  function getConsentFromStorage() {
    if (window.StorageService && typeof window.StorageService.getPrivacyConsent === 'function') {
      return window.StorageService.getPrivacyConsent();
    }
    return { ageGroup: 'unset', guardianConfirmed: false };
  }

  function isAudioOrSpeechActive() {
    try {
      if (window.speechSynthesis && window.speechSynthesis.speaking) return true;
    } catch (e) { /* ignore */ }
    if (window.SpeechEngine && typeof window.SpeechEngine.isPlaying === 'function') {
      try { if (window.SpeechEngine.isPlaying()) return true; } catch (e) { /* ignore */ }
    }
    return false;
  }

  function isCriticalTaskActive() {
    if (document.body && document.body.classList.contains('modal-open')) return true;

    const micDots = document.querySelectorAll('.mic-live-indicator');
    for (let i = 0; i < micDots.length; i++) {
      const style = window.getComputedStyle(micDots[i]);
      if (style && style.display !== 'none' && style.visibility !== 'hidden') return true;
    }

    const loadingIds = ['gymVivaLoading', 'gymLateralLoading', 'scanStatusBox', 'genLoadingBox', 'createLoadingBox'];
    for (let i = 0; i < loadingIds.length; i++) {
      const node = document.getElementById(loadingIds[i]);
      if (node) {
        const style = window.getComputedStyle(node);
        if (style && style.display !== 'none' && style.visibility !== 'hidden') return true;
      }
    }

    return false;
  }

  /* ------------------------------------------------------------------------ */
  /* Mode B Camera UI Status & Explicit Opt-In Controls (Phase 3)             */
  /* ------------------------------------------------------------------------ */

  function updateCameraStatusUI(statusInfo) {
    const isActive = Boolean(statusInfo && statusInfo.active);
    const banner = document.getElementById('cameraActiveBanner');
    const btnStart = document.getElementById('btnStartCameraFocus');
    const btnStop = document.getElementById('btnStopCameraFocus');
    const statusText = document.getElementById('cameraFocusStatusText');

    if (banner) {
      banner.style.display = isActive ? 'inline-flex' : 'none';
      banner.setAttribute('aria-hidden', String(!isActive));
    }
    if (btnStart) btnStart.style.display = isActive ? 'none' : '';
    if (btnStop) btnStop.style.display = isActive ? '' : 'none';

    if (statusText) {
      if (isActive) {
        statusText.textContent = 'Camera-assisted focus is on (local on-device only; nothing is recorded or uploaded).';
      } else if (statusInfo && statusInfo.reason === 'permission-denied') {
        statusText.textContent = 'Camera permission was declined. MindForge fell back to Privacy-first (Mode A).';
      } else if (statusInfo && statusInfo.reason === 'camera-not-found') {
        statusText.textContent = 'No camera was found on this device. Using Privacy-first (Mode A).';
      } else if (statusInfo && statusInfo.reason === 'camera-in-use') {
        statusText.textContent = 'Camera is in use by another app. Using Privacy-first (Mode A).';
      } else if (statusInfo && statusInfo.reason === 'unsupported-browser') {
        statusText.textContent = 'This browser does not support camera access here. Using Privacy-first (Mode A).';
      } else if (statusInfo && statusInfo.reason === 'track-ended') {
        statusText.textContent = 'Camera access ended. MindForge fell back to Privacy-first (Mode A).';
      } else if (statusInfo && statusInfo.reason === 'page-hidden') {
        statusText.textContent = 'Camera stopped automatically because the tab was hidden. Start it again whenever you like.';
      } else {
        statusText.textContent = 'Camera is currently off. Choosing this card alone will not turn your camera on.';
      }
    }
  }

  function fallbackToModeA(reasonMessage) {
    if (window.StorageService && typeof window.StorageService.saveFocusPreferences === 'function') {
      window.StorageService.saveFocusPreferences({ mode: 'browser' });
    }
    if (engine) {
      engine.setPreferences({ mode: 'browser' });
      engine.updateContext({ visual: null });
    }
    if (reasonMessage && window.UI && typeof window.UI.toast === 'function') {
      window.UI.toast(reasonMessage, { type: 'info' });
    }
  }

  async function startCameraAssistedMode() {
    if (window.MINDFORGE_FEATURES && window.MINDFORGE_FEATURES.cameraModeOptInEnabled === false) {
      fallbackToModeA('Camera-assisted mode is currently disabled by site settings. Using Privacy-first (Mode A).');
      return { ok: false, reason: 'feature-disabled' };
    }
    if (!window.FocusCameraProvider) return { ok: false, reason: 'unavailable' };

    // Indian DPDP Act 2023 guardrail for under-18 learners
    const consent = getConsentFromStorage();
    if (consent.ageGroup === 'under_18' && !consent.guardianConfirmed) {
      if (window.UI && typeof window.UI.toast === 'function') {
        window.UI.toast('For learners under 18, please confirm parent/guardian consent in My profile -> 4. Focus & Privacy first.', { type: 'warn' });
      }
      return { ok: false, reason: 'guardian-consent-required' };
    }

    // Persist Mode B selection only upon explicit activation
    if (window.StorageService && typeof window.StorageService.saveFocusPreferences === 'function') {
      window.StorageService.saveFocusPreferences({ mode: 'camera' });
    }
    if (engine) engine.setPreferences({ mode: 'camera' });

    const res = await window.FocusCameraProvider.start({
      onSignal: (visualSignal) => {
        if (engine) engine.updateContext({ visual: visualSignal });
      },
      onStatus: (info) => {
        updateCameraStatusUI(info);
        if (!info.active && ['permission-denied', 'camera-not-found', 'camera-in-use', 'unsupported-browser', 'insecure-context', 'track-ended', 'camera-error'].includes(info.reason)) {
          fallbackToModeA('Camera-assisted mode could not stay active. Switched safely to Privacy-first (Mode A).');
        }
      }
    });

    if (!res.ok) {
      updateCameraStatusUI({ active: false, reason: res.reason });
      fallbackToModeA('Camera access unavailable (' + res.reason + '). Continuing with Privacy-first (Mode A).');
      return res;
    }

    updateCameraStatusUI({ active: true, reason: 'started', detectorKind: res.detectorKind });
    if (window.UI && typeof window.UI.toast === 'function') {
      window.UI.toast('Camera-assisted focus is on (local on-device only). Press Stop camera anytime.', { type: 'success' });
    }
    return res;
  }

  function stopCameraAssistedMode(reason) {
    if (window.FocusCameraProvider) {
      window.FocusCameraProvider.stop(reason || 'user-stopped');
    }
    if (engine) engine.updateContext({ visual: null });
    updateCameraStatusUI({ active: false, reason: reason || 'user-stopped' });
  }

  /* ------------------------------------------------------------------------ */
  /* Non-Blocking Check-in Prompt (Phase 4)                                   */
  /* ------------------------------------------------------------------------ */

  function hideCheckinPrompt() {
    const prompt = document.getElementById('focusCheckinPrompt');
    if (prompt) {
      prompt.classList.remove('active');
      prompt.setAttribute('aria-hidden', 'true');
    }
    promptVisible = false;
  }

  function showCheckinPrompt(detail) {
    if (document.hidden || isCriticalTaskActive()) return;
    const prompt = document.getElementById('focusCheckinPrompt');
    if (!prompt) return;

    const intervention = (detail && detail.intervention) || 'ask';
    if (intervention === 'none') return;

    const titleEl = document.getElementById('focusCheckinTitle');
    const descEl = document.getElementById('focusCheckinDesc');
    const btnGame = document.getElementById('btnFocusSuggestGame');
    const btnBreak = document.getElementById('btnFocusSuggestBreak');
    const btnExplain = document.getElementById('btnFocusSuggestExplain');
    const btnContinue = document.getElementById('btnFocusSuggestContinue');

    if (titleEl && descEl) {
      if (intervention === 'break') {
        titleEl.textContent = 'Need a quick breather?';
        descEl.textContent = 'A short two-minute brain break is ready whenever you want one.';
      } else if (intervention === 'reminder') {
        titleEl.textContent = 'Gentle focus check-in';
        descEl.textContent = 'Take a calm breath. Continue learning whenever you are ready.';
      } else if (intervention === 'game') {
        titleEl.textContent = 'Would a quick mini-game help?';
        descEl.textContent = 'Try a short, calm topic check or keep learning at your own pace.';
      } else {
        titleEl.textContent = 'Would a quick reset help?';
        descEl.textContent = 'Choose what would help you continue learning.';
      }
    }

    if (btnGame) btnGame.style.display = (intervention === 'ask' || intervention === 'game') ? '' : 'none';
    if (btnBreak) btnBreak.style.display = (intervention === 'ask' || intervention === 'break') ? '' : 'none';
    if (btnExplain) btnExplain.style.display = (intervention === 'ask' || intervention === 'reminder') ? '' : 'none';
    if (btnContinue) btnContinue.textContent = "I'm focused, continue";

    prompt.classList.add('active');
    prompt.setAttribute('aria-hidden', 'false');
    promptVisible = true;
  }

  function syncContextToEngine() {
    if (!engine) return;
    engine.updateContext({
      pageHidden: Boolean(document.hidden),
      windowFocused: typeof document.hasFocus === 'function' ? document.hasFocus() : true,
      criticalTaskActive: isCriticalTaskActive(),
      audioPlaying: isAudioOrSpeechActive(),
      inLearningSurface: LEARNING_TABS.has(currentTab)
    });
  }

  function handleMeaningfulInteraction(kind) {
    if (!engine || promptVisible) return;
    engine.recordInteraction(kind);
  }

  function bindControls() {
    // Check-in prompt buttons
    const btnGame = document.getElementById('btnFocusSuggestGame');
    const btnBreak = document.getElementById('btnFocusSuggestBreak');
    const btnExplain = document.getElementById('btnFocusSuggestExplain');
    const btnContinue = document.getElementById('btnFocusSuggestContinue');
    const btnMute = document.getElementById('btnFocusSuggestMute');
    const btnClose = document.getElementById('btnFocusCheckinClose');

    if (btnGame) {
      btnGame.addEventListener('click', () => {
        hideCheckinPrompt();
        if (engine) engine.acceptIntervention('game');
        if (window.FocusInterventionController) {
          window.FocusInterventionController.captureCurrentContext();
          window.FocusInterventionController.openMiniGame();
        }
      });
    }

    if (btnBreak) {
      btnBreak.addEventListener('click', () => {
        hideCheckinPrompt();
        if (engine) engine.acceptIntervention('break');
        if (window.FocusInterventionController) {
          window.FocusInterventionController.openBrainBreakWithReturn();
        } else {
          const trigger = document.getElementById('btnTriggerBreak');
          if (trigger) trigger.click();
        }
      });
    }

    if (btnExplain) {
      btnExplain.addEventListener('click', () => {
        hideCheckinPrompt();
        if (engine) engine.acceptIntervention('explain');
        if (window.FocusInterventionController) {
          window.FocusInterventionController.openExplainAgain();
        }
      });
    }

    if (btnContinue) {
      btnContinue.addEventListener('click', () => {
        hideCheckinPrompt();
        if (engine) engine.dismissSuggestion();
      });
    }

    if (btnClose) {
      btnClose.addEventListener('click', () => {
        hideCheckinPrompt();
        if (engine) engine.dismissSuggestion();
      });
    }

    if (btnMute) {
      btnMute.addEventListener('click', () => {
        hideCheckinPrompt();
        if (engine) engine.muteForSession();
        if (window.UI && typeof window.UI.toast === 'function') {
          window.UI.toast('Focus check-ins paused for this session. You can change this anytime in My profile.', { type: 'info' });
        }
      });
    }

    // Mode B Camera explicit start / pre-permission modal / stop controls
    const btnStartCam = document.getElementById('btnStartCameraFocus');
    const btnStopCam = document.getElementById('btnStopCameraFocus');
    const btnTopbarStopCam = document.getElementById('btnTopbarStopCamera');
    const camConsentModal = document.getElementById('cameraConsentModal');
    const btnCloseCamConsent = document.getElementById('btnCloseCameraConsentModal');
    const btnCancelCamConsent = document.getElementById('btnCancelCameraConsent');
    const btnConfirmCamConsent = document.getElementById('btnConfirmCameraConsent');

    if (btnStartCam) {
      btnStartCam.addEventListener('click', (e) => {
        e.stopPropagation();
        if (camConsentModal && window.UI && typeof window.UI.openModal === 'function') {
          window.UI.openModal(camConsentModal);
        } else {
          startCameraAssistedMode();
        }
      });
    }

    const closeCamConsent = () => {
      if (camConsentModal && window.UI && typeof window.UI.closeModal === 'function') {
        window.UI.closeModal(camConsentModal);
      }
    };
    if (btnCloseCamConsent) btnCloseCamConsent.addEventListener('click', closeCamConsent);
    if (btnCancelCamConsent) btnCancelCamConsent.addEventListener('click', closeCamConsent);
    if (btnConfirmCamConsent) {
      btnConfirmCamConsent.addEventListener('click', async () => {
        closeCamConsent();
        if (window.StorageService && typeof window.StorageService.savePrivacyConsent === 'function') {
          window.StorageService.savePrivacyConsent({ cameraOptInNoticeRead: true });
        }
        await startCameraAssistedMode();
      });
    }

    if (btnStopCam) {
      btnStopCam.addEventListener('click', (e) => {
        e.stopPropagation();
        stopCameraAssistedMode('user-stopped');
        if (window.UI && typeof window.UI.toast === 'function') {
          window.UI.toast('Camera stopped. All video tracks released.', { type: 'info' });
        }
      });
    }

    if (btnTopbarStopCam) {
      btnTopbarStopCam.addEventListener('click', () => {
        stopCameraAssistedMode('user-stopped');
        if (window.UI && typeof window.UI.toast === 'function') {
          window.UI.toast('Camera stopped. All video tracks released.', { type: 'info' });
        }
      });
    }
  }

  function init() {
    if (initialized || !window.FocusDecisionEngine) return;
    if (window.MINDFORGE_FEATURES && window.MINDFORGE_FEATURES.adaptiveFocusEnabled === false) return;
    initialized = true;

    const initialPrefs = getPrefsFromStorage();
    engine = window.FocusDecisionEngine.createEngine(initialPrefs, {
      onStateChange: (info) => {
        if (info.state === window.FocusDecisionEngine.STATES.TEMPORARILY_UNAVAILABLE && info.reason === 'page-hidden') {
          hideCheckinPrompt();
        }
        window.dispatchEvent(new CustomEvent('mindforge:focusstate', { detail: info }));
      },
      onSuggestionReady: (detail) => {
        showCheckinPrompt(detail);
      }
    });

    if (window.StorageService && typeof window.StorageService.getActiveTab === 'function') {
      currentTab = String(window.StorageService.getActiveTab() || 'tab-home').replace('tab-', '');
    }

    engine.startSession();
    syncContextToEngine();
    bindControls();
    updateCameraStatusUI({ active: false });

    // 1. Page Visibility API — also releases Mode B camera immediately when hidden
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        hideCheckinPrompt();
        if (window.FocusCameraProvider && window.FocusCameraProvider.getState().active) {
          stopCameraAssistedMode('page-hidden');
        }
      }
      syncContextToEngine();
    });

    // 2. Window focus / blur
    window.addEventListener('blur', () => syncContextToEngine());
    window.addEventListener('focus', () => syncContextToEngine());

    // 3. MindForge tab navigation
    document.addEventListener('mindforge:tabchange', (e) => {
      currentTab = (e && e.detail && e.detail.tab) || 'home';
      handleMeaningfulInteraction('tab-change');
      syncContextToEngine();
    });

    // 4. Meaningful in-app interactions (NO keystroke logging, NO text capture)
    let lastScrollAt = 0;
    window.addEventListener('scroll', () => {
      const now = Date.now();
      if (now - lastScrollAt > 1500) {
        lastScrollAt = now;
        handleMeaningfulInteraction('scroll');
      }
    }, { passive: true });

    const mainEl = document.getElementById('mainContent');
    if (mainEl) {
      mainEl.addEventListener('pointerdown', () => handleMeaningfulInteraction('pointer'), { passive: true });
      let lastKeySignalAt = 0;
      mainEl.addEventListener('keydown', () => {
        const now = Date.now();
        if (now - lastKeySignalAt > 2000) {
          lastKeySignalAt = now;
          handleMeaningfulInteraction('input-activity');
        }
      }, { passive: true });
    }

    // 5. Profile updates (switching from Mode B to Mode A or Manual stops camera immediately)
    window.addEventListener('brainProfileUpdated', () => {
      const updated = getPrefsFromStorage();
      if (updated.mode !== 'camera' && window.FocusCameraProvider && window.FocusCameraProvider.getState().active) {
        stopCameraAssistedMode('mode-switched');
      }
      if (engine) {
        engine.setPreferences(updated);
        if (updated.mode === 'manual' || updated.intervention === 'none') {
          hideCheckinPrompt();
        }
      }
    });

    window.addEventListener('mindforgeDataWiped', () => {
      hideCheckinPrompt();
      stopCameraAssistedMode('data-wiped');
      if (engine) engine.setPreferences(window.FocusDecisionEngine.DEFAULT_FOCUS_PREFERENCES);
    });

    // 6. Lightweight periodic evaluation tick
    tickTimer = window.setInterval(() => {
      syncContextToEngine();
      engine.tick();
    }, TICK_INTERVAL_MS);
  }

  const FocusSignalsController = {
    init,
    getSnapshot: () => (engine ? engine.getSnapshot() : null),
    recordInteraction: (kind) => handleMeaningfulInteraction(kind),
    startCameraAssistedMode,
    stopCameraAssistedMode,
    showCheckinPrompt,
    hideCheckinPrompt,
    muteForSession: () => {
      hideCheckinPrompt();
      return engine ? engine.muteForSession() : null;
    },
    unmuteForSession: () => (engine ? engine.unmuteForSession() : null),
    dismissPrompt: () => {
      hideCheckinPrompt();
      return engine ? engine.dismissSuggestion() : null;
    },
    destroy: () => {
      if (tickTimer) {
        clearInterval(tickTimer);
        tickTimer = null;
      }
      hideCheckinPrompt();
      stopCameraAssistedMode('destroyed');
      initialized = false;
    }
  };

  window.FocusSignalsController = FocusSignalsController;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window, document);
