(function registerAsteroidBlast(global) {
  'use strict';

  const GAMES = global.MindForgeGames;
  const U = GAMES.utils;
  const GAME_ID = 'asteroid-blast';

  const schema = {
    type: 'object',
    required: ['schemaVersion', 'gameId', 'topicTitle', 'difficulty', 'language', 'title', 'rounds'],
    maxItems: 6
  };

  function validatePayload(payload) {
    if (!U.validateBase(payload, GAME_ID)) return false;
    if (!Array.isArray(payload.rounds) || payload.rounds.length < 1 || payload.rounds.length > 6) {
      return false;
    }
    const seenIds = new Set();
    for (const r of payload.rounds) {
      if (!r || typeof r !== 'object') return false;
      if (!U.isNonEmptyString(r.id, 30) || seenIds.has(r.id)) return false;
      seenIds.add(r.id);
      if (!U.isNonEmptyString(r.clue, 140)) return false;
      if (!U.isNonEmptyString(r.hint, 140)) return false;
      if (!U.isNonEmptyString(r.explanation, 180)) return false;
      if (!Array.isArray(r.targets) || r.targets.length < 2 || r.targets.length > 5) return false;
      let correctCount = 0;
      const tIds = new Set();
      for (const t of r.targets) {
        if (!t || typeof t !== 'object') return false;
        if (!U.isNonEmptyString(t.id, 30) || tIds.has(t.id)) return false;
        tIds.add(t.id);
        if (!U.isNonEmptyString(t.label, 36)) return false;
        if (typeof t.correct !== 'boolean') return false;
        if (t.correct) correctCount += 1;
      }
      if (correctCount !== 1) return false;
    }
    return true;
  }

  function getPromptSpec({ topicTitle, templateId, difficulty, language }) {
    return {
      systemInstruction: 'Create 4 to 5 concept rounds with 1 correct short target label and 3 decoy labels.',
      prompt: JSON.stringify({
        task: 'Generate asteroid-blast JSON pack',
        topicTitle,
        templateId,
        difficulty,
        language,
        rules: {
          roundsCount: '4-5',
          targetsPerRound: 4,
          targetLabelWords: '1-4 words',
          exactlyOneCorrectPerRound: true
        },
        shape: {
          schemaVersion: '1.0',
          gameId: 'asteroid-blast',
          topicTitle,
          difficulty,
          language,
          title: 'Short game title',
          rounds: [
            {
              id: 'r1',
              clue: 'Short clear question',
              targets: [
                { id: 't1', label: 'Answer', correct: true },
                { id: 't2', label: 'Decoy A', correct: false },
                { id: 't3', label: 'Decoy B', correct: false },
                { id: 't4', label: 'Decoy C', correct: false }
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
      title: 'Leaf Lab Blaster',
      rounds: [
        {
          id: 'p1',
          clue: 'Which gas do plants release during photosynthesis?',
          targets: [
            { id: 't1', label: 'Oxygen', correct: true },
            { id: 't2', label: 'Helium', correct: false },
            { id: 't3', label: 'Argon', correct: false },
            { id: 't4', label: 'Smoke', correct: false }
          ],
          hint: 'Humans breathe this gas in every second.',
          explanation: 'Plants release oxygen while making glucose in sunlight.'
        },
        {
          id: 'p2',
          clue: 'Which green pigment absorbs sunlight in leaves?',
          targets: [
            { id: 't1', label: 'Chlorophyll', correct: true },
            { id: 't2', label: 'Calcium', correct: false },
            { id: 't3', label: 'Keratin', correct: false },
            { id: 't4', label: 'Starch', correct: false }
          ],
          hint: 'It gives leaves their green color.',
          explanation: 'Chlorophyll inside chloroplasts captures light energy.'
        },
        {
          id: 'p3',
          clue: 'What sugar do plants make as food?',
          targets: [
            { id: 't1', label: 'Glucose', correct: true },
            { id: 't2', label: 'Salt', correct: false },
            { id: 't3', label: 'Chalk', correct: false },
            { id: 't4', label: 'Iron', correct: false }
          ],
          hint: 'It is a simple energy-rich sugar.',
          explanation: 'Glucose fuels plant growth and can be stored as starch.'
        },
        {
          id: 'p4',
          clue: 'Tiny leaf pores that let carbon dioxide enter are called?',
          targets: [
            { id: 't1', label: 'Stomata', correct: true },
            { id: 't2', label: 'Roots', correct: false },
            { id: 't3', label: 'Petals', correct: false },
            { id: 't4', label: 'Seeds', correct: false }
          ],
          hint: 'They open and close on the underside of leaves.',
          explanation: 'Stomata control gas exchange and water vapor release.'
        }
      ]
    },
    'gravity-orbits': {
      schemaVersion: '1.0',
      gameId: GAME_ID,
      topicTitle: 'Gravity & Orbits',
      difficulty: 'easy',
      language: 'en',
      title: 'Orbit Concept Blaster',
      rounds: [
        {
          id: 'g1',
          clue: 'What force pulls planets toward the Sun?',
          targets: [
            { id: 't1', label: 'Gravity', correct: true },
            { id: 't2', label: 'Friction', correct: false },
            { id: 't3', label: 'Wind', correct: false },
            { id: 't4', label: 'Sound', correct: false }
          ],
          hint: 'It also keeps your feet on Earth.',
          explanation: 'Gravity pulls massive objects together across space.'
        },
        {
          id: 'g2',
          clue: 'What shape is a planetary orbit around the Sun?',
          targets: [
            { id: 't1', label: 'Ellipse', correct: true },
            { id: 't2', label: 'Square', correct: false },
            { id: 't3', label: 'Triangle', correct: false },
            { id: 't4', label: 'Zigzag', correct: false }
          ],
          hint: 'It looks like a slightly stretched circle.',
          explanation: 'Planets travel in elliptical orbits with the Sun at one focus.'
        },
        {
          id: 'g3',
          clue: 'What keeps a satellite from falling straight into Earth?',
          targets: [
            { id: 't1', label: 'Forward speed', correct: true },
            { id: 't2', label: 'Air pressure', correct: false },
            { id: 't3', label: 'Magnets', correct: false },
            { id: 't4', label: 'Clouds', correct: false }
          ],
          hint: 'It moves sideways fast enough to keep curving around Earth.',
          explanation: 'An orbit balances forward motion with inward gravitational pull.'
        },
        {
          id: 'g4',
          clue: 'Which object causes most of Earth ocean tides?',
          targets: [
            { id: 't1', label: 'The Moon', correct: true },
            { id: 't2', label: 'Mars', correct: false },
            { id: 't3', label: 'Comets', correct: false },
            { id: 't4', label: 'Saturn', correct: false }
          ],
          hint: 'It is Earth closest neighbor in space.',
          explanation: 'The Moon gravity pulls on Earth oceans to create daily tides.'
        }
      ]
    },
    'active-learning': {
      schemaVersion: '1.0',
      gameId: GAME_ID,
      topicTitle: 'Active Learning',
      difficulty: 'easy',
      language: 'en',
      title: 'Recall Asteroid Blaster',
      rounds: [
        {
          id: 'a1',
          clue: 'Testing yourself without looking at notes is called?',
          targets: [
            { id: 't1', label: 'Active recall', correct: true },
            { id: 't2', label: 'Skimming', correct: false },
            { id: 't3', label: 'Highlighting', correct: false },
            { id: 't4', label: 'Copying', correct: false }
          ],
          hint: 'You actively pull the answer out of memory.',
          explanation: 'Active recall strengthens memory pathways far more than rereading.'
        },
        {
          id: 'a2',
          clue: 'Reviewing a topic across several days is called?',
          targets: [
            { id: 't1', label: 'Spaced practice', correct: true },
            { id: 't2', label: 'Cramming', correct: false },
            { id: 't3', label: 'Guessing', correct: false },
            { id: 't4', label: 'Speed reading', correct: false }
          ],
          hint: 'Leave calm gaps between short review sessions.',
          explanation: 'Spaced practice helps your brain move ideas into long-term memory.'
        },
        {
          id: 'a3',
          clue: 'Explaining a concept in your own simple words checks what?',
          targets: [
            { id: 't1', label: 'Real understanding', correct: true },
            { id: 't2', label: 'Handwriting speed', correct: false },
            { id: 't3', label: 'Page count', correct: false },
            { id: 't4', label: 'Font size', correct: false }
          ],
          hint: 'If you can teach it simply, you truly know it.',
          explanation: 'Self-explanation quickly reveals gaps before an exam.'
        },
        {
          id: 'a4',
          clue: 'Breaking a big topic into small bite-sized groups is called?',
          targets: [
            { id: 't1', label: 'Chunking', correct: true },
            { id: 't2', label: 'Stacking', correct: false },
            { id: 't3', label: 'Skipping', correct: false },
            { id: 't4', label: 'Looping', correct: false }
          ],
          hint: 'Phone numbers use this trick to stay easy to remember.',
          explanation: 'Chunking lowers working-memory load so ideas stick cleanly.'
        }
      ]
    }
  };

  function mount(container, payload, callbacks) {
    const scope = U.createScope();
    const reduced = U.prefersReducedMotion();
    const shell = U.renderShell(container, {
      scope,
      title: payload.title,
      topicTitle: payload.topicTitle,
      instruction: 'Click or tap the matching asteroid, or use Left/Right arrows + Space to zap it.',
      initialProgress: 'Round 1 / ' + payload.rounds.length,
      onComplete: callbacks.onComplete,
      onExit: callbacks.onExit
    });

    const tokens = U.getThemeTokens(shell.root);
    let roundIdx = 0;
    let firstTryScore = 0;
    let hadMissThisRound = false;
    let locked = false;
    let selectedIdx = 0;
    let startTime = Date.now();
    const takeaways = [];

    const clueBanner = U.el('div', { className: 'mfg-clue-banner' });
    const canvas = U.el('canvas', {
      className: 'mfg-canvas',
      tabIndex: 0,
      'aria-label': 'Asteroid blaster playfield. Use arrow keys and Space or click an asteroid.'
    });
    const wrap = U.el('div', { className: 'mfg-canvas-wrap' }, [clueBanner, canvas]);
    shell.stage.appendChild(wrap);

    const ctx = canvas.getContext('2d');
    let width = 640;
    let height = 360;
    let asteroids = [];
    let lasers = [];
    let particles = [];

    function resizeCanvas() {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(global.devicePixelRatio || 1, 2);
      width = Math.max(300, Math.floor(rect.width || 640));
      height = Math.max(260, Math.floor(rect.height || 340));
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function buildPolygon(radius) {
      const pts = [];
      const sides = 8;
      for (let i = 0; i < sides; i += 1) {
        const ang = (Math.PI * 2 * i) / sides;
        const r = radius * (0.86 + (i % 2 === 0 ? 0.14 : 0.04));
        pts.push({ x: Math.cos(ang) * r, y: Math.sin(ang) * r });
      }
      return pts;
    }

    function setupRound(idx) {
      roundIdx = idx;
      hadMissThisRound = false;
      locked = false;
      selectedIdx = 0;
      const round = payload.rounds[roundIdx];
      clueBanner.textContent = round.clue;
      shell.setProgress('Round ' + (roundIdx + 1) + ' / ' + payload.rounds.length);
      shell.showFeedback('Aim at the matching asteroid and zap!', 'info');

      const targets = U.shuffle(round.targets);
      const cols = targets.length;
      const padX = Math.min(72, width * 0.14);
      const spanX = Math.max(120, width - padX * 2);
      asteroids = targets.map(function makeRock(t, i) {
        const cx = cols === 1 ? width / 2 : padX + (spanX * i) / (cols - 1);
        const cy = 92 + (i % 2) * 84;
        const radius = Math.min(46, Math.max(36, width / 14));
        return {
          target: t,
          x: cx,
          y: cy,
          vx: (i % 2 === 0 ? 1 : -1) * (reduced ? 0 : 0.38),
          vy: (i % 2 === 0 ? 0.25 : -0.25) * (reduced ? 0 : 1),
          radius,
          angle: i * 0.6,
          spin: reduced ? 0 : (i % 2 === 0 ? 0.005 : -0.005),
          pts: buildPolygon(radius),
          bounceTimer: 0,
          cleared: false
        };
      });
    }

    function spawnBurst(x, y, color) {
      if (reduced) return;
      for (let i = 0; i < 18; i += 1) {
        const ang = (Math.PI * 2 * i) / 18;
        const spd = 1.4 + Math.random() * 2.4;
        particles.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          life: 1,
          color
        });
      }
    }

    function zapAsteroid(index) {
      if (locked || !asteroids[index] || asteroids[index].cleared) return;
      const rock = asteroids[index];
      const round = payload.rounds[roundIdx];
      selectedIdx = index;

      lasers.push({
        x1: width / 2,
        y1: height - 22,
        x2: rock.x,
        y2: rock.y,
        life: 1,
        color: rock.target.correct ? tokens.ok : tokens.warn
      });

      if (rock.target.correct) {
        locked = true;
        rock.cleared = true;
        if (!hadMissThisRound) firstTryScore += 1;
        takeaways.push(round.explanation);
        scope.audio.playSuccess();
        spawnBurst(rock.x, rock.y, tokens.ok);
        shell.showFeedback('Spot on! ' + round.explanation, 'ok');
        callbacks.onProgress({ completed: roundIdx + 1, total: payload.rounds.length });

        scope.setTimeout(function nextStep() {
          if (roundIdx + 1 < payload.rounds.length) {
            setupRound(roundIdx + 1);
          } else {
            const elapsedSec = Math.max(1, Math.round((Date.now() - startTime) / 1000));
            shell.showSummary({
              score: firstTryScore,
              total: payload.rounds.length,
              elapsedSec,
              takeaways,
              onReplay: function replay() {
                U.clearNode(shell.stage);
                shell.stage.appendChild(wrap);
                resizeCanvas();
                firstTryScore = 0;
                takeaways.length = 0;
                startTime = Date.now();
                setupRound(0);
              }
            });
          }
        }, 1050);
      } else {
        hadMissThisRound = true;
        rock.bounceTimer = 18;
        rock.vy = -1.6;
        scope.audio.playSoftNudge();
        spawnBurst(rock.x, rock.y, tokens.warn);
        shell.showFeedback('Not quite — Hint: ' + round.hint, 'warn');
      }
    }

    function drawRoundedPill(x, y, text, isSelected, isWarn) {
      ctx.font = '600 13px sans-serif';
      const tw = ctx.measureText(text).width;
      const pw = Math.max(70, tw + 18);
      const ph = 26;
      U.drawRoundRect(ctx, x - pw / 2, y - ph / 2, pw, ph, 10);
      ctx.fillStyle = isWarn ? tokens.warnSoft : tokens.bg;
      ctx.fill();
      ctx.lineWidth = isSelected ? 2.5 : 1.5;
      ctx.strokeStyle = isSelected ? tokens.brand : tokens.lineStrong;
      ctx.stroke();
      ctx.fillStyle = tokens.ink;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x, y + 0.5);
    }

    function renderFrame() {
      if (scope.isDestroyed()) return;
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = tokens.surface2;
      ctx.fillRect(0, 0, width, height);

      ctx.fillStyle = tokens.lineStrong;
      for (let s = 0; s < 16; s += 1) {
        const sx = ((s * 97) % (width - 20)) + 10;
        const sy = ((s * 61) % (height - 70)) + 12;
        ctx.beginPath();
        ctx.arc(sx, sy, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }

      for (let i = 0; i < asteroids.length; i += 1) {
        const a = asteroids[i];
        if (a.cleared) continue;
        if (!reduced) {
          a.x += a.vx;
          a.y += a.vy;
          a.angle += a.spin;
          if (a.bounceTimer > 0) {
            a.bounceTimer -= 1;
            a.vy *= 0.92;
          }
          const minX = a.radius + 14;
          const maxX = width - a.radius - 14;
          const minY = a.radius + 16;
          const maxY = height - 74 - a.radius;
          if (a.x < minX) { a.x = minX; a.vx = Math.abs(a.vx); }
          if (a.x > maxX) { a.x = maxX; a.vx = -Math.abs(a.vx); }
          if (a.y < minY) { a.y = minY; a.vy = Math.abs(a.vy) || 0.25; }
          if (a.y > maxY) { a.y = maxY; a.vy = -Math.abs(a.vy) || -0.25; }
        }

        ctx.save();
        ctx.translate(a.x, a.y);
        ctx.rotate(a.angle);
        ctx.beginPath();
        a.pts.forEach(function drawPt(pt, idx) {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.closePath();
        ctx.fillStyle = a.bounceTimer > 0 ? tokens.warnSoft : tokens.surface;
        ctx.fill();
        ctx.lineWidth = i === selectedIdx ? 3 : 2;
        ctx.strokeStyle = i === selectedIdx ? tokens.brand : tokens.lineStrong;
        ctx.stroke();
        ctx.restore();

        drawRoundedPill(a.x, a.y, a.target.label, i === selectedIdx, a.bounceTimer > 0);
      }

      for (let i = lasers.length - 1; i >= 0; i -= 1) {
        const l = lasers[i];
        l.life -= 0.08;
        if (l.life <= 0) {
          lasers.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = l.life;
        ctx.strokeStyle = l.color;
        ctx.lineWidth = 5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(l.x1, l.y1);
        ctx.lineTo(l.x2, l.y2);
        ctx.stroke();
        ctx.restore();
      }

      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.life -= 0.04;
        if (p.life <= 0) {
          particles.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = p.life;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      ctx.fillStyle = tokens.brand;
      ctx.beginPath();
      ctx.arc(width / 2, height - 16, 18, Math.PI, 0);
      ctx.fill();

      scope.raf(renderFrame);
    }

    function handlePointer(evt) {
      const rect = canvas.getBoundingClientRect();
      const px = evt.clientX - rect.left;
      const py = evt.clientY - rect.top;
      for (let i = 0; i < asteroids.length; i += 1) {
        const a = asteroids[i];
        if (a.cleared) continue;
        if (Math.hypot(px - a.x, py - a.y) <= a.radius + 14) {
          zapAsteroid(i);
          return;
        }
      }
    }

    function handleKey(evt) {
      if (evt.key === 'ArrowRight' || evt.key === 'ArrowDown') {
        evt.preventDefault();
        selectedIdx = (selectedIdx + 1) % asteroids.length;
        scope.audio.playPop();
      } else if (evt.key === 'ArrowLeft' || evt.key === 'ArrowUp') {
        evt.preventDefault();
        selectedIdx = (selectedIdx - 1 + asteroids.length) % asteroids.length;
        scope.audio.playPop();
      } else if (evt.key === ' ' || evt.key === 'Enter') {
        evt.preventDefault();
        zapAsteroid(selectedIdx);
      }
    }

    scope.addListener(canvas, 'pointerdown', handlePointer);
    scope.addListener(canvas, 'keydown', handleKey);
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
    title: 'Concept Asteroid Blaster',
    tagline: 'Zap the floating concept that matches the clue.',
    icon: '🚀',
    schema,
    validatePayload,
    getPromptSpec,
    bundledFallback,
    mount
  });
})(typeof window !== 'undefined' ? window : globalThis);
