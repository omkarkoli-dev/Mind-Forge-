/**
 * MINDFORGE - serverless AI endpoint   (URL: /api/ai)
 *
 * The owner's keys live in environment variables on the server (Vercel project settings, or a git-ignored .env
 * read by dev-server.js). Students never need a key and no key ever reaches the browser.
 *
 *   GET   /api/ai   ->  { status, configured, order, providers: [{ id, label, configured, models }] }   (no keys)
 *   POST  /api/ai   ->  { status: 'success', reply, provider, providerLabel, model, finishReason, attempts }
 *                       { status: 'error',   reason, message, attempts }        (reason: see server/ai-chain.js)
 *
 * POST body:  { prompt, base64Image?, mimeType?, temperature?, maxOutputTokens?, json?, exclude? }
 *             (a Gemini-style `generationConfig` object is also accepted)
 *
 * The chain itself (Gemini -> Grok -> NVIDIA Nemotron) is in server/ai-chain.js.
 *
 * Safety notes
 *  - Same-origin by default. Other sites only get CORS headers when their Origin is in ALLOWED_ORIGINS.
 *  - The per-address limit is per serverless instance and in memory: protection against accidental loops, not a
 *    hard quota. Also set a spending cap on each key in its provider dashboard.
 *  - Provider error text is trimmed and key-redacted. Set AI_DEBUG=1 to include it in responses while debugging.
 */

'use strict';

const { PROVIDER_IDS, readConfig, describe, runChain } = require('../server/ai-chain');

const ipRateMap = new Map();
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

const MAX_PROMPT_LENGTH = 35000;                 // characters
const MAX_BASE64_LENGTH = 4 * 1000 * 1000;       // Vercel rejects request bodies over ~4.5 MB, so stay under it
const MIN_TOKENS = 256;
const MAX_TOKENS = 16384;
const DEFAULT_TOKENS = 8192;
const MIME_ALLOW = ['image/jpeg', 'image/png', 'image/webp'];

const STATUS_FOR_REASON = {
  'no-key': 503,
  'rate-limited': 429,
  blocked: 422
};

function clientAddress(req) {
  // Vercel sets these itself; a browser cannot spoof them.
  const fromEdge = req.headers['x-real-ip'] || req.headers['x-vercel-forwarded-for'];
  if (fromEdge) return fromEdge.toString().split(',')[0].trim();
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function applyCors(req, res) {
  const origin = req.headers.origin;
  const allowed = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (origin && allowed.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
}

function perMinuteLimit() {
  const n = Number(process.env.AI_RATE_PER_MINUTE);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 30;
}

/** Returns seconds to wait, or 0 when the request may go ahead. */
function checkRateLimit(ip) {
  const now = Date.now();
  const bucket = ipRateMap.get(ip) || { count: 0, resetTime: now + RATE_LIMIT_WINDOW_MS };
  if (now > bucket.resetTime) {
    bucket.count = 0;
    bucket.resetTime = now + RATE_LIMIT_WINDOW_MS;
  }
  bucket.count++;
  ipRateMap.set(ip, bucket);
  if (ipRateMap.size > 5000) {
    for (const [k, v] of ipRateMap) if (now > v.resetTime) ipRateMap.delete(k);
  }
  return bucket.count > perMinuteLimit() ? Math.ceil((bucket.resetTime - now) / 1000) : 0;
}

function clampTokens(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_TOKENS;
  return Math.max(MIN_TOKENS, Math.min(MAX_TOKENS, Math.floor(n)));
}

function clampTemperature(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0.4;
}

/** Turns the raw JSON body into the chain's request shape, or returns { error: { status, body } }. */
function normaliseRequest(body) {
  const gc = body.generationConfig && typeof body.generationConfig === 'object' ? body.generationConfig : {};
  const prompt = body.promptText || body.prompt;

  if (typeof prompt !== 'string' || !prompt.trim()) {
    return { error: { status: 400, body: { status: 'error', reason: 'request-error', message: 'Send a prompt.' } } };
  }
  if (prompt.length > MAX_PROMPT_LENGTH) {
    return { error: { status: 413, body: { status: 'error', reason: 'request-error', message: `Prompt is longer than ${MAX_PROMPT_LENGTH} characters.` } } };
  }

  const req = {
    prompt,
    temperature: clampTemperature(body.temperature !== undefined ? body.temperature : gc.temperature),
    maxOutputTokens: clampTokens(body.maxOutputTokens !== undefined ? body.maxOutputTokens : gc.maxOutputTokens),
    json: body.json === true || body.responseMimeType === 'application/json' || gc.responseMimeType === 'application/json'
  };

  if (Array.isArray(body.exclude)) {
    req.exclude = body.exclude.filter((id) => PROVIDER_IDS.includes(id));
  }

  if (typeof body.provider === 'string') {
    const pid = body.provider.trim().toLowerCase();
    if (PROVIDER_IDS.includes(pid)) req.provider = pid;
  }

  if (body.base64Image) {
    if (typeof body.base64Image !== 'string' || body.base64Image.length > MAX_BASE64_LENGTH) {
      return { error: { status: 413, body: { status: 'error', reason: 'request-error', message: 'The image is too large. Use a photo under about 3 MB.' } } };
    }
    const mime = String(body.mimeType || 'image/jpeg').toLowerCase();
    if (!MIME_ALLOW.includes(mime)) {
      return { error: { status: 415, body: { status: 'error', reason: 'request-error', message: 'Only JPEG, PNG and WebP images are accepted.' } } };
    }
    const comma = body.base64Image.indexOf(',');
    const data = comma >= 0 ? body.base64Image.slice(comma + 1) : body.base64Image;
    if (!/^[A-Za-z0-9+/=\r\n]+$/.test(data)) {
      return { error: { status: 400, body: { status: 'error', reason: 'request-error', message: 'The image data is not valid base64.' } } };
    }
    req.image = { mime, data: data.replace(/[\r\n]/g, '') };
  }

  return { req };
}

/** Attempt list for the browser: no upstream error text unless AI_DEBUG=1. */
function publicAttempts(attempts) {
  const debug = process.env.AI_DEBUG === '1';
  return attempts.map((a) => {
    const out = { provider: a.provider, model: a.model, outcome: a.outcome };
    if (a.status) out.status = a.status;
    if (debug && a.message) out.message = a.message;
    return out;
  });
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  applyCors(req, res);

  if (req.method === 'OPTIONS') return res.status(204).end();

  const cfg = readConfig(process.env);

  if (req.method === 'GET') {
    return res.status(200).json(Object.assign({ status: 'ready', service: 'MindForge AI chain' }, describe(cfg)));
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ status: 'error', reason: 'request-error', message: 'Use GET or POST.' });
  }

  const wait = checkRateLimit(clientAddress(req));
  if (wait) {
    res.setHeader('Retry-After', wait);
    return res.status(429).json({
      status: 'error',
      reason: 'rate-limited',
      message: `Too many requests. Wait ${wait} seconds and try again.`
    });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) {
      return res.status(400).json({ status: 'error', reason: 'request-error', message: 'Invalid JSON payload.' });
    }
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ status: 'error', reason: 'request-error', message: 'Request body must be a JSON object.' });
  }

  const parsed = normaliseRequest(body);
  if (parsed.error) return res.status(parsed.error.status).json(parsed.error.body);

  let result;
  try {
    result = await runChain(parsed.req, cfg);
  } catch (err) {
    // runChain handles provider failures itself, so this is a bug. Never echo it to the browser.
    console.error('[MindForge] chain crashed:', err && err.message);
    return res.status(500).json({ status: 'error', reason: 'network', message: 'The AI service hit an unexpected error.' });
  }

  // One log line per request for the Vercel logs (no prompt text, no keys).
  console.log('[MindForge]', result.ok ? `ok via ${result.provider}/${result.model}` : `failed (${result.reason})`,
    result.attempts.map((a) => `${a.provider}${a.model ? '/' + a.model : ''}:${a.outcome}`).join(' > '));

  if (result.ok) {
    return res.status(200).json({
      status: 'success',
      reply: result.text,
      provider: result.provider,
      providerLabel: result.providerLabel,
      model: result.model,
      finishReason: result.finishReason,
      attempts: publicAttempts(result.attempts)
    });
  }

  return res.status(STATUS_FOR_REASON[result.reason] || 502).json({
    status: 'error',
    reason: result.reason,
    message: result.message,
    attempts: publicAttempts(result.attempts)
  });
};
