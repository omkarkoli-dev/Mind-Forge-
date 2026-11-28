# MindForge: feature audit and redesign report

Prepared for Omkar. This covers what was wrong, what was changed, what was tested, and what still depends on your own browser or key.

## Update, version 2.2: new logo, a front page, and a ready-made `.env`

You asked for three things: a `.env` file with a clear place for the keys, your new logo designs in the app, and a dashboard, because the site used to open straight on the Read tab.

**1. The `.env` file.** It is in the project folder now, with empty lines for `GEMINI_API_KEY=`, `XAI_API_KEY=` and `NVIDIA_API_KEY=`. Each one says where to get the key, what it starts with, and where to paste it (straight after the `=` sign). The steps are at the top of the file. The server prints "ready" or "no key" next to each provider when it starts, and says plainly when it is running in offline demo mode. I did not put any key in the file. The server never serves it (checked: it returns 404).

**2. The logo.** I rebuilt your gradient "M" as a vector from your pictures (two translucent shapes that overlap, cyan to blue and violet to indigo), then compared it with your original by rendering both and measuring the difference. The silhouettes overlap by 98.9 percent. It is used for the rail logo, the header, the large mark on the Home page, the browser tab icon, the phone home-screen icon (including the maskable and Apple versions), and the install icons. The header wordmark is live text ("Mind" in the text colour, "Forge" in a blue to violet gradient) so it follows the theme and stays sharp. Your three original PNGs are saved in `icons/brand/`. A dark app tile is there too.

**3. The Home page.** The site now opens on Home, not Read. It has:

- a greeting and one big button: **Start the sample lesson** on a first visit, **Continue reading** afterwards, with the lesson name;
- the large logo mark and your tagline, "Unburdening the Reader, Unleashing the Visionary.";
- three tiles to bring in your own material (scan a page, ask by voice, paste notes), which open the real tool;
- three rows for Read, Create and Brain gym, each with one plain line about what it does;
- your progress (focus time, brain breaks, oral vivas, sketch reports, badges), saved on the device only;
- one suggested next step, picked from what you have already done;
- a one-line AI status that matches the header chip (offline demo, AI live, or the reason the last call failed).

The header chip, the Home status line and the Test connection button now say *why* AI is off: either "this page is not running through the MindForge server" (for example VS Code Live Server on port 5500, or a double-clicked `index.html`) or "the server is running but found no keys". Home also fixed a small bug: opening the site with a `#panel...` address made the browser scroll the page down a little. Addresses are now short (`#read`, `#create`, `#gym`) and the older ones still work.

**Tested.** 49 scripted browser checks pass (19 are new, for Home, the logo, tile and row navigation, focus, live numbers, the returning-visitor state and shortcut links), plus the 42 server tests. I also looked at screenshots of Home on a 1280 px desktop, a 390 px phone and in the dark theme. **Not tested:** real calls to Gemini, Grok or NVIDIA, because this workspace has no internet. Press "Test connection" in My profile after you paste your keys.

## Update, version 2.1: your own keys, with automatic fallback

You said that asking students for their own Gemini key is not trustworthy, and that Gemini calls were still failing. You asked for your own Google AI Studio key, with Grok and NVIDIA Nemotron as backups. That is how the app works now.

**How it works**

1. Your keys live on the server only (Vercel environment variables, or a git-ignored `.env` for local use). The browser never sees them. It calls one endpoint, `/api/ai`.
2. The server tries the providers in order and the first one that answers wins:

| Step | Provider | Default model | Notes |
| :--- | :--- | :--- | :--- |
| 1 | Google Gemini | `gemini-3.8-flash`, then `gemini-3.6-flash`, then `gemini-3.5-flash-lite` | Free tier from AI Studio. Quota is per project. |
| 2 | xAI Grok | `grok-4.20-0309-non-reasoning` (text), `grok-4.6` (photos and sketches) | Needs credits. xAI has no permanent free tier. |
| 3 | NVIDIA Nemotron | `nvidia/nemotron-3.5-super-vl-120b-a12b` | Free developer tier, best effort (about 40 requests a minute). Reads photos too. |

3. What happens on each kind of failure:

| What went wrong | What the server does |
| :--- | :--- |
| Key rejected (401, 403, "API key not valid") | Skips that provider at once and rests it for 10 minutes. |
| Model removed (404) | Tries the next model of the same provider. |
| Quota or rate limit (429, 402) | Next model, then next provider. The provider rests for the time it asked for (or one minute). |
| Safety block | Next provider. |
| 400 caused by an optional setting (JSON mode, thinking, reasoning) | Asks again once without it, then moves on. |
| Answer cut off | Asks again once with twice the token budget and no thinking. |
| Server error, timeout, network | Next model or provider. Each attempt has a 25 second limit and the whole request 50 seconds. |
| The answer comes back but the app cannot read it (cut-off JSON, not a chart) | The browser asks again with that provider left out, so another provider gets a turn. |

4. Students do not need a key any more. A student can still save their own Gemini key in My Brain Profile. It is used only when the site has no server keys, or when every server provider failed.
5. Grok and Nemotron cannot be called from a browser (their APIs block it), which is why the chain runs on the server. If the site is hosted without a server (for example plain static hosting), the app works in offline demo mode, plus the optional own Gemini key.
6. Every AI result says who wrote it: "Written by Grok (grok-4.6)", "Reviewed by NVIDIA Nemotron", and so on. Saved reports remember their provider. The profile **Test connection** button reports which provider answered and why the earlier ones did not, for example "Gemini: key rejected; Grok: busy or out of quota".
7. Photos are shrunk in the browser before upload (the server accepts about 4 MB). A 6.8 MB phone photo went up as a 1.5 MB JPEG in the test.

**Safety of the keys**

- Keys travel only in headers (`x-goog-api-key`, `Authorization: Bearer`), never in a URL.
- `/api/ai` never returns a key. Health output shows only provider names and "configured: true or false". Error text is trimmed and any key-like string is replaced by `[hidden]`.
- The local dev server serves a fixed list of app files. `.env`, `server/`, `api/`, `tests/` and every dotfile return 404. It listens on this computer only unless you set `HOST`.
- `.env` is in `.gitignore` and `.vercelignore`. `.env.example` holds placeholders, and a copied placeholder is ignored (it is not treated as a key).

**Tested**

- 42 automated server tests (`npm test`) against fake Gemini, Grok and NVIDIA servers: every failure kind above, fallback order, key placement, redaction, cooldowns, timeouts, photos, request validation, rate limiting, CORS and the file allow-list. A deliberate break of the chain made 4 of them fail, then all passed again once it was restored.
- 33 browser checks in real Chrome through the real dev server and handler: Gemini first; quota out, so Grok; bad key plus no credits, so Nemotron; unreadable answer, so the next provider; podcast, flowchart, viva, lateral, sketch report and saved reports carry the right provider name; a 6.8 MB photo is shrunk; all providers down gives a plain-English reason; the student's own key is the last resort and goes in a header; no server key appears in the page, storage or any URL.
- The earlier offline smoke tests were re-run on a plain static server (no `/api/ai`) and still pass.

**Not tested: real provider calls.** There is no internet on the test machine and no keys were supplied (as you asked). Model names, endpoints and field names come from the providers' documentation as of November 2026. Two things are not confirmed: whether xAI accepts `response_format` and image input on your account's models, and whether your NVIDIA key has access to the Nemotron model. The app copes with both (it retries without the optional field, then moves on), but run **Test connection** once and use each feature once with your real keys.

**Costs and limits to know**

- Gemini free quota is per project and resets at midnight Pacific. Check your numbers at aistudio.google.com/rate-limit, and set a spending cap.
- Without xAI credits, Grok answers 402 and is skipped. That does no harm, it just means the chain is Gemini then Nemotron.
- Your keys are shared by every visitor. The built-in limit (30 requests a minute per visitor, per server instance) stops accidental loops, not a determined abuser. Set caps in each provider's dashboard.

---

## 1. Why some features "weren't working"

Two root causes explain most of what you saw with a live Gemini key in version 2.0. Version 2.1 (above) then moved the keys to your server and added the fallback chain.

1. **The AI model chain was out of date.** The app called `gemini-2.5-flash` only. Newer keys can get a 404 from that model, and the app then quietly switched to the offline demo without telling you.
2. **Replies were cut off.** The old code capped output at 2,048 tokens, but Gemini counts its "thinking" tokens towards that cap. Long JSON answers (podcast scripts, flowcharts, viva marks, sketch reports) were truncated, failed to parse, and again fell back to demo content silently.

Both are fixed in `scripts/gemini-service.js` and `server/ai-chain.js`:

- The Gemini model chain is now `gemini-3.8-flash`, then `gemini-3.6-flash`, then `gemini-3.5-flash-lite`. (`gemini-2.5-flash` is no longer used, because it answers 404 for newer keys.)
- Thinking is kept small and the output budget is large. If a reply is still cut off, it retries once with a bigger budget.
- Every result carries `source: 'ai'` (with the provider's name) or `'demo'` plus a reason. The interface now shows this label (a coloured chip, a note, or a toast), so you always know whether you are reading AI output or the built-in sample.
- Offline demo answers now use your own input (your pasted text, your spoken words, your chosen topic). Before, they ignored it and showed a fixed Photosynthesis sample.

The other big group of problems was in the browser code itself (speech, reader, studio, gym). Details are below.

---

## 2. What was tested, and what was not

### Tested (headless Chrome, scripted)

- Page loads with no script errors. Default theme is sky.
- Tab switching (Home, Read, Create, Brain gym) and the `#read`, `#create`, `#gym` links used by the app shortcuts (the older `#panelRead` style links still work).
- Bionic text, syllable dots, reading ruler and the theme button.
- Word dictionary: opens on click, closes on Escape, focus returns to where it was.
- Modals (profile, break, scanner, voice search, paste notes, saved reports) open, close on Escape and return focus.
- Create tab: sample sketch loads, pen, box, circle, arrow and eraser all draw, undo and redo work, Ctrl+Z is ignored while typing in a text box, report generation works offline, the report is labelled "Offline write-up, not AI", Save updates (not duplicates), the saved list opens and deletes.
- Brain gym: viva sample is marked and labelled as an offline estimate, lateral challenge runs, the sand tracer rejects a scribble, rejects half a letter (58 per cent), accepts a correct `b`, and rejects a canvas-wide scribble.
- Scanner sample adds a lesson. A pasted lesson shows its own text (not Photosynthesis) and is still there after a reload.
- All five themes render. At 390 px wide there is no sideways scrolling on any tab.
- The service worker registers and caches the app shell (22 files in version 2.2).
- The speech engine was tested against a mock `speechSynthesis` (pause, resume, podcast order, stuck buttons).

### Not tested (needs you)

- **Live provider calls (Gemini, Grok, Nemotron).** No key was supplied (as you asked), and the test machine has no internet. Everything was tested against fake providers (see the update above). Run **Test connection** and each AI feature once with your real keys.
- **Real voices and the microphone.** Headless Chrome has neither. Read-aloud highlighting, the podcast voices and speech-to-text depend on your browser (Chrome and Edge are best; Firefox has no speech-to-text).
- **Flowchart drawing.** Mermaid loads from a CDN, which was blocked on the test machine. Only the "could not be drawn" message was checked, the drawing itself was not.
- **Camera capture on a phone, and Safari on iPhone.**

---

## 3. Findings and fixes

### 3.1 AI service (`gemini-service.js`) and server endpoint (`api/ai.js`, `server/ai-chain.js`)

| Problem | Fix |
| :--- | :--- |
| Output cap of 2,048 tokens plus thinking tokens truncated JSON, silent demo fallback. | Larger budget, small thinking budget, one retry on `MAX_TOKENS`. |
| `gemini-2.5-flash` answers 404 for some keys. | Model chain (now `gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-3.5-flash-lite`), with Grok and Nemotron behind it on the server. |
| Demo fallbacks ignored what you typed or said. | Fallbacks are built from your input. |
| Failures were invisible. | `source` and `fallbackReason` on every result, `describeReason()` for plain-English text, `getStatus()` and a `geminiStatusChanged` event. |
| Key lookup via `__ENV__` / `process.env` in the browser could never work, so the README claim "`.env` is detected automatically" was false. | Removed. The browser reads the key from My Brain Profile. `.env` is only for the Vercel proxy (see section 6). |
| The old proxy answered `Access-Control-Allow-Origin: *`. | Same-origin by default, other origins only through `ALLOWED_ORIGINS`. |
| Proxy rate limit trusted a client-supplied address. | Uses the address Vercel itself sets. |
| The old proxy used deprecated 1.5 models and one provider only. | Replaced by `api/ai.js` with the Gemini, Grok, Nemotron chain. Keys go in headers, never in a URL. |

### 3.2 Speech (`speech-engine.js`)

| Problem | Fix |
| :--- | :--- |
| `speakText` never called `onEnd` or `onError`, so audio buttons stayed on "Stop" for ever. | Callbacks fire exactly once, on end, stop or error. |
| Every spoken line emitted the reader's global events. | Separate channels: reader, aux, word, podcast. |
| Hearing a dictionary word did not pause the lesson reader. | It pauses the reader and resumes it afterwards. |
| Podcast events were dropped by the listener registry. | Fixed. |
| The two podcast hosts differed only by pitch. | Picks two different voices where the device has them, and falls back to pitch only when it has just one. |
| Speech-to-text returned only the newest chunk, losing earlier sentences. | Returns the full transcript for the session. |
| Chrome stops long speech after about 15 seconds. | Text is spoken sentence by sentence. |
| `speechSynthesis.pause()` is unsupported on Android. | Pause is a cancel plus resume from the current word. |

### 3.3 Reader (`reader-tools.js`)

| Problem | Fix |
| :--- | :--- |
| **Security: bionic and word HTML was not escaped (script injection from scanned or pasted text).** | Everything is escaped before it reaches the page. |
| Words with accents or non-English letters broke. | Unicode-aware word handling. |
| Syllable splitter gave poor results. | Better rules (for example `little` becomes `lit·tle`, `resistance` becomes `re·sis·tance`). |
| Every word was a tab stop (about 400 on one lesson). | The text is one tab stop. Arrow keys move between words and Enter opens the dictionary. |
| Dictionary used italics and undefined CSS variables. | Rewritten with the new design tokens, no italics. |
| Click and double-click both opened the dictionary. | One click opens it once. |
| Dictionary knew only 18 words and gave no hint about every other word. | The built-in list is unchanged (18 words). Any other word now shows its sound chunks, hears it slowly, and says plainly that the meaning needs AI. With AI connected, the Hinglish and English meaning is looked up. |

### 3.4 App shell (`app.js`, `index.html`)

| Problem | Fix |
| :--- | :--- |
| Custom lessons re-rendered Photosynthesis. | They render their own text. |
| Scanned and voice lessons were lost on reload. | Saved, with a Delete lesson button. |
| Bionic and syllable choices were not remembered. | Saved in the brain profile. |
| A filename hack matched "RAM" and "Terna". | Removed. |
| The demo scan image was sent to Gemini. | Demo images are handled offline. |
| Scan image type was always assumed JPEG. | Real type is detected. |
| Profile changes previewed live were not reverted on cancel. | Reverted. |
| `alert()` and `confirm()` everywhere, no focus trap. | In-page dialogs with focus trap, Escape and focus return. |
| App shortcuts (`#panelCreate` and so on) did nothing. | Hash links switch tabs. |

### 3.5 Creative studio (`creative-studio.js`)

| Problem | Fix |
| :--- | :--- |
| Ctrl+Z and Ctrl+Y were hijacked on the whole page. | Only on the Create tab, and never inside a text box. |
| "Save to Notes" saved, but there was no way to see the notes. | New **Saved reports** window: open, read aloud, copy, delete. Saving twice updates the same report. |
| When Gemini failed, an unrelated rainwater report appeared as if it were yours. | Shows your own content, clearly labelled, with the reason. |
| Markdown lists produced one `<ul>` per item. | Proper grouped lists. |
| Eraser did not start a fresh path, undo kept full-size images in memory. | Fixed. Undo keeps 30 compressed steps. |
| Sketch was sent to Gemini at full size and a sketch was required. | Shrunk to 1,024 px, and voice-only or sketch-only works. |
| Speech-to-text replaced earlier words. | Appends to what is already in the box. Typing stops the microphone so it cannot overwrite your edit. |
| Mouse-only drawing, blurry on sharp screens. | Pointer events (mouse, touch, pen) and a HiDPI canvas. |
| Board colour changed with the theme, so dark ink vanished in dark mode. | The board is always warm paper (never pure white). |

### 3.6 Brain gym (`brain-gym.js`)

| Problem | Fix |
| :--- | :--- |
| Audio buttons stuck on "Stop". | Fixed (same cause as 3.2). |
| Viva badge text said 9.5 or above but the code used 9 or above. | Code and text now agree. |
| Sand tracer counted only mouse-move segments and was not reset per letter, so scribbles passed. | Real check: how much of the letter you covered and how much of your trail stayed on it. A scribble fails. |
| Traced letters were forgotten on reload. | Saved. |
| Sand particles never faded and the animation loop ran for ever. | Particles fade, loop stops when idle. |
| Mouse only, blurry on sharp screens. | Pointer events and HiDPI. |
| Offline viva and lateral marks looked like AI marks. | Labelled "offline estimate, not an AI review". |

### 3.7 Look, CSS and HTML

| Problem | Fix |
| :--- | :--- |
| `.modal-card` was never defined, `animation: spin` had no keyframes, `--accent-red` was undefined. | Replaced by a single new stylesheet. |
| No visible keyboard focus, no reduced-motion support. | `:focus-visible` rings and `prefers-reduced-motion` handling everywhere. |
| Shadows used pure black. | Tinted shadows, no pure black or white anywhere. |
| Emoji used as interface icons. | One SVG icon set. (Emoji that are part of lesson content, such as the key takeaways, were left alone.) |
| Documents disagreed with the code (theme colours, line widths, class names, dictionary speed). | `FEATURES_AND_WORKINGS.md` corrected. |

### 3.8 Service worker, manifest, hosting

| Problem | Fix |
| :--- | :--- |
| Cache name never changed, so users could see an old version for ever. | Versioned cache, deleted on update. App files load network first (4 second limit), fonts and icons stale-while-revalidate. |
| The AI health check was cached. | `/api/` and Google's API are never cached. |
| Fonts were not reliably available offline. | Fonts and Mermaid are cached on first use. |
| `Permissions-Policy: camera=self` is invalid syntax. | `camera=(self), microphone=(self)`. Deprecated `X-XSS-Protection` removed. |
| Manifest shortcuts and icon purpose. | Working shortcuts, separate maskable icon, new logo in SVG and PNG. |
| Font `@import` inside the CSS blocked painting. | Moved to `<link>` tags in the page head. |

---

## 4. The new look: "Marker and Margin"

- **One highlighter colour.** A single marker yellow means "you are here": the active tab, the word being read aloud, the reading ruler, the break timer.
- **Calm by default.** Sky theme is the default (soft blue-grey). The other themes are cream, soft yellow, mint and dark comfort.
- **Layout.** A slim rail on the left for desktop (Home, Read, Create, Brain gym), a bottom bar on phones. Content is limited to a 65-character line.
- **BDA rules kept.** No pure white or black, left-aligned text, letter spacing 0.12em or more, word spacing 0.25em or more, line height about 1.85, sentence case, no italics, no underline for emphasis, Lexend or OpenDyslexic, a 20-minute non-numeric study pacer and a 2-minute breathing break.
- **Logo.** Your gradient "M" mark and MindForge wordmark (version 2.2). Version 2.0 used an indigo tile with a lowercase "m" on a marker-yellow swipe; that is gone.

---

## 5. Things you should know

- The default theme changed from cream to sky. Anyone who already saved a theme keeps theirs.
- `api/gemini.js` (the old one-provider proxy) was replaced by `api/ai.js` and deleted.
- `presentation.html`, `video-explainer.html`, `PRESENTATION_SCRIPT.md` and `VIDEO_SCRIPT_AND_CHAPTERS.md` were not part of the files you sent, so they were not changed. `PLAN.md` is the original planning document and was left as it was (it still mentions the old stylesheet name).
- `scratch/check-lessons.ps1` was a developer script and is not in this package.
- Your `.env` was not supplied and was not asked for. No key appears anywhere in this package.
- No extra software was installed while making these changes.

## 6. Where to put the keys

Never paste a key into chat, a screenshot, an issue or a commit. If one leaks, delete it in the provider's dashboard and make a new one.

1. **On your computer:** open the `.env` file that is already in the project folder (if it is missing, copy `.env.example` to `.env`), paste your keys after `GEMINI_API_KEY=`, `XAI_API_KEY=` and `NVIDIA_API_KEY=`, then run `node dev-server.js` and open http://localhost:3000. Leave any provider's key empty to skip it.
2. **On Vercel:** add the same three names under Project Settings, Environment Variables, then redeploy. Optional settings (provider order, model names, time limits) are listed in `.env.example`.
3. **Optional, for students:** a personal Gemini key in My Brain Profile, used only as a last resort.
