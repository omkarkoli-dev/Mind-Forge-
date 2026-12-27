(function registerSequenceBridge(global) {
  'use strict';

  const GAMES = global.MindForgeGames;
  const U = GAMES.utils;
  const GAME_ID = 'sequence-bridge';

  const schema = {
    type: 'object',
    required: ['schemaVersion', 'gameId', 'topicTitle', 'difficulty', 'language', 'title', 'goalPrompt', 'steps'],
    maxItems: 6
  };

  function validatePayload(payload) {
    if (!U.validateBase(payload, GAME_ID)) return false;
    if (!U.isNonEmptyString(payload.goalPrompt, 120)) return false;
    if (!Array.isArray(payload.steps) || payload.steps.length < 3 || payload.steps.length > 6) {
      return false;
    }
    const ids = new Set();
    for (const s of payload.steps) {
      if (!s || typeof s !== 'object') return false;
      if (!U.isNonEmptyString(s.id, 30) || ids.has(s.id)) return false;
      ids.add(s.id);
      if (!U.isNonEmptyString(s.label, 48)) return false;
      if (!U.isNonEmptyString(s.hint, 130)) return false;
      if (!U.isNonEmptyString(s.explanation, 150)) return false;
    }
    return true;
  }

  function getPromptSpec({ topicTitle, templateId, difficulty, language }) {
    return {
      systemInstruction: 'Create 4 to 5 ordered steps of a process so learners can assemble them in sequence.',
      prompt: JSON.stringify({
        task: 'Generate sequence-bridge JSON pack',
        topicTitle,
        templateId,
        difficulty,
        language,
        rules: { stepsCount: '4-5', orderedFromFirstToLast: true },
        shape: {
          schemaVersion: '1.0',
          gameId: 'sequence-bridge',
          topicTitle,
          difficulty,
          language,
          title: 'Short game title',
          goalPrompt: 'Build the bridge in the right order:',
          steps: [
            { id: 's1', label: 'Step label', hint: 'Helpful order hint', explanation: 'Why this step happens here' }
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
      title: 'Chloroplast Bridge',
      goalPrompt: 'Order how a leaf turns sunlight into food:',
      steps: [
        { id: 's1', label: 'Sunlight hits leaf', hint: 'Everything begins with light energy arriving.', explanation: 'Sunlight reaches chlorophyll inside leaf cells.' },
        { id: 's2', label: 'Water & CO2 enter', hint: 'Next, raw ingredients gather in the leaf.', explanation: 'Roots supply water while stomata take in carbon dioxide.' },
        { id: 's3', label: 'Glucose is built', hint: 'Energy converts ingredients into plant sugar.', explanation: 'Chloroplasts combine water and carbon dioxide into glucose.' },
        { id: 's4', label: 'Oxygen is released', hint: 'What leaves the plant at the end?', explanation: 'Oxygen exits through stomata into the air.' }
      ]
    },
    'gravity-orbits': {
      schemaVersion: '1.0',
      gameId: GAME_ID,
      topicTitle: 'Gravity & Orbits',
      difficulty: 'easy',
      language: 'en',
      title: 'Satellite Launch Bridge',
      goalPrompt: 'Order how a satellite enters a stable orbit:',
      steps: [
        { id: 'g1', label: 'Rocket lifts off', hint: 'First, overcome Earth surface pull.', explanation: 'Thrusters lift the satellite above thick atmosphere.' },
        { id: 'g2', label: 'Turn sideways', hint: 'Next, aim parallel to the horizon.', explanation: 'Orbits require strong sideways velocity, not just height.' },
        { id: 'g3', label: 'Reach orbital speed', hint: 'Accelerate until the curve matches Earth.', explanation: 'Fast forward speed keeps the craft falling around Earth.' },
        { id: 'g4', label: 'Coast in orbit', hint: 'Engines cut off once speed and gravity balance.', explanation: 'Gravity bends the path into a steady repeating loop.' }
      ]
    },
    'active-learning': {
      schemaVersion: '1.0',
      gameId: GAME_ID,
      topicTitle: 'Active Learning',
      difficulty: 'easy',
      language: 'en',
      title: 'Study Flow Bridge',
      goalPrompt: 'Order a calm, high-retention study cycle:',
      steps: [
        { id: 'a1', label: 'Preview big ideas', hint: 'Start by seeing the map before details.', explanation: 'Skimming headings gives your brain a clear scaffold.' },
        { id: 'a2', label: 'Close notes & recall', hint: 'Test what stuck without peeking.', explanation: 'Retrieval effort signals your brain to keep the memory.' },
        { id: 'a3', label: 'Check & fix gaps', hint: 'Compare your recall against the source.', explanation: 'Targeted checking corrects mistakes while they are fresh.' },
        { id: 'a4', label: 'Review tomorrow', hint: 'Lock it in with a calm gap.', explanation: 'Spaced review turns short-term recall into durable knowledge.' }
      ]
    }
  };

  function mount(container, payload, callbacks) {
    const scope = U.createScope();
    const total = payload.steps.length;
    const shell = U.renderShell(container, {
      scope,
      title: payload.title,
      topicTitle: payload.topicTitle,
      instruction: 'Tap a step tile (or drag it) onto the next glowing bridge plank to help the rover cross.',
      initialProgress: 'Plank 0 / ' + total,
      onComplete: callbacks.onComplete,
      onExit: callbacks.onExit
    });

    let nextIndex = 0;
    let mistakes = 0;
    let selectedTileId = null;
    let startTime = Date.now();
    const takeaways = [];

    function renderGame() {
      U.clearNode(shell.stage);
      nextIndex = 0;
      mistakes = 0;
      selectedTileId = null;
      takeaways.length = 0;
      startTime = Date.now();
      shell.setProgress('Plank 0 / ' + total);
      shell.showFeedback('Place step 1 to start the bridge!', 'info');

      const promptEl = U.el('div', { className: 'mfg-clue-banner', text: payload.goalPrompt });
      const rover = U.el('div', { className: 'mfg-rover', text: '🤖', 'aria-hidden': 'true' });
      const flag = U.el('div', { className: 'mfg-goal-flag', text: '🏁', 'aria-hidden': 'true' });
      const track = U.el('div', { className: 'mfg-rover-track' }, [rover, flag]);
      const plankRow = U.el('div', { className: 'mfg-plank-row' });
      const tray = U.el('div', { className: 'mfg-step-tray' });

      const plankEls = [];
      const tileMap = new Map();

      function updateRover() {
        const pct = Math.min(88, Math.round((nextIndex / total) * 86));
        rover.style.left = pct + '%';
      }

      function highlightTargetPlank() {
        plankEls.forEach(function mark(p, idx) {
          p.classList.toggle('is-target', idx === nextIndex);
        });
      }

      function tryPlaceStep(stepId, targetSlotIndex) {
        const slotIdx = typeof targetSlotIndex === 'number' ? targetSlotIndex : nextIndex;
        if (slotIdx !== nextIndex) {
          shell.showFeedback('Build plank ' + (nextIndex + 1) + ' next so the rover can walk safely.', 'warn');
          return;
        }
        const expected = payload.steps[nextIndex];
        const tileBtn = tileMap.get(stepId);
        if (!tileBtn || tileBtn.disabled) return;

        if (stepId === expected.id) {
          const plank = plankEls[nextIndex];
          plank.classList.add('is-filled');
          plank.classList.remove('is-target');
          U.clearNode(plank);
          plank.appendChild(U.el('span', { className: 'mfg-card-tag', text: 'Step ' + (nextIndex + 1) }));
          plank.appendChild(U.el('span', { text: expected.label }));

          tileBtn.disabled = true;
          tileBtn.classList.remove('is-selected');
          selectedTileId = null;

          takeaways.push(expected.explanation);
          nextIndex += 1;
          updateRover();
          highlightTargetPlank();
          scope.audio.playSuccess();
          shell.setProgress('Plank ' + nextIndex + ' / ' + total);
          shell.showFeedback('Plank locked! ' + expected.explanation, 'ok');
          callbacks.onProgress({ completed: nextIndex, total });

          if (nextIndex === total) {
            scope.setTimeout(function celebrate() {
              const elapsedSec = Math.max(1, Math.round((Date.now() - startTime) / 1000));
              const score = Math.max(1, total - mistakes);
              shell.showSummary({
                score,
                total,
                elapsedSec,
                takeaways,
                onReplay: renderGame
              });
            }, 650);
          }
        } else {
          mistakes += 1;
          scope.audio.playSoftNudge();
          U.triggerWobble(tileBtn, scope);
          shell.showFeedback('Not that step yet — Hint: ' + expected.hint, 'warn');
        }
      }

      for (let i = 0; i < total; i += 1) {
        const plank = U.el('button', {
          type: 'button',
          className: 'mfg-plank',
          'aria-label': 'Bridge plank ' + (i + 1)
        }, [
          U.el('span', { className: 'mfg-card-tag', text: 'Plank ' + (i + 1) }),
          U.el('span', { text: 'Drop or tap step here' })
        ]);
        plankEls.push(plank);
        plankRow.appendChild(plank);

        scope.addListener(plank, 'click', function onPlankClick() {
          if (selectedTileId) tryPlaceStep(selectedTileId, i);
        });
        scope.addListener(plank, 'dragover', function onDragOver(evt) { evt.preventDefault(); });
        scope.addListener(plank, 'drop', function onDrop(evt) {
          evt.preventDefault();
          const draggedId = evt.dataTransfer ? evt.dataTransfer.getData('text/plain') : selectedTileId;
          if (draggedId) tryPlaceStep(draggedId, i);
        });
      }

      U.shuffle(payload.steps).forEach(function makeTile(step) {
        const tile = U.el('button', {
          type: 'button',
          className: 'mfg-step-tile',
          text: step.label,
          draggable: 'true'
        });
        tileMap.set(step.id, tile);
        tray.appendChild(tile);

        scope.addListener(tile, 'click', function onTileClick() {
          if (tile.disabled) return;
          scope.audio.playPop();
          tryPlaceStep(step.id, nextIndex);
        });
        scope.addListener(tile, 'dragstart', function onDragStart(evt) {
          selectedTileId = step.id;
          if (evt.dataTransfer) {
            evt.dataTransfer.setData('text/plain', step.id);
          }
        });
      });

      const scene = U.el('div', { className: 'mfg-bridge-scene' }, [track, plankRow]);
      shell.stage.appendChild(promptEl);
      shell.stage.appendChild(scene);
      shell.stage.appendChild(tray);
      updateRover();
      highlightTargetPlank();
    }

    renderGame();

    return {
      destroy: function destroy() {
        scope.destroy();
      }
    };
  }

  GAMES.register(GAME_ID, {
    title: 'Step-by-Step Bridge Builder',
    tagline: 'Place process steps in order to guide the rover across.',
    icon: '🌉',
    schema,
    validatePayload,
    getPromptSpec,
    bundledFallback,
    mount
  });
})(typeof window !== 'undefined' ? window : globalThis);
