# MindForge V3 — Mode B On-Device Camera Privacy & Library Architecture (Phase 3)

## 1. Library & Technology Evaluation

Before adding any external dependency for Mode B, we evaluated browser-compatible options against MindForge's architecture (zero-build vanilla JS PWA, strict CSP without `'wasm-unsafe-eval'`, offline-first service worker, and low-powered student devices):

| Option | Bundle / Download Size | License | CSP & Offline Impact | Verdict |
| :--- | :--- | :--- | :--- | :--- |
| `@mediapipe/tasks-vision` (Face Landmarker) | ~10–14 MB (JS + WASM + `.task` model) | Apache-2.0 | Requires `'wasm-unsafe-eval'` in CSP and CDN model downloads; heavy on budget mobile devices. | Deferred for optional future opt-in; not bundled by default to avoid relaxing CSP or inflating load size. |
| Native Browser `FaceDetector` API (Shape Detection) | **0 KB** (built into browser) | Browser native | Zero CSP changes, hardware-accelerated, works 100% offline, returns bounding box only (no facial landmarks or embeddings). | **Selected (Tier 1)** wherever supported by the browser. |
| Local Downscaled Luma/Contrast Presence Estimator (`scripts/focus-camera.js`) | **~3 KB** (pure JS) | Project internal | Zero CSP changes, works 100% offline across Chromium, Firefox, and Safari, processes only an in-memory `64×48` canvas cleared immediately after each 1.5s sample. | **Selected (Tier 2 fallback)** so Mode B works reliably offline without external downloads. |

## 2. Strict Privacy Guarantees

1. **Off by default:** Mode A (`browser`) is the default for all new and migrated users. Selecting the Mode B card in My Profile does **not** call `getUserMedia`.
2. **Explicit activation + pre-permission notice:** Camera access is requested only after the student clicks **Start camera-assisted mode** and confirms the pre-permission dialog (`#cameraConsentModal`), with video-only constraints (`audio: false`).
3. **Under-18 Indian DPDP Act guardrail:** If the learner age group is set to `Under 18`, parent/lawful guardian confirmation in **My Profile -> 4. Focus & Privacy** is required before activating camera-assisted signals.
4. **Zero recording or upload:** No frames, screenshots, face crops, or landmarks are stored, logged, or transmitted over the network or to Gemini.
5. **No prohibited inference:** No facial recognition, identity matching, emotion detection, age estimation, or eye-to-ear geometry heuristics.
6. **Full lifecycle cleanup:** Every `MediaStreamTrack` is stopped and `video.srcObject` is cleared on:
   - Clicking **Stop camera** (in the persistent topbar indicator or My Profile)
   - Switching from Mode B to Mode A or Manual mode
   - Hiding or switching away from the browser tab (`visibilitychange`)
   - Mid-session OS/browser permission revocation (`track.onended`)
   - Page unload (`pagehide` / `beforeunload`) or any runtime error
   - Wiping local data (`mindforgeDataWiped`)
7. **Graceful fallback:** Denied permissions, missing/busy cameras, or unsupported browsers fall back automatically to Mode A (`browser`) without blocking any learning feature.
