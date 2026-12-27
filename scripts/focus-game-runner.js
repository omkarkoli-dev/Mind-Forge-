/**
 * MINDFORGE V3 - Unified Mini-Game Runner
 *
 * Hosts BOTH:
 *   1. Arcade Suite (10 preloaded animated games via window.MindForgeGames + GameDataAdapter)
 *   2. Classic Check (3 calm text templates via FocusGameService)
 * inside MindForge's real #focusGameModal dialog using window.UI.openModal/closeModal.
 *
 * Security & Accessibility rules:
 * - Renders model output strictly via textContent / DOM helpers (no HTML parsing or script evaluation).
 * - Always calls activeHandle.destroy() on game switch, modal close, or Escape.
 * - Zero timers/penalties; prominent Return to learning button.
 */

(function (window, document) {
  'use strict';

  const TEMPLATE_LABELS = {
    'multiple-choice': 'Multiple choice',
    'concept-match': 'Concept match',
    'fill-blanks': 'Fill in the blanks'
  };

  let state = {
    view: 'arcade', // 'arcade' | 'classic'
    topicTitle: 'Active Learning',
    difficulty: 'easy',
    language: 'en',
    templateId: 'multiple-choice',
    payload: null,
    source: 'fallback',
    index: 0,
    answered: null,
    showHint: false,
    selectedTermId: null,
    matchedIds: [],
    lastMatchFeedback: '',
    onExit: null,
    onComplete: null,
    onProgress: null
  };

  let activeArcadeHandle = null;
  let rotationIndex = 0;
  let initialized = false;

  function destroyArcade() {
    if (activeArcadeHandle && typeof activeArcadeHandle.destroy === 'function') {
      try { activeArcadeHandle.destroy(); } catch (_err) {}
    }
    activeArcadeHandle = null;
  }

  function closeModalSafely() {
    destroyArcade();
    const modal = document.getElementById('focusGameModal');
    if (modal && window.UI && typeof window.UI.closeModal === 'function') {
      window.UI.closeModal(modal);
    }
  }

  function setStatusBadge(source, providerLabel) {
    const badge = document.getElementById('focusGameSourceBadge');
    if (!badge) return;
    if (source === 'cache') badge.textContent = 'Loaded from local cache';
    else if (source === 'ai' || source === 'gemini') badge.textContent = `Fresh topic data (${providerLabel || 'AI'})`;
    else if (source === 'loading') badge.textContent = 'Preparing calm activity...';
    else badge.textContent = 'Built-in offline pack';
  }

  function syncModeButtons() {
    const arcadeBtn = document.getElementById('btnGameModeArcade');
    const classicBtn = document.getElementById('btnGameModeClassic');
    const arcadeHost = document.getElementById('mfgArcadeContainer');
    const classicView = document.getElementById('classicGameView');
    const isArcade = state.view === 'arcade' && Boolean(window.MindForgeGames);

    if (arcadeBtn) {
      arcadeBtn.classList.toggle('active', isArcade);
      arcadeBtn.setAttribute('aria-pressed', String(isArcade));
    }
    if (classicBtn) {
      classicBtn.classList.toggle('active', !isArcade);
      classicBtn.setAttribute('aria-pressed', String(!isArcade));
    }
    if (arcadeHost) arcadeHost.style.display = isArcade ? 'block' : 'none';
    if (classicView) classicView.style.display = isArcade ? 'none' : 'block';
    const footerReturn = document.getElementById('btnFocusGameReturn');
    if (footerReturn && !isArcade) footerReturn.style.display = '';
  }

  function getNextRotatingGameId() {
    if (!window.MindForgeGames) return null;
    const list = window.MindForgeGames.list();
    if (!list.length) return null;
    const pick = list[rotationIndex % list.length];
    rotationIndex = (rotationIndex + 1) % list.length;
    return pick.id;
  }

  function peekNextRotatingGameId() {
    if (!window.MindForgeGames) return null;
    const list = window.MindForgeGames.list();
    if (!list.length) return null;
    return list[rotationIndex % list.length].id;
  }

  /* ------------------------------------------------------------------------ */
  /* Arcade Suite (10 Preloaded Animated Games)                               */
  /* ------------------------------------------------------------------------ */

  async function launchArcadeGame(gameId, forceRegenerate) {
    const host = document.getElementById('mfgArcadeContainer');
    if (!host || !window.MindForgeGames || !window.GameDataAdapter) return;
    const U = window.MindForgeGames.utils;
    const meta = window.MindForgeGames.get(gameId);
    if (!meta) return;

    destroyArcade();
    U.clearNode(host);

    const titleEl = document.getElementById('focusGameModalTitle');
    const instEl = document.getElementById('focusGameInstructions');
    if (titleEl) titleEl.textContent = meta.title;
    if (instEl) instEl.textContent = `Topic: ${state.topicTitle} · ${meta.tagline}`;

    const loadingBox = U.el('div', { className: 'mfg-root' }, [
      U.el('div', { className: 'mfg-instruction', text: `Loading ${meta.title} for ${state.topicTitle}...` })
    ]);
    host.appendChild(loadingBox);

    const result = await window.GameDataAdapter.getPack(
      state.topicTitle,
      gameId,
      state.difficulty,
      state.language,
      { forceRegenerate: Boolean(forceRegenerate) }
    );

    if (state.view !== 'arcade') return;
    destroyArcade();
    U.clearNode(host);

    // Compact action strip above the mounted game (switch game, refresh data, source badge)
    const srcText = result.source === 'gemini'
      ? `Data filled by ${result.providerLabel || 'AI'}`
      : result.source === 'cache'
        ? 'Loaded from local cache'
        : 'Offline starter pack';

    const switchBtn = U.el('button', { type: 'button', className: 'btn btn-comfort btn-sm', text: 'All 10 games' });
    switchBtn.addEventListener('click', () => renderArcadePicker());

    const refreshBtn = U.el('button', { type: 'button', className: 'btn btn-comfort btn-sm', text: 'New topic data' });
    refreshBtn.addEventListener('click', () => launchArcadeGame(gameId, true));

    const strip = U.el('div', { className: 'mfg-launch-strip' }, [
      U.el('span', { className: 'badge-tag', text: srcText }),
      U.el('div', { className: 'mfg-launch-actions' }, [refreshBtn, switchBtn])
    ]);
    host.appendChild(strip);

    const stage = U.el('div', { className: 'mfg-game-stage' });
    host.appendChild(stage);

    const footerReturn = document.getElementById('btnFocusGameReturn');
    if (footerReturn) footerReturn.style.display = 'none';

    activeArcadeHandle = window.MindForgeGames.mount(gameId, stage, result.pack, {
      onProgress: state.onProgress || function noop() {},
      onComplete: state.onComplete || function noop() {},
      onExit: () => closeModalSafely()
    });
  }

  function renderArcadePicker() {
    const host = document.getElementById('mfgArcadeContainer');
    if (!host || !window.MindForgeGames) return;
    const U = window.MindForgeGames.utils;

    destroyArcade();
    U.clearNode(host);

    const footerReturn = document.getElementById('btnFocusGameReturn');
    if (footerReturn) footerReturn.style.display = '';

    const titleEl = document.getElementById('focusGameModalTitle');
    const instEl = document.getElementById('focusGameInstructions');
    if (titleEl) titleEl.textContent = 'MindForge Arcade — 10 Preloaded Games';
    if (instEl) instEl.textContent = `Pick any game for "${state.topicTitle}". Gemini fills the topic data; games run locally.`;

    const grid = U.el('div', { className: 'mfg-picker-grid' });
    const games = window.MindForgeGames.list();

    games.forEach((meta) => {
      const card = U.el('button', {
        type: 'button',
        className: 'mfg-picker-card',
        'aria-label': `${meta.title}: ${meta.tagline}`
      }, [
        U.el('div', { className: 'mfg-picker-head' }, [
          U.el('span', { text: meta.icon, 'aria-hidden': 'true' }),
          U.el('span', { text: meta.title })
        ]),
        U.el('span', { className: 'mfg-picker-tagline', text: meta.tagline })
      ]);
      card.addEventListener('click', () => launchArcadeGame(meta.id, false));
      grid.appendChild(card);
    });

    const wrap = U.el('div', { className: 'mfg-root mfg-picker-wrap' }, [grid]);
    host.appendChild(wrap);
  }

  /* ------------------------------------------------------------------------ */
  /* Classic Check (3 Calm Text Templates)                                    */
  /* ------------------------------------------------------------------------ */

  function syncTemplateButtons() {
    const btns = document.querySelectorAll('.focus-tpl-btn');
    btns.forEach((btn) => {
      const isActive = btn.getAttribute('data-game-template') === state.templateId;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });
  }

  function renderLoading() {
    const bodyEl = document.getElementById('focusGameBody');
    const nextBtn = document.getElementById('btnFocusGameNext');
    if (nextBtn) nextBtn.style.display = 'none';
    setStatusBadge('loading');
    if (!bodyEl) return;
    bodyEl.textContent = '';
    const p = document.createElement('p');
    p.className = 'text-subtle';
    p.textContent = 'Loading your short topic activity...';
    bodyEl.appendChild(p);
  }

  function renderCompletion(bodyEl, progEl, nextBtn) {
    const total = state.payload.items.length;
    if (progEl) progEl.textContent = `Completed ${total} of ${total}`;
    if (nextBtn) nextBtn.style.display = 'none';
    bodyEl.textContent = '';

    const box = document.createElement('div');
    box.className = 'focus-game-done';
    const h = document.createElement('h3');
    h.textContent = 'Nice reset!';
    const p = document.createElement('p');
    p.textContent = `You finished this short ${TEMPLATE_LABELS[state.templateId] || 'activity'} on ${state.payload.topicTitle}. Ready to return to your lesson?`;
    box.appendChild(h);
    box.appendChild(p);
    bodyEl.appendChild(box);
  }

  function renderMultipleChoice(bodyEl, progEl, nextBtn) {
    const items = state.payload.items;
    const item = items[state.index];
    if (!item) return renderCompletion(bodyEl, progEl, nextBtn);

    if (progEl) progEl.textContent = `Question ${state.index + 1} of ${items.length}`;
    bodyEl.textContent = '';

    const q = document.createElement('p');
    q.className = 'focus-game-prompt';
    q.textContent = item.prompt;
    bodyEl.appendChild(q);

    const choicesWrap = document.createElement('div');
    choicesWrap.className = 'focus-game-choices';
    choicesWrap.setAttribute('role', 'group');
    choicesWrap.setAttribute('aria-label', 'Answer choices');

    item.choices.forEach((ch) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-comfort focus-game-choice';
      btn.textContent = ch.text;
      if (state.answered) {
        btn.disabled = true;
        if (ch.id === item.correctChoiceId) btn.classList.add('is-correct');
        else if (ch.id === state.answered) btn.classList.add('is-picked');
      }
      btn.addEventListener('click', () => {
        if (state.answered) return;
        state.answered = ch.id;
        renderCurrentClassic();
      });
      choicesWrap.appendChild(btn);
    });
    bodyEl.appendChild(choicesWrap);

    if (!state.answered && item.hint) {
      const hw = document.createElement('div');
      hw.style.marginTop = '10px';
      if (state.showHint) {
        const hp = document.createElement('p');
        hp.className = 'field-hint';
        hp.textContent = 'Hint: ' + item.hint;
        hw.appendChild(hp);
      } else {
        const hBtn = document.createElement('button');
        hBtn.type = 'button';
        hBtn.className = 'btn btn-quiet btn-sm';
        hBtn.textContent = 'Show a gentle hint';
        hBtn.addEventListener('click', () => {
          state.showHint = true;
          renderCurrentClassic();
        });
        hw.appendChild(hBtn);
      }
      bodyEl.appendChild(hw);
    }

    if (state.answered) {
      const fb = document.createElement('div');
      fb.className = 'focus-game-feedback';
      fb.setAttribute('role', 'status');
      const strong = document.createElement('strong');
      strong.textContent = state.answered === item.correctChoiceId ? 'Spot on! ' : 'Good try — here is the key idea: ';
      const span = document.createElement('span');
      span.textContent = item.explanation;
      fb.appendChild(strong);
      fb.appendChild(span);
      bodyEl.appendChild(fb);
    }

    if (nextBtn) {
      nextBtn.style.display = state.answered ? '' : 'none';
      nextBtn.textContent = state.index + 1 < items.length ? 'Next question' : 'Finish reset';
    }
  }

  function renderConceptMatch(bodyEl, progEl, nextBtn) {
    const items = state.payload.items;
    if (state.matchedIds.length >= items.length) {
      return renderCompletion(bodyEl, progEl, nextBtn);
    }

    if (progEl) progEl.textContent = `Matched ${state.matchedIds.length} of ${items.length}`;
    if (nextBtn) nextBtn.style.display = 'none';
    bodyEl.textContent = '';

    const grid = document.createElement('div');
    grid.className = 'focus-match-grid';
    const leftCol = document.createElement('div');
    leftCol.className = 'focus-match-col';
    const rightCol = document.createElement('div');
    rightCol.className = 'focus-match-col';
    const rightOrder = items.slice(1).concat(items.slice(0, 1));

    items.forEach((item) => {
      const done = state.matchedIds.includes(item.id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-comfort focus-game-choice';
      if (done) btn.classList.add('is-correct');
      else if (state.selectedTermId === item.id) btn.classList.add('active');
      btn.disabled = done;
      btn.textContent = item.term;
      btn.addEventListener('click', () => {
        state.selectedTermId = item.id;
        state.lastMatchFeedback = `Selected "${item.term}". Now tap its matching idea on the right.`;
        renderCurrentClassic();
      });
      leftCol.appendChild(btn);
    });

    rightOrder.forEach((item) => {
      const done = state.matchedIds.includes(item.id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-comfort focus-game-choice';
      if (done) btn.classList.add('is-correct');
      btn.disabled = done;
      btn.textContent = item.match;
      btn.addEventListener('click', () => {
        if (!state.selectedTermId) {
          state.lastMatchFeedback = 'First select a term on the left.';
          renderCurrentClassic();
          return;
        }
        if (state.selectedTermId === item.id) {
          state.matchedIds.push(item.id);
          state.selectedTermId = null;
          state.lastMatchFeedback = 'Matched! ' + item.explanation;
        } else {
          state.lastMatchFeedback = 'Not that pair yet — try another idea on the right.';
        }
        renderCurrentClassic();
      });
      rightCol.appendChild(btn);
    });

    grid.appendChild(leftCol);
    grid.appendChild(rightCol);
    bodyEl.appendChild(grid);

    if (state.lastMatchFeedback) {
      const fb = document.createElement('div');
      fb.className = 'focus-game-feedback';
      fb.setAttribute('role', 'status');
      fb.textContent = state.lastMatchFeedback;
      bodyEl.appendChild(fb);
    }
  }

  function renderFillBlanks(bodyEl, progEl, nextBtn) {
    const items = state.payload.items;
    const item = items[state.index];
    if (!item) return renderCompletion(bodyEl, progEl, nextBtn);

    if (progEl) progEl.textContent = `Sentence ${state.index + 1} of ${items.length}`;
    bodyEl.textContent = '';

    const p = document.createElement('p');
    p.className = 'focus-game-prompt';
    p.textContent = state.answered ? item.sentence.replace('___', `[ ${state.answered} ]`) : item.sentence;
    bodyEl.appendChild(p);

    const bank = document.createElement('div');
    bank.className = 'focus-game-choices';
    bank.setAttribute('role', 'group');
    bank.setAttribute('aria-label', 'Word choices');

    item.options.forEach((word) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-comfort focus-game-choice';
      btn.textContent = word;
      if (state.answered) {
        btn.disabled = true;
        if (word === item.answer) btn.classList.add('is-correct');
        else if (word === state.answered) btn.classList.add('is-picked');
      }
      btn.addEventListener('click', () => {
        if (state.answered) return;
        state.answered = word;
        renderCurrentClassic();
      });
      bank.appendChild(btn);
    });
    bodyEl.appendChild(bank);

    if (state.answered) {
      const fb = document.createElement('div');
      fb.className = 'focus-game-feedback';
      fb.setAttribute('role', 'status');
      const strong = document.createElement('strong');
      strong.textContent = state.answered === item.answer ? 'Great fit! ' : `The matching word is "${item.answer}". `;
      const span = document.createElement('span');
      span.textContent = item.explanation;
      fb.appendChild(strong);
      fb.appendChild(span);
      bodyEl.appendChild(fb);
    }

    if (nextBtn) {
      nextBtn.style.display = state.answered ? '' : 'none';
      nextBtn.textContent = state.index + 1 < items.length ? 'Next sentence' : 'Finish reset';
    }
  }

  function renderCurrentClassic() {
    if (!state.payload) return;
    const footerReturn = document.getElementById('btnFocusGameReturn');
    if (footerReturn) footerReturn.style.display = '';

    const titleEl = document.getElementById('focusGameModalTitle');
    const instEl = document.getElementById('focusGameInstructions');
    const progEl = document.getElementById('focusGameProgress');
    const bodyEl = document.getElementById('focusGameBody');
    const nextBtn = document.getElementById('btnFocusGameNext');

    if (titleEl) titleEl.textContent = state.payload.title;
    if (instEl) instEl.textContent = state.payload.instructions;
    if (!bodyEl) return;

    syncTemplateButtons();
    if (state.templateId === 'concept-match') renderConceptMatch(bodyEl, progEl, nextBtn);
    else if (state.templateId === 'fill-blanks') renderFillBlanks(bodyEl, progEl, nextBtn);
    else renderMultipleChoice(bodyEl, progEl, nextBtn);
  }

  async function loadTemplate(templateId, forceRegenerate) {
    state.templateId = templateId || 'multiple-choice';
    state.index = 0;
    state.answered = null;
    state.showHint = false;
    state.selectedTermId = null;
    state.matchedIds = [];
    state.lastMatchFeedback = '';
    syncTemplateButtons();
    renderLoading();

    if (!window.FocusGameService) return;
    const result = await window.FocusGameService.getGameContent({
      topicTitle: state.topicTitle,
      templateId: state.templateId,
      difficulty: state.difficulty,
      language: state.language,
      forceRegenerate: Boolean(forceRegenerate)
    });
    state.payload = result.payload;
    state.source = result.source;
    setStatusBadge(result.source, result.providerLabel);
    renderCurrentClassic();
  }

  /* ------------------------------------------------------------------------ */
  /* Public Entrypoint                                                        */
  /* ------------------------------------------------------------------------ */

  function openForTopic(topicTitle, options) {
    const opts = options || {};
    state.topicTitle = String(topicTitle || 'Active Learning').trim() || 'Active Learning';
    state.difficulty = opts.difficulty || 'easy';
    state.language = opts.language || 'en';
    state.onExit = typeof opts.onExit === 'function' ? opts.onExit : null;
    state.onComplete = typeof opts.onComplete === 'function' ? opts.onComplete : null;
    state.onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
    state.view = (opts.view === 'classic' || !window.MindForgeGames) ? 'classic' : 'arcade';

    const modal = document.getElementById('focusGameModal');
    if (!modal) return;
    syncModeButtons();

    if (window.UI && typeof window.UI.openModal === 'function') {
      window.UI.openModal(modal, {
        onClose: () => {
          destroyArcade();
          const cb = state.onExit;
          state.onExit = null;
          if (cb) cb();
        }
      });
    }

    if (state.view === 'arcade') {
      const explicitGame = opts.gameId || (opts.autoLaunch ? getNextRotatingGameId() : null);
      if (explicitGame) launchArcadeGame(explicitGame, false);
      else renderArcadePicker();
    } else {
      loadTemplate(opts.templateId || 'multiple-choice', false);
    }
  }

  function init() {
    if (initialized || typeof document === 'undefined') return;
    initialized = true;

    const btnArcade = document.getElementById('btnGameModeArcade');
    const btnClassic = document.getElementById('btnGameModeClassic');

    if (btnArcade) {
      btnArcade.addEventListener('click', () => {
        state.view = 'arcade';
        syncModeButtons();
        renderArcadePicker();
      });
    }

    if (btnClassic) {
      btnClassic.addEventListener('click', () => {
        destroyArcade();
        state.view = 'classic';
        syncModeButtons();
        loadTemplate(state.templateId, false);
      });
    }

    document.querySelectorAll('.focus-tpl-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tpl = btn.getAttribute('data-game-template');
        if (tpl) loadTemplate(tpl, false);
      });
    });

    const btnRefresh = document.getElementById('btnFocusGameRefresh');
    if (btnRefresh) btnRefresh.addEventListener('click', () => loadTemplate(state.templateId, true));

    const btnNext = document.getElementById('btnFocusGameNext');
    if (btnNext) {
      btnNext.addEventListener('click', () => {
        state.index += 1;
        state.answered = null;
        state.showHint = false;
        renderCurrentClassic();
      });
    }

    // Manual-mode quick game launch button inside My Profile -> 4. Focus & Privacy
    const btnManualGame = document.getElementById('btnManualQuickGame');
    if (btnManualGame) {
      btnManualGame.addEventListener('click', (e) => {
        e.stopPropagation();
        const profileModal = document.getElementById('profileModal');
        if (profileModal && window.UI && typeof window.UI.closeModal === 'function') {
          window.UI.closeModal(profileModal);
        }
        if (window.FocusInterventionController) {
          const ctx = window.FocusInterventionController.captureCurrentContext();
          openForTopic(ctx.lessonTitle || 'Active Learning', {
            autoLaunch: false,
            onExit: () => window.FocusInterventionController.restoreSavedContext()
          });
        } else {
          openForTopic('Active Learning', { autoLaunch: false });
        }
      });
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }

  window.FocusGameRunner = {
    TEMPLATE_LABELS,
    openForTopic,
    launchArcadeGame,
    peekNextRotatingGameId,
    loadTemplate,
    close: closeModalSafely,
    getState: () => ({ ...state })
  };
})(window, document);
