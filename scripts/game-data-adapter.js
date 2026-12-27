(function initGameDataAdapter(global) {
  'use strict';

  const STORAGE_KEY = 'mindforge_game_pack_v1';
  const TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const LRU_CAP = 30;
  const MAX_BYTES = 4096;

  function makeCacheKey(topicTitle, gameId, difficulty, language) {
    return [
      String(gameId || '').trim().toLowerCase(),
      String(topicTitle || '').trim().toLowerCase(),
      String(difficulty || 'easy').trim().toLowerCase(),
      String(language || 'en').trim().toLowerCase()
    ].join('::');
  }

  function readStore() {
    if (typeof global.localStorage === 'undefined') return { entries: {} };
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) return { entries: {} };
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && parsed.entries && typeof parsed.entries === 'object') {
        return parsed;
      }
    } catch (_err) {}
    return { entries: {} };
  }

  function writeStore(store) {
    if (typeof global.localStorage === 'undefined') return;
    try {
      const keys = Object.keys(store.entries);
      if (keys.length > LRU_CAP) {
        keys.sort(function byAccess(a, b) {
          return (store.entries[a].lastAccess || 0) - (store.entries[b].lastAccess || 0);
        });
        const excess = keys.length - LRU_CAP;
        for (let i = 0; i < excess; i += 1) {
          delete store.entries[keys[i]];
        }
      }
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch (_err) {}
  }

  function getCachedPack(cacheKey, game) {
    const store = readStore();
    const entry = store.entries[cacheKey];
    if (!entry || !entry.pack) return null;
    const now = Date.now();
    if (now - (entry.ts || 0) > TTL_MS) {
      delete store.entries[cacheKey];
      writeStore(store);
      return null;
    }
    if (!game.validatePayload(entry.pack)) {
      delete store.entries[cacheKey];
      writeStore(store);
      return null;
    }
    entry.lastAccess = now;
    writeStore(store);
    return entry;
  }

  function setCachedPack(cacheKey, pack, providerLabel) {
    const store = readStore();
    const now = Date.now();
    store.entries[cacheKey] = {
      pack,
      providerLabel: typeof providerLabel === 'string' ? providerLabel : 'AI',
      ts: now,
      lastAccess: now
    };
    writeStore(store);
  }

  function extractJsonText(response) {
    if (!response) return null;
    // Unwrap MindForge GeminiService.callAI() result object: { text, providerLabel, ... }
    if (typeof response === 'object' && typeof response.text === 'string') {
      return response.text;
    }
    return response;
  }

  function parseCandidate(raw) {
    const candidate = extractJsonText(raw);
    if (!candidate) return null;
    if (typeof candidate === 'object') {
      const str = JSON.stringify(candidate);
      if (global.MindForgeGames.utils.byteLength(str) > MAX_BYTES) return null;
      return candidate;
    }
    if (typeof candidate !== 'string') return null;
    const trimmed = candidate.trim().replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
    if (global.MindForgeGames.utils.byteLength(trimmed) > MAX_BYTES) return null;
    try {
      return JSON.parse(trimmed);
    } catch (_err) {
      // Fallback: slice outermost JSON object if model added brief text around it
      const start = trimmed.indexOf('{');
      const end = trimmed.lastIndexOf('}');
      if (start >= 0 && end > start) {
        const sliced = trimmed.slice(start, end + 1);
        if (global.MindForgeGames.utils.byteLength(sliced) <= MAX_BYTES) {
          try { return JSON.parse(sliced); } catch (_err2) { return null; }
        }
      }
      return null;
    }
  }

  function buildPromptSpec(game, params) {
    const cleanParams = {
      topicTitle: String(params.topicTitle || 'Active Learning').slice(0, 80),
      templateId: String(params.templateId || game.id),
      difficulty: String(params.difficulty || 'easy').slice(0, 20),
      language: String(params.language || 'en').slice(0, 12)
    };
    const spec = game.getPromptSpec(cleanParams);
    const systemInstruction = [
      'You generate compact educational mini-game JSON payloads.',
      'Return ONLY valid JSON matching the requested schema.',
      'Keep total JSON under 3800 bytes and at most 6 items.',
      'Use plain text only: no HTML tags, no markdown, no links, no scripts.',
      'Use short, calm, clear wording suitable for all learners.',
      spec.systemInstruction || ''
    ].filter(Boolean).join(' ');

    return {
      systemInstruction,
      prompt: spec.prompt
    };
  }

  async function getPack(topicTitle, gameId, difficulty, language, options) {
    const games = global.MindForgeGames;
    if (!games) throw new Error('MindForgeGames registry is not loaded.');
    const game = games.get(gameId);
    if (!game) throw new Error('Unknown gameId: ' + gameId);

    const opts = options || {};
    const safeTopic = String(topicTitle || 'Active Learning').trim() || 'Active Learning';
    const safeDifficulty = String(difficulty || 'easy').trim() || 'easy';
    const safeLang = String(language || 'en').trim() || 'en';
    const cacheKey = makeCacheKey(safeTopic, gameId, safeDifficulty, safeLang);

    if (!opts.forceRegenerate) {
      const cached = getCachedPack(cacheKey, game);
      if (cached) {
        return {
          pack: games.utils.clone(cached.pack),
          source: 'cache',
          providerLabel: cached.providerLabel || 'Cache'
        };
      }
    }

    const gemini = global.GeminiService;
    if (gemini && typeof gemini.callAI === 'function') {
      try {
        const spec = buildPromptSpec(game, {
          topicTitle: safeTopic,
          templateId: gameId,
          difficulty: safeDifficulty,
          language: safeLang
        });
        // Match MindForge's real 4-argument GeminiService.callAI signature:
        // (promptText, base64Image, mimeType, options) -> { text, providerLabel, ... }
        const response = await gemini.callAI(spec.prompt, null, null, {
          json: true,
          systemInstruction: spec.systemInstruction,
          maxOutputTokens: 2048,
          temperature: 0.4
        });
        const providerLabel = (response && typeof response === 'object' && response.providerLabel)
          ? String(response.providerLabel)
          : 'AI';
        const parsed = parseCandidate(response);
        if (parsed && game.validatePayload(parsed)) {
          setCachedPack(cacheKey, parsed, providerLabel);
          return {
            pack: games.utils.clone(parsed),
            source: 'gemini',
            providerLabel
          };
        }
      } catch (_err) {
        // Fall back immediately to bundled pack
      }
    }

    const fallback = games.resolveFallback(gameId, safeTopic);
    return { pack: fallback, source: 'bundled', providerLabel: 'Offline pack' };
  }

  const adapter = {
    STORAGE_KEY,
    TTL_MS,
    LRU_CAP,
    getPack,
    buildPromptSpec,
    clearCache: function clearCache() {
      if (typeof global.localStorage !== 'undefined') {
        try { global.localStorage.removeItem(STORAGE_KEY); } catch (_err) {}
      }
    }
  };

  global.GameDataAdapter = adapter;
  global.MindForgeGameAdapter = adapter;
})(typeof window !== 'undefined' ? window : globalThis);
