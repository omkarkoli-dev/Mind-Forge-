(function registerMemoryFlip(global) {
  'use strict';

  const GAMES = global.MindForgeGames;
  const U = GAMES.utils;
  const GAME_ID = 'memory-flip';

  const schema = {
    type: 'object',
    required: ['schemaVersion', 'gameId', 'topicTitle', 'difficulty', 'language', 'title', 'pairs'],
    maxItems: 6
  };

  function validatePayload(payload) {
    if (!U.validateBase(payload, GAME_ID)) return false;
    if (!Array.isArray(payload.pairs) || payload.pairs.length < 3 || payload.pairs.length > 6) {
      return false;
    }
    const ids = new Set();
    for (const p of payload.pairs) {
      if (!p || typeof p !== 'object') return false;
      if (!U.isNonEmptyString(p.id, 30) || ids.has(p.id)) return false;
      ids.add(p.id);
      if (!U.isNonEmptyString(p.term, 44)) return false;
      if (!U.isNonEmptyString(p.definition, 90)) return false;
      if (!U.isNonEmptyString(p.explanation, 150)) return false;
    }
    return true;
  }

  function getPromptSpec({ topicTitle, templateId, difficulty, language }) {
    return {
      systemInstruction: 'Create 4 to 6 short term-and-definition pairs for a calm memory card game.',
      prompt: JSON.stringify({
        task: 'Generate memory-flip JSON pack',
        topicTitle,
        templateId,
        difficulty,
        language,
        rules: { pairsCount: '4-6', shortCardText: true },
        shape: {
          schemaVersion: '1.0',
          gameId: 'memory-flip',
          topicTitle,
          difficulty,
          language,
          title: 'Short game title',
          pairs: [
            {
              id: 'p1',
              term: 'Short term',
              definition: 'Concise meaning',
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
      title: 'Leaf Pair Memory',
      pairs: [
        { id: 'p1', term: 'Chlorophyll', definition: 'Green pigment that traps sunlight', explanation: 'Chlorophyll absorbs red and blue light to power food making.' },
        { id: 'p2', term: 'Stomata', definition: 'Tiny leaf pores for gas exchange', explanation: 'Carbon dioxide enters and oxygen exits through stomata.' },
        { id: 'p3', term: 'Glucose', definition: 'Energy sugar built by plants', explanation: 'Plants use glucose for growth and store extra as starch.' },
        { id: 'p4', term: 'Chloroplast', definition: 'Cell organelle where sunlight is converted', explanation: 'Chloroplasts are the solar kitchens inside plant cells.' }
      ]
    },
    'gravity-orbits': {
      schemaVersion: '1.0',
      gameId: GAME_ID,
      topicTitle: 'Gravity & Orbits',
      difficulty: 'easy',
      language: 'en',
      title: 'Cosmic Match Cards',
      pairs: [
        { id: 'g1', term: 'Gravity', definition: 'Pull between objects with mass', explanation: 'More mass means a stronger gravitational pull.' },
        { id: 'g2', term: 'Orbit', definition: 'Curved path around a star or planet', explanation: 'Orbits balance forward speed with inward gravity.' },
        { id: 'g3', term: 'Ellipse', definition: 'Slightly stretched circular orbit shape', explanation: 'Planets follow elliptical paths around the Sun.' },
        { id: 'g4', term: 'Tides', definition: 'Ocean rise and fall pulled by the Moon', explanation: 'Lunar gravity creates two high tides each day.' }
      ]
    },
    'active-learning': {
      schemaVersion: '1.0',
      gameId: GAME_ID,
      topicTitle: 'Active Learning',
      difficulty: 'easy',
      language: 'en',
      title: 'Memory Strategy Flip',
      pairs: [
        { id: 'a1', term: 'Active Recall', definition: 'Retrieving answers from memory', explanation: 'Self-testing builds stronger recall than rereading.' },
        { id: 'a2', term: 'Spaced Practice', definition: 'Short reviews spread over days', explanation: 'Spacing lets memories consolidate between sessions.' },
        { id: 'a3', term: 'Chunking', definition: 'Grouping ideas into small units', explanation: 'Small chunks reduce overload on working memory.' },
        { id: 'a4', term: 'Interleaving', definition: 'Mixing related problem types', explanation: 'Mixing topics trains your brain to choose the right method.' }
      ]
    }
  };

  function mount(container, payload, callbacks) {
    const scope = U.createScope();
    const shell = U.renderShell(container, {
      scope,
      title: payload.title,
      topicTitle: payload.topicTitle,
      instruction: 'Flip two cards to match each term with its meaning.',
      initialProgress: 'Matched 0 / ' + payload.pairs.length,
      onComplete: callbacks.onComplete,
      onExit: callbacks.onExit
    });

    let matchedCount = 0;
    let attempts = 0;
    let flipped = [];
    let busy = false;
    let startTime = Date.now();
    const takeaways = [];

    function buildBoard() {
      U.clearNode(shell.stage);
      matchedCount = 0;
      attempts = 0;
      flipped = [];
      busy = false;
      takeaways.length = 0;
      startTime = Date.now();
      shell.setProgress('Matched 0 / ' + payload.pairs.length);
      shell.showFeedback('Pick any two cards to start.', 'info');

      const deck = [];
      payload.pairs.forEach(function addPair(pair) {
        deck.push({ pairId: pair.id, kind: 'Term', text: pair.term, explanation: pair.explanation });
        deck.push({ pairId: pair.id, kind: 'Meaning', text: pair.definition, explanation: pair.explanation });
      });
      const shuffled = U.shuffle(deck);
      const grid = U.el('div', { className: 'mfg-memory-grid' });

      shuffled.forEach(function makeCard(cardData, index) {
        const backFace = U.el('div', { className: 'mfg-card-face mfg-card-back', text: '?' });
        const frontFace = U.el('div', { className: 'mfg-card-face mfg-card-front' }, [
          U.el('span', { className: 'mfg-card-tag', text: cardData.kind }),
          U.el('span', { text: cardData.text })
        ]);
        const btn = U.el('button', {
          type: 'button',
          className: 'mfg-card-btn',
          'aria-label': 'Card ' + (index + 1) + ', face down',
          'aria-pressed': 'false'
        }, [backFace, frontFace]);

        const slot = U.el('div', { className: 'mfg-card-slot' }, [btn]);
        grid.appendChild(slot);

        scope.addListener(btn, 'click', function onFlip() {
          if (busy || btn.classList.contains('is-flipped') || btn.classList.contains('is-matched')) {
            return;
          }
          scope.audio.playPop();
          btn.classList.add('is-flipped');
          btn.setAttribute('aria-pressed', 'true');
          btn.setAttribute('aria-label', cardData.kind + ': ' + cardData.text);
          flipped.push({ btn, data: cardData });

          if (flipped.length === 2) {
            attempts += 1;
            busy = true;
            const first = flipped[0];
            const second = flipped[1];

            if (first.data.pairId === second.data.pairId && first.data.kind !== second.data.kind) {
              matchedCount += 1;
              first.btn.classList.add('is-matched');
              second.btn.classList.add('is-matched');
              takeaways.push(first.data.explanation);
              scope.audio.playSuccess();
              shell.setProgress('Matched ' + matchedCount + ' / ' + payload.pairs.length);
              shell.showFeedback('Match! ' + first.data.explanation, 'ok');
              callbacks.onProgress({ completed: matchedCount, total: payload.pairs.length });
              flipped = [];
              busy = false;

              if (matchedCount === payload.pairs.length) {
                scope.setTimeout(function finish() {
                  const elapsedSec = Math.max(1, Math.round((Date.now() - startTime) / 1000));
                  const score = Math.max(1, payload.pairs.length - Math.max(0, attempts - payload.pairs.length));
                  shell.showSummary({
                    score: Math.min(payload.pairs.length, score),
                    total: payload.pairs.length,
                    elapsedSec,
                    takeaways,
                    onReplay: buildBoard
                  });
                }, 700);
              }
            } else {
              scope.audio.playSoftNudge();
              U.triggerWobble(first.btn, scope);
              U.triggerWobble(second.btn, scope);
              shell.showFeedback('Not a pair yet — notice where each card sits and try again.', 'warn');
              scope.setTimeout(function unflip() {
                first.btn.classList.remove('is-flipped');
                second.btn.classList.remove('is-flipped');
                first.btn.setAttribute('aria-pressed', 'false');
                second.btn.setAttribute('aria-pressed', 'false');
                first.btn.setAttribute('aria-label', 'Card face down');
                second.btn.setAttribute('aria-label', 'Card face down');
                flipped = [];
                busy = false;
              }, 1100);
            }
          }
        });
      });

      shell.stage.appendChild(grid);
    }

    buildBoard();

    return {
      destroy: function destroy() {
        scope.destroy();
      }
    };
  }

  GAMES.register(GAME_ID, {
    title: 'Visual Concept Memory Cards',
    tagline: 'Flip and pair matching terms and meanings.',
    icon: '🃏',
    schema,
    validatePayload,
    getPromptSpec,
    bundledFallback,
    mount
  });
})(typeof window !== 'undefined' ? window : globalThis);
