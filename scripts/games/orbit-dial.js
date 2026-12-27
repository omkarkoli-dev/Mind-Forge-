(function registerOrbitDial(global) {
  'use strict';

  const GAMES = global.MindForgeGames;
  const U = GAMES.utils;
  const GAME_ID = 'orbit-dial';

  const schema = {
    type: 'object',
    required: ['schemaVersion', 'gameId', 'topicTitle', 'difficulty', 'language', 'title', 'rounds'],
    maxItems: 6
  };

  function validatePayload(payload) {
    if (!U.validateBase(payload, GAME_ID)) return false;
    if (!Array.isArray(payload.rounds) || payload.rounds.length < 3 || payload.rounds.length > 6) {
      return false;
    }
    const ids = new Set();
    for (const r of payload.rounds) {
      if (!r || typeof r !== 'object') return false;
      if (!U.isNonEmptyString(r.id, 30) || ids.has(r.id)) return false;
      ids.add(r.id);
      if (!U.isNonEmptyString(r.prompt, 130)) return false;
      if (!U.isNonEmptyString(r.hint, 130)) return false;
      if (!U.isNonEmptyString(r.explanation, 160)) return false;
      if (!Array.isArray(r.sectors) || r.sectors.length < 3 || r.sectors.length > 5) return false;
      let okCount = 0;
      for (const s of r.sectors) {
        if (!s || typeof s !== 'object') return false;
        if (!U.isNonEmptyString(s.label, 30)) return false;
        if (typeof s.correct !== 'boolean') return false;
        if (s.correct) okCount += 1;
      }
      if (okCount !== 1) return false;
    }
    return true;
  }

  function getPromptSpec({ topicTitle, templateId, difficulty, language }) {
    return {
      systemInstruction: 'Create 4 radial dial rounds with 4 short sector labels (1 correct, 3 decoys) per round.',
      prompt: JSON.stringify({
        task: 'Generate orbit-dial JSON pack',
        topicTitle,
        templateId,
        difficulty,
        language,
        rules: { roundsCount: 4, sectorsPerRound: 4, exactlyOneCorrect: true },
        shape: {
          schemaVersion: '1.0',
          gameId: 'orbit-dial',
          topicTitle,
          difficulty,
          language,
          title: 'Short game title',
          rounds: [
            {
              id: 'd1',
              prompt: 'Short concept clue',
              sectors: [
                { label: 'Short Answer', correct: true },
                { label: 'Decoy 1', correct: false },
                { label: 'Decoy 2', correct: false },
                { label: 'Decoy 3', correct: false }
              ],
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
      title: 'Solar Leaf Dial',
      rounds: [
        {
          id: 'p1',
          prompt: 'Lock the dial onto the cell organelle where photosynthesis happens:',
          sectors: [
            { label: 'Chloroplast', correct: true },
            { label: 'Ribosome', correct: false },
            { label: 'Nucleus', correct: false },
            { label: 'Vacuole', correct: false }
          ],
          hint: 'Its name shares a root with chlorophyll.',
          explanation: 'Chloroplasts contain chlorophyll and run photosynthesis.'
        },
        {
          id: 'p2',
          prompt: 'Lock the dial onto the gas plants take IN from the air:',
          sectors: [
            { label: 'CO2', correct: true },
            { label: 'Nitrogen', correct: false },
            { label: 'Neon', correct: false },
            { label: 'Helium', correct: false }
          ],
          hint: 'Animals breathe this gas out.',
          explanation: 'Plants absorb carbon dioxide through leaf stomata.'
        },
        {
          id: 'p3',
          prompt: 'Lock the dial onto the plant part that pulls water from soil:',
          sectors: [
            { label: 'Roots', correct: true },
            { label: 'Petals', correct: false },
            { label: 'Pollen', correct: false },
            { label: 'Bark', correct: false }
          ],
          hint: 'They anchor the plant underground.',
          explanation: 'Roots absorb water and minerals and send them up stems.'
        },
        {
          id: 'p4',
          prompt: 'Lock the dial onto how plants store extra glucose:',
          sectors: [
            { label: 'Starch', correct: true },
            { label: 'Salt', correct: false },
            { label: 'Clay', correct: false },
            { label: 'Glass', correct: false }
          ],
          hint: 'Potatoes and seeds are rich in this stored energy.',
          explanation: 'Plants link extra glucose molecules into starch for later use.'
        }
      ]
    },
    'gravity-orbits': {
      schemaVersion: '1.0',
      gameId: GAME_ID,
      topicTitle: 'Gravity & Orbits',
      difficulty: 'easy',
      language: 'en',
      title: 'Orbital Compass Dial',
      rounds: [
        {
          id: 'g1',
          prompt: 'Lock the dial onto what makes gravity stronger between two bodies:',
          sectors: [
            { label: 'More mass', correct: true },
            { label: 'Brighter color', correct: false },
            { label: 'Louder sound', correct: false },
            { label: 'Lower heat', correct: false }
          ],
          hint: 'Heavier planets pull much harder.',
          explanation: 'Gravitational attraction increases with mass.'
        },
        {
          id: 'g2',
          prompt: 'Lock the dial onto Earth natural satellite:',
          sectors: [
            { label: 'The Moon', correct: true },
            { label: 'Venus', correct: false },
            { label: 'Titan', correct: false },
            { label: 'Europa', correct: false }
          ],
          hint: 'You can see its phases most nights.',
          explanation: 'The Moon orbits Earth about once every 27.3 days.'
        },
        {
          id: 'g3',
          prompt: 'Lock the dial onto why planets orbit the Sun instead of flying away:',
          sectors: [
            { label: 'Sun gravity', correct: true },
            { label: 'Space wind', correct: false },
            { label: 'Star light', correct: false },
            { label: 'Ice rings', correct: false }
          ],
          hint: 'The Sun holds over 99% of the solar system mass.',
          explanation: 'The Sun gravitational pull curves every planet path into an orbit.'
        },
        {
          id: 'g4',
          prompt: 'Lock the dial onto what happens to gravity as distance grows:',
          sectors: [
            { label: 'Gets weaker', correct: true },
            { label: 'Gets stronger', correct: false },
            { label: 'Turns sideways', correct: false },
            { label: 'Freezes', correct: false }
          ],
          hint: 'Moving farther apart softens the pull.',
          explanation: 'Gravity weakens rapidly as the distance between objects increases.'
        }
      ]
    },
    'active-learning': {
      schemaVersion: '1.0',
      gameId: GAME_ID,
      topicTitle: 'Active Learning',
      difficulty: 'easy',
      language: 'en',
      title: 'Focus Compass Dial',
      rounds: [
        {
          id: 'a1',
          prompt: 'Lock the dial onto the best first step when reading a new chapter:',
          sectors: [
            { label: 'Scan headings', correct: true },
            { label: 'Memorize word 1', correct: false },
            { label: 'Skip diagrams', correct: false },
            { label: 'Read backward', correct: false }
          ],
          hint: 'Build a mental map before diving into details.',
          explanation: 'Previewing headings gives your brain clear hooks for new facts.'
        },
        {
          id: 'a2',
          prompt: 'Lock the dial onto the strongest way to test memory:',
          sectors: [
            { label: 'Blank-page recall', correct: true },
            { label: 'Re-highlighting', correct: false },
            { label: 'Passive skimming', correct: false },
            { label: 'Copying verbatim', correct: false }
          ],
          hint: 'Write or say what you remember with the book closed.',
          explanation: 'Blank-page recall forces genuine retrieval and reveals gaps.'
        },
        {
          id: 'a3',
          prompt: 'Lock the dial onto the calmest way to handle a big study goal:',
          sectors: [
            { label: 'Small chunks', correct: true },
            { label: 'One 6-hour sprint', correct: false },
            { label: 'Skip breaks', correct: false },
            { label: 'Ignore notes', correct: false }
          ],
          hint: 'Break big tasks into short, finishable blocks.',
          explanation: 'Small chunks reduce overwhelm and keep momentum steady.'
        },
        {
          id: 'a4',
          prompt: 'Lock the dial onto when your brain locks memories in best:',
          sectors: [
            { label: 'During sleep', correct: true },
            { label: 'While multitasking', correct: false },
            { label: 'During panic', correct: false },
            { label: 'Skipping meals', correct: false }
          ],
          hint: 'Rest is part of learning, not wasted time.',
          explanation: 'Sleep consolidates newly practiced concepts into long-term memory.'
        }
      ]
    }
  };

  function mount(container, payload, callbacks) {
    const scope = U.createScope();
    const reduced = U.prefersReducedMotion();
    const total = payload.rounds.length;
    const shell = U.renderShell(container, {
      scope,
      title: payload.title,
      topicTitle: payload.topicTitle,
      instruction: 'Click or tap a wedge on the dial, or rotate with Left/Right arrows and press Space to lock.',
      initialProgress: 'Dial 1 / ' + total,
      onComplete: callbacks.onComplete,
      onExit: callbacks.onExit
    });

    const tokens = U.getThemeTokens(shell.root);
    const clueBanner = U.el('div', { className: 'mfg-clue-banner' });
    const canvas = U.el('canvas', {
      className: 'mfg-canvas',
      tabIndex: 0,
      'aria-label': 'Radial concept dial. Use Left/Right arrows and Space, or click a wedge.'
    });
    const lockBtn = U.el('button', {
      type: 'button',
      className: 'mfg-btn mfg-btn-primary',
      text: 'Lock Selected Wedge (Space)'
    });
    const wrap = U.el('div', { className: 'mfg-canvas-wrap' }, [
      clueBanner,
      canvas,
      U.el('div', { className: 'mfg-toolbar' }, [
        U.el('span', { className: 'mfg-topic-pill', text: 'Tap any wedge directly or use arrows + Space.' }),
        lockBtn
      ])
    ]);
    shell.stage.appendChild(wrap);

    const ctx = canvas.getContext('2d');
    let width = 600;
    let height = 340;
    let roundIdx = 0;
    let sectors = [];
    let selectedIdx = 0;
    let pointerAngle = -Math.PI / 2;
    let targetAngle = -Math.PI / 2;
    let score = 0;
    let hadMiss = false;
    let locked = false;
    let pulseFrames = 0;
    let pulseTone = 'ok';
    let startTime = Date.now();
    const takeaways = [];

    function resizeCanvas() {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(global.devicePixelRatio || 1, 2);
      width = Math.max(300, Math.floor(rect.width || 600));
      height = Math.max(280, Math.floor(rect.height || 340));
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function sectorCenterAngle(idx) {
      const step = (Math.PI * 2) / sectors.length;
      return -Math.PI / 2 + idx * step + step / 2;
    }

    function setupRound(idx) {
      roundIdx = idx;
      hadMiss = false;
      locked = false;
      selectedIdx = 0;
      const round = payload.rounds[roundIdx];
      sectors = U.shuffle(round.sectors);
      targetAngle = sectorCenterAngle(0);
      if (reduced) pointerAngle = targetAngle;
      clueBanner.textContent = round.prompt;
      shell.setProgress('Dial ' + (roundIdx + 1) + ' / ' + total);
      shell.showFeedback('Point the dial at the matching concept wedge.', 'info');
    }

    function confirmSelection(idx) {
      if (locked || !sectors[idx]) return;
      selectedIdx = idx;
      targetAngle = sectorCenterAngle(idx);
      if (reduced) pointerAngle = targetAngle;
      const chosen = sectors[idx];
      const round = payload.rounds[roundIdx];

      if (chosen.correct) {
        locked = true;
        pulseFrames = 26;
        pulseTone = 'ok';
        if (!hadMiss) score += 1;
        takeaways.push(round.explanation);
        scope.audio.playSuccess();
        shell.showFeedback('Locked! ' + round.explanation, 'ok');
        callbacks.onProgress({ completed: roundIdx + 1, total });

        scope.setTimeout(function next() {
          if (roundIdx + 1 < total) {
            setupRound(roundIdx + 1);
          } else {
            const elapsedSec = Math.max(1, Math.round((Date.now() - startTime) / 1000));
            shell.showSummary({
              score,
              total,
              elapsedSec,
              takeaways,
              onReplay: function replay() {
                U.clearNode(shell.stage);
                shell.stage.appendChild(wrap);
                resizeCanvas();
                score = 0;
                takeaways.length = 0;
                startTime = Date.now();
                setupRound(0);
              }
            });
          }
        }, 950);
      } else {
        hadMiss = true;
        pulseFrames = 18;
        pulseTone = 'warn';
        scope.audio.playSoftNudge();
        shell.showFeedback('Not that wedge — Hint: ' + round.hint, 'warn');
      }
    }

    function renderFrame() {
      if (scope.isDestroyed()) return;
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = tokens.surface2;
      ctx.fillRect(0, 0, width, height);

      if (!reduced) {
        let diff = targetAngle - pointerAngle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        pointerAngle += diff * 0.18;
      } else {
        pointerAngle = targetAngle;
      }
      if (pulseFrames > 0) pulseFrames -= 1;

      const cx = width / 2;
      const cy = height / 2;
      const radius = Math.min(width, height) * 0.41;
      const step = (Math.PI * 2) / Math.max(1, sectors.length);

      for (let i = 0; i < sectors.length; i += 1) {
        const startA = -Math.PI / 2 + i * step;
        const endA = startA + step;
        const isSel = i === selectedIdx;

        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, radius, startA, endA);
        ctx.closePath();

        if (isSel && pulseFrames > 0) {
          ctx.fillStyle = pulseTone === 'ok' ? tokens.okSoft : tokens.warnSoft;
        } else {
          ctx.fillStyle = isSel ? tokens.brandSoft : tokens.surface;
        }
        ctx.fill();
        ctx.lineWidth = isSel ? 3 : 1.8;
        ctx.strokeStyle = isSel ? tokens.brand : tokens.lineStrong;
        ctx.stroke();

        // Sector label
        const midA = startA + step / 2;
        const lx = cx + Math.cos(midA) * (radius * 0.62);
        const ly = cy + Math.sin(midA) * (radius * 0.62);
        ctx.font = '700 13px sans-serif';
        ctx.fillStyle = tokens.ink;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(sectors[i].label, lx, ly);
      }

      // Pointer needle
      const tipX = cx + Math.cos(pointerAngle) * (radius * 0.36);
      const tipY = cy + Math.sin(pointerAngle) * (radius * 0.36);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(tipX, tipY);
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.strokeStyle = tokens.brand;
      ctx.stroke();

      // Center hub
      ctx.beginPath();
      ctx.arc(cx, cy, 18, 0, Math.PI * 2);
      ctx.fillStyle = tokens.bg;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = tokens.brand;
      ctx.stroke();

      scope.raf(renderFrame);
    }

    function handleCanvasClick(evt) {
      const rect = canvas.getBoundingClientRect();
      const dx = evt.clientX - rect.left - width / 2;
      const dy = evt.clientY - rect.top - height / 2;
      const dist = Math.hypot(dx, dy);
      const radius = Math.min(width, height) * 0.43;
      if (dist > radius || dist < 12) return;
      let ang = Math.atan2(dy, dx) + Math.PI / 2;
      while (ang < 0) ang += Math.PI * 2;
      const step = (Math.PI * 2) / sectors.length;
      const idx = Math.floor(ang / step) % sectors.length;
      confirmSelection(idx);
    }

    scope.addListener(canvas, 'pointerdown', handleCanvasClick);
    scope.addListener(lockBtn, 'click', function onLockBtn() { confirmSelection(selectedIdx); });
    scope.addListener(canvas, 'keydown', function onKey(evt) {
      if (evt.key === 'ArrowRight' || evt.key === 'ArrowDown') {
        evt.preventDefault();
        selectedIdx = (selectedIdx + 1) % sectors.length;
        targetAngle = sectorCenterAngle(selectedIdx);
        scope.audio.playPop();
      } else if (evt.key === 'ArrowLeft' || evt.key === 'ArrowUp') {
        evt.preventDefault();
        selectedIdx = (selectedIdx - 1 + sectors.length) % sectors.length;
        targetAngle = sectorCenterAngle(selectedIdx);
        scope.audio.playPop();
      } else if (evt.key === ' ' || evt.key === 'Enter') {
        evt.preventDefault();
        confirmSelection(selectedIdx);
      }
    });
    scope.addListener(global, 'resize', resizeCanvas);

    resizeCanvas();
    setupRound(0);
    scope.raf(renderFrame);

    return {
      destroy: function destroy() {
        scope.destroy();
      }
    };
  }

  GAMES.register(GAME_ID, {
    title: 'Radial Concept Dial',
    tagline: 'Spin and lock the glowing dial onto the right concept wedge.',
    icon: '🧭',
    schema,
    validatePayload,
    getPromptSpec,
    bundledFallback,
    mount
  });
})(typeof window !== 'undefined' ? window : globalThis);
