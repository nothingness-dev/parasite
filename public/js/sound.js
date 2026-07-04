/* ==========================================================================
   PARASITE — Synthesized SFX Engine
   No external audio files. Everything is generated with WebAudio on the fly.
   Nothing plays until the user has interacted with the page at least once
   (browser autoplay policies + explicit design requirement).
   ========================================================================== */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'parasite_audio_settings_v1';

  const defaultSettings = { muted: false, volume: 0.6 };

  let settings = Object.assign({}, defaultSettings);
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved) settings = Object.assign({}, defaultSettings, saved);
  } catch (e) {
    /* ignore malformed storage */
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
    if (c.state === 'suspended') c.resume();
    unlocked = true;
  }

  // Unlock on first genuine user gesture, anywhere on the page.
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

  function tone({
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
  }) {
    if (!ctx || settings.muted) return;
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

  function noise({ dur = 0.3, gain = 0.2, delay = 0, filterFreq = 1200, type = 'lowpass' }) {
    if (!ctx || settings.muted) return;
    const t0 = now() + delay;
    const bufferSize = ctx.sampleRate * dur;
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
    freqs.forEach((f, i) =>
      tone(Object.assign({}, opts, { freq: f, delay: (opts.delay || 0) + i * spread }))
    );
  }

  // ---- Sound library --------------------------------------------------
  const sfx = {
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
    roleHuman() {
      if (!ensureContext()) return;
      chord([220, 330, 440], { type: 'sine', dur: 0.5, gain: 0.22, rel: 0.5, atk: 0.02 }, 0.09);
    },
    roleParasite() {
      if (!ensureContext()) return;
      tone({ freq: 90, type: 'sawtooth', dur: 0.7, gain: 0.28, rel: 0.6, detune: -20 });
      tone({ freq: 180, type: 'sawtooth', freqEnd: 70, dur: 0.9, gain: 0.2, rel: 0.7, delay: 0.08 });
      noise({ dur: 0.6, gain: 0.08, filterFreq: 400 });
    },
    meetingCalled() {
      if (!ensureContext()) return;
      chord([880, 660, 880, 660], { type: 'square', dur: 0.12, gain: 0.22, rel: 0.1 }, 0.14);
    },
    votingStarted() {
      if (!ensureContext()) return;
      tone({ freq: 440, type: 'triangle', dur: 0.18, gain: 0.2, rel: 0.15 });
      tone({ freq: 330, type: 'triangle', dur: 0.18, gain: 0.2, rel: 0.2, delay: 0.15 });
    },
    voteCast() {
      if (!ensureContext()) return;
      tone({ freq: 520, type: 'sine', dur: 0.1, gain: 0.18, rel: 0.1 });
    },
    taskComplete() {
      if (!ensureContext()) return;
      chord([523, 659, 784, 1046], { type: 'sine', dur: 0.12, gain: 0.2, rel: 0.15 }, 0.06);
    },
    taskFail() {
      if (!ensureContext()) return;
      tone({ freq: 300, freqEnd: 150, type: 'sawtooth', dur: 0.25, gain: 0.2, rel: 0.2 });
    },
    killConfirm() {
      if (!ensureContext()) return;
      tone({ freq: 140, freqEnd: 40, type: 'sawtooth', dur: 0.35, gain: 0.3, rel: 0.3 });
      noise({ dur: 0.25, gain: 0.15, filterFreq: 300 });
    },
    bodyReport() {
      if (!ensureContext()) return;
      chord([700, 700, 700], { type: 'square', dur: 0.09, gain: 0.24, rel: 0.08 }, 0.14);
    },
    sabotageAlarm() {
      if (!ensureContext()) return;
      chord([500, 700], { type: 'sawtooth', dur: 0.3, gain: 0.2, rel: 0.2 }, 0.2);
    },
    reactorMeltdown() {
      if (!ensureContext()) return;
      // Escalating siren burst
      for (let i = 0; i < 3; i++) {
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
    moveStart() {
      if (!ensureContext()) return;
      tone({ freq: 300, freqEnd: 500, type: 'sine', dur: 0.15, gain: 0.12, rel: 0.1 });
    },
    victory() {
      if (!ensureContext()) return;
      chord([523, 659, 784, 1046, 1318], { type: 'triangle', dur: 0.35, gain: 0.24, rel: 0.4 }, 0.12);
    },
    defeat() {
      if (!ensureContext()) return;
      chord([392, 349, 293, 220], { type: 'sawtooth', dur: 0.45, gain: 0.22, rel: 0.4 }, 0.18);
    },
    startReactorLoop() {
      if (!ensureContext() || reactorLoopNodes || settings.muted) return;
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
  };

  function setMuted(m) {
    settings.muted = !!m;
    if (masterGain) masterGain.gain.value = settings.muted ? 0 : settings.volume;
    if (settings.muted) sfx.stopReactorLoop();
    persist();
  }

  function setVolume(v) {
    settings.volume = Math.max(0, Math.min(1, v));
    if (masterGain && !settings.muted) masterGain.gain.value = settings.volume;
    persist();
  }

  global.ParasiteAudio = {
    sfx,
    unlock,
    setMuted,
    setVolume,
    isMuted: () => settings.muted,
    getVolume: () => settings.volume,
  };
})(window);
