/**
 * MINDFORGE - Speech engine (browser-native Web Speech API)
 *
 * Four separate speech "channels" share one speechSynthesis queue, so each one owns its own generation counter and
 * starting one always stops the others:
 *   reader   readAloud(words)          karaoke reading, emits start / pause / resume / stop / end / boundary
 *   aux      speakText(text, {onEnd})  essay playback, viva feedback, tracer rhymes. Never emits reader events.
 *   word     speakWord(word)           dictionary "hear it slowly". Pauses the reader and resumes it afterwards.
 *   podcast  playPodcast(lines)        two hosts, emits podcast* events
 * Recognition (startListening) is independent and returns the FULL transcript of the session on every result.
 *
 * Design notes
 *  - Text is spoken in short sentence chunks. Chrome silently stops long utterances after about 15 seconds.
 *  - "Pause" cancels the utterance and resumes from the current word. speechSynthesis.pause() is not supported on
 *    Android and is flaky in Chrome, so it is not used.
 *  - Utterances are held in an array while they speak, because Chrome can garbage-collect one and never fire onend.
 */

(function (window) {
  'use strict';

  const synth = ('speechSynthesis' in window && 'SpeechSynthesisUtterance' in window) ? window.speechSynthesis : null;
  const RecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition || null;

  const MAX_CHUNK = 140;

  const MALE_HINTS = ['male', 'prabhat', 'ravi', 'rishi', 'hemant', 'madhur', 'david', 'george', 'mark', 'daniel', 'alex', 'james', 'guy', 'ryan', 'thomas', 'fred', 'arthur'];
  const FEMALE_HINTS = ['female', 'neerja', 'heera', 'veena', 'kalpana', 'swara', 'lekha', 'zira', 'samantha', 'jenny', 'aria', 'karen', 'moira', 'tessa', 'susan', 'hazel', 'libby', 'sonia', 'serena', 'fiona', 'victoria'];

  const state = {
    voices: [],
    voiceLang: 'en-IN',
    selectedVoice: null,        // explicit choice through setVoice()
    rate: 1.0,
    held: [],                   // utterances currently alive (see header note)
    reader: { words: [], chunks: [], playing: false, paused: false, current: -1, gen: 0, gotBoundary: false, estTimer: null },
    aux: { gen: 0, active: false, onEnd: null, onError: null },
    wordGen: 0,
    podGen: 0,
    podcast: null,
    rec: null
  };

  const listeners = {};
  [
    'start', 'pause', 'resume', 'stop', 'boundary', 'end', 'error',
    'podcastStart', 'podcastLineStart', 'podcastLineEnd', 'podcastPause', 'podcastResume', 'podcastStop', 'podcastFinish'
  ].forEach((name) => { listeners[name] = []; });

  function emit(name, data) {
    (listeners[name] || []).slice().forEach((fn) => {
      try { fn(data); } catch (e) { console.error(`[SpeechEngine] listener for "${name}" failed:`, e); }
    });
  }

  /* ----------------------------------------------------------------- */
  /* Voices                                                              */
  /* ----------------------------------------------------------------- */

  function loadVoices() {
    if (!synth) return [];
    state.voices = synth.getVoices() || [];
    return state.voices;
  }

  if (synth) {
    loadVoices();
    if (typeof synth.addEventListener === 'function') synth.addEventListener('voiceschanged', loadVoices);
    else synth.onvoiceschanged = loadVoices;
  }

  const normLang = (l) => String(l || '').replace('_', '-').toLowerCase();
  const hasHint = (voice, hints) => hints.some((h) => voice.name.toLowerCase().indexOf(h) !== -1);

  function voiceScore(v) {
    let s = 0;
    if (/natural|neural|online/i.test(v.name)) s += 3;
    if (/google/i.test(v.name)) s += 2;
    if (v.localService) s += 1;
    return s;
  }

  /**
   * Choose a voice for a language. gender: 'male' | 'female' | undefined. avoid: a voice to exclude.
   * widen: fall back to any English voice when the language has none (or only the excluded one).
   */
  function pickVoice(lang, opts) {
    const o = opts || {};
    const all = state.voices.length ? state.voices : loadVoices();
    if (!all.length) return null;
    const want = normLang(lang || state.voiceLang);
    const primary = want.slice(0, 2);

    let pool = all.filter((v) => normLang(v.lang) === want);
    if (!pool.length) pool = all.filter((v) => normLang(v.lang).slice(0, 2) === primary);
    pool = pool.filter((v) => v !== o.avoid);
    if (!pool.length && o.widen) pool = all.filter((v) => normLang(v.lang).slice(0, 2) === 'en' && v !== o.avoid);
    if (!pool.length && !o.avoid) pool = all.filter((v) => normLang(v.lang).slice(0, 2) === 'en');
    if (!pool.length) return null;

    if (o.gender) {
      const mine = o.gender === 'male' ? MALE_HINTS : FEMALE_HINTS;
      const other = o.gender === 'male' ? FEMALE_HINTS : MALE_HINTS;
      const exact = pool.filter((v) => hasHint(v, mine));
      if (exact.length) pool = exact;
      else {
        const neutral = pool.filter((v) => !hasHint(v, other));
        if (neutral.length) pool = neutral;
      }
    }
    return pool.slice().sort((a, b) => voiceScore(b) - voiceScore(a))[0] || null;
  }

  /** Two hosts. If the device has two usable voices they differ by voice; otherwise by pitch and pace. */
  function podcastVoices() {
    const lang = state.voiceLang;
    const aarav = pickVoice(lang, { gender: 'male', widen: true });
    let riya = pickVoice(lang, { gender: 'female', avoid: aarav, widen: true });
    let a = aarav;
    if (!a && riya) a = pickVoice(lang, { avoid: riya, widen: true });
    if (!riya && a) riya = pickVoice(lang, { avoid: a, widen: true });
    const distinct = Boolean(a && riya && a !== riya);
    return {
      distinct,
      Aarav: { voice: a || riya || null, pitch: distinct ? 1.0 : 0.85, rate: distinct ? 1.0 : 0.97 },
      Riya: { voice: riya || a || null, pitch: distinct ? 1.05 : 1.25, rate: distinct ? 1.0 : 1.03 }
    };
  }

  /* ----------------------------------------------------------------- */
  /* Text preparation                                                    */
  /* ----------------------------------------------------------------- */

  function cleanForSpeech(text) {
    return String(text || '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/[\p{Extended_Pictographic}️‍]/gu, '')
      .replace(/[*_#`>~|·]/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .replace(/\s*\n\s*/g, '\n')
      .trim();
  }

  function chunkSentences(text) {
    const parts = text.match(/[^.!?।\n]+[.!?।]*["')\]]*\s*|\n+/g) || [text];
    const pieces = [];
    parts.forEach((raw) => {
      let p = raw.trim();
      while (p.length > MAX_CHUNK) {
        let cut = p.lastIndexOf(',', MAX_CHUNK);
        if (cut < 40) cut = p.lastIndexOf(' ', MAX_CHUNK);
        if (cut < 20) cut = MAX_CHUNK;
        pieces.push(p.slice(0, cut + 1).trim());
        p = p.slice(cut + 1).trim();
      }
      if (p) pieces.push(p);
    });
    const merged = [];
    pieces.forEach((c) => {
      const last = merged[merged.length - 1];
      if (last && last.length + c.length < 60) merged[merged.length - 1] = last + ' ' + c;
      else merged.push(c);
    });
    return merged;
  }

  /* ----------------------------------------------------------------- */
  /* Low-level speaking                                                  */
  /* ----------------------------------------------------------------- */

  function makeUtterance(text, o) {
    const u = new window.SpeechSynthesisUtterance(text);
    if (o.voice) { u.voice = o.voice; u.lang = o.voice.lang; } else if (o.lang) { u.lang = o.lang; }
    u.rate = o.rate || 1;
    u.pitch = o.pitch || 1;
    u.volume = o.volume == null ? 1 : o.volume;
    return u;
  }

  function hold(u) { state.held.push(u); }
  function release(u) {
    const i = state.held.indexOf(u);
    if (i !== -1) state.held.splice(i, 1);
  }

  function cancelSynth() {
    if (synth) synth.cancel();
    state.held.length = 0;
  }

  // Chrome drops a speak() that directly follows a cancel(), so give the engine a moment
  function enqueue(u, isCurrent) {
    if (synth.speaking || synth.pending) {
      synth.cancel();
      setTimeout(() => { if (isCurrent()) synth.speak(u); }, 60);
    } else {
      synth.speak(u);
    }
  }

  /**
   * Speak chunks one after another.
   * hooks: decorate(u, i) | onChunkStart(i) | onDone() | onError(code). isCurrent() says whether this run is still wanted.
   */
  function speakSequence(chunks, voiceOpts, isCurrent, hooks) {
    let i = 0;
    const next = () => {
      if (!isCurrent()) return;
      if (i >= chunks.length) { if (hooks.onDone) hooks.onDone(); return; }
      const idx = i++;
      const text = chunks[idx];
      const u = makeUtterance(text, voiceOpts);
      hold(u);
      let settled = false;
      const watchdog = setTimeout(() => {
        // onend never arrived (a known engine bug): treat the chunk as finished
        if (settled || !isCurrent()) return;
        settled = true;
        release(u);
        if (synth) synth.cancel();
        next();
      }, text.length * 110 / (voiceOpts.rate || 1) + 6000);

      if (hooks.decorate) hooks.decorate(u, idx);
      u.onstart = () => { if (isCurrent() && hooks.onChunkStart) hooks.onChunkStart(idx); };
      u.onend = () => {
        if (settled) return;
        settled = true;
        clearTimeout(watchdog);
        release(u);
        next();
      };
      u.onerror = (e) => {
        if (settled) return;
        settled = true;
        clearTimeout(watchdog);
        release(u);
        if (!isCurrent()) return;
        const code = e && e.error;
        if (code === 'canceled' || code === 'interrupted') return;
        if (hooks.onError) hooks.onError(code || 'speech-error');
      };
      enqueue(u, isCurrent);
    };
    next();
  }

  /* ----------------------------------------------------------------- */
  /* Reader channel                                                      */
  /* ----------------------------------------------------------------- */

  function buildReaderChunks(words, startIdx) {
    const chunks = [];
    let cur = null;
    for (let i = startIdx; i < words.length; i++) {
      const w = words[i];
      if (!cur) cur = { first: i, words: [], starts: [], text: '' };
      cur.starts.push(cur.text.length ? cur.text.length + 1 : 0);
      cur.text += (cur.text ? ' ' : '') + w;
      cur.words.push(w);
      const sentenceEnd = /[.!?।:;]["')\]]*$/.test(w);
      if ((sentenceEnd && cur.text.length >= 24) || cur.text.length >= MAX_CHUNK) {
        chunks.push(cur);
        cur = null;
      }
    }
    if (cur) chunks.push(cur);
    return chunks;
  }

  function clearEstimate() {
    const r = state.reader;
    if (r.estTimer) { clearTimeout(r.estTimer); r.estTimer = null; }
  }

  function emitBoundary(wordIndex) {
    const r = state.reader;
    r.current = wordIndex;
    emit('boundary', { wordIndex, word: r.words[wordIndex] || '', charIndex: 0 });
  }

  // Some voices (many Android and iOS ones) never fire word boundaries. Step through the chunk by estimated timing.
  function startEstimate(chunk, myGen) {
    const r = state.reader;
    clearEstimate();
    const msPerChar = 62 / state.rate;
    let wi = 0;
    const advance = () => {
      if (r.gen !== myGen || r.gotBoundary || !r.playing || r.paused) return;
      wi++;
      if (wi >= chunk.words.length) return;
      emitBoundary(chunk.first + wi);
      r.estTimer = setTimeout(advance, (chunk.words[wi].length + 1) * msPerChar);
    };
    r.estTimer = setTimeout(advance, (chunk.words[0].length + 1) * msPerChar + 250);
  }

  function readerSpeak(startIdx, quiet) {
    const r = state.reader;
    cancelSynth();
    clearEstimate();
    const myGen = ++r.gen;
    r.chunks = buildReaderChunks(r.words, startIdx);
    if (!r.chunks.length) { readerFinish(); return false; }

    r.playing = true;
    r.paused = false;
    r.current = startIdx;
    r.gotBoundary = false;
    let announced = false;
    const voice = state.selectedVoice || pickVoice(state.voiceLang);

    speakSequence(
      r.chunks.map((c) => c.text),
      { voice, lang: state.voiceLang, rate: state.rate },
      () => r.gen === myGen,
      {
        decorate(u, idx) {
          const chunk = r.chunks[idx];
          u.onboundary = (event) => {
            if (r.gen !== myGen) return;
            if (event.name && event.name !== 'word') return;
            r.gotBoundary = true;
            clearEstimate();
            let w = 0;
            for (let k = 0; k < chunk.starts.length; k++) {
              if (chunk.starts[k] <= event.charIndex) w = k; else break;
            }
            emitBoundary(chunk.first + w);
          };
        },
        onChunkStart(idx) {
          const chunk = r.chunks[idx];
          if (!announced) {
            announced = true;
            if (!quiet) emit('start', { startIndex: startIdx, totalWords: r.words.length });
          }
          r.gotBoundary = false;
          emitBoundary(chunk.first);
          startEstimate(chunk, myGen);
        },
        onDone() { readerFinish(); },
        onError(code) {
          r.playing = false;
          r.paused = false;
          clearEstimate();
          emit('error', { error: code });
          emit('stop', {});
        }
      }
    );
    return true;
  }

  function readerFinish() {
    const r = state.reader;
    clearEstimate();
    r.gen++;
    r.playing = false;
    r.paused = false;
    r.current = -1;
    emit('end', { completed: true });
  }

  function stopReader() {
    const r = state.reader;
    const wasActive = r.playing || r.paused;
    r.gen++;
    clearEstimate();
    r.playing = false;
    r.paused = false;
    r.current = -1;
    return wasActive;
  }

  /* ----------------------------------------------------------------- */
  /* Aux channel (one-off speech with a completion callback)             */
  /* ----------------------------------------------------------------- */

  function settleAux(kind, err) {
    const a = state.aux;
    if (!a.active) return;
    a.active = false;
    const cb = kind === 'error' ? a.onError : a.onEnd;
    a.onEnd = null;
    a.onError = null;
    if (typeof cb === 'function') {
      try { cb(err); } catch (e) { console.error('[SpeechEngine] speakText callback failed:', e); }
    }
  }

  function stopAux() {
    state.aux.gen++;
    settleAux('end');
  }

  /* ----------------------------------------------------------------- */
  /* Public API                                                          */
  /* ----------------------------------------------------------------- */

  const SpeechEngine = {
    isSupported: Boolean(synth),
    isRecognitionSupported: Boolean(RecognitionAPI),

    on(event, callback) {
      if (listeners[event] && typeof callback === 'function') listeners[event].push(callback);
      return this;
    },

    off(event, callback) {
      if (listeners[event]) listeners[event] = listeners[event].filter((fn) => fn !== callback);
      return this;
    },

    getState() {
      const r = state.reader;
      return {
        isPlaying: r.playing,
        isPaused: r.paused,
        rate: state.rate,
        currentWordIndex: r.current,
        totalWords: r.words.length
      };
    },

    setRate(newRate) {
      const parsed = parseFloat(newRate);
      if (isNaN(parsed) || parsed <= 0) return;
      state.rate = Math.max(0.5, Math.min(2.0, parsed));
      const r = state.reader;
      if (r.playing && !r.paused) readerSpeak(Math.max(0, r.current), true);
    },

    getRate() { return state.rate; },
    getVoices() { return state.voices.length ? state.voices : loadVoices(); },

    setVoice(voiceOrName) {
      if (!voiceOrName) { state.selectedVoice = null; return; }
      if (typeof voiceOrName === 'string') {
        const found = this.getVoices().find((v) => v.name === voiceOrName);
        if (found) state.selectedVoice = found;
      } else {
        state.selectedVoice = voiceOrName;
      }
    },

    setVoiceLang(lang) {
      if (!lang) return;
      state.voiceLang = String(lang);
    },

    getVoiceLang() { return state.voiceLang; },

    /** Tells the UI whether the two podcast hosts will really sound different on this device. */
    getPodcastVoiceInfo() {
      const v = podcastVoices();
      return {
        distinct: v.distinct,
        aarav: v.Aarav.voice ? v.Aarav.voice.name : null,
        riya: v.Riya.voice ? v.Riya.voice.name : null
      };
    },

    /* ---------------- reader ---------------- */

    /** Karaoke reading of a word list. Emits start / boundary / end. */
    readAloud(words, options) {
      const o = options || {};
      if (!synth) {
        console.warn('[SpeechEngine] speech synthesis is not supported in this browser.');
        emit('error', { error: 'NOT_SUPPORTED' });
        return false;
      }
      const list = Array.isArray(words) ? words.filter(Boolean) : (String(words || '').match(/\S+/g) || []);
      if (!list.length) return false;

      this.stopAll();
      state.reader.words = list;
      const start = typeof o.startIndex === 'number' ? Math.max(0, Math.min(list.length - 1, o.startIndex)) : 0;
      return readerSpeak(start, false);
    },

    pause() {
      const r = state.reader;
      if (!r.playing || r.paused) return false;
      r.paused = true;
      r.gen++;
      clearEstimate();
      cancelSynth();
      emit('pause', { currentWordIndex: r.current });
      return true;
    },

    resume() {
      const r = state.reader;
      if (!r.playing || !r.paused) return false;
      emit('resume', { currentWordIndex: r.current });
      readerSpeak(Math.max(0, r.current), true);
      return true;
    },

    togglePlayPause(words) {
      const r = state.reader;
      if (!r.playing) return this.readAloud(words);
      return r.paused ? this.resume() : this.pause();
    },

    /** Stops the reader and any one-off speech. The podcast and the microphone are left alone (see stopAll). */
    stop() {
      const wasReader = stopReader();
      stopAux();
      state.wordGen++;
      cancelSynth();
      if (wasReader) emit('stop', {});
      return true;
    },

    /** Stops everything that makes or listens to sound. Used when the tab changes. */
    stopAll() {
      this.stop();
      this.stopPodcast();
      this.stopListening();
      return true;
    },

    /* ---------------- aux ---------------- */

    /**
     * Speak text once (essay, viva feedback, tracer rhyme). Calls onEnd exactly once when it finishes or is stopped,
     * or onError(code) exactly once if it fails. Never emits reader events.
     */
    speakText(textOrWords, options) {
      const o = options || {};
      const text = cleanForSpeech(Array.isArray(textOrWords) ? textOrWords.join(' ') : textOrWords);

      if (!synth) {
        if (typeof o.onError === 'function') setTimeout(() => o.onError('NOT_SUPPORTED'), 0);
        return false;
      }
      if (!text) {
        if (typeof o.onEnd === 'function') setTimeout(() => o.onEnd(), 0);
        return false;
      }

      this.stopAll();
      const a = state.aux;
      const myGen = ++a.gen;
      a.active = true;
      a.onEnd = o.onEnd || null;
      a.onError = o.onError || null;

      const lang = o.lang || state.voiceLang;
      const voice = state.selectedVoice || pickVoice(lang);
      speakSequence(
        chunkSentences(text),
        { voice, lang, rate: o.rate || 1, pitch: o.pitch || 1 },
        () => a.gen === myGen,
        {
          onDone() { settleAux('end'); },
          onError(code) { settleAux('error', code); }
        }
      );
      return true;
    },

    /** One word, slowly. Pauses the reader while it speaks and resumes it afterwards. */
    speakWord(word, options) {
      const o = options || {};
      if (!synth) return false;
      const clean = String(word || '').replace(/[^\p{L}\p{N}'’-]/gu, '').trim();
      if (!clean) return false;

      const r = state.reader;
      const wasReading = r.playing && !r.paused;
      if (wasReading) this.pause();
      stopAux();
      this.stopPodcast();
      cancelSynth();

      const myGen = ++state.wordGen;
      const voice = state.selectedVoice || pickVoice('en-IN');
      const u = makeUtterance(clean, { voice, lang: 'en-IN', rate: o.rate || 0.65, pitch: o.pitch || 1 });
      hold(u);
      const done = () => {
        release(u);
        if (state.wordGen !== myGen) return;
        state.wordGen++;
        if (typeof o.onEnd === 'function') { try { o.onEnd(); } catch (e) { /* caller error */ } }
        if (wasReading && state.reader.paused) this.resume();
      };
      u.onend = done;
      u.onerror = done;
      enqueue(u, () => state.wordGen === myGen);
      return true;
    },

    /* ---------------- podcast ---------------- */

    playPodcast(lines, options) {
      const o = options || {};
      if (!synth || !Array.isArray(lines) || !lines.length) return false;

      this.stop();
      this.stopListening();
      if (state.podcast) { state.podcast.gen++; clearTimeout(state.podcast.timer); }

      const start = typeof o.startIndex === 'number' ? Math.max(0, Math.min(lines.length - 1, o.startIndex)) : 0;
      state.podcast = {
        lines,
        currentIndex: start,
        isPlaying: true,
        isPaused: false,
        gen: ++state.podGen,
        timer: null,
        options: o,
        voices: podcastVoices()
      };
      emit('podcastStart', { totalLines: lines.length, startIndex: start, distinctVoices: state.podcast.voices.distinct });
      return this.speakPodcastLine(start);
    },

    speakPodcastLine(index) {
      const p = state.podcast;
      if (!synth || !p) return false;
      clearTimeout(p.timer);

      if (index >= p.lines.length) {
        p.isPlaying = false;
        p.isPaused = false;
        p.currentIndex = -1;
        p.gen++;
        emit('podcastFinish', { completed: true });
        if (typeof p.options.onFinish === 'function') p.options.onFinish();
        return true;
      }

      cancelSynth();
      const myGen = ++p.gen;
      const line = p.lines[index];
      p.currentIndex = index;
      p.isPlaying = true;
      p.isPaused = false;

      const who = line.speaker === 'Riya' ? 'Riya' : 'Aarav';
      const cfg = p.voices[who];
      const text = cleanForSpeech(line.text);
      const current = () => state.podcast === p && p.gen === myGen;

      speakSequence(
        chunkSentences(text),
        { voice: cfg.voice, lang: state.voiceLang, rate: cfg.rate, pitch: cfg.pitch },
        current,
        {
          onChunkStart(i) {
            if (i !== 0) return;
            emit('podcastLineStart', { index, line, speaker: who, avatar: line.avatar, totalLines: p.lines.length });
            if (typeof p.options.onLineStart === 'function') p.options.onLineStart(index, line);
          },
          onDone() {
            emit('podcastLineEnd', { index, line });
            p.timer = setTimeout(() => {
              if (current() && p.isPlaying && !p.isPaused) SpeechEngine.speakPodcastLine(index + 1);
            }, 400);
          },
          onError(code) {
            console.warn('[SpeechEngine] podcast line failed:', code);
            if (code === 'not-allowed') { SpeechEngine.stopPodcast(); return; }
            p.timer = setTimeout(() => {
              if (current() && p.isPlaying && !p.isPaused) SpeechEngine.speakPodcastLine(index + 1);
            }, 300);
          }
        }
      );
      return true;
    },

    pausePodcast() {
      const p = state.podcast;
      if (!p || !p.isPlaying || p.isPaused) return false;
      clearTimeout(p.timer);
      p.isPaused = true;
      p.gen++;
      cancelSynth();
      emit('podcastPause', { currentIndex: p.currentIndex });
      return true;
    },

    resumePodcast() {
      const p = state.podcast;
      if (!p || !p.isPlaying || !p.isPaused) return false;
      p.isPaused = false;
      emit('podcastResume', { currentIndex: p.currentIndex });
      return this.speakPodcastLine(p.currentIndex);
    },

    stopPodcast() {
      const p = state.podcast;
      if (!p) return true;
      const wasActive = p.isPlaying || p.isPaused;
      clearTimeout(p.timer);
      p.gen++;
      p.isPlaying = false;
      p.isPaused = false;
      p.currentIndex = -1;
      if (wasActive) {
        cancelSynth();
        emit('podcastStop', {});
      }
      return true;
    },

    jumpToPodcastLine(index) {
      const p = state.podcast;
      if (!p || !p.lines) return false;
      const target = Math.max(0, Math.min(index, p.lines.length - 1));
      if (p.isPaused || !p.isPlaying) {
        p.isPlaying = true;
        p.isPaused = false;
        emit('podcastResume', { currentIndex: target });
      }
      return this.speakPodcastLine(target);
    },

    getPodcastState() {
      const p = state.podcast;
      if (!p) return { isPlaying: false, isPaused: false, currentIndex: -1, totalLines: 0 };
      return { isPlaying: p.isPlaying, isPaused: p.isPaused, currentIndex: p.currentIndex, totalLines: p.lines.length };
    },

    speakDialogue(lines, onLineStart, onFinish) {
      return this.playPodcast(lines, { onLineStart, onFinish });
    },

    /* ---------------- recognition ---------------- */

    /**
     * Microphone to text.
     * options: { lang, continuous, onStart, onResult, onError, onEnd }
     * onResult({ text, isFinal, finalTranscript, interimTranscript }) where text is the FULL transcript of this
     * session so far (earlier sentences included). Continuous mode restarts itself after a silence timeout and only
     * calls onEnd once, when the session is really over. Returns a handle with stop().
     */
    startListening(options) {
      const o = options || {};
      if (!RecognitionAPI) {
        if (typeof o.onError === 'function') setTimeout(() => o.onError('NOT_SUPPORTED'), 0);
        return null;
      }

      // Do not listen to our own voice
      this.stop();
      this.stopPodcast();
      if (state.rec) {
        const old = state.rec;
        state.rec = null;
        old.wanted = false;
        try { old.rec.abort(); } catch (e) { /* already stopped */ }
      }

      const continuous = Boolean(o.continuous);
      const join = (...parts) => parts.map((s) => String(s || '').trim()).filter(Boolean).join(' ');
      const session = { wanted: true, sessionFinal: '', instFinal: '', rec: null, announced: false, lastStart: 0, quickEnds: 0 };
      state.rec = session;

      const finish = () => {
        if (state.rec !== session) return;
        state.rec = null;
        session.wanted = false;
        if (typeof o.onEnd === 'function') o.onEnd();
      };
      session.finish = finish;
      const fail = (code) => {
        if (state.rec !== session) return;
        session.wanted = false;
        if (typeof o.onError === 'function') o.onError(code);
      };

      const begin = () => {
        const rec = new RecognitionAPI();
        session.rec = rec;
        session.instFinal = '';
        rec.lang = o.lang || 'en-IN';
        rec.continuous = continuous;
        rec.interimResults = true;
        rec.maxAlternatives = 1;

        rec.onstart = () => {
          if (state.rec !== session || session.announced) return;
          session.announced = true;
          if (typeof o.onStart === 'function') o.onStart();
        };

        rec.onresult = (event) => {
          if (state.rec !== session) return;
          let fin = '';
          let interim = '';
          for (let i = 0; i < event.results.length; i++) {
            const piece = event.results[i][0].transcript;
            if (event.results[i].isFinal) fin += piece; else interim += piece;
          }
          session.instFinal = fin;
          if (typeof o.onResult === 'function') {
            const last = event.results[event.results.length - 1];
            o.onResult({
              text: join(session.sessionFinal, fin, interim),
              isFinal: Boolean(last && last.isFinal && !interim),
              finalTranscript: join(session.sessionFinal, fin),
              interimTranscript: interim.trim()
            });
          }
        };

        rec.onerror = (event) => {
          if (state.rec !== session) return;
          const code = event.error;
          if (code === 'aborted') return;
          if (code === 'no-speech' && continuous && session.wanted) return; // onend restarts the session
          fail(code);
        };

        rec.onend = () => {
          if (state.rec !== session) return;
          session.sessionFinal = join(session.sessionFinal, session.instFinal);
          session.instFinal = '';
          if (session.wanted && continuous) {
            // Silence timeout: carry on listening. Guard against an endless instant-restart loop.
            session.quickEnds = Date.now() - session.lastStart < 700 ? session.quickEnds + 1 : 0;
            if (session.quickEnds > 4) { fail('unavailable'); finish(); return; }
            setTimeout(() => {
              if (state.rec !== session || !session.wanted) return;
              try { begin(); } catch (e) { fail('start-failed'); finish(); }
            }, 150);
            return;
          }
          finish();
        };

        session.lastStart = Date.now();
        rec.start();
      };

      try {
        begin();
      } catch (err) {
        state.rec = null;
        if (typeof o.onError === 'function') o.onError((err && err.name) || 'start-failed');
        return null;
      }
      return { stop: () => SpeechEngine.stopListening(), abort: () => SpeechEngine.stopListening() };
    },

    startRecognition(options) { return this.startListening(options); },

    stopListening() {
      const s = state.rec;
      if (!s) return;
      s.wanted = false;
      try { s.rec.stop(); } catch (e) { /* not running */ }
      // If the browser never reports the end, close the session ourselves
      setTimeout(() => {
        if (state.rec === s && typeof s.finish === 'function') s.finish();
      }, 1500);
    }
  };

  window.SpeechEngine = SpeechEngine;
})(window);
