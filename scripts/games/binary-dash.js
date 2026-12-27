(function registerBinaryDash(global) {
  'use strict';

  const GAMES = global.MindForgeGames;
  const U = GAMES.utils;
  const GAME_ID = 'binary-dash';

  const schema = {
    type: 'object',
    required: ['schemaVersion', 'gameId', 'topicTitle', 'difficulty', 'language', 'title', 'statements'],
    maxItems: 6
  };

  function validatePayload(payload) {
    if (!U.validateBase(payload, GAME_ID)) return false;
    if (!Array.isArray(payload.statements) || payload.statements.length < 3 || payload.statements.length > 6) {
      return false;
    }
    const ids = new Set();
    for (const s of payload.statements) {
      if (!s || typeof s !== 'object') return false;
      if (!U.isNonEmptyString(s.id, 30) || ids.has(s.id)) return false;
      ids.add(s.id);
      if (!U.isNonEmptyString(s.text, 140)) return false;
      if (typeof s.isFact !== 'boolean') return false;
      if (!U.isNonEmptyString(s.hint, 130)) return false;
      if (!U.isNonEmptyString(s.explanation, 160)) return false;
    }
    return true;
  }

  function getPromptSpec({ topicTitle, templateId, difficulty, language }) {
    return {
      systemInstruction: 'Create 4 to 6 short Myth vs Fact statements with calm hints and clear explanations.',
      prompt: JSON.stringify({
        task: 'Generate binary-dash JSON pack',
        topicTitle,
        templateId,
        difficulty,
        language,
        rules: { statementsCount: '4-6', mixOfTrueAndFalse: true },
        shape: {
          schemaVersion: '1.0',
          gameId: 'binary-dash',
          topicTitle,
          difficulty,
          language,
          title: 'Short game title',
          statements: [
            {
              id: 'b1',
              text: 'Clear single statement',
              isFact: true,
              hint: 'Gentle clue if guessed wrong',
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
      title: 'Leaf Myth vs Fact',
      statements: [
        { id: 'p1', text: 'Plants release oxygen during photosynthesis.', isFact: true, hint: 'Think about what trees give back to the air.', explanation: 'Oxygen is released as a byproduct while plants build glucose.' },
        { id: 'p2', text: 'Plants get most of their mass from eating soil.', isFact: false, hint: 'Air and water provide the main building blocks.', explanation: 'Most plant mass comes from carbon dioxide in the air and water.' },
        { id: 'p3', text: 'Chlorophyll absorbs sunlight inside leaves.', isFact: true, hint: 'This green pigment powers the reaction.', explanation: 'Chlorophyll captures light energy inside chloroplasts.' },
        { id: 'p4', text: 'Photosynthesis only happens in total darkness.', isFact: false, hint: 'The word photo means light.', explanation: 'Light-dependent steps require sunlight to start food making.' }
      ]
    },
    'gravity-orbits': {
      schemaVersion: '1.0',
      gameId: GAME_ID,
      topicTitle: 'Gravity & Orbits',
      difficulty: 'easy',
      language: 'en',
      title: 'Orbit Myth vs Fact',
      statements: [
        { id: 'g1', text: 'Astronauts float on the space station because there is zero gravity there.', isFact: false, hint: 'Earth gravity is still about 90% as strong up there.', explanation: 'Astronauts float because they are in continuous free-fall around Earth.' },
        { id: 'g2', text: 'The Moon gravity helps create Earth ocean tides.', isFact: true, hint: 'Oceans bulge toward the Moon pull.', explanation: 'Lunar gravity pulls on ocean water to drive daily tides.' },
        { id: 'g3', text: 'Every object with mass pulls on other objects with mass.', isFact: true, hint: 'Gravity is a universal attraction.', explanation: 'Even small objects have gravity, though huge masses make it obvious.' },
        { id: 'g4', text: 'Planets move in exact square paths around the Sun.', isFact: false, hint: 'Think of smooth stretched circles.', explanation: 'Planetary orbits are ellipses, never sharp-cornered squares.' }
      ]
    },
    'active-learning': {
      schemaVersion: '1.0',
      gameId: GAME_ID,
      topicTitle: 'Active Learning',
      difficulty: 'easy',
      language: 'en',
      title: 'Study Myth vs Fact',
      statements: [
        { id: 'a1', text: 'Rereading a page five times beats testing yourself once.', isFact: false, hint: 'Effortful recall builds stronger memory than familiarity.', explanation: 'Active recall outperforms passive rereading for long-term memory.' },
        { id: 'a2', text: 'Short study sessions spaced over days help ideas stick.', isFact: true, hint: 'Your brain consolidates memories between sessions.', explanation: 'Spaced practice strengthens recall with less total stress.' },
        { id: 'a3', text: 'Explaining a concept in plain words shows true understanding.', isFact: true, hint: 'Teaching reveals what you really know.', explanation: 'Self-explanation exposes hidden gaps quickly.' },
        { id: 'a4', text: 'Skipping sleep before a test improves memory recall.', isFact: false, hint: 'Sleep is when memories lock in.', explanation: 'Good sleep is essential for memory consolidation.' }
      ]
    }
  };

  function mount(container, payload, callbacks) {
    const scope = U.createScope();
    const total = payload.statements.length;
    const shell = U.renderShell(container, {
      scope,
      title: payload.title,
      topicTitle: payload.topicTitle,
      instruction: 'Choose False / Myth (Left arrow) or True / Fact (Right arrow), or swipe the card.',
      initialProgress: 'Card 1 / ' + total,
      onComplete: callbacks.onComplete,
      onExit: callbacks.onExit
    });

    let idx = 0;
    let score = 0;
    let streak = 0;
    let hadMiss = false;
    let awaitingNext = false;
    let startTime = Date.now();
    const takeaways = [];

    const arena = U.el('div', { className: 'mfg-dash-arena' });
    const streakBadge = U.el('span', { className: 'mfg-badge', text: 'Streak: 0' });
    const card = U.el('div', { className: 'mfg-dash-card', tabIndex: 0 });
    const cardWrap = U.el('div', { className: 'mfg-dash-card-wrap' }, [card]);
    const falseBtn = U.el('button', {
      type: 'button',
      className: 'mfg-gate-btn',
      dataset: { side: 'false' }
    }, [U.el('span', { text: '← False / Myth' })]);
    const trueBtn = U.el('button', {
      type: 'button',
      className: 'mfg-gate-btn',
      dataset: { side: 'true' }
    }, [U.el('span', { text: 'True / Fact →' })]);
    const gateRow = U.el('div', { className: 'mfg-gate-row' }, [falseBtn, trueBtn]);
    const nextBtn = U.el('button', {
      type: 'button',
      className: 'mfg-btn mfg-btn-primary',
      text: 'Next statement →',
      style: { display: 'none', alignSelf: 'flex-start' }
    });

    arena.appendChild(streakBadge);
    arena.appendChild(cardWrap);
    arena.appendChild(gateRow);
    arena.appendChild(nextBtn);
    shell.stage.appendChild(arena);

    function showCard(i) {
      idx = i;
      hadMiss = false;
      awaitingNext = false;
      const item = payload.statements[idx];
      card.textContent = item.text;
      card.style.transform = 'translateX(0px)';
      card.classList.toggle('is-streak', streak >= 2);
      nextBtn.style.display = 'none';
      falseBtn.disabled = false;
      trueBtn.disabled = false;
      shell.setProgress('Card ' + (idx + 1) + ' / ' + total);
      shell.showFeedback('Pick a gate or press Left / Right arrow.', 'info');
    }

    function evaluate(pickedFact) {
      if (awaitingNext) return;
      const item = payload.statements[idx];
      if (pickedFact === item.isFact) {
        awaitingNext = true;
        if (!hadMiss) {
          score += 1;
          streak += 1;
        }
        streakBadge.textContent = 'Streak: ' + streak;
        card.classList.toggle('is-streak', streak >= 2);
        takeaways.push(item.explanation);
        scope.audio.playSuccess();
        shell.showFeedback('Correct! ' + item.explanation, 'ok');
        falseBtn.disabled = true;
        trueBtn.disabled = true;
        nextBtn.textContent = idx + 1 < total ? 'Next statement →' : 'See summary →';
        nextBtn.style.display = 'inline-flex';
        callbacks.onProgress({ completed: idx + 1, total });
      } else {
        hadMiss = true;
        streak = 0;
        streakBadge.textContent = 'Streak: 0';
        card.classList.remove('is-streak');
        scope.audio.playSoftNudge();
        U.triggerWobble(card, scope);
        shell.showFeedback('Try the other gate — Hint: ' + item.hint, 'warn');
      }
    }

    function advance() {
      if (!awaitingNext) return;
      if (idx + 1 < total) {
        showCard(idx + 1);
      } else {
        const elapsedSec = Math.max(1, Math.round((Date.now() - startTime) / 1000));
        shell.showSummary({
          score,
          total,
          elapsedSec,
          takeaways,
          onReplay: function replay() {
            U.clearNode(shell.stage);
            shell.stage.appendChild(arena);
            score = 0;
            streak = 0;
            streakBadge.textContent = 'Streak: 0';
            takeaways.length = 0;
            startTime = Date.now();
            showCard(0);
          }
        });
      }
    }

    let dragStartX = null;
    scope.addListener(card, 'pointerdown', function onDown(evt) {
      if (awaitingNext) return;
      dragStartX = evt.clientX;
    });
    scope.addListener(card, 'pointermove', function onMove(evt) {
      if (dragStartX === null || awaitingNext || U.prefersReducedMotion()) return;
      const dx = Math.max(-70, Math.min(70, evt.clientX - dragStartX));
      card.style.transform = 'translateX(' + dx + 'px)';
    });
    scope.addListener(card, 'pointerup', function onUp(evt) {
      if (dragStartX === null) return;
      const dx = evt.clientX - dragStartX;
      dragStartX = null;
      card.style.transform = 'translateX(0px)';
      if (dx <= -48) evaluate(false);
      else if (dx >= 48) evaluate(true);
    });

    scope.addListener(falseBtn, 'click', function onFalse() { evaluate(false); });
    scope.addListener(trueBtn, 'click', function onTrue() { evaluate(true); });
    scope.addListener(nextBtn, 'click', advance);
    scope.addListener(global, 'keydown', function onKey(evt) {
      if (evt.key === 'ArrowLeft') {
        evt.preventDefault();
        evaluate(false);
      } else if (evt.key === 'ArrowRight') {
        evt.preventDefault();
        evaluate(true);
      } else if ((evt.key === 'Enter' || evt.key === ' ') && awaitingNext) {
        evt.preventDefault();
        advance();
      }
    });

    showCard(0);

    return {
      destroy: function destroy() {
        scope.destroy();
      }
    };
  }

  GAMES.register(GAME_ID, {
    title: 'Myth vs Fact Gate Runner',
    tagline: 'Sort statements through True or False gates.',
    icon: '🚦',
    schema,
    validatePayload,
    getPromptSpec,
    bundledFallback,
    mount
  });
})(typeof window !== 'undefined' ? window : globalThis);
