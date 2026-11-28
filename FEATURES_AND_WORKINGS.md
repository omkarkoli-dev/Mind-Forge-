# ⚡ MindForge: Complete Features & Architectural Blueprint

> **Official Product Documentation & System Architecture Manual**  
> **Tagline:** *Unburdening the Reader, Unleashing the Visionary*  
> **Target Audience:** Neurodivergent Students (Dyslexia, ADHD), Special Educators, Parents & Developers  
> **Compliance Standard:** British Dyslexia Association (BDA) Style Guide & National Education Policy (NEP 2020)

---

## 📑 Table of Contents

1. [Executive Summary & Core Philosophy](#1-executive-summary--core-philosophy)
2. [High-Level Technical Architecture](#2-high-level-technical-architecture)
3. [Global Systems & Ergonomic Controls](#3-global-systems--ergonomic-controls)
   - [Home: the front page](#3a-home-the-front-page)
4. [Tab 1: Read & Absorb (The Shield)](#4-tab-1-read--absorb-the-shield)
5. [Tab 2: Think & Create Studio (The Sword)](#5-tab-2-think--create-studio-the-sword)
6. [Tab 3: Brain Gym & Viva Arena (Oral Assessment & Spatial IQ)](#6-tab-3-brain-gym--viva-arena-oral-assessment--spatial-iq)
7. [AI Integration: server chain, own-key backup, offline demo](#7-ai-integration-server-chain-own-key-backup-offline-demo)
8. [Security Hardening & Privacy Architecture](#8-security-hardening--privacy-architecture)
9. [Local Execution & Production Deployment](#9-local-execution--production-deployment)

---

## 1. Executive Summary & Core Philosophy

Traditional education measures human intelligence through a single, narrow bandwidth: **2D flat text decoding and written spelling**. For a student with dyslexia, physical reading burns up to **3x more metabolic glucose** in the brain due to visual crowding, scotopic glare, and phonological tracking friction.

MindForge is built on the landmark clinical research of Dr. Brock and Fernette Eide (*The Dyslexic Advantage*). Dyslexia is not a cognitive deficit; it is a brain specialization characterized by longer right-hemisphere neural mini-columns optimized for **Material (3D spatial), Interconnected, Narrative, and Dynamic (M.I.N.D.) reasoning**.

MindForge operationalizes this neuroscience through two complementary pillars:

```text
       ┌─────────────────────────────────────────────────────────────┐
       │                          MINDFORGE                          │
       │        "Unburdening the Reader, Unleashing the Visionary"    │
       └──────────────────────────────┬──────────────────────────────┘
                                      │
            ┌─────────────────────────┴─────────────────────────┐
            ▼                                                   ▼
┌───────────────────────────────┐                   ┌───────────────────────────────┐
│     THE SHIELD (Friction Down) │                   │      THE SWORD (Genius Up)    │
│    "Unburdening the Reader"   │                   │  "Unleashing the Visionary"   │
├───────────────────────────────┤                   ├───────────────────────────────┤
│ • Scotopic Color Overlays     │                   │ • Canvas Whiteboard Sketching │
│ • Bionic Reading Anchors      │                   │ • Voice-Stream Transcription  │
│ • Syllable Splitter (·)       │                   │ • Multimodal Essay Synthesis  │
│ • Focus Reading Ruler Overlay │                   │ • Spelling-Free Oral Viva AI  │
│ • Bimodal Audio Karaoke       │                   │ • Lateral Engineering Arena   │
│ • 2-Host Hinglish Podcasts    │                   │ • Multisensory Sand Tracer    │
│ • 1-Click Concept Flowcharts  │                   │ • Superpower Badges Portfolio │
└───────────────────────────────┘                   └───────────────────────────────┘
```

---

## 2. High-Level Technical Architecture

MindForge is designed as a **zero-marginal-server-cost**, client-side Progressive Web App (PWA). It requires no paid databases, runs completely in modern browsers, and works seamlessly even on low-end hardware and offline environments.

```text
┌──────────────────────────────────────────────────────────────────────────┐
│                         CLIENT BROWSER (EDGE PWA)                        │
├──────────────────────────────────────────────────────────────────────────┤
│                                                                          │
│  ┌──────────────────────┐  ┌──────────────────────┐  ┌────────────────┐ │
│  │   BDA Theme Engine   │  │   Web Speech API     │  │  HTML5 Canvas  │ │
│  │ • 5 Scotopic Colors  │  │ • TTS (Word Tracking)│  │ • Whiteboard   │ │
│  │ • Lexend / Dyslexic  │  │ • Speech Recognition │  │ • Sand Tracer  │ │
│  └──────────────────────┘  └──────────────────────┘  └────────────────┘ │
│                                                                          │
│  ┌──────────────────────┐  ┌──────────────────────┐  ┌────────────────┐ │
│  │   Storage Service    │  │  Service Worker PWA  │  │ Mermaid.js CDN │ │
│  │ • Brain Profile      │  │ • sw.js Cache First  │  │ • Strict Mode  │ │
│  │ • Study Stats/Badges │  │ • Offline Assets     │  │ • Flowcharts   │ │
│  └──────────────────────┘  └──────────────────────┘  └────────────────┘ │
│                                                                          │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │
                  ┌──────────────────┴──────────────────────────┐
                  ▼                                             ▼
┌───────────────────────────────────────┐        ┌───────────────────────────────┐
│  1. SERVER MODE (preferred)           │        │  2. OWN-KEY BACKUP            │
│     POST /api/ai  (api/ai.js)         │        │     (only if 1 is missing     │
├───────────────────────────────────────┤        │      or every provider failed)│
│ • Owner's keys in environment vars    │        ├───────────────────────────────┤
│ • Validation, size limits, CORS       │        │ • Student's own Gemini key    │
│ • 30 requests/minute per visitor      │        │ • x-goog-api-key header       │
│ • Keys never reach the browser        │        │ • Calls Google directly       │
└──────────────────┬────────────────────┘        └───────────────┬───────────────┘
                   ▼                                             │
┌───────────────────────────────────────┐                        │
│  PROVIDER CHAIN  (server/ai-chain.js) │                        │
│   Gemini (3 models)                   │                        │
│     └─ fails ──▶ Grok (xAI)           │                        │
│                    └─ fails ──▶ NVIDIA│                        │
│                                Nemotron                        │
│  Vision OCR • Podcast • Reports •     │                        │
│  Oral viva • Lateral marking          │                        │
└──────────────────┬────────────────────┘                        │
                   └──────────────────────┬──────────────────────┘
                                          │ (no AI available, or all failed)
                                          ▼
             ┌─────────────────────────────────────────────────┐
             │            SMART DEMO FALLBACK SUITE            │
             │  Offline Lessons • Audio Dialogues • Rubrics    │
             └─────────────────────────────────────────────────┘
```

---

## 3. Global Systems & Ergonomic Controls

### 3.1 Anti-Burnout Pacer Engine
- **The Science:** Dyslexic readers experience optical fatigue and cognitive saturation within 20 minutes of continuous decoding.
- **The Implementation:** A smooth, calm, non-ticking progress bar spans the top of the header. It quietly monitors session focus minutes without anxiety-inducing digital clocks.
- **The Restorative Break:** At the 20-minute threshold, MindForge prompts a **2-Minute Anti-Burnout Brain Break**:
  - **3D Spatial Breathing Orb:** An expanding/contracting visual guide that guides the student through diaphragmatic breathing (*4s inhale, 4s hold, 4s exhale*).
  - **20-20-20 Rule Guidance:** Instructs the student to focus on an object 20 feet away for 20 seconds to relax ciliary eye muscles.
  - Automatically logs focus minutes and breaks taken into `StorageService`.

### 3.2 "My Brain Profile" Calibration Engine
Accessible via the **⚙️ My Brain Profile** button in the header, allowing students to calibrate their personal visual comfort settings:
1. **Scotopic Theme Overlays:**
   - **Warm Cream (`#EFE9D8`):** Neutralizes harsh blue-white glare.
   - **Soft Yellow (`#F6EDC4`):** Gentle yellow tint that many readers find calms letter movement.
   - **Cool Mint (`#DFEDE2`):** Soft green that reduces glare and visual fatigue.
   - **Calm Sky (`#E2EBF3`, the default):** Soft blue-grey, comfortable for long reading sessions.
   - **Dark Comfort (`#1E2330`):** Night-time low-luminescence mode.
2. **BDA Typography Calibration:**
   - **Font Switcher:** Toggle between **Lexend** (hyper-legible geometric font designed to prevent optical crowding) and **OpenDyslexic** (weighted bottom gravity preventing mental rotations).
   - **Dynamic Sliders:** Real-time controls for Font Size (16–26px), Letter Spacing (0.08–0.25em), Word Spacing (0.15–0.45em), and Line Height (1.5–2.4).
   - **Live Typography Preview Box:** Real-time rendering of test sentences as sliders move.
3. **API Key & Data Protection Manager:**
   - User-supplied Google Gemini key input with visibility toggle.
   - **🔒 Clear API Key & Wipe Local Data:** A one-click nuclear privacy button that purges `localStorage`, `sessionStorage`, and Service Worker caches with confirmation.

### 3.3 Quick Dyslexia Transformer Toolbar
Located directly under the navigation bar for instant 1-click toggling during reading:
- Quick theme swatch circles.
- Bionic reading switch.
- Syllable splitter switch.
- Focus reading ruler toggle.
- Font family toggle (`Lexend` &harr; `OpenDyslexic`).

---

## 3A. Home: the front page

The site opens on Home (the `panelHome` section). It exists so a student lands somewhere calm with one obvious thing to do, instead of dropping straight into a lesson.

- **Greeting and main button.** The greeting follows the time of day. The big button says "Start the sample lesson" on a first visit and "Continue reading" afterwards, and shows the name of the lesson that is loaded. "Returning" means a lesson or a stat was saved on this device before this visit.
- **Brand.** The gradient "M" mark is drawn once as an SVG symbol (`#mf-mark`) and reused in the rail and header. The Home hero has its own copy so its two halves can slide together once when the page loads (the animation is skipped when the device asks for reduced motion). The header wordmark is live text, so it follows the theme.
- **Your own material.** Scan a page, ask by voice and paste notes switch to Read and press the real button, so the same dialogs open.
- **Three spaces.** Read, Create and Brain gym rows. Each is a plain button that switches space and moves keyboard focus to the start of the page.
- **Progress.** Reads `StorageService.getStats()` and the badge list. `incrementStat` now fires `mindforge:statschange`, so the numbers update if a break or viva finishes while Home is open. Nothing leaves the device.
- **Next step.** One suggestion, chosen in order: sample lesson (first visit), oral viva, a sketch report, a first badge, then another lesson.
- **AI status.** One sentence that uses the same status as the header chip (`GeminiService.getStatus()`), so the two can never disagree.
- **Addresses.** Home has no hash. Other spaces use `#read`, `#create` and `#gym`, which match no element id, so the browser never jumps on load. Older `#panelRead` style links still work.

---

## 4. Tab 1: Read & Absorb (The Shield)

Tab 1 is engineered to eliminate the friction of decoding curriculum text and academic materials.

### 4.1 BDA-Compliant Reader Canvas
- Enforces strict left alignment (`text-align: left`). Justified text is strictly prohibited to eliminate "rivers of white space" that disorient dyslexic eye tracking.
- Implements maximum line width of `65ch` so the eye does not get lost jumping between lines.
- Pure `#FFFFFF` and `#000000` are completely purged from the styling engine.

### 4.2 Bionic Reading Engine (`scripts/reader-tools.js`)
- Algorithmic text parser that identifies word boundaries and bolds the initial 40% of every word (`Pho` in *Photosynthesis*, `pro` in *process*).
- Serves as an optical anchor for the brain's saccadic eye movements, pulling the gaze forward before the eye can hesitate or invert characters.

### 4.3 Syllable Splitter (`scripts/reader-tools.js`)
- Scans words of 7 or more characters and checks them against common prefixes (`photo-`, `chlor-`, `inter-`, `trans-`) and suffixes (`-tion`, `-ment`, `-ology`, `-ness`).
- Inserts middle typographical dots (`·`) into long polysyllabic vocabulary (*Pho·to·syn·the·sis*, *En·vi·ron·ment*), reducing phonological decoding anxiety.

### 4.4 Focus Reading Ruler Overlay
- A cursor-tracking optical guide consisting of a semi-opaque top mask, a transparent highlighted reading bar, and a semi-opaque bottom mask.
- Follows the user's mouse pointer or touchscreen finger Y-coordinate with zero jitter, anchoring visual attention exclusively to the line currently being read.

### 4.5 Bimodal Audio Karaoke Engine (`scripts/speech-engine.js`)
- Utilizes browser-native `window.speechSynthesis`.
- **Word-Level Boundary Highlighting:** Hooks into the native speech engine's `onboundary` event to highlight the spoken word with the marker colour (`.karaoke-word.active-word`) in real-time as the audio plays.
- Provides Play, Pause, Resume, Stop controls and speed chips (**0.75x Slow Comfort**, **1.0x Normal**, **1.25x Brisk**).

### 4.6 Tap-to-Hinglish Visual Dictionary
- Clicking a word in the reader (or focusing it with the arrow keys and pressing Enter) opens a modal:
  - Large syllable chunks breakdown.
  - Emoji icon anchor (for words in the built-in dictionary).
  - Phonetic pronunciation guide (`/foh-toh-sin-thuh-sis/`).
  - **Aasan Hinglish Mein Matlab:** A simple, culturally relatable explanation in Hinglish.
  - Simple English definition and contextual example sentence.
  - **Hear it slowly:** Pronounces the word at 0.65x speed. The lesson read-aloud is paused while it plays.

### 4.7 📷 Textbook Page Scanner (Gemini Vision OCR)
- Students upload a photo or page scan of their physical school textbook (JPEG, PNG, WebP up to 8 MB; big photos are shrunk before upload).
- Gemini Vision extracts the academic text, strips away confusing typography, summarizes any diagrams/charts found on the page, and loads the cleaned lesson directly into the BDA Reader.
- Includes a built-in interactive demo sample (Class 9 Biology Chloroplast diagram).

### 4.8 🎤 Voice Topic Search
- Students tap the large microphone button and speak a curriculum topic in Hinglish or English (*"Photosynthesis kya hota hai?"* or *"Explain Ohm's Law"*).
- Gemini generates a complete, structured 4-paragraph lesson with bullet points, podcast dialogue, and flowchart syntax on the fly.

### 4.9 🎧 2-Person Hinglish Podcast Player
- Converts dry academic topics into an engaging, dramatized conversation between two relatable personas:
  - **👦 Aarav (Student):** Asks curious, intuitive questions in natural Hinglish.
  - **👩‍🏫 Riya (Mentor):** Explains scientific and historical mechanisms using everyday Indian physical analogies (cricket pitches, kitchen pressure cookers, water pipes).
- Uses dual-voice pitch modulation to create distinct audio voices. Clicking any dialogue bubble jumps the audio player to that exact line.
- Includes a **✨ AI Script** button to generate custom podcast dialogues for any textbook text.

### 4.10 🧠 1-Click Visual Flowchart (Mermaid.js)
- Converts lesson concepts into an interactive, spatial cause-and-effect flowchart using Mermaid.js syntax (`graph TD`).
- Nodes feature emoji visual labels and soft pastel color styles.
- Features interactive viewport controls: **Zoom In (`+`)**, **Zoom Out (`-`)**, **Reset Zoom**, and a **`</>` Code** toggle.

---

## 5. Tab 2: Think & Create Studio (The Sword)

Tab 2 is where the student transforms from a struggling reader into an engineering innovator.

```text
┌────────────────────────────────────────────────────────────────────────┐
│                        THINK & CREATE PIPELINE                         │
├────────────────────────────────────────────────────────────────────────┤
│                                                                        │
│   [ Tactile Canvas Sketch ]       +      [ Spoken Stream of Thought ]  │
│    (Draw components, arrows,               (Talk in natural Hinglish   │
│     circuits, water pipes)                  explaining the invention)  │
│                │                                      │                │
│                └──────────────────┬───────────────────┘                │
│                                   ▼                                    │
│                 ┌───────────────────────────────────┐                  │
│                 │   Gemini multimodal     │                  │
│                 │   Spatial & Linguistic Synthesis  │                  │
│                 └─────────────────┬─────────────────┘                  │
│                                   ▼                                    │
│                 ┌───────────────────────────────────┐                  │
│                 │    TOP-GRADE ACADEMIC ARTIFACT    │                  │
│                 ├───────────────────────────────────┤                  │
│                 │ • 1. Executive Summary            │                  │
│                 │ • 2. Engineering Mechanism        │                  │
│                 │ • 3. Scientific Principles        │                  │
│                 │ • 4. Environmental Impact         │                  │
│                 │ • 5. 3-5 Core Concept Bullets     │                  │
│                 │ • 6. Practical Upgrade Ideas      │                  │
│                 └───────────────────────────────────┘                  │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘
```

### 5.1 Interactive HTML5 Canvas Whiteboard
- Responsive drawing canvas equipped with:
  - **Color Palette:** Indigo Blueprint, Amber Energy, Emerald Eco, Rose Alert, Slate Dark.
  - **Stroke Thickness:** Fine (2px), Medium (4px), Bold (8px).
  - **Tools:** Freehand Pencil, Eraser, Geometric Rectangle, Geometric Circle, Connector Arrow.
  - **History & Canvas State:** Undo and redo (`Ctrl/Cmd+Z`, `Ctrl+Y`, only on the Create tab and never while typing in a text box), 30 steps, and a 1-click canvas wipe.

### 5.2 "Speak Idea While Sketching" Mic Stream
- Students activate the microphone while drawing. Using `webkitSpeechRecognition`, their spoken explanation is transcribed into an editable idea box in real time.
- Supports both English and conversational Hinglish.
- Includes a **Sample Idea** button (*Smart Rooftop Rainwater & Solar Micro-Harvester*) for testing without a microphone.

### 5.3 ✨ Turn Sketch + Voice into Masterpiece
- Exports the canvas drawing as a base64 PNG and bundles it with the transcribed spoken text.
- Gemini multimodal analyzes both spatial geometry and verbal logic to produce:
  - **Structured Academic Submission:** Written in clean, publication-ready Markdown (Executive Summary, Mechanism, Principles, Impact, Conclusion).
  - **Key Conceptual Takeaways Grid:** 3 to 5 highlighted concept cards.
  - **Real-World Engineering Upgrades Grid:** Practical ideas to elevate the project (IoT sensors, float switches, moisture probes).

### 5.4 Export & Audio Tools
- **🔊 Read My Generated Essay:** High-fidelity TTS playback of the generated report.
- **📋 Copy Text:** One-click clipboard copy of the report, bullets, or upgrades.
- **💾 Save to Portfolio:** Stores the masterpiece in `localStorage` (`mindforge_saved_masterpieces`).

---

## 6. Tab 3: Brain Gym & Viva Arena (Oral Assessment & Spatial IQ)

Tab 3 shifts the testing paradigm away from written spelling exams to oral mastery and tactile spatial exercises.

### 6.1 🗣️ "Teach the AI" (Oral Viva Mode)
- **The Philosophy:** Dyslexic students frequently score 40% on written exams despite understanding 95% of the conceptual mechanics. In Oral Viva Mode, they prove mastery verbally.
- **Topics Selection:** Pre-loaded curriculum viva prompts (e.g. *Photosynthesis for a 10-Year-Old*, *Indus Valley Drainage Systems*, *Gravity & Planetary Orbits*, *Ohm's Law Water Pipe Analogy*).
- **The Evaluation Rubric (Gemini Flash):**
  - **Zero Deductions** for spelling, grammar slips, stuttering, or colloquial Hinglish phrasing.
  - Evaluates **100% on conceptual understanding, cause-and-effect reasoning, and creative analogies**.
  - Generates a **Conceptual Score out of 10** (typically generous 8.5–10 for strong logic).
  - Outputs a **Strengths List** celebrating their insights, a warm **Friendly Hinglish Pro-Tip**, and enthusiastic **Spoken Audio Feedback** (*"Shaabaash! Aapka conceptual grasp zabardast hai..."*).

### 6.2 🧩 "Fix the Broken System" (Lateral Thinking Arena)
- **The Philosophy:** Dyslexic minds excel at seeing 3D physical blockages and designing creative passive fixes (Indian *Jugaad*).
- **Visual Engineering Puzzles:** Real-world problem scenarios presented with SVG schematics:
  - *The Jammed Grain Silo Gravity Chute:* Grain jamming at a sharp 90-degree bend.
  - *The Clogged Siphon Irrigation Canal:* Siphon tubes clogged by floating weed debris.
  - *Desert Solar Panel Dust Accumulator:* Fine dust blocking rooftop panels without water supply.
- **Superpower Badges:** Students speak their solution and unlock collectible trophies:
  - **3D Spatial Architect 🏆**
  - **Jugaad Systems Innovator 🛠️**
  - **Mechanical Systems Genius ⚙️**
  - **Interconnected Mind 🧠**

### 6.3 ✍️ Multisensory Sand & Glow Letter Tracer
- **The Problem:** Phonological dyslexia often leads to mirror confusion between letters **'b' vs 'd'** and **'p' vs 'q'**.
- **The "b-e-d Thumbs Trick":** An interactive visual guide demonstrating how thumbs up on both hands spell out the word **"b - e - d"** (Left hand forms 'b', right hand forms 'd'). Includes an audio pronunciation explanation.
- **Glowing Particle Sand Canvas:**
  - Tactile HTML5 canvas with a sand-dune aesthetic.
  - As the student traces with a mouse or finger, glowing golden particles emit along the stroke path with realistic physics and stroke fading.
  - Guides students with directional dashed lines and letter stencils.
  - Recites phonetic audio rhymes for each letter:
    - *'b': "Bat comes down, then around the ball!"*
    - *'d': "First draw the round doorknob, then the tall door!"*
    - *'p': "Draw the pencil down into the dirt, then make the popcorn pop!"*
    - *'q': "Draw the round queen face, then give her hair a little curl!"*
- **Trace Check & Sand Wipe:** Validates stroke completion with a celebration sound and a tactile sand-wipe particle clear.

### 6.4 🏆 Superpower Trophy Wall
- Displays all unlocked badges, viva scores, and traced letter mastery counts stored persistently in `StorageService`.

---

## 7. AI Integration: server chain, own-key backup, offline demo

MindForge asks three things in order, so it stays useful when a provider fails.

### 7.1 Path A: the site's server chain (`api/ai.js`, `server/ai-chain.js`)
- On startup the app does a GET on `/api/ai`. If the server has at least one provider key, all AI calls go there (one POST per request). Students need no key.
- The owner's keys are environment variables (`GEMINI_API_KEY`, `XAI_API_KEY`, `NVIDIA_API_KEY`), set in Vercel or in a git-ignored `.env` that `dev-server.js` reads. They never reach the browser, never appear in a URL, are never returned by the endpoint and are redacted from error text.
- The chain tries Gemini (`gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-3.5-flash-lite`), then Grok (`grok-4.20-0309-non-reasoning`, and `grok-4.6` for photos and sketches), then NVIDIA Nemotron (`nvidia/nemotron-3.5-super-vl-120b-a12b`). The order and the model names can be changed with environment variables (`.env.example`).
- Failure handling: a rejected key skips that provider and rests it for 10 minutes; a removed model goes to the next model; quota or rate limit goes to the next model and then the next provider; a safety block goes to the next provider; a 400 caused by an optional setting is retried once without it; a cut-off answer is retried once with twice the budget and no thinking; timeouts are 25 seconds per attempt and 50 seconds overall.
- If the answer comes back but the app cannot read it (cut-off JSON, not a chart), the browser asks again with that provider excluded, so another provider gets a turn.
- Every result carries `source: 'ai'`, `provider`, `providerLabel` and `model`, and the interface says "Written by Grok", "Reviewed by NVIDIA Nemotron" and so on. Saved reports keep their provider.
- Photos larger than about 1.5 MB are shrunk in the browser (JPEG, up to 2,000 px) before upload, because the server accepts about 4 MB.
- The profile **Test connection** button reports which provider answered and why earlier ones did not.
- In-memory rate limit: 30 requests a minute per visitor (`AI_RATE_PER_MINUTE`). Browsers may call the endpoint from other sites only if listed in `ALLOWED_ORIGINS`.
- Grok and Nemotron cannot be called from a browser (their APIs do not allow it), which is why the chain lives on the server.

### 7.2 Path B: the student's own Gemini key (optional backup)
- A student can save a free Gemini key in **My Brain Profile** (the browser app does not read `.env` files). It is used only when the site has no server keys, or when every server provider failed.
- `scripts/gemini-service.js` then calls `https://generativelanguage.googleapis.com/v1beta/models/<model>:generateContent` directly, trying the same three Gemini models. The key goes **only in the `x-goog-api-key` header**.
- Thinking tokens count towards the output limit, so each request asks for a small thinking budget and a large output budget, with one retry on `MAX_TOKENS`.
- Client-side rate limit: at least 2 seconds between AI calls.

### 7.3 Path C: Smart Offline Demo Mode (no AI needed)
- If no AI is available (no server keys, no own key, or every provider failed), MindForge falls back to built-in curriculum data from `scripts/demo-data.js`, built from the student's own input where possible:
  - Pre-computed textbook scan (Chloroplast structure).
  - Voice discovery lessons (Photosynthesis, Indus Valley, gravity, Ohm's Law, computer RAM).
  - A sample solar-harvester project blueprint.
  - Viva rubrics and lateral thinking solutions.
  - Every offline answer is labelled "offline", never "AI", and says why AI was not used.

---

## 8. Security Hardening & Privacy Architecture

MindForge is fortified against injection, data theft, and quota exhaustion:

| Security Vector | Implementation Detail |
| :--- | :--- |
| **API Key Protection** | Owner keys live only in server environment variables. Header-only authentication (`x-goog-api-key`, `Authorization: Bearer`), no `?key=` in URLs, key-like text redacted from errors, health check shows provider names only. |
| **Content Security Policy (CSP)** | Strict `<meta http-equiv="Content-Security-Policy">` in `index.html` restricting scripts, fonts, styles, and connect origins to `'self'`, Google Fonts, jsDelivr, and Google's Gemini API (for the optional own key). Grok and Nemotron are called by the server, never by the browser. |
| **XSS & DOM Sanitization** | All dynamic HTML interpolations (OCR text, user transcripts, AI reports) are sanitized via `escapeHtml()` with entity replacement (`&`, `<`, `>`, `"`, `'`). |
| **Mermaid Security** | Initialized with `securityLevel: 'strict'` to prevent malicious script execution inside flowchart diagram nodes. |
| **Upload Hardening** | `GeminiService.validateImageFile()` allows photos up to 8 MB and whitelists MIME types to `image/jpeg`, `image/png`, and `image/webp`. Big photos are shrunk before upload, and the server re-checks type, base64 and size. |
| **Local Data Wipe** | `StorageService.wipeAllLocalData()` clears all `mindforge_*` keys, `sessionStorage`, and Service Worker cache entries in one action. |

---

## 9. Local Execution & Production Deployment

### 9.1 Running Locally
The app has no build step. The local server needs only Node 18 or newer and no packages:

```bash
cp .env.example .env     # paste your own keys into .env (git-ignored, never served)
node dev-server.js       # or: npm start
```

Open `http://localhost:3000` in Chrome, Edge, or Brave. The console lists which providers have a key. The server runs the same `/api/ai` handler that Vercel runs, so the Gemini, Grok, Nemotron chain behaves the same locally and in production. A plain static server (`python3 -m http.server`) also works, but then there is no `/api/ai`, so the app runs in offline demo mode (or with a student's own Gemini key).

Run the automated tests with `npm test`. They use fake providers, so no keys or internet are needed.

### 9.2 Deploying to Production (Vercel)
The project includes [`vercel.json`](vercel.json) with the security headers and a 60 second limit for the AI function, and a `.vercelignore` that keeps `.env` out of deploys:

```bash
# Using Vercel CLI:
npx vercel
```
Or connect your GitHub repository to [Vercel](https://vercel.com) and add `GEMINI_API_KEY`, `XAI_API_KEY` and `NVIDIA_API_KEY` under **Project Settings > Environment Variables**, then redeploy. Any provider can be left out. Optional settings are listed in `.env.example`.

### 9.3 Installing as a Standalone App (PWA)
1. Open the website over `https://` (or `http://localhost:8080`).
2. Click the **Install MindForge** icon in your browser address bar.
3. MindForge now runs in an isolated, distraction-free native desktop/mobile window with offline caching.

---

## 📄 File Map

```text
dyslexia-app/
├── index.html               <- Main single-page web app with strict CSP & BDA layout
├── manifest.json            <- PWA manifest (name, colors, icons, display mode)
├── sw.js                    <- PWA Service Worker for offline asset caching
├── vercel.json              <- Vercel deployment config with security HTTP headers
├── .env.example             <- Placeholder template (real .env stays on your machine, ignored by Git)
├── .gitignore               <- Excludes secrets, node_modules, build outputs, and logs
├── README.md                <- Quick-start guide and key setup instructions
├── PLAN.md                  <- 7-phase master execution plan & directives
├── FEATURES_AND_WORKINGS.md <- (This file) Complete technical & feature documentation
├── PRESENTATION_SCRIPT.md   <- 5-presenter pitch script with timings and Q&A battlecard
├── presentation.html        <- 18-slide interactive pitch deck web application
├── video-explainer.html     <- 5-minute 1080p explainer video player & MP4 recorder
├── VIDEO_SCRIPT_AND_CHAPTERS.md <- Complete 5-minute timeline and narration script
├── api/
│   └── gemini.js            <- Production serverless proxy for Google Gemini API
├── styles/
│   └── mindforge.css        <- Design system: BDA typography, 5 colour themes, layout, components
└── scripts/
    ├── app.js               <- App orchestrator, modal controllers, and event router
    ├── storage.js           <- Brain profile settings, stats, and local wipe engine
    ├── boot.js              <- Applies saved theme and text settings before first paint
    ├── ui.js                <- Toasts, confirm dialog, modal focus trap, SVG icons
    ├── gemini-service.js    <- Gemini client: model chain, retries, honest demo fallback, rate limiter
    ├── reader-tools.js      <- Bionic reading, syllable splitter, ruler, and dictionary
    ├── speech-engine.js     <- Web Speech API engine (TTS karaoke & speech recognition)
    ├── creative-studio.js   <- HTML5 canvas whiteboard & sketch-to-essay synthesis
    ├── brain-gym.js         <- Oral viva examiner, lateral arena & sand tracer
    └── demo-data.js         <- Offline curriculum lessons, podcasts, and rubrics
```

---
*Built with ❤️ for neurodivergent minds everywhere. Designed to the standards of the British Dyslexia Association.*
