#!/usr/bin/env node
/**
 * MINDFORGE - local development server
 *
 *   open the .env file in this folder and paste your own keys after the = signs (it is git-ignored)
 *   node dev-server.js        # or: npm start
 *   open http://localhost:3000
 *
 * It serves the app and runs the same /api/ai handler that Vercel runs, so the Gemini -> Grok -> Nemotron chain
 * behaves identically on your laptop and in production. Keys stay in this Node process: the browser only ever
 * talks to /api/ai.
 *
 * Safe by default
 *  - Serves a short allow-list of app files only. .env, api/, server/, tests/ and dotfiles are never served.
 *  - Listens on 127.0.0.1 (this computer only). Set HOST=0.0.0.0 to test from a phone on the same Wi-Fi; then anyone on
 *    that network can use your AI quota, so switch it back afterwards.
 *  - No packages needed (Node 18 or newer).
 */

'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;

/* ---------------------------------------------------------------------------------------------------- */
/* .env loader (tiny, no dependency). Real environment variables win over the file.                      */
/* ---------------------------------------------------------------------------------------------------- */

function loadEnvFile(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { return false; }
  text.split(/\r?\n/).forEach((line) => {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trim().startsWith('#')) return;
    let value = m[2];
    const quoted = /^(['"])(.*)\1$/.exec(value);
    if (quoted) value = quoted[2];
    else value = value.replace(/\s+#.*$/, '');        // trailing comment on an unquoted value
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  });
  return true;
}

/* ---------------------------------------------------------------------------------------------------- */
/* static files                                                                                           */
/* ---------------------------------------------------------------------------------------------------- */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff'
};

const ALLOWED_FILES = new Set(['/index.html', '/privacy.html', '/manifest.json', '/sw.js']);
const ALLOWED_DIRS = ['/scripts/', '/styles/', '/icons/'];

function resolveStatic(urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath); } catch (e) { return null; }
  if (p === '/') p = '/index.html';
  if (p.includes('\0') || p.includes('\\')) return null;
  if (p.split('/').some((seg) => seg === '..' || (seg.startsWith('.') && seg.length > 0))) return null;
  if (!ALLOWED_FILES.has(p) && !ALLOWED_DIRS.some((d) => p.startsWith(d))) return null;
  if (!MIME[path.extname(p).toLowerCase()]) return null;
  const full = path.join(ROOT, p);
  if (!full.startsWith(ROOT + path.sep)) return null;
  return full;
}

/** Same security headers as vercel.json (minus HSTS on plain HTTP), so local behaviour matches production. */
function loadSecurityHeaders() {
  const out = { '/': {}, '/sw.js': {} };
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
    (cfg.headers || []).forEach((rule) => {
      const target = rule.source === '/sw.js' ? '/sw.js' : rule.source === '/(.*)' ? '/' : null;
      if (target) {
        rule.headers.forEach((h) => {
          if (String(h.key || '').toLowerCase() === 'strict-transport-security') return;
          out[target][h.key] = h.value;
        });
      }
    });
  } catch (e) { /* run without them */ }
  return out;
}

/* ---------------------------------------------------------------------------------------------------- */
/* request handling                                                                                       */
/* ---------------------------------------------------------------------------------------------------- */

const MAX_BODY_BYTES = 6 * 1024 * 1024;

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) { reject(Object.assign(new Error('too large'), { code: 'TOO_LARGE' })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** Gives a Node response the res.status(n).json(x) helpers that Vercel handlers expect. */
function vercelStyle(res) {
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (obj) => {
    if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(obj));
    return res;
  };
  return res;
}

function createServer() {
  const apiHandler = require('./api/ai.js');
  const headers = loadSecurityHeaders();

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');

    if (url.pathname === '/api/ai') {
      vercelStyle(res);
      try {
        if (req.method === 'POST') {
          const raw = await readBody(req);
          try { req.body = raw ? JSON.parse(raw) : {}; } catch (e) { req.body = raw; }
        }
        await apiHandler(req, res);
      } catch (err) {
        if (err && err.code === 'TOO_LARGE') {
          if (!res.headersSent) res.status(413).json({ status: 'error', reason: 'request-error', message: 'Request is too large.' });
        } else {
          console.error('[dev-server] handler error:', err && err.message);
          if (!res.headersSent) res.status(500).json({ status: 'error', reason: 'network', message: 'Unexpected server error.' });
        }
      }
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      return res.end('Method Not Allowed');
    }

    const file = resolveStatic(url.pathname);
    if (!file) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }

    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Not found');
      }
      const head = Object.assign({}, headers['/'], url.pathname === '/sw.js' ? headers['/sw.js'] : {}, {
        'Content-Type': MIME[path.extname(file).toLowerCase()],
        'Cache-Control': 'no-cache'
      });
      res.writeHead(200, head);
      res.end(req.method === 'HEAD' ? undefined : data);
    });
  });
}

/* ---------------------------------------------------------------------------------------------------- */
/* start                                                                                                  */
/* ---------------------------------------------------------------------------------------------------- */

function start() {
  const hadEnv = loadEnvFile(path.join(ROOT, '.env'));
  const { readConfig, describe } = require('./server/ai-chain');
  const summary = describe(readConfig(process.env));

  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT) || 3000;
  const server = createServer();

  server.on('error', (err) => {
    console.error(err && err.code === 'EADDRINUSE' ? `Port ${port} is already in use. Try: PORT=3001 node dev-server.js` : err);
    process.exit(1);
  });

  server.listen(port, host, () => {
    console.log(`\n  MindForge is running at http://${host === '0.0.0.0' ? 'localhost' : host}:${port}\n`);
    console.log(hadEnv ? '  Keys read from .env (they stay on this computer, the browser never sees them)' : '  No .env file found. Copy .env.example to .env and add your keys.');
    if (/^gsk_/i.test(String(process.env.XAI_API_KEY || process.env.GROK_API_KEY || '').trim()) && !String(process.env.GROQ_API_KEY || '').trim()) {
      console.log('  Note: XAI_API_KEY starts with gsk_ (a Groq key), so MindForge automatically routed it to Groq.');
    }
    summary.providers.forEach((p) => {
      console.log(`    ${p.configured ? 'ready  ' : 'no key '} ${p.label}${p.configured ? '  ' + p.models.join(', ') : ''}`);
    });
    console.log(`  Order: ${summary.order.join(' > ')}`);
    if (!summary.configured) {
      console.log('\n  No provider has a key yet, so MindForge is running in offline demo mode.');
      if (hadEnv) console.log('  Open the .env file in this folder, paste your keys after the = signs, save, and restart.');
    }
    if (host !== '127.0.0.1' && host !== 'localhost') console.log('\n  Warning: this server is reachable from other devices on your network.');
    console.log('');
  });
  return server;
}

if (require.main === module) start();

module.exports = { createServer, loadEnvFile, resolveStatic };
