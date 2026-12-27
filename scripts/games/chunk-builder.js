(function registerChunkBuilder(global) {
  'use strict';

  const GAMES = global.MindForgeGames;
  const U = GAMES.utils;
  const GAME_ID = 'chunk-builder';

  const schema = {
    type: 'object',
    required: ['schemaVersion', 'gameId', 'topicTitle', 'difficulty', 'language', 'title', 'words'],
    maxItems: 6
  };

  function validatePayload(payload) {
    if (!U.validateBase(payload, GAME_ID)) return false;
    if (!Array.isArray(payload.words) || payload.words.length < 3 || payload.words.length > 6) {
      return false;
    }
    const ids = new Set();
    for (const w of payload.words) {
      if (!w || typeof w !== 'object') return false;
      if (!U.isNonEmptyString(w.id, 30) || ids.has(w.id)) return false;
      ids.add(w.id);
      if (!U.isNonEmptyString(w.clue, 130)) return false;
      if (!Array.isArray(w.chunks) || w.chunks.length < 2 || w.chunks.length > 5) return false;
      for (const ch of w.chunks) {
        if (!U.isNonEmptyString(ch, 24)) return false;
      }
      if (!U.isNonEmptyString(w.hint, 130)) return false;
      if (!U.isNonEmptyString(w.explanation, 150)) return false;
    }
    return true;
  }

  function getPromptSpec({ topicTitle, templateId, difficulty, language }) {
    return {
      systemInstruction: 'Create 3 to 5 key topic terms split into 3 to 4 readable syllable or word chunks (dyslexia-friendly chunking).',
      prompt: JSON.stringify({
        task: 'Generate chunk-builder JSON pack',
        topicTitle,
        templateId,
        difficulty,
        language,
        rules: { wordsCount: '3-5', chunksPerWord: '3-4 readable syllable or word chunks' },
        shape: {
          schemaVersion: '1.0',
          gameId: 'chunk-builder',
          topicTitle,
          difficulty,
          language,
          title: 'Short game title',
          words: [
            {
              id: 'w1',
              clue: 'Clear meaning clue',
              chunks: ['Chlo', 'ro', 'phyll'],
              hint: 'Helpful starting sound clue',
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
      title: 'Leaf Word Weaver',
      words: [
        { id: 'p1', clue: 'The green pigment in leaves that absorbs sunlight.', chunks: ['Chlo', 'ro', 'phyll'], hint: 'Starts with Chlo-.', explanation: 'Chlorophyll captures light energy to fuel leaf food making.' },
        { id: 'p2', clue: 'Tiny leaf pores that let gases move in and out.', chunks: ['Sto', 'ma', 'ta'], hint: 'Starts with Sto-.', explanation: 'Stomata open for carbon dioxide intake and oxygen release.' },
        { id: 'p3', clue: 'The simple sugar plants build for energy.', chunks: ['Glu', 'cose'], hint: 'Starts with Glu-.', explanation: 'Glucose powers plant growth and is stored as starch.' },
        { id: 'p4', clue: 'The process plants use to make food from light.', chunks: ['Pho', 'to', 'syn', 'thesis'], hint: 'Photo means light, synthesis means putting together.', explanation: 'Photosynthesis converts sunlight, water, and CO2 into food.' }
      ]
    },
    'gravity-orbits': {
      schemaVersion: '1.0',
      gameId: GAME_ID,
      topicTitle: 'Gravity & Orbits',
      difficulty: 'easy',
      language: 'en',
      title: 'Space Word Weaver',
      words: [
        { id: 'g1', clue: 'The pulling force between any two objects with mass.', chunks: ['Gra', 'vi', 'ty'], hint: 'Starts with Gra-.', explanation: 'Gravity holds planets, moons, and galaxies together.' },
        { id: 'g2', clue: 'The slightly stretched circular shape of a planet orbit.', chunks: ['El', 'lip', 'se'], hint: 'Starts with El-.', explanation: 'Every planet follows an elliptical path around the Sun.' },
        { id: 'g3', clue: 'An object that circles a planet in space.', chunks: ['Sa', 'tel', 'lite'], hint: 'Starts with Sa-.', explanation: 'Both moons and weather craft are satellites in orbit.' },
        { id: 'g4', clue: 'Forward motion that keeps a spacecraft from dropping straight down.', chunks: ['Or', 'bi', 'tal', ' Speed'], hint: 'Begins with Or-bi-tal.', explanation: 'Orbital speed balances forward motion with gravity pull.' }
      ]
    },
    'active-learning': {
      schemaVersion: '1.0',
      gameId: GAME_ID,
      topicTitle: 'Active Learning',
      difficulty: 'easy',
      language: 'en',
      title: 'Study Term Weaver',
      words: [
        { id: 'a1', clue: 'Grouping big info into small, easy-to-hold pieces.', chunks: ['Chun', 'king'], hint: 'Starts with Chun-.', explanation: 'Chunking lowers working-memory load for calmer reading.' },
        { id: 'a2', clue: 'Pulling an answer out of memory without peeking.', chunks: ['Ac', 'tive', ' Re', 'call'], hint: 'Starts with Ac-tive.', explanation: 'Active recall strengthens long-term memory pathways.' },
        { id: 'a3', clue: 'Short study reviews spread calmly over several days.', chunks: ['Spa', 'cing'], hint: 'Starts with Spa-.', explanation: 'Spacing helps your brain lock in memories between sessions.' },
        { id: 'a4', clue: 'Mixing related practice problems instead of repeating one type.', chunks: ['In', 'ter', 'lea', 'ving'], hint: 'Starts with In-ter-.', explanation: 'Interleaving trains you to pick the right strategy.' }
      ]
    }
  };

  function mount(container, payload, callbacks) {
    const scope = U.createScope();
    const total = payload.words.length;
    const shell = U.renderShell(container, {
      scope,
      title: payload.title,
      topicTitle: payload.topicTitle,
      instruction: 'Tap the syllable chunks in order to build the matching concept term.',
      initialProgress: 'Word 1 / ' + total,
      onComplete: callbacks.onComplete,
      onExit: callbacks.onExit
    });

    let wordIdx = 0;
    let score = 0;
    let hadMiss = false;
    let startTime = Date.now();
    const takeaways = [];

    function renderWord(index) {
      U.clearNode(shell.stage);
      wordIdx = index;
      hadMiss = false;
      const item = payload.words[wordIdx];
      let nextChunkPos = 0;

      shell.setProgress('Word ' + (wordIdx + 1) + ' / ' + total);
      shell.showFeedback('Tap the first chunk to start building the word.', 'info');

      const clueBanner = U.el('div', { className: 'mfg-clue-banner', text: item.clue });
      const slotRow = U.el('div', { className: 'mfg-chunk-slots', 'aria-label': 'Built word slots' });
      const tray = U.el('div', { className: 'mfg-step-tray' });

      const slots = item.chunks.map(function makeSlot(_chunk, i) {
        const s = U.el('div', {
          className: 'mfg-chunk-slot' + (i === 0 ? ' is-next' : ''),
          text: String(i + 1)
        });
        slotRow.appendChild(s);
        return s;
      });

      const indexedChunks = item.chunks.map(function wrapChunk(text, origIdx) {
        return { text, origIdx };
      });

      U.shuffle(indexedChunks).forEach(function makeTile(chunkObj) {
        const btn = U.el('button', {
          type: 'button',
          className: 'mfg-step-tile',
          text: chunkObj.text
        });
        tray.appendChild(btn);

        scope.addListener(btn, 'click', function onChunkPick() {
          if (btn.disabled) return;
          const expectedText = item.chunks[nextChunkPos];
          if (chunkObj.text === expectedText) {
            btn.disabled = true;
            slots[nextChunkPos].textContent = chunkObj.text;
            slots[nextChunkPos].classList.remove('is-next');
            slots[nextChunkPos].classList.add('is-filled');
            nextChunkPos += 1;
            scope.audio.playPop();

            if (nextChunkPos < slots.length) {
              slots[nextChunkPos].classList.add('is-next');
              shell.showFeedback('Nice chunk! Pick the next piece.', 'info');
            } else {
              if (!hadMiss) score += 1;
              takeaways.push(item.chunks.join('') + ': ' + item.explanation);
              scope.audio.playSuccess();
              shell.showFeedback('Built "' + item.chunks.join('') + '"! ' + item.explanation, 'ok');
              callbacks.onProgress({ completed: wordIdx + 1, total });

              scope.setTimeout(function nextWord() {
                if (wordIdx + 1 < total) {
                  renderWord(wordIdx + 1);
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
                      renderWord(0);
                    }
                  });
                }
              }, 950);
            }
          } else {
            hadMiss = true;
            scope.audio.playSoftNudge();
            U.triggerWobble(btn, scope);
            shell.showFeedback('Try another chunk — Hint: ' + item.hint, 'warn');
          }
        });
      });

      shell.stage.appendChild(clueBanner);
      shell.stage.appendChild(slotRow);
      shell.stage.appendChild(tray);
    }

    renderWord(0);

    return {
      destroy: function destroy() {
        scope.destroy();
      }
    };
  }

  GAMES.register(GAME_ID, {
    title: 'Syllable & Chunk Weaver',
    tagline: 'Snap calm syllable chunks together to build key terms.',
    icon: '🧩',
    schema,
    validatePayload,
    getPromptSpec,
    bundledFallback,
    mount
  });
})(typeof window !== 'undefined' ? window : globalThis);
