# MindForge V3 — Adaptive Focus Engine Release Report & Troubleshooting Guide (Phase 6)

**Version:** 3.0.0  
**Status:** Phases 0–6 implemented and verified by automated test suite (`npm test`)

---

## 1. Feature Summary & Architecture Map

| Module | File | Responsibility |
| :--- | :--- | :--- |
| Local Decision Engine | `scripts/focus-engine.js` | Pure deterministic state machine (`disabled`, `observing`, `temporarily_unavailable`, `possible_disengagement`, `suggestion_shown`, `cooldown`) with grace periods, settling window, cooldowns, and session caps. Zero network calls. |
| Storage & Preferences | `scripts/storage.js` | Extends existing `mindforge_brain_profile` with normalized `focus` and `privacyConsent` fields. Safe migration preserves all existing user data and defaults to Mode A (`browser`) + `ask`. |
| Mode A & Orchestration | `scripts/focus-signals.js` | Page Visibility API, window focus/blur, coarse in-app interaction timestamps, critical-task/audio suppression, Mode B camera lifecycle hooks, and check-in prompt wiring. |
| Mode B Camera Provider | `scripts/focus-camera.js` | Optional, off-by-default on-device coarse presence provider (`FaceDetector` Tier 1 + local `64×48` luma fallback Tier 2). Requests video-only (`audio: false`), releases all tracks on stop/hide/revocation/unload, and falls back to Mode A on any failure. |
| Intervention & Return Flow | `scripts/focus-intervention.js` | Captures exact tab, lesson, scroll offset, and keyboard focus before opening Brain Break or Mini-Game and restores them on exit. Reuses `#breakModal` and existing Generate tab. |
| Game Content Service | `scripts/focus-game-service.js` | Strict v1.0 JSON schema validator, 7-day LRU `localStorage` cache, privacy-safe Gemini prompt builder via existing `GeminiService.callAI`, and bundled offline fallbacks for 3 templates. |
| Game Template Runner | `scripts/focus-game-runner.js` | Renders 3 prebuilt XSS-safe templates (`multiple-choice`, `concept-match`, `fill-blanks`) using `textContent` only—zero runtime code execution. |
| Indian Privacy & DPDP Notice | `privacy.html` + `#privacyPolicyModal` | Plain-language Privacy Policy aligned with India's Digital Personal Data Protection Act, 2023 (DPDP Act) and IT Act, 2000, including under-18 guardian consent controls and Data Principal rights. |

---

## 2. How to Disable Features Safely (Without Data Loss)

### For Students / Parents / Teachers (In-App)
1. Open **My profile -> 4. Focus & Privacy**.
2. Choose **C. Manual mode** (turns off all automatic browser and camera signals immediately) or set **When MindForge notices possible disengagement** to **Do not interrupt me**.
3. If camera-assisted mode is active, click **Stop camera** in the top bar or in My profile—all camera tracks stop immediately.
4. None of these actions delete reading preferences, saved reports, custom lessons, or badges.

### For Site Administrators (Feature Flag Override)
Before `scripts/focus-engine.js` executes (e.g., in `scripts/boot.js`), you may set:
```js
window.MINDFORGE_FEATURES = {
  adaptiveFocusEnabled: true,          // set false to disable automatic check-ins globally
  cameraModeOptInEnabled: false,       // set false to keep Mode B disabled during staged rollout
  gameGeminiGenerationEnabled: true    // set false to use cached & built-in offline game packs only
};
```

---

## 3. Troubleshooting Camera Permissions (Mode B)

- **Permission denied / blocked:** MindForge automatically falls back to **Mode A (Privacy-first)** so learning is never interrupted. To re-enable later, click the camera/lock icon in your browser's address bar, allow camera access for this site, and click **Start camera-assisted mode** again.
- **Camera in use by another app:** Close video-call or camera apps using the webcam, then click **Start camera-assisted mode** again.
- **Camera turned off when switching tabs:** By design, Mode B releases the camera immediately when the MindForge tab is hidden. Return to the tab and press **Start camera-assisted mode** if you want it back on.
- **Dark room or covered webcam:** Mode B marks the visual signal unavailable rather than falsely flagging distraction.

---

## 4. Release Gates & Unresolved Risks (Pre-Production Checklist)

- [x] Focus & Privacy integrated inside existing `#profileModal` and `mindforge_brain_profile` (zero duplicate stores).
- [x] Mode A is the default; Mode B is off by default and requires explicit activation + pre-permission dialog.
- [x] Manual mode disables automatic monitoring completely.
- [x] Zero camera frames, landmarks, or focus telemetry sent to Gemini, backend, or analytics.
- [x] Games use 3 prebuilt templates and strictly validated JSON data; Gemini never generates executable code.
- [x] Cached and offline fallback game content verified by automated tests.
- [ ] **Manual real-device / webcam usability testing:** Automated tests run in Node.js with mocked MediaStreams; before broad Mode B rollout, test across target desktop and mobile browsers (Chrome, Edge, Safari, Firefox) under normal reading, note-taking, glasses, and varied lighting conditions.
- [ ] **Indian Legal Counsel Review & Placeholders:** Before public launch in India (especially for users under 18), replace the bracketed Data Fiduciary and Grievance Officer placeholders in `privacy.html` with verified organizational details and obtain qualified Indian legal counsel review regarding Section 9 DPDP Act verifiable parental consent requirements.
