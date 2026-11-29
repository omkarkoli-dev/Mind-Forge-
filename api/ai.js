/**
 * MINDFORGE - serverless AI endpoint   (URL: /api/ai)
 *
 * The owner's keys live in environment variables on the server (Vercel project settings, or a git-ignored .env
 * read by dev-server.js). Students never need a key and no key ever reaches the browser.
 *
 *   GET   /api/ai   ->  { status, configured, order, providers: [{ id, label, configured, models }], security }   (no keys)
 *   POST  /api/ai   ->  { status: 'success', reply, provider, providerLabel, model, finishReason, attempts }
 *                       { status: 'error',   reason, message, attempts }        (reason: see server/ai-chain.js)
 *
 * POST body:  { prompt, systemInstruction?, base64Image?, mimeType?, temperature?, maxOutputTokens?, json?, provider?, exclude?, turnstileToken? }
 *             (a Gemini-style `generationConfig` object is also accepted)
 *
 * The chain itself (Gemini -> Groq -> Grok -> NVIDIA Nemotron) is in server/ai-chain.js.
 *
 * Safety & abuse controls
 *  - Same-origin enforced on POST (cross-site requests rejected 403 unless Origin is in ALLOWED_ORIGINS; set
 *    STRICT_SAME_ORIGIN=1 on Vercel to also require same-origin headers on every POST).
 *  - Rate limiting per visitor IP per minute (AI_RATE_PER_MINUTE, default 30) and optional daily cap
 *    (AI_RATE_PER_DAY), backed by Upstash Redis REST when UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN
 *    are configured, with automatic in-memory fallback.
 *  - Optional site passcode gate (APP_ACCESS_PIN) checked in constant time via X-MindForge-Pin or Bearer token.
 *  - Optional Cloudflare Turnstile bot verification (TURNSTILE_SECRET_KEY + TURNSTILE_SITE_KEY).
 *  - Provider error text is trimmed and key-redacted. Set AI_DEBUG=1 to include it in responses while debugging.
 */

'use strict';

const crypto = require('crypto');
const { PROVIDER_IDS, readConfig, describe, runChain } = require('../server/ai-chain');

const ipRateMap = new Map();
const ipDailyMap = new Map();
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const DAY_WINDOW_MS = 24 * 60 * 60 * 1000;

const DEFAULT_MAX_PROMPT_LENGTH = 35000;         // characters
const MAX_SYSTEM_LENGTH = 4000;                  // characters
const MAX_BASE64_LENGTH = 4 * 1000 * 1000;       // Vercel rejects request bodies over ~4.5 MB, so stay under it
const MIN_TOKENS = 256;
const DEFAULT_MAX_TOKENS = 16384;
const DEFAULT_TOKENS = 8192;
const MIME_ALLOW = ['image/jpeg', 'image/png', 'image/webp'];

const STATUS_FOR_REASON = {
  'no-key': 503,
  'auth-required': 401,
  'bot-check': 403,
  forbidden: 403,
  'rate-limited': 429,
  blocked: 422
};

function positiveInt(val, fallback) {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

function clientAddress(req) {
  // Vercel sets these itself; a browser cannot spoof them.
  const fromEdge = req.headers['x-real-ip'] || req.headers['x-vercel-forwarded-for'];
  if (fromEdge) return fromEdge.toString().split(',')[0].trim();
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function allowedOriginsList() {
  return (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
}

function applyCors(req, res) {
  const origin = req.headers.origin;
  const allowed = allowedOriginsList();
  if (origin && allowed.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-MindForge-Pin, X-Turnstile-Token, Authorization');
  }
}

function requestHostHeader(req) {
  return String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
}

function originHost(rawUrl) {
  if (!rawUrl) return '';
  try { return new URL(String(rawUrl)).host.toLowerCase(); } catch (e) { return ''; }
}

function isAllowedBrowserOrigin(origin, req) {
  if (!origin) return false;
  if (allowedOriginsList().includes(origin)) return true;
  const reqHost = requestHostHeader(req);
  const origHost = originHost(origin);
  return Boolean(reqHost && origHost && origHost === reqHost);
}

function checkOriginAccess(req) {
  const origin = req.headers.origin;
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  const allowed = allowedOriginsList();

  if (secFetchSite === 'cross-site' && !(origin && allowed.includes(origin))) {
    return 'Cross-site requests to this AI endpoint are not allowed.';
  }
  if (origin && !isAllowedBrowserOrigin(origin, req)) {
    return 'This origin is not allowed to call this AI endpoint.';
  }
  if (process.env.STRICT_SAME_ORIGIN === '1') {
    const refererHost = originHost(req.headers.referer);
    const reqHost = requestHostHeader(req);
    const sameRef = Boolean(reqHost && refererHost && refererHost === reqHost);
    if (!isAllowedBrowserOrigin(origin, req) && secFetchSite !== 'same-origin' && !sameRef) {
      return 'Same-origin verification is required for this AI endpoint.';
    }
  }
  return '';
}

function timingSafeMatch(expected, supplied) {
  const a = crypto.createHash('sha256').update(String(expected)).digest();
  const b = crypto.createHash('sha256').update(String(supplied)).digest();
  return crypto.timingSafeEqual(a, b);
}

function readAccessPinHeader(req) {
  const direct = req.headers['x-mindforge-pin'];
  if (typeof direct === 'string' && direct.trim()) return direct.trim();
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && /^bearer\s+/i.test(auth)) return auth.replace(/^bearer\s+/i, '').trim();
  return '';
}

function perMinuteLimit() {
  return positiveInt(process.env.AI_RATE_PER_MINUTE, 30);
}

function perDayLimit() {
  return positiveInt(process.env.AI_RATE_PER_DAY, 0);
}

function checkMemoryBucket(map, ip, limit, windowMs) {
  const now = Date.now();
  const bucket = map.get(ip) || { count: 0, resetTime: now + windowMs };
  if (now > bucket.resetTime) {
    bucket.count = 0;
    bucket.resetTime = now + windowMs;
  }
  bucket.count++;
  map.set(ip, bucket);
  if (map.size > 5000) {
    for (const [k, v] of map) if (now > v.resetTime) map.delete(k);
  }
  return bucket.count > limit ? Math.ceil((bucket.resetTime - now) / 1000) : 0;
}

/** Returns seconds to wait, or 0 when the request may go ahead. */
function checkMemoryRateLimit(ip) {
  const minWait = checkMemoryBucket(ipRateMap, ip, perMinuteLimit(), RATE_LIMIT_WINDOW_MS);
  if (minWait) return minWait;
  const daily = perDayLimit();
  if (daily > 0) return checkMemoryBucket(ipDailyMap, ip, daily, DAY_WINDOW_MS);
  return 0;
}

let redisWarned = false;

async function checkRateLimit(ip, fetchImpl) {
  const redisUrl = String(process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
  const redisToken = String(process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (!redisUrl || !redisToken) return checkMemoryRateLimit(ip);

  const fn = fetchImpl || globalThis.fetch;
  if (typeof fn !== 'function') return checkMemoryRateLimit(ip);

  const perMin = perMinuteLimit();
  const perDay = perDayLimit();
  const now = Date.now();
  const ipHash = crypto.createHash('sha256').update(String(ip)).digest('hex').slice(0, 16);
  const minSlot = Math.floor(now / RATE_LIMIT_WINDOW_MS);
  const daySlot = Math.floor(now / DAY_WINDOW_MS);
  const minKey = `mf:rl:m:${ipHash}:${minSlot}`;
  const cmds = [
    ['INCR', minKey],
    ['EXPIRE', minKey, 120]
  ];
  if (perDay > 0) {
    const dayKey = `mf:rl:d:${ipHash}:${daySlot}`;
    cmds.push(['INCR', dayKey], ['EXPIRE', dayKey, 90000]);
  }

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 3000);
  try {
    const res = await fn(`${redisUrl}/pipeline`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${redisToken}`
      },
      body: JSON.stringify(cmds),
      signal: ctl.signal
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const out = await res.json();
    const minCount = Number(out && out[0] && out[0].result);
    if (Number.isFinite(minCount) && minCount > perMin) {
      return Math.max(1, Math.ceil(((minSlot + 1) * RATE_LIMIT_WINDOW_MS - now) / 1000));
    }
    if (perDay > 0) {
      const dayCount = Number(out && out[2] && out[2].result);
      if (Number.isFinite(dayCount) && dayCount > perDay) {
        return Math.max(1, Math.ceil(((daySlot + 1) * DAY_WINDOW_MS - now) / 1000));
      }
    }
    return 0;
  } catch (err) {
    if (!redisWarned) {
      redisWarned = true;
      console.warn('[MindForge] Upstash rate-limit fallback to memory:', err && err.message);
    }
    return checkMemoryRateLimit(ip);
  } finally {
    clearTimeout(timer);
  }
}

async function verifyTurnstile(token, ip, fetchImpl) {
  const secret = String(process.env.TURNSTILE_SECRET_KEY || '').trim();
  if (!secret) return { ok: true };
  if (!token || typeof token !== 'string' || !token.trim()) {
    return { ok: false, message: 'Complete the verification check before using AI.' };
  }
  const fn = fetchImpl || globalThis.fetch;
  const verifyUrl = String(process.env.TURNSTILE_VERIFY_URL || 'https://challenges.cloudflare.com/turnstile/v0/siteverify').trim();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 5000);
  try {
    const form = new URLSearchParams();
    form.set('secret', secret);
    form.set('response', token.trim());
    if (ip && ip !== 'unknown') form.set('remoteip', ip);
    const res = await fn(verifyUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      signal: ctl.signal
    });
    if (!res.ok) return { ok: false, message: 'Human verification service returned an error. Try again.' };
    const data = await res.json();
    if (!data || data.success !== true) {
      return { ok: false, message: 'Verification expired or failed. Complete the check and try again.' };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, message: 'Could not verify the check right now. Try again.' };
  } finally {
    clearTimeout(timer);
  }
}

function clampTokens(value) {
  const maxCap = Math.max(MIN_TOKENS, Math.min(DEFAULT_MAX_TOKENS, positiveInt(process.env.AI_MAX_OUTPUT_TOKENS, DEFAULT_MAX_TOKENS)));
  const n = Number(value);
  if (!Number.isFinite(n)) return Math.min(DEFAULT_TOKENS, maxCap);
  return Math.max(MIN_TOKENS, Math.min(maxCap, Math.floor(n)));
}

function clampTemperature(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0.4;
}

/** Turns the raw JSON body into the chain's request shape, or returns { error: { status, body } }. */
function normaliseRequest(body) {
  const gc = body.generationConfig && typeof body.generationConfig === 'object' ? body.generationConfig : {};
  const rawPrompt = body.promptText || body.prompt;
  const maxPromptLen = positiveInt(process.env.AI_MAX_PROMPT_LENGTH, DEFAULT_MAX_PROMPT_LENGTH);

  if (typeof rawPrompt !== 'string' || !rawPrompt.replace(/\0/g, '').trim()) {
    return { error: { status: 400, body: { status: 'error', reason: 'request-error', message: 'Send a prompt.' } } };
  }
  const prompt = rawPrompt.replace(/\0/g, '');
  if (prompt.length > maxPromptLen) {
    return { error: { status: 413, body: { status: 'error', reason: 'request-error', message: `Prompt is longer than ${maxPromptLen} characters.` } } };
  }

  const req = {
    prompt,
    temperature: clampTemperature(body.temperature !== undefined ? body.temperature : gc.temperature),
    maxOutputTokens: clampTokens(body.maxOutputTokens !== undefined ? body.maxOutputTokens : gc.maxOutputTokens),
    json: body.json === true || body.responseMimeType === 'application/json' || gc.responseMimeType === 'application/json'
  };

  if (typeof body.systemInstruction === 'string' && body.systemInstruction.trim()) {
    const sys = body.systemInstruction.replace(/\0/g, '').trim();
    if (sys.length > MAX_SYSTEM_LENGTH) {
      return { error: { status: 413, body: { status: 'error', reason: 'request-error', message: `System instruction is longer than ${MAX_SYSTEM_LENGTH} characters.` } } };
    }
    req.systemInstruction = sys;
  }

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

function publicSecurityInfo() {
  const pin = String(process.env.APP_ACCESS_PIN || '').trim();
  const turnstileSecret = String(process.env.TURNSTILE_SECRET_KEY || '').trim();
  const turnstileSiteKey = String(process.env.TURNSTILE_SITE_KEY || '').trim();
  const out = {
    pinRequired: Boolean(pin),
    turnstileRequired: Boolean(turnstileSecret && turnstileSiteKey),
    strictOrigin: process.env.STRICT_SAME_ORIGIN === '1'
  };
  if (out.turnstileRequired) out.turnstileSiteKey = turnstileSiteKey;
  return out;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  applyCors(req, res);

  if (req.method === 'OPTIONS') return res.status(204).end();

  const cfg = readConfig(process.env);

  if (req.method === 'GET') {
    return res.status(200).json(Object.assign(
      { status: 'ready', service: 'MindForge AI chain', security: publicSecurityInfo() },
      describe(cfg)
    ));
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ status: 'error', reason: 'request-error', message: 'Use GET or POST.' });
  }

  const originProblem = checkOriginAccess(req);
  if (originProblem) {
    return res.status(403).json({ status: 'error', reason: 'forbidden', message: originProblem });
  }

  const ip = clientAddress(req);
  const wait = await checkRateLimit(ip);
  if (wait) {
    res.setHeader('Retry-After', wait);
    return res.status(429).json({
      status: 'error',
      reason: 'rate-limited',
      message: `Too many requests. Wait ${wait} seconds and try again.`
    });
  }

  const expectedPin = String(process.env.APP_ACCESS_PIN || '').trim();
  if (expectedPin) {
    const suppliedPin = readAccessPinHeader(req);
    if (!suppliedPin || !timingSafeMatch(expectedPin, suppliedPin)) {
      return res.status(401).json({
        status: 'error',
        reason: 'auth-required',
        message: 'This site requires an access PIN. Enter the PIN and try again.'
      });
    }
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

  const turnstileToken = req.headers['x-turnstile-token'] || body.turnstileToken;
  const turnstileCheck = await verifyTurnstile(turnstileToken, ip);
  if (!turnstileCheck.ok) {
    return res.status(403).json({
      status: 'error',
      reason: 'bot-check',
      message: turnstileCheck.message
    });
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
