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

  }

  function reducedAudioActive() {
    return settings.reducedAudio === null ? systemPrefersReducedMotion() : !!settings.reducedAudio;
  }

  let ctx = null;
  let masterGain = null, effectsGain = null;
  let scene = '', bed = null, atmosphere = .35, effects = 1;
  const frequencies = {
    landing:[65.4,98.1,130.5], lobby:[73.4,110,147.2], meeting:[55,82.4,110.8],
    Lab:[130,131,196], Reactor:[49,50.2,98], Security:[110,164.8,221],
    Storage:[61.7,92.5,123], MedBay:[146.8,220,294], Communications:[82,123,247]
  };

  // A single, reusable mono phrase. Source lifetime follows the current menu.
  let score=null, music=.25, phrase=null;
  function refreshMusic(){
    const play=unlocked&&!document.hidden&&!settings.muted&&settings.volume&&music&&
      !reducedAudioActive()&&['landing','lobby'].includes(scene);
    if(score&&(!play||score.scene!==scene)){
      const old=score;
      old.bus.gain.setTargetAtTime(0,ctx.currentTime,.04);
      old.source.stop(ctx.currentTime+.2);
      score=null;
    }
    if(!play)return;
    if(!score){
      if(!phrase){
        const rate=16000;
        phrase=ctx.createBuffer(1,rate*8,rate);
        const samples=phrase.getChannelData(0);
        const line=[0,7,12,15,14,7,3,7,-5,2,7,10,9,2,0,7];
        line.forEach((note,i)=>{
          const omega=2*Math.PI*130.81*Math.pow(2,note/12);
          for(let j=0;j<rate*.5;j++){
            const t=j/rate;
            const envelope=Math.min(1,t*70)*Math.exp(-10*t)*Math.min(1,(.5-t)*50);
            samples[i*rate/2+j]=envelope*(Math.sin(t*omega)+.16*Math.sin(t*2*omega));
          }
        });
      }
      const source=ctx.createBufferSource(), bus=ctx.createGain();
      source.buffer=phrase;source.loop=true;source.playbackRate.value=scene==='landing'?1:.75;
      bus.gain.value=0;
      source.connect(bus);bus.connect(masterGain);
      source.onended=()=>{source.disconnect();bus.disconnect()};
      source.start();score={scene,source,bus};
    }
    score.bus.gain.setTargetAtTime(music*.085,ctx.currentTime,.09);
  }
  function refreshBed() {
    refreshMusic();
    const tones = unlocked && !document.hidden && !settings.muted &&
      !reducedAudioActive() && atmosphere && settings.volume && frequencies[scene];
    if (bed && tones && bed.scene === scene) {
      bed.bus.gain.setTargetAtTime(atmosphere * .027, ctx.currentTime, .05);
      return;
    }
    if (bed) {
      bed.bus.gain.setTargetAtTime(0, ctx.currentTime, .06);
      for (const node of bed.nodes) node.stop(ctx.currentTime + .35);
      bed = null;
    }
    if (!tones) return;
    const bus = ctx.createGain();
    bus.gain.value = 0;
    bus.connect(masterGain);
    bus.gain.setTargetAtTime(atmosphere * .027, ctx.currentTime, .3);
    const nodes = tones.map((frequency,index) => {
      const osc = ctx.createOscillator();
      osc.type = index === 0 ? 'triangle' : 'sine';
      osc.frequency.value = frequency;
      osc.connect(bus);
      osc.start();
      return osc;
    });
    // Slow modulation is local ambience, independent of other players.
    const pulse={Lab:.68,Reactor:1.3,MedBay:.92,Storage:.24,Security:4,Communications:6.4}[scene];
    if(pulse){
      const oscillator=ctx.createOscillator(),depth=ctx.createGain();
      oscillator.frequency.value=pulse;
      depth.gain.value=scene==='Communications'?4:1.3;
      oscillator.connect(depth);depth.connect(nodes[2].frequency);
      oscillator.start();nodes.push(oscillator);
    }
    bed = {scene, bus, nodes};
  }

  function setMix(ambient, feedback, melody) {
    music=clampVolume(melody,music);
    atmosphere = clampVolume(ambient, atmosphere);
    effects = clampVolume(feedback, effects);
    if (effectsGain) effectsGain.gain.value = effects;
    refreshBed();
  }
  document.addEventListener('visibilitychange', refreshBed);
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
    effectsGain = ctx.createGain();
    effectsGain.gain.value = effects;
    effectsGain.connect(masterGain);
    return ctx;
  }

  function unlock() {
    if (unlocked) return;
    const c = ensureContext();
    if (!c) return;
    if (c.state === 'suspended') Promise.resolve(c.resume()).catch(() => {});
    unlocked = true;
    refreshBed();
  }

  ['pointerdown', 'keydown', 'touchstart'].forEach((evt) => {
    document.addEventListener(evt, unlock, { once: true, passive: true });
  });

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch (e) {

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
    g.connect(effectsGain);
    osc.start(t0);
    osc.stop(t0 + atk + dec + hold + rel + 0.05);
  }

  function noise(opts) {
    if (!ctx || settings.muted) return;
    if (reducedAudioActive() && opts.startle) return;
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
    g.connect(effectsGain);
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

  const themes = {
    ui: {
      footstep() {
        if (!unlocked || settings.muted || reducedAudioActive()) return;
        noise({dur:.065,gain:.046,filterFreq:({Lab:710,Storage:1150,MedBay:490,Reactor:375,Communications:920,Security:630}[scene]||630)+Math.random()*40});
        tone({freq:scene==="Reactor"?110:160,freqEnd:65,type:"sine",dur:.075,gain:.04,rel:.06});
      },
      hatch() {
        if (!unlocked) return;
        noise({dur:.2,gain:.07,filterFreq:600});
        tone({freq:135,freqEnd:62,dur:.16,gain:.09,delay:.08});
      },
      patch() {
        if (!unlocked) return;
        chord([440,660], {type:'sine',dur:.07,gain:.08,rel:.05}, .042);
      },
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
        if (reducedAudioActive()) return;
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
        g.connect(effectsGain);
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
    refreshBed();
    persist();
  }

  function setVolume(v) {
    settings.volume = clampVolume(v, settings.volume);
    if (masterGain && !settings.muted) masterGain.gain.value = settings.volume;
    refreshBed();
    persist();
  }

  function setReducedAudio(v) {

    settings.reducedAudio = v === null ? null : !!v;
    if (reducedAudioActive()) sfx.stopReactorLoop();
    refreshBed();
    persist();
  }

  global.ParasiteAudio = {
    sfx,
    themes,
    unlock,
    setScene(value) {
      if (value === scene) return;
      scene = value;
      refreshBed();
    },
    setMix,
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