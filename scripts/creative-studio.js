/**
 * MINDFORGE - Creative Studio ("Speak and sketch")
 *
 * 1. Sketch board (canvas): pen, box, circle, arrow, eraser, 6 colours, 3 line widths (2, 4, 8),
 *    undo/redo (Ctrl/Cmd+Z, Ctrl+Y, only while the Create tab is open and no text field has focus),
 *    optional grid, PNG download. Sharp on HiDPI screens. History is kept as compressed PNGs so it stays light.
 * 2. Voice ideation: SpeechEngine.startListening (full transcript on every result, restarts after silence).
 *    The words land in an editable text box. Typing or speaking alone is enough, a sketch is optional.
 * 3. Report generator: sketch (downscaled) + words -> GeminiService.generateSketchMasterpiece.
 *    The result is always labelled "Written by <provider>" (Gemini, Grok or NVIDIA Nemotron) or "Offline write-up, not AI", with the reason.
 * 4. Utilities: read aloud, copy, save to Saved reports (StorageService) and a viewer for saved reports.
 */

(function (window, document) {
  'use strict';

  const PAPER = '#FAF6EA';            // board paper: warm, never pure white (BDA)
  const MAX_HISTORY = 30;
  // 'ai' is the current value; 'gemini' is what reports saved by older versions carry.
  const isAiSource = (source) => source === 'ai' || source === 'gemini';
  const AI_IMAGE_MAX_EDGE = 1024;     // longest side of the picture sent to the AI

  const state = {
    // board
    isDrawing: false,
    restoring: false,
    tool: 'pen',                      // 'pen' | 'rect' | 'circle' | 'arrow' | 'eraser'
    color: '#1E293B',
    strokeWidth: 4,
    startX: 0, startY: 0, lastX: 0, lastY: 0, prevMidX: 0, prevMidY: 0,
    moved: false,
    snap: null,                       // offscreen copy of the board for live shape previews
    history: [],                      // [{ url, hasDrawn }]
    historyIndex: -1,
    restoreToken: 0,
    hasDrawn: false,
    // voice
    isListening: false,
    listenBase: '',
    // report
    activeReport: null,               // { title, essay, bullets, upgrades, source, model, fallbackReason, noteId }
    isGenerating: false,
    isReadingEssay: false,
    readingNoteId: null,
    activeSubtab: 'essay'
  };

  let dom = {};
  let ctx = null;
  let logicalW = 900;
  let logicalH = 560;
  let dpr = 1;
  let progressTimer = null;

  const $ = (id) => document.getElementById(id);
  const ui = () => window.UI || null;

  function toast(message, type, extra) {
    const u = ui();
    if (u && u.toast) u.toast(message, Object.assign({ type: type || 'info' }, extra || {}));
  }

  function setIcon(target, name) {
    const u = ui();
    if (u && u.setIcon && target) u.setIcon(target, name);
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function asList(v) {
    if (Array.isArray(v)) return v.map((x) => String(x)).filter(Boolean);
    return v ? [String(v)] : [];
  }

  function cacheDom() {
    dom = {
      canvas: $('studioCanvas'),
      canvasWrapper: $('canvasWrapper'),
      canvasEmptyHint: $('canvasEmptyHint'),
      toolBtns: Array.from(document.querySelectorAll('.canvas-tool-btn[data-tool]')),
      colorBtns: Array.from(document.querySelectorAll('.color-swatch-btn')),
      strokeBtns: Array.from(document.querySelectorAll('.stroke-chip-btn[data-stroke]')),
      btnUndo: $('btnUndoCanvas'),
      btnRedo: $('btnRedoCanvas'),
      btnToggleGrid: $('btnToggleGrid'),
      btnClearCanvas: $('btnClearCanvasOnly'),
      btnDownloadSketch: $('btnDownloadSketch'),

      btnVoiceToggle: $('btnStudioVoiceToggle'),
      micIcon: $('studioMicIcon'),
      micLabel: $('studioMicLabel'),
      micDot: $('studioMicDot'),
      voiceStatus: $('studioVoiceStatus'),
      transcript: $('studioVoiceTranscript'),
      wordCount: $('studioTranscriptWordCount'),
      conceptChips: Array.from(document.querySelectorAll('.concept-chip')),

      btnLoadDemo: $('btnLoadStudioDemo'),
      btnClearAll: $('btnClearStudioAll'),
      btnOpenSaved: $('btnOpenSavedNotes'),

      btnGenerate: $('btnGenerateMasterpiece'),
      progress: $('masterpieceProgress'),
      progressText: $('masterpieceProgressText'),

      resultSection: $('masterpieceResultSection'),
      sourceBadge: $('masterpieceSourceBadge'),
      title: $('masterpieceTitle'),
      btnRead: $('btnReadMasterpiece'),
      readIcon: $('readMasterpieceIcon'),
      readLabel: $('readMasterpieceLabel'),
      btnCopy: $('btnCopyMasterpiece'),
      copyLabel: $('copyMasterpieceLabel'),
      btnSave: $('btnSaveMasterpiece'),
      saveLabel: $('saveMasterpieceLabel'),

      subtabs: [
        { name: 'essay', btn: $('subtabBtnEssay'), panel: $('panelMasterpieceEssay') },
        { name: 'bullets', btn: $('subtabBtnBullets'), panel: $('panelMasterpieceBullets') },
        { name: 'upgrades', btn: $('subtabBtnUpgrades'), panel: $('panelMasterpieceUpgrades') }
      ],
      essayBody: $('masterpieceEssayBody'),
      bulletsGrid: $('masterpieceBulletsGrid'),
      upgradesGrid: $('masterpieceUpgradesGrid'),

      savedModal: $('savedNotesModal'),
      savedList: $('savedNotesList'),
      savedEmpty: $('savedNotesEmpty'),
      btnCloseSaved: $('btnCloseSavedNotes')
    };
  }

  function isCreateTabActive() {
    const panel = $('panelCreate');
    return Boolean(panel && panel.classList.contains('active'));
  }

  // ===================================================================
  // 1. SKETCH BOARD
  // ===================================================================

  function initCanvas() {
    if (!dom.canvas) return;
    ctx = dom.canvas.getContext('2d');
    if (!ctx) return;

    logicalW = parseInt(dom.canvas.getAttribute('width'), 10) || 900;
    logicalH = parseInt(dom.canvas.getAttribute('height'), 10) || 560;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    dom.canvas.width = Math.round(logicalW * dpr);
    dom.canvas.height = Math.round(logicalH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    commitHistory();

    dom.canvas.addEventListener('pointerdown', onPointerDown);
    dom.canvas.addEventListener('pointermove', onPointerMove);
    dom.canvas.addEventListener('pointerup', onPointerUp);
    dom.canvas.addEventListener('pointercancel', onPointerUp);
    dom.canvas.addEventListener('lostpointercapture', onPointerUp);

    dom.toolBtns.forEach((btn) => btn.addEventListener('click', () => setTool(btn.getAttribute('data-tool'))));
    dom.colorBtns.forEach((btn) => btn.addEventListener('click', () => setColor(btn.getAttribute('data-color'))));
    dom.strokeBtns.forEach((btn) =>
      btn.addEventListener('click', () => setStrokeWidth(parseInt(btn.getAttribute('data-stroke'), 10) || 4))
    );

    if (dom.btnUndo) dom.btnUndo.addEventListener('click', undoCanvas);
    if (dom.btnRedo) dom.btnRedo.addEventListener('click', redoCanvas);
    if (dom.btnClearCanvas) dom.btnClearCanvas.addEventListener('click', clearCanvas);
    if (dom.btnDownloadSketch) dom.btnDownloadSketch.addEventListener('click', downloadSketch);

    if (dom.btnToggleGrid && dom.canvasWrapper) {
      const syncGrid = () => {
        const on = dom.canvasWrapper.classList.contains('grid-pattern');
        dom.btnToggleGrid.classList.toggle('active', on);
        dom.btnToggleGrid.setAttribute('aria-pressed', on ? 'true' : 'false');
        const label = on ? 'Hide grid' : 'Show grid';
        dom.btnToggleGrid.title = label;
        dom.btnToggleGrid.setAttribute('aria-label', label);
      };
      dom.btnToggleGrid.addEventListener('click', () => {
        dom.canvasWrapper.classList.toggle('grid-pattern');
        syncGrid();
      });
      syncGrid();
    }

    // Undo / redo shortcuts: only on the Create tab, and never while someone is typing.
    document.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (!isCreateTabActive()) return;
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const key = (e.key || '').toLowerCase();
      if (key === 'z') {
        e.preventDefault();
        if (e.shiftKey) redoCanvas(); else undoCanvas();
      } else if (key === 'y') {
        e.preventDefault();
        redoCanvas();
      }
    });

    setTool(state.tool);
    setColor(state.color);
    setStrokeWidth(state.strokeWidth);
    setEmptyHint(true);
  }

  function coords(event) {
    const rect = dom.canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * (logicalW / (rect.width || logicalW)),
      y: (event.clientY - rect.top) * (logicalH / (rect.height || logicalH))
    };
  }

  function applyStroke() {
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = state.color;
    ctx.fillStyle = state.color;
    ctx.lineWidth = state.strokeWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }

  function wipe() {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, dom.canvas.width, dom.canvas.height);
    ctx.restore();
  }

  function paintImage(source) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(source, 0, 0, dom.canvas.width, dom.canvas.height);
    ctx.restore();
  }

  function eraseSegment(x0, y0, x1, y1) {
    const r = state.strokeWidth * 3;
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = r * 2;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x1, y1, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function onPointerDown(e) {
    if (!ctx || state.restoring) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try { dom.canvas.setPointerCapture(e.pointerId); } catch (err) { /* not supported */ }

    const p = coords(e);
    state.isDrawing = true;
    state.moved = false;
    state.startX = state.lastX = state.prevMidX = p.x;
    state.startY = state.lastY = state.prevMidY = p.y;
    setEmptyHint(false);

    if (state.tool === 'pen') {
      applyStroke();
      ctx.beginPath();
      ctx.arc(p.x, p.y, state.strokeWidth / 2, 0, Math.PI * 2);
      ctx.fill();
    } else if (state.tool === 'eraser') {
      eraseSegment(p.x, p.y, p.x, p.y);
    } else {
      // Shapes: keep a copy of the board so the preview can be redrawn on every move.
      if (!state.snap) state.snap = document.createElement('canvas');
      state.snap.width = dom.canvas.width;
      state.snap.height = dom.canvas.height;
      state.snap.getContext('2d').drawImage(dom.canvas, 0, 0);
    }
  }

  function onPointerMove(e) {
    if (!state.isDrawing || !ctx) return;
    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    const list = events.length ? events : [e];
    list.forEach((ev) => {
      const p = coords(ev);
      if (Math.hypot(p.x - state.startX, p.y - state.startY) > 1.5) state.moved = true;
      if (state.tool === 'pen') {
        applyStroke();
        const mx = (state.lastX + p.x) / 2;
        const my = (state.lastY + p.y) / 2;
        ctx.beginPath();
        ctx.moveTo(state.prevMidX, state.prevMidY);
        ctx.quadraticCurveTo(state.lastX, state.lastY, mx, my);
        ctx.stroke();
        state.prevMidX = mx;
        state.prevMidY = my;
        state.lastX = p.x;
        state.lastY = p.y;
      } else if (state.tool === 'eraser') {
        eraseSegment(state.lastX, state.lastY, p.x, p.y);
        state.lastX = p.x;
        state.lastY = p.y;
      } else {
        drawShapePreview(p.x, p.y);
      }
    });
  }

  function drawShapePreview(x, y) {
    if (!state.snap) return;
    wipe();
    paintImage(state.snap);
    applyStroke();
    const sx = state.startX;
    const sy = state.startY;
    if (state.tool === 'rect') {
      ctx.strokeRect(sx, sy, x - sx, y - sy);
    } else if (state.tool === 'circle') {
      ctx.beginPath();
      ctx.ellipse(sx + (x - sx) / 2, sy + (y - sy) / 2, Math.max(0.1, Math.abs(x - sx) / 2), Math.max(0.1, Math.abs(y - sy) / 2), 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (state.tool === 'arrow') {
      drawArrow(ctx, sx, sy, x, y, state.strokeWidth);
    }
    state.lastX = x;
    state.lastY = y;
  }

  function onPointerUp(e) {
    if (!state.isDrawing || !ctx) return;
    state.isDrawing = false;
    try { dom.canvas.releasePointerCapture(e.pointerId); } catch (err) { /* already released */ }
    ctx.globalCompositeOperation = 'source-over';

    if (state.tool === 'pen') {
      applyStroke();
      ctx.beginPath();
      ctx.moveTo(state.prevMidX, state.prevMidY);
      ctx.lineTo(state.lastX, state.lastY);
      ctx.stroke();
    } else if (state.tool !== 'eraser') {
      if (!state.moved) {
        // A plain tap with a shape tool draws nothing: put the board back as it was.
        wipe();
        if (state.snap) paintImage(state.snap);
        state.snap = null;
        if (!state.hasDrawn) setEmptyHint(true);
        return;
      }
    }
    state.snap = null;
    state.hasDrawn = true;
    commitHistory();
  }

  function drawArrow(c, fromX, fromY, toX, toY, strokeWidth) {
    const head = Math.max(14, strokeWidth * 3.5);
    const angle = Math.atan2(toY - fromY, toX - fromX);
    c.beginPath();
    c.moveTo(fromX, fromY);
    c.lineTo(toX, toY);
    c.stroke();
    c.beginPath();
    c.moveTo(toX, toY);
    c.lineTo(toX - head * Math.cos(angle - Math.PI / 6), toY - head * Math.sin(angle - Math.PI / 6));
    c.moveTo(toX, toY);
    c.lineTo(toX - head * Math.cos(angle + Math.PI / 6), toY - head * Math.sin(angle + Math.PI / 6));
    c.stroke();
  }

  function setTool(tool) {
    state.tool = tool;
    dom.toolBtns.forEach((btn) => {
      const on = btn.getAttribute('data-tool') === tool;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (dom.canvas) dom.canvas.style.cursor = tool === 'eraser' ? 'cell' : 'crosshair';
  }

  function setColor(color) {
    state.color = color;
    dom.colorBtns.forEach((btn) => {
      const on = btn.getAttribute('data-color') === color;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (state.tool === 'eraser') setTool('pen');
  }

  function setStrokeWidth(width) {
    state.strokeWidth = width;
    dom.strokeBtns.forEach((btn) => {
      const on = parseInt(btn.getAttribute('data-stroke'), 10) === width;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  // ---- history (PNG snapshots: tiny for line drawings, so 30 steps cost very little memory) ----

  function commitHistory() {
    if (!ctx) return;
    if (state.historyIndex < state.history.length - 1) {
      state.history = state.history.slice(0, state.historyIndex + 1);
    }
    let url = '';
    try { url = dom.canvas.toDataURL('image/png'); } catch (err) { url = ''; }
    state.history.push({ url, hasDrawn: state.hasDrawn });
    if (state.history.length > MAX_HISTORY) state.history.shift();
    state.historyIndex = state.history.length - 1;
    updateUndoRedoUI();
  }

  function restoreHistory(index) {
    const entry = state.history[index];
    if (!entry || !ctx) return;
    state.historyIndex = index;
    state.hasDrawn = entry.hasDrawn;
    setEmptyHint(!entry.hasDrawn);
    updateUndoRedoUI();
    const token = ++state.restoreToken;
    if (!entry.url) { wipe(); return; }
    state.restoring = true;
    const img = new Image();
    img.onload = () => {
      if (token !== state.restoreToken) return;
      wipe();
      paintImage(img);
      state.restoring = false;
    };
    img.onerror = () => { if (token === state.restoreToken) state.restoring = false; };
    img.src = entry.url;
  }

  function undoCanvas() {
    if (state.historyIndex > 0) restoreHistory(state.historyIndex - 1);
  }

  function redoCanvas() {
    if (state.historyIndex < state.history.length - 1) restoreHistory(state.historyIndex + 1);
  }

  function updateUndoRedoUI() {
    if (dom.btnUndo) dom.btnUndo.disabled = state.historyIndex <= 0;
    if (dom.btnRedo) dom.btnRedo.disabled = state.historyIndex >= state.history.length - 1;
  }

  function clearCanvas() {
    if (!ctx) return;
    wipe();
    state.hasDrawn = false;
    setEmptyHint(true);
    commitHistory();
  }

  function setEmptyHint(show) {
    if (dom.canvasEmptyHint) dom.canvasEmptyHint.classList.toggle('hidden', !show);
  }

  /** Board on warm paper as PNG. maxEdge shrinks it (used for the picture sent to the AI). */
  function getFlattenedDataURL(maxEdge) {
    if (!dom.canvas) return '';
    let w = dom.canvas.width;
    let h = dom.canvas.height;
    if (maxEdge && Math.max(w, h) > maxEdge) {
      const s = maxEdge / Math.max(w, h);
      w = Math.round(w * s);
      h = Math.round(h * s);
    }
    const tmp = document.createElement('canvas');
    tmp.width = w;
    tmp.height = h;
    const c = tmp.getContext('2d');
    c.fillStyle = PAPER;
    c.fillRect(0, 0, w, h);
    c.imageSmoothingQuality = 'high';
    c.drawImage(dom.canvas, 0, 0, w, h);
    return tmp.toDataURL('image/png');
  }

  function downloadSketch() {
    if (!state.hasDrawn) {
      toast('The board is empty. Draw something first.', 'info');
      return;
    }
    const link = document.createElement('a');
    link.download = 'mindforge-sketch.png';
    link.href = getFlattenedDataURL();
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  // ===================================================================
  // 2. SAMPLE SKETCH ("Smart rainwater harvester")
  // ===================================================================

  function drawRainwaterHarvesterDemo() {
    if (!ctx) return;
    wipe();
    setEmptyHint(false);
    ctx.save();
    // The sample was designed on an 800 x 480 grid: scale it to fit the board.
    const s = Math.min(logicalW / 800, logicalH / 480);
    ctx.scale(s, s);
    ctx.translate((logicalW / s - 800) / 2, (logicalH / s - 480) / 2);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Sun
    ctx.strokeStyle = '#D97706'; ctx.fillStyle = '#FEF3C7'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(80, 80, 28, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    [[80, 42, 80, 25], [112, 60, 126, 48], [118, 80, 136, 80], [112, 100, 126, 112], [48, 60, 34, 48], [42, 80, 24, 80]]
      .forEach(([x1, y1, x2, y2]) => { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); });

    // Rain cloud and drops
    ctx.strokeStyle = '#2563EB'; ctx.fillStyle = '#DBEAFE'; ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(220, 65, 22, 0, Math.PI * 2); ctx.arc(245, 55, 26, 0, Math.PI * 2); ctx.arc(275, 62, 22, 0, Math.PI * 2);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#3B82F6'; ctx.lineWidth = 2;
    [[215, 100, 205, 125], [235, 105, 225, 130], [255, 100, 245, 125], [275, 108, 265, 132]]
      .forEach(([x1, y1, x2, y2]) => { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); });

    // Curved solar roof
    ctx.strokeStyle = '#1E3A8A'; ctx.fillStyle = '#BFDBFE'; ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(140, 155); ctx.quadraticCurveTo(270, 135, 380, 175); ctx.lineTo(375, 195);
    ctx.quadraticCurveTo(265, 155, 135, 175); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#2563EB'; ctx.lineWidth = 1.5;
    [190, 240, 290, 340].forEach((gx) => { ctx.beginPath(); ctx.moveTo(gx, 150); ctx.lineTo(gx - 5, 185); ctx.stroke(); });

    // Downspout into the filter
    ctx.strokeStyle = '#0284C7'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(380, 185); ctx.lineTo(405, 220); ctx.lineTo(405, 270); ctx.stroke();
    drawArrow(ctx, 405, 225, 405, 260, 3);

    // Filter tank with three layers
    ctx.strokeStyle = '#1E293B'; ctx.lineWidth = 3.5; ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(360, 270, 90, 140); ctx.strokeRect(360, 270, 90, 140);
    ctx.fillStyle = '#CBD5E1'; ctx.fillRect(362, 272, 86, 38);
    ctx.strokeStyle = '#64748B'; ctx.lineWidth = 2; ctx.strokeRect(362, 272, 86, 38);
    ctx.fillStyle = '#FEF3C7'; ctx.fillRect(362, 312, 86, 45);
    ctx.strokeStyle = '#D97706'; ctx.strokeRect(362, 312, 86, 45);
    ctx.fillStyle = '#334155'; ctx.fillRect(362, 359, 86, 48);

    // Pump and battery box
    ctx.strokeStyle = '#7C3AED'; ctx.fillStyle = '#EDE9FE'; ctx.lineWidth = 3;
    ctx.fillRect(485, 335, 65, 75); ctx.strokeRect(485, 335, 65, 75);

    // Power wire from the roof to the pump
    ctx.strokeStyle = '#DC2626'; ctx.lineWidth = 2.5; ctx.setLineDash([5, 5]);
    ctx.beginPath(); ctx.moveTo(250, 175); ctx.lineTo(250, 320); ctx.lineTo(485, 350); ctx.stroke();
    ctx.setLineDash([]);

    // Water from the filter into the pump
    ctx.strokeStyle = '#0284C7'; ctx.lineWidth = 3;
    drawArrow(ctx, 450, 380, 485, 380, 3);

    // Irrigation pipe to the garden
    ctx.strokeStyle = '#059669'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(550, 375); ctx.lineTo(610, 375); ctx.lineTo(610, 310); ctx.lineTo(650, 310); ctx.stroke();
    drawArrow(ctx, 550, 375, 605, 375, 3);

    // Terrace garden
    ctx.strokeStyle = '#065F46'; ctx.fillStyle = '#D1FAE5'; ctx.lineWidth = 3;
    ctx.fillRect(650, 290, 120, 120); ctx.strokeRect(650, 290, 120, 120);
    ctx.strokeStyle = '#059669'; ctx.fillStyle = '#10B981'; ctx.lineWidth = 2.5;
    [675, 705, 735].forEach((px) => {
      ctx.beginPath(); ctx.moveTo(px, 290); ctx.lineTo(px, 255); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(px - 10, 260, 10, 6, -Math.PI / 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(px + 10, 260, 10, 6, Math.PI / 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    });

    // Labels (plain text only: emoji do not draw reliably on a canvas)
    ctx.font = '600 15px Lexend, sans-serif';
    ctx.fillStyle = '#1E293B';
    ctx.fillText('Curved solar roof', 120, 125);
    ctx.fillText('Layered filter', 350, 255);
    ctx.font = '12px Lexend, sans-serif';
    ctx.fillStyle = '#334155';
    ctx.fillText('Gravel', 372, 295);
    ctx.fillText('Sand', 372, 338);
    ctx.fillStyle = '#F1F5F9';
    ctx.fillText('Charcoal', 372, 388);
    ctx.font = '600 14px Lexend, sans-serif';
    ctx.fillStyle = '#5B21B6';
    ctx.fillText('12V pump', 480, 325);
    ctx.fillStyle = '#065F46';
    ctx.fillText('Terrace garden', 650, 242);

    ctx.restore();
    state.hasDrawn = true;
    commitHistory();
  }

  // ===================================================================
  // 3. VOICE IDEATION
  // ===================================================================

  function initVoice() {
    if (dom.btnVoiceToggle) dom.btnVoiceToggle.addEventListener('click', toggleVoice);

    if (dom.transcript) {
      dom.transcript.addEventListener('input', () => {
        // Someone is typing: stop the microphone so it cannot overwrite their edit.
        if (state.isListening) {
          stopVoice();
          setVoiceStatus('Microphone stopped so you can edit.');
        }
        updateWordCount();
      });
    }

    dom.conceptChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        const concept = chip.getAttribute('data-concept') || chip.textContent.trim();
        appendToTranscript(concept);
      });
    });

    if (dom.btnLoadDemo) dom.btnLoadDemo.addEventListener('click', loadSample);
    if (dom.btnClearAll) dom.btnClearAll.addEventListener('click', () => { resetAll(true); });

    updateVoiceUI(false);
  }

  function toggleVoice() {
    if (state.isListening) stopVoice(); else startVoice();
  }

  function voiceErrorText(code) {
    switch (code) {
      case 'not-allowed':
      case 'service-not-allowed':
        return 'The microphone is blocked. Allow it with the lock icon in the address bar, then try again.';
      case 'audio-capture':
        return 'No microphone was found. Plug one in, or type your idea instead.';
      case 'network':
        return 'Speech to text needs an internet connection in this browser. You can type your idea instead.';
      case 'NOT_SUPPORTED':
        return 'This browser cannot listen. Try Chrome or Edge, or type your idea instead.';
      default:
        return 'Could not hear you (' + code + '). Press the button to try again.';
    }
  }

  function startVoice() {
    const se = window.SpeechEngine;
    if (!se || !se.isRecognitionSupported) {
      setVoiceStatus(voiceErrorText('NOT_SUPPORTED'));
      return;
    }
    state.listenBase = dom.transcript ? dom.transcript.value.trim() : '';
    state.isListening = true;
    updateVoiceUI(true);
    setVoiceStatus('Listening. Say your idea in English or Hinglish.');

    const lang = (se.getVoiceLang && se.getVoiceLang()) || 'en-IN';
    const handle = se.startListening({
      lang,
      continuous: true,
      onStart: () => { /* UI is already in the listening state */ },
      onResult: ({ text }) => {
        if (!state.isListening || !dom.transcript) return;
        const base = state.listenBase;
        dom.transcript.value = base + (base && text ? ' ' : '') + (text || '');
        dom.transcript.scrollTop = dom.transcript.scrollHeight;
        updateWordCount();
      },
      onError: (code) => {
        state.isListening = false;
        updateVoiceUI(false);
        setVoiceStatus(voiceErrorText(code));
      },
      onEnd: () => {
        if (state.isListening) {
          state.isListening = false;
          updateVoiceUI(false);
          setVoiceStatus('Microphone stopped.');
        }
      }
    });
    if (!handle && state.isListening) {
      // startListening reports the reason through onError; nothing else to do here.
    }
  }

  function stopVoice() {
    const wasListening = state.isListening;
    state.isListening = false;
    if (window.SpeechEngine && window.SpeechEngine.stopListening) window.SpeechEngine.stopListening();
    updateVoiceUI(false);
    if (wasListening) setVoiceStatus('Microphone stopped.');
  }

  function updateVoiceUI(listening) {
    if (dom.btnVoiceToggle) {
      dom.btnVoiceToggle.classList.toggle('recording', listening);
      dom.btnVoiceToggle.setAttribute('aria-pressed', listening ? 'true' : 'false');
    }
    setIcon(dom.micIcon, listening ? 'stop' : 'mic');
    if (dom.micLabel) dom.micLabel.textContent = listening ? 'Stop microphone' : 'Start speaking';
    if (dom.micDot) {
      dom.micDot.style.display = listening ? 'inline-block' : 'none';
      dom.micDot.classList.toggle('recording', listening);
    }
    if (!listening && dom.voiceStatus && /^Listening/.test(dom.voiceStatus.textContent)) {
      dom.voiceStatus.textContent = 'Microphone ready';
    }
  }

  function setVoiceStatus(msg) {
    if (dom.voiceStatus) dom.voiceStatus.textContent = msg;
  }

  function updateWordCount() {
    if (!dom.transcript || !dom.wordCount) return;
    const text = dom.transcript.value.trim();
    const n = text ? text.split(/\s+/).length : 0;
    dom.wordCount.textContent = n + (n === 1 ? ' word' : ' words');
  }

  function appendToTranscript(concept) {
    if (!dom.transcript) return;
    if (state.isListening) stopVoice();
    const current = dom.transcript.value.trim();
    dom.transcript.value = current ? current + ', ' + concept : concept;
    updateWordCount();
    dom.transcript.focus();
  }

  function loadSample() {
    stopVoice();
    drawRainwaterHarvesterDemo();
    const demo = window.DemoData && window.DemoData.demoSketchMasterpiece;
    const prompt = (demo && demo.studentVoicePrompt) ||
      'Yahan upar ek curved solar panel roof hai jo rainwater ko collect karke ek sand-gravel filter pipe mein bhejta hai. Solar battery se ek automatic 12V pump chalta hai jo filtered paani ko terrace kitchen garden mein bhejta hai.';
    if (dom.transcript) {
      dom.transcript.value = prompt;
      updateWordCount();
    }
    setVoiceStatus('Sample loaded. Now press "Turn my sketch and voice into a report".');
  }

  async function resetAll(askFirst) {
    const hasWork = state.hasDrawn || (dom.transcript && dom.transcript.value.trim()) || state.activeReport;
    if (askFirst && hasWork) {
      const u = ui();
      const ok = u && u.confirm
        ? await u.confirm('This clears the board, your words and the report on screen. Saved reports are not touched.', {
            title: 'Start over?', confirmLabel: 'Clear everything', danger: true
          })
        : true;
      if (!ok) return;
    }
    stopVoice();
    stopReading();
    clearCanvas();
    if (dom.transcript) { dom.transcript.value = ''; updateWordCount(); }
    state.activeReport = null;
    if (dom.resultSection) dom.resultSection.classList.remove('active');
    setVoiceStatus('Microphone ready');
  }

  // ===================================================================
  // 4. REPORT GENERATOR
  // ===================================================================

  function initReport() {
    if (dom.btnGenerate) dom.btnGenerate.addEventListener('click', generateReport);

    dom.subtabs.forEach((t, i) => {
      if (!t.btn) return;
      t.btn.addEventListener('click', () => switchSubtab(t.name));
      t.btn.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        const live = dom.subtabs.filter((x) => x.btn);
        const at = live.indexOf(t);
        const next = live[(at + (e.key === 'ArrowRight' ? 1 : live.length - 1)) % live.length];
        switchSubtab(next.name);
        next.btn.focus();
      });
    });

    if (dom.btnRead) dom.btnRead.addEventListener('click', toggleReadReport);
    if (dom.btnCopy) dom.btnCopy.addEventListener('click', copyReport);
    if (dom.btnSave) dom.btnSave.addEventListener('click', saveReport);
  }

  async function generateReport() {
    if (state.isGenerating) return;
    const transcript = dom.transcript ? dom.transcript.value.trim() : '';
    const hasSketch = state.hasDrawn;

    if (!hasSketch && !transcript) {
      const u = ui();
      const ok = u && u.confirm
        ? await u.confirm('Your board and your words are both empty. Load the rainwater harvester sample to see how it works?', {
            title: 'Nothing to turn into a report yet', confirmLabel: 'Load the sample'
          })
        : false;
      if (ok) loadSample();
      return;
    }

    stopVoice();
    stopReading();
    setGenerating(true);

    let result = null;
    try {
      if (!window.GeminiService || !window.GeminiService.generateSketchMasterpiece) {
        throw new Error('GeminiService is not loaded');
      }
      const picture = hasSketch ? getFlattenedDataURL(AI_IMAGE_MAX_EDGE) : null;
      result = await window.GeminiService.generateSketchMasterpiece(picture, transcript);
    } catch (err) {
      console.warn('[CreativeStudio] report generation failed:', err);
    } finally {
      setGenerating(false);
    }

    if (!result || !(result.generatedReport || result.essay)) {
      toast('The report could not be made. Your sketch and words are still here. Try again in a moment.', 'error');
      return;
    }

    const report = normaliseReport(result);
    state.activeReport = report;
    showReport(report, { scroll: true });

    if (window.StorageService && window.StorageService.incrementStat) {
      window.StorageService.incrementStat('createdSketches', 1);
    }

    if (isAiSource(report.source)) {
      toast('Your report is ready.', 'success');
    } else if (report.fallbackReason && window.GeminiService.describeReason) {
      toast(window.GeminiService.describeReason(report.fallbackReason), 'warn');
    } else {
      toast('Showing the built-in sample report.', 'info');
    }
  }

  function normaliseReport(d) {
    return {
      title: d.title || 'Project report',
      essay: d.generatedReport || d.essay || d.report || '',
      bullets: asList(d.bulletSummary || d.bullets),
      upgrades: asList(d.upgradeIdeas || d.upgrades),
      source: isAiSource(d.source) ? 'ai' : 'demo',
      providerLabel: d.providerLabel || (d.source === 'gemini' ? 'Gemini' : ''),
      model: d.model || '',
      fallbackReason: d.fallbackReason || '',
      noteId: d.noteId || d.id || null
    };
  }

  function setGenerating(busy) {
    state.isGenerating = busy;
    clearTimeout(progressTimer);
    if (dom.progress) dom.progress.style.display = busy ? '' : 'none';
    if (dom.progressText && busy) {
      dom.progressText.textContent = 'Reading your sketch and your words...';
      progressTimer = setTimeout(() => {
        if (dom.progressText) dom.progressText.textContent = 'Still working. A long report can take up to half a minute.';
      }, 9000);
    }
    if (dom.btnGenerate) {
      dom.btnGenerate.disabled = busy;
      dom.btnGenerate.setAttribute('aria-busy', busy ? 'true' : 'false');
    }
  }

  function sourceNoteEl() {
    let note = $('masterpieceSourceNote');
    if (!note && dom.resultSection) {
      note = document.createElement('p');
      note.id = 'masterpieceSourceNote';
      note.className = 'source-note';
      const tabs = dom.resultSection.querySelector('.masterpiece-tabs');
      if (tabs && tabs.parentNode) tabs.parentNode.insertBefore(note, tabs);
      else dom.resultSection.appendChild(note);
    }
    return note;
  }

  function showReport(report, opts) {
    if (!report || !dom.resultSection) return;
    const options = opts || {};

    if (dom.title) dom.title.textContent = report.title;

    const isAI = isAiSource(report.source);
    if (dom.sourceBadge) {
      dom.sourceBadge.className = 'badge-tag ' + (isAI ? 'chip-live' : 'chip-demo');
      dom.sourceBadge.textContent = isAI
        ? 'Written by ' + (report.providerLabel || 'AI') + (report.model ? ' (' + report.model + ')' : '')
        : 'Offline write-up, not AI';
    }
    const note = sourceNoteEl();
    if (note) {
      if (isAI) {
        note.hidden = true;
      } else {
        const gs = window.GeminiService;
        const why = report.fallbackReason && gs && gs.describeReason ? gs.describeReason(report.fallbackReason) + ' ' : '';
        note.textContent = why + 'This is a plain write-up of your own words. When AI is connected, the same button turns your sketch into a real report.';
        note.hidden = false;
      }
    }

    if (dom.essayBody) dom.essayBody.innerHTML = markdownToHtml(report.essay);

    if (dom.bulletsGrid) {
      dom.bulletsGrid.innerHTML = report.bullets.length
        ? report.bullets.map((item, i) =>
            '<div class="masterpiece-bullet-card"><span class="mp-card-label">Key idea ' + (i + 1) + '</span><p>' + escapeHtml(item) + '</p></div>'
          ).join('')
        : '<p class="text-subtle">No key points in this report.</p>';
    }
    if (dom.upgradesGrid) {
      dom.upgradesGrid.innerHTML = report.upgrades.length
        ? report.upgrades.map((item, i) =>
            '<div class="masterpiece-upgrade-card"><span class="mp-card-label">Upgrade idea ' + (i + 1) + '</span><p>' + escapeHtml(item) + '</p></div>'
          ).join('')
        : '<p class="text-subtle">No upgrade ideas in this report.</p>';
    }

    dom.resultSection.classList.add('active');
    switchSubtab('essay');
    resetSaveLabel();

    if (options.scroll) {
      const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      dom.resultSection.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
    }
  }

  function switchSubtab(name) {
    state.activeSubtab = name;
    dom.subtabs.forEach((t) => {
      const on = t.name === name;
      if (t.btn) {
        t.btn.classList.toggle('active', on);
        t.btn.setAttribute('aria-selected', on ? 'true' : 'false');
        t.btn.tabIndex = on ? 0 : -1;
      }
      if (t.panel) t.panel.classList.toggle('active', on);
    });
  }

  // ===================================================================
  // 5. READ ALOUD, COPY, SAVE
  // ===================================================================

  function updateReadButton(playing) {
    setIcon(dom.readIcon, playing ? 'stop' : 'volume');
    if (dom.readLabel) dom.readLabel.textContent = playing ? 'Stop reading' : 'Read it aloud';
  }

  function speakAux(text, onDone) {
    const se = window.SpeechEngine;
    if (!se || !se.isSupported) {
      toast('This browser cannot read aloud.', 'warn');
      return false;
    }
    let finished = false;
    const done = () => { if (finished) return; finished = true; onDone(); };
    se.speakText(text, { onEnd: done, onError: done });
    return true;
  }

  function stopReading() {
    if ((state.isReadingEssay || state.readingNoteId) && window.SpeechEngine) {
      window.SpeechEngine.stop();
    }
    state.isReadingEssay = false;
    state.readingNoteId = null;
    updateReadButton(false);
    refreshSavedReadButtons();
  }

  function toggleReadReport() {
    const report = state.activeReport;
    if (!report) return;
    if (state.isReadingEssay) { stopReading(); return; }
    const text = markdownToSpeech(report.essay);
    if (!text) return;
    state.readingNoteId = null;
    state.isReadingEssay = true;
    updateReadButton(true);
    const ok = speakAux(text, () => {
      state.isReadingEssay = false;
      updateReadButton(false);
    });
    if (!ok) { state.isReadingEssay = false; updateReadButton(false); }
  }

  function reportToText(report, section) {
    if (section === 'bullets') return 'Key points\n' + report.bullets.map((b) => '- ' + b).join('\n');
    if (section === 'upgrades') return 'Upgrade ideas\n' + report.upgrades.map((b) => '- ' + b).join('\n');
    if (section === 'essay') return report.title + '\n\n' + report.essay;
    return [
      report.title, '', report.essay, '',
      'Key points', report.bullets.map((b) => '- ' + b).join('\n'), '',
      'Upgrade ideas', report.upgrades.map((b) => '- ' + b).join('\n')
    ].join('\n');
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (err) { /* fall through to the old method */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (err) {
      return false;
    }
  }

  async function copyReport() {
    if (!state.activeReport) return;
    const ok = await copyText(reportToText(state.activeReport, state.activeSubtab));
    if (ok) {
      flashLabel(dom.copyLabel, 'Copied');
      toast('Copied to the clipboard.', 'success', { duration: 2500 });
    } else {
      toast('Could not copy. Select the text and copy it yourself.', 'error');
    }
  }

  function flashLabel(labelEl, text) {
    if (!labelEl) return;
    if (!labelEl.dataset.original) labelEl.dataset.original = labelEl.textContent;
    labelEl.textContent = text;
    clearTimeout(labelEl._t);
    labelEl._t = setTimeout(() => { labelEl.textContent = labelEl.dataset.original; }, 2200);
  }

  function resetSaveLabel() {
    if (dom.saveLabel && dom.saveLabel.dataset.original) {
      clearTimeout(dom.saveLabel._t);
      dom.saveLabel.textContent = dom.saveLabel.dataset.original;
    }
  }

  function saveReport() {
    const report = state.activeReport;
    if (!report) return;
    const store = window.StorageService;
    if (!store || !store.saveNote) {
      toast('Saving is not available in this browser.', 'error');
      return;
    }
    const wasSaved = Boolean(report.noteId);
    const saved = store.saveNote({
      id: report.noteId || undefined,
      title: report.title,
      essay: report.essay,
      bullets: report.bullets,
      upgrades: report.upgrades,
      source: report.source,
      providerLabel: report.providerLabel
    });
    if (!saved) {
      toast('Could not save. The browser may be blocking storage or it may be full.', 'error');
      return;
    }
    report.noteId = saved.id;
    flashLabel(dom.saveLabel, 'Saved');
    toast(wasSaved ? 'Saved report updated.' : 'Saved. You can open it any time from Saved reports.', 'success', {
      actionLabel: 'Open list',
      onAction: openSavedNotes
    });
  }

  // ===================================================================
  // 6. SAVED REPORTS
  // ===================================================================

  function noteFromStorage(n) {
    // Understands both the current format and the older one (report / date).
    return normaliseReport({
      id: n.id,
      title: n.title,
      essay: n.essay || n.report,
      bullets: n.bullets,
      upgrades: n.upgrades,
      source: n.source,
      providerLabel: n.providerLabel
    });
  }

  function noteDate(n) {
    const stamp = n.createdAt ? new Date(n.createdAt) : null;
    if (stamp && !isNaN(stamp)) {
      return stamp.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    }
    return n.date || '';
  }

  function icon(name) {
    return '<svg class="icon" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  }

  function renderSavedNotes() {
    if (!dom.savedList) return;
    const notes = window.StorageService && window.StorageService.getSavedNotes ? window.StorageService.getSavedNotes() : [];
    if (dom.savedEmpty) dom.savedEmpty.hidden = notes.length > 0;
    dom.savedList.innerHTML = notes.map((n) => {
      const date = noteDate(n);
      const how = isAiSource(n.source) ? 'Written by ' + (n.providerLabel || (n.source === 'gemini' ? 'Gemini' : 'AI')) : 'Offline write-up';
      const reading = state.readingNoteId === n.id;
      return '<article class="saved-note" data-id="' + escapeHtml(n.id) + '">' +
        '<h3>' + escapeHtml(n.title || 'Untitled report') + '</h3>' +
        '<p>' + (date ? 'Saved ' + escapeHtml(date) + '. ' : '') + how + '.</p>' +
        '<div class="toolbar">' +
          '<button type="button" class="btn btn-comfort btn-primary btn-sm" data-action="open">' + icon('eye') + '<span>Open</span></button>' +
          '<button type="button" class="btn btn-comfort btn-sm" data-action="read">' + icon(reading ? 'stop' : 'volume') + '<span>' + (reading ? 'Stop' : 'Read aloud') + '</span></button>' +
          '<button type="button" class="btn btn-comfort btn-sm" data-action="copy">' + icon('copy') + '<span>Copy</span></button>' +
          '<button type="button" class="btn btn-comfort btn-sm" data-action="delete">' + icon('trash') + '<span>Delete</span></button>' +
        '</div>' +
      '</article>';
    }).join('');
  }

  function refreshSavedReadButtons() {
    if (dom.savedModal && dom.savedModal.classList.contains('active')) renderSavedNotes();
  }

  function findNote(id) {
    const list = window.StorageService && window.StorageService.getSavedNotes ? window.StorageService.getSavedNotes() : [];
    return list.find((n) => n.id === id) || null;
  }

  async function onSavedListClick(e) {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const card = btn.closest('.saved-note');
    const id = card && card.getAttribute('data-id');
    const note = id && findNote(id);
    if (!note) return;
    const action = btn.getAttribute('data-action');

    if (action === 'open') {
      loadSavedNote(id);
    } else if (action === 'read') {
      if (state.readingNoteId === id) { stopReading(); return; }
      stopReading();
      const text = markdownToSpeech(note.essay || note.report);
      if (!text) return;
      state.readingNoteId = id;
      const ok = speakAux(text, () => {
        if (state.readingNoteId === id) state.readingNoteId = null;
        refreshSavedReadButtons();
      });
      if (!ok) state.readingNoteId = null;
      renderSavedNotes();
    } else if (action === 'copy') {
      const ok = await copyText(reportToText(noteFromStorage(note), 'all'));
      toast(ok ? 'Copied to the clipboard.' : 'Could not copy. Open the report and copy it from there.', ok ? 'success' : 'error', { duration: 3000 });
    } else if (action === 'delete') {
      const u = ui();
      const ok = u && u.confirm
        ? await u.confirm('"' + (note.title || 'Untitled report') + '" will be removed from this device.', {
            title: 'Delete this report?', confirmLabel: 'Delete', danger: true
          })
        : false;
      if (!ok) return;
      if (state.readingNoteId === id) stopReading();
      window.StorageService.deleteNote(id);
      if (state.activeReport && state.activeReport.noteId === id) state.activeReport.noteId = null;
      renderSavedNotes();
      toast('Report deleted.', 'success', { duration: 2500 });
    }
  }

  function openSavedNotes() {
    if (!dom.savedModal) return;
    renderSavedNotes();
    const u = ui();
    if (u && u.openModal) u.openModal(dom.savedModal, { onClose: stopReading });
  }

  function closeSavedNotes() {
    const u = ui();
    if (dom.savedModal && u && u.closeModal) u.closeModal(dom.savedModal);
  }

  /** Put a saved report back into the result section. */
  function loadSavedNote(id) {
    const note = findNote(id);
    if (!note) {
      toast('That report is no longer saved.', 'warn');
      return false;
    }
    stopReading();
    const report = noteFromStorage(note);
    report.noteId = note.id;
    state.activeReport = report;
    closeSavedNotes();
    showReport(report, { scroll: true });
    return true;
  }

  // ===================================================================
  // 7. MARKDOWN HELPERS (escape first, then format; no italics, BDA)
  // ===================================================================

  function inlineMd(s) {
    return s
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/__(.+?)__/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*(?!\s)([^*]+?)\*(?!\*)/g, '$1$2')
      .replace(/`([^`]+)`/g, '$1');
  }

  function markdownToHtml(md) {
    if (!md) return '';
    const out = [];
    let para = [];
    let list = null;
    const flushPara = () => {
      if (para.length) { out.push('<p>' + para.join('<br>') + '</p>'); para = []; }
    };
    const flushList = () => {
      if (list) {
        out.push('<' + list.type + '>' + list.items.map((i) => '<li>' + i + '</li>').join('') + '</' + list.type + '>');
        list = null;
      }
    };
    const addItem = (type, text) => {
      flushPara();
      if (!list || list.type !== type) { flushList(); list = { type, items: [] }; }
      list.items.push(inlineMd(text));
    };

    escapeHtml(md).split(/\r?\n/).forEach((raw) => {
      const line = raw.trim();
      let m;
      if (!line) { flushPara(); flushList(); }
      else if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) {
        flushPara(); flushList();
        const tag = m[1].length >= 4 ? 'h4' : 'h3';
        out.push('<' + tag + '>' + inlineMd(m[2]) + '</' + tag + '>');
      }
      else if ((m = /^[-*•]\s+(.*)$/.exec(line))) addItem('ul', m[1]);
      else if ((m = /^\d+[.)]\s+(.*)$/.exec(line))) addItem('ol', m[1]);
      else { flushList(); para.push(inlineMd(line)); }
    });
    flushPara();
    flushList();
    return out.join('');
  }

  function markdownToSpeech(md) {
    if (!md) return '';
    return String(md).split(/\r?\n/).map((raw) => {
      let t = raw.trim();
      if (!t) return '';
      t = t.replace(/^#{1,6}\s+/, '').replace(/^[-*•]\s+/, '').replace(/^\d+[.)]\s+/, '')
        .replace(/\*\*(.+?)\*\*/g, '$1').replace(/\*(.+?)\*/g, '$1').replace(/`+/g, '').trim();
      if (t && !/[.!?:;]$/.test(t)) t += '.';
      return t;
    }).filter(Boolean).join(' ');
  }

  // ===================================================================
  // 8. PUBLIC API
  // ===================================================================

  function init() {
    cacheDom();
    initCanvas();
    initVoice();
    initReport();

    if (dom.btnOpenSaved) dom.btnOpenSaved.addEventListener('click', openSavedNotes);
    if (dom.btnCloseSaved) dom.btnCloseSaved.addEventListener('click', closeSavedNotes);
    if (dom.savedList) dom.savedList.addEventListener('click', onSavedListClick);

    // Leaving the Create tab: stop the microphone and any reading.
    document.addEventListener('mindforge:tabchange', (e) => {
      if (e && e.detail && e.detail.tab === 'create') return;
      if (state.isListening) stopVoice();
      if (state.isReadingEssay || state.readingNoteId) stopReading();
    });
  }

  window.CreativeStudio = {
    init,
    loadDemo: loadSample,
    clearAll: () => resetAll(false),
    stopAll: () => { stopVoice(); stopReading(); },
    getCanvasDataURL: () => getFlattenedDataURL(),
    openSavedNotes,
    loadSavedNote
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window, document);
