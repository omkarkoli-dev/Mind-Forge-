/**
 * MINDFORGE V3 - Focus Signals, Mode B Camera Preview & 20s Distraction Timer Controller
 *
 * Connects:
 * - Mode A browser signals (Page Visibility API, window focus, meaningful in-app interactions)
 * - Mode B optional on-device camera signals + live local preview window (#cameraPreviewWidget)
 * - Live distraction countdown timer (0s -> 20s) in both camera widget and floating pill
 * - Background pre-generation of a topic-matched mini-game during distraction so it opens instantly at 20s
 * - Return-to-learning context preservation without ever recording or uploading video
 *
 * Strict privacy guarantees:
 * - Camera stays off by default. Selecting Mode B card does NOT request camera permission.
 * - Camera stops immediately on Stop button, mode switch, tab hide, track revocation, or wipe.
 * - Zero network calls for focus/camera data, zero video uploads, zero telemetry logs.
 */

(function (window, document) {
  'use strict';

  const TICK_INTERVAL_MS = 1000;
  const PRE_GEN_AT_MS = 6000;
  const LEARNING_TABS = new Set(['home', 'read', 'create', 'generate', 'gym']);

  let engine = null;
  let tickTimer = null;
  let currentTab = 'home';
  let promptVisible = false;
  let initialized = false;
  let lastVisualSignal = null;
  let preGenDoneForEpisode = false;

  function getPrefsFromStorage() {
    if (window.StorageService && typeof window.StorageService.getFocusPreferences === 'function') {
      return window.StorageService.getFocusPreferences();
    }
    return window.FocusDecisionEngine
      ? { ...window.FocusDecisionEngine.DEFAULT_FOCUS_PREFERENCES }
      : { mode: 'browser', intervention: 'ask', graceSeconds: 20 };
  }

  function getConsentFromStorage() {
    if (window.StorageService && typeof window.StorageService.getPrivacyConsent === 'function') {
      return window.StorageService.getPrivacyConsent();
    }
    return { ageGroup: 'unset', guardianConfirmed: false };
  }

  function getCurrentTopicTitle() {
    const lessonSelect = document.getElementById('lessonSelect');
    if (lessonSelect && lessonSelect.selectedOptions && lessonSelect.selectedOptions[0]) {
      const txt = String(lessonSelect.selectedOptions[0].textContent || '').trim();
      if (txt) return txt;
    }
    return 'Active Learning';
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
  /* Live Camera Preview Window & Tracking Overlay                            */
  /* ------------------------------------------------------------------------ */

  function drawTrackingOverlay(signal) {
    const canvas = document.getElementById('cameraPreviewOverlay');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width || 240;
    const h = canvas.height || 180;
    ctx.clearRect(0, 0, w, h);

    if (!signal) return;

    let color = '#5FB38A'; // calm green (tracked)
    if (!signal.available) color = '#94A3B8'; // muted slate (dark / covered)
    else if (signal.calibrating) color = '#6EA2FF'; // soft blue (calibrating)
    else if (signal.likelyAway || (signal.awayStreak && signal.awayStreak > 0)) color = '#E3A020'; // amber (checking / away)

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;

    if (signal.faceBox) {
      const x = signal.faceBox.x * w;
      const y = signal.faceBox.y * h;
      const bw = signal.faceBox.width * w;
      const bh = signal.faceBox.height * h;
      const r = Math.min(10, bw / 5, bh / 5);

      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(x, y, bw, bh, r);
      } else {
        ctx.rect(x, y, bw, bh);
      }
      ctx.stroke();

      // Subtle corner brackets for visual clarity
      ctx.globalAlpha = 0.95;
      ctx.lineWidth = 3;
      const cl = Math.min(14, bw * 0.25, bh * 0.25);
      ctx.beginPath();
      ctx.moveTo(x, y + cl); ctx.lineTo(x, y); ctx.lineTo(x + cl, y);
      ctx.moveTo(x + bw - cl, y); ctx.lineTo(x + bw, y); ctx.lineTo(x + bw, y + cl);
      ctx.moveTo(x, y + bh - cl); ctx.lineTo(x, y + bh); ctx.lineTo(x + cl, y + bh);
      ctx.moveTo(x + bw - cl, y + bh); ctx.lineTo(x + bw, y + bh); ctx.lineTo(x + bw, y + bh - cl);
      ctx.stroke();
    } else {
      // Guide oval for smart-presence / no-face state
      ctx.setLineDash([7, 6]);
      ctx.beginPath();
      ctx.ellipse(w * 0.5, h * 0.48, w * 0.30, h * 0.38, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Draw live face tracking dots and soft connecting mesh lines (strictly in-memory)
    if (Array.isArray(signal.trackPoints) && signal.trackPoints.length > 0) {
      const pts = signal.trackPoints;
      // Connecting mesh for our 10-point face contour when present
      if (pts.length === 10 && pts[0].kind === 'crown') {
        const edges = [
          [0, 4], [0, 5], [4, 9], [5, 9],
          [1, 2], [1, 3], [2, 3], [3, 7],
          [6, 7], [7, 8]
        ];
        ctx.globalAlpha = 0.42;
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = color;
        ctx.beginPath();
        edges.forEach(([a, b]) => {
          ctx.moveTo(pts[a].x * w, pts[a].y * h);
          ctx.lineTo(pts[b].x * w, pts[b].y * h);
        });
        ctx.stroke();
      }

      pts.forEach((pt) => {
        const px = pt.x * w;
        const py = pt.y * h;
        const isEyeOrNose = pt.kind === 'eye' || pt.kind === 'nose' || pt.kind === 'iris';
        ctx.globalAlpha = 0.28;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(px, py, isEyeOrNose ? 5.5 : 4.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = 0.98;
        ctx.fillStyle = isEyeOrNose ? '#EAF5EE' : color;
        ctx.beginPath();
        ctx.arc(px, py, pt.kind === 'iris' ? 3.2 : (isEyeOrNose ? 2.5 : 2.1), 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = color;
        ctx.lineWidth = 1.1;
        ctx.stroke();
      });
    }
    // Draw detected mobile phone bounding box (mirrored cleanly with upright label)
    if (signal.phoneBox) {
      const pb = signal.phoneBox;
      const px = pb.x * w;
      const py = pb.y * h;
      const pw = pb.width * w;
      const ph = pb.height * h;
      ctx.globalAlpha = 0.95;
      ctx.strokeStyle = '#E06060';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(px, py, pw, ph);
      ctx.setLineDash([]);

      // Draw upright tag on mirrored canvas
      const label = signal.phoneConfidence ? `Phone ${signal.phoneConfidence}%` : 'Phone';
      ctx.save();
      ctx.font = 'bold 11px sans-serif';
      const tw = ctx.measureText(label).width + 8;
      const lx = Math.max(2, Math.min(w - tw - 2, px));
      const ly = py > 18 ? py - 18 : Math.min(h - 18, py + 4);
      ctx.fillStyle = '#C0455A';
      ctx.fillRect(lx, ly, tw, 16);
      ctx.translate(lx + tw / 2, ly + 12);
      ctx.scale(-1, 1);
      ctx.fillStyle = '#FAF6EA';
      ctx.textAlign = 'center';
      ctx.fillText(label, 0, 0);
      ctx.restore();
    }

    ctx.restore();
  }

  function updateCameraStatusUI(statusInfo) {
    const isActive = Boolean(statusInfo && statusInfo.active);
    const banner = document.getElementById('cameraActiveBanner');
    const preview = document.getElementById('cameraPreviewWidget');
    const btnStart = document.getElementById('btnStartCameraFocus');
    const btnStop = document.getElementById('btnStopCameraFocus');
    const statusText = document.getElementById('cameraFocusStatusText');
    const detectorBadge = document.getElementById('cameraDetectorKind');

    if (banner) {
      banner.style.display = isActive ? 'inline-flex' : 'none';
      banner.setAttribute('aria-hidden', String(!isActive));
    }
    if (preview) {
      preview.classList.toggle('active', isActive);
      preview.setAttribute('aria-hidden', String(!isActive));
      if (!isActive) {
        preview.classList.remove('is-away', 'is-unavailable');
        drawTrackingOverlay(null);
      }
    }
    if (detectorBadge && statusInfo && statusInfo.detectorKind) {
      if (statusInfo.detectorKind === 'mediapipe-face-and-phone') {
        detectorBadge.textContent = 'ML Face + Sleep + Phone';
      } else if (statusInfo.detectorKind === 'mediapipe-face-landmarker') {
        detectorBadge.textContent = 'ML Face + Sleep';
      } else if (statusInfo.detectorKind === 'native-face-detector') {
        detectorBadge.textContent = 'Face tracking';
      } else {
        detectorBadge.textContent = 'Presence tracking';
      }
    }
    if (btnStart) btnStart.style.display = isActive ? 'none' : '';
    if (btnStop) btnStop.style.display = isActive ? '' : 'none';

    if (statusText) {
      if (isActive) {
        statusText.textContent = 'Camera-assisted focus is on. See the small live window in the corner (local only; nothing is recorded or uploaded).';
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

  function updateDistractionTimerUI(snap) {
    const camWidget = document.getElementById('cameraPreviewWidget');
    const camStateEl = document.getElementById('cameraTrackingState');
    const camTimerRow = document.getElementById('cameraDistractionRow');
    const camTimerText = document.getElementById('cameraDistractionText');
    const camTimerFill = document.getElementById('cameraDistractionFill');
    const camDot = document.getElementById('cameraPreviewDot');

    const floatPill = document.getElementById('focusDistractionTimer');
    const floatText = document.getElementById('focusDistractionText');
    const floatFill = document.getElementById('focusDistractionFill');

    const camActive = Boolean(window.FocusCameraProvider && window.FocusCameraProvider.getState().active);
    const sustainedMs = (snap && snap.sustainedMs) || 0;
    const graceMs = (snap && snap.graceMs) || 20000;
    const graceSec = Math.max(1, Math.round(graceMs / 1000));
    const elapsedSec = Math.min(graceSec, Math.floor(sustainedMs / 1000));
    const pct = Math.max(0, Math.min(100, Math.round((sustainedMs / graceMs) * 100)));
    const isCounting = sustainedMs >= 1000;
    const sig = lastVisualSignal;

    // 1. Update camera preview widget diagnostics & timer
    if (camWidget && camActive) {
      const away = Boolean(isCounting || (sig && sig.available && sig.likelyAway));
      const unavailable = Boolean(sig && !sig.available);
      camWidget.classList.toggle('is-away', away);
      camWidget.classList.toggle('is-unavailable', unavailable);

      if (camDot) {
        camDot.classList.toggle('is-away', away);
        camDot.classList.toggle('is-unavailable', unavailable);
      }

      if (camStateEl) {
        if (isCounting) {
          camStateEl.textContent = (sig && sig.statusLabel) ? sig.statusLabel : 'Away from focus';
        } else if (sig && sig.statusLabel) {
          camStateEl.textContent = sig.statusLabel;
        } else {
          camStateEl.textContent = 'Tracking active';
        }
      }

      if (camTimerRow && camTimerText && camTimerFill) {
        if (isCounting) {
          camTimerRow.classList.add('active');
          const secPad = String(elapsedSec).padStart(2, '0');
          const catPrefix = (sig && sig.category === 'phone')
            ? 'Phone'
            : (sig && sig.category === 'sleep')
              ? 'Sleepy'
              : 'Distracted';
          camTimerText.textContent = `${catPrefix}: ${secPad}s / ${graceSec}s`;
          camTimerFill.style.width = `${pct}%`;
        } else if (snap && snap.cooldownRemainingMs > 0) {
          const cdSec = Math.ceil(snap.cooldownRemainingMs / 1000);
          camTimerRow.classList.remove('active');
          camTimerText.textContent = `Reset paused · ${cdSec}s cooldown`;
          camTimerFill.style.width = '0%';
        } else {
          camTimerRow.classList.remove('active');
          camTimerText.textContent = `Focused · Game in ${graceSec}s if away`;
          camTimerFill.style.width = '0%';
        }
      }
    }

    // 2. Standalone floating timer pill (shown in Mode A or when camera widget is minimized)
    const camMinimized = Boolean(camWidget && camWidget.classList.contains('minimized'));
    const showFloat = isCounting && (!camActive || camMinimized) && !document.hidden;
    if (floatPill) {
      floatPill.classList.toggle('active', showFloat);
      floatPill.setAttribute('aria-hidden', String(!showFloat));
      if (showFloat && floatText && floatFill) {
        const secPad = String(elapsedSec).padStart(2, '0');
        floatText.textContent = `Distracted ${secPad}s / ${graceSec}s — mini-game soon`;
        floatFill.style.width = `${pct}%`;
      }
    }
  }

  function maybePreGenerateGame(snap) {
    if (!snap || preGenDoneForEpisode) return;
    if (snap.sustainedMs < PRE_GEN_AT_MS) return;
    const pref = snap.preferences || {};
    if (pref.intervention === 'none' || pref.intervention === 'break' || pref.intervention === 'reminder') return;

    preGenDoneForEpisode = true;
    const topic = getCurrentTopicTitle();
    if (window.GameDataAdapter && window.FocusGameRunner && typeof window.FocusGameRunner.peekNextRotatingGameId === 'function') {
      const nextGameId = window.FocusGameRunner.peekNextRotatingGameId();
      if (nextGameId) {
        window.GameDataAdapter.getPack(topic, nextGameId, 'easy', 'en').catch(() => {});
        return;
      }
    }
    if (window.FocusGameService && typeof window.FocusGameService.getGameContent === 'function') {
      window.FocusGameService.getGameContent({
        topicTitle: topic,
        templateId: 'multiple-choice',
        difficulty: 'easy',
        language: 'en',
        forceRegenerate: false
      }).catch(() => {});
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
    lastVisualSignal = null;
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

    const consent = getConsentFromStorage();
    if (consent.ageGroup === 'under_18' && !consent.guardianConfirmed) {
      if (window.UI && typeof window.UI.toast === 'function') {
        window.UI.toast('For learners under 18, please confirm parent/guardian consent in My profile -> 4. Focus & Privacy first.', { type: 'warn' });
      }
      return { ok: false, reason: 'guardian-consent-required' };
    }

    if (window.StorageService && typeof window.StorageService.saveFocusPreferences === 'function') {
      window.StorageService.saveFocusPreferences({ mode: 'camera' });
    }
    if (engine) engine.setPreferences({ mode: 'camera' });

    const res = await window.FocusCameraProvider.start({
      onSignal: (visualSignal) => {
        lastVisualSignal = visualSignal;
        drawTrackingOverlay(visualSignal);
        if (engine) {
          engine.updateContext({ visual: visualSignal });
          const snap = engine.getSnapshot();
          if (snap && snap.sustainedMs === 0) preGenDoneForEpisode = false;
          updateDistractionTimerUI(snap);
        } else {
          updateDistractionTimerUI(null);
        }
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

    // Close My profile modal so the learner immediately sees the live preview window on their study screen
    const profileModal = document.getElementById('profileModal');
    if (profileModal && profileModal.classList.contains('active') && window.UI && typeof window.UI.closeModal === 'function') {
      window.UI.closeModal(profileModal);
    }

    updateCameraStatusUI({ active: true, reason: 'started', detectorKind: res.detectorKind });
    if (window.UI && typeof window.UI.toast === 'function') {
      window.UI.toast('Camera-assisted focus is on. Distraction timer triggers a quick game in 20s.', { type: 'success' });
    }
    return res;
  }

  function stopCameraAssistedMode(reason) {
    if (window.FocusCameraProvider) {
      window.FocusCameraProvider.stop(reason || 'user-stopped');
    }
    lastVisualSignal = null;
    preGenDoneForEpisode = false;
    if (engine) engine.updateContext({ visual: null });
    updateCameraStatusUI({ active: false, reason: reason || 'user-stopped' });
    updateDistractionTimerUI(engine ? engine.getSnapshot() : null);
  }

  /* ------------------------------------------------------------------------ */
  /* Check-in Prompt & 20-Second Auto-Game Launch                             */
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
    const intervention = (detail && detail.intervention) || 'ask';
    if (intervention === 'none') return;

    preGenDoneForEpisode = false;

    const sigCat = lastVisualSignal && lastVisualSignal.category;

    // Sleep check offers a calm 2-minute stretch/break prompt (plus option to play a game)
    if (sigCat === 'sleep' && (intervention === 'game' || intervention === 'ask')) {
      const prompt = document.getElementById('focusCheckinPrompt');
      if (prompt) {
        const titleEl = document.getElementById('focusCheckinTitle');
        const descEl = document.getElementById('focusCheckinDesc');
        const btnGame = document.getElementById('btnFocusSuggestGame');
        const btnBreak = document.getElementById('btnFocusSuggestBreak');
        const btnExplain = document.getElementById('btnFocusSuggestExplain');
        const btnContinue = document.getElementById('btnFocusSuggestContinue');
        if (titleEl) titleEl.textContent = 'Getting sleepy?';
        if (descEl) descEl.textContent = 'A quick 2-minute stretch break or energizing mini-game can help reset your focus.';
        if (btnGame) btnGame.style.display = '';
        if (btnBreak) btnBreak.style.display = '';
        if (btnExplain) btnExplain.style.display = 'none';
        if (btnContinue) btnContinue.textContent = "I'm awake, continue";
        prompt.classList.add('active');
        prompt.setAttribute('aria-hidden', 'false');
        promptVisible = true;
        return;
      }
    }

    // For 'game' and default 'ask', open the pre-generated quick mini-game right at 20s!
    if ((intervention === 'game' || intervention === 'ask') && window.FocusInterventionController) {
      hideCheckinPrompt();
      if (engine) engine.acceptIntervention('game');
      updateDistractionTimerUI(engine ? engine.getSnapshot() : null);
      window.FocusInterventionController.captureCurrentContext();
      window.FocusInterventionController.openMiniGame(undefined, { autoLaunch: true });
      if (window.UI && typeof window.UI.toast === 'function') {
        window.UI.toast('Welcome back — here is a quick mini-game on your topic. Close anytime to continue.', { type: 'info' });
      }
      return;
    }

    const prompt = document.getElementById('focusCheckinPrompt');
    if (!prompt) return;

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
      } else {
        titleEl.textContent = 'Gentle focus check-in';
        descEl.textContent = 'Take a calm breath. Continue learning whenever you are ready.';
      }
    }

    if (btnGame) btnGame.style.display = '';
    if (btnBreak) btnBreak.style.display = intervention === 'break' ? '' : 'none';
    if (btnExplain) btnExplain.style.display = '';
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
    preGenDoneForEpisode = false;
    engine.recordInteraction(kind);
    updateDistractionTimerUI(engine.getSnapshot());
  }

  function bindControls() {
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
        preGenDoneForEpisode = false;
        if (engine) engine.dismissSuggestion();
        updateDistractionTimerUI(engine ? engine.getSnapshot() : null);
      });
    }

    if (btnClose) {
      btnClose.addEventListener('click', () => {
        hideCheckinPrompt();
        preGenDoneForEpisode = false;
        if (engine) engine.dismissSuggestion();
        updateDistractionTimerUI(engine ? engine.getSnapshot() : null);
      });
    }

    if (btnMute) {
      btnMute.addEventListener('click', () => {
        hideCheckinPrompt();
        preGenDoneForEpisode = false;
        if (engine) engine.muteForSession();
        updateDistractionTimerUI(engine ? engine.getSnapshot() : null);
        if (window.UI && typeof window.UI.toast === 'function') {
          window.UI.toast('Focus check-ins paused for this session. You can change this anytime in My profile.', { type: 'info' });
        }
      });
    }

    // Floating distraction timer "I'm here" reset button
    const btnTimerHere = document.getElementById('btnFocusTimerHere');
    if (btnTimerHere) {
      btnTimerHere.addEventListener('click', () => {
        preGenDoneForEpisode = false;
        if (engine) engine.recordInteraction('timer-ack');
        updateDistractionTimerUI(engine ? engine.getSnapshot() : null);
      });
    }

    // Camera preview window controls (minimize / recalibrate / stop)
    const camWidget = document.getElementById('cameraPreviewWidget');
    const btnCamMin = document.getElementById('btnCameraMinimize');
    const btnCamRecal = document.getElementById('btnCameraRecalibrate');
    const btnCamStop = document.getElementById('btnCameraPreviewStop');

    if (btnCamMin && camWidget) {
      btnCamMin.addEventListener('click', () => {
        const min = camWidget.classList.toggle('minimized');
        btnCamMin.textContent = min ? '+' : '−';
        btnCamMin.setAttribute('aria-label', min ? 'Expand camera preview' : 'Minimize camera preview');
        btnCamMin.setAttribute('title', min ? 'Expand preview' : 'Minimize preview');
        updateDistractionTimerUI(engine ? engine.getSnapshot() : null);
      });
    }

    if (btnCamRecal) {
      btnCamRecal.addEventListener('click', () => {
        if (window.FocusCameraProvider) window.FocusCameraProvider.recalibrate();
        preGenDoneForEpisode = false;
        if (engine) engine.recordInteraction('recalibrate');
        if (window.UI && typeof window.UI.toast === 'function') {
          window.UI.toast('Camera baseline reset to your current seat position.', { type: 'info' });
        }
      });
    }

    const stopWithToast = (e) => {
      if (e) e.stopPropagation();
      stopCameraAssistedMode('user-stopped');
      if (window.UI && typeof window.UI.toast === 'function') {
        window.UI.toast('Camera stopped. All video tracks released.', { type: 'info' });
      }
    };

    if (btnCamStop) btnCamStop.addEventListener('click', stopWithToast);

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

    if (btnStopCam) btnStopCam.addEventListener('click', stopWithToast);
    if (btnTopbarStopCam) btnTopbarStopCam.addEventListener('click', stopWithToast);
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
    updateDistractionTimerUI(engine.getSnapshot());

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        hideCheckinPrompt();
        if (window.FocusCameraProvider && window.FocusCameraProvider.getState().active) {
          stopCameraAssistedMode('page-hidden');
        }
      }
      syncContextToEngine();
      updateDistractionTimerUI(engine.getSnapshot());
    });

    window.addEventListener('blur', () => {
      syncContextToEngine();
      updateDistractionTimerUI(engine.getSnapshot());
    });
    window.addEventListener('focus', () => {
      syncContextToEngine();
      updateDistractionTimerUI(engine.getSnapshot());
    });

    document.addEventListener('mindforge:tabchange', (e) => {
      currentTab = (e && e.detail && e.detail.tab) || 'home';
      handleMeaningfulInteraction('tab-change');
      syncContextToEngine();
    });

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
        updateDistractionTimerUI(engine.getSnapshot());
      }
    });

    window.addEventListener('mindforgeDataWiped', () => {
      hideCheckinPrompt();
      stopCameraAssistedMode('data-wiped');
      if (engine) engine.setPreferences(window.FocusDecisionEngine.DEFAULT_FOCUS_PREFERENCES);
      updateDistractionTimerUI(engine ? engine.getSnapshot() : null);
    });

    tickTimer = window.setInterval(() => {
      syncContextToEngine();
      const snap = engine.tick();
      maybePreGenerateGame(snap);
      updateDistractionTimerUI(snap);
    }, TICK_INTERVAL_MS);
  }

  const FocusSignalsController = {
    init,
    getSnapshot: () => (engine ? engine.getSnapshot() : null),
    recordInteraction: (kind) => handleMeaningfulInteraction(kind),
    startCameraAssistedMode,
    stopCameraAssistedMode,
    updateCameraOverlay: drawTrackingOverlay,
    updateDistractionTimerUI,
    getCurrentTopicTitle,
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
