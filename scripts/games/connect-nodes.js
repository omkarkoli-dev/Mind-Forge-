(function registerConnectNodes(global) {
  'use strict';

  const GAMES = global.MindForgeGames;
  const U = GAMES.utils;
  const GAME_ID = 'connect-nodes';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const schema = {
    type: 'object',
    required: ['schemaVersion', 'gameId', 'topicTitle', 'difficulty', 'language', 'title', 'links'],
    maxItems: 6
  };

  function validatePayload(payload) {
    if (!U.validateBase(payload, GAME_ID)) return false;
    if (!Array.isArray(payload.links) || payload.links.length < 3 || payload.links.length > 6) {
      return false;
    }
    const ids = new Set();
    for (const l of payload.links) {
      if (!l || typeof l !== 'object') return false;
      if (!U.isNonEmptyString(l.id, 30) || ids.has(l.id)) return false;
      ids.add(l.id);
      if (!U.isNonEmptyString(l.left, 44)) return false;
      if (!U.isNonEmptyString(l.right, 52)) return false;
      if (!U.isNonEmptyString(l.hint, 130)) return false;
      if (!U.isNonEmptyString(l.explanation, 150)) return false;
    }
    return true;
  }

  function getPromptSpec({ topicTitle, templateId, difficulty, language }) {
    return {
      systemInstruction: 'Create 4 to 5 cause-to-effect or term-to-example pairs for a circuit linker game.',
      prompt: JSON.stringify({
        task: 'Generate connect-nodes JSON pack',
        topicTitle,
        templateId,
        difficulty,
        language,
        rules: { linksCount: '4-5', conciseLabels: true },
        shape: {
          schemaVersion: '1.0',
          gameId: 'connect-nodes',
          topicTitle,
          difficulty,
          language,
          title: 'Short game title',
          links: [
            {
              id: 'c1',
              left: 'Cause or term',
              right: 'Effect or example',
              hint: 'Gentle matching clue',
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
      title: 'Leaf Circuit Linker',
      links: [
        { id: 'c1', left: 'Sunlight', right: 'Powers leaf reaction', hint: 'Light supplies the energy.', explanation: 'Sunlight energizes chlorophyll to split water.' },
        { id: 'c2', left: 'Roots', right: 'Draw in water', hint: 'Which part sits underground?', explanation: 'Roots pull water from soil up into stems and leaves.' },
        { id: 'c3', left: 'Stomata', right: 'Let CO2 enter', hint: 'Tiny pores handle gases.', explanation: 'Stomata open to let carbon dioxide diffuse in.' },
        { id: 'c4', left: 'Glucose', right: 'Fuels plant growth', hint: 'Sugar is the plant food.', explanation: 'Plants use glucose for energy and building cells.' }
      ]
    },
    'gravity-orbits': {
      schemaVersion: '1.0',
      gameId: GAME_ID,
      topicTitle: 'Gravity & Orbits',
      difficulty: 'easy',
      language: 'en',
      title: 'Gravity Circuit Linker',
      links: [
        { id: 'g1', left: 'Sun mass', right: 'Holds planets in orbit', hint: 'The heaviest body anchors the solar system.', explanation: 'The Sun huge mass keeps all planets orbiting it.' },
        { id: 'g2', left: 'Moon pull', right: 'Raises ocean tides', hint: 'Think of coastal water levels.', explanation: 'Lunar gravity creates daily high and low tides.' },
        { id: 'g3', left: 'Sideways speed', right: 'Prevents straight fall', hint: 'Satellites curve around Earth.', explanation: 'Forward speed turns falling into a smooth orbit.' },
        { id: 'g4', left: 'Greater distance', right: 'Weaker gravity pull', hint: 'Gravity fades as objects move apart.', explanation: 'Doubling distance reduces gravitational pull to one-fourth.' }
      ]
    },
    'active-learning': {
      schemaVersion: '1.0',
      gameId: GAME_ID,
      topicTitle: 'Active Learning',
      difficulty: 'easy',
      language: 'en',
      title: 'Study Circuit Linker',
      links: [
        { id: 'a1', left: 'Flashcards', right: 'Practice active recall', hint: 'Cards hide the answer until you try.', explanation: 'Flashcards force retrieval rather than passive reading.' },
        { id: 'a2', left: '3-day spacing', right: 'Locks in long memory', hint: 'Gaps help consolidation.', explanation: 'Spaced review prevents rapid forgetting.' },
        { id: 'a3', left: 'Chunking', right: 'Eases working memory', hint: 'Small groups feel calmer.', explanation: 'Grouping facts into 3-4 item chunks reduces overload.' },
        { id: 'a4', left: 'Teach a friend', right: 'Reveals hidden gaps', hint: 'Simple explanations test clarity.', explanation: 'Explaining aloud quickly shows which part needs review.' }
      ]
    }
  };

  function makeSvgEl(tag, attrs) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const k of Object.keys(attrs || {})) {
      node.setAttribute(k, String(attrs[k]));
    }
    return node;
  }

  function bezierPath(x1, y1, x2, y2) {
    const dx = Math.max(40, Math.abs(x2 - x1) * 0.5);
    return 'M ' + x1 + ' ' + y1 + ' C ' + (x1 + dx) + ' ' + y1 + ', ' + (x2 - dx) + ' ' + y2 + ', ' + x2 + ' ' + y2;
  }

  function mount(container, payload, callbacks) {
    const scope = U.createScope();
    const total = payload.links.length;
    const shell = U.renderShell(container, {
      scope,
      title: payload.title,
      topicTitle: payload.topicTitle,
      instruction: 'Click or drag from a left node to its matching right node to complete the circuit.',
      initialProgress: 'Linked 0 / ' + total,
      onComplete: callbacks.onComplete,
      onExit: callbacks.onExit
    });

    const tokens = U.getThemeTokens(shell.root);
    let linkedIds = new Set();
    let mistakes = 0;
    let activeLeftId = null;
    let dragging = false;
    let startTime = Date.now();
    const takeaways = [];

    function renderBoard() {
      U.clearNode(shell.stage);
      linkedIds = new Set();
      mistakes = 0;
      activeLeftId = null;
      dragging = false;
      takeaways.length = 0;
      startTime = Date.now();
      shell.setProgress('Linked 0 / ' + total);
      shell.showFeedback('Select a left node, then connect it to its match on the right.', 'info');

      const wrap = U.el('div', { className: 'mfg-circuit-wrap' });
      const svg = makeSvgEl('svg', { class: 'mfg-circuit-svg', 'aria-hidden': 'true' });
      const leftCol = U.el('div', { className: 'mfg-node-col' });
      const rightCol = U.el('div', { className: 'mfg-node-col' });

      const leftBtns = new Map();
      const rightBtns = new Map();
      const byId = new Map();
      payload.links.forEach(function indexLink(l) { byId.set(l.id, l); });

      const draftPath = makeSvgEl('path', {
        fill: 'none',
        stroke: tokens.brand,
        'stroke-width': '3.5',
        'stroke-dasharray': '6 5',
        'stroke-linecap': 'round'
      });

      function getAnchor(btn, side) {
        const wRect = wrap.getBoundingClientRect();
        const bRect = btn.getBoundingClientRect();
        return {
          x: side === 'left' ? bRect.right - wRect.left : bRect.left - wRect.left,
          y: bRect.top - wRect.top + bRect.height / 2
        };
      }

      function redrawWires() {
        while (svg.firstChild) svg.removeChild(svg.firstChild);
        linkedIds.forEach(function drawLink(id) {
          const lb = leftBtns.get(id);
          const rb = rightBtns.get(id);
          if (!lb || !rb) return;
          const a = getAnchor(lb, 'left');
          const b = getAnchor(rb, 'right');
          svg.appendChild(makeSvgEl('path', {
            d: bezierPath(a.x, a.y, b.x, b.y),
            fill: 'none',
            stroke: tokens.ok,
            'stroke-width': '4',
            'stroke-linecap': 'round'
          }));
        });
        svg.appendChild(draftPath);
      }

      function clearSelection() {
        if (activeLeftId && leftBtns.get(activeLeftId)) {
          leftBtns.get(activeLeftId).classList.remove('is-active');
        }
        activeLeftId = null;
        dragging = false;
        draftPath.setAttribute('d', '');
      }

      function attemptConnect(leftId, rightId) {
        if (!leftId || !rightId || linkedIds.has(leftId) || linkedIds.has(rightId)) {
          clearSelection();
          return;
        }
        const item = byId.get(leftId);
        if (leftId === rightId) {
          linkedIds.add(leftId);
          leftBtns.get(leftId).classList.add('is-linked');
          rightBtns.get(rightId).classList.add('is-linked');
          takeaways.push(item.explanation);
          clearSelection();
          redrawWires();
          scope.audio.playSuccess();
          shell.setProgress('Linked ' + linkedIds.size + ' / ' + total);
          shell.showFeedback('Connected! ' + item.explanation, 'ok');
          callbacks.onProgress({ completed: linkedIds.size, total });

          if (linkedIds.size === total) {
            scope.setTimeout(function done() {
              const elapsedSec = Math.max(1, Math.round((Date.now() - startTime) / 1000));
              const score = Math.max(1, total - mistakes);
              shell.showSummary({
                score,
                total,
                elapsedSec,
                takeaways,
                onReplay: renderBoard
              });
            }, 650);
          }
        } else {
          mistakes += 1;
          scope.audio.playSoftNudge();
          U.triggerWobble(rightBtns.get(rightId), scope);
          shell.showFeedback('Not that wire — Hint: ' + item.hint, 'warn');
          clearSelection();
        }
      }

      payload.links.forEach(function makeLeft(item) {
        const btn = U.el('button', {
          type: 'button',
          className: 'mfg-node-btn',
          dataset: { id: item.id }
        }, [
          U.el('span', { text: item.left }),
          U.el('span', { className: 'mfg-node-dot', 'aria-hidden': 'true' })
        ]);
        leftBtns.set(item.id, btn);
        leftCol.appendChild(btn);

        scope.addListener(btn, 'pointerdown', function onLeftDown() {
          if (linkedIds.has(item.id)) return;
          clearSelection();
          activeLeftId = item.id;
          dragging = true;
          btn.classList.add('is-active');
          scope.audio.playPop();
        });
        scope.addListener(btn, 'click', function onLeftClick() {
          if (linkedIds.has(item.id)) return;
          clearSelection();
          activeLeftId = item.id;
          btn.classList.add('is-active');
        });
      });

      U.shuffle(payload.links).forEach(function makeRight(item) {
        const btn = U.el('button', {
          type: 'button',
          className: 'mfg-node-btn',
          dataset: { id: item.id }
        }, [
          U.el('span', { className: 'mfg-node-dot', 'aria-hidden': 'true' }),
          U.el('span', { text: item.right })
        ]);
        rightBtns.set(item.id, btn);
        rightCol.appendChild(btn);

        scope.addListener(btn, 'click', function onRightClick() {
          if (activeLeftId) attemptConnect(activeLeftId, item.id);
        });
      });

      scope.addListener(wrap, 'pointermove', function onDragMove(evt) {
        if (!dragging || !activeLeftId) return;
        const lb = leftBtns.get(activeLeftId);
        if (!lb) return;
        const a = getAnchor(lb, 'left');
        const wRect = wrap.getBoundingClientRect();
        draftPath.setAttribute('d', bezierPath(a.x, a.y, evt.clientX - wRect.left, evt.clientY - wRect.top));
      });

      scope.addListener(global, 'pointerup', function onDragUp(evt) {
        if (!dragging || !activeLeftId) return;
        dragging = false;
        draftPath.setAttribute('d', '');
        const hit = document.elementFromPoint(evt.clientX, evt.clientY);
        const rightBtn = hit && hit.closest ? hit.closest('.mfg-node-btn') : null;
        if (rightBtn && rightCol.contains(rightBtn) && rightBtn.dataset.id) {
          attemptConnect(activeLeftId, rightBtn.dataset.id);
        }
      });

      scope.addListener(global, 'resize', redrawWires);

      wrap.appendChild(svg);
      wrap.appendChild(leftCol);
      wrap.appendChild(rightCol);
      shell.stage.appendChild(wrap);
      redrawWires();
    }

    renderBoard();

    return {
      destroy: function destroy() {
        scope.destroy();
      }
    };
  }

  GAMES.register(GAME_ID, {
    title: 'Glowing Circuit Linker',
    tagline: 'Draw curved wires to connect matching concepts.',
    icon: '🔌',
    schema,
    validatePayload,
    getPromptSpec,
    bundledFallback,
    mount
  });
})(typeof window !== 'undefined' ? window : globalThis);
