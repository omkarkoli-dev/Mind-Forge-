/**
 * MINDFORGE V3 - Intervention UX & Return-to-Learning Controller (Phase 4)
 *
 * Responsibilities:
 * - Captures exact learning context (tab, lesson, scroll position, focus) before any intervention.
 * - Restores the student to the exact previous learning position after Brain Break or Mini-Game.
 * - Coordinates student-controlled choices on #focusCheckinPrompt without ever auto-opening a game.
 * - Reuses existing #breakModal (Brain Break) and existing Generate tab ("Explain this again").
 * - Provides a clean, built-in static sample mini-game modal (#focusGameModal) ready to plug
 *   into Phase 5's multi-template Game Engine + Gemini Content Service.
 *
 * Works in both browser (window.FocusInterventionController) and Node.js (module.exports).
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.FocusInterventionController = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  // Built-in offline sample mini-game packs (Phase 4 placeholder; expanded in Phase 5)
  const SAMPLE_GAMES = {
    photosynthesis: {
      topicTitle: 'Photosynthesis',
      title: 'Quick Leaf Check',
      instructions: 'Pick the best answer. No timer, no penalty.',
      items: [
        {
          id: 'p1',
          prompt: 'What do plants mainly use sunlight for during photosynthesis?',
          choices: [
            { id: 'a', text: 'Making food (sugars) in their leaves' },
            { id: 'b', text: 'Turning soil into rocks' },
            { id: 'c', text: 'Making rain clouds' }
          ],
          correctChoiceId: 'a',
          hint: 'Think of the green leaf as a tiny solar kitchen.',
          explanation: 'Chlorophyll in leaves captures sunlight energy to turn water and carbon dioxide into glucose.'
        },
        {
          id: 'p2',
          prompt: 'Which gas do plants release into the air during photosynthesis?',
          choices: [
            { id: 'a', text: 'Oxygen' },
            { id: 'b', text: 'Helium' },
            { id: 'c', text: 'Smoke' }
          ],
          correctChoiceId: 'a',
          hint: 'It is the gas humans and animals breathe in.',
          explanation: 'Plants release oxygen as a helpful byproduct when they make food.'
        }
      ]
    },
    gravity: {
      topicTitle: 'Gravity and Orbits',
      title: 'Orbit Quick Check',
      instructions: 'Pick the best answer. Take your time.',
      items: [
        {
          id: 'g1',
          prompt: 'Why does the Moon stay in orbit around Earth instead of flying away?',
          choices: [
            { id: 'a', text: 'Earth\'s gravity pulls it while its forward speed keeps it curving around' },
            { id: 'b', text: 'Air pushes the Moon in a circle' },
            { id: 'c', text: 'The Moon is tied to Earth by magnets' }
          ],
          correctChoiceId: 'a',
          hint: 'Think of swinging a ball on a string.',
          explanation: 'Orbit is a balance between forward motion and the inward pull of gravity.'
        },
        {
          id: 'g2',
          prompt: 'Which object has the strongest gravitational pull in our solar system?',
          choices: [
            { id: 'a', text: 'The Sun' },
            { id: 'b', text: 'The Moon' },
            { id: 'c', text: 'Mars' }
          ],
          correctChoiceId: 'a',
          hint: 'More mass means stronger gravity.',
          explanation: 'The Sun holds over 99% of the solar system\'s mass, keeping all planets in orbit.'
        }
      ]
    },
    general: {
      topicTitle: 'Active Learning Reset',
      title: 'Quick Brain Reset',
      instructions: 'A short, calm 2-question warm-up before returning to your lesson.',
      items: [
        {
          id: 'gen1',
          prompt: 'What is a helpful strategy when a long paragraph feels hard to read?',
          choices: [
            { id: 'a', text: 'Break it into smaller chunks or use read-aloud highlighting' },
            { id: 'b', text: 'Read faster without pausing' },
            { id: 'c', text: 'Skip resting completely' }
          ],
          correctChoiceId: 'a',
          hint: 'MindForge has tools built right into the Read bar.',
          explanation: 'Chunking text, adjusting spacing, and listening while reading reduces visual crowding.'
        },
        {
          id: 'gen2',
          prompt: 'Explaining a concept in your own words helps you:',
          choices: [
            { id: 'a', text: 'Spot what you understand and what needs a quick review' },
            { id: 'b', text: 'Memorize exact spelling only' },
            { id: 'c', text: 'Finish without thinking about ideas' }
          ],
          correctChoiceId: 'a',
          hint: 'That is why Oral Viva focuses on ideas, not spelling.',
          explanation: 'Teaching or summarizing an idea in your own words strengthens long-term memory.'
        }
      ]
    }
  };

  function pickSampleGame(topicText) {
    const lower = String(topicText || '').toLowerCase();
    if (lower.includes('photo') || lower.includes('leaf') || lower.includes('plant')) {
      return SAMPLE_GAMES.photosynthesis;
    }
    if (lower.includes('grav') || lower.includes('orbit') || lower.includes('moon')) {
      return SAMPLE_GAMES.gravity;
    }
    return SAMPLE_GAMES.general;
  }

  /**
   * Pure context snapshot manager (independently unit-testable).
   */
  function createContextStore() {
    let savedContext = null;

    function capture(snapshot) {
      const s = snapshot && typeof snapshot === 'object' ? snapshot : {};
      savedContext = {
        tabId: s.tabId || 'tab-read',
        lessonId: s.lessonId || '',
        lessonTitle: s.lessonTitle || '',
        scrollY: Number.isFinite(Number(s.scrollY)) ? Math.max(0, Number(s.scrollY)) : 0,
        activeElementId: s.activeElementId || '',
        capturedAt: Number.isFinite(Number(s.capturedAt)) ? Number(s.capturedAt) : Date.now()
      };
      return { ...savedContext };
    }

    function peek() {
      return savedContext ? { ...savedContext } : null;
    }

    function consume() {
      const copy = savedContext ? { ...savedContext } : null;
      savedContext = null;
      return copy;
    }

    function clear() {
      savedContext = null;
    }

    return { capture, peek, consume, clear };
  }

  /* ------------------------------------------------------------------------ */
  /* Browser runtime controller                                               */
  /* ------------------------------------------------------------------------ */
  const contextStore = createContextStore();
  let gameState = null;
  let initialized = false;

  function detectCurrentContext() {
    if (typeof document === 'undefined' || typeof window === 'undefined') {
      return contextStore.capture({});
    }
    let activeTab = 'tab-read';
    const activePanel = document.querySelector('.tab-panel.active');
    if (activePanel && activePanel.id) {
      const map = {
        panelHome: 'tab-home',
        panelRead: 'tab-read',
        panelCreate: 'tab-create',
        panelGenerate: 'tab-generate',
        panelGym: 'tab-gym'
      };
      activeTab = map[activePanel.id] || 'tab-read';
    }

    const lessonSelect = document.getElementById('lessonSelect');
    const lessonId = lessonSelect ? lessonSelect.value : '';
    const lessonTitle = (lessonSelect && lessonSelect.selectedOptions && lessonSelect.selectedOptions[0])
      ? lessonSelect.selectedOptions[0].textContent.trim()
      : '';

    const activeEl = document.activeElement;
    return contextStore.capture({
      tabId: activeTab,
      lessonId,
      lessonTitle,
      scrollY: window.scrollY || window.pageYOffset || 0,
      activeElementId: (activeEl && activeEl.id) ? activeEl.id : ''
    });
  }

  function restoreSavedContext(options) {
    const opts = options || {};
    const ctx = contextStore.consume();
    if (!ctx || typeof document === 'undefined' || typeof window === 'undefined') return null;

    const btnMap = {
      'tab-home': 'tabBtnHome',
      'tab-read': 'tabBtnRead',
      'tab-create': 'tabBtnCreate',
      'tab-generate': 'tabBtnGenerate',
      'tab-gym': 'tabBtnGym'
    };
    const tabBtn = document.getElementById(btnMap[ctx.tabId]);
    if (tabBtn && tabBtn.getAttribute('aria-selected') !== 'true') {
      tabBtn.click();
    }

    if (ctx.tabId === 'tab-read' && ctx.lessonId) {
      const lessonSelect = document.getElementById('lessonSelect');
      if (lessonSelect && lessonSelect.value !== ctx.lessonId) {
        lessonSelect.value = ctx.lessonId;
        lessonSelect.dispatchEvent(new Event('change'));
      }
    }

    window.setTimeout(() => {
      try {
        window.scrollTo({ top: ctx.scrollY, behavior: 'auto' });
      } catch (e) { /* ignore */ }
      if (ctx.activeElementId) {
        const el = document.getElementById(ctx.activeElementId);
        if (el && typeof el.focus === 'function') {
          try { el.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
        }
      }
    }, 60);

    if (!opts.silent && window.UI && typeof window.UI.toast === 'function') {
      window.UI.toast('Welcome back to where you left off.', { type: 'info', duration: 3000 });
    }
    return ctx;
  }

  function renderSampleGameQuestion() {
    if (!gameState || typeof document === 'undefined') return;
    const { pack, index, answered, showHint } = gameState;
    const item = pack.items[index];

    const titleEl = document.getElementById('focusGameModalTitle');
    const instEl = document.getElementById('focusGameInstructions');
    const progEl = document.getElementById('focusGameProgress');
    const bodyEl = document.getElementById('focusGameBody');
    const nextBtn = document.getElementById('btnFocusGameNext');

    if (titleEl) titleEl.textContent = pack.title;
    if (instEl) instEl.textContent = pack.instructions;
    if (!bodyEl) return;

    if (!item) {
      if (progEl) progEl.textContent = `Completed ${pack.items.length} of ${pack.items.length}`;
      bodyEl.textContent = '';
      const doneBox = document.createElement('div');
      doneBox.className = 'focus-game-done';
      const h = document.createElement('h3');
      h.textContent = 'Nice reset!';
      const p = document.createElement('p');
      p.textContent = `You worked through ${pack.items.length} quick questions on ${pack.topicTitle}. Ready to jump back into your lesson?`;
      doneBox.appendChild(h);
      doneBox.appendChild(p);
      bodyEl.appendChild(doneBox);
      if (nextBtn) nextBtn.style.display = 'none';
      return;
    }

    if (progEl) progEl.textContent = `Question ${index + 1} of ${pack.items.length}`;
    bodyEl.textContent = '';

    const q = document.createElement('p');
    q.className = 'focus-game-prompt';
    q.textContent = item.prompt;
    bodyEl.appendChild(q);

    const choicesWrap = document.createElement('div');
    choicesWrap.className = 'focus-game-choices';
    choicesWrap.setAttribute('role', 'group');
    choicesWrap.setAttribute('aria-label', 'Answer choices');

    item.choices.forEach((choice) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-comfort focus-game-choice';
      btn.textContent = choice.text;
      if (answered) {
        btn.disabled = true;
        if (choice.id === item.correctChoiceId) btn.classList.add('is-correct');
        else if (choice.id === answered) btn.classList.add('is-picked');
      }
      btn.addEventListener('click', () => {
        if (gameState.answered) return;
        gameState.answered = choice.id;
        renderSampleGameQuestion();
      });
      choicesWrap.appendChild(btn);
    });
    bodyEl.appendChild(choicesWrap);

    if (!answered && item.hint) {
      const hintWrap = document.createElement('div');
      hintWrap.style.marginTop = '10px';
      if (showHint) {
        const hp = document.createElement('p');
        hp.className = 'field-hint';
        hp.textContent = 'Hint: ' + item.hint;
        hintWrap.appendChild(hp);
      } else {
        const hBtn = document.createElement('button');
        hBtn.type = 'button';
        hBtn.className = 'btn btn-quiet btn-sm';
        hBtn.textContent = 'Show a gentle hint';
        hBtn.addEventListener('click', () => {
          gameState.showHint = true;
          renderSampleGameQuestion();
        });
        hintWrap.appendChild(hBtn);
      }
      bodyEl.appendChild(hintWrap);
    }

    if (answered) {
      const fb = document.createElement('div');
      fb.className = 'focus-game-feedback';
      fb.setAttribute('role', 'status');
      const isRight = answered === item.correctChoiceId;
      const lead = document.createElement('strong');
      lead.textContent = isRight ? 'Spot on! ' : 'Good try — here is the key idea: ';
      const exp = document.createElement('span');
      exp.textContent = item.explanation;
      fb.appendChild(lead);
      fb.appendChild(exp);
      bodyEl.appendChild(fb);
    }

    if (nextBtn) {
      nextBtn.style.display = answered ? '' : 'none';
      nextBtn.textContent = index + 1 < pack.items.length ? 'Next question' : 'Finish reset';
    }
  }

  function openMiniGame(topicOverride, options) {
    if (typeof document === 'undefined') return;
    const opts = options || {};
    const ctx = contextStore.peek() || detectCurrentContext();
    const modal = document.getElementById('focusGameModal');
    if (!modal) return;

    // In Phase 5+, window.FocusGameRunner renders the 10-game arcade suite + 3 classic templates
    if (window.FocusGameRunner && typeof window.FocusGameRunner.openForTopic === 'function') {
      window.FocusGameRunner.openForTopic(topicOverride || ctx.lessonTitle || 'Active Learning', {
        autoLaunch: Boolean(opts.autoLaunch),
        gameId: opts.gameId || null,
        onExit: () => restoreSavedContext()
      });
      return;
    }

    const pack = pickSampleGame(topicOverride || ctx.lessonTitle);
    gameState = { pack, index: 0, answered: null, showHint: false };
    renderSampleGameQuestion();

    if (window.UI && typeof window.UI.openModal === 'function') {
      window.UI.openModal(modal, {
        onClose: () => {
          gameState = null;
          restoreSavedContext();
        }
      });
    }
  }

  function openBrainBreakWithReturn() {
    detectCurrentContext();
    const trigger = document.getElementById('btnTriggerBreak');
    if (trigger) trigger.click();
  }

  function openExplainAgain() {
    const ctx = detectCurrentContext();
    const topic = ctx.lessonTitle || 'this topic';

    // Reuse existing Generate tab — never build a duplicate AI tutor
    const tabGen = document.getElementById('tabBtnGenerate');
    const topicInput = document.getElementById('contentGenTopic');
    if (tabGen) tabGen.click();
    if (topicInput) {
      topicInput.value = `Explain ${topic} again in very simple, short steps with an everyday example.`;
      try { topicInput.focus(); } catch (e) { /* ignore */ }
    }
    if (window.UI && typeof window.UI.toast === 'function') {
      window.UI.toast('Topic ready in Generate. Press Generate content whenever you want a simpler explanation.', { type: 'info' });
    }
  }

  function init() {
    if (initialized || typeof document === 'undefined') return;
    initialized = true;

    const btnCloseGame = document.getElementById('btnCloseFocusGameModal');
    const btnReturnGame = document.getElementById('btnFocusGameReturn');
    const btnNextGame = document.getElementById('btnFocusGameNext');
    const modal = document.getElementById('focusGameModal');

    const closeGame = () => {
      if (modal && window.UI && typeof window.UI.closeModal === 'function') {
        window.UI.closeModal(modal);
      }
    };

    if (btnCloseGame) btnCloseGame.addEventListener('click', closeGame);
    if (btnReturnGame) btnReturnGame.addEventListener('click', closeGame);
    if (btnNextGame) {
      btnNextGame.addEventListener('click', () => {
        if (!gameState) return;
        gameState.index += 1;
        gameState.answered = null;
        gameState.showHint = false;
        renderSampleGameQuestion();
      });
    }

    // Hook existing Brain Break close/resume buttons to restore learning context if captured
    const onBreakExit = () => {
      if (contextStore.peek()) {
        window.setTimeout(() => restoreSavedContext(), 80);
      }
    };
    const btnResumeStudy = document.getElementById('btnResumeStudy');
    const btnCloseBreak = document.getElementById('btnCloseBreakModal');
    if (btnResumeStudy) btnResumeStudy.addEventListener('click', onBreakExit);
    if (btnCloseBreak) btnCloseBreak.addEventListener('click', onBreakExit);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }

  return {
    SAMPLE_GAMES,
    pickSampleGame,
    createContextStore,
    captureCurrentContext: detectCurrentContext,
    getSavedContext: () => contextStore.peek(),
    restoreSavedContext,
    openMiniGame,
    openBrainBreakWithReturn,
    openExplainAgain,
    init
  };
});
