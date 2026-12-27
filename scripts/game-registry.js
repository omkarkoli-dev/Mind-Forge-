(function initMindForgeGames(global) {
  'use strict';

  const MAX_PAYLOAD_BYTES = 4096;
  const UNSAFE_PATTERN = /<\s*script|javascript:|<\s*\/?\s*[a-z][^>]*>/i;

  const registry = new Map();

  function byteLength(str) {
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(str).length;
    }
    return str.length * 2;
  }

  function hasUnsafeText(value) {
    if (typeof value === 'string') {
      return UNSAFE_PATTERN.test(value);
    }
    if (Array.isArray(value)) {
      return value.some(hasUnsafeText);
    }
    if (value && typeof value === 'object') {
      return Object.values(value).some(hasUnsafeText);
    }
    return false;
  }

  function isNonEmptyString(v, maxLen) {
    return typeof v === 'string' && v.trim().length > 0 && (!maxLen || v.length <= maxLen);
  }

  function validateBase(payload, expectedGameId) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return false;
    }
    let serialized = '';
    try {
      serialized = JSON.stringify(payload);
    } catch (_err) {
      return false;
    }
    if (!serialized || byteLength(serialized) > MAX_PAYLOAD_BYTES) {
      return false;
    }
    if (hasUnsafeText(payload)) {
      return false;
    }
    if (payload.schemaVersion !== '1.0') return false;
    if (payload.gameId !== expectedGameId) return false;
    if (!isNonEmptyString(payload.topicTitle, 100)) return false;
    if (!isNonEmptyString(payload.title, 80)) return false;
    if (!isNonEmptyString(payload.difficulty, 24)) return false;
    if (!isNonEmptyString(payload.language, 16)) return false;
    return true;
  }

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs && typeof attrs === 'object') {
      for (const key of Object.keys(attrs)) {
        const val = attrs[key];
        if (val === undefined || val === null) continue;
        if (key === 'className') {
          node.className = String(val);
        } else if (key === 'text') {
          node.textContent = String(val);
        } else if (key === 'dataset' && typeof val === 'object') {
          for (const dKey of Object.keys(val)) {
            node.dataset[dKey] = String(val[dKey]);
          }
        } else if (key === 'style' && typeof val === 'object') {
          for (const sKey of Object.keys(val)) {
            node.style[sKey] = String(val[sKey]);
          }
        } else if (key === 'disabled' || key === 'tabIndex' || key === 'type' || key === 'value' || key === 'hidden') {
          node[key] = val;
        } else if (!key.toLowerCase().startsWith('on')) {
          node.setAttribute(key, String(val));
        }
      }
    }
    if (Array.isArray(children)) {
      for (const child of children) {
        if (child !== null && child !== undefined) {
          node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
        }
      }
    }
    return node;
  }

  function clearNode(node) {
    while (node && node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function drawRoundRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r || 0, w / 2, h / 2);
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, radius);
      return;
    }
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function prefersReducedMotion() {
    if (typeof global.matchMedia !== 'function') return false;
    return global.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function getThemeTokens(root) {
    const fallbacks = {
      bg: '#FAF6EA',
      surface: '#F3EEE0',
      surface2: '#E9E3D2',
      raised: '#F6F1E3',
      ink: '#232A3C',
      inkMuted: '#4B5568',
      line: '#D7D2C3',
      lineStrong: '#B8B2A2',
      brand: '#2B6CB0',
      brandInk: '#FAF6EA',
      brandSoft: '#DDEAF7',
      marker: '#E6B84C',
      markerInk: '#1C2A39',
      ok: '#2E7D5B',
      okSoft: '#DDF2E6',
      warn: '#B7791F',
      warnSoft: '#F9ECD2',
      bad: '#B84A4A',
      badSoft: '#F8DFDF',
      violet: '#6B5CA5',
      violetSoft: '#EAE6F7'
    };
    if (typeof global.getComputedStyle !== 'function') return fallbacks;
    const target = root || document.documentElement;
    const cs = global.getComputedStyle(target);
    const read = function readVar(varName, fb) {
      const val = cs.getPropertyValue(varName).trim();
      return val || fb;
    };
    return {
      bg: read('--bg', fallbacks.bg),
      surface: read('--surface', fallbacks.surface),
      surface2: read('--surface-2', fallbacks.surface2),
      raised: read('--raised', fallbacks.raised),
      ink: read('--ink', fallbacks.ink),
      inkMuted: read('--ink-muted', fallbacks.inkMuted),
      line: read('--line', fallbacks.line),
      lineStrong: read('--line-strong', fallbacks.lineStrong),
      brand: read('--brand', fallbacks.brand),
      brandInk: read('--brand-ink', fallbacks.brandInk),
      brandSoft: read('--brand-soft', fallbacks.brandSoft),
      marker: read('--marker', fallbacks.marker),
      markerInk: read('--marker-ink', fallbacks.markerInk),
      ok: read('--ok', fallbacks.ok),
      okSoft: read('--ok-soft', fallbacks.okSoft),
      warn: read('--warn', fallbacks.warn),
      warnSoft: read('--warn-soft', fallbacks.warnSoft),
      bad: read('--bad', fallbacks.bad),
      badSoft: read('--bad-soft', fallbacks.badSoft),
      violet: read('--violet', fallbacks.violet),
      violetSoft: read('--violet-soft', fallbacks.violetSoft)
    };
  }

  function createAudio() {
    let ctx = null;
    let muted = false;
    let closed = false;

    function ensureContext() {
      if (muted || closed) return null;
      const AudioCtor = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtor) return null;
      if (!ctx) {
        try {
          ctx = new AudioCtor();
        } catch (_err) {
          return null;
        }
      }
      if (ctx.state === 'suspended') {
        ctx.resume().catch(function noop() {});
      }
      return ctx;
    }

    function playTone(freq, duration, type, gainPeak, delay) {
      const ac = ensureContext();
      if (!ac) return;
      const now = ac.currentTime + (delay || 0);
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(gainPeak || 0.06, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + (duration || 0.16));
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + (duration || 0.16) + 0.02);
    }

    return {
      isMuted: function isMuted() { return muted; },
      toggleMute: function toggleMute() {
        muted = !muted;
        return muted;
      },
      playSuccess: function playSuccess() {
        playTone(523.25, 0.14, 'sine', 0.055, 0);
        playTone(659.25, 0.18, 'sine', 0.055, 0.08);
      },
      playSoftNudge: function playSoftNudge() {
        playTone(260, 0.14, 'triangle', 0.04, 0);
      },
      playPop: function playPop() {
        playTone(420, 0.08, 'sine', 0.04, 0);
      },
      playFanfare: function playFanfare() {
        playTone(523.25, 0.14, 'sine', 0.05, 0);
        playTone(659.25, 0.14, 'sine', 0.05, 0.1);
        playTone(783.99, 0.24, 'sine', 0.055, 0.2);
      },
      destroy: function destroy() {
        closed = true;
        if (ctx && typeof ctx.close === 'function') {
          ctx.close().catch(function noop() {});
        }
        ctx = null;
      }
    };
  }

  function createScope() {
    const rafIds = new Set();
    const timeouts = new Set();
    const intervals = new Set();
    const listeners = [];
    const cleanups = [];
    const audio = createAudio();
    let destroyed = false;

    return {
      audio,
      isDestroyed: function isDestroyed() { return destroyed; },
      addListener: function addListener(target, type, handler, opts) {
        if (!target || destroyed) return;
        target.addEventListener(type, handler, opts);
        listeners.push({ target, type, handler, opts });
      },
      setTimeout: function scheduleTimeout(fn, ms) {
        if (destroyed) return null;
        const id = global.setTimeout(function wrapped() {
          timeouts.delete(id);
          if (!destroyed) fn();
        }, ms);
        timeouts.add(id);
        return id;
      },
      setInterval: function scheduleInterval(fn, ms) {
        if (destroyed) return null;
        const id = global.setInterval(function wrapped() {
          if (!destroyed) fn();
        }, ms);
        intervals.add(id);
        return id;
      },
      raf: function scheduleRaf(fn) {
        if (destroyed || typeof global.requestAnimationFrame !== 'function') return null;
        const id = global.requestAnimationFrame(function wrapped(ts) {
          rafIds.delete(id);
          if (!destroyed) fn(ts);
        });
        rafIds.add(id);
        return id;
      },
      onDestroy: function onDestroy(fn) {
        if (typeof fn === 'function') cleanups.push(fn);
      },
      destroy: function destroy() {
        if (destroyed) return;
        destroyed = true;
        rafIds.forEach(function cancel(id) {
          if (typeof global.cancelAnimationFrame === 'function') {
            global.cancelAnimationFrame(id);
          }
        });
        rafIds.clear();
        timeouts.forEach(function clearT(id) { global.clearTimeout(id); });
        timeouts.clear();
        intervals.forEach(function clearI(id) { global.clearInterval(id); });
        intervals.clear();
        for (let i = listeners.length - 1; i >= 0; i -= 1) {
          const item = listeners[i];
          item.target.removeEventListener(item.type, item.handler, item.opts);
        }
        listeners.length = 0;
        for (let i = cleanups.length - 1; i >= 0; i -= 1) {
          try { cleanups[i](); } catch (_err) {}
        }
        cleanups.length = 0;
        audio.destroy();
      }
    };
  }

  function triggerWobble(node, scope) {
    if (!node || prefersReducedMotion()) return;
    node.classList.remove('mfg-wobble');
    void node.offsetWidth;
    node.classList.add('mfg-wobble');
    scope.setTimeout(function clearWobble() {
      node.classList.remove('mfg-wobble');
    }, 280);
  }

  function renderShell(container, opts) {
    const scope = opts.scope;
    clearNode(container);

    const progressBadge = el('span', { className: 'mfg-badge', text: opts.initialProgress || 'Ready' });
    const muteBtn = el('button', {
      type: 'button',
      className: 'mfg-btn',
      text: 'Sound: On',
      'aria-pressed': 'false'
    });
    const exitBtn = el('button', {
      type: 'button',
      className: 'mfg-btn',
      text: 'Return to learning'
    });

    scope.addListener(muteBtn, 'click', function onMute() {
      const nowMuted = scope.audio.toggleMute();
      muteBtn.textContent = nowMuted ? 'Sound: Off' : 'Sound: On';
      muteBtn.setAttribute('aria-pressed', nowMuted ? 'true' : 'false');
    });

    scope.addListener(exitBtn, 'click', function onExitClick() {
      if (typeof opts.onExit === 'function') opts.onExit();
    });

    const header = el('div', { className: 'mfg-header' }, [
      el('div', { className: 'mfg-title-group' }, [
        el('h2', { className: 'mfg-title', text: opts.title }),
        el('span', { className: 'mfg-topic-pill', text: opts.topicTitle })
      ]),
      el('div', { className: 'mfg-controls' }, [progressBadge, muteBtn, exitBtn])
    ]);

    const instruction = el('div', { className: 'mfg-instruction', text: opts.instruction });
    const stage = el('div', { className: 'mfg-stage' });
    const feedback = el('div', {
      className: 'mfg-feedback',
      role: 'status',
      'aria-live': 'polite',
      text: opts.initialFeedback || 'Take your time. Wrong picks give a calm hint.'
    });

    const root = el('section', {
      className: 'mfg-root',
      'aria-label': opts.title
    }, [header, instruction, stage, feedback]);

    container.appendChild(root);

    function setProgress(text) {
      progressBadge.textContent = text;
    }

    function showFeedback(text, tone) {
      feedback.textContent = text;
      feedback.dataset.tone = tone || 'info';
    }

    function showSummary(summaryOpts) {
      scope.audio.playFanfare();
      clearNode(stage);

      const summaryCanvas = el('canvas', { className: 'mfg-summary-canvas', 'aria-hidden': 'true' });
      const listItems = (summaryOpts.takeaways || []).slice(0, 6).map(function makeItem(t) {
        return el('li', { text: t });
      });

      const replayBtn = el('button', {
        type: 'button',
        className: 'mfg-btn',
        text: 'Play again'
      });
      const returnBtn = el('button', {
        type: 'button',
        className: 'mfg-btn mfg-btn-primary',
        text: 'Return to learning'
      });

      scope.addListener(replayBtn, 'click', function onReplay() {
        if (typeof summaryOpts.onReplay === 'function') summaryOpts.onReplay();
      });
      scope.addListener(returnBtn, 'click', function onDoneExit() {
        if (typeof opts.onExit === 'function') opts.onExit();
      });

      const body = el('div', { className: 'mfg-summary-body' }, [
        el('h3', { className: 'mfg-summary-title', text: 'Round complete!' }),
        el('div', { className: 'mfg-stat-row' }, [
          el('span', { className: 'mfg-badge', text: 'Score: ' + summaryOpts.score + ' / ' + summaryOpts.total }),
          el('span', { className: 'mfg-badge', text: 'Time: ' + summaryOpts.elapsedSec + 's' })
        ]),
        el('div', { text: 'Key takeaways:' }),
        el('ul', { className: 'mfg-takeaway-list' }, listItems),
        el('div', { className: 'mfg-summary-actions' }, [returnBtn, replayBtn])
      ]);

      const box = el('div', { className: 'mfg-summary' }, [summaryCanvas, body]);
      stage.appendChild(box);
      showFeedback('Nice work! Review your takeaways or return to learning.', 'ok');

      if (!prefersReducedMotion() && typeof summaryCanvas.getContext === 'function') {
        const tokens = getThemeTokens(root);
        const palette = [tokens.brand, tokens.ok, tokens.marker, tokens.violet];
        const rect = box.getBoundingClientRect();
        const w = Math.max(300, Math.floor(rect.width || 480));
        const h = Math.max(200, Math.floor(rect.height || 260));
        summaryCanvas.width = w;
        summaryCanvas.height = h;
        const ctx = summaryCanvas.getContext('2d');
        const particles = [];
        for (let i = 0; i < 36; i += 1) {
          particles.push({
            x: Math.random() * w,
            y: -10 - Math.random() * 60,
            vx: (Math.random() - 0.5) * 1.4,
            vy: 1.2 + Math.random() * 1.6,
            size: 5 + Math.random() * 5,
            color: palette[i % palette.length],
            alpha: 0.85
          });
        }
        let frames = 0;
        const tick = function tick() {
          if (scope.isDestroyed() || frames > 150) return;
          frames += 1;
          ctx.clearRect(0, 0, w, h);
          for (let i = 0; i < particles.length; i += 1) {
            const p = particles[i];
            p.x += p.vx;
            p.y += p.vy;
            p.alpha = Math.max(0, 0.85 - frames / 160);
            ctx.globalAlpha = p.alpha;
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size * 0.5, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
          scope.raf(tick);
        };
        scope.raf(tick);
      }

      if (typeof opts.onComplete === 'function') {
        opts.onComplete({
          score: summaryOpts.score,
          total: summaryOpts.total,
          elapsedSec: summaryOpts.elapsedSec,
          takeaways: summaryOpts.takeaways || []
        });
      }
    }

    return { root, stage, feedback, setProgress, showFeedback, showSummary };
  }

  function shuffle(items) {
    const arr = items.slice();
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function resolveFallback(id, topicTitle) {
    const game = registry.get(id);
    if (!game || !game.bundledFallback) return null;
    const fb = game.bundledFallback;
    if (fb.schemaVersion === '1.0') return clone(fb);
    const key = String(topicTitle || '').toLowerCase();
    if (key.includes('photo') && fb.photosynthesis) return clone(fb.photosynthesis);
    if ((key.includes('grav') || key.includes('orbit')) && fb['gravity-orbits']) {
      return clone(fb['gravity-orbits']);
    }
    if ((key.includes('active') || key.includes('learn') || key.includes('study')) && fb['active-learning']) {
      return clone(fb['active-learning']);
    }
    const firstKey = Object.keys(fb)[0];
    return firstKey ? clone(fb[firstKey]) : null;
  }

  function register(id, definition) {
    if (!isNonEmptyString(id, 60)) {
      throw new Error('MindForgeGames.register requires a valid string id.');
    }
    if (!definition || typeof definition.mount !== 'function' || typeof definition.validatePayload !== 'function') {
      throw new Error('MindForgeGames.register requires mount() and validatePayload().');
    }
    registry.set(id, Object.assign({ id }, definition));
  }

  function get(id) {
    return registry.get(id) || null;
  }

  function list() {
    return Array.from(registry.values()).map(function toMeta(g) {
      return {
        id: g.id,
        title: g.title,
        tagline: g.tagline,
        icon: g.icon,
        schema: g.schema
      };
    });
  }

  function mount(id, container, payload, callbacks) {
    const game = registry.get(id);
    if (!game) {
      throw new Error('Unknown MindForge game: ' + id);
    }
    if (!container) {
      throw new Error('Mount container is required.');
    }
    const safeCallbacks = callbacks || {};
    let activePayload = payload;
    if (!game.validatePayload(activePayload)) {
      activePayload = resolveFallback(id, payload && payload.topicTitle);
    }
    const handle = game.mount(container, clone(activePayload), {
      onComplete: safeCallbacks.onComplete || function noop() {},
      onExit: safeCallbacks.onExit || function noop() {},
      onProgress: safeCallbacks.onProgress || function noop() {}
    });
    return {
      destroy: function destroy() {
        if (handle && typeof handle.destroy === 'function') {
          handle.destroy();
        }
        clearNode(container);
      }
    };
  }

  global.MindForgeGames = {
    register,
    get,
    list,
    mount,
    resolveFallback,
    utils: {
      MAX_PAYLOAD_BYTES,
      byteLength,
      hasUnsafeText,
      isNonEmptyString,
      validateBase,
      el,
      clearNode,
      drawRoundRect,
      prefersReducedMotion,
      getThemeTokens,
      createScope,
      triggerWobble,
      renderShell,
      shuffle,
      clone
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
