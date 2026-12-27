/**
 * MINDFORGE - Main Application Controller
 * Manages 3-Tab Navigation, Anti-Burnout Pacer Engine, 
 * Brain Profile Calibration Modal, and Live Scotopic Overlays.
 */

(function (window, document) {
  'use strict';

  // Session Pacer Constants
  const PACER_SESSION_DURATION_SEC = 20 * 60; // 20 minutes (BDA Anti-Burnout threshold)
  const BREAK_DURATION_SEC = 2 * 60;          // 2 minutes restorative break
  const THEMES_LIST = ['cream', 'yellow', 'mint', 'sky', 'dark-comfort'];

  // Application State
  const state = {
    sessionSeconds: 0,
    sessionInterval: null,
    breakSeconds: 0,
    breakInterval: null,
    breathingPhaseInterval: null,
    currentLessonId: 'photosynthesis',
    currentLessonData: null,
    rulerActive: false,
    mouseY: 0,
    allLessonWords: [],
    // Phase 3 state
    activePodcastLines: [],
    activeMermaidSyntax: '',
    flowchartZoom: 1.0,
    scanImageBase64: null,
    isDemoScanSample: false,
    scanBusy: false,
    isVoiceListening: false
  };

  /**
   * DOM Elements Cache
   */
  let dom = {};

  // ---- small shared helpers ------------------------------------------------
  function toast(message, type) {
    if (window.UI && window.UI.toast) window.UI.toast(message, { type: type || 'info' });
    else console.log('[MindForge]', message);
  }

  function setIcon(el, name) {
    if (window.UI && window.UI.setIcon) window.UI.setIcon(el, name);
  }

  // Open a dialog through the shared modal manager (focus trap, Esc, backdrop). `cleanup` runs once on close.
  function openDialog(el, cleanup) {
    if (!el) return;
    if (window.UI) window.UI.openModal(el, { onClose: cleanup });
    else el.classList.add('active');
  }

  function closeDialog(el) {
    if (!el) return;
    if (window.UI) window.UI.closeModal(el);
    else el.classList.remove('active');
  }

  function initDomReferences() {
    dom = {
      // Header & Pacer
      pacerBar: document.getElementById('pacerBar'),
      sessionStatusText: document.getElementById('sessionStatusText'),
      btnTriggerBreak: document.getElementById('btnTriggerBreak'),
      btnOpenProfileModal: document.getElementById('btnOpenProfileModal'),
      apiKeyBadge: document.getElementById('apiKeyBadge'),
      brandLogoLink: document.getElementById('brandLogoLink'),
      topbarBrandLink: document.getElementById('topbarBrandLink'),
      mainContent: document.getElementById('mainContent'),

      // Home (front page)
      homeGreeting: document.getElementById('homeGreeting'),
      homeLead: document.getElementById('homeLead'),
      homeContinueTitle: document.getElementById('homeContinueTitle'),
      homeContinueSub: document.getElementById('homeContinueSub'),
      btnHomeContinueLabel: document.getElementById('btnHomeContinueLabel'),
      homeStatFocus: document.getElementById('homeStatFocus'),
      homeStatBreaks: document.getElementById('homeStatBreaks'),
      homeStatVivas: document.getElementById('homeStatVivas'),
      homeStatSketches: document.getElementById('homeStatSketches'),
      homeStatBadges: document.getElementById('homeStatBadges'),
      homeNextText: document.getElementById('homeNextText'),
      btnHomeNext: document.getElementById('btnHomeNext'),
      btnHomeNextLabel: document.getElementById('btnHomeNextLabel'),
      homeAiChip: document.getElementById('homeAiChip'),
      homeAiText: document.getElementById('homeAiText'),
      btnHomeProfile: document.getElementById('btnHomeProfile'),

      // Quick Controls & Dyslexia Transformer Toolbar
      quickThemeBtns: document.querySelectorAll('[data-quick-theme]'),
      btnQuickRuler: document.getElementById('btnQuickRuler'),
      rulerToggleLabel: document.getElementById('rulerToggleLabel'),
      btnQuickFont: document.getElementById('btnQuickFont'),
      fontToggleLabel: document.getElementById('fontToggleLabel'),
      btnQuickThemeCycle: document.getElementById('btnQuickThemeCycle'),
      themeToggleLabel: document.getElementById('themeToggleLabel'),
      btnToggleBionic: document.getElementById('btnToggleBionic'),
      bionicToggleLabel: document.getElementById('bionicToggleLabel'),
      btnToggleSyllables: document.getElementById('btnToggleSyllables'),
      syllablesToggleLabel: document.getElementById('syllablesToggleLabel'),

      // Bimodal Audio Karaoke Bar
      audioKaraokeBar: document.getElementById('audioKaraokeBar'),
      btnKaraokePlay: document.getElementById('btnKaraokePlay'),
      karaokePlayIcon: document.getElementById('karaokePlayIcon'),
      karaokePlayLabel: document.getElementById('karaokePlayLabel'),
      btnKaraokeStop: document.getElementById('btnKaraokeStop'),
      speedChips: document.querySelectorAll('.speed-chip-btn'),
      audioStatusPill: document.getElementById('audioStatusPill'),
      audioWaveDot: document.getElementById('audioWaveDot'),
      audioStatusText: document.getElementById('audioStatusText'),

      // Tabs
      tabBtns: {
        'tab-home': document.getElementById('tabBtnHome'),
        'tab-read': document.getElementById('tabBtnRead'),
        'tab-create': document.getElementById('tabBtnCreate'),
        'tab-generate': document.getElementById('tabBtnGenerate'),
        'tab-gym': document.getElementById('tabBtnGym')
      },
      panels: {
        'tab-home': document.getElementById('panelHome'),
        'tab-read': document.getElementById('panelRead'),
        'tab-create': document.getElementById('panelCreate'),
        'tab-generate': document.getElementById('panelGenerate'),
        'tab-gym': document.getElementById('panelGym')
      },

      // Zero-Typing Smart Input Bar
      btnOpenScannerModal: document.getElementById('btnOpenScannerModal'),
      btnOpenVoiceModal: document.getElementById('btnOpenVoiceModal'),
      btnOpenPasteModal: document.getElementById('btnOpenPasteModal'),

      // Reader Section
      lessonSelect: document.getElementById('lessonSelect'),
      customLessonsOptGroup: document.getElementById('customLessonsOptGroup'),
      btnDeleteLesson: document.getElementById('btnDeleteLesson'),
      btnTestApiKey: document.getElementById('btnTestApiKey'),
      apiKeyTestResult: document.getElementById('apiKeyTestResult'),
      readerCategory: document.getElementById('readerCategory'),
      readerTitle: document.getElementById('readerTitle'),
      readerSummary: document.getElementById('readerSummary'),
      readerReadingTime: document.getElementById('readerReadingTime'),
      readerDiagramNoteBox: document.getElementById('readerDiagramNoteBox'),
      readerDiagramNoteText: document.getElementById('readerDiagramNoteText'),
      readerContentArea: document.getElementById('readerContentArea'),
      readerKeyPointsList: document.getElementById('readerKeyPointsList'),

      // 2-Person Hinglish Podcast Player
      podcastPlayerCard: document.getElementById('podcastPlayerCard'),
      btnPodcastPlay: document.getElementById('btnPodcastPlay'),
      podcastPlayIcon: document.getElementById('podcastPlayIcon'),
      podcastPlayLabel: document.getElementById('podcastPlayLabel'),
      btnPodcastPause: document.getElementById('btnPodcastPause'),
      btnPodcastStop: document.getElementById('btnPodcastStop'),
      btnPodcastPrev: document.getElementById('btnPodcastPrev'),
      btnPodcastNext: document.getElementById('btnPodcastNext'),
      podcastStatusBadge: document.getElementById('podcastStatusBadge'),
      btnGeneratePodcastCustom: document.getElementById('btnGeneratePodcastCustom'),
      podcastDialogueFeed: document.getElementById('podcastDialogueFeed'),

      // 1-Click Visual Flowchart
      flowchartCard: document.getElementById('flowchartCard'),
      btnRefreshFlowchart: document.getElementById('btnRefreshFlowchart'),
      btnToggleMermaidCode: document.getElementById('btnToggleMermaidCode'),
      btnZoomInFlowchart: document.getElementById('btnZoomInFlowchart'),
      btnZoomOutFlowchart: document.getElementById('btnZoomOutFlowchart'),
      btnResetFlowchart: document.getElementById('btnResetFlowchart'),
      btnCopyMermaid: document.getElementById('btnCopyMermaid'),
      flowchartViewport: document.getElementById('flowchartViewport'),
      flowchartCodeBox: document.getElementById('flowchartCodeBox'),

      // Scanner Modal
      scannerModal: document.getElementById('scannerModal'),
      btnScanModalClose: document.getElementById('btnScanModalClose'),
      scanFileInput: document.getElementById('scanFileInput'),
      scanDropzone: document.getElementById('scanDropzone'),
      btnBrowseScanFile: document.getElementById('btnBrowseScanFile'),
      btnLoadDemoScanImage: document.getElementById('btnLoadDemoScanImage'),
      scanPreviewWrapper: document.getElementById('scanPreviewWrapper'),
      scanPreviewImg: document.getElementById('scanPreviewImg'),
      scanFileName: document.getElementById('scanFileName'),
      btnRemoveScanImg: document.getElementById('btnRemoveScanImg'),
      scanManualTextInput: document.getElementById('scanManualTextInput'),
      scanStatusBox: document.getElementById('scanStatusBox'),
      scanStatusText: document.getElementById('scanStatusText'),
      scanProgressBar: document.getElementById('scanProgressBar'),
      btnCancelScan: document.getElementById('btnCancelScan'),
      btnExecuteScan: document.getElementById('btnExecuteScan'),
      scannerKeyBadge: document.getElementById('scannerKeyBadge'),
      btnScannerOpenKeyModal: document.getElementById('btnScannerOpenKeyModal'),
      btnScannerGoToPaste: document.getElementById('btnScannerGoToPaste'),

      // Voice Search Modal
      voiceSearchModal: document.getElementById('voiceSearchModal'),
      btnVoiceModalClose: document.getElementById('btnVoiceModalClose'),
      btnVoiceMicLarge: document.getElementById('btnVoiceMicLarge'),
      voiceMicIcon: document.getElementById('voiceMicIcon'),
      voiceMicStatusPrompt: document.getElementById('voiceMicStatusPrompt'),
      voiceSearchInput: document.getElementById('voiceSearchInput'),
      btnClearVoiceInput: document.getElementById('btnClearVoiceInput'),
      voiceTranscriptBox: document.getElementById('voiceTranscriptBox'),
      voicePlaceholderText: document.getElementById('voicePlaceholderText'),
      voiceSampleChips: document.querySelectorAll('.voice-sample-chip'),
      btnCancelVoiceSearch: document.getElementById('btnCancelVoiceSearch'),
      btnSubmitVoiceSearch: document.getElementById('btnSubmitVoiceSearch'),

      // Paste / Import Custom Text Modal
      pasteTextModal: document.getElementById('pasteTextModal'),
      btnPasteModalClose: document.getElementById('btnPasteModalClose'),
      btnCancelPasteModal: document.getElementById('btnCancelPasteModal'),
      btnUploadTextFile: document.getElementById('btnUploadTextFile'),
      customTextFileInput: document.getElementById('customTextFileInput'),
      btnLoadSampleRamNotes: document.getElementById('btnLoadSampleRamNotes'),
      btnClearCustomText: document.getElementById('btnClearCustomText'),
      customTextTitle: document.getElementById('customTextTitle'),
      customTextCategory: document.getElementById('customTextCategory'),
      customTextInput: document.getElementById('customTextInput'),
      customTextWordCount: document.getElementById('customTextWordCount'),
      customTextReadTime: document.getElementById('customTextReadTime'),
      customTextParaCount: document.getElementById('customTextParaCount'),
      btnSubmitCustomText: document.getElementById('btnSubmitCustomText'),

      // Reading Ruler Overlay
      readingRulerOverlay: document.getElementById('readingRulerOverlay'),
      rulerTopMask: document.getElementById('rulerTopMask'),
      rulerHighlightBar: document.getElementById('rulerHighlightBar'),
      rulerBottomMask: document.getElementById('rulerBottomMask'),

      // Calibration Modal
      profileModal: document.getElementById('profileModal'),
      btnCloseProfileModal: document.getElementById('btnCloseProfileModal'),
      themeCards: document.querySelectorAll('.theme-card'),
      fontCardLexend: document.getElementById('fontCardLexend'),
      fontCardOpenDyslexic: document.getElementById('fontCardOpenDyslexic'),
      sliderFontSize: document.getElementById('sliderFontSize'),
      labelFontSizeVal: document.getElementById('labelFontSizeVal'),
      sliderLetterSpacing: document.getElementById('sliderLetterSpacing'),
      labelLetterSpacingVal: document.getElementById('labelLetterSpacingVal'),
      sliderLineHeight: document.getElementById('sliderLineHeight'),
      labelLineHeightVal: document.getElementById('labelLineHeightVal'),
      sliderWordSpacing: document.getElementById('sliderWordSpacing'),
      labelWordSpacingVal: document.getElementById('labelWordSpacingVal'),
      previewSentence: document.getElementById('previewSentence'),
      inputGeminiApiKey: document.getElementById('inputGeminiApiKey'),
      chkApiKeySessionOnly: document.getElementById('chkApiKeySessionOnly'),
      btnToggleApiKeyVisibility: document.getElementById('btnToggleApiKeyVisibility'),
      btnClearApiKey: document.getElementById('btnClearApiKey'),
      siteAccessPinGroup: document.getElementById('siteAccessPinGroup'),
      siteAccessPinBadge: document.getElementById('siteAccessPinBadge'),
      inputSiteAccessPin: document.getElementById('inputSiteAccessPin'),
      btnClearAccessPin: document.getElementById('btnClearAccessPin'),
      btnWipeAllData: document.getElementById('btnWipeAllData'),
      btnResetDefaults: document.getElementById('btnResetDefaults'),
      btnSaveProfile: document.getElementById('btnSaveProfile'),
      focusModeCards: document.querySelectorAll('.focus-mode-card'),
      selectFocusIntervention: document.getElementById('selectFocusIntervention'),
      selectFocusSensitivity: document.getElementById('selectFocusSensitivity'),
      selectUserAgeGroup: document.getElementById('selectUserAgeGroup'),
      guardianConsentRow: document.getElementById('guardianConsentRow'),
      chkGuardianConsent: document.getElementById('chkGuardianConsent'),
      dpdpConsentStatus: document.getElementById('dpdpConsentStatus'),
      btnOpenPrivacyModal: document.getElementById('btnOpenPrivacyModal'),
      btnHomePrivacy: document.getElementById('btnHomePrivacy'),
      privacyPolicyModal: document.getElementById('privacyPolicyModal'),
      btnClosePrivacyModal: document.getElementById('btnClosePrivacyModal'),
      btnAcceptPrivacyModal: document.getElementById('btnAcceptPrivacyModal'),

      // Brain Break Modal
      breakModal: document.getElementById('breakModal'),
      btnCloseBreakModal: document.getElementById('btnCloseBreakModal'),
      btnResumeStudy: document.getElementById('btnResumeStudy'),
      breathingPhaseText: document.getElementById('breathingPhaseText'),
      breakTimerProgress: document.getElementById('breakTimerProgress')
    };
  }

  // -------------------------------------------------------------------
  // 1. ANTI-BURNOUT PACER ENGINE (Non-ticking, calm, 20-minute cycle)
  // -------------------------------------------------------------------
  function initPacerEngine() {
    state.sessionSeconds = 0;
    updatePacerUI();

    if (state.sessionInterval) clearInterval(state.sessionInterval);

    state.sessionInterval = setInterval(() => {
      state.sessionSeconds += 1;
      updatePacerUI();

      // Trigger automatic break at 20-minute threshold
      if (state.sessionSeconds >= PACER_SESSION_DURATION_SEC) {
        clearInterval(state.sessionInterval);
        triggerBrainBreak(true);
      }
    }, 1000);
  }

  function updatePacerUI() {
    if (!dom.pacerBar) return;
    const progressPercent = Math.min(100, (state.sessionSeconds / PACER_SESSION_DURATION_SEC) * 100);
    dom.pacerBar.style.width = `${progressPercent}%`;

    if (dom.pacerBar.parentElement) {
      dom.pacerBar.parentElement.setAttribute('aria-valuenow', String(Math.round(progressPercent)));
    }

    // No countdown numbers on purpose: a ticking clock raises anxiety.
    const isWarm = progressPercent >= 75;
    dom.pacerBar.classList.toggle('is-warm', isWarm);
    if (dom.sessionStatusText) dom.sessionStatusText.classList.toggle('is-warm', isWarm);

    if (state.sessionSeconds >= PACER_SESSION_DURATION_SEC) {
      dom.pacerBar.classList.add('pulsing');
      if (dom.sessionStatusText) dom.sessionStatusText.textContent = 'Time for a break';
    } else {
      dom.pacerBar.classList.remove('pulsing');
      if (dom.sessionStatusText) dom.sessionStatusText.textContent = 'Pacer on';
    }
  }

  function triggerBrainBreak(isAuto = false) {
    if (!dom.breakModal || dom.breakModal.classList.contains('active')) return;
    openDialog(dom.breakModal, closeBrainBreak);

    // Increment study stats
    if (window.StorageService) {
      window.StorageService.incrementStat('breaksTaken', 1);
      window.StorageService.incrementStat('totalFocusMinutes', Math.round(state.sessionSeconds / 60));
    }

    // Start 2-minute break countdown & breathing orb guidance
    startBreakCountdown();
    startBreathingCycleGuide();
  }

  function closeBrainBreak() {
    if (!dom.breakModal) return;
    // Still open: close through the manager, which calls this function again once closed.
    if (dom.breakModal.classList.contains('active')) { closeDialog(dom.breakModal); return; }

    if (state.breakInterval) clearInterval(state.breakInterval);
    if (state.breathingPhaseInterval) clearInterval(state.breathingPhaseInterval);

    // Reset and restart the 20-minute session pacer
    initPacerEngine();
  }

  function startBreakCountdown() {
    state.breakSeconds = 0;
    updateBreakTimerDisplay();

    if (state.breakInterval) clearInterval(state.breakInterval);

    state.breakInterval = setInterval(() => {
      state.breakSeconds += 1;
      updateBreakTimerDisplay();

      if (state.breakSeconds >= BREAK_DURATION_SEC) {
        clearInterval(state.breakInterval);
        if (dom.breathingPhaseText) {
          dom.breathingPhaseText.textContent = 'Break complete. Your mind is recharged.';
        }
      }
    }, 1000);
  }

  function updateBreakTimerDisplay() {
    if (!dom.breakTimerProgress) return;
    const m = Math.floor(state.breakSeconds / 60).toString().padStart(2, '0');
    const s = (state.breakSeconds % 60).toString().padStart(2, '0');
    dom.breakTimerProgress.textContent = `${m}:${s} / 02:00`;
  }

  function startBreathingCycleGuide() {
    const phases = [
      'Breathe in gently through your nose...',
      'Hold calmly. Feel the quiet.',
      'Breathe out slowly and let the tension go...'
    ];
    let phaseIndex = 0;
    if (dom.breathingPhaseText) {
      dom.breathingPhaseText.textContent = phases[0];
    }

    if (state.breathingPhaseInterval) clearInterval(state.breathingPhaseInterval);

    state.breathingPhaseInterval = setInterval(() => {
      phaseIndex = (phaseIndex + 1) % phases.length;
      if (dom.breathingPhaseText && state.breakSeconds < BREAK_DURATION_SEC) {
        dom.breathingPhaseText.textContent = phases[phaseIndex];
      }
    }, 4000);
  }

  // -------------------------------------------------------------------
  // 2. NAVIGATION: 3 BIG COLOR-CODED TABS
  // -------------------------------------------------------------------
  function switchTab(tabId) {
    const validTabs = ['tab-home', 'tab-read', 'tab-create', 'tab-generate', 'tab-gym'];
    if (!validTabs.includes(tabId)) tabId = 'tab-home';

    // Stop all audio (reader, podcast, microphone) when switching tabs
    if (window.SpeechEngine) {
      if (typeof window.SpeechEngine.stopAll === 'function') window.SpeechEngine.stopAll();
      else if (window.SpeechEngine.stop) window.SpeechEngine.stop();
    }

    // Update Tab Buttons
    Object.keys(dom.tabBtns).forEach((id) => {
      const btn = dom.tabBtns[id];
      const panel = dom.panels[id];
      if (!btn || !panel) return;

      if (id === tabId) {
        btn.classList.add('active');
        btn.setAttribute('aria-selected', 'true');
        btn.setAttribute('tabindex', '0');
        panel.classList.add('active');
      } else {
        btn.classList.remove('active');
        btn.setAttribute('aria-selected', 'false');
        btn.setAttribute('tabindex', '-1');
        panel.classList.remove('active');
      }
    });

    if (window.StorageService) {
      window.StorageService.setActiveTab(tabId);
    }
    if (tabId === 'tab-read') state.returning = true;     // once they open a lesson, Home says "Continue"
    if (tabId === 'tab-home') renderHome();

    window.dispatchEvent(new CustomEvent('tabChanged', { detail: { tabId } }));
    document.dispatchEvent(new CustomEvent('mindforge:tabchange', { detail: { tab: tabId.replace('tab-', '') } }));
    try {
      // Short addresses (#read, #create, #gym) that match no element id, so the browser never jumps to a section on load.
      // Home keeps a clean address with no hash at all.
      if (tabId === 'tab-home') {
        if (window.location.hash) window.history.replaceState(null, '', window.location.pathname + window.location.search);
      } else {
        const short = '#' + tabId.replace('tab-', '');
        if (window.location.hash !== short) window.history.replaceState(null, '', short);
      }
    } catch (e) { /* file:// or sandboxed */ }
  }

  // -------------------------------------------------------------------
  // 2B. HOME: the front page
  // -------------------------------------------------------------------

  /** Switch space, scroll to the top and put keyboard focus at the start of the page. */
  function goTo(tabId) {
    switchTab(tabId);
    window.scrollTo(0, 0);
    if (dom.mainContent) dom.mainContent.focus({ preventScroll: true });
  }

  function plainMinutes(value) {
    const n = Math.max(0, Math.round(Number(value) || 0));
    if (n < 60) return n + ' min';
    const h = Math.floor(n / 60);
    const m = n % 60;
    return m ? `${h} h ${m} min` : `${h} h`;
  }

  function currentLessonLabel() {
    const id = state.currentLessonId;
    if (dom.lessonSelect && id) {
      const opt = Array.from(dom.lessonSelect.options).find((o) => o.value === id);
      if (opt && opt.textContent.trim()) return opt.textContent.trim();
    }
    const demo = window.DemoData && window.DemoData.lessons && window.DemoData.lessons[id];
    return demo ? demo.title : 'Photosynthesis: the green leaf factory';
  }

  /** One calm suggestion, picked from what the student has already done. */
  function pickNextStep(stats, badgeCount) {
    if (!state.returning) {
      return { text: 'Next: start with the sample lesson and press play to hear it read aloud.', label: 'Start reading', tab: 'tab-read' };
    }
    if (!stats.completedVivas) {
      return { text: 'Next: explain your lesson out loud in an oral viva. It is marked on ideas, never on spelling.', label: 'Try an oral viva', tab: 'tab-gym', sub: 'subtabGymViva' };
    }
    if (!stats.createdSketches) {
      return { text: 'Next: speak or sketch an idea and turn it into a structured report.', label: 'Open Create', tab: 'tab-create' };
    }
    if (!badgeCount) {
      return { text: 'Next: fix a broken system or trace a tricky letter to earn your first badge.', label: 'Open Brain gym', tab: 'tab-gym', sub: 'subtabGymLateral' };
    }
    return { text: 'Next: try another lesson, or scan a page from your own textbook.', label: 'Open Read', tab: 'tab-read' };
  }

  function renderHome() {
    if (!dom.homeGreeting) return;
    const store = window.StorageService;
    const stats = store ? store.getStats() : {};
    const badgeCount = store ? store.getBadges().length : 0;

    const hour = new Date().getHours();
    dom.homeGreeting.textContent = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

    dom.homeContinueTitle.textContent = currentLessonLabel();
    if (state.returning) {
      dom.homeLead.textContent = 'Pick up where you left off, or start something new.';
      dom.homeContinueSub.textContent = 'Your lesson is ready, with the spacing and colours you chose.';
      dom.btnHomeContinueLabel.textContent = 'Continue reading';
    } else {
      dom.homeLead.textContent = 'Read without the strain. Show what you know.';
      dom.homeContinueSub.textContent = 'A short sample lesson. Press play and each word lights up as it is read aloud.';
      dom.btnHomeContinueLabel.textContent = 'Start the sample lesson';
    }

    dom.homeStatFocus.textContent = plainMinutes(stats.totalFocusMinutes);
    dom.homeStatBreaks.textContent = String(stats.breaksTaken || 0);
    dom.homeStatVivas.textContent = String(stats.completedVivas || 0);
    dom.homeStatSketches.textContent = String(stats.createdSketches || 0);
    dom.homeStatBadges.textContent = String(badgeCount);

    state.homeNext = pickNextStep(stats, badgeCount);
    dom.homeNextText.textContent = state.homeNext.text;
    dom.btnHomeNextLabel.textContent = state.homeNext.label;

    updateHomeStatus();
  }

  /** Why the AI is off, in words the site owner can act on. Students on a hosted site get the short version. */
  function demoExplanation(st) {
    const local = !/\./.test(location.hostname) || /^127\./.test(location.hostname);
    if (st.backend === 'unreachable' && local) {
      return 'This page is not running through the MindForge server, so the keys in .env are not used. Run node dev-server.js (or start-mindforge.bat on Windows) in the project folder and open http://localhost:3000. (Live Server on port 5500, or opening index.html directly, cannot read .env.)';
    }
    if (st.backend === 'no-keys') {
      return local
        ? 'The MindForge server is running but found no keys. Open .env, paste your keys after the = signs, save, and restart the server.'
        : 'The MindForge server is running but has no keys yet, so the built-in lessons are showing.';
    }
    return '';
  }

  /** Same truth as the header chip, in a sentence a student can act on. */
  function updateHomeStatus() {
    if (!dom.homeAiChip || !dom.homeAiText || !window.GeminiService) return;
    const st = window.GeminiService.getStatus();
    const chipLabel = dom.homeAiChip.querySelector('span:last-child');
    dom.homeAiChip.classList.remove('chip-live', 'chip-demo', 'chip-error');
    let chipText;
    let sentence;
    if (st.mode === 'demo') {
      dom.homeAiChip.classList.add('chip-demo');
      chipText = 'Offline demo';
      sentence = demoExplanation(st) || 'AI is off, so MindForge shows its built-in lessons. Scanning, summaries and viva marking need AI.';
    } else if (st.lastError) {
      dom.homeAiChip.classList.add('chip-error');
      chipText = 'AI live, last call failed';
      sentence = window.GeminiService.describeReason(st.lastError.reason || st.lastError) + ' Built-in lessons still work.';
    } else {
      dom.homeAiChip.classList.add('chip-live');
      chipText = st.mode === 'own' ? 'AI live (your key)' : 'AI live';
      sentence = st.providerLabel
        ? 'AI is on. The last answer came from ' + st.providerLabel + '.'
        : 'AI is on. Scans, podcasts and vivas can use it.';
    }
    if (chipLabel) chipLabel.textContent = chipText;
    dom.homeAiText.textContent = sentence;
  }

  function openFromHome(kind) {
    goTo('tab-read');
    const btn = { scanner: dom.btnOpenScannerModal, voice: dom.btnOpenVoiceModal, paste: dom.btnOpenPasteModal }[kind];
    if (btn) { btn.focus({ preventScroll: true }); btn.click(); }
  }

  function initHomeControls() {
    document.querySelectorAll('[data-home-go]').forEach((el) => {
      el.addEventListener('click', () => goTo(el.getAttribute('data-home-go')));
    });
    document.querySelectorAll('[data-home-open]').forEach((el) => {
      el.addEventListener('click', () => openFromHome(el.getAttribute('data-home-open')));
    });
    if (dom.btnHomeNext) {
      dom.btnHomeNext.addEventListener('click', () => {
        const next = state.homeNext;
        if (!next) return;
        goTo(next.tab);
        if (next.sub) {
          const sub = document.getElementById(next.sub);
          if (sub) sub.click();
        }
      });
    }
    if (dom.btnHomeProfile) {
      dom.btnHomeProfile.addEventListener('click', () => { if (dom.btnOpenProfileModal) dom.btnOpenProfileModal.click(); });
    }
    // Keep the numbers fresh if a break, badge or viva lands while Home is open
    const refresh = () => {
      if (dom.panels['tab-home'] && dom.panels['tab-home'].classList.contains('active')) renderHome();
    };
    window.addEventListener('mindforge:statschange', refresh);
    window.addEventListener('superpowerBadgeAwarded', refresh);
  }

  // Installed-app shortcuts use #read, #create, #generate and #gym. The older #panelRead style links still work.
  function tabFromHash() {
    const map = {
      '#home': 'tab-home', '#read': 'tab-read', '#create': 'tab-create', '#generate': 'tab-generate', '#gym': 'tab-gym',
      '#panelhome': 'tab-home', '#panelread': 'tab-read', '#panelcreate': 'tab-create', '#panelgenerate': 'tab-generate', '#panelgym': 'tab-gym'
    };
    return map[(window.location.hash || '').toLowerCase()] || null;
  }

  function initTabListeners() {
    if (dom.tabBtns['tab-home']) {
      dom.tabBtns['tab-home'].addEventListener('click', () => switchTab('tab-home'));
    }
    if (dom.tabBtns['tab-read']) {
      dom.tabBtns['tab-read'].addEventListener('click', () => switchTab('tab-read'));
    }
    if (dom.tabBtns['tab-create']) {
      dom.tabBtns['tab-create'].addEventListener('click', () => switchTab('tab-create'));
    }
    if (dom.tabBtns['tab-generate']) {
      dom.tabBtns['tab-generate'].addEventListener('click', () => switchTab('tab-generate'));
    }
    if (dom.tabBtns['tab-gym']) {
      dom.tabBtns['tab-gym'].addEventListener('click', () => switchTab('tab-gym'));
    }
    [dom.brandLogoLink, dom.topbarBrandLink].forEach((link) => {
      if (link) link.addEventListener('click', (e) => { e.preventDefault(); goTo('tab-home'); });
    });
    initHomeControls();
    window.addEventListener('hashchange', () => {
      const t = tabFromHash();
      if (t) switchTab(t);
    });

    // Keyboard arrow navigation across tabs
    const tabList = document.querySelector('[role="tablist"]');
    if (tabList) {
      tabList.addEventListener('keydown', (e) => {
        const tabs = [dom.tabBtns['tab-home'], dom.tabBtns['tab-read'], dom.tabBtns['tab-create'], dom.tabBtns['tab-generate'], dom.tabBtns['tab-gym']].filter(Boolean);
        const currentIndex = tabs.findIndex(tab => tab.classList.contains('active'));

        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
          e.preventDefault();
          const nextIndex = (currentIndex + 1) % tabs.length;
          tabs[nextIndex].focus();
          tabs[nextIndex].click();
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          e.preventDefault();
          const prevIndex = (currentIndex - 1 + tabs.length) % tabs.length;
          tabs[prevIndex].focus();
          tabs[prevIndex].click();
        }
      });
    }
  }

  // -------------------------------------------------------------------
  // 3. FOCUS READING RULER (Scotopic & Optical Tracking)
  // -------------------------------------------------------------------
  function initReadingRuler() {
    const profile = window.StorageService ? window.StorageService.getProfile() : { rulerEnabled: false };
    state.rulerActive = Boolean(profile.rulerEnabled);
    if (window.ReaderTools) {
      window.ReaderTools.toggleRuler(state.rulerActive);
    }
    updateRulerVisibility();
  }

  function toggleReadingRuler() {
    if (window.ReaderTools) {
      state.rulerActive = window.ReaderTools.toggleRuler();
    } else {
      state.rulerActive = !state.rulerActive;
    }
    if (window.StorageService) {
      window.StorageService.saveProfile({ rulerEnabled: state.rulerActive });
    }
    updateRulerVisibility();
  }

  function updateRulerVisibility() {
    if (dom.rulerToggleLabel) {
      dom.rulerToggleLabel.textContent = state.rulerActive ? 'Ruler: ON' : 'Ruler: OFF';
    }
    if (dom.btnQuickRuler) {
      dom.btnQuickRuler.setAttribute('aria-pressed', state.rulerActive ? 'true' : 'false');
      if (state.rulerActive) {
        dom.btnQuickRuler.classList.add('is-active');
      } else {
        dom.btnQuickRuler.classList.remove('is-active');
      }
    }
  }

  // -------------------------------------------------------------------
  // 4. LESSON READER & DEMO DATA POPULATION (With Bionic & Syllables)
  // -------------------------------------------------------------------
  function loadLesson(lessonIdOrObj) {
    if (window.SpeechEngine) {
      if (window.SpeechEngine.getState().isPlaying) {
        window.SpeechEngine.stop();
      }
      if (window.SpeechEngine.stopPodcast) {
        window.SpeechEngine.stopPodcast();
      }
    }

    let lesson;
    if (typeof lessonIdOrObj === 'object' && lessonIdOrObj !== null) {
      lesson = lessonIdOrObj;
      if (!lesson.id) lesson.id = 'lesson_' + Date.now();
      state.currentLessonId = lesson.id;
      // Scans, voice searches and pasted notes survive a reload. The built-in sample page does not need to.
      const isBuiltIn = Boolean(window.DemoData?.lessons?.[lesson.id]);
      if (!isBuiltIn && !lesson.isSample && window.StorageService) {
        window.StorageService.saveCustomLesson(lesson);
      }
      if (!isBuiltIn) addCustomLessonToSelect(lesson);
    } else {
      const id = String(lessonIdOrObj || '');
      lesson = window.DemoData?.lessons?.[id]
        || (window.StorageService ? window.StorageService.getCustomLessons().find(l => l.id === id) : null);
      if (!lesson) {
        lesson = window.DemoData?.lessons?.photosynthesis;
        state.currentLessonId = 'photosynthesis';
      } else {
        state.currentLessonId = id;
      }
    }
    if (!lesson) return;
    state.currentLessonData = lesson;

    if (dom.readerCategory) dom.readerCategory.textContent = lesson.category || 'Lesson';
    if (dom.readerTitle) dom.readerTitle.textContent = lesson.title || 'Untitled lesson';
    if (dom.readerSummary) dom.readerSummary.textContent = lesson.summary || '';
    if (dom.readerReadingTime) dom.readerReadingTime.textContent = lesson.readingTime || '3 min read';

    // Scanned Diagram Breakdown Note
    if (dom.readerDiagramNoteBox && dom.readerDiagramNoteText) {
      if (lesson.diagramNote) {
        dom.readerDiagramNoteText.textContent = lesson.diagramNote;
        dom.readerDiagramNoteBox.style.display = 'block';
      } else {
        dom.readerDiagramNoteBox.style.display = 'none';
      }
    }

    // Render interactive words with Bionic & Syllable formatting
    renderLessonContent(lesson);

    // Populate Key Takeaways Cards
    if (dom.readerKeyPointsList && lesson.keyPoints) {
      dom.readerKeyPointsList.innerHTML = lesson.keyPoints
        .map(point => `<div class="keypoint">${escapeHtml(point)}</div>`).join('');
    }

    // Populate 2-Person Hinglish Podcast Dialogue Feed
    setupPodcastFeed(lesson.podcast && lesson.podcast.length
      ? lesson.podcast
      : (window.GeminiService ? window.GeminiService.offlinePodcast(lesson.content || '', lesson.title || '') : []));

    // Render Mermaid Diagram (lessons without one get a chart built from their own text)
    if (lesson.mermaid) {
      renderLessonMermaid(lesson.mermaid);
    } else {
      renderLessonMermaid(null);
      refreshFlowchartFromText(true);
    }

    // Remember what the student was reading
    if (window.StorageService) window.StorageService.setLastLessonId(state.currentLessonId);
    if (dom.lessonSelect && dom.lessonSelect.value !== state.currentLessonId) dom.lessonSelect.value = state.currentLessonId;
    updateDeleteLessonButton();
  }

  function renderLessonContent(lesson) {
    const l = lesson || state.currentLessonData || window.DemoData?.lessons?.[state.currentLessonId] || window.DemoData?.lessons?.photosynthesis;
    if (!l || !dom.readerContentArea) return;

    const paragraphs = l.content.split('\n\n');
    let wordIndexCounter = 0;
    const allWords = [];
    const htmlParagraphs = [];

    const bionicActive = window.ReaderTools ? window.ReaderTools.isBionicActive() : false;
    const syllablesActive = window.ReaderTools ? window.ReaderTools.isSyllablesActive() : false;

    for (let idx = 0; idx < paragraphs.length; idx++) {
      const pText = paragraphs[idx].trim();
      if (!pText) continue;

      if (window.ReaderTools) {
        const result = window.ReaderTools.formatParagraphHtml(pText, wordIndexCounter, {
          bionic: bionicActive,
          syllables: syllablesActive
        });
        htmlParagraphs.push(`<p class="reader-paragraph" data-p-index="${idx}">${result.html}</p>`);
        wordIndexCounter += result.wordCount;
        allWords.push(...result.words);
      } else {
        htmlParagraphs.push(`<p class="reader-paragraph" data-p-index="${idx}">${escapeHtml(pText)}</p>`);
      }
    }

    state.allLessonWords = allWords;
    dom.readerContentArea.innerHTML = htmlParagraphs.join('');

    // Attach click and double-click listeners for Tap-to-Hinglish Visual Dictionary
    if (window.ReaderTools) {
      window.ReaderTools.attachWordListeners(dom.readerContentArea);
    }
  }

  // -------------------------------------------------------------------
  // 4B. BIMODAL AUDIO KARAOKE CONTROLLER (Web Speech API)
  // -------------------------------------------------------------------
  function initSpeechEngineControls() {
    if (!window.SpeechEngine) return;

    // Play/Pause button
    if (dom.btnKaraokePlay) {
      dom.btnKaraokePlay.addEventListener('click', () => {
        const speechState = window.SpeechEngine.getState();
        if (speechState.isPlaying && !speechState.isPaused) {
          window.SpeechEngine.pause();
        } else if (speechState.isPaused) {
          window.SpeechEngine.resume();
        } else {
          const wordsToSpeak = state.allLessonWords && state.allLessonWords.length
            ? state.allLessonWords
            : (dom.readerContentArea?.textContent.match(/\S+/g) || []);
          window.SpeechEngine.readAloud(wordsToSpeak);
        }
      });
    }

    // Stop button
    if (dom.btnKaraokeStop) {
      dom.btnKaraokeStop.addEventListener('click', () => {
        window.SpeechEngine.stop();
      });
    }

    // Speed selector chips (0.75x, 1.0x, 1.25x)
    dom.speedChips.forEach(chip => {
      chip.addEventListener('click', () => {
        const speed = parseFloat(chip.getAttribute('data-speed')) || 1.0;
        window.SpeechEngine.setRate(speed);
        dom.speedChips.forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
      });
    });

    // Web Speech API Event Listeners for Karaoke word boundary syncing
    window.SpeechEngine.on('start', () => {
      setIcon(dom.karaokePlayIcon, 'pause');
      if (dom.karaokePlayLabel) dom.karaokePlayLabel.textContent = 'Pause';
      if (dom.audioKaraokeBar) dom.audioKaraokeBar.classList.add('is-speaking');
      if (dom.audioWaveDot) dom.audioWaveDot.classList.add('speaking');
      if (dom.audioStatusText) dom.audioStatusText.textContent = 'Reading aloud';
    });

    window.SpeechEngine.on('pause', () => {
      setIcon(dom.karaokePlayIcon, 'play');
      if (dom.karaokePlayLabel) dom.karaokePlayLabel.textContent = 'Resume';
      if (dom.audioKaraokeBar) dom.audioKaraokeBar.classList.remove('is-speaking');
      if (dom.audioWaveDot) dom.audioWaveDot.classList.remove('speaking');
      if (dom.audioStatusText) dom.audioStatusText.textContent = 'Paused';
    });

    window.SpeechEngine.on('resume', () => {
      setIcon(dom.karaokePlayIcon, 'pause');
      if (dom.karaokePlayLabel) dom.karaokePlayLabel.textContent = 'Pause';
      if (dom.audioKaraokeBar) dom.audioKaraokeBar.classList.add('is-speaking');
      if (dom.audioWaveDot) dom.audioWaveDot.classList.add('speaking');
      if (dom.audioStatusText) dom.audioStatusText.textContent = 'Reading aloud';
    });

    window.SpeechEngine.on('stop', () => {
      setIcon(dom.karaokePlayIcon, 'play');
      if (dom.karaokePlayLabel) dom.karaokePlayLabel.textContent = 'Read aloud';
      if (dom.audioKaraokeBar) dom.audioKaraokeBar.classList.remove('is-speaking');
      if (dom.audioWaveDot) dom.audioWaveDot.classList.remove('speaking');
      if (dom.audioStatusText) dom.audioStatusText.textContent = 'Ready to read';
      clearAllWordHighlights();
    });

    window.SpeechEngine.on('end', () => {
      setIcon(dom.karaokePlayIcon, 'play');
      if (dom.karaokePlayLabel) dom.karaokePlayLabel.textContent = 'Read aloud';
      if (dom.audioKaraokeBar) dom.audioKaraokeBar.classList.remove('is-speaking');
      if (dom.audioWaveDot) dom.audioWaveDot.classList.remove('speaking');
      if (dom.audioStatusText) dom.audioStatusText.textContent = 'Finished reading';
      clearAllWordHighlights();
    });

    window.SpeechEngine.on('boundary', ({ wordIndex }) => {
      highlightActiveWord(wordIndex);
      if (dom.audioStatusText && state.allLessonWords && state.allLessonWords.length) {
        dom.audioStatusText.textContent = `Word ${wordIndex + 1} of ${state.allLessonWords.length}`;
      }
    });
  }

  function clearAllWordHighlights() {
    if (!dom.readerContentArea) return;
    const active = dom.readerContentArea.querySelectorAll('.karaoke-word.active-word');
    active.forEach(el => el.classList.remove('active-word'));
  }

  function highlightActiveWord(wordIndex) {
    if (!dom.readerContentArea) return;
    clearAllWordHighlights();

    const targetEl = dom.readerContentArea.querySelector(`.karaoke-word[data-word-index="${wordIndex}"]`);
    if (targetEl) {
      targetEl.classList.add('active-word');
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
  }

  // -------------------------------------------------------------------
  // 4C. 2-PERSON HINGLISH PODCAST PLAYER (Rudra & Riya)
  // -------------------------------------------------------------------
  function setupPodcastFeed(lines) {
    state.activePodcastLines = lines || [];
    if (!dom.podcastDialogueFeed) return;

    if (!lines || lines.length === 0) {
      dom.podcastDialogueFeed.innerHTML = '<div class="text-subtle" style="padding: 16px;">No podcast script for this lesson yet. Press New script to write one.</div>';
      if (dom.podcastStatusBadge) dom.podcastStatusBadge.textContent = 'No script';
      return;
    }

    if (dom.podcastStatusBadge) {
      dom.podcastStatusBadge.textContent = `Ready, ${lines.length} lines`;
    }

    const html = lines.map((line, idx) => {
      const isRiya = /riya/i.test(line.speaker || '');
      const bubbleClass = isRiya ? 'bubble-riya' : 'bubble-rudra';
      const avatar = isRiya ? 'Ri' : 'Ru';
      const speakerLabel = isRiya ? 'Riya, mentor' : 'Rudra, student';
      const speakerColor = isRiya ? 'var(--violet)' : 'var(--brand)';

      return `
        <div class="podcast-bubble ${bubbleClass}" data-line-index="${idx}" tabindex="0" role="button" aria-label="Line ${idx + 1}, ${speakerLabel}: ${escapeHtml(line.text)}. Press to play from here.">
          <div class="podcast-avatar-circle" aria-hidden="true">${avatar}</div>
          <div class="podcast-bubble-body">
            <div class="podcast-speaker-name" style="color: ${speakerColor};">
              <span>${speakerLabel}</span>
              <span class="badge-tag" style="font-size: 0.7rem; font-weight: 600;">Line ${idx + 1}</span>
            </div>
            <p class="podcast-bubble-text">${escapeHtml(line.text)}</p>
          </div>
        </div>
      `;
    }).join('');

    dom.podcastDialogueFeed.innerHTML = html;

    // Attach click listeners to jump & play that line
    const bubbles = dom.podcastDialogueFeed.querySelectorAll('.podcast-bubble');
    bubbles.forEach(bubble => {
      bubble.addEventListener('click', () => {
        const lineIdx = parseInt(bubble.getAttribute('data-line-index'), 10);
        if (!isNaN(lineIdx) && window.SpeechEngine) {
          window.SpeechEngine.playPodcast(state.activePodcastLines, { startIndex: lineIdx });
        }
      });
      bubble.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          bubble.click();
        }
      });
    });
  }

  function initPodcastControls() {
    if (!window.SpeechEngine) return;

    if (dom.btnPodcastPlay) {
      dom.btnPodcastPlay.addEventListener('click', () => {
        const pState = window.SpeechEngine.getPodcastState();
        if (pState.isPlaying && !pState.isPaused) {
          window.SpeechEngine.pausePodcast();
        } else if (pState.isPaused) {
          window.SpeechEngine.resumePodcast();
        } else {
          window.SpeechEngine.playPodcast(state.activePodcastLines);
        }
      });
    }

    if (dom.btnPodcastPause) {
      dom.btnPodcastPause.addEventListener('click', () => {
        window.SpeechEngine.pausePodcast();
      });
    }

    if (dom.btnPodcastStop) {
      dom.btnPodcastStop.addEventListener('click', () => {
        window.SpeechEngine.stopPodcast();
      });
    }

    if (dom.btnPodcastPrev) {
      dom.btnPodcastPrev.addEventListener('click', () => {
        const pState = window.SpeechEngine.getPodcastState();
        const prevIdx = Math.max(0, pState.currentIndex - 1);
        window.SpeechEngine.jumpToPodcastLine(prevIdx);
      });
    }

    if (dom.btnPodcastNext) {
      dom.btnPodcastNext.addEventListener('click', () => {
        const pState = window.SpeechEngine.getPodcastState();
        const nextIdx = Math.min(state.activePodcastLines.length - 1, pState.currentIndex + 1);
        window.SpeechEngine.jumpToPodcastLine(nextIdx);
      });
    }

    if (dom.btnGeneratePodcastCustom) {
      const idleHtml = dom.btnGeneratePodcastCustom.innerHTML;
      dom.btnGeneratePodcastCustom.addEventListener('click', async () => {
        const content = dom.readerContentArea?.textContent || '';
        const title = dom.readerTitle?.textContent || 'Current lesson';
        if (!content.trim()) return;

        dom.btnGeneratePodcastCustom.disabled = true;
        dom.btnGeneratePodcastCustom.innerHTML = '<span class="spinner" aria-hidden="true"></span><span>Writing script...</span>';

        try {
          const res = await window.GeminiService.generatePodcast(content, title);
          if (res && res.podcast && res.podcast.length) {
            setupPodcastFeed(res.podcast);
            if (state.currentLessonData) state.currentLessonData.podcast = res.podcast;
            if (res.source === 'demo') {
              toast('Built from the lesson text without AI. ' + (window.GeminiService.describeReason(res.fallbackReason) || ''), 'warn');
            } else {
              window.SpeechEngine.playPodcast(res.podcast);
            }
          }
        } catch (e) {
          console.warn('[Podcast] Custom generation error:', e);
          toast('Could not write a new script. Try again in a moment.', 'error');
        } finally {
          dom.btnGeneratePodcastCustom.disabled = false;
          dom.btnGeneratePodcastCustom.innerHTML = idleHtml;
        }
      });
    }

    // SpeechEngine podcast event listeners
    let toldAboutVoices = false;
    window.SpeechEngine.on('podcastStart', ({ totalLines, startIndex, distinctVoices }) => {
      if (distinctVoices === false && !toldAboutVoices) {
        toldAboutVoices = true;
        toast('This device has only one voice installed, so Rudra and Riya differ by pitch and pace only. Chrome on a computer usually has more voices.', 'info');
      }
      setIcon(dom.podcastPlayIcon, 'pause');
      if (dom.podcastPlayLabel) dom.podcastPlayLabel.textContent = 'Pause';
      if (dom.btnPodcastPause) dom.btnPodcastPause.style.display = 'inline-flex';
    });

    window.SpeechEngine.on('podcastLineStart', ({ index, line, speaker, totalLines }) => {
      highlightActivePodcastBubble(index);
      if (dom.podcastStatusBadge) {
        dom.podcastStatusBadge.textContent = `Line ${index + 1} of ${totalLines}, ${speaker} speaking`;
      }
      setIcon(dom.podcastPlayIcon, 'pause');
      if (dom.podcastPlayLabel) dom.podcastPlayLabel.textContent = 'Pause';
    });

    window.SpeechEngine.on('podcastPause', ({ currentIndex }) => {
      setIcon(dom.podcastPlayIcon, 'play');
      if (dom.podcastPlayLabel) dom.podcastPlayLabel.textContent = 'Resume';
      if (dom.podcastStatusBadge) {
        dom.podcastStatusBadge.textContent = `Paused at line ${currentIndex + 1}`;
      }
    });

    window.SpeechEngine.on('podcastResume', ({ currentIndex }) => {
      setIcon(dom.podcastPlayIcon, 'pause');
      if (dom.podcastPlayLabel) dom.podcastPlayLabel.textContent = 'Pause';
    });

    window.SpeechEngine.on('podcastStop', () => {
      clearActivePodcastBubble();
      setIcon(dom.podcastPlayIcon, 'play');
      if (dom.podcastPlayLabel) dom.podcastPlayLabel.textContent = 'Play';
      if (dom.btnPodcastPause) dom.btnPodcastPause.style.display = 'none';
      if (dom.podcastStatusBadge) {
        dom.podcastStatusBadge.textContent = `Stopped, ${state.activePodcastLines.length} lines`;
      }
    });

    window.SpeechEngine.on('podcastFinish', () => {
      clearActivePodcastBubble();
      setIcon(dom.podcastPlayIcon, 'play');
      if (dom.podcastPlayLabel) dom.podcastPlayLabel.textContent = 'Play again';
      if (dom.btnPodcastPause) dom.btnPodcastPause.style.display = 'none';
      if (dom.podcastStatusBadge) {
        dom.podcastStatusBadge.textContent = `Finished, ${state.activePodcastLines.length} lines`;
      }
    });
  }

  function clearActivePodcastBubble() {
    if (!dom.podcastDialogueFeed) return;
    const active = dom.podcastDialogueFeed.querySelectorAll('.podcast-bubble-active');
    active.forEach(b => b.classList.remove('podcast-bubble-active'));
  }

  function highlightActivePodcastBubble(lineIndex) {
    if (!dom.podcastDialogueFeed) return;
    clearActivePodcastBubble();

    const target = dom.podcastDialogueFeed.querySelector(`.podcast-bubble[data-line-index="${lineIndex}"]`);
    if (target) {
      target.classList.add('podcast-bubble-active');
      target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  // -------------------------------------------------------------------
  // 4D. 1-CLICK VISUAL FLOWCHART (Mermaid.js Concept Map)
  // -------------------------------------------------------------------
  let mermaidToken = 0;

  function sanitizeSvgMarkup(svgString) {
    try {
      const doc = new DOMParser().parseFromString(String(svgString || ''), 'image/svg+xml');
      if (!doc || doc.querySelector('parsererror')) return '';
      const root = doc.documentElement;
      if (!root || root.localName !== 'svg') return '';

      root.querySelectorAll('script, iframe, object, embed, link, meta, base, form').forEach((n) => n.remove());
      const all = [root].concat(Array.from(root.querySelectorAll('*')));
      all.forEach((node) => {
        Array.from(node.attributes || []).forEach((attr) => {
          const name = String(attr.name || '').toLowerCase();
          const val = String(attr.value || '').trim();
          if (name.startsWith('on')) {
            node.removeAttribute(attr.name);
            return;
          }
          if ((name === 'href' || name === 'xlink:href' || name === 'src' || name === 'action' || name === 'formaction') &&
              /^(?:javascript|vbscript|data\s*:\s*text\/html)/i.test(val.replace(/[\u0000-\u0020]+/g, ''))) {
            node.removeAttribute(attr.name);
          }
        });
      });
      return new XMLSerializer().serializeToString(root);
    } catch (e) {
      return '';
    }
  }

  function renderLessonMermaid(chartSyntax) {
    state.activeMermaidSyntax = chartSyntax || '';
    if (!dom.flowchartViewport) return;
    state.flowchartZoom = 1.0;
    if (dom.flowchartCodeBox) dom.flowchartCodeBox.textContent = chartSyntax || '';

    if (!chartSyntax) {
      dom.flowchartViewport.innerHTML = '<p class="text-subtle" style="padding:16px;">The chart appears here once a lesson is open.</p>';
      return;
    }

    const showFailure = () => {
      dom.flowchartViewport.innerHTML = '<p class="text-subtle" style="padding:16px;">The chart could not be drawn. Its code is shown below.</p>';
      if (dom.flowchartCodeBox) dom.flowchartCodeBox.classList.add('active');
    };

    if (typeof mermaid === 'undefined') {
      showFailure();
      return;
    }

    const myToken = ++mermaidToken;
    const uniqueId = `mermaid-${Date.now()}-${myToken}`;
    try {
      mermaid.render(uniqueId, chartSyntax).then(result => {
        if (myToken !== mermaidToken) return; // a newer chart replaced this one
        const safeSvg = sanitizeSvgMarkup(result.svg);
        if (!safeSvg) { showFailure(); return; }
        dom.flowchartViewport.innerHTML = safeSvg;
        applyFlowchartZoom();
      }).catch(err => {
        console.warn('[Mermaid] could not draw the chart:', err);
        document.getElementById('d' + uniqueId)?.remove();
        if (myToken === mermaidToken) showFailure();
      });
    } catch (e) {
      showFailure();
    }
  }

  // Build a chart from the open lesson's own text (offline, no AI call)
  function refreshFlowchartFromText() {
    const lesson = state.currentLessonData;
    const text = (lesson && lesson.content) || dom.readerContentArea?.textContent || '';
    if (!text.trim() || !window.GeminiService) return;
    renderLessonMermaid(window.GeminiService.offlineFlowchart(text, (lesson && lesson.title) || ''));
  }

  function applyFlowchartZoom() {
    const svg = dom.flowchartViewport?.querySelector('svg');
    if (svg) {
      svg.style.transform = `scale(${state.flowchartZoom})`;
      svg.style.transformOrigin = 'top left';
    }
  }

  function initFlowchartControls() {
    if (dom.btnZoomInFlowchart) {
      dom.btnZoomInFlowchart.addEventListener('click', () => {
        state.flowchartZoom = Math.min(2.2, state.flowchartZoom + 0.15);
        applyFlowchartZoom();
      });
    }

    if (dom.btnZoomOutFlowchart) {
      dom.btnZoomOutFlowchart.addEventListener('click', () => {
        state.flowchartZoom = Math.max(0.5, state.flowchartZoom - 0.15);
        applyFlowchartZoom();
      });
    }

    if (dom.btnResetFlowchart) {
      dom.btnResetFlowchart.addEventListener('click', () => {
        state.flowchartZoom = 1.0;
        applyFlowchartZoom();
      });
    }

    if (dom.btnToggleMermaidCode) {
      dom.btnToggleMermaidCode.addEventListener('click', () => {
        if (dom.flowchartCodeBox) {
          const open = dom.flowchartCodeBox.classList.toggle('active');
          dom.btnToggleMermaidCode.setAttribute('aria-pressed', String(open));
        }
      });
    }

    if (dom.btnCopyMermaid) {
      dom.btnCopyMermaid.addEventListener('click', async () => {
        if (!state.activeMermaidSyntax) return;
        try {
          await navigator.clipboard.writeText(state.activeMermaidSyntax);
          toast('Chart code copied.', 'success');
        } catch (e) {
          toast('Copy was blocked by the browser. Open "Show code" and copy it by hand.', 'warn');
        }
      });
    }

    if (dom.btnRefreshFlowchart) {
      const idleHtml = dom.btnRefreshFlowchart.innerHTML;
      dom.btnRefreshFlowchart.addEventListener('click', async () => {
        const content = dom.readerContentArea?.textContent || '';
        const title = dom.readerTitle?.textContent || 'Current lesson';
        if (!content.trim()) return;

        dom.btnRefreshFlowchart.disabled = true;
        dom.btnRefreshFlowchart.innerHTML = '<span class="spinner" aria-hidden="true"></span><span>Drawing...</span>';

        try {
          const res = await window.GeminiService.generateFlowchart(content, title);
          if (res && res.mermaid) {
            renderLessonMermaid(res.mermaid);
            if (state.currentLessonData) state.currentLessonData.mermaid = res.mermaid;
            if (res.source === 'demo') {
              toast('Drawn from the lesson text without AI. ' + (window.GeminiService.describeReason(res.fallbackReason) || ''), 'info');
            }
          }
        } catch (e) {
          console.warn('[Flowchart] Regenerate error:', e);
          toast('Could not redraw the chart. Try again in a moment.', 'error');
        } finally {
          dom.btnRefreshFlowchart.disabled = false;
          dom.btnRefreshFlowchart.innerHTML = idleHtml;
        }
      });
    }
  }

  // -------------------------------------------------------------------
  // 4E. TEXTBOOK PAGE SCANNER (AI vision OCR)
  // -------------------------------------------------------------------
  function initScannerControls() {
    if (!dom.btnOpenScannerModal) return;

    dom.btnOpenScannerModal.addEventListener('click', openScannerModal);
    if (dom.btnScanModalClose) dom.btnScanModalClose.addEventListener('click', closeScannerModal);
    if (dom.btnCancelScan) dom.btnCancelScan.addEventListener('click', closeScannerModal);

    if (dom.btnBrowseScanFile && dom.scanFileInput) {
      dom.btnBrowseScanFile.addEventListener('click', (e) => {
        e.stopPropagation();
        dom.scanFileInput.click();
      });
    }

    if (dom.scanDropzone && dom.scanFileInput) {
      dom.scanDropzone.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        dom.scanFileInput.click();
      });
      dom.scanDropzone.addEventListener('keydown', (e) => {
        if ((e.key === 'Enter' || e.key === ' ') && e.target === dom.scanDropzone) {
          e.preventDefault();
          dom.scanFileInput.click();
        }
      });

      ['dragenter', 'dragover'].forEach(eventName => {
        dom.scanDropzone.addEventListener(eventName, (e) => {
          e.preventDefault();
          e.stopPropagation();
          dom.scanDropzone.classList.add('dragover');
        });
      });

      ['dragleave', 'drop'].forEach(eventName => {
        dom.scanDropzone.addEventListener(eventName, (e) => {
          e.preventDefault();
          e.stopPropagation();
          dom.scanDropzone.classList.remove('dragover');
        });
      });

      dom.scanDropzone.addEventListener('drop', (e) => {
        const files = e.dataTransfer?.files;
        if (files && files[0]) handleSelectedScanFile(files[0]);
      });
    }

    if (dom.scanFileInput) {
      dom.scanFileInput.addEventListener('change', () => {
        const file = dom.scanFileInput.files?.[0];
        if (file) handleSelectedScanFile(file);
      });
    }

    if (dom.btnLoadDemoScanImage) {
      dom.btnLoadDemoScanImage.addEventListener('click', (e) => {
        e.stopPropagation();
        loadDemoScanSample();
      });
    }

    if (dom.btnRemoveScanImg) dom.btnRemoveScanImg.addEventListener('click', resetScannerPreview);

    if (dom.btnScannerOpenKeyModal) {
      dom.btnScannerOpenKeyModal.addEventListener('click', () => {
        closeScannerModal();
        openProfileModal();
      });
    }

    if (dom.btnScannerGoToPaste) {
      dom.btnScannerGoToPaste.addEventListener('click', () => {
        closeScannerModal();
        openPasteModal();
      });
    }

    if (dom.btnExecuteScan) dom.btnExecuteScan.addEventListener('click', executeTextbookScan);

    window.addEventListener('geminiKeyUpdated', updateScannerKeyBadge);
    window.addEventListener('geminiStatusChanged', updateScannerKeyBadge);
    updateScannerKeyBadge();
  }

  function aiModeLabel(mode) {
    return mode === 'server' ? 'AI live' : mode === 'own' ? 'AI live (your key)' : 'Offline demo';
  }

  function updateScannerKeyBadge() {
    if (!dom.scannerKeyBadge || !window.GeminiService) return;
    const st = window.GeminiService.getStatus();
    dom.scannerKeyBadge.textContent = aiModeLabel(st.mode);
    dom.scannerKeyBadge.style.color = st.mode === 'demo' ? 'var(--warn)' : 'var(--ok)';
    // A student only needs their own key when the site has no AI of its own
    if (dom.btnScannerOpenKeyModal) dom.btnScannerOpenKeyModal.hidden = st.mode !== 'demo';
  }

  function openScannerModal() {
    if (!dom.scannerModal) return;
    updateScannerKeyBadge();
    openDialog(dom.scannerModal, () => {
      // Closing mid-scan leaves a clean modal for next time
      if (!state.scanBusy) resetScannerPreview();
    });
  }

  function closeScannerModal() {
    closeDialog(dom.scannerModal);
  }

  function handleSelectedScanFile(file) {
    state.isDemoScanSample = false;
    const check = window.GeminiService && window.GeminiService.validateImageFile
      ? window.GeminiService.validateImageFile(file)
      : { valid: !!file && /^image\//.test(file.type), error: 'Choose a JPEG, PNG or WebP photo under 4 MB.' };
    if (!check.valid) {
      toast(check.error, 'warn');
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      state.scanImageBase64 = e.target.result;
      displayScanPreview(e.target.result, file.name);
    };
    reader.onerror = () => toast('That photo could not be read. Try another one.', 'error');
    reader.readAsDataURL(file);
  }

  // A drawn sample page so the scanner can be tried without a photo. It is labelled as a sample and never sent to the AI.
  function loadDemoScanSample() {
    state.isDemoScanSample = true;
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 380;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#FBF7EA';
    ctx.fillRect(0, 0, 600, 380);

    ctx.fillStyle = '#3342A0';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText('Class 9 Biology: Chapter 6, Plant Cell Physiology', 28, 38);

    ctx.fillStyle = '#4A5160';
    ctx.font = '13px sans-serif';
    ctx.fillText('Section 6.2: Chloroplast structure and light capture', 28, 62);

    ctx.fillStyle = '#4A5160';
    [[85, 330], [102, 310], [119, 340], [136, 290], [153, 320]].forEach(([y, w]) => ctx.fillRect(28, y, w, 8));

    ctx.strokeStyle = '#2F7D5B';
    ctx.lineWidth = 2;
    ctx.strokeRect(380, 80, 195, 175);
    ctx.fillStyle = '#E6F4EA';
    ctx.fillRect(381, 81, 193, 173);

    ctx.fillStyle = '#1F3D32';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText('Fig 6.4: Chloroplast structure', 395, 104);

    ctx.fillStyle = '#5FB38A';
    for (let y = 130; y <= 200; y += 18) {
      ctx.beginPath();
      ctx.ellipse(478, y, 46, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#2F7D5B';
      ctx.stroke();
    }

    ctx.fillStyle = '#1F3D32';
    ctx.font = '11px sans-serif';
    ctx.fillText('Light', 400, 146);
    ctx.fillText('Grana stacks', 440, 235);

    ctx.fillStyle = '#4A5160';
    [[275, 545], [292, 520], [309, 490], [326, 530]].forEach(([y, w]) => ctx.fillRect(28, y, w, 8));

    const dataUrl = canvas.toDataURL('image/png');
    state.scanImageBase64 = dataUrl;
    displayScanPreview(dataUrl, 'Sample textbook page');
  }

  function displayScanPreview(dataUrl, fileName) {
    if (dom.scanPreviewWrapper && dom.scanPreviewImg) {
      dom.scanPreviewImg.src = dataUrl;
      dom.scanPreviewImg.alt = state.isDemoScanSample ? 'Sample textbook page about chloroplasts' : 'Your photo, ready to scan';
      if (dom.scanFileName) dom.scanFileName.textContent = fileName || 'Selected image';
      dom.scanPreviewWrapper.style.display = 'block';
      if (dom.scanDropzone) dom.scanDropzone.style.display = 'none';
    }
  }

  function resetScannerPreview() {
    state.scanImageBase64 = null;
    state.isDemoScanSample = false;
    if (dom.scanFileInput) dom.scanFileInput.value = '';
    if (dom.scanManualTextInput) dom.scanManualTextInput.value = '';
    if (dom.scanPreviewWrapper) dom.scanPreviewWrapper.style.display = 'none';
    if (dom.scanDropzone) dom.scanDropzone.style.display = '';
    if (dom.scanStatusBox) dom.scanStatusBox.style.display = 'none';
    if (dom.scanProgressBar) dom.scanProgressBar.style.width = '0%';
  }

  function finishScan(lesson, noteText) {
    loadLesson(lesson);
    if (dom.lessonSelect) dom.lessonSelect.value = lesson.id;
    closeScannerModal();
    resetScannerPreview();
    state.scanBusy = false;
    if (dom.btnExecuteScan) dom.btnExecuteScan.disabled = false;
    dom.readerTitle?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (noteText) toast(noteText.text, noteText.type);
  }

  async function executeTextbookScan() {
    if (state.scanBusy) return;

    // 1. Typed or pasted text from the photo always works, with or without AI
    const manualText = (dom.scanManualTextInput?.value || '').trim();
    if (manualText.length > 15) {
      const fileName = dom.scanFileName?.textContent || '';
      const cleanTitle = fileName && !state.isDemoScanSample && state.scanImageBase64
        ? fileName.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ')
        : 'Scanned study notes';
      const customLesson = createCustomLessonObject(manualText, cleanTitle, 'Scanned notes');
      finishScan(customLesson);
      return;
    }

    // 2. No photo yet: use the sample page so the button always does something visible
    if (!state.scanImageBase64) loadDemoScanSample();

    const isCustomUpload = !state.isDemoScanSample;
    const aiReady = window.GeminiService ? window.GeminiService.isConfigured() : false;

    // 3. A real photo without any AI access cannot be read: say so and offer the typing route
    if (isCustomUpload && !aiReady) {
      if (dom.scanStatusBox) dom.scanStatusBox.style.display = 'block';
      if (dom.scanStatusText) {
        dom.scanStatusText.textContent = 'Reading a photo needs AI, which is not connected on this site. You can add your own free Gemini key in My profile, or type the sentences from your photo in the box below and press Scan again.';
        dom.scanStatusText.style.color = 'var(--warn)';
      }
      if (dom.scanProgressBar) dom.scanProgressBar.style.width = '0%';
      if (dom.scanManualTextInput) {
        dom.scanManualTextInput.focus();
        dom.scanManualTextInput.placeholder = 'Type or paste the sentences from your photo here, then press Scan.';
      }
      return;
    }

    state.scanBusy = true;
    if (dom.scanStatusBox) dom.scanStatusBox.style.display = 'block';
    if (dom.btnExecuteScan) dom.btnExecuteScan.disabled = true;
    if (dom.scanStatusText) {
      dom.scanStatusText.textContent = isCustomUpload ? 'Reading your photo...' : 'Opening the sample page...';
      dom.scanStatusText.style.color = '';
    }
    if (dom.scanProgressBar) dom.scanProgressBar.style.width = '35%';

    try {
      if (dom.scanStatusText && isCustomUpload) dom.scanStatusText.textContent = 'Extracting the text and the diagram notes...';
      if (dom.scanProgressBar) dom.scanProgressBar.style.width = '75%';

      const lessonResult = await window.GeminiService.scanTextbookPage(
        state.scanImageBase64,
        undefined,
        { isDemoSample: state.isDemoScanSample }
      );
      if (dom.scanProgressBar) dom.scanProgressBar.style.width = '100%';

      let note = null;
      if (lessonResult.source === 'demo' && isCustomUpload) {
        // The photo could not be read. Do not pretend the sample page is the student's page.
        state.scanBusy = false;
        if (dom.btnExecuteScan) dom.btnExecuteScan.disabled = false;
        if (dom.scanStatusText) {
          dom.scanStatusText.textContent = window.GeminiService.describeReason(lessonResult.fallbackReason) +
            ' You can type the sentences from your photo in the box below instead.';
          dom.scanStatusText.style.color = 'var(--warn)';
        }
        if (dom.scanProgressBar) dom.scanProgressBar.style.width = '0%';
        dom.scanManualTextInput?.focus();
        return;
      }
      if (lessonResult.source === 'demo') {
        note = { text: 'This is the built-in sample page, not a real scan.', type: 'info' };
      }
      finishScan(lessonResult, note);
    } catch (err) {
      console.error('[Scanner] Execution error:', err);
      state.scanBusy = false;
      if (dom.btnExecuteScan) dom.btnExecuteScan.disabled = false;
      if (dom.scanStatusText) {
        dom.scanStatusText.textContent = 'The scan failed. Try again, or type the sentences from your photo below.';
        dom.scanStatusText.style.color = 'var(--bad)';
      }
    }
  }

  // -------------------------------------------------------------------
  // 4F. VOICE TOPIC SEARCH (Microphone & Web Speech API + Dual Typing)
  // -------------------------------------------------------------------
  function initVoiceSearchControls() {
    if (!dom.btnOpenVoiceModal) return;

    dom.btnOpenVoiceModal.addEventListener('click', openVoiceModal);
    if (dom.btnVoiceModalClose) dom.btnVoiceModalClose.addEventListener('click', closeVoiceModal);
    if (dom.btnCancelVoiceSearch) dom.btnCancelVoiceSearch.addEventListener('click', closeVoiceModal);

    if (dom.btnVoiceMicLarge) {
      dom.btnVoiceMicLarge.addEventListener('click', toggleVoiceRecognition);
    }

    // Input typing + Enter key listener
    if (dom.voiceSearchInput) {
      dom.voiceSearchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          executeVoiceTopicSearch();
        }
      });
    }

    if (dom.btnClearVoiceInput && dom.voiceSearchInput) {
      dom.btnClearVoiceInput.addEventListener('click', () => {
        setVoiceTranscript('');
        dom.voiceSearchInput.focus();
      });
    }

    // Quick Sample Spoken Topic Chips (Instant 1-Click Load)
    dom.voiceSampleChips.forEach(chip => {
      chip.addEventListener('click', () => {
        const sampleText = chip.getAttribute('data-sample') || chip.textContent.trim();
        setVoiceTranscript(sampleText);
        executeVoiceTopicSearch();
      });
    });

    if (dom.btnSubmitVoiceSearch) {
      dom.btnSubmitVoiceSearch.addEventListener('click', executeVoiceTopicSearch);
    }
  }

  function openVoiceModal() {
    if (!dom.voiceSearchModal) return;
    setVoiceTranscript('');
    updateVoiceMicUI(false);
    openDialog(dom.voiceSearchModal, stopVoiceListening);
    if (dom.voiceSearchInput) setTimeout(() => dom.voiceSearchInput.focus(), 60);
  }

  function stopVoiceListening() {
    if (state.isVoiceListening && window.SpeechEngine) {
      window.SpeechEngine.stopListening();
    }
    state.isVoiceListening = false;
    updateVoiceMicUI(false);
  }

  function closeVoiceModal() {
    closeDialog(dom.voiceSearchModal);
  }

  function setVoiceTranscript(text) {
    if (dom.voiceSearchInput) {
      dom.voiceSearchInput.value = text || '';
    }
    if (dom.voiceTranscriptBox) {
      if (text) {
        dom.voiceTranscriptBox.style.display = 'block';
        dom.voiceTranscriptBox.innerHTML = `<strong>You said:</strong> <span>${escapeHtml(text)}</span>`;
        dom.voiceTranscriptBox.setAttribute('data-query', text);
      } else {
        dom.voiceTranscriptBox.style.display = 'none';
        dom.voiceTranscriptBox.innerHTML = '';
        dom.voiceTranscriptBox.removeAttribute('data-query');
      }
    }
  }

  function setVoicePrompt(text, tone) {
    if (!dom.voiceMicStatusPrompt) return;
    dom.voiceMicStatusPrompt.textContent = text;
    dom.voiceMicStatusPrompt.style.color = tone === 'warn' ? 'var(--warn)' : tone === 'live' ? 'var(--bad)' : '';
  }

  function updateVoiceMicUI(isListening) {
    if (!dom.btnVoiceMicLarge) return;
    dom.btnVoiceMicLarge.classList.toggle('listening', isListening);
    dom.btnVoiceMicLarge.setAttribute('aria-pressed', String(isListening));
    setIcon(dom.voiceMicIcon, isListening ? 'stop' : 'mic');
    setVoicePrompt(isListening ? 'Listening. Say your topic now.' : 'Tap the microphone and ask your question', isListening ? 'live' : '');
  }

  function toggleVoiceRecognition() {
    if (!window.SpeechEngine) return;

    if (state.isVoiceListening) {
      stopVoiceListening();
      return;
    }

    state.isVoiceListening = true;
    updateVoiceMicUI(true);

    window.SpeechEngine.startListening({
      lang: 'en-IN',
      continuous: false,
      onStart: () => updateVoiceMicUI(true),
      onResult: ({ text }) => {
        if (text) setVoiceTranscript(text);
      },
      onError: (err) => {
        console.warn('[VoiceSearch] Mic error:', err);
        state.isVoiceListening = false;
        updateVoiceMicUI(false);
        const msg = err === 'NOT_SUPPORTED'
          ? 'This browser has no speech recognition. Type your topic above or tap one below.'
          : err === 'not-allowed' || err === 'service-not-allowed'
            ? 'Microphone permission is blocked. Allow it in the browser address bar, or type your topic above.'
            : err === 'no-speech'
              ? 'No speech heard. Tap the microphone and try again, or type your topic above.'
              : 'The microphone is unavailable. Type your topic above or tap one below.';
        setVoicePrompt(msg, 'warn');
        if (dom.voiceSearchInput) dom.voiceSearchInput.focus();
      },
      onEnd: () => {
        if (!state.isVoiceListening) return;
        state.isVoiceListening = false;
        updateVoiceMicUI(false);
        // Leave the words on screen so a mis-heard word can be fixed before the lesson opens
        if ((dom.voiceSearchInput?.value || '').trim()) {
          setVoicePrompt('Got it. Check the words, then press Open lesson.');
        }
      }
    });
  }

  async function executeVoiceTopicSearch() {
    const searchQuery = (dom.voiceSearchInput?.value || dom.voiceTranscriptBox?.getAttribute('data-query') || '').trim();

    if (!searchQuery) {
      setVoicePrompt('Type or say a topic first, for example "how do vaccines work".', 'warn');
      dom.voiceSearchInput?.focus();
      return;
    }
    if (!window.GeminiService) return;

    stopVoiceListening();
    const submit = dom.btnSubmitVoiceSearch;
    const idleHtml = submit ? submit.innerHTML : '';
    if (submit) {
      submit.disabled = true;
      submit.innerHTML = '<span class="spinner" aria-hidden="true"></span><span>Preparing lesson...</span>';
    }

    try {
      const result = await window.GeminiService.searchTopicVoice(searchQuery);

      if (!result || result.notFound) {
        const ai = window.GeminiService.isConfigured();
        setVoicePrompt(
          ai
            ? window.GeminiService.describeReason(result && result.fallbackReason)
            : `No built-in lesson matches "${searchQuery}". The built-in topics are photosynthesis, Indus Valley, gravity, Ohm's law and computer RAM. AI is not connected on this site, so only these topics work. You can add your own free Gemini key in My profile to learn about any topic.`,
          'warn'
        );
        return;
      }

      loadLesson(result);
      if (dom.lessonSelect) dom.lessonSelect.value = result.id;
      closeVoiceModal();
      dom.readerTitle?.scrollIntoView({ behavior: 'smooth', block: 'start' });

      if (result.source === 'demo') {
        toast(`Opened the built-in lesson "${result.title}". ${window.GeminiService.describeReason(result.fallbackReason)}`, 'info');
      }
    } catch (err) {
      console.error('[VoiceSearch] Load error:', err);
      setVoicePrompt('Something went wrong while preparing the lesson. Try again.', 'warn');
    } finally {
      if (submit) {
        submit.disabled = false;
        submit.innerHTML = idleHtml;
      }
    }
  }

  // -------------------------------------------------------------------
  // 4G. CUSTOM TEXT PASTE & FILE IMPORT (Tab 1 Read & Absorb)
  // -------------------------------------------------------------------
  const SAMPLE_RAM_TEXT = `Terna Engineering College, Nerul
Subject: Computer Organization & Architecture
Topic: RAM - Random Access Memory

RAM is the temporary working memory of a computer system. It stores programs and data that are currently being actively used by the CPU processor.

Characteristics of RAM:
1. High speed memory: RAM operates at electronic nanosecond speeds compared to slower mechanical storage.
2. Temporary / volatile memory: Data is lost completely when power is switched off or restarted.
3. More RAM generally allows more applications and browser tabs to run simultaneously without system lag.

Types of RAM:
- SRAM (Static RAM): Extremely high speed, used in CPU cache memory, does not require periodic electric refresh.
- DRAM (Dynamic RAM): Standard computer memory, stores data in microscopic capacitor cells, needs periodic refresh cycles.
- SDRAM & DDR: Double Data Rate memory (DDR, DDR2, DDR3, DDR4, DDR5) transfers data on both rising and falling clock edges.

Dual In-line Memory Module (DIMM):
A DIMM is a compact circuit board containing RAM chips that snaps directly into memory sockets on a desktop or laptop motherboard.`;

  function initCustomTextControls() {
    if (!dom.btnOpenPasteModal) return;

    dom.btnOpenPasteModal.addEventListener('click', openPasteModal);
    if (dom.btnPasteModalClose) dom.btnPasteModalClose.addEventListener('click', closePasteModal);
    if (dom.btnCancelPasteModal) dom.btnCancelPasteModal.addEventListener('click', closePasteModal);

    // Browse Text File (.txt, .md)
    if (dom.btnUploadTextFile && dom.customTextFileInput) {
      dom.btnUploadTextFile.addEventListener('click', () => {
        dom.customTextFileInput.click();
      });
      dom.customTextFileInput.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (file) {
          handleUploadedTextFile(file);
        }
      });
    }

    // Load Sample College RAM Notes (Terna College notes from screenshot)
    if (dom.btnLoadSampleRamNotes) {
      dom.btnLoadSampleRamNotes.addEventListener('click', () => {
        if (dom.customTextTitle) dom.customTextTitle.value = 'Computer science: RAM and memory (sample notes)';
        if (dom.customTextCategory) dom.customTextCategory.value = 'Computer Science';
        if (dom.customTextInput) dom.customTextInput.value = SAMPLE_RAM_TEXT;
        updateCustomTextStats();
      });
    }

    // Clear Text
    if (dom.btnClearCustomText) {
      dom.btnClearCustomText.addEventListener('click', () => {
        if (dom.customTextTitle) dom.customTextTitle.value = '';
        if (dom.customTextInput) dom.customTextInput.value = '';
        if (dom.customTextFileInput) dom.customTextFileInput.value = '';
        updateCustomTextStats();
      });
    }

    // Live Stats Counter on input
    if (dom.customTextInput) {
      dom.customTextInput.addEventListener('input', updateCustomTextStats);
    }

    // Submit Custom Text
    if (dom.btnSubmitCustomText) {
      dom.btnSubmitCustomText.addEventListener('click', handleCustomTextSubmit);
    }

    // Populate saved custom lessons on startup
    syncSavedCustomLessonsToSelect();
  }

  function openPasteModal() {
    if (!dom.pasteTextModal) return;
    updateCustomTextStats();
    openDialog(dom.pasteTextModal);
  }

  function closePasteModal() {
    closeDialog(dom.pasteTextModal);
  }

  function handleUploadedTextFile(file) {
    if (!file) return;
    if (file.size > 500 * 1024) {
      toast('That file is larger than 500 KB. Paste a shorter section instead.', 'warn');
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      if (dom.customTextInput) dom.customTextInput.value = String(e.target.result || '');
      if (dom.customTextTitle && !dom.customTextTitle.value.trim()) {
        const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ');
        dom.customTextTitle.value = cleanName.charAt(0).toUpperCase() + cleanName.slice(1);
      }
      updateCustomTextStats();
    };
    reader.onerror = () => toast('That file could not be read. Use a plain .txt or .md file.', 'error');
    reader.readAsText(file);
  }

  function updateCustomTextStats() {
    const raw = dom.customTextInput?.value || '';
    const words = raw.trim() ? raw.trim().split(/\s+/).filter(Boolean) : [];
    const wordCount = words.length;
    const estMinutes = Math.max(1, Math.ceil(wordCount / 140));
    const paragraphs = raw.split(/\n+/).filter(p => p.trim().length > 0).length;

    if (dom.customTextWordCount) dom.customTextWordCount.textContent = `Words: ${wordCount}`;
    if (dom.customTextReadTime) dom.customTextReadTime.textContent = `Reading time: about ${wordCount > 0 ? estMinutes : 0} min`;
    if (dom.customTextParaCount) dom.customTextParaCount.textContent = `Paragraphs: ${paragraphs}`;
  }

  function createCustomLessonObject(rawText, userTitle, userCategory) {
    let paragraphs = String(rawText)
      .split(/\r?\n\s*\r?\n/)
      .map(p => p.trim().replace(/\s*\r?\n\s*/g, ' '))
      .filter(p => p.length > 0);

    // One long block is a wall of text: break it into groups of about three sentences
    if (paragraphs.length === 1 && paragraphs[0].length > 400) {
      const sentences = paragraphs[0].match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) || [paragraphs[0]];
      paragraphs = [];
      for (let i = 0; i < sentences.length; i += 3) {
        paragraphs.push(sentences.slice(i, i + 3).join('').trim());
      }
    }

    const firstLine = paragraphs[0] || '';
    const title = (userTitle || '').trim()
      || (firstLine.length > 45 ? firstLine.slice(0, 42) + '...' : firstLine)
      || 'My notes';
    const category = (userCategory || '').trim() || 'My notes';
    const totalWords = String(rawText).split(/\s+/).filter(Boolean).length;

    // Key points are real sentences from the notes, never filler
    const keyPoints = [];
    paragraphs.forEach(p => {
      if (keyPoints.length < 3 && p.length > 20) {
        const sentence = p.split(/[.!?]/)[0].trim();
        if (sentence.length > 15) keyPoints.push(sentence + '.');
      }
    });

    const content = paragraphs.join('\n\n');
    return {
      id: 'custom_' + Date.now(),
      source: 'custom',
      title,
      category,
      summary: paragraphs[0] ? (paragraphs[0].slice(0, 160) + (paragraphs[0].length > 160 ? '...' : '')) : 'Your notes, reformatted for easier reading.',
      readingTime: `${Math.max(1, Math.ceil(totalWords / 140))} min read`,
      content,
      keyPoints
      // podcast and flowchart are built from `content` when the lesson opens
    };
  }

  function handleCustomTextSubmit() {
    const rawText = dom.customTextInput?.value.trim() || '';
    if (rawText.length < 15) {
      toast('Paste or upload at least two or three sentences first.', 'warn');
      dom.customTextInput?.focus();
      return;
    }

    const customLesson = createCustomLessonObject(
      rawText,
      dom.customTextTitle?.value,
      dom.customTextCategory?.value
    );

    loadLesson(customLesson); // saves it, adds it to the lesson list and opens it
    if (dom.lessonSelect) dom.lessonSelect.value = customLesson.id;
    closePasteModal();
    dom.readerTitle?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function addCustomLessonToSelect(lesson) {
    if (!dom.lessonSelect || !lesson || !lesson.id) return;
    const group = dom.customLessonsOptGroup || dom.lessonSelect.querySelector('#customLessonsOptGroup');
    if (!group) return;
    group.style.display = '';
    if (!group.querySelector(`option[value="${CSS.escape(lesson.id)}"]`)) {
      const opt = document.createElement('option');
      opt.value = lesson.id;
      opt.textContent = lesson.title;
      group.insertBefore(opt, group.firstChild);
    }
  }

  function isBuiltInLesson(id) {
    return Boolean(window.DemoData?.lessons?.[id]);
  }

  function updateDeleteLessonButton() {
    if (!dom.btnDeleteLesson) return;
    dom.btnDeleteLesson.hidden = isBuiltInLesson(state.currentLessonId);
  }

  function initLessonDelete() {
    if (!dom.btnDeleteLesson) return;
    dom.btnDeleteLesson.addEventListener('click', async () => {
      const id = state.currentLessonId;
      if (isBuiltInLesson(id)) return;
      const title = state.currentLessonData?.title || 'this lesson';
      const ok = await window.UI.confirm(`Delete "${title}" from this device? Built-in lessons are not affected.`, {
        title: 'Delete lesson',
        confirmLabel: 'Delete'
      });
      if (!ok) return;
      if (window.StorageService) window.StorageService.deleteCustomLesson(id);
      dom.lessonSelect?.querySelector(`option[value="${CSS.escape(id)}"]`)?.remove();
      const group = dom.customLessonsOptGroup;
      if (group && !group.querySelector('option')) group.style.display = 'none';
      if (dom.lessonSelect) dom.lessonSelect.value = 'photosynthesis';
      loadLesson('photosynthesis');
      toast('Lesson deleted.', 'success');
    });
  }

  function syncSavedCustomLessonsToSelect() {
    if (!window.StorageService || !window.StorageService.getCustomLessons) return;
    const customList = window.StorageService.getCustomLessons();
    if (Array.isArray(customList) && customList.length > 0) {
      customList.forEach(lesson => {
        addCustomLessonToSelect(lesson);
      });
    }
  }

  function escapeHtml(text) {
    if (text === null || text === undefined) return '';
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // -------------------------------------------------------------------
  // 5. "MY BRAIN PROFILE" CALIBRATION MODAL CONTROLS
  // -------------------------------------------------------------------
  function openProfileModal() {
    if (!dom.profileModal) return;
    syncProfileModalFromStorage();
    if (dom.apiKeyTestResult) dom.apiKeyTestResult.style.display = 'none';
    if (dom.inputGeminiApiKey) dom.inputGeminiApiKey.type = 'password';
    openDialog(dom.profileModal, () => {
      // Closing without saving drops the live preview and puts the saved look back
      if (window.StorageService) window.StorageService.applyProfile(window.StorageService.getProfile());
    });
  }

  function closeProfileModal() {
    closeDialog(dom.profileModal);
  }

  function syncProfileModalFromStorage() {
    if (!window.StorageService) return;
    const profile = window.StorageService.getProfile();

    // 1. Theme Swatches
    dom.themeCards.forEach(card => {
      const themeVal = card.getAttribute('data-theme-val');
      if (themeVal === profile.theme) {
        card.classList.add('active');
        card.setAttribute('aria-checked', 'true');
      } else {
        card.classList.remove('active');
        card.setAttribute('aria-checked', 'false');
      }
    });

    // 2. Font Cards
    if (dom.fontCardLexend && dom.fontCardOpenDyslexic) {
      if (profile.font === 'opendyslexic') {
        dom.fontCardOpenDyslexic.classList.add('active');
        dom.fontCardOpenDyslexic.setAttribute('aria-checked', 'true');
        dom.fontCardLexend.classList.remove('active');
        dom.fontCardLexend.setAttribute('aria-checked', 'false');
      } else {
        dom.fontCardLexend.classList.add('active');
        dom.fontCardLexend.setAttribute('aria-checked', 'true');
        dom.fontCardOpenDyslexic.classList.remove('active');
        dom.fontCardOpenDyslexic.setAttribute('aria-checked', 'false');
      }
    }

    // 3. Sliders & Live Badges
    if (dom.sliderFontSize) {
      dom.sliderFontSize.value = profile.fontSize;
      if (dom.labelFontSizeVal) dom.labelFontSizeVal.textContent = `${profile.fontSize}px`;
    }
    if (dom.sliderLetterSpacing) {
      dom.sliderLetterSpacing.value = profile.letterSpacing;
      if (dom.labelLetterSpacingVal) dom.labelLetterSpacingVal.textContent = `${profile.letterSpacing}em`;
    }
    if (dom.sliderLineHeight) {
      dom.sliderLineHeight.value = profile.lineHeight;
      if (dom.labelLineHeightVal) dom.labelLineHeightVal.textContent = profile.lineHeight;
    }
    if (dom.sliderWordSpacing) {
      dom.sliderWordSpacing.value = profile.wordSpacing;
      if (dom.labelWordSpacingVal) dom.labelWordSpacingVal.textContent = `${profile.wordSpacing}em`;
    }

    // 4. API Key & Site Access PIN
    if (dom.inputGeminiApiKey) {
      dom.inputGeminiApiKey.value = window.StorageService.getApiKey();
    }
    if (dom.chkApiKeySessionOnly && window.StorageService.isApiKeySessionOnly) {
      dom.chkApiKeySessionOnly.checked = window.StorageService.isApiKeySessionOnly();
    }
    if (dom.inputSiteAccessPin && window.StorageService.getAccessPin) {
      dom.inputSiteAccessPin.value = window.StorageService.getAccessPin();
    }
    if (dom.siteAccessPinBadge && window.GeminiService) {
      const sec = window.GeminiService.getStatus().security || {};
      dom.siteAccessPinBadge.textContent = sec.pinRequired ? '(required by this site)' : '(if this site asks for a PIN)';
      dom.siteAccessPinBadge.style.color = sec.pinRequired ? 'var(--warn)' : '';
    }

    // 5. Focus & Privacy + Indian DPDP Age/Guardian Consent
    const focus = (profile && profile.focus) || { mode: 'browser', intervention: 'ask', sensitivity: 'balanced' };
    if (dom.focusModeCards && dom.focusModeCards.length) {
      dom.focusModeCards.forEach((card) => {
        const isSelected = card.getAttribute('data-focus-mode') === focus.mode;
        card.classList.toggle('active', isSelected);
        card.setAttribute('aria-checked', String(isSelected));
      });
    }
    if (dom.selectFocusIntervention) dom.selectFocusIntervention.value = focus.intervention || 'ask';
    if (dom.selectFocusSensitivity) dom.selectFocusSensitivity.value = focus.sensitivity || 'balanced';

    const consent = (profile && profile.privacyConsent) || { ageGroup: 'unset', guardianConfirmed: false };
    if (dom.selectUserAgeGroup) dom.selectUserAgeGroup.value = consent.ageGroup || 'unset';
    if (dom.chkGuardianConsent) dom.chkGuardianConsent.checked = Boolean(consent.guardianConfirmed);
    updateGuardianConsentVisibility();

    updateApiKeyBadge();
    updateHeaderPillLabels(profile);
  }

  function updateGuardianConsentVisibility() {
    if (!dom.selectUserAgeGroup || !dom.guardianConsentRow) return;
    const ageVal = dom.selectUserAgeGroup.value;
    const isMinor = ageVal === 'under_18';
    dom.guardianConsentRow.style.display = isMinor ? 'flex' : 'none';
    if (dom.dpdpConsentStatus) {
      if (isMinor && dom.chkGuardianConsent && dom.chkGuardianConsent.checked) {
        dom.dpdpConsentStatus.textContent = 'Parent/guardian confirmation recorded locally on this device.';
      } else if (isMinor) {
        dom.dpdpConsentStatus.textContent = 'Parent/guardian confirmation recommended before using optional focus features.';
      } else if (ageVal === 'adult_18_plus') {
        dom.dpdpConsentStatus.textContent = 'Adult learner/educator selected. All preferences remain local on this device.';
      } else {
        dom.dpdpConsentStatus.textContent = '';
      }
    }
  }

  function saveProfileModal() {
    if (!window.StorageService) return;

    // Determine active theme
    let selectedTheme = 'sky';
    dom.themeCards.forEach(card => {
      if (card.classList.contains('active')) {
        selectedTheme = card.getAttribute('data-theme-val') || 'sky';
      }
    });

    // Determine active font
    const selectedFont = dom.fontCardOpenDyslexic?.classList.contains('active') ? 'opendyslexic' : 'lexend';

    const updates = {
      theme: selectedTheme,
      font: selectedFont,
      fontSize: parseInt(dom.sliderFontSize?.value || '18', 10),
      letterSpacing: parseFloat(dom.sliderLetterSpacing?.value || '0.12'),
      lineHeight: parseFloat(dom.sliderLineHeight?.value || '1.85'),
      wordSpacing: parseFloat(dom.sliderWordSpacing?.value || '0.28'),
      hasOnboarded: true
    };

    // Determine selected Focus & Privacy mode
    let selectedFocusMode = 'browser';
    if (dom.focusModeCards && dom.focusModeCards.length) {
      dom.focusModeCards.forEach((card) => {
        if (card.classList.contains('active')) {
          selectedFocusMode = card.getAttribute('data-focus-mode') || 'browser';
        }
      });
    }
    const selectedSens = dom.selectFocusSensitivity ? dom.selectFocusSensitivity.value : 'balanced';
    const graceMap = { low: 75, balanced: 45, high: 30 };
    updates.focus = {
      mode: selectedFocusMode,
      intervention: dom.selectFocusIntervention ? dom.selectFocusIntervention.value : 'ask',
      sensitivity: selectedSens,
      graceSeconds: graceMap[selectedSens] || 45
    };

    // Save Indian DPDP age & guardian consent confirmation
    const selectedAge = dom.selectUserAgeGroup ? dom.selectUserAgeGroup.value : 'unset';
    updates.privacyConsent = {
      ageGroup: selectedAge,
      guardianConfirmed: selectedAge === 'under_18' && Boolean(dom.chkGuardianConsent && dom.chkGuardianConsent.checked),
      policyVersion: '1.0-IN',
      policyAcceptedAt: Date.now()
    };

    // Save profile updates (the key is saved first so the status chip updates once)
    if (dom.inputGeminiApiKey) {
      window.StorageService.setApiKey(dom.inputGeminiApiKey.value, {
        sessionOnly: Boolean(dom.chkApiKeySessionOnly && dom.chkApiKeySessionOnly.checked)
      });
    }
    if (dom.inputSiteAccessPin && window.StorageService.setAccessPin) {
      window.StorageService.setAccessPin(dom.inputSiteAccessPin.value);
    }
    const saved = window.StorageService.saveProfile(updates);

    updateHeaderPillLabels(saved);
    updateApiKeyBadge();
    closeProfileModal();
    toast('Settings saved.', 'success');
  }

  const THEME_NAMES = {
    'cream': 'Cream',
    'yellow': 'Soft yellow',
    'mint': 'Cool mint',
    'sky': 'Sky',
    'dark-comfort': 'Dark comfort'
  };

  function updateHeaderPillLabels(profile) {
    const p = profile || (window.StorageService ? window.StorageService.getProfile() : {});
    const theme = THEME_NAMES[p.theme] ? p.theme : 'sky';
    const isDys = String(p.font || '').toLowerCase() === 'opendyslexic';

    if (dom.themeToggleLabel) dom.themeToggleLabel.textContent = `Theme: ${THEME_NAMES[theme]}`;
    if (dom.fontToggleLabel) dom.fontToggleLabel.textContent = isDys ? 'Font: OpenDyslexic' : 'Font: Lexend';
    if (dom.btnQuickFont) {
      dom.btnQuickFont.classList.toggle('is-active', isDys);
      dom.btnQuickFont.setAttribute('aria-pressed', String(isDys));
    }

    dom.quickThemeBtns.forEach((btn) => {
      const on = btn.getAttribute('data-quick-theme') === theme;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  }

  function updateApiKeyBadge() {
    updateHomeStatus();
    if (!dom.apiKeyBadge || !window.GeminiService) return;
    const st = window.GeminiService.getStatus();
    const label = dom.apiKeyBadge.querySelector('span:last-child');
    const text = st.mode === 'server' ? 'AI live' : st.mode === 'own' ? 'AI live (your key)' : 'Offline demo';
    dom.apiKeyBadge.classList.remove('chip-live', 'chip-demo', 'chip-error');
    dom.apiKeyBadge.classList.add(st.mode === 'demo' ? 'chip-demo' : (st.lastError ? 'chip-error' : 'chip-live'));
    if (label) label.textContent = st.lastError && st.mode !== 'demo' ? `${text}, last call failed` : text;
    dom.apiKeyBadge.title = st.mode === 'demo'
      ? (demoExplanation(st) || 'Offline lessons are showing. AI is not connected on this site. You can add your own free Gemini key in My profile.')
      : st.lastError
        ? window.GeminiService.describeReason(st.lastError.reason || st.lastError)
        : `AI features are on${st.providerLabel ? '. Last answer: ' + st.providerLabel + (st.model ? ' (' + st.model + ')' : '') : ''}.`;
  }

  // -------------------------------------------------------------------
  // 6. QUICK CONTROLS LISTENERS
  // -------------------------------------------------------------------
  function initQuickControls() {
    // Quick Theme Swatch Buttons in Header
    dom.quickThemeBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const theme = btn.getAttribute('data-quick-theme');
        if (theme && window.StorageService) {
          window.StorageService.saveProfile({ theme });
          updateHeaderPillLabels();
        }
      });
    });

    // Quick Theme Cycle Button
    if (dom.btnQuickThemeCycle) {
      dom.btnQuickThemeCycle.addEventListener('click', () => {
        if (!window.StorageService) return;
        const currentTheme = window.StorageService.getProfile().theme || 'cream';
        const currentIndex = THEMES_LIST.indexOf(currentTheme);
        const nextTheme = THEMES_LIST[(currentIndex + 1) % THEMES_LIST.length];
        window.StorageService.saveProfile({ theme: nextTheme });
        updateHeaderPillLabels();
      });
    }

    // Quick Font Toggle Button
    if (dom.btnQuickFont) {
      dom.btnQuickFont.addEventListener('click', () => {
        if (!window.StorageService) return;
        const currentFont = window.StorageService.getProfile().font || 'lexend';
        const nextFont = currentFont === 'lexend' ? 'opendyslexic' : 'lexend';
        window.StorageService.saveProfile({ font: nextFont });
        updateHeaderPillLabels();
      });
    }

    // Quick Reading Ruler Toggle Button
    if (dom.btnQuickRuler) {
      dom.btnQuickRuler.addEventListener('click', toggleReadingRuler);
    }

    // Bionic reading and syllable dots: remembered between visits
    if (dom.btnToggleBionic) {
      dom.btnToggleBionic.addEventListener('click', () => {
        if (!window.ReaderTools) return;
        const on = window.ReaderTools.toggleBionic();
        syncReaderToggleButtons();
        if (window.StorageService) window.StorageService.saveProfile({ bionicEnabled: on });
        renderLessonContent();
      });
    }

    if (dom.btnToggleSyllables) {
      dom.btnToggleSyllables.addEventListener('click', () => {
        if (!window.ReaderTools) return;
        const on = window.ReaderTools.toggleSyllables();
        syncReaderToggleButtons();
        if (window.StorageService) window.StorageService.saveProfile({ syllablesEnabled: on });
        renderLessonContent();
      });
    }

    // Lesson picker
    if (dom.lessonSelect) {
      dom.lessonSelect.addEventListener('change', (e) => loadLesson(e.target.value));
    }

    // Brain break
    if (dom.btnTriggerBreak) dom.btnTriggerBreak.addEventListener('click', () => triggerBrainBreak(false));
    if (dom.btnCloseBreakModal) dom.btnCloseBreakModal.addEventListener('click', closeBrainBreak);
    if (dom.btnResumeStudy) dom.btnResumeStudy.addEventListener('click', closeBrainBreak);

    // My profile modal
    if (dom.btnOpenProfileModal) dom.btnOpenProfileModal.addEventListener('click', openProfileModal);
    if (dom.btnCloseProfileModal) dom.btnCloseProfileModal.addEventListener('click', closeProfileModal);
    if (dom.btnSaveProfile) dom.btnSaveProfile.addEventListener('click', saveProfileModal);

    if (dom.btnResetDefaults) {
      dom.btnResetDefaults.addEventListener('click', () => {
        if (!window.StorageService) return;
        window.StorageService.resetProfile();
        syncProfileModalFromStorage();
        syncReaderPrefs();
        toast('Back to the recommended settings.', 'info');
      });
    }

    // Theme and font cards: click or Enter/Space, applied live as a preview
    const activate = (el, handler) => {
      el.addEventListener('click', handler);
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handler();
        }
      });
    };

    if (dom.focusModeCards && dom.focusModeCards.length) {
      dom.focusModeCards.forEach((card) => {
        activate(card, () => {
          dom.focusModeCards.forEach((c) => {
            c.classList.remove('active');
            c.setAttribute('aria-checked', 'false');
          });
          card.classList.add('active');
          card.setAttribute('aria-checked', 'true');
        });
      });
    }

    if (dom.selectUserAgeGroup) {
      dom.selectUserAgeGroup.addEventListener('change', updateGuardianConsentVisibility);
    }
    if (dom.chkGuardianConsent) {
      dom.chkGuardianConsent.addEventListener('change', updateGuardianConsentVisibility);
    }

    const openPrivacyModal = () => {
      if (dom.privacyPolicyModal) openDialog(dom.privacyPolicyModal);
    };
    const closePrivacyModal = () => {
      if (dom.privacyPolicyModal) closeDialog(dom.privacyPolicyModal);
    };
    if (dom.btnOpenPrivacyModal) dom.btnOpenPrivacyModal.addEventListener('click', openPrivacyModal);
    if (dom.btnHomePrivacy) dom.btnHomePrivacy.addEventListener('click', openPrivacyModal);
    if (dom.btnClosePrivacyModal) dom.btnClosePrivacyModal.addEventListener('click', closePrivacyModal);
    if (dom.btnAcceptPrivacyModal) dom.btnAcceptPrivacyModal.addEventListener('click', closePrivacyModal);

    dom.themeCards.forEach(card => {
      activate(card, () => {
        dom.themeCards.forEach(c => {
          c.classList.remove('active');
          c.setAttribute('aria-checked', 'false');
        });
        card.classList.add('active');
        card.setAttribute('aria-checked', 'true');
        const themeVal = card.getAttribute('data-theme-val');
        if (themeVal) document.documentElement.setAttribute('data-theme', themeVal);
      });
    });

    const pickFont = (font) => {
      const isDys = font === 'opendyslexic';
      dom.fontCardOpenDyslexic?.classList.toggle('active', isDys);
      dom.fontCardOpenDyslexic?.setAttribute('aria-checked', String(isDys));
      dom.fontCardLexend?.classList.toggle('active', !isDys);
      dom.fontCardLexend?.setAttribute('aria-checked', String(!isDys));
      document.documentElement.setAttribute('data-font', font);
    };
    if (dom.fontCardLexend) activate(dom.fontCardLexend, () => pickFont('lexend'));
    if (dom.fontCardOpenDyslexic) activate(dom.fontCardOpenDyslexic, () => pickFont('opendyslexic'));

    // Sliders preview live
    const bindSlider = (slider, label, cssVar, unit) => {
      if (!slider) return;
      slider.addEventListener('input', (e) => {
        const val = e.target.value;
        if (label) label.textContent = `${val}${unit}`;
        document.documentElement.style.setProperty(cssVar, `${val}${unit}`);
      });
    };
    bindSlider(dom.sliderFontSize, dom.labelFontSizeVal, '--base-font-size', 'px');
    bindSlider(dom.sliderLetterSpacing, dom.labelLetterSpacingVal, '--letter-spacing', 'em');
    bindSlider(dom.sliderLineHeight, dom.labelLineHeightVal, '--line-height', '');
    bindSlider(dom.sliderWordSpacing, dom.labelWordSpacingVal, '--word-spacing', 'em');

    // Optional own Gemini key: show or hide, test, remove
    if (dom.btnToggleApiKeyVisibility && dom.inputGeminiApiKey) {
      dom.btnToggleApiKeyVisibility.addEventListener('click', () => {
        const hidden = dom.inputGeminiApiKey.type === 'password';
        dom.inputGeminiApiKey.type = hidden ? 'text' : 'password';
        dom.btnToggleApiKeyVisibility.setAttribute('aria-pressed', String(hidden));
        dom.btnToggleApiKeyVisibility.setAttribute('aria-label', hidden ? 'Hide the key' : 'Show the key');
      });
    }

    if (dom.btnTestApiKey && window.GeminiService) {
      const idleHtml = dom.btnTestApiKey.innerHTML;
      dom.btnTestApiKey.addEventListener('click', async () => {
        const box = dom.apiKeyTestResult;
        dom.btnTestApiKey.disabled = true;
        dom.btnTestApiKey.innerHTML = '<span class="spinner" aria-hidden="true"></span><span>Testing...</span>';
        if (box) {
          box.style.display = 'block';
          box.textContent = 'Checking the connection...';
          box.style.color = '';
        }
        try {
          // Test the key as typed, even before it is saved
          const res = await window.GeminiService.testConnection(dom.inputGeminiApiKey ? dom.inputGeminiApiKey.value : '');
          if (box) {
            box.textContent = res.message;
            box.style.color = res.ok ? 'var(--ok)' : 'var(--bad)';
          }
        } catch (e) {
          if (box) {
            box.textContent = 'The test could not run. Check your internet connection.';
            box.style.color = 'var(--bad)';
          }
        } finally {
          dom.btnTestApiKey.disabled = false;
          dom.btnTestApiKey.innerHTML = idleHtml;
        }
      });
    }

    if (dom.btnClearApiKey && dom.inputGeminiApiKey) {
      dom.btnClearApiKey.addEventListener('click', () => {
        dom.inputGeminiApiKey.value = '';
        if (window.StorageService) window.StorageService.clearApiKey();
        if (dom.apiKeyTestResult) dom.apiKeyTestResult.style.display = 'none';
        updateApiKeyBadge();
        toast('Key removed from this device.', 'info');
      });
    }

    if (dom.btnClearAccessPin && dom.inputSiteAccessPin) {
      dom.btnClearAccessPin.addEventListener('click', () => {
        dom.inputSiteAccessPin.value = '';
        if (window.StorageService && window.StorageService.clearAccessPin) window.StorageService.clearAccessPin();
        toast('Site access PIN cleared from this tab.', 'info');
      });
    }

    if (dom.btnWipeAllData) {
      dom.btnWipeAllData.addEventListener('click', async () => {
        const ok = await window.UI.confirm(
          'This removes your Gemini key, your settings, saved notes, your own lessons and progress from this device, then restarts MindForge.',
          { title: 'Erase everything on this device?', confirmLabel: 'Erase and restart' }
        );
        if (ok && window.StorageService) {
          window.StorageService.wipeAllLocalData();
          window.location.reload();
        }
      });
    }

    // Keep the header chips in step with the rest of the app
    if (dom.apiKeyBadge) {
      dom.apiKeyBadge.addEventListener('click', () => {
        if (!window.GeminiService) return;
        const st = window.GeminiService.getStatus();
        const why = demoExplanation(st);
        if (st.mode === 'demo' && why) {
          toast(why, 'warn', { duration: 10000 });
        } else {
          openProfileModal();
        }
      });
    }
    window.addEventListener('brainProfileUpdated', (e) => updateHeaderPillLabels(e.detail));
    window.addEventListener('geminiKeyUpdated', updateApiKeyBadge);
    window.addEventListener('geminiStatusChanged', updateApiKeyBadge);
  }

  // Button state for the two reading toggles
  function syncReaderToggleButtons() {
    if (!window.ReaderTools) return;
    const pairs = [
      [dom.btnToggleBionic, dom.bionicToggleLabel, 'Bionic', window.ReaderTools.isBionicActive()],
      [dom.btnToggleSyllables, dom.syllablesToggleLabel, 'Syllables', window.ReaderTools.isSyllablesActive()]
    ];
    pairs.forEach(([btn, label, name, on]) => {
      if (!btn) return;
      btn.setAttribute('aria-pressed', String(on));
      btn.classList.toggle('is-active', on);
      if (label) label.textContent = `${name}: ${on ? 'ON' : 'OFF'}`;
    });
  }

  // Apply the saved reading preferences (bionic, syllables) before the first lesson is drawn
  function syncReaderPrefs() {
    if (!window.ReaderTools || !window.StorageService) return;
    const p = window.StorageService.getProfile();
    window.ReaderTools.setBionic(Boolean(p.bionicEnabled));
    window.ReaderTools.setSyllables(Boolean(p.syllablesEnabled));
    syncReaderToggleButtons();
    if (dom.readerContentArea && state.currentLessonData) renderLessonContent();
  }

  // -------------------------------------------------------------------
  // 6B. CONTENT GENERATOR (uses Gemini and all website AI keys)
  // -------------------------------------------------------------------
  function inlineGenMd(escaped) {
    return escaped
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/__(.+?)__/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*(?!\s)([^*]+?)\*(?!\*)/g, '$1$2');
  }

  function renderGenMarkdown(md) {
    if (!md) return '';
    const out = [];
    let para = [];
    let list = null;
    let inCode = false;
    let codeLines = [];

    const flushPara = () => {
      if (para.length) { out.push('<p>' + para.join('<br>') + '</p>'); para = []; }
    };
    const flushList = () => {
      if (list) {
        out.push('<' + list.type + '>' + list.items.map((i) => '<li>' + i + '</li>').join('') + '</' + list.type + '>');
        list = null;
      }
    };
    const addItem = (type, text) => {
      flushPara();
      if (!list || list.type !== type) { flushList(); list = { type, items: [] }; }
      list.items.push(inlineGenMd(text));
    };

    escapeHtml(md).split(/\r?\n/).forEach((raw) => {
      const trimmed = raw.trim();
      if (trimmed.startsWith('```')) {
        flushPara();
        flushList();
        if (inCode) {
          out.push('<pre><code>' + codeLines.join('\n') + '</code></pre>');
          codeLines = [];
          inCode = false;
        } else {
          inCode = true;
        }
        return;
      }
      if (inCode) {
        codeLines.push(raw);
        return;
      }
      let m;
      if (!trimmed) { flushPara(); flushList(); }
      else if ((m = /^(#{1,6})\s+(.*)$/.exec(trimmed))) {
        flushPara(); flushList();
        const tag = m[1].length >= 4 ? 'h4' : m[1].length === 1 ? 'h2' : 'h3';
        out.push('<' + tag + '>' + inlineGenMd(m[2]) + '</' + tag + '>');
      }
      else if ((m = /^[-*•]\s+(.*)$/.exec(trimmed))) addItem('ul', m[1]);
      else if ((m = /^\d+[.)]\s+(.*)$/.exec(trimmed))) addItem('ol', m[1]);
      else { flushList(); para.push(inlineGenMd(trimmed)); }
    });
    if (inCode && codeLines.length) out.push('<pre><code>' + codeLines.join('\n') + '</code></pre>');
    flushPara();
    flushList();
    return out.join('');
  }

  function genMarkdownToPlain(md) {
    return String(md || '')
      .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[^\n]*\n?/g, '').replace(/```/g, ''))
      .split(/\r?\n/)
      .map((line) => line.trim()
        .replace(/^#{1,6}\s+/, '')
        .replace(/^[-*•]\s+/, '')
        .replace(/\*\*(.+?)\*\*/g, '$1')
        .replace(/__(.+?)__/g, '$1')
        .replace(/`([^`]+)`/g, '$1'))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function extractGenTitleAndBody(rawText, fallbackTopic) {
    const lines = String(rawText || '').trim().split(/\r?\n/);
    let title = '';
    if (lines.length && /^#\s+(.+)$/.test(lines[0].trim())) {
      title = lines[0].trim().replace(/^#\s+/, '').replace(/\*\*/g, '').trim();
      lines.shift();
      while (lines.length && !lines[0].trim()) lines.shift();
    }
    if (!title) {
      const clean = String(fallbackTopic || '').trim().replace(/\s+/g, ' ');
      title = clean.length > 52 ? clean.slice(0, 49) + '...' : (clean || 'Generated content');
    }
    return { title, body: lines.join('\n').trim() || String(rawText || '').trim() };
  }

  function initContentGenerator() {
    const providersList = document.getElementById('genProvidersList');
    const btnRefresh = document.getElementById('btnGenRefreshProviders');
    const providerSelect = document.getElementById('contentGenProvider');
    const btnGenerate = document.getElementById('btnGenerateContent');
    const btnClear = document.getElementById('btnClearGenContent');
    const btnVoice = document.getElementById('btnGenVoiceToggle');
    const micIcon = document.getElementById('genMicIcon');
    const micLabel = document.getElementById('genMicLabel');
    const voiceStatus = document.getElementById('genVoiceStatus');
    const topicInput = document.getElementById('contentGenTopic');
    const typeSelect = document.getElementById('contentGenType');
    const toneSelect = document.getElementById('contentGenTone');
    const lengthSelect = document.getElementById('contentGenLength');
    const sampleChips = document.querySelectorAll('.gen-sample-chip');
    const progressBox = document.getElementById('contentGenProgress');
    const progressText = document.getElementById('contentGenProgressText');
    const errorNote = document.getElementById('contentGenErrorNote');
    const resultBox = document.getElementById('contentGenResult');
    const resultTitle = document.getElementById('contentGenResultTitle');
    const sourceNote = document.getElementById('contentGenSourceNote');
    const outputArea = document.getElementById('contentGenOutput');
    const providerBadge = document.getElementById('contentGenProviderBadge');
    const modelBadge = document.getElementById('contentGenModelBadge');
    const btnRead = document.getElementById('btnReadGenContent');
    const readIcon = document.getElementById('readGenIcon');
    const readLabel = document.getElementById('readGenLabel');
    const btnCopy = document.getElementById('btnCopyGenContent');
    const copyLabel = document.getElementById('copyGenLabel');
    const btnOpenReader = document.getElementById('btnOpenGenInReader');
    const btnSave = document.getElementById('btnSaveGenContent');
    const saveLabel = document.getElementById('saveGenLabel');

    if (!btnGenerate || !topicInput) return;

    const genState = {
      active: null, // { title, body, rawText, providerLabel, model, noteId }
      isListening: false,
      listenBase: '',
      isReading: false
    };

    function syncGenProviders() {
      if (!window.GeminiService) return;
      const st = window.GeminiService.getStatus();
      const serverProviders = Array.isArray(st.providers) ? st.providers : [];
      const ownKey = window.GeminiService.getApiKey();

      if (providersList) {
        const chips = [];
        serverProviders.forEach((p) => {
          const cls = p.configured ? 'chip-live' : 'chip-demo';
          const stateText = p.configured ? 'ready' : 'no key';
          chips.push(`<span class="chip ${cls}"><span class="dot"></span><span>${escapeHtml(p.label)}: ${stateText}</span></span>`);
        });
        if (ownKey) {
          chips.push('<span class="chip chip-live"><span class="dot"></span><span>Your Gemini key: ready</span></span>');
        }
        if (!chips.length) {
          const msg = st.backend === 'unreachable' ? 'Server not reached (offline demo)' : 'No keys found';
          chips.push(`<span class="chip chip-demo"><span class="dot"></span><span>${escapeHtml(msg)}</span></span>`);
        }
        providersList.innerHTML = chips.join('');
      }

      if (providerSelect) {
        const prev = providerSelect.value || 'auto';
        const opts = [{ value: 'auto', label: 'Auto (try all configured keys in order)' }];
        serverProviders.filter((p) => p.configured).forEach((p) => {
          opts.push({ value: p.id, label: `${p.label} only (website key)` });
        });
        if (ownKey) {
          opts.push({ value: 'own', label: 'Your own Gemini key (browser)' });
        }
        providerSelect.innerHTML = opts.map((o) => `<option value="${escapeHtml(o.value)}">${escapeHtml(o.label)}</option>`).join('');
        if (opts.some((o) => o.value === prev)) providerSelect.value = prev;
      }
    }

    function stopGenVoice(quiet) {
      if (genState.isListening && window.SpeechEngine) window.SpeechEngine.stopListening();
      genState.isListening = false;
      if (btnVoice) btnVoice.setAttribute('aria-pressed', 'false');
      setIcon(micIcon, 'mic');
      if (micLabel) micLabel.textContent = 'Speak prompt';
      if (!quiet && voiceStatus) voiceStatus.textContent = 'Type a topic or press Speak prompt to dictate.';
    }

    function stopGenReading() {
      if (genState.isReading && window.SpeechEngine) window.SpeechEngine.stop();
      genState.isReading = false;
      setIcon(readIcon, 'volume');
      if (readLabel) readLabel.textContent = 'Read aloud';
    }

    if (btnVoice) {
      btnVoice.addEventListener('click', () => {
        const se = window.SpeechEngine;
        if (genState.isListening) { stopGenVoice(false); return; }
        if (!se || !se.isRecognitionSupported) {
          if (voiceStatus) voiceStatus.textContent = 'Speech recognition is not supported in this browser. Type your prompt instead.';
          return;
        }
        genState.listenBase = topicInput.value.trim();
        genState.isListening = true;
        btnVoice.setAttribute('aria-pressed', 'true');
        setIcon(micIcon, 'stop');
        if (micLabel) micLabel.textContent = 'Stop listening';
        if (voiceStatus) voiceStatus.textContent = 'Listening... say your topic clearly.';

        se.startListening({
          lang: (se.getVoiceLang && se.getVoiceLang()) || 'en-IN',
          continuous: true,
          onResult: ({ text }) => {
            if (!genState.isListening) return;
            const base = genState.listenBase;
            topicInput.value = base + (base && text ? ' ' : '') + (text || '');
          },
          onError: () => {
            stopGenVoice(true);
            if (voiceStatus) voiceStatus.textContent = 'Could not hear audio. Check microphone permission or type your topic.';
          },
          onEnd: () => {
            if (genState.isListening) stopGenVoice(false);
          }
        });
      });
    }

    topicInput.addEventListener('input', () => {
      if (genState.isListening) stopGenVoice(false);
    });

    sampleChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        const t = chip.getAttribute('data-type');
        const p = chip.getAttribute('data-topic') || chip.textContent.trim();
        if (typeSelect && t) typeSelect.value = t;
        topicInput.value = p;
        topicInput.focus();
      });
    });

    if (btnRefresh && window.GeminiService) {
      btnRefresh.addEventListener('click', async () => {
        btnRefresh.disabled = true;
        await window.GeminiService.checkBackendProxy(true);
        syncGenProviders();
        updateApiKeyBadge();
        btnRefresh.disabled = false;
        toast('Website AI status refreshed.', 'info');
      });
    }

    btnGenerate.addEventListener('click', async () => {
      const topic = topicInput.value.trim();
      if (!topic) {
        toast('Type or speak a topic first.', 'warn');
        topicInput.focus();
        return;
      }
      if (!window.GeminiService) {
        toast('AI service is not loaded. Reload the page and try again.', 'error');
        return;
      }

      stopGenVoice(false);
      stopGenReading();

      await window.GeminiService.checkBackendProxy();
      syncGenProviders();

      if (!window.GeminiService.isConfigured()) {
        const st = window.GeminiService.getStatus();
        const why = demoExplanation(st) || 'No AI keys are available yet. Add your keys to .env and start MindForge via dev-server.js, or add your own Gemini key in My profile.';
        if (errorNote) { errorNote.textContent = why; errorNote.hidden = false; }
        toast(why, 'warn');
        return;
      }

      const selectedProvider = providerSelect ? providerSelect.value : 'auto';
      const idleHtml = btnGenerate.innerHTML;
      btnGenerate.disabled = true;
      btnGenerate.innerHTML = '<span class="spinner" aria-hidden="true"></span><span>Generating...</span>';
      if (errorNote) errorNote.hidden = true;
      if (resultBox) resultBox.classList.remove('active');
      if (progressBox) progressBox.style.display = 'flex';
      if (progressText) {
        progressText.textContent = selectedProvider === 'auto'
          ? 'Generating content using the website AI chain...'
          : `Asking ${providerSelect.options[providerSelect.selectedIndex]?.text || selectedProvider}...`;
      }

      try {
        const result = await window.GeminiService.generateContent(topic, {
          contentType: typeSelect ? typeSelect.value : 'explain',
          tone: toneSelect ? toneSelect.value : 'friendly',
          length: lengthSelect ? lengthSelect.value : 'medium',
          provider: selectedProvider
        });

        if (!result || !result.text) {
          toast('AI returned an empty response. Try again.', 'warn');
          return;
        }

        const extracted = extractGenTitleAndBody(result.text, topic);
        genState.active = {
          title: extracted.title,
          body: extracted.body,
          rawText: result.text,
          providerLabel: result.providerLabel || 'AI',
          model: result.model || '',
          noteId: null
        };

        if (resultTitle) resultTitle.textContent = extracted.title;
        if (outputArea) outputArea.innerHTML = renderGenMarkdown(extracted.body);
        if (providerBadge) providerBadge.textContent = `Written by ${genState.active.providerLabel}`;
        if (modelBadge) {
          modelBadge.textContent = genState.active.model;
          modelBadge.hidden = !genState.active.model;
        }
        if (sourceNote) {
          const earlierFailures = (result.attempts || []).filter((a) => a.outcome !== 'ok' && a.outcome !== 'skipped' && a.provider !== result.provider);
          if (earlierFailures.length) {
            sourceNote.textContent = `Fallback used: ${earlierFailures.map((a) => `${a.provider} (${a.outcome})`).join(', ')} did not answer, so ${genState.active.providerLabel} stepped in.`;
            sourceNote.hidden = false;
          } else {
            sourceNote.hidden = true;
          }
        }
        if (saveLabel) saveLabel.textContent = 'Save report';
        if (resultBox) {
          resultBox.classList.add('active');
          resultBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        toast(`Generated with ${genState.active.providerLabel}.`, 'success');
      } catch (err) {
        console.error('[ContentGenerator] Error:', err);
        const st = window.GeminiService.getStatus();
        let msg = window.GeminiService.describeReason((err && err.reason) || 'network', err && err.via);
        if (err && err.reason === 'no-key' && demoExplanation(st)) msg = demoExplanation(st);
        if (err && Array.isArray(err.attempts) && err.attempts.length) {
          msg += ' Attempts: ' + err.attempts.map((a) => `${a.provider}${a.model ? '/' + a.model : ''}: ${a.outcome}`).join('; ') + '.';
        }
        if (errorNote) { errorNote.textContent = msg; errorNote.hidden = false; }
        toast(msg, 'error');
      } finally {
        btnGenerate.disabled = false;
        btnGenerate.innerHTML = idleHtml;
        if (progressBox) progressBox.style.display = 'none';
      }
    });

    if (btnClear) {
      btnClear.addEventListener('click', () => {
        stopGenVoice(false);
        stopGenReading();
        genState.active = null;
        topicInput.value = '';
        if (resultBox) resultBox.classList.remove('active');
        if (outputArea) outputArea.innerHTML = '';
        if (errorNote) errorNote.hidden = true;
      });
    }

    if (btnRead) {
      btnRead.addEventListener('click', () => {
        if (!genState.active || !window.SpeechEngine || !window.SpeechEngine.isSupported) {
          toast('Reading aloud is not supported in this browser.', 'warn');
          return;
        }
        if (genState.isReading) { stopGenReading(); return; }
        const speechText = genMarkdownToPlain(genState.active.rawText);
        if (!speechText) return;
        genState.isReading = true;
        setIcon(readIcon, 'stop');
        if (readLabel) readLabel.textContent = 'Stop reading';
        window.SpeechEngine.speakText(speechText, {
          onEnd: () => stopGenReading(),
          onError: () => { stopGenReading(); toast('Reading aloud failed on this device.', 'warn'); }
        });
      });
    }

    if (btnCopy) {
      btnCopy.addEventListener('click', async () => {
        if (!genState.active) return;
        const text = genState.active.rawText;
        let ok = false;
        try {
          if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(text);
            ok = true;
          }
        } catch (e) { /* fallback below */ }
        if (!ok) {
          try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.setAttribute('readonly', '');
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            ok = document.execCommand('copy');
            document.body.removeChild(ta);
          } catch (e) { ok = false; }
        }
        if (ok) {
          if (copyLabel) { copyLabel.textContent = 'Copied'; setTimeout(() => { copyLabel.textContent = 'Copy'; }, 2000); }
          toast('Copied to clipboard.', 'success');
        } else {
          toast('Copy was blocked by the browser. Select the text and copy it by hand.', 'warn');
        }
      });
    }

    if (btnOpenReader) {
      btnOpenReader.addEventListener('click', () => {
        if (!genState.active) return;
        stopGenReading();
        const plain = genMarkdownToPlain(genState.active.body);
        const lesson = createCustomLessonObject(plain, genState.active.title, `AI (${genState.active.providerLabel})`);
        lesson.providerLabel = genState.active.providerLabel;
        loadLesson(lesson);
        if (dom.lessonSelect) dom.lessonSelect.value = lesson.id;
        goTo('tab-read');
        toast('Opened in Read with bionic text, syllables and read-aloud.', 'success');
      });
    }

    if (btnSave) {
      btnSave.addEventListener('click', () => {
        if (!genState.active || !window.StorageService || !window.StorageService.saveNote) return;
        const wasSaved = Boolean(genState.active.noteId);
        const saved = window.StorageService.saveNote({
          id: genState.active.noteId || undefined,
          title: genState.active.title,
          essay: genState.active.rawText,
          bullets: [],
          upgrades: [],
          source: 'ai',
          providerLabel: genState.active.providerLabel
        });
        if (!saved) {
          toast('Could not save. Browser storage may be full or blocked.', 'error');
          return;
        }
        genState.active.noteId = saved.id;
        if (saveLabel) saveLabel.textContent = 'Saved';
        toast(wasSaved ? 'Saved report updated.' : 'Saved to Saved reports.', 'success', window.CreativeStudio && window.CreativeStudio.openSavedNotes
          ? { actionLabel: 'Open list', onAction: () => window.CreativeStudio.openSavedNotes() }
          : undefined);
      });
    }

    document.addEventListener('mindforge:tabchange', (e) => {
      if (e && e.detail && e.detail.tab === 'generate') {
        syncGenProviders();
        return;
      }
      stopGenVoice(true);
      stopGenReading();
    });

    window.addEventListener('geminiStatusChanged', syncGenProviders);
    window.addEventListener('geminiKeyUpdated', syncGenProviders);
    syncGenProviders();
  }

  // -------------------------------------------------------------------
  // 6C. SECURITY HANDLERS (Site Access PIN & optional Turnstile check)
  // -------------------------------------------------------------------
  function initSecurityHandlers() {
    const pinModal = document.getElementById('accessPinModal');
    const pinInput = document.getElementById('accessPinPromptInput');
    const pinErr = document.getElementById('accessPinModalError');
    const btnPinClose = document.getElementById('btnCloseAccessPinModal');
    const btnPinCancel = document.getElementById('btnCancelAccessPin');
    const btnPinSubmit = document.getElementById('btnSubmitAccessPin');

    const turnModal = document.getElementById('turnstileModal');
    const turnBox = document.getElementById('turnstileWidgetContainer');
    const btnTurnClose = document.getElementById('btnCloseTurnstileModal');
    const btnTurnCancel = document.getElementById('btnCancelTurnstile');

    let turnstileScriptPromise = null;

    function loadTurnstileApi() {
      if (window.turnstile) return Promise.resolve(window.turnstile);
      if (turnstileScriptPromise) return turnstileScriptPromise;
      turnstileScriptPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        s.async = true;
        s.defer = true;
        s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('Turnstile failed to initialize')));
        s.onerror = () => reject(new Error('Could not load security check script'));
        document.head.appendChild(s);
      });
      return turnstileScriptPromise;
    }

    function promptAccessPin(message) {
      if (!pinModal || !pinInput) return Promise.resolve(false);
      return new Promise((resolve) => {
        let settled = false;
        const finish = (ok) => {
          if (settled) return;
          settled = true;
          closeDialog(pinModal);
          resolve(ok);
        };

        pinInput.value = '';
        if (pinErr) {
          pinErr.textContent = message || '';
          pinErr.hidden = !message;
        }

        const onSubmit = () => {
          const val = pinInput.value.trim();
          if (!val) {
            if (pinErr) { pinErr.textContent = 'Enter the site access PIN.'; pinErr.hidden = false; }
            pinInput.focus();
            return;
          }
          if (window.StorageService && window.StorageService.setAccessPin) window.StorageService.setAccessPin(val);
          if (dom.inputSiteAccessPin) dom.inputSiteAccessPin.value = val;
          finish(true);
        };

        if (btnPinSubmit) btnPinSubmit.onclick = onSubmit;
        if (btnPinCancel) btnPinCancel.onclick = () => finish(false);
        if (btnPinClose) btnPinClose.onclick = () => finish(false);
        pinInput.onkeydown = (e) => {
          if (e.key === 'Enter') { e.preventDefault(); onSubmit(); }
        };
        openDialog(pinModal, () => finish(false));
      });
    }

    async function ensureTurnstileToken(siteKey) {
      if (!siteKey) return '';
      if (!turnModal || !turnBox) return '';

      let api;
      try { api = await loadTurnstileApi(); } catch (e) { return ''; }

      return new Promise((resolve) => {
        let settled = false;
        let widgetId = null;
        const finish = (token) => {
          if (settled) return;
          settled = true;
          try { if (widgetId !== null && api.remove) api.remove(widgetId); } catch (e) { /* ignore */ }
          turnBox.innerHTML = '';
          closeDialog(turnModal);
          resolve(token || '');
        };

        if (btnTurnCancel) btnTurnCancel.onclick = () => finish('');
        if (btnTurnClose) btnTurnClose.onclick = () => finish('');
        openDialog(turnModal, () => finish(''));

        turnBox.innerHTML = '';
        widgetId = api.render(turnBox, {
          sitekey: siteKey,
          theme: document.documentElement.getAttribute('data-theme') === 'dark-comfort' ? 'dark' : 'light',
          callback: (token) => finish(token),
          'error-callback': () => finish(''),
          'expired-callback': () => finish('')
        });
      });
    }

    window.MindForgeSecurity = { promptAccessPin, ensureTurnstileToken };
  }

  // -------------------------------------------------------------------
  // 7. INITIALIZE APPLICATION
  // -------------------------------------------------------------------
  function init() {
    initDomReferences();
    initSecurityHandlers();
    initTabListeners();
    initPacerEngine();
    initReadingRuler();
    initQuickControls();
    initSpeechEngineControls();
    initPodcastControls();
    initFlowchartControls();
    initScannerControls();
    initVoiceSearchControls();
    initCustomTextControls();   // also puts saved notes and scans into the lesson picker
    initLessonDelete();
    initContentGenerator();

    // Saved reading preferences first, so the first lesson is drawn the way the student left it
    if (window.SpeechEngine && window.StorageService) {
      window.SpeechEngine.setVoiceLang(window.StorageService.getProfile().voiceLang || 'en-IN');
    }
    syncReaderPrefs();

    // Is this someone who has used MindForge before? (Decided before the first lesson is stored.)
    const priorStats = window.StorageService ? window.StorageService.getStats() : {};
    state.returning = Boolean(window.StorageService && window.StorageService.getLastLessonId()) ||
      Object.keys(priorStats).some((k) => Number(priorStats[k]) > 0);

    // Tab: always the Home page first. A link like #gym (the installed-app shortcuts) goes straight to that space.
    switchTab(tabFromHash() || 'tab-home');
    // Older #panelGym style links make the browser scroll to that section once the page has loaded. Start at the top instead.
    window.addEventListener('load', () => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }), { once: true });

    // Lesson: the one the student was reading, if it still exists
    let startId = window.StorageService ? window.StorageService.getLastLessonId() : null;
    const known = startId && (isBuiltInLesson(startId) ||
      (window.StorageService && window.StorageService.getCustomLessons().some(l => l.id === startId)));
    if (!known) startId = 'photosynthesis';
    loadLesson(startId);
    renderHome();

    updateHeaderPillLabels(window.StorageService ? window.StorageService.getProfile() : {});
    updateApiKeyBadge();
    initServiceWorker();
  }

  let deferredInstallPrompt = null;

  function initServiceWorker() {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js')
          .then((registration) => {
            console.log('[PWA] service worker ready, scope', registration.scope);
          })
          .catch((err) => {
            console.warn('[PWA] Service Worker registration failed:', err);
          });
      });
    }

    // PWA Install Prompt Listener
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      const btnInstall = document.getElementById('btnInstallPwa');
      if (btnInstall) {
        btnInstall.style.display = 'inline-flex';
        btnInstall.hidden = false;
        btnInstall.addEventListener('click', async () => {
          if (!deferredInstallPrompt) return;
          deferredInstallPrompt.prompt();
          const { outcome } = await deferredInstallPrompt.userChoice;
          console.log(`[PWA] Install prompt outcome: ${outcome}`);
          deferredInstallPrompt = null;
          btnInstall.style.display = 'none';
        });
      }
    });

    window.addEventListener('appinstalled', () => {
      console.log('[PWA] MindForge was successfully installed!');
      const btnInstall = document.getElementById('btnInstallPwa');
      if (btnInstall) btnInstall.style.display = 'none';
    });
  }

  // Bootstrapping
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})(window, document);
