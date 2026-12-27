/**
 * MINDFORGE V3 - Reusable Educational Game Content Service (Phase 5)
 *
 * Responsibilities:
 * - Defines a strict, versioned JSON schema (v1.0) for 3 reusable game templates:
 *     1. 'multiple-choice'
 *     2. 'concept-match'
 *     3. 'fill-blanks'
 * - Looks up cached content first (localStorage, versioned key, 7-day TTL, LRU cap).
 * - Requests structured educational JSON from the existing GeminiService.callAI()
 *   only when needed, sending ONLY topic/template/difficulty/language.
 * - NEVER sends camera data, facial landmarks, attention state, focus mode, or student identity.
 * - Rejects malformed, oversized, or unsafe model output and falls back cleanly
 *   to bundled offline educational packs.
 *
 * Works in both browser (window.FocusGameService) and Node.js (module.exports).
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.FocusGameService = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const SCHEMA_VERSION = '1.0';
  const CACHE_STORAGE_KEY = 'mindforge_focus_game_cache_v1';
  const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
  const MAX_CACHE_ENTRIES = 25;

  const TEMPLATE_IDS = Object.freeze(['multiple-choice', 'concept-match', 'fill-blanks']);
  const DIFFICULTIES = Object.freeze(['easy', 'medium', 'hard']);
  const UNSAFE_PATTERN = /<\s*script|javascript:|onerror\s*=|onload\s*=|<\s*iframe|<\s*object/i;

  /* ------------------------------------------------------------------------ */
  /* Bundled Offline Fallback Content (all 3 templates)                       */
  /* ------------------------------------------------------------------------ */

  const BUNDLED_FALLBACKS = {
    'multiple-choice': {
      photosynthesis: {
        schemaVersion: SCHEMA_VERSION,
        templateId: 'multiple-choice',
        topicId: 'photosynthesis',
        topicTitle: 'Photosynthesis',
        language: 'en',
        difficulty: 'easy',
        title: 'The Leaf Factory Check',
        instructions: 'Choose the best answer. Take your time—no timer, no penalty.',
        items: [
          {
            id: 'mc1',
            prompt: 'What do green leaves mainly capture from sunlight during photosynthesis?',
            choices: [
              { id: 'a', text: 'Light energy to make plant food (glucose)' },
              { id: 'b', text: 'Soil minerals from the air' },
              { id: 'c', text: 'Raindrops to freeze into ice' }
            ],
            correctChoiceId: 'a',
            hint: 'Think of chlorophyll as a tiny solar panel inside the leaf.',
            explanation: 'Chlorophyll absorbs sunlight energy to combine water and carbon dioxide into glucose.'
          },
          {
            id: 'mc2',
            prompt: 'Which gas leaves the plant through tiny leaf pores called stomata?',
            choices: [
              { id: 'a', text: 'Oxygen' },
              { id: 'b', text: 'Nitrogen gas' },
              { id: 'c', text: 'Argon' }
            ],
            correctChoiceId: 'a',
            hint: 'It is the fresh gas we breathe in.',
            explanation: 'Oxygen is released as a byproduct of photosynthesis.'
          },
          {
            id: 'mc3',
            prompt: 'Where inside a plant cell does photosynthesis happen?',
            choices: [
              { id: 'a', text: 'Chloroplasts' },
              { id: 'b', text: 'Root hairs' },
              { id: 'c', text: 'Woody bark' }
            ],
            correctChoiceId: 'a',
            hint: 'Their name starts with "chloro", like chlorophyll.',
            explanation: 'Chloroplasts contain chlorophyll and carry out photosynthesis.'
          }
        ]
      },
      general: {
        schemaVersion: SCHEMA_VERSION,
        templateId: 'multiple-choice',
        topicId: 'active-learning',
        topicTitle: 'Active Learning Reset',
        language: 'en',
        difficulty: 'easy',
        title: 'Quick Brain Reset',
        instructions: 'Pick the best answer. No timer, no penalty.',
        items: [
          {
            id: 'gmc1',
            prompt: 'What helps most when a long page of text starts feeling crowded?',
            choices: [
              { id: 'a', text: 'Breaking it into chunks or using read-aloud highlighting' },
              { id: 'b', text: 'Reading faster without pausing' },
              { id: 'c', text: 'Skipping all breaks' }
            ],
            correctChoiceId: 'a',
            hint: 'MindForge has spacing, ruler, and read-aloud controls built in.',
            explanation: 'Wider spacing, chunking, and audio support reduce visual load while reading.'
          },
          {
            id: 'gmc2',
            prompt: 'Why is explaining an idea in your own words so effective?',
            choices: [
              { id: 'a', text: 'It shows what you truly understand and what needs a quick look' },
              { id: 'b', text: 'It only tests spelling speed' },
              { id: 'c', text: 'It replaces understanding with copying' }
            ],
            correctChoiceId: 'a',
            hint: 'Think about how Oral Viva checks ideas rather than spelling.',
            explanation: 'Putting concepts into your own words strengthens recall and understanding.'
          }
        ]
      }
    },
    'concept-match': {
      photosynthesis: {
        schemaVersion: SCHEMA_VERSION,
        templateId: 'concept-match',
        topicId: 'photosynthesis',
        topicTitle: 'Photosynthesis',
        language: 'en',
        difficulty: 'easy',
        title: 'Match the Leaf Parts',
        instructions: 'Select a term on the left, then tap its matching meaning on the right.',
        items: [
          { id: 'cm1', term: 'Chlorophyll', match: 'Green pigment that absorbs sunlight', explanation: 'Chlorophyll gives leaves their green colour and captures light energy.' },
          { id: 'cm2', term: 'Stomata', match: 'Tiny pores on leaves for gas exchange', explanation: 'Carbon dioxide enters and oxygen exits through stomata.' },
          { id: 'cm3', term: 'Glucose', match: 'Sugar food made by the plant', explanation: 'Plants use glucose for energy and growth.' }
        ]
      },
      general: {
        schemaVersion: SCHEMA_VERSION,
        templateId: 'concept-match',
        topicId: 'active-learning',
        topicTitle: 'Study Toolkit Match',
        language: 'en',
        difficulty: 'easy',
        title: 'Match the Learning Tool',
        instructions: 'Select a tool on the left, then tap how it helps on the right.',
        items: [
          { id: 'gcm1', term: 'Reading ruler', match: 'Highlights one line at a time so eyes stay anchored', explanation: 'A reading band reduces line skipping.' },
          { id: 'gcm2', term: 'Oral viva', match: 'Explaining a concept out loud using your own analogies', explanation: 'Speaking lets you show understanding without spelling stress.' },
          { id: 'gcm3', term: 'Brain break', match: 'Two minutes of calm breathing to recharge focus', explanation: 'Short rests help working memory reset.' }
        ]
      }
    },
    'fill-blanks': {
      photosynthesis: {
        schemaVersion: SCHEMA_VERSION,
        templateId: 'fill-blanks',
        topicId: 'photosynthesis',
        topicTitle: 'Photosynthesis',
        language: 'en',
        difficulty: 'easy',
        title: 'Complete the Leaf Story',
        instructions: 'Tap the word that best fills the blank.',
        items: [
          {
            id: 'fb1',
            sentence: 'Plants use energy from ___ to turn water and carbon dioxide into food.',
            options: ['sunlight', 'gravel', 'plastic'],
            answer: 'sunlight',
            hint: 'It shines down during the day.',
            explanation: 'Sunlight drives the chemical reactions of photosynthesis.'
          },
          {
            id: 'fb2',
            sentence: 'During photosynthesis, plants release ___ into the air.',
            options: ['oxygen', 'chalk', 'sand'],
            answer: 'oxygen',
            hint: 'Humans need this gas to breathe.',
            explanation: 'Plants produce oxygen as they make glucose.'
          }
        ]
      },
      general: {
        schemaVersion: SCHEMA_VERSION,
        templateId: 'fill-blanks',
        topicId: 'active-learning',
        topicTitle: 'Active Learning Reset',
        language: 'en',
        difficulty: 'easy',
        title: 'Fill the Study Idea',
        instructions: 'Tap the word that best completes each sentence.',
        items: [
          {
            id: 'gfb1',
            sentence: 'Taking a short ___ helps your brain rest and return fresher.',
            options: ['break', 'penalty', 'rush'],
            answer: 'break',
            hint: 'MindForge offers a 2-minute breathing reset.',
            explanation: 'Brief pauses prevent mental fatigue during long study sessions.'
          },
          {
            id: 'gfb2',
            sentence: 'Listening to text read ___ can make tricky words easier to follow.',
            options: ['aloud', 'silently', 'backwards'],
            answer: 'aloud',
            hint: 'Press Play in the Read tab to hear highlighted words.',
            explanation: 'Combining audio with word highlighting supports comprehension.'
          }
        ]
      }
    }
  };

  /* ------------------------------------------------------------------------ */
  /* Helpers & Strict Schema Validation                                       */
  /* ------------------------------------------------------------------------ */

  function normalizeTopicId(topicTitle) {
    return String(topicTitle || 'general')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'general';
  }

  function isSafeText(val, maxLen) {
    if (typeof val !== 'string') return false;
    const trimmed = val.trim();
    if (!trimmed || trimmed.length > maxLen) return false;
    if (UNSAFE_PATTERN.test(trimmed)) return false;
    return true;
  }

  function makeCacheKey(params) {
    const p = params || {};
    const topicId = normalizeTopicId(p.topicTitle || p.topicId);
    const templateId = TEMPLATE_IDS.includes(p.templateId) ? p.templateId : 'multiple-choice';
    const difficulty = DIFFICULTIES.includes(p.difficulty) ? p.difficulty : 'easy';
    const language = String(p.language || 'en').toLowerCase().replace(/[^a-z-]/g, '').slice(0, 12) || 'en';
    // Strictly content-only cache key (zero student identity, camera, or focus fields)
    return `${SCHEMA_VERSION}|${templateId}|${topicId}|${difficulty}|${language}`;
  }

  function validateGamePayload(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { valid: false, error: 'Payload must be an object' };
    }
    if (String(payload.schemaVersion || '') !== SCHEMA_VERSION) {
      return { valid: false, error: 'Unsupported schemaVersion' };
    }
    if (!TEMPLATE_IDS.includes(payload.templateId)) {
      return { valid: false, error: 'Invalid templateId' };
    }
    if (!DIFFICULTIES.includes(payload.difficulty)) {
      return { valid: false, error: 'Invalid difficulty' };
    }
    if (!isSafeText(payload.title, 120) || !isSafeText(payload.instructions, 240) || !isSafeText(payload.topicTitle, 140)) {
      return { valid: false, error: 'Invalid or unsafe header text' };
    }
    if (!Array.isArray(payload.items) || payload.items.length < 2 || payload.items.length > 5) {
      return { valid: false, error: 'Items must contain 2 to 5 entries' };
    }

    const template = payload.templateId;
    for (let i = 0; i < payload.items.length; i++) {
      const item = payload.items[i];
      if (!item || typeof item !== 'object' || !isSafeText(item.id, 40)) {
        return { valid: false, error: `Invalid item at index ${i}` };
      }

      if (template === 'multiple-choice') {
        if (!isSafeText(item.prompt, 320) || !isSafeText(item.explanation, 360)) {
          return { valid: false, error: `Invalid prompt/explanation at index ${i}` };
        }
        if (item.hint !== undefined && item.hint !== '' && !isSafeText(item.hint, 220)) {
          return { valid: false, error: `Invalid hint at index ${i}` };
        }
        if (!Array.isArray(item.choices) || item.choices.length < 2 || item.choices.length > 4) {
          return { valid: false, error: `Invalid choices array at index ${i}` };
        }
        const ids = new Set();
        for (const ch of item.choices) {
          if (!ch || !isSafeText(ch.id, 20) || !isSafeText(ch.text, 200)) {
            return { valid: false, error: `Invalid choice in item ${i}` };
          }
          ids.add(ch.id);
        }
        if (!ids.has(item.correctChoiceId)) {
          return { valid: false, error: `correctChoiceId does not match any choice in item ${i}` };
        }
      } else if (template === 'concept-match') {
        if (!isSafeText(item.term, 100) || !isSafeText(item.match, 220) || !isSafeText(item.explanation, 320)) {
          return { valid: false, error: `Invalid match item at index ${i}` };
        }
      } else if (template === 'fill-blanks') {
        if (!isSafeText(item.sentence, 320) || !item.sentence.includes('___') || !isSafeText(item.answer, 80) || !isSafeText(item.explanation, 320)) {
          return { valid: false, error: `Invalid fill-blanks item at index ${i}` };
        }
        if (!Array.isArray(item.options) || item.options.length < 2 || item.options.length > 4) {
          return { valid: false, error: `Invalid options at index ${i}` };
        }
        if (!item.options.every((opt) => isSafeText(opt, 80)) || !item.options.includes(item.answer)) {
          return { valid: false, error: `Answer not found in options at index ${i}` };
        }
      }
    }

    return { valid: true, data: payload };
  }

  function getBundledFallback(topicTitle, templateId) {
    const tpl = TEMPLATE_IDS.includes(templateId) ? templateId : 'multiple-choice';
    const lower = String(topicTitle || '').toLowerCase();
    const bucket = BUNDLED_FALLBACKS[tpl];
    if (lower.includes('photo') || lower.includes('leaf') || lower.includes('plant')) {
      return JSON.parse(JSON.stringify(bucket.photosynthesis));
    }
    return JSON.parse(JSON.stringify(bucket.general));
  }

  /* ------------------------------------------------------------------------ */
  /* Cache Store (localStorage or injectable storage for testing)             */
  /* ------------------------------------------------------------------------ */

  function createCacheStore(storageImpl) {
    const store = storageImpl || (typeof localStorage !== 'undefined' ? localStorage : null);

    function readAll() {
      if (!store) return {};
      try {
        const raw = store.getItem(CACHE_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
      } catch (e) {
        return {};
      }
    }

    function writeAll(map) {
      if (!store) return;
      try {
        store.setItem(CACHE_STORAGE_KEY, JSON.stringify(map));
      } catch (e) { /* storage quota or private mode */ }
    }

    function get(key, now) {
      const t = Number.isFinite(now) ? now : Date.now();
      const map = readAll();
      const entry = map[key];
      if (!entry || typeof entry !== 'object') return null;
      if (!entry.expiresAt || t > entry.expiresAt) {
        delete map[key];
        writeAll(map);
        return null;
      }
      const check = validateGamePayload(entry.payload);
      if (!check.valid) {
        delete map[key];
        writeAll(map);
        return null;
      }
      entry.lastAccessedAt = t;
      writeAll(map);
      return entry.payload;
    }

    function set(key, payload, now) {
      const check = validateGamePayload(payload);
      if (!check.valid) return false;
      const t = Number.isFinite(now) ? now : Date.now();
      const map = readAll();
      map[key] = {
        payload,
        savedAt: t,
        lastAccessedAt: t,
        expiresAt: t + CACHE_TTL_MS
      };
      // Enforce LRU cap
      const keys = Object.keys(map);
      if (keys.length > MAX_CACHE_ENTRIES) {
        keys.sort((a, b) => (map[a].lastAccessedAt || 0) - (map[b].lastAccessedAt || 0));
        while (keys.length > MAX_CACHE_ENTRIES) {
          const oldest = keys.shift();
          delete map[oldest];
        }
      }
      writeAll(map);
      return true;
    }

    function clear() {
      if (store) {
        try { store.removeItem(CACHE_STORAGE_KEY); } catch (e) { /* ignore */ }
      }
    }

    return { get, set, clear };
  }

  /* ------------------------------------------------------------------------ */
  /* Privacy-Safe Gemini Prompt Builder                                       */
  /* ------------------------------------------------------------------------ */

  function buildGamePrompt(params) {
    const topicTitle = String((params && params.topicTitle) || 'General Science').trim().slice(0, 140);
    const templateId = TEMPLATE_IDS.includes(params && params.templateId) ? params.templateId : 'multiple-choice';
    const difficulty = DIFFICULTIES.includes(params && params.difficulty) ? params.difficulty : 'easy';
    const language = String((params && params.language) || 'en').trim().slice(0, 12);

    const systemInstruction =
      'You are an educational content writer for a dyslexia-friendly study app. ' +
      'Return ONLY valid JSON matching the requested schema. ' +
      'Never include HTML, JavaScript, markdown code fences, or executable code. ' +
      'Keep sentences short, calm, and encouraging.';

    let schemaShape = '';
    if (templateId === 'multiple-choice') {
      schemaShape =
        '{"schemaVersion":"1.0","templateId":"multiple-choice","topicId":"slug","topicTitle":"Topic","language":"en","difficulty":"easy","title":"Short Title","instructions":"Choose the best answer.","items":[{"id":"q1","prompt":"Short question?","choices":[{"id":"a","text":"Option A"},{"id":"b","text":"Option B"},{"id":"c","text":"Option C"}],"correctChoiceId":"a","hint":"Gentle hint.","explanation":"Clear 1-sentence explanation."}]}';
    } else if (templateId === 'concept-match') {
      schemaShape =
        '{"schemaVersion":"1.0","templateId":"concept-match","topicId":"slug","topicTitle":"Topic","language":"en","difficulty":"easy","title":"Short Title","instructions":"Match each term to its meaning.","items":[{"id":"m1","term":"Term","match":"Short plain-English meaning","explanation":"Clear 1-sentence explanation."}]}';
    } else {
      schemaShape =
        '{"schemaVersion":"1.0","templateId":"fill-blanks","topicId":"slug","topicTitle":"Topic","language":"en","difficulty":"easy","title":"Short Title","instructions":"Tap the word that fills the blank.","items":[{"id":"f1","sentence":"A short sentence with ___ in the blank.","options":["word1","word2","word3"],"answer":"word1","hint":"Gentle hint.","explanation":"Clear 1-sentence explanation."}]}';
    }

    const prompt =
      `Create a calm, 3-item educational mini-game payload in JSON.\n` +
      `Topic: ${topicTitle}\n` +
      `Template: ${templateId}\n` +
      `Difficulty: ${difficulty}\n` +
      `Language: ${language}\n` +
      `Required JSON shape:\n${schemaShape}`;

    return { systemInstruction, prompt };
  }

  function extractJsonObject(rawText) {
    if (typeof rawText !== 'string') return null;
    const trimmed = rawText.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    try {
      return JSON.parse(trimmed);
    } catch (e) {
      const first = trimmed.indexOf('{');
      const last = trimmed.lastIndexOf('}');
      if (first >= 0 && last > first) {
        try { return JSON.parse(trimmed.slice(first, last + 1)); } catch (e2) { return null; }
      }
      return null;
    }
  }

  /* ------------------------------------------------------------------------ */
  /* Main Content Service Factory                                             */
  /* ------------------------------------------------------------------------ */

  function createGameContentService(deps) {
    const d = deps || {};
    const cache = createCacheStore(d.storage);

    async function getGameContent(request, now) {
      const req = request || {};
      const templateId = TEMPLATE_IDS.includes(req.templateId) ? req.templateId : 'multiple-choice';
      const difficulty = DIFFICULTIES.includes(req.difficulty) ? req.difficulty : 'easy';
      const language = String(req.language || 'en');
      const topicTitle = String(req.topicTitle || 'Active Learning').trim() || 'Active Learning';
      const forceRegenerate = Boolean(req.forceRegenerate);

      const cacheKey = makeCacheKey({ topicTitle, templateId, difficulty, language });

      // 1. Check valid cached content first
      if (!forceRegenerate) {
        const cached = cache.get(cacheKey, now);
        if (cached) {
          return { source: 'cache', cacheKey, payload: cached };
        }
      }

      // 2. Try existing GeminiService (or injected aiCaller) if permitted
      const aiCaller = d.aiCaller || (typeof window !== 'undefined' && window.GeminiService && typeof window.GeminiService.callAI === 'function'
        ? (promptText, opts) => window.GeminiService.callAI(promptText, null, null, opts)
        : null);

      const allowAI = !(typeof window !== 'undefined' && window.MINDFORGE_FEATURES && window.MINDFORGE_FEATURES.gameGeminiGenerationEnabled === false);

      if (aiCaller && allowAI) {
        try {
          const { systemInstruction, prompt } = buildGamePrompt({ topicTitle, templateId, difficulty, language });
          const response = await aiCaller(prompt, {
            json: true,
            temperature: 0.4,
            maxOutputTokens: 2048,
            systemInstruction
          });
          const rawText = typeof response === 'string' ? response : (response && response.text);
          const parsed = extractJsonObject(rawText);
          const validated = validateGamePayload(parsed);
          if (validated.valid) {
            cache.set(cacheKey, validated.data, now);
            return {
              source: 'ai',
              providerLabel: (response && response.providerLabel) || 'AI',
              cacheKey,
              payload: validated.data
            };
          }
        } catch (err) {
          // Non-sensitive technical fallback only; never log user/focus details
        }
      }

      // 3. Built-in offline fallback content
      const fallback = getBundledFallback(topicTitle, templateId);
      return { source: 'fallback', cacheKey, payload: fallback };
    }

    return {
      getGameContent,
      clearCache: () => cache.clear()
    };
  }

  const defaultService = createGameContentService();

  return {
    SCHEMA_VERSION,
    CACHE_STORAGE_KEY,
    CACHE_TTL_MS,
    TEMPLATE_IDS,
    DIFFICULTIES,
    normalizeTopicId,
    makeCacheKey,
    validateGamePayload,
    buildGamePrompt,
    extractJsonObject,
    getBundledFallback,
    createCacheStore,
    createGameContentService,
    getGameContent: (req) => defaultService.getGameContent(req),
    clearCache: () => defaultService.clearCache()
  };
});
