/* ==========================================================================
   PARASITE - Synthesized Audio System
   No external audio files. Everything is generated with WebAudio on the fly.
   Nothing plays until the user has interacted with the page at least once
   (browser autoplay policies + explicit design requirement).

   Organized into named THEMES, one per gameplay context:
     human, parasite, meeting, vote, sabotage, kill, taskComplete, victoryDefeat
   plus a small "ui" theme for generic interface feedback (click/toggle/error/notify).

   Settings (muted, volume, reducedAudio) persist to localStorage and are
   shared with the "reduced motion" preference so low-stimulation players get
   a calmer, shorter, less startling experience automatically.
   ========================================================================== */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'parasite_audio_settings_v1';

  function systemPrefersReducedMotion() {
    try {
      return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) {
      return false;
    }
  }

  const defaultSettings = {
    muted: false,
    volume: 0.6,
    // null = "follow system prefers-reduced-motion"; true/false = explicit user override.
    reducedAudio: null,
  };

  function clampVolume(value, fallback = defaultSettings.volume) {
    const numeric = (typeof value === 'number' || typeof value === 'string')
      ? Number(value)
      : NaN;
    return Number.isFinite(numeric) ? Math.max(0, Math.min(1, numeric)) : fallback;
  }

  function normalizeSettings(saved) {
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
      return Object.assign({}, defaultSettings);
    }
    return {
      muted: typeof saved.muted === 'boolean' ? saved.muted : defaultSettings.muted,
      volume: clampVolume(saved.volume),
      reducedAudio: typeof saved.reducedAudio === 'boolean' ? saved.reducedAudio : null,
    };
  }

  let settings = Object.assign({}, defaultSettings);
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    settings = normalizeSettings(saved);
  } catch (e) {
    /* ignore malformed storage */
  }

  function reducedAudioActive() {
    return settings.reducedAudio === null ? systemPrefersReducedMotion() : !!settings.reducedAudio;
  }

  let ctx = null;
  let masterGain = null;
  let unlocked = false;
  let reactorLoopNodes = null;

  function ensureContext() {
    if (ctx) return ctx;
    const AC = global.AudioContext || global.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    masterGain = ctx.createGain();
    masterGain.gain.value = settings.muted ? 0 : settings.volume;
    masterGain.connect(ctx.destination);
    return ctx;
  }

  function unlock() {
    if (unlocked) return;
    const c = ensureContext();
    if (!c) return;
    if (c.state === 'suspended') Promise.resolve(c.resume()).catch(() => {});
    unlocked = true;
  }

  ['pointerdown', 'keydown', 'touchstart'].forEach((evt) => {
    document.addEventListener(evt, unlock, { once: true, passive: true });
  });

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch (e) {
      /* ignore */
    }
  }

  function now() {
    return ctx ? ctx.currentTime : 0;
  }

  function envGain(startVal, atk, dec, sustainVal, holdTime, rel, t0) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(startVal, 0.0001), t0 + atk);
    g.gain.exponentialRampToValueAtTime(
      Math.max(sustainVal, 0.0001),
      t0 + atk + dec
    );
    g.gain.setValueAtTime(
      Math.max(sustainVal, 0.0001),
      t0 + atk + dec + holdTime
    );
    g.gain.exponentialRampToValueAtTime(
      0.0001,
      t0 + atk + dec + holdTime + rel
    );
    return g;
  }

  /* When reduced-audio is active, sounds are shortened, softened and stripped
     of harsh/startling elements (sharp attacks, long noise bursts, loops). */
  function shapeForReducedAudio(opts) {
    if (!reducedAudioActive()) return opts;
    const o = Object.assign({}, opts);
    o.gain = (o.gain || 0.2) * 0.55;
    o.dur = Math.min(o.dur ?? 0.2, 0.16);
    o.rel = Math.min(o.rel ?? 0.15, 0.1);
    o.hold = 0;
    o.atk = Math.max(o.atk ?? 0.005, 0.01);
    return o;
  }

  function tone(opts) {
    if (!ctx || settings.muted) return;
    const {
      freq = 440,
      type = 'sine',
      dur = 0.2,
      atk = 0.005,
      dec = 0.05,
      sustain = 0.4,
      hold = 0.05,
      rel = 0.15,
      gain = 0.3,
      detune = 0,
      freqEnd = null,
      delay = 0,
    } = shapeForReducedAudio(opts);
    const t0 = now() + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (freqEnd) osc.frequency.exponentialRampToValueAtTime(freqEnd, t0 + dur);
    osc.detune.value = detune;
    const g = envGain(gain, atk, dec, gain * sustain, hold, rel, t0);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(t0);
    osc.stop(t0 + atk + dec + hold + rel + 0.05);
  }

  function noise(opts) {
    if (!ctx || settings.muted) return;
    if (reducedAudioActive() && opts.startle) return; // skip harsh startle bursts entirely
    const { dur = 0.3, gain = 0.2, delay = 0, filterFreq = 1200, type = 'lowpass' } = shapeForReducedAudio(opts);
    const t0 = now() + delay;
    const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = filterFreq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(masterGain);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
  }

  function chord(freqs, opts, spread = 0) {
    const effSpread = reducedAudioActive() ? spread * 0.6 : spread;
    const list = reducedAudioActive() ? freqs.slice(0, Math.max(1, Math.ceil(freqs.length / 2))) : freqs;
    list.forEach((f, i) =>
      tone(Object.assign({}, opts, { freq: f, delay: (opts.delay || 0) + i * effSpread }))
    );
  }

  /* ---------------------------------------------------------------------
     THEMES — one set of related sound cues per gameplay context.
     Each theme's functions guard on ensureContext() before generating audio.
     --------------------------------------------------------------------- */

  const themes = {
    ui: {
      click() {
        if (!ensureContext()) return;
        tone({ freq: 720, type: 'square', dur: 0.06, gain: 0.12, rel: 0.05, hold: 0 });
      },
      toggle() {
        if (!ensureContext()) return;
        tone({ freq: 500, freqEnd: 900, type: 'square', dur: 0.09, gain: 0.15, rel: 0.06 });
      },
      error() {
        if (!ensureContext()) return;
        tone({ freq: 220, freqEnd: 140, type: 'sawtooth', dur: 0.2, gain: 0.2, rel: 0.15 });
      },
      notify() {
        if (!ensureContext()) return;
        chord([660, 880], { type: 'triangle', dur: 0.15, gain: 0.18, rel: 0.15 }, 0.08);
      },
      moveStart() {
        if (!ensureContext()) return;
        tone({ freq: 300, freqEnd: 500, type: 'sine', dur: 0.15, gain: 0.12, rel: 0.1 });
      },
    },

    human: {
      roleHuman() {
        if (!ensureContext()) return;
        chord([220, 330, 440], { type: 'sine', dur: 0.5, gain: 0.22, rel: 0.5, atk: 0.02 }, 0.09);
      },
    },

    parasite: {
      roleParasite() {
        if (!ensureContext()) return;
        tone({ freq: 90, type: 'sawtooth', dur: 0.7, gain: 0.28, rel: 0.6, detune: -20 });
        tone({ freq: 180, type: 'sawtooth', freqEnd: 70, dur: 0.9, gain: 0.2, rel: 0.7, delay: 0.08 });
        noise({ dur: 0.6, gain: 0.08, filterFreq: 400 });
      },
    },

    meeting: {
      meetingCalled() {
        if (!ensureContext()) return;
        chord([880, 660, 880, 660], { type: 'square', dur: 0.12, gain: 0.22, rel: 0.1 }, 0.14);
      },
      bodyReport() {
        if (!ensureContext()) return;
        chord([700, 700, 700], { type: 'square', dur: 0.09, gain: 0.24, rel: 0.08 }, 0.14);
      },
    },

    vote: {
      votingStarted() {
        if (!ensureContext()) return;
        tone({ freq: 440, type: 'triangle', dur: 0.18, gain: 0.2, rel: 0.15 });
        tone({ freq: 330, type: 'triangle', dur: 0.18, gain: 0.2, rel: 0.2, delay: 0.15 });
      },
      voteCast() {
        if (!ensureContext()) return;
        tone({ freq: 520, type: 'sine', dur: 0.1, gain: 0.18, rel: 0.1 });
      },
    },

    sabotage: {
      sabotageAlarm() {
        if (!ensureContext()) return;
        chord([500, 700], { type: 'sawtooth', dur: 0.3, gain: 0.2, rel: 0.2 }, 0.2);
      },
      reactorMeltdown() {
        if (!ensureContext()) return;
        const reps = reducedAudioActive() ? 1 : 3;
        for (let i = 0; i < reps; i++) {
          tone({ freq: 400, freqEnd: 900, type: 'sawtooth', dur: 0.4, gain: 0.22, rel: 0.1, delay: i * 0.45 });
        }
      },
      doorsLocked() {
        if (!ensureContext()) return;
        tone({ freq: 200, type: 'square', dur: 0.15, gain: 0.22, rel: 0.05 });
        noise({ dur: 0.1, gain: 0.15, filterFreq: 800 });
      },
      commsDown() {
        if (!ensureContext()) return;
        noise({ dur: 0.4, gain: 0.15, filterFreq: 2000, type: 'highpass' });
      },
      startReactorLoop() {
        if (!ensureContext() || reactorLoopNodes || settings.muted) return;
        if (reducedAudioActive()) return; // no continuous drones in reduced-audio mode
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = 3.5;
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = 0.15;
        const carrier = ctx.createOscillator();
        carrier.type = 'sawtooth';
        carrier.frequency.value = 220;
        const g = ctx.createGain();
        g.gain.value = 0.06;
        osc.connect(lfoGain);
        lfoGain.connect(g.gain);
        carrier.connect(g);
        g.connect(masterGain);
        osc.start();
        carrier.start();
        reactorLoopNodes = { osc, carrier, g };
      },
      stopReactorLoop() {
        if (!reactorLoopNodes) return;
        try {
          reactorLoopNodes.osc.stop();
          reactorLoopNodes.carrier.stop();
        } catch (e) {
          /* already stopped */
        }
        reactorLoopNodes = null;
      },
    },

    kill: {
      killConfirm() {
        if (!ensureContext()) return;
        tone({ freq: 140, freqEnd: 40, type: 'sawtooth', dur: 0.35, gain: 0.3, rel: 0.3 });
        noise({ dur: 0.25, gain: 0.15, filterFreq: 300, startle: true });
      },
    },

    taskComplete: {
      taskComplete() {
        if (!ensureContext()) return;
        chord([523, 659, 784, 1046], { type: 'sine', dur: 0.12, gain: 0.2, rel: 0.15 }, 0.06);
      },
      taskFail() {
        if (!ensureContext()) return;
        tone({ freq: 300, freqEnd: 150, type: 'sawtooth', dur: 0.25, gain: 0.2, rel: 0.2 });
      },
    },

    victoryDefeat: {
      victory() {
        if (!ensureContext()) return;
        chord([523, 659, 784, 1046, 1318], { type: 'triangle', dur: 0.35, gain: 0.24, rel: 0.4 }, 0.12);
      },
      defeat() {
        if (!ensureContext()) return;
        chord([392, 349, 293, 220], { type: 'sawtooth', dur: 0.45, gain: 0.22, rel: 0.4 }, 0.18);
      },
    },
  };

  // Flatten themes into one lookup so existing call sites (sfx('name')) keep working.
  const sfx = {};
  Object.keys(themes).forEach((themeName) => {
    Object.keys(themes[themeName]).forEach((cueName) => {
      sfx[cueName] = themes[themeName][cueName];
    });
  });

  function setMuted(m) {
    settings.muted = !!m;
    if (masterGain) masterGain.gain.value = settings.muted ? 0 : settings.volume;
    if (settings.muted) sfx.stopReactorLoop();
    persist();
  }

  function setVolume(v) {
    settings.volume = clampVolume(v, settings.volume);
    if (masterGain && !settings.muted) masterGain.gain.value = settings.volume;
    persist();
  }

  function setReducedAudio(v) {
    // v === null resets to "follow system preference"
    settings.reducedAudio = v === null ? null : !!v;
    if (reducedAudioActive()) sfx.stopReactorLoop();
    persist();
  }

  global.ParasiteAudio = {
    sfx,
    themes,
    unlock,
    setMuted,
    setVolume,
    setReducedAudio,
    isMuted: () => settings.muted,
    getVolume: () => settings.volume,
    isReducedAudio: reducedAudioActive,
    reducedAudioIsExplicit: () => settings.reducedAudio !== null,
    prefersReducedMotion: systemPrefersReducedMotion,
  };
})(window);
