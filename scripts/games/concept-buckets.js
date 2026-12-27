(function registerConceptBuckets(global) {
  'use strict';

  const GAMES = global.MindForgeGames;
  const U = GAMES.utils;
  const GAME_ID = 'concept-buckets';

  const schema = {
    type: 'object',
    required: ['schemaVersion', 'gameId', 'topicTitle', 'difficulty', 'language', 'title', 'buckets', 'items'],
    maxItems: 6
  };

  function validatePayload(payload) {
    if (!U.validateBase(payload, GAME_ID)) return false;
    if (!Array.isArray(payload.buckets) || payload.buckets.length !== 2) return false;
    const bucketIds = new Set();
    for (const b of payload.buckets) {
      if (!b || typeof b !== 'object') return false;
      if (!U.isNonEmptyString(b.id, 30) || bucketIds.has(b.id)) return false;
      bucketIds.add(b.id);
      if (!U.isNonEmptyString(b.label, 44)) return false;
    }
    if (!Array.isArray(payload.items) || payload.items.length < 4 || payload.items.length > 6) {
      return false;
    }
    const itemIds = new Set();
    for (const item of payload.items) {
      if (!item || typeof item !== 'object') return false;
      if (!U.isNonEmptyString(item.id, 30) || itemIds.has(item.id)) return false;
      itemIds.add(item.id);
      if (!U.isNonEmptyString(item.label, 48)) return false;
      if (!bucketIds.has(item.bucketId)) return false;
      if (!U.isNonEmptyString(item.hint, 130)) return false;
      if (!U.isNonEmptyString(item.explanation, 150)) return false;
    }
    return true;
  }

  function getPromptSpec({ topicTitle, templateId, difficulty, language }) {
    return {
      systemInstruction: 'Create 2 clear category buckets and 5 to 6 short concept tokens that sort cleanly into those buckets.',
      prompt: JSON.stringify({
        task: 'Generate concept-buckets JSON pack',
        topicTitle,
        templateId,
        difficulty,
        language,
        rules: { bucketsCount: 2, itemsCount: '5-6', shortLabels: true },
        shape: {
          schemaVersion: '1.0',
          gameId: 'concept-buckets',
          topicTitle,
          difficulty,
          language,
          title: 'Short game title',
          buckets: [
            { id: 'b1', label: 'Category A' },
            { id: 'b2', label: 'Category B' }
          ],
          items: [
            {
              id: 'i1',
              label: 'Short concept token',
              bucketId: 'b1',
              hint: 'Gentle clue if placed in wrong bucket',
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
      title: 'Leaf Input vs Output Sorter',
      buckets: [
        { id: 'in', label: 'Inputs (Goes In)' },
        { id: 'out', label: 'Outputs (Made)' }
      ],
      items: [
        { id: 'p1', label: 'Sunlight energy', bucketId: 'in', hint: 'Leaves absorb light before making food.', explanation: 'Sunlight is the starting energy input for photosynthesis.' },
        { id: 'p2', label: 'Water from roots', bucketId: 'in', hint: 'Plants pull water in through soil roots.', explanation: 'Water enters as a raw material for building sugar.' },
        { id: 'p3', label: 'Carbon dioxide', bucketId: 'in', hint: 'Stomata pull this gas in from the air.', explanation: 'Carbon dioxide provides the carbon atoms for glucose.' },
        { id: 'p4', label: 'Glucose sugar', bucketId: 'out', hint: 'This is the food the leaf creates.', explanation: 'Glucose is the main food output stored for plant growth.' },
        { id: 'p5', label: 'Oxygen gas', bucketId: 'out', hint: 'Leaves release this fresh gas into air.', explanation: 'Oxygen is released as a clean output during daylight.' }
      ]
    },
    'gravity-orbits': {
      schemaVersion: '1.0',
      gameId: GAME_ID,
      topicTitle: 'Gravity & Orbits',
      difficulty: 'easy',
      language: 'en',
      title: 'Gravity Pull vs Orbit Motion',
      buckets: [
        { id: 'pull', label: 'Gravity Pull' },
        { id: 'motion', label: 'Orbital Motion' }
      ],
      items: [
        { id: 'g1', label: 'Ocean tides', bucketId: 'pull', hint: 'The Moon attracts Earth oceans.', explanation: 'Lunar gravitational pull lifts ocean water into tides.' },
        { id: 'g2', label: 'Keeping feet on ground', bucketId: 'pull', hint: 'Earth mass attracts you downward.', explanation: 'Earth gravity anchors everything to the surface.' },
        { id: 'g3', label: 'Sideways satellite speed', bucketId: 'motion', hint: 'Speed keeps satellites curving past Earth.', explanation: 'High forward speed keeps satellites in continuous orbit.' },
        { id: 'g4', label: 'Elliptical planet path', bucketId: 'motion', hint: 'This describes the travel route around the Sun.', explanation: 'Planets follow stretched circular orbital paths.' },
        { id: 'g5', label: 'Stronger pull near mass', bucketId: 'pull', hint: 'Distance changes how strongly gravity tugs.', explanation: 'Gravity gets stronger as massive objects move closer.' }
      ]
    },
    'active-learning': {
      schemaVersion: '1.0',
      gameId: GAME_ID,
      topicTitle: 'Active Learning',
      difficulty: 'easy',
      language: 'en',
      title: 'Active vs Passive Study Sorter',
      buckets: [
        { id: 'act', label: 'Active Learning' },
        { id: 'pas', label: 'Passive Habit' }
      ],
      items: [
        { id: 'a1', label: 'Quiz yourself closed-book', bucketId: 'act', hint: 'Pulling answers out of memory is active.', explanation: 'Closed-book self-testing builds strong recall paths.' },
        { id: 'a2', label: 'Teach a topic aloud', bucketId: 'act', hint: 'Putting ideas into your own words engages memory.', explanation: 'Explaining simply tests true understanding.' },
        { id: 'a3', label: 'Highlight every line', bucketId: 'pas', hint: 'Coloring text does not ask your brain to retrieve it.', explanation: 'Heavy highlighting feels productive but builds weak recall.' },
        { id: 'a4', label: 'Reread silently 4 times', bucketId: 'pas', hint: 'Familiarity is not the same as memory recall.', explanation: 'Repeated rereading gives an illusion of mastery.' },
        { id: 'a5', label: 'Draw a quick concept map', bucketId: 'act', hint: 'Connecting ideas visually builds deep links.', explanation: 'Visual mapping organizes relationships clearly.' }
      ]
    }
  };

  function mount(container, payload, callbacks) {
    const scope = U.createScope();
    const total = payload.items.length;
    const shell = U.renderShell(container, {
      scope,
      title: payload.title,
      topicTitle: payload.topicTitle,
      instruction: 'Tap or drag the concept card into the matching bucket, or press Left / Right arrow.',
      initialProgress: 'Sorted 0 / ' + total,
      onComplete: callbacks.onComplete,
      onExit: callbacks.onExit
    });

    let queue = [];
    let idx = 0;
    let score = 0;
    let hadMiss = false;
    let startTime = Date.now();
    const takeaways = [];

    function renderBoard() {
      U.clearNode(shell.stage);
      queue = U.shuffle(payload.items);
      idx = 0;
      score = 0;
      hadMiss = false;
      takeaways.length = 0;
      startTime = Date.now();
      shell.setProgress('Sorted 0 / ' + total);
      shell.showFeedback('Choose the matching bucket for the card below.', 'info');

      const wrap = U.el('div', { className: 'mfg-bucket-stage' });
      const tokenCard = U.el('div', {
        className: 'mfg-token-card',
        draggable: 'true',
        tabIndex: 0
      });
      const tokenLabel = U.el('span');
      const tokenHintTag = U.el('span', { className: 'mfg-card-tag', text: 'Drag or tap a bucket' });
      tokenCard.appendChild(tokenLabel);
      tokenCard.appendChild(tokenHintTag);

      const grid = U.el('div', { className: 'mfg-bucket-grid' });
      const chipBoxes = new Map();
      const bucketBtns = [];

      function showCurrent() {
        const current = queue[idx];
        if (!current) return;
        hadMiss = false;
        tokenLabel.textContent = current.label;
      }

      function sortInto(bucketId) {
        const current = queue[idx];
        if (!current) return;
        if (current.bucketId === bucketId) {
          if (!hadMiss) score += 1;
          takeaways.push(current.explanation);
          const chipBox = chipBoxes.get(bucketId);
          if (chipBox) {
            chipBox.appendChild(U.el('span', { className: 'mfg-chip-done', text: current.label }));
          }
          idx += 1;
          scope.audio.playSuccess();
          shell.setProgress('Sorted ' + idx + ' / ' + total);
          shell.showFeedback('Great sort! ' + current.explanation, 'ok');
          callbacks.onProgress({ completed: idx, total });

          if (idx >= total) {
            tokenCard.style.display = 'none';
            scope.setTimeout(function finish() {
              const elapsedSec = Math.max(1, Math.round((Date.now() - startTime) / 1000));
              shell.showSummary({
                score,
                total,
                elapsedSec,
                takeaways,
                onReplay: renderBoard
              });
            }, 600);
          } else {
            showCurrent();
          }
        } else {
          hadMiss = true;
          scope.audio.playSoftNudge();
          U.triggerWobble(tokenCard, scope);
          shell.showFeedback('Try the other bucket — Hint: ' + current.hint, 'warn');
        }
      }

      scope.addListener(tokenCard, 'dragstart', function onDrag(evt) {
        if (evt.dataTransfer && queue[idx]) {
          evt.dataTransfer.setData('text/plain', queue[idx].id);
        }
      });

      payload.buckets.forEach(function makeBucket(bucket, bIndex) {
        const chips = U.el('div', { className: 'mfg-bucket-chips' });
        chipBoxes.set(bucket.id, chips);
        const keyHint = bIndex === 0 ? '← Key 1 / Left' : 'Key 2 / Right →';
        const btn = U.el('button', {
          type: 'button',
          className: 'mfg-bucket',
          'aria-label': 'Sort into ' + bucket.label
        }, [
          U.el('span', { className: 'mfg-card-tag', text: keyHint }),
          U.el('span', { className: 'mfg-bucket-title', text: bucket.label }),
          chips
        ]);
        bucketBtns.push(btn);
        grid.appendChild(btn);

        scope.addListener(btn, 'click', function onClick() { sortInto(bucket.id); });
        scope.addListener(btn, 'dragover', function onDragOver(evt) {
          evt.preventDefault();
          btn.classList.add('is-hover');
        });
        scope.addListener(btn, 'dragleave', function onDragLeave() {
          btn.classList.remove('is-hover');
        });
        scope.addListener(btn, 'drop', function onDrop(evt) {
          evt.preventDefault();
          btn.classList.remove('is-hover');
          sortInto(bucket.id);
        });
      });

      scope.addListener(global, 'keydown', function onKey(evt) {
        if (idx >= total) return;
        if (evt.key === 'ArrowLeft' || evt.key === '1') {
          evt.preventDefault();
          sortInto(payload.buckets[0].id);
        } else if (evt.key === 'ArrowRight' || evt.key === '2') {
          evt.preventDefault();
          sortInto(payload.buckets[1].id);
        }
      });

      wrap.appendChild(tokenCard);
      wrap.appendChild(grid);
      shell.stage.appendChild(wrap);
      showCurrent();
    }

    renderBoard();

    return {
      destroy: function destroy() {
        scope.destroy();
      }
    };
  }

  GAMES.register(GAME_ID, {
    title: 'Concept Bucket Sorter',
    tagline: 'Sort concept cards cleanly into two labeled buckets.',
    icon: '🗂️',
    schema,
    validatePayload,
    getPromptSpec,
    bundledFallback,
    mount
  });
})(typeof window !== 'undefined' ? window : globalThis);
