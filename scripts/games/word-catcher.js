(function registerWordCatcher(global) {
  'use strict';

  const GAMES = global.MindForgeGames;
  const U = GAMES.utils;
  const GAME_ID = 'word-catcher';

  const schema = {
    type: 'object',
    required: ['schemaVersion', 'gameId', 'topicTitle', 'difficulty', 'language', 'title', 'categoryPrompt', 'drops'],
    maxItems: 6
  };

  function validatePayload(payload) {
    if (!U.validateBase(payload, GAME_ID)) return false;
    if (!U.isNonEmptyString(payload.categoryPrompt, 120)) return false;
    if (!Array.isArray(payload.drops) || payload.drops.length < 4 || payload.drops.length > 6) {
      return false;
    }
    let validCount = 0;
    const ids = new Set();
    for (const d of payload.drops) {
      if (!d || typeof d !== 'object') return false;
      if (!U.isNonEmptyString(d.id, 30) || ids.has(d.id)) return false;
      ids.add(d.id);
      if (!U.isNonEmptyString(d.label, 34)) return false;
      if (typeof d.match !== 'boolean') return false;
      if (!U.isNonEmptyString(d.feedback, 140)) return false;
      if (d.match) validCount += 1;
    }
    return validCount >= 2;
  }

  function getPromptSpec({ topicTitle, templateId, difficulty, language }) {
    return {
      systemInstruction: 'Create 5 to 6 falling concept drops: 3 to 4 matching the category and 2 decoys.',
      prompt: JSON.stringify({
        task: 'Generate word-catcher JSON pack',
        topicTitle,
        templateId,
        difficulty,
        language,
        rules: { dropsCount: '5-6', matchingDrops: '3-4', decoyDrops: '2' },
        shape: {
          schemaVersion: '1.0',
          gameId: 'word-catcher',
          topicTitle,
          difficulty,
          language,
          title: 'Short game title',
          categoryPrompt: 'Catch items that belong to...',
          drops: [
            { id: 'd1', label: 'Short term', match: true, feedback: 'Why it matches or does not' }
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
      title: 'Sunlight Drop Catcher',
      categoryPrompt: 'Catch what a plant needs to start photosynthesis:',
      drops: [
        { id: 'd1', label: 'Sunlight', match: true, feedback: 'Sunlight provides the energy to drive photosynthesis.' },
        { id: 'd2', label: 'Water', match: true, feedback: 'Roots absorb water and send it up to the leaves.' },
        { id: 'd3', label: 'Carbon dioxide', match: true, feedback: 'Carbon dioxide enters leaves through tiny stomata.' },
        { id: 'd4', label: 'Chlorophyll', match: true, feedback: 'Chlorophyll captures light energy inside leaves.' },
        { id: 'd5', label: 'Sand', match: false, feedback: 'Hint: Sand does not enter the leaf reaction.' },
        { id: 'd6', label: 'Plastic', match: false, feedback: 'Hint: Plants cannot use plastic to make food.' }
      ]
    },
    'gravity-orbits': {
      schemaVersion: '1.0',
      gameId: GAME_ID,
      topicTitle: 'Gravity & Orbits',
      difficulty: 'easy',
      language: 'en',
      title: 'Orbital Drop Catcher',
      categoryPrompt: 'Catch true facts about gravity and orbits:',
      drops: [
        { id: 'g1', label: 'Mass pulls mass', match: true, feedback: 'Every object with mass exerts gravitational pull.' },
        { id: 'g2', label: 'Elliptical path', match: true, feedback: 'Planets travel in elliptical orbits around the Sun.' },
        { id: 'g3', label: 'Moon makes tides', match: true, feedback: 'Lunar gravity raises ocean tides on Earth.' },
        { id: 'g4', label: 'Forward speed', match: true, feedback: 'Sideways speed keeps satellites curving around Earth.' },
        { id: 'g5', label: 'Square orbits', match: false, feedback: 'Hint: Orbits are smooth curves, never squares.' },
        { id: 'g6', label: 'Air pushes Moon', match: false, feedback: 'Hint: Space is a vacuum with no air wind.' }
      ]
    },
    'active-learning': {
      schemaVersion: '1.0',
      gameId: GAME_ID,
      topicTitle: 'Active Learning',
      difficulty: 'easy',
      language: 'en',
      title: 'Study Habit Catcher',
      categoryPrompt: 'Catch habits that boost long-term memory:',
      drops: [
        { id: 'a1', label: 'Self-quizzing', match: true, feedback: 'Testing yourself strengthens memory retrieval.' },
        { id: 'a2', label: 'Teach aloud', match: true, feedback: 'Explaining simply exposes and fixes gaps.' },
        { id: 'a3', label: 'Spaced review', match: true, feedback: 'Short reviews over days beat one long night.' },
        { id: 'a4', label: 'Mind maps', match: true, feedback: 'Visual links connect new ideas to old ones.' },
        { id: 'a5', label: 'All-night cram', match: false, feedback: 'Hint: Sleep is needed to lock memories in.' },
        { id: 'a6', label: 'Passive skim', match: false, feedback: 'Hint: Skimming feels easy but fades quickly.' }
      ]
    }
  };

  function mount(container, payload, callbacks) {
    const scope = U.createScope();
    const reduced = U.prefersReducedMotion();
    const totalTargets = payload.drops.filter(function isMatch(d) { return d.match; }).length;

    const shell = U.renderShell(container, {
      scope,
      title: payload.title,
      topicTitle: payload.topicTitle,
      instruction: 'Slide the basket with mouse, touch, or Left/Right arrow keys to catch matching drops.',
      initialProgress: 'Caught 0 / ' + totalTargets,
      onComplete: callbacks.onComplete,
      onExit: callbacks.onExit
    });

    const tokens = U.getThemeTokens(shell.root);
    let speedMult = reduced ? 0.65 : 1.0;

    const clueBanner = U.el('div', { className: 'mfg-clue-banner', text: payload.categoryPrompt });
    const speedBtn = U.el('button', {
      type: 'button',
      className: 'mfg-btn',
      text: 'Pace: Calm'
    });
    const toolbar = U.el('div', { className: 'mfg-toolbar' }, [
      U.el('span', { className: 'mfg-topic-pill', text: 'Tip: Dodge decoys, catch glowing matches.' }),
      speedBtn
    ]);

    const canvas = U.el('canvas', {
      className: 'mfg-canvas',
      tabIndex: 0,
      'aria-label': 'Sky drop catcher canvas. Use Left and Right arrow keys or drag to move basket.'
    });
    const wrap = U.el('div', { className: 'mfg-canvas-wrap' }, [clueBanner, toolbar, canvas]);
    shell.stage.appendChild(wrap);

    const ctx = canvas.getContext('2d');
    let width = 640;
    let height = 340;
    let basketX = 320;
    const basketW = 112;
    const basketH = 26;
    const keys = { left: false, right: false };
    let caughtIds = new Set();
    let decoyHits = 0;
    let activeDrops = [];
    let spawnTimer = 0;
    let finished = false;
    let startTime = Date.now();
    const takeaways = [];

    scope.addListener(speedBtn, 'click', function togglePace() {
      if (speedMult > 0.8) {
        speedMult = 0.6;
        speedBtn.textContent = 'Pace: Extra Slow';
      } else {
        speedMult = 1.0;
        speedBtn.textContent = 'Pace: Calm';
      }
    });

    function resizeCanvas() {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(global.devicePixelRatio || 1, 2);
      width = Math.max(300, Math.floor(rect.width || 640));
      height = Math.max(260, Math.floor(rect.height || 340));
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      basketX = Math.max(basketW / 2, Math.min(width - basketW / 2, basketX));
    }

    function spawnDrop() {
      const remaining = payload.drops.filter(function keep(d) {
        return !d.match || !caughtIds.has(d.id);
      });
      if (!remaining.length) return;
      const inFlightIds = new Set(activeDrops.map(function getId(item) { return item.drop.id; }));
      const pool = remaining.filter(function notFlying(d) { return !inFlightIds.has(d.id); });
      const pickList = pool.length ? pool : remaining;
      const chosen = pickList[Math.floor(Math.random() * pickList.length)];
      const margin = 74;
      const x = margin + Math.random() * Math.max(40, width - margin * 2);
      activeDrops.push({
        drop: chosen,
        x,
        y: -24,
        vy: 0.95 + Math.random() * 0.35
      });
    }

    function resetGame() {
      U.clearNode(shell.stage);
      shell.stage.appendChild(wrap);
      resizeCanvas();
      caughtIds = new Set();
      decoyHits = 0;
      activeDrops = [];
      spawnTimer = 0;
      finished = false;
      takeaways.length = 0;
      startTime = Date.now();
      basketX = width / 2;
      shell.setProgress('Caught 0 / ' + totalTargets);
      shell.showFeedback('Slide the basket under matching drops!', 'info');
      spawnDrop();
    }

    function tick() {
      if (scope.isDestroyed()) return;
      if (!finished) {
        if (keys.left) basketX -= 5.5;
        if (keys.right) basketX += 5.5;
        basketX = Math.max(basketW / 2 + 8, Math.min(width - basketW / 2 - 8, basketX));

        spawnTimer += 1;
        if (spawnTimer >= 95 && activeDrops.length < 3) {
          spawnTimer = 0;
          spawnDrop();
        }

        ctx.clearRect(0, 0, width, height);
        ctx.fillStyle = tokens.surface2;
        ctx.fillRect(0, 0, width, height);

        const basketY = height - 42;

        for (let i = activeDrops.length - 1; i >= 0; i -= 1) {
          const item = activeDrops[i];
          item.y += item.vy * speedMult;

          ctx.font = '600 13px sans-serif';
          const tw = ctx.measureText(item.drop.label).width;
          const pw = Math.max(82, tw + 22);
          const ph = 32;
          U.drawRoundRect(ctx, item.x - pw / 2, item.y - ph / 2, pw, ph, 16);
          ctx.fillStyle = tokens.bg;
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = tokens.brand;
          ctx.stroke();
          ctx.fillStyle = tokens.ink;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(item.drop.label, item.x, item.y + 0.5);

          const hitY = item.y + ph / 2 >= basketY && item.y - ph / 2 <= basketY + basketH;
          const hitX = Math.abs(item.x - basketX) <= (basketW + pw) * 0.42;
          if (hitY && hitX) {
            activeDrops.splice(i, 1);
            if (item.drop.match) {
              if (!caughtIds.has(item.drop.id)) {
                caughtIds.add(item.drop.id);
                takeaways.push(item.drop.feedback);
              }
              scope.audio.playSuccess();
              shell.setProgress('Caught ' + caughtIds.size + ' / ' + totalTargets);
              shell.showFeedback('Caught ' + item.drop.label + '! ' + item.drop.feedback, 'ok');
              callbacks.onProgress({ completed: caughtIds.size, total: totalTargets });

              if (caughtIds.size >= totalTargets) {
                finished = true;
                const elapsedSec = Math.max(1, Math.round((Date.now() - startTime) / 1000));
                const score = Math.max(1, totalTargets - decoyHits);
                scope.setTimeout(function showDone() {
                  shell.showSummary({
                    score,
                    total: totalTargets,
                    elapsedSec,
                    takeaways,
                    onReplay: resetGame
                  });
                }, 450);
              }
            } else {
              decoyHits += 1;
              scope.audio.playSoftNudge();
              shell.showFeedback(item.drop.feedback, 'warn');
            }
            continue;
          }

          if (item.y > height + 30) {
            activeDrops.splice(i, 1);
          }
        }

        U.drawRoundRect(ctx, basketX - basketW / 2, basketY, basketW, basketH, 12);
        ctx.fillStyle = tokens.brand;
        ctx.fill();
        ctx.fillStyle = tokens.brandInk;
        ctx.font = '700 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('Collector', basketX, basketY + basketH / 2 + 0.5);
      }

      scope.raf(tick);
    }

    function moveBasketToClientX(clientX) {
      const rect = canvas.getBoundingClientRect();
      basketX = Math.max(basketW / 2 + 8, Math.min(width - basketW / 2 - 8, clientX - rect.left));
    }

    scope.addListener(canvas, 'pointermove', function onMove(evt) { moveBasketToClientX(evt.clientX); });
    scope.addListener(canvas, 'pointerdown', function onDown(evt) { moveBasketToClientX(evt.clientX); });
    scope.addListener(global, 'keydown', function onKeyDown(evt) {
      if (evt.key === 'ArrowLeft') keys.left = true;
      if (evt.key === 'ArrowRight') keys.right = true;
    });
    scope.addListener(global, 'keyup', function onKeyUp(evt) {
      if (evt.key === 'ArrowLeft') keys.left = false;
      if (evt.key === 'ArrowRight') keys.right = false;
    });
    scope.addListener(global, 'resize', resizeCanvas);

    resizeCanvas();
    spawnDrop();
    scope.raf(tick);

    return {
      destroy: function destroy() {
        scope.destroy();
      }
    };
  }

  GAMES.register(GAME_ID, {
    title: 'Sky Drop Catcher',
    tagline: 'Slide your basket to catch matching concept drops.',
    icon: '🧺',
    schema,
    validatePayload,
    getPromptSpec,
    bundledFallback,
    mount
  });
})(typeof window !== 'undefined' ? window : globalThis);
