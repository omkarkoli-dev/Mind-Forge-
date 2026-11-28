/**
 * MINDFORGE - Reader tools
 *  1. Bionic reading (bold the first ~40% of each word)
 *  2. Syllable splitter (middle dots in words of 7+ letters)
 *  3. Focus ruler (follows the pointer, or the arrow keys)
 *  4. Tap-a-word dictionary (built-in entries, any other word through AI when it is connected)
 *
 * Everything that reaches innerHTML is escaped here. Pasted notes are untrusted text.
 */

(function (window, document) {
  'use strict';

  const state = {
    bionicActive: false,
    syllablesActive: false,
    rulerActive: false,
    activeDictWord: null
  };

  function escapeHtml(text) {
    if (text === null || text === undefined) return '';
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /* ------------------------------------------------------------------ */
  /* Syllables                                                           */
  /* ------------------------------------------------------------------ */

  const DIGRAPH_ONSETS = ['th', 'sh', 'ch', 'ph', 'wh', 'gh', 'kn', 'wr'];
  // s-blends (st, sp, sk...) are left out on purpose: they split as sis·tance, mas·ter
  const BLEND_ONSETS = ['bl', 'br', 'cl', 'cr', 'dr', 'fl', 'fr', 'gl', 'gr', 'pl', 'pr', 'tr', 'tw'];
  const TRIPLE_ONSETS = ['str', 'spr', 'spl', 'scr', 'shr', 'thr', 'sch', 'squ'];

  function isVowelAt(lower, i) {
    const c = lower[i];
    if ('aeiou'.indexOf(c) !== -1) return true;
    return c === 'y' && i > 0; // "y" is a vowel except at the start (yes, you)
  }

  /**
   * Split an English word into sound chunks.
   * Finds vowel groups, then decides where each run of consonants between them is cut.
   * Returns the original letters (case kept) as an array of chunks.
   */
  function algorithmicSyllabify(word) {
    if (!word || word.length < 5 || !/^[A-Za-z]+$/.test(word)) return [word];
    const lower = word.toLowerCase();

    // Vowel groups = syllable nuclei
    const nuclei = [];
    let i = 0;
    while (i < lower.length) {
      if (isVowelAt(lower, i)) {
        let j = i;
        while (j + 1 < lower.length && isVowelAt(lower, j + 1)) j++;
        nuclei.push({ start: i, end: j });
        i = j + 1;
      } else {
        i++;
      }
    }

    // Silent final "e" (make, scene) and silent "ed" (walked) do not make a syllable
    if (nuclei.length > 1) {
      const last = nuclei[nuclei.length - 1];
      const endsInE = last.start === lower.length - 1 && lower[last.start] === 'e';
      const consonantLe = endsInE && lower[last.start - 1] === 'l' && last.start >= 2 && !isVowelAt(lower, last.start - 2);
      if (endsInE && !consonantLe) {
        nuclei.pop();
      } else if (lower.endsWith('ed') && last.start === lower.length - 2 && !/[td]ed$/.test(lower)) {
        nuclei.pop();
      }
    }
    if (nuclei.length < 2) return [word];

    // Cut points: index where a new chunk starts
    const cuts = [];
    for (let n = 0; n < nuclei.length - 1; n++) {
      const cluster = lower.slice(nuclei[n].end + 1, nuclei[n + 1].start);
      const base = nuclei[n].end + 1;
      const k = cluster.length;
      if (k === 0) {
        cuts.push(nuclei[n + 1].start);
      } else if (k === 1) {
        cuts.push(base); // o-pen, ri-ver, ci-ty
      } else {
        // Give the next chunk the longest valid onset, keep at least one consonant behind
        let onset = 1;
        const tail3 = cluster.slice(-3);
        const tail2 = cluster.slice(-2);
        const finalLe = n + 1 === nuclei.length - 1 && nuclei[n + 1].start === lower.length - 1 && lower.endsWith('le');
        if (finalLe && tail2[0] !== 'l' && !isVowelAt(tail2, 0)) onset = 2; // lit·tle, mid·dle
        else if (k >= 3 && TRIPLE_ONSETS.indexOf(tail3) !== -1) onset = 3;
        else if (DIGRAPH_ONSETS.indexOf(tail2) !== -1 || BLEND_ONSETS.indexOf(tail2) !== -1) onset = 2;
        cuts.push(base + k - onset);
      }
    }

    const chunks = [];
    let from = 0;
    cuts.forEach((cut) => {
      if (cut > from) {
        chunks.push(word.slice(from, cut));
        from = cut;
      }
    });
    chunks.push(word.slice(from));
    return chunks.length > 1 ? chunks : [word];
  }

  /** Insert middle dots in words of 7+ letters. Returns plain text (not HTML). */
  function splitSyllables(rawWord) {
    if (!rawWord) return '';
    const match = rawWord.match(/^([^\p{L}\p{N}]*)([\p{L}\p{N}'’-]+)([^\p{L}\p{N}]*)$/u);
    if (!match) return rawWord;
    const [, lead, core, trail] = match;
    if (core.length < 7) return rawWord;

    const entry = window.DemoData && window.DemoData.dictionary && window.DemoData.dictionary[core.toLowerCase()];
    if (entry && entry.syllables) {
      return lead + entry.syllables.replace(/\s*·\s*/g, '·') + trail;
    }
    const chunks = algorithmicSyllabify(core);
    return chunks.length > 1 ? lead + chunks.join('·') + trail : rawWord;
  }

  /* ------------------------------------------------------------------ */
  /* Bionic reading (returns safe HTML)                                  */
  /* ------------------------------------------------------------------ */

  function applyBionicToWord(rawWord) {
    if (!rawWord) return '';
    const match = rawWord.match(/^([^\p{L}\p{N}]*)([\p{L}\p{N}'’·-]+)([^\p{L}\p{N}]*)$/u);
    if (!match) return escapeHtml(rawWord);
    const [, lead, core, trail] = match;

    // Bold-the-start only makes sense for Latin letters; leave other scripts alone
    if (!/^[A-Za-z0-9'’·-]+$/.test(core)) return escapeHtml(rawWord);

    const letterCount = core.replace(/·/g, '').length;
    if (letterCount <= 1) return `${escapeHtml(lead)}<b class="bionic-lead">${escapeHtml(core)}</b>${escapeHtml(trail)}`;

    const boldCount = letterCount <= 3 ? 1 : (letterCount <= 5 ? 2 : Math.ceil(letterCount * 0.4));
    let seen = 0;
    let splitIdx = core.length;
    for (let i = 0; i < core.length; i++) {
      if (core[i] !== '·') seen++;
      if (seen === boldCount) { splitIdx = i + 1; break; }
    }
    return `${escapeHtml(lead)}<b class="bionic-lead">${escapeHtml(core.slice(0, splitIdx))}</b>${escapeHtml(core.slice(splitIdx))}${escapeHtml(trail)}`;
  }

  /** Apply the active toggles to one word. Always returns safe HTML. */
  function transformWord(rawWord, options) {
    const opts = options || {};
    let text = rawWord;
    if (opts.syllables) text = splitSyllables(text);
    return opts.bionic ? applyBionicToWord(text) : escapeHtml(text);
  }

  function getCleanWord(word) {
    return String(word || '').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
  }

  /** Turn a paragraph into word spans for karaoke highlighting and the dictionary. */
  function formatParagraphHtml(paragraphText, startingWordIndex, options) {
    if (!paragraphText) return { html: '', wordCount: 0, words: [] };
    const tokens = String(paragraphText).split(/(\s+)/);
    let wordIndex = startingWordIndex || 0;
    const words = [];
    const html = [];

    tokens.forEach((token) => {
      if (!token) return;
      if (/^\s+$/.test(token)) {
        html.push(token);
        return;
      }
      words.push(token);
      html.push(
        `<span class="karaoke-word reader-word" data-word-index="${wordIndex}" data-clean-word="${escapeHtml(getCleanWord(token))}" tabindex="-1">${transformWord(token, options)}</span>`
      );
      wordIndex++;
    });

    return { html: html.join(''), wordCount: words.length, words };
  }

  /* ------------------------------------------------------------------ */
  /* Dictionary                                                          */
  /* ------------------------------------------------------------------ */

  const VisualDictionary = {
    token: 0,

    init() {
      if (this.ready) return;
      const $ = (id) => document.getElementById(id);
      this.modalEl = $('dictModal');
      this.wordTitleEl = $('dictWordTitle');
      this.emojiEl = $('dictEmoji');
      this.phoneticEl = $('dictPhonetic');
      this.syllablesWrapEl = $('dictSyllablesWrap');
      this.hinglishTextEl = $('dictHinglishText');
      this.englishTextEl = $('dictEnglishText');
      this.exampleBoxEl = $('dictExampleBox');
      this.btnHearWordEl = $('btnDictHearWord');
      this.ready = true;

      [$('btnDictClose'), $('btnDictDone')].forEach((btn) => {
        if (btn) btn.addEventListener('click', () => this.close());
      });

      if (this.btnHearWordEl) {
        this.btnHearWordEl.addEventListener('click', () => {
          if (state.activeDictWord && window.SpeechEngine) window.SpeechEngine.speakWord(state.activeDictWord);
        });
      }
    },

    render(data) {
      if (this.wordTitleEl) this.wordTitleEl.textContent = data.word;
      if (this.emojiEl) {
        this.emojiEl.textContent = data.emoji || '';
        this.emojiEl.hidden = !data.emoji;
      }
      if (this.phoneticEl) {
        this.phoneticEl.textContent = data.phonetic ? `/${data.phonetic}/` : '';
        this.phoneticEl.hidden = !data.phonetic;
      }
      if (this.syllablesWrapEl) {
        const parts = String(data.syllables || '').split(/\s*·\s*/).filter(Boolean);
        this.syllablesWrapEl.innerHTML = parts
          .map((p) => `<span class="dict-syllable-chunk">${escapeHtml(p)}</span>`)
          .join('<span class="dict-dot" aria-hidden="true">·</span>');
      }
      if (this.hinglishTextEl) this.hinglishTextEl.textContent = data.hinglish || '';
      if (this.englishTextEl) this.englishTextEl.textContent = data.english || '';
      if (this.exampleBoxEl) {
        this.exampleBoxEl.hidden = !data.example;
        this.exampleBoxEl.innerHTML = data.example ? `<strong>Example:</strong> "${escapeHtml(data.example)}"` : '';
      }
    },

    open(rawWord, context) {
      const clean = getCleanWord(rawWord);
      if (!clean) return;
      this.init();

      const myToken = ++this.token;
      state.activeDictWord = clean;
      const shown = String(rawWord).replace(/[^\p{L}\p{N}'’-]/gu, '');
      const display = shown.charAt(0).toUpperCase() + shown.slice(1).toLowerCase();
      const entry = window.DemoData && window.DemoData.dictionary && window.DemoData.dictionary[clean];
      const chunks = algorithmicSyllabify(clean).join(' · ');

      if (entry) {
        this.render({
          word: entry.word || display,
          emoji: entry.emoji,
          phonetic: entry.phonetic,
          syllables: entry.syllables || chunks,
          hinglish: entry.hinglish,
          english: entry.simpleEnglish,
          example: entry.exampleSentence
        });
      } else {
        const ai = window.GeminiService;
        const canAsk = ai && (ai.isConfigured() || ai.hasBackendProxy);
        this.render({
          word: display,
          syllables: chunks,
          hinglish: canAsk ? 'Looking up the meaning...' : 'Meaning not available offline.',
          english: canAsk ? '' : 'This word is not in the built-in dictionary, and AI is not connected to look it up. You can still hear it and see its sound chunks.'
        });

        if (canAsk) {
          ai.defineWord(clean, context).then((res) => {
            if (myToken !== this.token || state.activeDictWord !== clean) return; // closed or replaced
            if (res) {
              this.render({
                word: res.word || display,
                emoji: res.emoji,
                phonetic: res.phonetic,
                syllables: res.syllables && res.syllables.length ? res.syllables.join(' · ') : chunks,
                hinglish: res.hinglish,
                english: res.english,
                example: res.example
              });
            } else {
              this.render({
                word: display,
                syllables: chunks,
                hinglish: 'The meaning could not be loaded.',
                english: 'Check your connection and key in My profile, then tap the word again.'
              });
            }
          });
        }
      }

      if (window.UI) {
        window.UI.openModal(this.modalEl, { onClose: () => { state.activeDictWord = null; this.token++; } });
      } else if (this.modalEl) {
        this.modalEl.classList.add('active');
      }
    },

    close() {
      if (window.UI) window.UI.closeModal(this.modalEl);
      else if (this.modalEl) this.modalEl.classList.remove('active');
      state.activeDictWord = null;
    }
  };

  /* ------------------------------------------------------------------ */
  /* Focus ruler                                                         */
  /* ------------------------------------------------------------------ */

  const ReadingRuler = {
    barHeight: 52,
    lastY: 0,

    init() {
      this.overlayEl = document.getElementById('readingRulerOverlay');
      this.topMaskEl = document.getElementById('rulerTopMask');
      this.highlightBarEl = document.getElementById('rulerHighlightBar');
      this.bottomMaskEl = document.getElementById('rulerBottomMask');

      window.addEventListener('pointermove', (e) => {
        if (state.rulerActive) this.position(e.clientY);
      }, { passive: true });

      // Keyboard users move the ruler with the arrow keys (only when no field has focus)
      window.addEventListener('keydown', (e) => {
        if (!state.rulerActive || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
        const t = e.target;
        if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable || t.closest('.modal-overlay.active'))) return;
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        e.preventDefault();
        this.position(this.lastY + (e.key === 'ArrowDown' ? 28 : -28));
      });

      window.addEventListener('resize', () => {
        if (state.rulerActive) this.position(this.lastY);
      });
    },

    measureBar() {
      const sample = document.querySelector('.reader-paragraph') || document.body;
      const lh = parseFloat(getComputedStyle(sample).lineHeight);
      this.barHeight = Number.isFinite(lh) ? Math.round(lh * 2 + 6) : 52;
    },

    toggle(force) {
      state.rulerActive = typeof force === 'boolean' ? force : !state.rulerActive;
      if (this.overlayEl) {
        this.overlayEl.classList.toggle('active', state.rulerActive);
        if (state.rulerActive) {
          this.measureBar();
          this.position(this.lastY || window.innerHeight / 2);
        }
      }
      return state.rulerActive;
    },

    position(clientY) {
      if (!this.topMaskEl || !this.highlightBarEl || !this.bottomMaskEl) return;
      const y = Math.min(Math.max(clientY, this.barHeight / 2), window.innerHeight - this.barHeight / 2);
      this.lastY = y;
      const top = Math.max(0, y - this.barHeight / 2);
      const bottom = Math.max(0, window.innerHeight - (y + this.barHeight / 2));
      this.topMaskEl.style.height = `${top}px`;
      this.highlightBarEl.style.top = `${top}px`;
      this.highlightBarEl.style.height = `${this.barHeight}px`;
      this.bottomMaskEl.style.height = `${bottom}px`;
    },

    isActive() {
      return state.rulerActive;
    }
  };

  /* ------------------------------------------------------------------ */
  /* Public API                                                          */
  /* ------------------------------------------------------------------ */

  function contextFor(wordEl) {
    const p = wordEl.closest('.reader-paragraph');
    if (!p) return '';
    const text = p.textContent.replace(/\s+/g, ' ').trim();
    const word = wordEl.textContent.trim();
    const at = text.indexOf(word);
    if (at === -1 || text.length <= 300) return text.slice(0, 300);
    const from = Math.max(0, at - 140);
    return text.slice(from, from + 300);
  }

  const ReaderTools = {
    splitSyllables,
    syllabify: algorithmicSyllabify,
    applyBionicToWord,
    transformWord,
    formatParagraphHtml,
    getCleanWord,

    isBionicActive: () => state.bionicActive,
    setBionic: (active) => { state.bionicActive = Boolean(active); },
    toggleBionic: () => { state.bionicActive = !state.bionicActive; return state.bionicActive; },

    isSyllablesActive: () => state.syllablesActive,
    setSyllables: (active) => { state.syllablesActive = Boolean(active); },
    toggleSyllables: () => { state.syllablesActive = !state.syllablesActive; return state.syllablesActive; },

    ruler: ReadingRuler,
    toggleRuler: (force) => ReadingRuler.toggle(force),
    isRulerActive: () => ReadingRuler.isActive(),

    dictionary: VisualDictionary,
    openDictionary: (word, context) => VisualDictionary.open(word, context),
    closeDictionary: () => VisualDictionary.close(),

    /**
     * Click or Enter on a word opens the dictionary. Keyboard: Tab to the text, then use the
     * left and right arrow keys to move between words (one tab stop instead of hundreds).
     */
    attachWordListeners(container) {
      if (!container || container._rtBound) return;
      container._rtBound = true;

      if (!container.hasAttribute('tabindex')) container.setAttribute('tabindex', '0');
      container.setAttribute('role', 'group');
      container.setAttribute('aria-label', 'Lesson text. Use the left and right arrow keys to move between words and press Enter to see a word explained.');

      const open = (el) => {
        const wordEl = el && el.closest ? el.closest('.reader-word') : null;
        if (!wordEl) return;
        const clean = wordEl.getAttribute('data-clean-word') || getCleanWord(wordEl.textContent);
        if (clean) VisualDictionary.open(clean, contextFor(wordEl));
      };

      container.addEventListener('click', (e) => open(e.target));

      container.addEventListener('keydown', (e) => {
        const words = container.querySelectorAll('.reader-word');
        if (!words.length) return;
        const current = e.target.closest ? e.target.closest('.reader-word') : null;

        if (e.key === 'Enter' || e.key === ' ') {
          if (current) {
            e.preventDefault();
            open(current);
          }
          return;
        }
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        const list = Array.prototype.slice.call(words);
        let idx = current ? list.indexOf(current) : (e.key === 'ArrowRight' ? -1 : list.length);
        idx += e.key === 'ArrowRight' ? 1 : -1;
        idx = Math.max(0, Math.min(list.length - 1, idx));
        list[idx].focus({ preventScroll: false });
      });
    },

    init() {
      ReadingRuler.init();
      VisualDictionary.init();
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => ReaderTools.init());
  } else {
    ReaderTools.init();
  }

  window.ReaderTools = ReaderTools;
})(window, document);
