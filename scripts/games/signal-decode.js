(function registerSignalDecode(global) {
  'use strict';

  const GAMES = global.MindForgeGames;
  const U = GAMES.utils;
  const GAME_ID = 'signal-decode';

  const schema = {
    type: 'object',
    required: ['schemaVersion', 'gameId', 'topicTitle', 'difficulty', 'language', 'title', 'prompts'],
    maxItems: 6
  };

  function validatePayload(payload) {
    if (!U.validateBase(payload, GAME_ID)) return false;
    if (!Array.isArray(payload.prompts) || payload.prompts.length < 3 || payload.prompts.length > 6) {
      return false;
    }
    const ids = new Set();
    for (const p of payload.prompts) {
      if (!p || typeof p !== 'object') return false;
      if (!U.isNonEmptyString(p.id, 30) || ids.has(p.id)) return false;
      ids.add(p.id);
      if (typeof p.before !== 'string' || p.before.length > 100) return false;
      if (typeof p.after !== 'string' || p.after.length > 100) return false;
      if (!p.before.trim() && !p.after.trim()) return false;
      if (!U.isNonEmptyString(p.answer, 36)) return false;
      if (!Array.isArray(p.options) || p.options.length < 2 || p.options.length > 4) return false;
      if (!p.options.includes(p.answer)) return false;
      for (const opt of p.options) {
        if (!U.isNonEmptyString(opt, 36)) return false;
      }
      if (!U.isNonEmptyString(p.hint, 130)) return false;
      if (!U.isNonEmptyString(p.explanation, 150)) return false;
    }
    return true;
  }

  function getPromptSpec({ topicTitle, templateId, difficulty, language }) {
    return {
      systemInstruction: 'Create 4 short single-sentence fill-the-blank items with 3 to 4 crisp word chips.',
      prompt: JSON.stringify({
        task: 'Generate signal-decode JSON pack',
        topicTitle,
        templateId,
        difficulty,
        language,
        rules: { promptsCount: 4, optionsPerPrompt: 4, answerMustBeInOptions: true },
        shape: {
          schemaVersion: '1.0',
          gameId: 'signal-decode',
          topicTitle,
          difficulty,
          language,
          title: 'Short game title',
          prompts: [
            {
              id: 's1',
              before: 'Plants capture light using ',
              after: ' inside their leaves.',
              answer: 'chlorophyll',
              options: ['chlorophyll', 'chalk', 'iron', 'sand'],
              hint: 'Gentle helpful clue',
              explanation: 'One-sentence takeaway'
            }
          ]
        }
      })
    };
  }

  const bundledFallback = {
    photosynthesis: {
      schemaVersion: '1.0',
      gameId: GAME_ID,
      topicTitle: 'Photosynthesis',
      difficulty: 'easy',
      language: 'en',
      title: 'Leaf Signal Decoder',
      prompts: [
        { id: 'p1', before: 'Leaves absorb sunlight using a green pigment called ', after: '.', answer: 'chlorophyll', options: ['chlorophyll', 'calcium', 'quartz', 'wax'], hint: 'It gives leaves their green color.', explanation: 'Chlorophyll absorbs sunlight to start photosynthesis.' },
        { id: 'p2', before: 'During photosynthesis, plants turn water and CO2 into ', after: ' for energy.', answer: 'glucose', options: ['glucose', 'salt', 'sand', 'smoke'], hint: 'It is a simple plant sugar.', explanation: 'Glucose fuels plant growth and repair.' },
        { id: 'p3', before: 'Carbon dioxide enters leaves through tiny pores named ', after: '.', answer: 'stomata', options: ['stomata', 'petals', 'stems', 'seeds'], hint: 'They sit mostly under leaves.', explanation: 'Stomata regulate gas exchange in leaves.' },
        { id: 'p4', before: 'As plants build sugar in sunlight, they release ', after: ' into the air.', answer: 'oxygen', options: ['oxygen', 'helium', 'neon', 'argon'], hint: 'We breathe this gas every moment.', explanation: 'Plants replenish oxygen in Earth atmosphere.' }
      ]
    },
    'gravity-orbits': {
      schemaVersion: '1.0',
      gameId: GAME_ID,
      topicTitle: 'Gravity & Orbits',
      difficulty: 'easy',
      language: 'en',
      title: 'Orbit Signal Decoder',
      prompts: [
        { id: 'g1', before: 'Every object with ', after: ' pulls gently on every other object.', answer: 'mass', options: ['mass', 'paint', 'music', 'clouds'], hint: 'Heavier objects have more of it.', explanation: 'Gravity depends directly on mass.' },
        { id: 'g2', before: 'Planets travel around the Sun along a stretched circle called an ', after: '.', answer: 'ellipse', options: ['ellipse', 'octave', 'angle', 'cube'], hint: 'It is a smooth oval curve.', explanation: 'Planetary orbits are elliptical paths.' },
        { id: 'g3', before: 'Ocean ', after: ' rise and fall mainly from the Moon gravitational pull.', answer: 'tides', options: ['tides', 'winds', 'storms', 'shadows'], hint: 'Coastal water levels shift twice daily.', explanation: 'Lunar gravity creates Earth daily tides.' },
        { id: 'g4', before: 'High ', after: ' speed keeps a satellite curving smoothly around Earth.', answer: 'forward', options: ['forward', 'sound', 'thermal', 'static'], hint: 'Satellites move sideways very fast.', explanation: 'Sideways speed prevents a satellite from falling straight down.' }
      ]
    },
    'active-learning': {
      schemaVersion: '1.0',
      gameId: GAME_ID,
      topicTitle: 'Active Learning',
      difficulty: 'easy',
      language: 'en',
      title: 'Recall Signal Decoder',
      prompts: [
        { id: 'a1', before: 'Testing yourself without looking at notes is called active ', after: '.', answer: 'recall', options: ['recall', 'skimming', 'scrolling', 'glancing'], hint: 'You pull memories back out.', explanation: 'Active recall strengthens memory far more than rereading.' },
        { id: 'a2', before: 'Breaking big chapters into small groups is called ', after: '.', answer: 'chunking', options: ['chunking', 'rushing', 'cramming', 'skipping'], hint: 'Think of bite-sized chunks.', explanation: 'Chunking lowers cognitive load so ideas stay clear.' },
        { id: 'a3', before: 'Reviewing a topic across several calm days uses ', after: ' practice.', answer: 'spaced', options: ['spaced', 'panicked', 'random', 'silent'], hint: 'Leave breathing room between sessions.', explanation: 'Spaced practice locks facts into long-term memory.' },
        { id: 'a4', before: 'Good ', after: ' helps your brain consolidate what you practiced.', answer: 'sleep', options: ['sleep', 'noise', 'clutter', 'glare'], hint: 'Rest lets memories settle overnight.', explanation: 'Sleep plays a major role in memory consolidation.' }
      ]
    }
  };

  function mount(container, payload, callbacks) {
    const scope = U.createScope();
    const total = payload.prompts.length;
    const shell = U.renderShell(container, {
      scope,
      title: payload.title,
      topicTitle: payload.topicTitle,
      instruction: 'Tap the missing word chip (or press keys 1 to 4) to light up the signal tower.',
      initialProgress: 'Signal 1 / ' + total,
      onComplete: callbacks.onComplete,
      onExit: callbacks.onExit
    });

    let idx = 0;
    let score = 0;
    let hadMiss = false;
    let locked = false;
    let currentOptions = [];
    let startTime = Date.now();
    const takeaways = [];

    function renderPrompt(i) {
      U.clearNode(shell.stage);
      idx = i;
      hadMiss = false;
      locked = false;
      const item = payload.prompts[idx];
      currentOptions = U.shuffle(item.options);

      shell.setProgress('Signal ' + (idx + 1) + ' / ' + total);
      shell.showFeedback('Pick the chip that completes the sentence.', 'info');

      const blank = U.el('span', { className: 'mfg-blank-slot', text: '______' });
      const sentence = U.el('div', { className: 'mfg-sentence-card' }, [
        item.before,
        blank,
        item.after
      ]);

      const tower = U.el('div', { className: 'mfg-signal-tower', 'aria-label': 'Signal progress tower' });
      for (let t = 0; t < total; t += 1) {
        tower.appendChild(U.el('div', {
          className: 'mfg-tower-bar' + (t < idx ? ' is-lit' : '')
        }));
      }

      const row = U.el('div', { className: 'mfg-signal-row' }, [sentence, tower]);
      const optGrid = U.el('div', { className: 'mfg-option-grid' });
      const optBtns = [];

      function choose(optText, btn) {
        if (locked) return;
        if (optText === item.answer) {
          locked = true;
          if (!hadMiss) score += 1;
          blank.textContent = optText;
          blank.classList.add('is-solved');
          const bars = tower.querySelectorAll('.mfg-tower-bar');
          if (bars[idx]) bars[idx].classList.add('is-lit');
          takeaways.push(item.explanation);
          scope.audio.playSuccess();
          shell.showFeedback('Signal locked! ' + item.explanation, 'ok');
          callbacks.onProgress({ completed: idx + 1, total });

          scope.setTimeout(function next() {
            if (idx + 1 < total) {
              renderPrompt(idx + 1);
            } else {
              const elapsedSec = Math.max(1, Math.round((Date.now() - startTime) / 1000));
              shell.showSummary({
                score,
                total,
                elapsedSec,
                takeaways,
                onReplay: function replay() {
                  score = 0;
                  takeaways.length = 0;
                  startTime = Date.now();
                  renderPrompt(0);
                }
              });
            }
          }, 950);
        } else {
          hadMiss = true;
          scope.audio.playSoftNudge();
          U.triggerWobble(btn, scope);
          shell.showFeedback('Not that signal — Hint: ' + item.hint, 'warn');
        }
      }

      currentOptions.forEach(function makeChip(opt, k) {
        const btn = U.el('button', {
          type: 'button',
          className: 'mfg-option-chip'
        }, [
          U.el('span', { className: 'mfg-key-pill', text: String(k + 1) }),
          U.el('span', { text: opt })
        ]);
        optBtns.push(btn);
        optGrid.appendChild(btn);
        scope.addListener(btn, 'click', function onChip() { choose(opt, btn); });
      });

      shell.stage.appendChild(row);
      shell.stage.appendChild(optGrid);

      // Expose key selector for this prompt
      renderPrompt.pickByIndex = function pickByIndex(num) {
        if (currentOptions[num] && optBtns[num]) {
          choose(currentOptions[num], optBtns[num]);
        }
      };
    }

    scope.addListener(global, 'keydown', function onKey(evt) {
      if (locked) return;
      const num = parseInt(evt.key, 10);
      if (num >= 1 && num <= 4 && typeof renderPrompt.pickByIndex === 'function') {
        evt.preventDefault();
        renderPrompt.pickByIndex(num - 1);
      }
    });

    renderPrompt(0);

    return {
      destroy: function destroy() {
        scope.destroy();
      }
    };
  }

  GAMES.register(GAME_ID, {
    title: 'Signal Slot Decoder',
    tagline: 'Snap missing concept chips into place to power the tower.',
    icon: '📡',
    schema,
    validatePayload,
    getPromptSpec,
    bundledFallback,
    mount
  });
})(typeof window !== 'undefined' ? window : globalThis);
