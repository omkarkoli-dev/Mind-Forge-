/**
 * MINDFORGE - server-side AI provider chain
 *
 * One request goes in, the first provider that answers wins:
 *
 *     Gemini (3 models)  ->  Groq (optional)  ->  Grok (xAI)  ->  NVIDIA Nemotron
 *
 * All keys are read from environment variables on the server. They never reach the browser, never appear in
 * URLs, and are redacted from every error message that leaves this module.
 *
 * Normalised request:   { prompt, systemInstruction?, image?: { mime, data }, temperature, maxOutputTokens, json, provider?, exclude?: ['gemini'] }
 *                         (exclude = providers to skip, used when the browser could not read an earlier answer)
 *                         (provider = specific provider id to use instead of the full fallback chain)
 * Success:              { ok: true,  text, provider, model, finishReason, attempts }
 * Failure:              { ok: false, reason, message, attempts }
 *
 * Failure reasons match the browser's wording table:
 *   'no-key' | 'bad-key' | 'rate-limited' | 'model-unavailable' | 'blocked' | 'bad-output' | 'network' | 'request-error'
 *
 * What counts as "try the next thing"
 *   bad-key            skip the whole provider (its other models would fail the same way) and cool it down 10 min
 *   model-unavailable  next model of the same provider
 *   rate-limited       next model of the same provider (free quotas are per model), then next provider
 *   blocked            next provider (a different model may answer)
 *   bad-request        retry once without optional fields (JSON mode, thinking, reasoning), then next provider
 *   upstream/timeout   next model, then next provider
 */

'use strict';

const PROVIDER_IDS = ['gemini', 'groq', 'grok', 'nemotron'];
const LABELS = { gemini: 'Gemini', groq: 'Groq', grok: 'Grok', nemotron: 'NVIDIA Nemotron' };

// Gemini 2.5 Flash is access-limited for newer keys, so the 3.x Flash models come first.
const DEFAULT_GEMINI_MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'];
const DEFAULT_GROQ_MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b'];
const DEFAULT_GROQ_VISION_MODEL = 'qwen/qwen3.8-27b';
const DEFAULT_GROK_MODEL = 'grok-4.20-0309-non-reasoning';
const DEFAULT_GROK_VISION_MODEL = 'grok-4.6';
const DEFAULT_NEMOTRON_MODEL = 'nvidia/nemotron-3.5-super-vl-120b-a12b';

const RETRY_MAX_TOKENS = 16384;

/* ----------------------------------------------------------------------------------------------- */
/* configuration                                                                                    */
/* ----------------------------------------------------------------------------------------------- */

function list(value) {
  return String(value || '').split(',').map((s) => s.trim()).filter(Boolean);
}

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

// A copied .env.example must not count as a real key.
function realKey(value) {
  const v = String(value || '').trim();
  if (v.length < 20) return '';
  if (/^your[_-]|[_-]here$|^changeme|^xxx|placeholder|example/i.test(v)) return '';
  return v;
}

function readConfig(env) {
  const e = env || process.env;
  const requested = list(e.AI_PROVIDER_ORDER).map((s) => s.toLowerCase()).filter((id) => PROVIDER_IDS.includes(id));
  const geminiModels = list(e.GEMINI_MODELS);
  const groqModels = list(e.GROQ_MODELS || e.GROQ_MODEL);
  const nvidiaModels = list(e.NVIDIA_MODELS || e.NVIDIA_MODEL);

  // gsk_ keys belong to Groq (api.groq.com), not xAI Grok (api.x.ai).
  // If someone pasted a gsk_ key into XAI_API_KEY by mistake, route it to Groq automatically.
  const rawXai = realKey(e.XAI_API_KEY || e.GROK_API_KEY);
  const rawGroq = realKey(e.GROQ_API_KEY);
  const xaiIsGroq = /^gsk_/i.test(rawXai);
  const groqKey = rawGroq || (xaiIsGroq ? rawXai : '');
  const grokKey = xaiIsGroq ? '' : rawXai;

  const defaultOrder = groqKey ? ['gemini', 'groq', 'grok', 'nemotron'] : ['gemini', 'grok', 'nemotron'];
  const order = requested.length ? Array.from(new Set(requested)) : defaultOrder;

  return {
    order,
    attemptTimeoutMs: num(e.AI_ATTEMPT_TIMEOUT_MS, 25000),
    totalTimeoutMs: num(e.AI_TOTAL_TIMEOUT_MS, 50000),
    providers: {
      gemini: {
        id: 'gemini',
        label: LABELS.gemini,
        style: 'gemini',
        key: realKey(e.GEMINI_API_KEY),
        base: (e.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com').replace(/\/+$/, ''),
        models: geminiModels.length ? geminiModels : DEFAULT_GEMINI_MODELS.slice()
      },
      groq: {
        id: 'groq',
        label: LABELS.groq,
        style: 'openai',
        key: groqKey,
        base: (e.GROQ_BASE_URL || 'https://api.groq.com/openai').replace(/\/+$/, ''),
        models: groqModels.length ? groqModels : DEFAULT_GROQ_MODELS.slice(),
        visionModels: [e.GROQ_VISION_MODEL || DEFAULT_GROQ_VISION_MODEL],
        reasoningEffort: ''
      },
      grok: {
        id: 'grok',
        label: LABELS.grok,
        style: 'openai',
        key: grokKey,
        base: (e.XAI_BASE_URL || 'https://api.x.ai').replace(/\/+$/, ''),
        models: [e.XAI_MODEL || DEFAULT_GROK_MODEL],
        visionModels: [e.XAI_VISION_MODEL || DEFAULT_GROK_VISION_MODEL],
        reasoningEffort: ''
      },
      nemotron: {
        id: 'nemotron',
        label: LABELS.nemotron,
        style: 'openai',
        key: realKey(e.NVIDIA_API_KEY || e.NVIDIA_NIM_API_KEY),
        base: (e.NVIDIA_BASE_URL || 'https://integrate.api.nvidia.com').replace(/\/+$/, ''),
        models: nvidiaModels.length ? nvidiaModels : [DEFAULT_NEMOTRON_MODEL],
        // Reasoning tokens count towards max_tokens, so keep thinking short. Set NVIDIA_REASONING_EFFORT= (empty) to omit.
        reasoningEffort: e.NVIDIA_REASONING_EFFORT === undefined ? 'low' : String(e.NVIDIA_REASONING_EFFORT).trim()
      }
    }
  };
}

function configuredProviders(cfg) {
  return cfg.order.map((id) => cfg.providers[id]).filter((p) => p && p.key);
}

/** Safe summary for the health check. Never contains a key. */
function describe(cfg) {
  return {
    configured: configuredProviders(cfg).length > 0,
    order: cfg.order,
    providers: cfg.order.map((id) => {
      const p = cfg.providers[id];
      return {
        id,
        label: p.label,
        configured: Boolean(p.key),
        models: (p.models || []).concat(p.visionModels || []).filter((m, i, a) => a.indexOf(m) === i)
      };
    })
  };
}

/* ----------------------------------------------------------------------------------------------- */
/* errors, cooldowns, redaction                                                                     */
/* ----------------------------------------------------------------------------------------------- */

class ProviderError extends Error {
  constructor(kind, message, status, extra) {
    super(message || kind);
    this.name = 'ProviderError';
    this.kind = kind;            // bad-key | model-unavailable | rate-limited | blocked | bad-request | upstream | timeout | network | bad-output
    this.status = status || 0;
    this.cooldownMs = (extra && extra.cooldownMs) || 0;
  }
}

const cooldownUntil = new Map();

function coolDown(id, ms) {
  if (ms > 0) cooldownUntil.set(id, Date.now() + ms);
}

function isCooling(id) {
  const until = cooldownUntil.get(id);
  if (!until) return false;
  if (Date.now() >= until) { cooldownUntil.delete(id); return false; }
  return true;
}

function resetCooldowns() {
  cooldownUntil.clear();
}

function makeRedactor(cfg) {
  const secrets = Object.keys(cfg.providers).map((id) => cfg.providers[id].key).filter(Boolean);
  return function redact(text) {
    let out = String(text == null ? '' : text);
    secrets.forEach((s) => { out = out.split(s).join('[hidden]'); });
    return out.replace(/[A-Za-z0-9_-]{35,}/g, '[hidden]').slice(0, 220);
  };
}

function classifyHttp(status, rawMessage, retryAfterMs) {
  const m = String(rawMessage || '').toLowerCase();
  if (status === 401 || status === 403 || (status === 400 && /api[ _-]?key/.test(m))) {
    return new ProviderError('bad-key', rawMessage, status, { cooldownMs: 10 * 60 * 1000 });
  }
  if (status === 429 || status === 402 || /quota|resource_exhausted|rate limit|credits|spending limit/.test(m)) {
    const credits = /credit|billing|spend|balance|exhaust|quota/.test(m);
    return new ProviderError('rate-limited', rawMessage, status, { cooldownMs: retryAfterMs || (credits ? 10 * 60 * 1000 : 60 * 1000) });
  }
  if (status === 404 || /no longer available|model.*(not found|does not exist|not supported|unavailable)|not found.*model/.test(m)) {
    return new ProviderError('model-unavailable', rawMessage, status);
  }
  if (status >= 500) return new ProviderError('upstream', rawMessage, status, { cooldownMs: 30 * 1000 });
  return new ProviderError('bad-request', rawMessage, status);
}

async function readErrorMessage(res) {
  try {
    const text = await res.text();
    try {
      const j = JSON.parse(text);
      const msg = (j && j.error && (j.error.message || j.error)) || j.message || j.detail || j.error_description;
      if (msg) return typeof msg === 'string' ? msg : JSON.stringify(msg);
    } catch (e) { /* not JSON */ }
    return text.slice(0, 300) || `HTTP ${res.status}`;
  } catch (e) {
    return `HTTP ${res.status}`;
  }
}

function retryAfterMsOf(res) {
  const v = res.headers && res.headers.get && res.headers.get('retry-after');
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(n * 1000, 10 * 60 * 1000) : 0;
}

/* ----------------------------------------------------------------------------------------------- */
/* provider adapters                                                                                */
/* Each returns { text, truncated, blocked, finishReason } or throws ProviderError.                 */
/* ----------------------------------------------------------------------------------------------- */

function thinkingFor(model) {
  if (/gemini-2\.5/.test(model)) return { thinkingBudget: 0 };
  if (/gemini-3/.test(model)) return { thinkingLevel: 'low' };
  return null;
}

async function callGemini(p, model, req, ctx, extras) {
  const sys = typeof req.systemInstruction === 'string' ? req.systemInstruction.trim() : '';
  const promptText = sys && extras.plain ? `${sys}\n\n${req.prompt}` : req.prompt;
  const parts = [{ text: promptText }];
  if (req.image) parts.push({ inline_data: { mime_type: req.image.mime, data: req.image.data } });

  const generationConfig = { temperature: req.temperature, maxOutputTokens: req.maxOutputTokens };
  if (!extras.plain) {
    if (req.json) generationConfig.responseMimeType = 'application/json';
    const t = thinkingFor(model);
    if (t && !extras.noThinking) generationConfig.thinkingConfig = t;
  }

  const payload = { contents: [{ parts }], generationConfig };
  if (sys && !extras.plain) {
    payload.systemInstruction = { parts: [{ text: sys }] };
  }

  const res = await ctx.fetch(`${p.base}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': p.key },
    body: JSON.stringify(payload),
    signal: ctx.signal
  });

  if (!res.ok) throw classifyHttp(res.status, await readErrorMessage(res), retryAfterMsOf(res));

  const data = await res.json();
  const cand = data && data.candidates && data.candidates[0];
  const finish = (cand && cand.finishReason) || null;
  const text = ((cand && cand.content && cand.content.parts) || [])
    .filter((part) => !part.thought && typeof part.text === 'string')
    .map((part) => part.text)
    .join('');
  const blocked = Boolean(data && data.promptFeedback && data.promptFeedback.blockReason) || finish === 'SAFETY';
  return { text, truncated: finish === 'MAX_TOKENS', blocked, finishReason: finish };
}

function stripThinking(text) {
  return String(text || '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^\s*<think>[\s\S]*$/i, '').trim();
}

function contentToText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((c) => (typeof c === 'string' ? c : (c && c.text) || '')).join('');
  return '';
}

async function callOpenAICompatible(p, model, req, ctx, extras) {
  const sys = typeof req.systemInstruction === 'string' ? req.systemInstruction.trim() : '';
  const userContent = req.image
    ? [
        { type: 'text', text: req.prompt },
        { type: 'image_url', image_url: { url: `data:${req.image.mime};base64,${req.image.data}` } }
      ]
    : req.prompt;

  const messages = [];
  if (sys && !extras.plain) messages.push({ role: 'system', content: sys });
  messages.push({ role: 'user', content: sys && extras.plain ? `${sys}\n\n${req.prompt}` : userContent });
  if (sys && extras.plain && req.image) {
    messages[messages.length - 1].content = [
      { type: 'text', text: `${sys}\n\n${req.prompt}` },
      { type: 'image_url', image_url: { url: `data:${req.image.mime};base64,${req.image.data}` } }
    ];
  }

  const body = {
    model,
    messages,
    max_tokens: req.maxOutputTokens,
    temperature: Math.min(1, req.temperature),
    stream: false
  };
  if (!extras.plain) {
    if (req.json) body.response_format = { type: 'json_object' };
    if (p.reasoningEffort && !extras.noThinking) body.reasoning_effort = p.reasoningEffort;
  }

  const res = await ctx.fetch(`${p.base}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${p.key}` },
    body: JSON.stringify(body),
    signal: ctx.signal
  });

  if (!res.ok) throw classifyHttp(res.status, await readErrorMessage(res), retryAfterMsOf(res));

  const data = await res.json();
  const choice = data && data.choices && data.choices[0];
  const finish = (choice && choice.finish_reason) || null;
  const text = stripThinking(contentToText(choice && choice.message && choice.message.content));
  return { text, truncated: finish === 'length', blocked: finish === 'content_filter', finishReason: finish };
}

const ADAPTERS = { gemini: callGemini, openai: callOpenAICompatible };

/**
 * One model, with the two retries that fix most failures without leaving the model:
 *  - answer cut off at the token limit  -> ask again with double the budget (and no thinking on Gemini)
 *  - 400 caused by an optional field    -> ask again without JSON mode / thinking / reasoning fields
 */
async function runModel(p, model, req, ctx) {
  const adapter = ADAPTERS[p.style];
  let tokens = req.maxOutputTokens;
  const extras = {};

  for (let round = 0; round < 3; round++) {
    let out;
    try {
      out = await adapter(p, model, Object.assign({}, req, { maxOutputTokens: tokens }), ctx, extras);
    } catch (err) {
      if (err instanceof ProviderError && err.kind === 'bad-request' && !extras.plain) {
        extras.plain = true;
        continue;
      }
      throw err;
    }

    if (out.blocked && !out.text.trim()) throw new ProviderError('blocked', 'Blocked by the safety filter.');
    if (out.truncated && tokens < RETRY_MAX_TOKENS) {
      tokens = Math.min(RETRY_MAX_TOKENS, tokens * 2);
      extras.noThinking = true;
      continue;
    }
    if (out.truncated) throw new ProviderError('bad-output', 'The answer was cut off at the token limit.');
    if (!out.text.trim()) throw new ProviderError('bad-output', 'The model returned an empty answer.');
    return out;
  }
  throw new ProviderError('bad-output', 'The model did not return a usable answer.');
}

/* ----------------------------------------------------------------------------------------------- */
/* the chain                                                                                        */
/* ----------------------------------------------------------------------------------------------- */

function modelsFor(p, req) {
  if (req.image && p.visionModels && p.visionModels.length) return p.visionModels;
  return p.models;
}

function overallReason(attempts) {
  const real = attempts.filter((a) => a.outcome !== 'skipped');
  if (!real.length) return 'no-key';
  const has = (k) => real.some((a) => a.outcome === k);
  if (real.every((a) => a.outcome === 'bad-key')) return 'bad-key';
  if (has('rate-limited')) return 'rate-limited';
  if (real.every((a) => a.outcome === 'blocked')) return 'blocked';
  if (has('bad-output')) return 'bad-output';
  if (has('model-unavailable') && real.every((a) => a.outcome === 'model-unavailable' || a.outcome === 'bad-key')) return 'model-unavailable';
  if (has('bad-request') && !has('timeout') && !has('upstream') && !has('network')) return 'request-error';
  return 'network';
}

/**
 * @param {object} req  normalised request (see top of file)
 * @param {object} cfg  from readConfig()
 * @param {object} [opts] { fetch }  inject a fetch implementation (tests)
 */
async function runChain(req, cfg, opts) {
  const fetchImpl = (opts && opts.fetch) || globalThis.fetch;
  const redact = makeRedactor(cfg);
  const attempts = [];
  const started = Date.now();
  const configured = configuredProviders(cfg);
  const excluded = new Set(Array.isArray(req.exclude) ? req.exclude : []);
  const targetId = typeof req.provider === 'string' && PROVIDER_IDS.includes(req.provider) ? req.provider : null;
  const providers = targetId
    ? (cfg.providers[targetId] && cfg.providers[targetId].key && !excluded.has(targetId) ? [cfg.providers[targetId]] : [])
    : configured.filter((p) => !excluded.has(p.id));

  if (!configured.length) {
    return { ok: false, reason: 'no-key', message: 'No AI provider key is set on the server.', attempts };
  }
  if (targetId && (!cfg.providers[targetId] || !cfg.providers[targetId].key)) {
    return { ok: false, reason: 'no-key', message: `${LABELS[targetId] || targetId} key is not set on the server.`, attempts };
  }
  if (!providers.length) {
    return { ok: false, reason: 'bad-output', message: 'No other AI provider is available to try.', attempts };
  }

  // Skip providers that are cooling down, unless that would leave nothing to try.
  const warm = providers.filter((p) => !isCooling(p.id));
  const queue = warm.length ? warm : providers;
  providers.filter((p) => !queue.includes(p)).forEach((p) => {
    attempts.push({ provider: p.id, model: null, outcome: 'skipped', message: 'Cooling down after an earlier failure.' });
  });

  for (const p of queue) {
    let skipRest = false;
    let providerCooldownMs = 0;

    for (const model of modelsFor(p, req)) {
      if (skipRest) break;

      const remaining = cfg.totalTimeoutMs - (Date.now() - started);
      if (remaining < 1500) {
        attempts.push({ provider: p.id, model, outcome: 'skipped', message: 'Out of time.' });
        break;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.min(cfg.attemptTimeoutMs, remaining));
      const t0 = Date.now();

      try {
        const out = await runModel(p, model, req, { fetch: fetchImpl, signal: controller.signal });
        clearTimeout(timer);
        cooldownUntil.delete(p.id);
        attempts.push({ provider: p.id, model, outcome: 'ok', ms: Date.now() - t0 });
        return { ok: true, text: out.text, provider: p.id, providerLabel: p.label, model, finishReason: out.finishReason, attempts };
      } catch (raw) {
        clearTimeout(timer);
        let err = raw;
        if (!(err instanceof ProviderError)) {
          err = controller.signal.aborted
            ? new ProviderError('timeout', 'The provider took too long to answer.', 0, { cooldownMs: 30 * 1000 })
            : new ProviderError('network', (raw && raw.message) || 'Network error.', 0, { cooldownMs: 30 * 1000 });
        }
        attempts.push({ provider: p.id, model, outcome: err.kind, status: err.status || undefined, ms: Date.now() - t0, message: redact(err.message) });

        if (err.kind === 'bad-key') {
          providerCooldownMs = Math.max(providerCooldownMs, err.cooldownMs);
          skipRest = true;
        } else if (err.kind === 'blocked' || err.kind === 'bad-request') {
          skipRest = true;
        } else if (err.kind === 'rate-limited' || err.kind === 'upstream' || err.kind === 'network' || err.kind === 'timeout') {
          providerCooldownMs = Math.max(providerCooldownMs, err.cooldownMs);
        }
        // model-unavailable / bad-output: simply try the next model
      }
    }

    if (providerCooldownMs > 0) coolDown(p.id, providerCooldownMs);
  }

  const reason = overallReason(attempts);
  return { ok: false, reason, message: `No AI provider could answer (${reason}).`, attempts };
}

module.exports = {
  PROVIDER_IDS,
  LABELS,
  readConfig,
  configuredProviders,
  describe,
  runChain,
  resetCooldowns,
  ProviderError
};
