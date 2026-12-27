/**
 * MINDFORGE V3 - Reusable Game Template Runner (Phase 5)
 *
 * Renders three trusted, prebuilt educational game templates inside #focusGameModal
 * using ONLY validated JSON data from FocusGameService:
 *   1. Multiple-Choice Quiz Challenge ('multiple-choice')
 *   2. Concept Matching ('concept-match')
 *   3. Fill in the Blanks ('fill-blanks')
 *
 * Security & Accessibility rules:
 * - Renders model output strictly via textContent (NEVER innerHTML or eval).
 * - Never executes code or markup returned by Gemini.
 * - Calm, untimed, zero-penalty UX with keyboard access and prominent Return to learning.
 */

(function (window, document) {
  'use strict';

  const TEMPLATE_LABELS = {
    'multiple-choice': 'Multiple choice',
    'concept-match': 'Concept match',
    'fill-blanks': 'Fill in the blanks'
  };

  let state = {
    topicTitle: 'Active Learning',
    templateId: 'multiple-choice',
    payload: null,
    source: 'fallback',
    index: 0,
    answered: null,
    showHint: false,
    // Concept match state
    selectedTermId: null,
    matchedIds: [],
    lastMatchFeedback: '',
    onExit: null
  };

  let initialized = false;

  function setStatusBadge(source, providerLabel) {
    const badge = document.getElementById('focusGameSourceBadge');
    if (!badge) return;
    if (source === 'cache') badge.textContent = 'Loaded from local cache';
    else if (source === 'ai') badge.textContent = `Fresh topic questions (${providerLabel || 'AI'})`;
    else if (source === 'loading') badge.textContent = 'Preparing calm questions...';
    else badge.textContent = 'Built-in offline reset';
  }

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
        renderCurrent();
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
          renderCurrent();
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

    // Deterministic rotated order for right column so pairs aren't trivially row-aligned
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
        renderCurrent();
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
          renderCurrent();
          return;
        }
        if (state.selectedTermId === item.id) {
          state.matchedIds.push(item.id);
          state.selectedTermId = null;
          state.lastMatchFeedback = 'Matched! ' + item.explanation;
        } else {
          state.lastMatchFeedback = 'Not that pair yet — try another idea on the right.';
        }
        renderCurrent();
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

    const displaySentence = state.answered
      ? item.sentence.replace('___', `[ ${state.answered} ]`)
      : item.sentence;

    const p = document.createElement('p');
    p.className = 'focus-game-prompt';
    p.textContent = displaySentence;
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
        renderCurrent();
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

  function renderCurrent() {
    if (!state.payload) return;
    const titleEl = document.getElementById('focusGameModalTitle');
    const instEl = document.getElementById('focusGameInstructions');
    const progEl = document.getElementById('focusGameProgress');
    const bodyEl = document.getElementById('focusGameBody');
    const nextBtn = document.getElementById('btnFocusGameNext');

    if (titleEl) titleEl.textContent = state.payload.title;
    if (instEl) instEl.textContent = state.payload.instructions;
    if (!bodyEl) return;

    syncTemplateButtons();
    if (state.templateId === 'concept-match') {
      renderConceptMatch(bodyEl, progEl, nextBtn);
    } else if (state.templateId === 'fill-blanks') {
      renderFillBlanks(bodyEl, progEl, nextBtn);
    } else {
      renderMultipleChoice(bodyEl, progEl, nextBtn);
    }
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
      difficulty: 'easy',
      language: 'en',
      forceRegenerate: Boolean(forceRegenerate)
    });
    state.payload = result.payload;
    state.source = result.source;
    setStatusBadge(result.source, result.providerLabel);
    renderCurrent();
  }

  function openForTopic(topicTitle, options) {
    const opts = options || {};
    state.topicTitle = String(topicTitle || 'Active Learning').trim() || 'Active Learning';
    state.onExit = typeof opts.onExit === 'function' ? opts.onExit : null;

    const modal = document.getElementById('focusGameModal');
    if (!modal) return;
    if (window.UI && typeof window.UI.openModal === 'function') {
      window.UI.openModal(modal, {
        onClose: () => {
          const cb = state.onExit;
          state.onExit = null;
          if (cb) cb();
        }
      });
    }
    loadTemplate(opts.templateId || 'multiple-choice', false);
  }

  function init() {
    if (initialized || typeof document === 'undefined') return;
    initialized = true;

    const tplBtns = document.querySelectorAll('.focus-tpl-btn');
    tplBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const tpl = btn.getAttribute('data-game-template');
        if (tpl) loadTemplate(tpl, false);
      });
    });

    const btnRefresh = document.getElementById('btnFocusGameRefresh');
    if (btnRefresh) {
      btnRefresh.addEventListener('click', () => loadTemplate(state.templateId, true));
    }

    const btnNext = document.getElementById('btnFocusGameNext');
    if (btnNext) {
      btnNext.addEventListener('click', () => {
        state.index += 1;
        state.answered = null;
        state.showHint = false;
        renderCurrent();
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
            onExit: () => window.FocusInterventionController.restoreSavedContext()
          });
        } else {
          openForTopic('Active Learning');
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
    loadTemplate,
    getState: () => ({ ...state })
  };
})(window, document);
