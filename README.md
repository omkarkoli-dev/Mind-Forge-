# MindForge: a calmer way to read, think and show what you know

A free learning studio for students with dyslexia and ADHD. It runs in the browser, works offline, and needs no account.

It follows British Dyslexia Association (BDA) guidance: soft colour themes (no pure white or black), left-aligned text, short lines, wide letter and word spacing, no italics, a quiet 20-minute pacer and a 2-minute breathing break.

| Space | What you can do |
| :--- | :--- |
| **Home** | The front page. Continue your last lesson, scan, speak or paste something new, jump to any space, see your progress and whether AI is on, and get one suggestion for what to do next. |
| **Read** | Scan a textbook page, ask by voice, or paste notes. Read with spaced text, bionic emphasis, syllable dots and a reading ruler. Follow the word being read aloud. Click any word to see its sound chunks and meaning. Listen to a two-host Hinglish podcast. See a flowchart of the lesson. |
| **Create** | Sketch on a board and say your idea out loud. MindForge turns both into a structured report you can read aloud, copy and save. |
| **Brain gym** | Oral viva (explain a topic by speaking instead of writing), lateral thinking puzzles, the b-e-d trick and a glowing sand letter tracer, and a trophy wall. |

---

## Run it

Needs Node 18 or newer (for the local server only; the app itself has no build step).

```bash
node dev-server.js       # or: npm start
```

The `.env` file is already in this folder, with empty lines for your three keys and the steps written at the top. Open it in Notepad or VS Code, paste each key straight after its `=` sign (no spaces, no quotes), save, and start the server. The window prints "ready" next to every key it found. (If you ever lose the file, copy `.env.example` to `.env`.)

Open `http://localhost:3000`. The site opens on the Home page. **Use this address, not VS Code Live Server (port 5500) and not a double-clicked `index.html`.** Only `dev-server.js` reads `.env` and runs `/api/ai`; on any other server MindForge shows "Offline demo" even with keys pasted. The Home page and the header chip now say so in plain words. Chrome or Edge give the best speech support. The app can be installed from the browser address bar (it is a Progressive Web App). The first visit needs internet for fonts and the flowchart library. After that the app works offline.

Without any keys, or on plain static hosting (`python3 -m http.server`), MindForge still runs in **offline demo mode**.

---

## AI: your own keys, with automatic fallback

All AI features (scan a page, topic by voice, podcast, flowchart, sketch report, viva and lateral marking, word meanings) go through one server endpoint, `/api/ai`. It holds **your** keys and tries three providers in order. The first one that answers wins:

| Order | Provider | Default model | Key name in `.env` |
| :--- | :--- | :--- | :--- |
| 1 | Google Gemini (AI Studio, free tier) | `gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-3.5-flash-lite` | `GEMINI_API_KEY` |
| 2 | xAI Grok | `grok-4.20-0309-non-reasoning` (photos: `grok-4.6`) | `XAI_API_KEY` |
| 3 | NVIDIA Nemotron | `nvidia/nemotron-3.5-super-vl-120b-a12b` | `NVIDIA_API_KEY` |

Every provider is optional: leave a key empty and it is skipped. If Gemini is out of quota, down, or rejects the key, the request moves to Grok, then to Nemotron, and the answer says who wrote it ("Written by Grok"). Details of what counts as a failure, and what the server does about each, are in `AUDIT_REPORT.md`.

**Keys stay on the server.** The browser only talks to `/api/ai`. Keys are sent upstream in headers (never in a URL), are never returned by the endpoint, and are removed from error text. Never paste a key into chat or commit `.env` (it is in `.gitignore` and `.vercelignore`).

### Deploy on Vercel

Import the folder, add `GEMINI_API_KEY`, `XAI_API_KEY` and `NVIDIA_API_KEY` under Project Settings, Environment Variables, and deploy. `vercel.json` already gives the function 60 seconds. Optional settings are listed in `.env.example`: provider order (`AI_PROVIDER_ORDER`), model names, time limits, `AI_RATE_PER_MINUTE`, `ALLOWED_ORIGINS`, and `AI_DEBUG=1` to see trimmed provider errors while debugging.

### Check that it works

1. Open My Brain Profile and press **Test connection**. It names the provider that answered, and says why the earlier ones did not (for example "Gemini: key rejected; Grok: busy or out of quota").
2. Open `/api/ai` in the browser. It lists which providers are configured (never the keys).
3. Run the automated tests: `npm test`. They use fake providers, so no keys or internet are needed.

### Limits to know

- Gemini's free quota is per project. Check yours at aistudio.google.com/rate-limit.
- xAI has no permanent free tier. Without credits Grok answers 402 and is skipped.
- NVIDIA's free developer tier is best effort (about 40 requests a minute).
- Your keys are shared by every visitor. Set spending caps in each provider's dashboard. The built-in limit (30 requests a minute per visitor) only stops accidental loops.

### Students' own key (optional backup)

A student can still paste a free Gemini key in My Brain Profile. It is used only when the site has no server keys (for example static hosting), or when every server provider failed. It stays in that browser and goes to Google only, in the `x-goog-api-key` header. Grok and Nemotron cannot be called from a browser, so this backup is Gemini only.

### Offline demo mode

With no AI available, MindForge shows five built-in lessons, a Hinglish podcast script, flowcharts, a sample sketch report, a viva and lateral-thinking marker, and the letter tracer. Offline answers are built from what you type or say and are always labelled "offline", never "AI".

---

## Security

| Layer | What it does |
| :--- | :--- |
| Server keys | Environment variables only. Header only, never in URLs, never returned, redacted from errors. |
| Dev server | Serves a fixed list of app files. `.env`, `server/`, `api/`, `tests/` and dotfiles return 404. Listens on this computer only by default. |
| Content Security Policy | Scripts only from this site and jsDelivr. Connections only to this site and Google's Gemini API (for the optional own key). |
| Escaping | Scanned, pasted, spoken and AI text is escaped before it reaches the page. |
| Mermaid | Runs with `securityLevel: 'strict'`. |
| Client limits | At least 2 seconds between AI calls. Photos are checked for type and size, then shrunk before upload. |
| Endpoint | Same-origin by default, size limits, MIME allow-list, 30 requests a minute per visitor, no-store caching. |
| Headers | `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and a valid `Permissions-Policy` for camera and microphone (`vercel.json`). |

---

## Files

```text
index.html            the whole interface
manifest.json         install settings and app shortcuts
sw.js                 offline support (versioned cache, network first for app files)
vercel.json           security headers, 60 second function limit
api/ai.js             /api/ai endpoint: validation, rate limit, CORS, calls the chain
server/ai-chain.js    the provider chain: Gemini, Grok, NVIDIA Nemotron
dev-server.js         local server (reads .env, serves the app, runs /api/ai)
.env                  where your keys go (shipped empty; never share it after you paste keys)
tests/                automated tests with fake providers (npm test)
package.json          npm start, npm test
.env.example          placeholder names for your keys (never put real keys here)
.vercelignore         keeps .env and local-only files out of deploys
styles/mindforge.css  design system: tokens, five themes, components
scripts/
  boot.js             applies saved theme and text settings before first paint
  ui.js               toasts, confirm dialog, modal focus trap, SVG icons
  storage.js          profile, key, saved reports, custom lessons, badges, data wipe
  demo-data.js        offline lessons, podcast scripts, dictionary, viva topics, tracer letters
  gemini-service.js   AI client (also window.AIService): server first, own key as backup, honest demo fallback
  speech-engine.js    read-aloud, podcast voices, speech-to-text
  reader-tools.js     bionic text, syllables, ruler, dictionary
  creative-studio.js  sketch board, voice ideas, report, saved reports
  brain-gym.js        viva, lateral thinking, sand tracer, trophies
  app.js              wires everything together
icons/                logo mark (SVG), app icons (PNG, including a maskable one), favicon, and brand/ with your original logo designs
AUDIT_REPORT.md       what was wrong, what changed, what was tested
FEATURES_AND_WORKINGS.md  detailed feature notes
PLAN.md               the original planning document
```

When you change any file listed in `CORE_ASSETS` in `sw.js`, raise `VERSION` there so installed copies refresh.

---

## Good to know

- **Speech depends on the browser.** Read-aloud works in Chrome, Edge and Safari. Speech-to-text works in Chrome and Edge, and needs internet. If your device has only one voice, the two podcast hosts differ by pitch only.
- **Offline marks are estimates.** Without a key, viva and lateral-thinking marks come from matching ideas in your answer. They are labelled as such.
- **Keyboard use.** Press Tab to reach the lesson, then the left and right arrow keys to move between words and Enter to open one. Esc closes any window.

Built for neurodivergent learners, to BDA style-guide standards.
