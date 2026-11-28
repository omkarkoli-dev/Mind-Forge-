/**
 * MINDFORGE - Brain gym (tab 3)
 *  1. Oral viva        explain a topic out loud; graded on ideas, never on spelling
 *  2. Fix the system   lateral-thinking puzzles answered by voice
 *  3. Letter tracer    b / d / p / q in glowing sand, with a real check of the trace
 *  4. Trophy wall      badges and progress, saved on this device
 */

(function (window, document) {
  'use strict';

  const SE = () => window.SpeechEngine;
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function escapeHtml(text) {
    if (text === null || text === undefined) return '';
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Titles saved by older versions (or the AI) may carry emoji; the interface shows plain words
  function plain(text) {
    return String(text || '').replace(/[\p{Extended_Pictographic}️‍]/gu, '').replace(/\s+/g, ' ').trim();
  }

  function toast(message, type) {
    if (window.UI) window.UI.toast(message, { type: type || 'info' });
  }

  function setIcon(el, name) {
    if (window.UI && el) window.UI.setIcon(el, name);
  }

  function plural(n, one, many) {
    return `${n} ${n === 1 ? one : many}`;
  }

  const state = {
    activeSubArena: 'viva',

    activeVivaIndex: 0,
    activeVivaResult: null,
    isPlayingVivaAudio: false,

    activeLateralIndex: 0,
    activeLateralResult: null,
    isPlayingLateralAudio: false,

    activeLetter: 'b',
    activeTrickMode: 'bd',
    glowColor: '#F59E0B',
    strokeWidth: 10,
    isTracing: false,
    activePointer: null,
    lastX: 0,
    lastY: 0,
    tracedStrokeCount: 0,
    tracedLetters: new Set(),
    particles: [],
    rafId: null
  };

  let dom = {};

  function cacheDom() {
    const $ = (id) => document.getElementById(id);
    dom = {
      btnQuickTrophyWall: $('btnQuickTrophyWall'),
      quickTrophyCountLabel: $('quickTrophyCountLabel'),
      subtabs: ['Viva', 'Lateral', 'Tracer', 'Trophies'].map((n) => $('subtabGym' + n)),
      panels: ['Viva', 'Lateral', 'Tracer', 'Trophies'].map((n) => $('panelGym' + n)),

      vivaTopicGrid: $('vivaTopicGrid'),
      vivaActiveTopicTitle: $('vivaActiveTopicTitle'),
      vivaActivePromptText: $('vivaActivePromptText'),
      btnGymVivaMic: $('btnGymVivaMic'),
      gymVivaMicIcon: $('gymVivaMicIcon'),
      gymVivaMicLabel: $('gymVivaMicLabel'),
      gymVivaMicDot: $('gymVivaMicDot'),
      gymVivaVoiceStatus: $('gymVivaVoiceStatus'),
      gymVivaWordCount: $('gymVivaWordCount'),
      gymVivaTranscript: $('gymVivaTranscript'),
      btnGymVivaLoadSample: $('btnGymVivaLoadSample'),
      btnGymVivaClear: $('btnGymVivaClear'),
      btnGymVivaSubmit: $('btnGymVivaSubmit'),
      gymVivaLoading: $('gymVivaLoading'),
      gymVivaResultCard: $('gymVivaResultCard'),
      gymVivaScoreVal: $('gymVivaScoreVal'),
      gymVivaEvalHeading: $('gymVivaEvalHeading'),
      btnGymVivaPlayAudio: $('btnGymVivaPlayAudio'),
      gymVivaAudioIcon: $('gymVivaAudioIcon'),
      gymVivaAudioLabel: $('gymVivaAudioLabel'),
      gymVivaStrengthsList: $('gymVivaStrengthsList'),
      gymVivaTipBox: $('gymVivaTipBox'),
      btnGymVivaNextTopic: $('btnGymVivaNextTopic'),

      lateralChallengeSelector: $('lateralChallengeSelector'),
      lateralActiveBadgeTag: $('lateralActiveBadgeTag'),
      lateralActiveTitle: $('lateralActiveTitle'),
      lateralActiveScenario: $('lateralActiveScenario'),
      lateralActiveChallenge: $('lateralActiveChallenge'),
      lateralSchematicViewport: $('lateralSchematicViewport'),
      btnGymLateralMic: $('btnGymLateralMic'),
      gymLateralMicIcon: $('gymLateralMicIcon'),
      gymLateralMicLabel: $('gymLateralMicLabel'),
      gymLateralMicDot: $('gymLateralMicDot'),
      gymLateralVoiceStatus: $('gymLateralVoiceStatus'),
      gymLateralWordCount: $('gymLateralWordCount'),
      gymLateralTranscript: $('gymLateralTranscript'),
      btnGymLateralLoadSample: $('btnGymLateralLoadSample'),
      btnGymLateralClear: $('btnGymLateralClear'),
      btnGymLateralSubmit: $('btnGymLateralSubmit'),
      gymLateralLoading: $('gymLateralLoading'),
      gymLateralResultCard: $('gymLateralResultCard'),
      gymLateralBadgeIcon: $('gymLateralBadgeIcon'),
      gymLateralBadgeTitle: $('gymLateralBadgeTitle'),
      gymLateralWhyItWorks: $('gymLateralWhyItWorks'),
      btnGymLateralPlayAudio: $('btnGymLateralPlayAudio'),
      gymLateralAudioIcon: $('gymLateralAudioIcon'),
      gymLateralAudioLabel: $('gymLateralAudioLabel'),

      btnTrickModeBD: $('btnTrickModeBD'),
      btnTrickModePQ: $('btnTrickModePQ'),
      bedTrickTitle: $('bedTrickTitle'),
      bedTrickSubtitle: $('bedTrickSubtitle'),
      bedLeftEmoji: $('bedLeftEmoji'),
      bedLeftLetter: $('bedLeftLetter'),
      bedLeftLabel: $('bedLeftLabel'),
      bedMiddleMattress: $('bedMiddleMattress'),
      bedRightEmoji: $('bedRightEmoji'),
      bedRightLetter: $('bedRightLetter'),
      bedRightLabel: $('bedRightLabel'),
      bedTrickRuleText: $('bedTrickRuleText'),
      btnPlayBedStoryAudio: $('btnPlayBedStoryAudio'),
      tracerLetterBtns: Array.prototype.slice.call(document.querySelectorAll('.tracer-letter-btn[data-letter]')),
      tracerActiveLetterBadge: $('tracerActiveLetterBadge'),
      tracerActiveWordEmoji: $('tracerActiveWordEmoji'),
      tracerActiveRhyme: $('tracerActiveRhyme'),
      btnTracerSpeakRhyme: $('btnTracerSpeakRhyme'),
      sandColorBtns: Array.prototype.slice.call(document.querySelectorAll('.sand-color-btn[data-glow]')),
      btnSandStrokeMed: $('btnSandStrokeMed'),
      btnSandStrokeBold: $('btnSandStrokeBold'),
      btnSandClear: $('btnSandClear'),
      btnSandCheckTrace: $('btnSandCheckTrace'),
      sandCanvas: $('sandCanvas'),
      sandCanvasContainer: $('sandCanvasContainer'),
      sandStencilHint: $('sandStencilHint'),
      sandStrokeCountText: $('sandStrokeCountText'),
      tracerGuideTitle: $('tracerGuideTitle'),
      tracerGuideStepsList: $('tracerGuideStepsList'),

      trophyVivaCount: $('trophyVivaCount'),
      trophyBadgeCount: $('trophyBadgeCount'),
      trophyLetterMastery: $('trophyLetterMastery'),
      trophyGridContainer: $('trophyGridContainer')
    };
  }

  /* ------------------------------------------------------------------ */
  /* Shared helpers                                                       */
  /* ------------------------------------------------------------------ */

  // Arrow-key navigation for radio groups and tab lists (one tab stop, arrows move and select)
  function rovingGroup(container, itemSelector, onActivate) {
    if (!container) return;
    container.addEventListener('keydown', (e) => {
      if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      const items = Array.prototype.slice.call(container.querySelectorAll(itemSelector));
      const at = items.indexOf(document.activeElement);
      if (at === -1) return;
      e.preventDefault();
      let next;
      if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = items.length - 1;
      else next = (at + (/Right|Down/.test(e.key) ? 1 : -1) + items.length) % items.length;
      items[next].focus();
      onActivate(items[next], next);
    });
  }

  function setRoving(items, activeIndex) {
    items.forEach((el, i) => { el.tabIndex = i === activeIndex ? 0 : -1; });
  }

  function voiceErrorMessage(code) {
    if (code === 'NOT_SUPPORTED') return 'This browser has no speech recognition. Type your answer, or use a sample.';
    if (code === 'not-allowed' || code === 'service-not-allowed') return 'Microphone permission is blocked. Allow it in the address bar, or type your answer.';
    if (code === 'audio-capture') return 'No microphone was found. Type your answer, or use a sample.';
    if (code === 'network') return 'Speech recognition needs an internet connection in this browser. You can type instead.';
    return 'The microphone stopped. Press it again to carry on, or type your answer.';
  }

  /**
   * Microphone + textarea pair. The engine hands back the FULL transcript of a session, so
   * the box is simply "what was there before" + "what was said".
   */
  function createVoiceInput(cfg) {
    const input = { on: false };

    function paint(on) {
      input.on = on;
      if (cfg.btn) {
        cfg.btn.classList.toggle('recording', on);
        cfg.btn.setAttribute('aria-pressed', String(on));
      }
      setIcon(cfg.icon, on ? 'stop' : 'mic');
      if (cfg.label) cfg.label.textContent = on ? 'Stop recording' : cfg.idleLabel;
      if (cfg.dot) cfg.dot.style.display = on ? 'inline-block' : 'none';
    }

    function say(msg) {
      if (cfg.status) cfg.status.textContent = msg;
    }

    input.stop = function (quiet) {
      if (input.on && SE()) SE().stopListening();
      paint(false);
      if (!quiet) say(cfg.readyMessage);
    };

    input.start = function () {
      input.stop(true);
      if (!SE() || !SE().isRecognitionSupported) {
        say(voiceErrorMessage('NOT_SUPPORTED'));
        return;
      }
      const before = (cfg.textarea.value || '').trim();
      paint(true);
      SE().startListening({
        lang: 'en-IN',
        continuous: true,
        onStart: () => say(cfg.listeningMessage),
        onResult: ({ text }) => {
          cfg.textarea.value = before ? `${before} ${text}` : text;
          cfg.onChange();
        },
        onError: (code) => {
          paint(false);
          say(voiceErrorMessage(code));
        },
        onEnd: () => {
          if (input.on) {
            paint(false);
            say(cfg.readyMessage);
          }
        }
      });
    };

    input.toggle = function () {
      if (input.on) input.stop(); else input.start();
    };

    return input;
  }

  // One-shot spoken feedback with a stop toggle. The engine calls onEnd/onError exactly once.
  function toggleSpeech(text, flagKey, paintButton) {
    if (!SE() || !SE().isSupported) {
      toast('This browser cannot read aloud.', 'warn');
      return;
    }
    if (state[flagKey]) {
      SE().stop();
      state[flagKey] = false;
      paintButton(false);
      return;
    }
    state[flagKey] = true;
    paintButton(true);
    SE().speakText(text, {
      rate: 1.0,
      onEnd: () => { state[flagKey] = false; paintButton(false); },
      onError: () => { state[flagKey] = false; paintButton(false); toast('Reading aloud failed on this device.', 'warn'); }
    });
  }

  function sourceNote(afterEl, id, result) {
    if (!afterEl) return;
    let note = document.getElementById(id);
    if (!note) {
      note = document.createElement('p');
      note.id = id;
      note.className = 'source-note';
      note.setAttribute('role', 'note');
      afterEl.insertAdjacentElement('afterend', note);
    }
    if (result && result.source === 'demo') {
      const why = window.GeminiService ? window.GeminiService.describeReason(result.fallbackReason) : '';
      note.textContent = `This is an offline estimate made on your device by matching ideas in your answer. It is not an AI review. ${why}`;
      note.hidden = false;
    } else {
      note.textContent = result && result.model ? `Reviewed by ${result.providerLabel || 'AI'} (${result.model}).` : '';
      note.hidden = !note.textContent;
    }
  }

  /* ------------------------------------------------------------------ */
  /* 1. Sub-navigation                                                    */
  /* ------------------------------------------------------------------ */

  const ARENAS = ['viva', 'lateral', 'tracer', 'trophies'];

  function switchSubArena(arenaId, focusTab) {
    if (!ARENAS.includes(arenaId)) arenaId = 'viva';
    state.activeSubArena = arenaId;

    if (SE()) SE().stop();
    vivaVoice.stop(true);
    lateralVoice.stop(true);
    state.isPlayingVivaAudio = false;
    state.isPlayingLateralAudio = false;
    updateAudioButtons();

    ARENAS.forEach((id, i) => {
      const on = id === arenaId;
      const tab = dom.subtabs[i];
      const panel = dom.panels[i];
      if (tab) {
        tab.classList.toggle('active', on);
        tab.setAttribute('aria-selected', String(on));
        tab.tabIndex = on ? 0 : -1;
        if (on && focusTab) tab.focus();
      }
      if (panel) panel.classList.toggle('active', on);
    });

    if (arenaId !== 'tracer') stopParticles();
    if (arenaId === 'trophies') renderTrophyWall();
  }

  function initSubNavListeners() {
    dom.subtabs.forEach((tab, i) => {
      if (!tab) return;
      tab.setAttribute('aria-controls', 'panelGym' + ['Viva', 'Lateral', 'Tracer', 'Trophies'][i]);
      tab.addEventListener('click', () => switchSubArena(ARENAS[i]));
    });
    rovingGroup(document.querySelector('.gym-subnav'), '.gym-subnav-btn', (el) => {
      switchSubArena(ARENAS[dom.subtabs.indexOf(el)], true);
    });
    if (dom.btnQuickTrophyWall) dom.btnQuickTrophyWall.addEventListener('click', () => switchSubArena('trophies', false));
  }

  /* ------------------------------------------------------------------ */
  /* 2. Oral viva                                                         */
  /* ------------------------------------------------------------------ */

  const vivaVoice = createVoiceInput({
    get btn() { return dom.btnGymVivaMic; },
    get icon() { return dom.gymVivaMicIcon; },
    get label() { return dom.gymVivaMicLabel; },
    get dot() { return dom.gymVivaMicDot; },
    get status() { return dom.gymVivaVoiceStatus; },
    get textarea() { return dom.gymVivaTranscript; },
    idleLabel: 'Start speaking',
    listeningMessage: 'Listening. Explain the idea in your own words, in Hinglish or English.',
    readyMessage: 'Microphone ready. Speak naturally in Hinglish or English.',
    onChange: () => { state.vivaTranscript = dom.gymVivaTranscript.value; updateVivaWordCount(); }
  });

  function getVivaTopicsList() {
    return (window.DemoData && window.DemoData.vivaTopics) || [];
  }

  function renderVivaTopics() {
    if (!dom.vivaTopicGrid) return;
    const topics = getVivaTopicsList();
    dom.vivaTopicGrid.innerHTML = '';

    topics.forEach((topic, idx) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'viva-topic-chip';
      chip.setAttribute('role', 'radio');
      chip.innerHTML = `<span class="viva-chip-title">${escapeHtml(plain(topic.title))}</span><span class="viva-chip-cat">${escapeHtml(plain(topic.category))}</span>`;
      chip.addEventListener('click', () => selectVivaTopic(idx));
      dom.vivaTopicGrid.appendChild(chip);
    });

    selectVivaTopic(state.activeVivaIndex, false);
  }

  function selectVivaTopic(index, resetTranscript) {
    const topics = getVivaTopicsList();
    if (!topics.length) return;
    if (index < 0 || index >= topics.length) index = 0;
    state.activeVivaIndex = index;

    const chips = dom.vivaTopicGrid ? Array.prototype.slice.call(dom.vivaTopicGrid.querySelectorAll('.viva-topic-chip')) : [];
    chips.forEach((c, i) => {
      c.classList.toggle('active', i === index);
      c.setAttribute('aria-checked', String(i === index));
    });
    setRoving(chips, index);

    const t = topics[index];
    if (dom.vivaActiveTopicTitle) dom.vivaActiveTopicTitle.textContent = plain(t.title);
    if (dom.vivaActivePromptText) dom.vivaActivePromptText.textContent = t.prompt;

    if (resetTranscript !== false) {
      vivaVoice.stop(true);
      if (dom.gymVivaTranscript) dom.gymVivaTranscript.value = '';
      updateVivaWordCount();
      if (dom.gymVivaResultCard) dom.gymVivaResultCard.classList.remove('active');
    }
  }

  function wordCount(text) {
    const t = (text || '').trim();
    return t ? t.split(/\s+/).length : 0;
  }

  function updateVivaWordCount() {
    if (dom.gymVivaWordCount) dom.gymVivaWordCount.textContent = plural(wordCount(dom.gymVivaTranscript && dom.gymVivaTranscript.value), 'word', 'words');
  }

  function loadVivaSampleSpeech() {
    const topic = getVivaTopicsList()[state.activeVivaIndex];
    if (topic && topic.demoStudentSpeech && dom.gymVivaTranscript) {
      vivaVoice.stop(true);
      dom.gymVivaTranscript.value = topic.demoStudentSpeech;
      updateVivaWordCount();
      if (dom.gymVivaVoiceStatus) dom.gymVivaVoiceStatus.textContent = 'A sample answer is loaded. Press Check my understanding.';
    }
  }

  function clearVivaTranscript() {
    vivaVoice.stop(true);
    if (dom.gymVivaTranscript) dom.gymVivaTranscript.value = '';
    updateVivaWordCount();
    if (dom.gymVivaResultCard) dom.gymVivaResultCard.classList.remove('active');
  }

  async function submitVivaEvaluation() {
    vivaVoice.stop(true);
    const text = (dom.gymVivaTranscript ? dom.gymVivaTranscript.value : '').trim();
    if (text.length < 5) {
      toast('Say or type your explanation first, or use a sample answer.', 'warn');
      dom.gymVivaTranscript && dom.gymVivaTranscript.focus();
      return;
    }

    const topic = getVivaTopicsList()[state.activeVivaIndex] || {
      id: 'viva-custom',
      title: 'Custom concept',
      prompt: 'Explain the concept simply in your own words.'
    };

    if (dom.gymVivaLoading) dom.gymVivaLoading.style.display = 'flex';
    if (dom.gymVivaResultCard) dom.gymVivaResultCard.classList.remove('active');
    if (dom.btnGymVivaSubmit) dom.btnGymVivaSubmit.disabled = true;
    if (SE()) SE().stop();

    try {
      const evaluation = await window.GeminiService.evaluateOralViva(topic, text);
      state.activeVivaResult = evaluation;
      renderVivaResult(evaluation);

      if (window.StorageService) {
        window.StorageService.saveVivaResult({
          topicId: topic.id,
          topicTitle: plain(topic.title),
          score: evaluation.score,
          source: evaluation.source,
          audioFeedback: evaluation.audioFeedback
        });
        if (evaluation.score >= 9) {
          window.StorageService.awardBadge({
            id: 'badge-viva-master',
            title: 'Oral viva concept master',
            category: 'Oral assessment',
            description: 'Scored 9 or more out of 10 on a spoken explanation, with no marks lost for spelling.'
          });
        }
      }
      updateQuickTrophyBadgeCount();
    } catch (err) {
      console.error('[BrainGym] viva evaluation failed:', err);
      toast('The check could not run. Try again in a moment.', 'error');
    } finally {
      if (dom.gymVivaLoading) dom.gymVivaLoading.style.display = 'none';
      if (dom.btnGymVivaSubmit) dom.btnGymVivaSubmit.disabled = false;
    }
  }

  function renderVivaResult(ev) {
    if (!dom.gymVivaResultCard) return;
    const score = Number(String(ev.score).split('/')[0]) || 0;

    if (dom.gymVivaScoreVal) dom.gymVivaScoreVal.textContent = Number.isInteger(score) ? score : score.toFixed(1);
    if (dom.gymVivaEvalHeading) {
      dom.gymVivaEvalHeading.textContent = score >= 9 ? 'Outstanding grasp of the concept' : score >= 6 ? 'Solid understanding' : 'A good start, with room to grow';
    }

    if (dom.gymVivaStrengthsList) {
      dom.gymVivaStrengthsList.innerHTML = '';
      (ev.strengths || []).forEach((st) => {
        const item = document.createElement('div');
        item.className = 'viva-strength-item';
        item.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#i-check"/></svg><span>${escapeHtml(plain(st))}</span>`;
        dom.gymVivaStrengthsList.appendChild(item);
      });
    }

    if (dom.gymVivaTipBox) {
      dom.gymVivaTipBox.textContent = plain(ev.missingPiece) || 'Keep connecting ideas with everyday pictures and examples.';
    }
    sourceNote(dom.gymVivaTipBox, 'gymVivaSourceNote', ev);

    dom.gymVivaResultCard.classList.add('active');
    dom.gymVivaResultCard.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest' });
  }

  function updateAudioButtons() {
    setIcon(dom.gymVivaAudioIcon, state.isPlayingVivaAudio ? 'stop' : 'volume');
    if (dom.gymVivaAudioLabel) dom.gymVivaAudioLabel.textContent = state.isPlayingVivaAudio ? 'Stop audio' : 'Listen to feedback';
    setIcon(dom.gymLateralAudioIcon, state.isPlayingLateralAudio ? 'stop' : 'volume');
    if (dom.gymLateralAudioLabel) dom.gymLateralAudioLabel.textContent = state.isPlayingLateralAudio ? 'Stop audio' : 'Listen to the review';
  }

  function playVivaAudioFeedback() {
    const r = state.activeVivaResult;
    if (!r || !r.audioFeedback) return;
    toggleSpeech(r.audioFeedback, 'isPlayingVivaAudio', updateAudioButtons);
  }

  function initVivaControls() {
    renderVivaTopics();
    rovingGroup(dom.vivaTopicGrid, '.viva-topic-chip', (el, i) => selectVivaTopic(i));

    if (dom.btnGymVivaMic) dom.btnGymVivaMic.addEventListener('click', vivaVoice.toggle);
    if (dom.btnGymVivaLoadSample) dom.btnGymVivaLoadSample.addEventListener('click', loadVivaSampleSpeech);
    if (dom.btnGymVivaClear) dom.btnGymVivaClear.addEventListener('click', clearVivaTranscript);
    if (dom.btnGymVivaSubmit) dom.btnGymVivaSubmit.addEventListener('click', submitVivaEvaluation);
    if (dom.btnGymVivaPlayAudio) dom.btnGymVivaPlayAudio.addEventListener('click', playVivaAudioFeedback);
    if (dom.btnGymVivaNextTopic) {
      dom.btnGymVivaNextTopic.addEventListener('click', () => {
        const n = getVivaTopicsList().length;
        if (n) selectVivaTopic((state.activeVivaIndex + 1) % n);
      });
    }
    if (dom.gymVivaTranscript) dom.gymVivaTranscript.addEventListener('input', updateVivaWordCount);
  }

  /* ------------------------------------------------------------------ */
  /* 3. Lateral thinking                                                  */
  /* ------------------------------------------------------------------ */

  const lateralVoice = createVoiceInput({
    get btn() { return dom.btnGymLateralMic; },
    get icon() { return dom.gymLateralMicIcon; },
    get label() { return dom.gymLateralMicLabel; },
    get dot() { return dom.gymLateralMicDot; },
    get status() { return dom.gymLateralVoiceStatus; },
    get textarea() { return dom.gymLateralTranscript; },
    idleLabel: 'Say your fix',
    listeningMessage: 'Listening. Describe your fix in Hinglish or English.',
    readyMessage: 'Microphone ready. Speak in Hinglish or English.',
    onChange: updateLateralWordCount
  });

  function getLateralChallengesList() {
    return (window.DemoData && window.DemoData.lateralChallenges) || [];
  }

  function renderLateralChallenges() {
    if (!dom.lateralChallengeSelector) return;
    dom.lateralChallengeSelector.innerHTML = '';
    getLateralChallengesList().forEach((ch, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'lateral-tab-btn';
      btn.setAttribute('role', 'tab');
      btn.textContent = plain(ch.title);
      btn.addEventListener('click', () => selectLateralChallenge(idx));
      dom.lateralChallengeSelector.appendChild(btn);
    });
    selectLateralChallenge(state.activeLateralIndex, false);
  }

  function selectLateralChallenge(index, resetTranscript) {
    const list = getLateralChallengesList();
    if (!list.length) return;
    if (index < 0 || index >= list.length) index = 0;
    state.activeLateralIndex = index;

    const btns = dom.lateralChallengeSelector ? Array.prototype.slice.call(dom.lateralChallengeSelector.querySelectorAll('.lateral-tab-btn')) : [];
    btns.forEach((b, i) => {
      b.classList.toggle('active', i === index);
      b.setAttribute('aria-selected', String(i === index));
    });
    setRoving(btns, index);

    const ch = list[index];
    if (dom.lateralActiveBadgeTag) dom.lateralActiveBadgeTag.textContent = `Superpower target: ${plain(ch.badgeAwarded)}`;
    if (dom.lateralActiveTitle) dom.lateralActiveTitle.textContent = plain(ch.title);
    if (dom.lateralActiveScenario) dom.lateralActiveScenario.textContent = ch.scenario;
    if (dom.lateralActiveChallenge) dom.lateralActiveChallenge.textContent = ch.challenge;
    renderBrokenSystemSchematic(ch.id);

    if (resetTranscript !== false) {
      lateralVoice.stop(true);
      if (dom.gymLateralTranscript) dom.gymLateralTranscript.value = '';
      updateLateralWordCount();
      if (dom.gymLateralResultCard) dom.gymLateralResultCard.classList.remove('active');
    }
  }

  function updateLateralWordCount() {
    if (dom.gymLateralWordCount) dom.gymLateralWordCount.textContent = plural(wordCount(dom.gymLateralTranscript && dom.gymLateralTranscript.value), 'word', 'words');
  }

  // Labels use currentColor and shapes use soft mid-tones, so the drawings read in every theme
  const SCHEMATICS = {
    'monsoon-drain': {
      label: 'A courtyard drain blocked by leaves, with rainwater pooling above it',
      body: `
        <rect x="20" y="150" width="560" height="80" fill="currentColor" opacity=".10" rx="8"/>
        <text x="35" y="176" fill="currentColor" font-size="12" font-weight="700">Courtyard pavement</text>
        <rect x="20" y="108" width="560" height="42" fill="#5B8FD6" opacity=".45" rx="4"/>
        <text x="35" y="134" fill="currentColor" font-size="13" font-weight="700">Flooded rainwater, 15 cm deep</text>
        <rect x="240" y="150" width="120" height="70" fill="#334155" rx="4"/>
        <g stroke="#94A3B8" stroke-width="3"><line x1="260" y1="150" x2="260" y2="220"/><line x1="280" y1="150" x2="280" y2="220"/><line x1="300" y1="150" x2="300" y2="220"/><line x1="320" y1="150" x2="320" y2="220"/><line x1="340" y1="150" x2="340" y2="220"/></g>
        <ellipse cx="280" cy="148" rx="22" ry="10" fill="#B45309"/><ellipse cx="320" cy="146" rx="25" ry="12" fill="#D97706"/><ellipse cx="300" cy="142" rx="30" ry="14" fill="#92400E"/>
        <text x="236" y="98" fill="currentColor" font-size="12" font-weight="800">Clogged flat mesh</text>
        <path d="M 400 90 Q 430 50 480 70" fill="none" stroke="currentColor" stroke-width="2.5" stroke-dasharray="4,4"/>
        <text x="396" y="40" fill="currentColor" font-size="12" font-weight="700">Spatial fix: a raised cone cage?</text>
        <text x="396" y="58" fill="currentColor" font-size="11">Water enters from the sides even if the base is buried.</text>`
    },
    'desert-cooler': {
      label: 'A desert cooler whose fan splashes water out of the tank',
      body: `
        <rect x="80" y="30" width="220" height="180" fill="currentColor" opacity=".08" stroke="currentColor" stroke-width="3" rx="10"/>
        <text x="95" y="60" fill="currentColor" font-size="14" font-weight="700">Desert cooler tank</text>
        <rect x="250" y="70" width="40" height="120" fill="#E3C65C" stroke="#9A7A1A" stroke-width="2"/>
        <circle cx="160" cy="140" r="26" fill="none" stroke="#5B8FD6" stroke-width="4"/><path d="M160 114 L160 166 M134 140 L186 140" stroke="#5B8FD6" stroke-width="4"/>
        <path d="M 290 80 L 390 50" stroke="#5B8FD6" stroke-width="2" stroke-dasharray="3,3"/>
        <path d="M 290 120 L 420 120" stroke="#5B8FD6" stroke-width="2" stroke-dasharray="3,3"/>
        <path d="M 290 160 L 380 200" stroke="#5B8FD6" stroke-width="2" stroke-dasharray="3,3"/>
        <text x="430" y="125" fill="currentColor" font-size="13" font-weight="800">Water splashes out</text>
        <rect x="360" y="150" width="220" height="70" fill="#E3C65C" opacity=".35" stroke="#9A7A1A" rx="8"/>
        <text x="375" y="175" fill="currentColor" font-size="12" font-weight="700">Jugaad micro-troughs?</text>
        <text x="375" y="195" fill="currentColor" font-size="11">Recycled perforated tubes drip evenly by gravity.</text>`
    },
    'default': {
      label: 'A heavy backpack with a jammed wheel at the edge of a staircase step',
      body: `
        <path d="M 40 220 L 160 220 L 160 160 L 280 160 L 280 100 L 400 100 L 400 40 L 560 40" fill="none" stroke="currentColor" stroke-width="6" opacity=".6"/>
        <text x="50" y="210" fill="currentColor" font-size="12" font-weight="700">Step 1</text>
        <text x="170" y="150" fill="currentColor" font-size="12" font-weight="700">Step 2</text>
        <text x="290" y="90" fill="currentColor" font-size="12" font-weight="700">Step 3</text>
        <rect x="180" y="80" width="70" height="90" fill="#7C5CC4" rx="8"/>
        <circle cx="175" cy="165" r="14" fill="#1E293B" stroke="#C0455A" stroke-width="3"/>
        <text x="96" y="115" fill="currentColor" font-size="12" font-weight="800">Wheel jams</text>
        <rect x="360" y="150" width="220" height="70" fill="#5B8FD6" opacity=".3" stroke="#3A68B0" rx="8"/>
        <text x="375" y="175" fill="currentColor" font-size="12" font-weight="700">Tri-star wheel cluster?</text>
        <text x="375" y="195" fill="currentColor" font-size="11">Three wheels pivot smoothly over step edges.</text>`
    }
  };

  function renderBrokenSystemSchematic(challengeId) {
    if (!dom.lateralSchematicViewport) return;
    const s = SCHEMATICS[challengeId] || SCHEMATICS.default;
    dom.lateralSchematicViewport.innerHTML =
      `<svg class="lateral-schematic-svg" viewBox="0 0 600 240" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escapeHtml(s.label)}">${s.body}</svg>`;
  }

  function loadLateralSampleSolution() {
    const ch = getLateralChallengesList()[state.activeLateralIndex];
    if (ch && ch.demoSolution && dom.gymLateralTranscript) {
      lateralVoice.stop(true);
      dom.gymLateralTranscript.value = ch.demoSolution;
      updateLateralWordCount();
      if (dom.gymLateralVoiceStatus) dom.gymLateralVoiceStatus.textContent = 'A sample idea is loaded. Press Submit to earn the badge.';
    }
  }

  function clearLateralTranscript() {
    lateralVoice.stop(true);
    if (dom.gymLateralTranscript) dom.gymLateralTranscript.value = '';
    updateLateralWordCount();
    if (dom.gymLateralResultCard) dom.gymLateralResultCard.classList.remove('active');
  }

  async function submitLateralSolution() {
    lateralVoice.stop(true);
    const text = (dom.gymLateralTranscript ? dom.gymLateralTranscript.value : '').trim();
    if (text.length < 5) {
      toast('Describe your fix first, or use a sample idea.', 'warn');
      dom.gymLateralTranscript && dom.gymLateralTranscript.focus();
      return;
    }

    const ch = getLateralChallengesList()[state.activeLateralIndex] || {
      id: 'lateral-default',
      title: 'Lateral engineering challenge',
      scenario: 'A passive mechanical fix',
      challenge: 'Design a creative workaround using everyday items',
      badgeAwarded: '3D Spatial Architect'
    };

    if (dom.gymLateralLoading) dom.gymLateralLoading.style.display = 'flex';
    if (dom.gymLateralResultCard) dom.gymLateralResultCard.classList.remove('active');
    if (dom.btnGymLateralSubmit) dom.btnGymLateralSubmit.disabled = true;
    if (SE()) SE().stop();

    try {
      const result = await window.GeminiService.evaluateLateralChallenge(ch, text);
      state.activeLateralResult = result;
      renderLateralBadgeAward(result);

      if (window.StorageService) {
        window.StorageService.awardBadge({
          id: `badge-${ch.id}`,
          title: plain(result.badgeAwarded),
          challengeTitle: plain(ch.title),
          description: result.whyItWorks
        });
      }
      updateQuickTrophyBadgeCount();
    } catch (err) {
      console.error('[BrainGym] lateral review failed:', err);
      toast('The review could not run. Try again in a moment.', 'error');
    } finally {
      if (dom.gymLateralLoading) dom.gymLateralLoading.style.display = 'none';
      if (dom.btnGymLateralSubmit) dom.btnGymLateralSubmit.disabled = false;
    }
  }

  function renderLateralBadgeAward(result) {
    if (!dom.gymLateralResultCard) return;
    if (dom.gymLateralBadgeIcon) {
      dom.gymLateralBadgeIcon.textContent = result.ingenuityScore
        ? `Superpower badge unlocked. Ingenuity ${result.ingenuityScore}`
        : 'Superpower badge unlocked';
    }
    if (dom.gymLateralBadgeTitle) dom.gymLateralBadgeTitle.textContent = plain(result.badgeAwarded);
    if (dom.gymLateralWhyItWorks) dom.gymLateralWhyItWorks.textContent = plain(result.whyItWorks);
    sourceNote(dom.gymLateralWhyItWorks, 'gymLateralSourceNote', result);

    dom.gymLateralResultCard.classList.add('active');
    dom.gymLateralResultCard.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest' });
  }

  function playLateralAudioFeedback() {
    const r = state.activeLateralResult;
    if (!r || !r.audioFeedback) return;
    toggleSpeech(r.audioFeedback, 'isPlayingLateralAudio', updateAudioButtons);
  }

  function initLateralControls() {
    renderLateralChallenges();
    rovingGroup(dom.lateralChallengeSelector, '.lateral-tab-btn', (el, i) => selectLateralChallenge(i));

    if (dom.btnGymLateralMic) dom.btnGymLateralMic.addEventListener('click', lateralVoice.toggle);
    if (dom.btnGymLateralLoadSample) dom.btnGymLateralLoadSample.addEventListener('click', loadLateralSampleSolution);
    if (dom.btnGymLateralClear) dom.btnGymLateralClear.addEventListener('click', clearLateralTranscript);
    if (dom.btnGymLateralSubmit) dom.btnGymLateralSubmit.addEventListener('click', submitLateralSolution);
    if (dom.btnGymLateralPlayAudio) dom.btnGymLateralPlayAudio.addEventListener('click', playLateralAudioFeedback);
    if (dom.gymLateralTranscript) dom.gymLateralTranscript.addEventListener('input', updateLateralWordCount);
  }

  /* ------------------------------------------------------------------ */
  /* 4. Letter tracer                                                     */
  /* ------------------------------------------------------------------ */

  const W = 760;
  const H = 420;
  const MASK_SCALE = 0.25;
  const GROOVE = 26;            // width of the glowing letter groove
  const MIN_COVERAGE = 0.65;    // share of the letter that must be traced
  const MIN_PRECISION = 0.6;    // share of the student's trail that must stay near the letter

  let sandCtx = null;
  let fxCanvas = null;
  let fxCtx = null;
  let dpr = 1;
  let playerMask = null;
  let playerWide = null;

  function getTracerLettersData() {
    return (window.DemoData && window.DemoData.tracerLetters) || {};
  }

  function getBedTrickGuide() {
    return (window.DemoData && window.DemoData.bedTrickGuide) || {};
  }

  function setBedTrickMode(mode) {
    state.activeTrickMode = mode;
    const guides = getBedTrickGuide();
    const g = guides[mode] || guides.bd || {};

    [[dom.btnTrickModeBD, 'bd'], [dom.btnTrickModePQ, 'pq']].forEach(([btn, m]) => {
      if (!btn) return;
      btn.classList.toggle('active', mode === m);
      btn.setAttribute('aria-pressed', String(mode === m));
    });

    if (dom.bedTrickTitle) dom.bedTrickTitle.textContent = plain(g.title);
    if (dom.bedTrickSubtitle) dom.bedTrickSubtitle.textContent = plain(g.subtitle);
    if (dom.bedTrickRuleText) dom.bedTrickRuleText.textContent = g.rule || '';

    const bd = mode === 'bd';
    if (dom.bedLeftEmoji) dom.bedLeftEmoji.textContent = bd ? '👍' : '👎';
    if (dom.bedRightEmoji) dom.bedRightEmoji.textContent = bd ? '👍' : '👎';
    if (dom.bedLeftLetter) { dom.bedLeftLetter.textContent = bd ? 'b' : 'p'; dom.bedLeftLetter.style.color = 'var(--brand)'; }
    if (dom.bedRightLetter) { dom.bedRightLetter.textContent = bd ? 'd' : 'q'; dom.bedRightLetter.style.color = 'var(--violet)'; }
    if (dom.bedLeftLabel) dom.bedLeftLabel.textContent = bd ? 'Headboard (left hand)' : 'Loop on the right (left hand)';
    if (dom.bedRightLabel) dom.bedRightLabel.textContent = bd ? 'Footboard (right hand)' : 'Flick on the right (right hand)';
    if (dom.bedMiddleMattress) dom.bedMiddleMattress.style.display = bd ? 'flex' : 'none';

    selectTracerLetter(bd ? 'b' : 'p', false);
  }

  function playBedTrickAudio() {
    const g = getBedTrickGuide()[state.activeTrickMode];
    if (g && g.speech && SE()) SE().speakText(g.speech, { rate: 0.95 });
  }

  function selectTracerLetter(letter, speak) {
    const data = getTracerLettersData();
    if (!data[letter]) letter = 'b';
    state.activeLetter = letter;

    const btns = dom.tracerLetterBtns;
    btns.forEach((btn) => {
      const on = btn.dataset.letter === letter;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-checked', String(on));
    });
    setRoving(btns, btns.findIndex((b) => b.dataset.letter === letter));

    const d = data[letter];
    if (d) {
      if (dom.tracerActiveLetterBadge) dom.tracerActiveLetterBadge.textContent = `Letter ${d.letter}, sound ${d.sound}`;
      if (dom.tracerActiveWordEmoji) dom.tracerActiveWordEmoji.textContent = `${d.emoji || ''} ${String(d.word || '').toUpperCase()}`.trim();
      if (dom.tracerActiveRhyme) dom.tracerActiveRhyme.textContent = d.strokeRhyme || '';
      if (dom.tracerGuideTitle) dom.tracerGuideTitle.textContent = `Stroke order for ${d.letter}`;
      if (dom.tracerGuideStepsList) {
        dom.tracerGuideStepsList.innerHTML = '';
        (d.guideSteps || []).forEach((step) => {
          const row = document.createElement('div');
          row.className = 'guide-step';
          row.textContent = step.replace(/^\d+\.\s*/, '');
          dom.tracerGuideStepsList.appendChild(row);
        });
      }
    }

    clearSandCanvas();
    if (speak) speakTracerRhyme();
  }

  function speakTracerRhyme() {
    const d = getTracerLettersData()[state.activeLetter];
    if (d && SE()) SE().speakText(d.phoneticAudio || d.strokeRhyme, { rate: 0.9 });
  }

  /* ---------- canvas setup ---------- */

  function makeMask() {
    const c = document.createElement('canvas');
    c.width = Math.round(W * MASK_SCALE);
    c.height = Math.round(H * MASK_SCALE);
    const x = c.getContext('2d', { willReadFrequently: true });
    x.setTransform(MASK_SCALE, 0, 0, MASK_SCALE, 0, 0);
    x.lineCap = 'round';
    x.lineJoin = 'round';
    x.strokeStyle = '#000';
    x.fillStyle = '#000';
    return { c, x };
  }

  function initSandCanvas() {
    if (!dom.sandCanvas || sandCtx) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    dom.sandCanvas.width = Math.round(W * dpr);
    dom.sandCanvas.height = Math.round(H * dpr);
    dom.sandCanvas.style.touchAction = 'none';
    sandCtx = dom.sandCanvas.getContext('2d');
    if (!sandCtx) return;
    sandCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Particles live on their own transparent layer so they can fade away
    if (dom.sandCanvasContainer && !reduceMotion) {
      fxCanvas = document.createElement('canvas');
      fxCanvas.className = 'sand-fx';
      fxCanvas.setAttribute('aria-hidden', 'true');
      fxCanvas.width = dom.sandCanvas.width;
      fxCanvas.height = dom.sandCanvas.height;
      fxCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
      dom.sandCanvasContainer.appendChild(fxCanvas);
      fxCtx = fxCanvas.getContext('2d');
      fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    playerMask = makeMask();
    playerWide = makeMask();
    initSandEvents();
    clearSandCanvas();
  }

  function canvasPoint(e) {
    const rect = dom.sandCanvas.getBoundingClientRect();
    return { x: (e.clientX - rect.left) * (W / rect.width), y: (e.clientY - rect.top) * (H / rect.height) };
  }

  function initSandEvents() {
    const canvas = dom.sandCanvas;

    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      state.activePointer = e.pointerId;
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* not capturable */ }
      startSandStroke(canvasPoint(e));
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!state.isTracing || e.pointerId !== state.activePointer) return;
      e.preventDefault();
      const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      (events.length ? events : [e]).forEach((ev) => continueSandStroke(canvasPoint(ev)));
    });

    const finish = (e) => {
      if (state.isTracing && e.pointerId === state.activePointer) endSandStroke();
    };
    canvas.addEventListener('pointerup', finish);
    canvas.addEventListener('pointercancel', finish);
    canvas.addEventListener('lostpointercapture', finish);
  }

  function maskSegment(x0, y0, x1, y1) {
    [[playerMask, state.strokeWidth], [playerWide, state.strokeWidth + 22]].forEach(([m, w]) => {
      m.x.lineWidth = w;
      m.x.beginPath();
      m.x.moveTo(x0, y0);
      m.x.lineTo(x1, y1);
      m.x.stroke();
    });
  }

  function startSandStroke(p) {
    state.isTracing = true;
    state.lastX = p.x;
    state.lastY = p.y;
    maskSegment(p.x, p.y, p.x, p.y);
    spawnSandParticles(p.x, p.y, 10);
  }

  function continueSandStroke(p) {
    if (!sandCtx || !state.isTracing) return;
    sandCtx.save();
    sandCtx.beginPath();
    sandCtx.moveTo(state.lastX, state.lastY);
    sandCtx.lineTo(p.x, p.y);
    sandCtx.lineCap = 'round';
    sandCtx.lineJoin = 'round';
    sandCtx.lineWidth = state.strokeWidth;
    sandCtx.strokeStyle = state.glowColor;
    sandCtx.shadowColor = state.glowColor;
    sandCtx.shadowBlur = 16;
    sandCtx.stroke();
    sandCtx.restore();

    maskSegment(state.lastX, state.lastY, p.x, p.y);

    const dx = p.x - state.lastX;
    const dy = p.y - state.lastY;
    const steps = Math.max(1, Math.floor(Math.hypot(dx, dy) / 8));
    for (let i = 0; i < steps; i++) spawnSandParticles(state.lastX + dx * (i / steps), state.lastY + dy * (i / steps), 1);

    state.lastX = p.x;
    state.lastY = p.y;
  }

  function endSandStroke() {
    state.isTracing = false;
    state.activePointer = null;
    state.tracedStrokeCount++;
    if (dom.sandStrokeCountText) dom.sandStrokeCountText.textContent = `Strokes traced: ${state.tracedStrokeCount}`;
    if (dom.sandStencilHint) dom.sandStencilHint.style.opacity = '0';
  }

  /* ---------- particles (own layer, loop runs only while there is something to draw) ---------- */

  function spawnSandParticles(x, y, count) {
    if (!fxCtx) return;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = Math.random() * 2.2 + 0.4;
      state.particles.push({
        x: x + (Math.random() - 0.5) * 8,
        y: y + (Math.random() - 0.5) * 8,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: Math.random() * 3 + 1.5,
        color: state.glowColor,
        life: 0,
        maxLife: Math.floor(Math.random() * 25 + 20)
      });
    }
    if (state.particles.length > 220) state.particles.splice(0, state.particles.length - 220);
    if (!state.rafId) state.rafId = requestAnimationFrame(tickParticles);
  }

  function tickParticles() {
    state.rafId = null;
    if (!fxCtx) return;
    fxCtx.clearRect(0, 0, W, H);
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= 0.94;
      p.vy *= 0.94;
      p.life++;
      if (p.life >= p.maxLife) { state.particles.splice(i, 1); continue; }
      fxCtx.globalAlpha = 1 - p.life / p.maxLife;
      fxCtx.beginPath();
      fxCtx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      fxCtx.fillStyle = p.color;
      fxCtx.shadowColor = p.color;
      fxCtx.shadowBlur = 8;
      fxCtx.fill();
    }
    fxCtx.globalAlpha = 1;
    if (state.particles.length) state.rafId = requestAnimationFrame(tickParticles);
  }

  function stopParticles() {
    if (state.rafId) cancelAnimationFrame(state.rafId);
    state.rafId = null;
    state.particles = [];
    if (fxCtx) fxCtx.clearRect(0, 0, W, H);
  }

  /* ---------- drawing the sand, guidelines and letter ---------- */

  // One path definition, used for the visible groove and for the invisible masks that check the trace
  function drawLetterPath(ctx, letter) {
    const cx = W / 2;
    ctx.beginPath();
    if (letter === 'b') {
      ctx.moveTo(cx - 60, 80); ctx.lineTo(cx - 60, 300);
      ctx.moveTo(cx - 5, 190); ctx.arc(cx - 5, 245, 55, -Math.PI / 2, Math.PI / 2, false);
    } else if (letter === 'd') {
      ctx.moveTo(cx - 5, 190); ctx.arc(cx - 5, 245, 55, -Math.PI / 2, Math.PI / 2, true);
      ctx.moveTo(cx + 50, 80); ctx.lineTo(cx + 50, 300);
    } else if (letter === 'p') {
      ctx.moveTo(cx - 60, 190); ctx.lineTo(cx - 60, 380);
      ctx.moveTo(cx - 5, 190); ctx.arc(cx - 5, 245, 55, -Math.PI / 2, Math.PI / 2, false);
    } else {
      ctx.moveTo(cx + 50, 245); ctx.arc(cx - 5, 245, 55, 0, Math.PI * 2, false);
      ctx.moveTo(cx + 50, 190); ctx.lineTo(cx + 50, 380); ctx.lineTo(cx + 70, 365);
    }
    ctx.stroke();
  }

  const START_DOTS = {
    b: [[-60, 80, '1'], [-60, 245, '2']],
    d: [[40, 195, '1'], [50, 80, '2']],
    p: [[-60, 190, '1'], [-60, 245, '2']],
    q: [[40, 195, '1'], [50, 190, '2']]
  };

  function clearSandCanvas() {
    if (!sandCtx) return;

    sandCtx.fillStyle = '#232A3C';
    sandCtx.fillRect(0, 0, W, H);
    sandCtx.save();
    sandCtx.fillStyle = 'rgba(255, 255, 255, 0.025)';
    for (let i = 0; i < 400; i++) sandCtx.fillRect(Math.random() * W, Math.random() * H, 1.5, 1.5);
    sandCtx.restore();

    drawHandwritingGuidelines();

    sandCtx.save();
    sandCtx.lineWidth = GROOVE;
    sandCtx.lineCap = 'round';
    sandCtx.lineJoin = 'round';
    sandCtx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
    drawLetterPath(sandCtx, state.activeLetter);
    sandCtx.restore();

    (START_DOTS[state.activeLetter] || []).forEach(([dx, y, label]) => drawStartDot(W / 2 + dx, y, label));

    // A fresh letter starts a fresh attempt
    state.tracedStrokeCount = 0;
    state.isTracing = false;
    if (playerMask) {
      playerMask.x.clearRect(0, 0, W, H);
      playerWide.x.clearRect(0, 0, W, H);
    }
    stopParticles();
    if (dom.sandStrokeCountText) dom.sandStrokeCountText.textContent = 'Strokes traced: 0';
    if (dom.sandStencilHint) dom.sandStencilHint.style.opacity = '';
  }

  function drawHandwritingGuidelines() {
    const lines = [
      { y: 80, color: 'rgba(120, 190, 230, 0.55)', dash: [8, 8], label: 'Sky line' },
      { y: 190, color: 'rgba(235, 200, 90, 0.55)', dash: [6, 6], label: 'Midline' },
      { y: 300, color: 'rgba(110, 210, 160, 0.75)', dash: [], label: 'Grass line' },
      { y: 380, color: 'rgba(170, 150, 235, 0.5)', dash: [8, 8], label: 'Descender line' }
    ];
    sandCtx.save();
    sandCtx.lineWidth = 1.5;
    sandCtx.font = '12px sans-serif';
    lines.forEach((l) => {
      sandCtx.strokeStyle = l.color;
      sandCtx.setLineDash(l.dash);
      sandCtx.beginPath();
      sandCtx.moveTo(40, l.y);
      sandCtx.lineTo(W - 40, l.y);
      sandCtx.stroke();
      sandCtx.setLineDash([]);
      sandCtx.fillStyle = 'rgba(205, 212, 226, 0.75)';
      sandCtx.fillText(l.label, 46, l.y - 6);
    });
    sandCtx.restore();
  }

  function drawStartDot(x, y, label) {
    sandCtx.save();
    sandCtx.beginPath();
    sandCtx.arc(x, y, 14, 0, Math.PI * 2);
    sandCtx.fillStyle = '#2F7D5B';
    sandCtx.shadowColor = '#5FB38A';
    sandCtx.shadowBlur = 8;
    sandCtx.fill();
    sandCtx.shadowBlur = 0;
    sandCtx.fillStyle = '#EAF5EE';
    sandCtx.font = 'bold 13px sans-serif';
    sandCtx.textAlign = 'center';
    sandCtx.textBaseline = 'middle';
    sandCtx.fillText(label, x, y + 1);
    sandCtx.restore();
  }

  /* ---------- checking the trace ---------- */

  function stencilAlpha(width) {
    const m = makeMask();
    m.x.lineWidth = width;
    drawLetterPath(m.x, state.activeLetter);
    return m.x.getImageData(0, 0, m.c.width, m.c.height).data;
  }

  // coverage: how much of the letter the trail reached. precision: how much of the trail stayed near the letter.
  function evaluateTrace() {
    const letter = stencilAlpha(GROOVE);
    const letterWide = stencilAlpha(GROOVE + 34);
    const trail = playerMask.x.getImageData(0, 0, playerMask.c.width, playerMask.c.height).data;
    const trailWide = playerWide.x.getImageData(0, 0, playerWide.c.width, playerWide.c.height).data;

    let letterPx = 0, letterHit = 0, trailPx = 0, trailNear = 0;
    for (let i = 3; i < letter.length; i += 4) {
      if (letter[i] > 40) { letterPx++; if (trailWide[i] > 40) letterHit++; }
      if (trail[i] > 40) { trailPx++; if (letterWide[i] > 40) trailNear++; }
    }
    return {
      coverage: letterPx ? letterHit / letterPx : 0,
      precision: trailPx ? trailNear / trailPx : 0,
      trailPx
    };
  }

  function checkSandTracing() {
    if (!sandCtx) return;
    const r = evaluateTrace();
    const letter = state.activeLetter;

    if (r.trailPx === 0) {
      toast(`Trace the letter ${letter} first, then press Check my trace.`, 'warn');
      return;
    }
    if (r.precision < MIN_PRECISION) {
      toast('Your trail wandered away from the letter. Press Clear sand, then follow the glowing groove from the green dot marked 1.', 'warn');
      return;
    }
    if (r.coverage < MIN_COVERAGE) {
      toast(`You have traced about ${Math.round(r.coverage * 100)}% of the letter. Follow the groove all the way along, starting at the green dot marked 1.`, 'info');
      return;
    }

    for (let i = 0; i < 40; i++) {
      spawnSandParticles(W / 2 + (Math.random() - 0.5) * 220, H / 2 + (Math.random() - 0.5) * 160, 2);
    }

    state.tracedLetters.add(letter);
    if (window.StorageService) window.StorageService.markLetterTraced(letter);

    const S = window.StorageService;
    if (S && state.tracedLetters.has('b') && state.tracedLetters.has('d')) {
      S.awardBadge({ id: 'badge-mirror-bd', title: 'Mirror master: b and d', category: 'Multisensory tracing', description: 'Traced b and d correctly in glowing sand using the b-e-d thumbs trick.' });
    }
    if (S && state.tracedLetters.has('p') && state.tracedLetters.has('q')) {
      S.awardBadge({ id: 'badge-mirror-pq', title: 'Mirror master: p and q', category: 'Multisensory tracing', description: 'Traced p and q correctly in glowing sand.' });
    }
    updateQuickTrophyBadgeCount();
    toast(`Well done. You traced the letter ${letter} accurately.`, 'success');
    if (SE()) SE().speakText(`Shabaash! You traced the letter ${letter} beautifully.`, { rate: 1.0 });
  }

  function initTracerControls() {
    if (dom.btnTrickModeBD) dom.btnTrickModeBD.addEventListener('click', () => setBedTrickMode('bd'));
    if (dom.btnTrickModePQ) dom.btnTrickModePQ.addEventListener('click', () => setBedTrickMode('pq'));
    if (dom.btnPlayBedStoryAudio) dom.btnPlayBedStoryAudio.addEventListener('click', playBedTrickAudio);

    dom.tracerLetterBtns.forEach((btn) => btn.addEventListener('click', () => selectTracerLetter(btn.dataset.letter, true)));
    rovingGroup(document.querySelector('.tracer-letter-selector'), '.tracer-letter-btn', (el) => selectTracerLetter(el.dataset.letter, false));
    if (dom.btnTracerSpeakRhyme) dom.btnTracerSpeakRhyme.addEventListener('click', speakTracerRhyme);

    dom.sandColorBtns.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.classList.contains('active')));
      btn.addEventListener('click', () => {
        dom.sandColorBtns.forEach((b) => { b.classList.remove('active'); b.setAttribute('aria-pressed', 'false'); });
        btn.classList.add('active');
        btn.setAttribute('aria-pressed', 'true');
        state.glowColor = btn.dataset.glow || '#F59E0B';
      });
    });

    const setWidth = (w, on, off) => {
      state.strokeWidth = w;
      on.classList.add('active');
      on.setAttribute('aria-pressed', 'true');
      if (off) { off.classList.remove('active'); off.setAttribute('aria-pressed', 'false'); }
    };
    if (dom.btnSandStrokeMed) dom.btnSandStrokeMed.addEventListener('click', () => setWidth(10, dom.btnSandStrokeMed, dom.btnSandStrokeBold));
    if (dom.btnSandStrokeBold) dom.btnSandStrokeBold.addEventListener('click', () => setWidth(18, dom.btnSandStrokeBold, dom.btnSandStrokeMed));

    if (dom.btnSandClear) dom.btnSandClear.addEventListener('click', clearSandCanvas);
    if (dom.btnSandCheckTrace) dom.btnSandCheckTrace.addEventListener('click', checkSandTracing);

    // Progress from earlier visits
    (window.StorageService ? window.StorageService.getTracedLetters() : []).forEach((l) => state.tracedLetters.add(l));

    initSandCanvas();
    setBedTrickMode('bd');
  }

  /* ------------------------------------------------------------------ */
  /* 5. Trophy wall                                                       */
  /* ------------------------------------------------------------------ */

  const ALL_SUPERPOWER_BADGES = [
    { id: 'badge-monsoon-drain', title: '3D spatial architect', icon: 'target', category: 'Lateral engineering', desc: 'Designed a raised 3D cage so a blocked storm drain still takes in water.' },
    { id: 'badge-desert-cooler', title: 'Jugaad systems innovator', icon: 'bolt', category: 'Passive systems', desc: 'Engineered zero-electricity drip troughs for a desert cooler.' },
    { id: 'badge-heavy-bag-climber', title: 'Mechanical systems genius', icon: 'grid', category: 'Mechanics', desc: 'Invented a tri-star wheel cluster to carry a heavy bag up stairs.' },
    { id: 'badge-viva-master', title: 'Oral viva concept master', icon: 'mic', category: 'Oral assessment', desc: 'Scored 9 or more out of 10 on a spoken explanation, with no marks lost for spelling.' },
    { id: 'badge-mirror-bd', title: 'Mirror master: b and d', icon: 'pencil', category: 'Multisensory tracing', desc: 'Traced b and d correctly in glowing sand using the b-e-d thumbs trick.' },
    { id: 'badge-mirror-pq', title: 'Mirror master: p and q', icon: 'hand', category: 'Multisensory tracing', desc: 'Traced p and q correctly in glowing sand.' }
  ];

  function renderTrophyWall() {
    const unlocked = window.StorageService ? window.StorageService.getBadges() : [];
    const vivas = window.StorageService ? window.StorageService.getVivaHistory() : [];

    if (dom.trophyVivaCount) dom.trophyVivaCount.textContent = vivas.length;
    if (dom.trophyBadgeCount) {
      const count = ALL_SUPERPOWER_BADGES.filter((b) => unlocked.some((u) => u.id === b.id)).length;
      dom.trophyBadgeCount.textContent = `${count} / ${ALL_SUPERPOWER_BADGES.length}`;
    }
    if (dom.trophyLetterMastery) dom.trophyLetterMastery.textContent = `${state.tracedLetters.size} / 4`;

    if (dom.trophyGridContainer) {
      dom.trophyGridContainer.innerHTML = '';
      ALL_SUPERPOWER_BADGES.forEach((def) => {
        const isUnlocked = unlocked.some((b) => b.id === def.id);
        const card = document.createElement('div');
        card.className = `trophy-card ${isUnlocked ? 'unlocked' : 'locked'}`;
        card.innerHTML = `
          <div class="trophy-badge-icon" aria-hidden="true"><svg class="icon icon-lg"><use href="#i-${def.icon}"/></svg></div>
          <div class="trophy-title">${escapeHtml(def.title)}</div>
          <div class="trophy-state">${isUnlocked ? 'Unlocked' : 'Locked'}</div>
          <div class="trophy-desc">${escapeHtml(def.desc)}</div>`;
        dom.trophyGridContainer.appendChild(card);
      });
    }
    updateQuickTrophyBadgeCount();
  }

  function updateQuickTrophyBadgeCount() {
    const unlocked = window.StorageService ? window.StorageService.getBadges() : [];
    if (dom.quickTrophyCountLabel) dom.quickTrophyCountLabel.textContent = `${plural(unlocked.length, 'badge', 'badges')} unlocked`;
  }

  /* ------------------------------------------------------------------ */
  /* Init                                                                 */
  /* ------------------------------------------------------------------ */

  function init() {
    cacheDom();
    initSubNavListeners();
    initVivaControls();
    initLateralControls();
    initTracerControls();
    updateAudioButtons();
    updateQuickTrophyBadgeCount();
    switchSubArena('viva');

    window.addEventListener('superpowerBadgeAwarded', () => {
      updateQuickTrophyBadgeCount();
      if (state.activeSubArena === 'trophies') renderTrophyWall();
    });

    // Leaving the Brain gym stops the microphone, the voice and the sparkle loop
    document.addEventListener('mindforge:tabchange', (e) => {
      if (e.detail && e.detail.tab === 'gym') {
        updateQuickTrophyBadgeCount();
        return;
      }
      vivaVoice.stop(true);
      lateralVoice.stop(true);
      state.isPlayingVivaAudio = false;
      state.isPlayingLateralAudio = false;
      updateAudioButtons();
      stopParticles();
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) stopParticles(); });
  }

  window.BrainGym = {
    init,
    switchSubArena,
    selectVivaTopic,
    selectLateralChallenge,
    selectTracerLetter,
    getBadges: () => (window.StorageService ? window.StorageService.getBadges() : [])
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window, document);
