;(function (global) {
  'use strict'
  const STORAGE_KEY = 'parasite_audio_settings_v1'
  function systemPrefersReducedMotion() {
    try {
      return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches)
    } catch (e) {
      return false
    }
  }
  const defaultSettings = {
    muted: false,
    volume: 0.6,

    reducedAudio: null,
  }

  function clampVolume(value, fallback = defaultSettings.volume) {
    const numeric = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN
    return Number.isFinite(numeric) ? Math.max(0, Math.min(1, numeric)) : fallback
  }

  function normalizeSettings(saved) {
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
      return Object.assign({}, defaultSettings)
    }
    return {
      muted: typeof saved.muted === 'boolean' ? saved.muted : defaultSettings.muted,
      volume: clampVolume(saved.volume),
      reducedAudio: typeof saved.reducedAudio === 'boolean' ? saved.reducedAudio : null,
    }
  }

  let settings = Object.assign({}, defaultSettings)
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
    settings = normalizeSettings(saved)
  } catch (e) {}

  function reducedAudioActive() {
    return settings.reducedAudio === null ? systemPrefersReducedMotion() : !!settings.reducedAudio
  }

  let ctx = null
  let masterGain = null,
    effectsGain = null
  let scene = '',
    bed = null,
    atmosphere = 0.35,
    effects = 1
  const frequencies = {
    landing: [65.4, 98.1, 130.5],
    lobby: [73.4, 110, 147.2],
    meeting: [55, 82.4, 110.8],
    Lab: [130, 131, 196],
    Reactor: [49, 50.2, 98],
    Security: [110, 164.8, 221],
    Storage: [61.7, 92.5, 123],
    MedBay: [146.8, 220, 294],
    Communications: [82, 123, 247],
  }

  // Render each material once, in mono. A layer describes impact time, body
  // resonance, decay, excitation, filter slope, pitch drift and attack.
  const metal = [0, 184, 0.095, 0.34, 0.48, 0.66, -80]
  const latch = [0.045, 590, 0.074, 0.24, 0.63, 0.85, -210]
  const air = [0.055, 72, 0.54, 0.31, 0.94, 0.33, -22, 0.092]
  const motor = [0.025, 57, 0.48, 0.27, 0.25, 0.12, 62, 0.046]
  const relief = [0.37, 124, 0.24, 0.27, 0.91, 0.67, -50]
  const cues = {
    click: [[0, 312, 0.053, 0.29, 0.62, 0.44, -120]],
    toggle: [metal, latch],
    footstep: [
      [0, 97, 0.11, 0.26, 0.4, 0.12, -55],
      [0.027, 295, 0.084, 0.085, 0.93, 0.49, -100],
    ],
    mat: [[0, 86, 0.12, 0.19, 0.68, 0.08, -30]],
    grate: [
      [0, 120, 0.08, 0.23, 0.55, 0.31, -44],
      [0.03, 468, 0.085, 0.13, 0.69, 0.65, -161],
    ],
    hatch: [metal, latch, motor, air, relief, [0.49, 92, 0.2, 0.39, 0.45, 0.25, -48]],
    vent: [[0, 724, 0.12, 0.2, 0.73, 0.68, -420], air, [0.13, 168, 0.38, 0.27, 0.7, 0.15, -102]],
    patch: [
      [0, 430, 0.08, 0.28, 0.75, 0.9, -280],
      [0.035, 335, 0.14, 0.12, 0.3, 0.28, -13],
    ],
    notify: [
      [0, 218, 0.127, 0.21, 0.9, 0.57, -39],
      [0.085, 290, 0.177, 0.14, 0.46, 0.34, 31, 0.018],
    ],
    moveStart: [metal, motor, air],
    error: [
      [0, 151, 0.21, 0.31, 0.48, 0.32, -95],
      [0.104, 122, 0.24, 0.21, 0.44, 0.28, -52],
    ],
    roleHuman: [
      air,
      [0.07, 146, 0.92, 0.16, 0.04, 0.16, 0, 0.14],
      [0.2, 220, 0.94, 0.14, 0.04, 0.2, 0, 0.16],
    ],
    roleParasite: [
      [0, 68, 1.22, 0.31, 0.21, 0.13, -26, 0.21],
      [0.18, 101, 0.93, 0.21, 0.49, 0.21, -41, 0.13],
    ],
    meetingCalled: [
      metal,
      [0.02, 115, 1.33, 0.27, 0.07, 0.07, -11],
      [0.026, 324, 0.8, 0.125, 0.11, 0.51, -8],
      air,
    ],
    bodyReport: [[0, 97, 0.8, 0.32, 0.18, 0.1, -38], [0.16, 77, 0.61, 0.32, 0.11, 0.07, -25], relief],
    votingStarted: [latch, [0.063, 232, 0.55, 0.14, 0.14, 0.12, -33], relief],
    voteCast: [metal, [0.1, 97, 0.2, 0.28, 0.62, 0.38, -44]],
    sabotageAlarm: [[0, 117, 0.66, 0.23, 0.3, 0.12, -78], [0.28, 69, 0.65, 0.23, 0.39, 0.23, -26], air],
    reactorMeltdown: [air, [0.06, 82, 0.69, 0.33, 0.31, 0.22, -43], relief],
    doorsLocked: [
      metal,
      latch,
      [0.16, 141, 0.22, 0.33, 0.33, 0.25, -65],
      [0.28, 93, 0.22, 0.31, 0.4, 0.37, -40],
    ],
    commsDown: [
      [0, 244, 0.37, 0.31, 0.91, 0.83, -127],
      [0.17, 117, 0.2, 0.24, 0.92, 0.43, -60],
    ],
    killConfirm: [metal, air, [0.07, 138, 0.44, 0.38, 0.33, 0.17, -101]],
    taskComplete: [latch, [0.035, 183, 0.55, 0.23, 0.1, 0.4, 0], [0.128, 275, 0.6, 0.16, 0.08, 0.2, 0]],
    victory: [
      air,
      ...[110, 165, 220, 277, 330].map((f, i) => [i * 0.15, f, 1.6, 0.15, 0.035, 0.15, 0, 0.06]),
    ],
    defeat: [air, ...[146, 139, 92, 69].map((f, i) => [i * 0.21, f, 1.7, 0.17, 0.04, 0.1, -6, 0.12])],
    pulse: [
      [0, 64, 1.05, 0.35, 0.27, 0.125, 12, 0.14],
      [0.4, 83, 0.46, 0.26, 0.38, 0.18, -26, 0.1],
    ],
  }
  for (const [i, name] of [
    'wires',
    'scan',
    'calibrate',
    'code',
    'memory',
    'restore',
    'stabilize',
    'encrypt',
    'cleanse',
    'reboot',
    'delivery',
  ].entries()) {
    cues[name] = [
      [0, 140 + 36 * i, 0.13, 0.19, 0.32 + 0.1 * (i % 4), 0.15 + 0.12 * (i % 5), i % 2 ? 70 : -50],
      [0.04 + i * 0.005, 180 + 22 * i, 0.14, 0.12, 0.72, 0.24, -23],
    ]
  }
  const bank = new Map()
  function material(key, layers = cues[key], seconds = 0) {
    if (bank.has(key)) return bank.get(key)
    const rate = 16000
    const frames = Math.ceil(rate * (seconds || Math.max(...layers.map((l) => l[0] + l[2]))))
    const result = ctx.createBuffer(1, frames, rate)
    const data = result.getChannelData(0)
    let seed = 127
    for (const [start, f, duration, level, noise, slope, glide = 0, attack = 0.003] of layers) {
      let low = 0,
        body = 0
      for (let i = 0; i < duration * rate; i++) {
        const t = i / rate,
          k = t / duration
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        low += slope * (seed / 2147483648 - 1 - low)
        body += 0.035 * (low - body)
        const p = Math.PI * 2 * t * (f + 0.5 * glide * k)
        const env = Math.min(1, t / attack) * Math.exp(-3.6 * k) * Math.min(1, (1 - k) * 22)
        const ring = Math.sin(p) + 0.31 * Math.sin(p * 2.013) + 0.13 * Math.sin(p * 3.48)
        const index = (Math.round(start * rate) + i) % frames
        data[index] += level * env * ((1 - noise) * ring + noise * (low - body) * 1.8)
      }
    }
    bank.set(key, result)
    return result
  }
  let score,
    alert,
    requested = false,
    music = 0.25
  const voices = new Set(),
    recent = new Map()
  function stop(track) {
    if (!track) return
    track.bus.gain.setTargetAtTime(0, ctx.currentTime, 0.028)
    track.source.stop(ctx.currentTime + 0.17)
  }
  function play(buffer, destination, level, loop = false, speed = 1) {
    const source = ctx.createBufferSource(),
      bus = ctx.createGain()
    source.buffer = buffer
    source.loop = loop
    source.playbackRate.value = speed
    source.connect(bus)
    bus.connect(destination)
    bus.gain.value = loop ? 0 : level
    if (loop) bus.gain.setTargetAtTime(level, ctx.currentTime, 0.16)
    const voice = { source, bus, scene }
    if (!loop) voices.add(voice)
    source.onended = () => {
      source.disconnect()
      bus.disconnect()
      voices.delete(voice)
    }
    source.start()
    return voice
  }
  function refreshMusic(enabled) {
    const playScore = enabled && music && ['landing', 'lobby'].includes(scene)
    if (score && (!playScore || score.scene !== scene)) {
      stop(score)
      score = null
    }
    if (!playScore) return
    if (!score) {
      // Slow overlapping minor ninths and a spare bowed melody.
      const phrase = []
      for (const [i, root] of [55, 41.2, 48.99, 36.71].entries()) {
        for (const [j, ratio] of [1, 1.5, 2, 2.38].entries())
          phrase.push([4 * i + j * 0.17, root * ratio, 6, 0.22 - j * 0.026, 0.055, 0.18, 0, 1.26])
      }
      for (const [i, f] of [220, 329.63, 293.66, 174.61, 196, 246.94, 164.81, 146.83].entries())
        phrase.push([0.45 + 2 * i, f, 3.8, 0.14, 0.05, 0.1, -0.38, 0.47])
      score = play(
        material('drift', phrase, 16),
        masterGain,
        music * 0.44,
        true,
        scene === 'lobby' ? 0.86 : 1,
      )
    }
    score.bus.gain.setTargetAtTime(music * 0.44, ctx.currentTime, 0.1)
  }
  function refreshBed() {
    const enabled =
      unlocked && !document.hidden && !settings.muted && settings.volume && !reducedAudioActive()
    refreshMusic(enabled)
    const tones = enabled && atmosphere && frequencies[scene]
    if (bed && (!tones || bed.scene !== scene)) {
      stop(bed)
      bed = null
    }
    if (tones && !bed) {
      const texture = tones.map((f, i) => [i * 1.35, f * 0.68, 4.2, 0.19, 0.68, 0.07 + i * 0.03, 2, 1.1])
      const speed =
        { Lab: 7, Reactor: 5, MedBay: 2, Storage: 3, Security: 4, Communications: 8 }[scene] || 1
      for (let i = 0; i < speed; i++)
        texture.push([
          (4 * i) / speed,
          tones[i % 3],
          0.59,
          0.08,
          0.74,
          0.31,
          scene === 'Lab' ? 78 : -33,
          0.043,
        ])
      bed = play(material('air-' + scene, texture, 4), masterGain, atmosphere * 0.39, true)
    }
    if (bed) bed.bus.gain.setTargetAtTime(atmosphere * 0.39, ctx.currentTime, 0.13)
    if (requested && enabled && effects) {
      if (!alert) alert = play(material('pulse', cues.pulse, 1.5), alertsGain, 0.6, true)
    } else if (alert) {
      stop(alert)
      alert = null
    }
    if (!enabled) for (const voice of voices) stop(voice)
  }
  let uiGain,
    alertsGain,
    unlocked = false
  function setMix(ambient, feedback, melody) {
    music = clampVolume(melody, music)
    atmosphere = clampVolume(ambient, atmosphere)
    effects = clampVolume(feedback, effects)
    if (ctx)
      for (const bus of [uiGain, effectsGain, alertsGain])
        bus.gain.setTargetAtTime(effects, ctx.currentTime, 0.018)
    refreshBed()
  }
  document.addEventListener('visibilitychange', refreshBed)
  function unlock() {
    const AC = global.AudioContext || global.webkitAudioContext
    if (!AC) return
    try {
      if (!ctx) {
        ctx = new AC()
        masterGain = ctx.createGain()
        masterGain.gain.value = settings.muted ? 0 : settings.volume
        const limiter = ctx.createDynamicsCompressor()
        limiter.threshold.value = -12
        limiter.ratio.value = 5
        masterGain.connect(limiter)
        limiter.connect(ctx.destination)
        uiGain = ctx.createGain()
        alertsGain = ctx.createGain()
        effectsGain = ctx.createGain()
        for (const bus of [uiGain, effectsGain, alertsGain]) {
          bus.gain.value = effects
          bus.connect(masterGain)
        }
      }
      if (ctx.state === 'suspended') Promise.resolve(ctx.resume()).catch(() => {})
      if (!unlocked) {
        unlocked = true
        refreshBed()
      }
    } catch {
      unlocked = false
    }
  }
  for (const event of ['pointerdown', 'keydown', 'touchstart'])
    document.addEventListener(event, unlock, { passive: true })
  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
    } catch {}
  }
  let take = 0
  function strike(name) {
    if (!unlocked || settings.muted || document.hidden || !settings.volume || !effects) return
    const quiet = reducedAudioActive()
    if (quiet && name === 'footstep') return
    const at = ctx.currentTime
    if (at - (recent.get(name) ?? -1) < (name === 'footstep' ? 0.12 : 0.055)) return
    recent.set(name, at)
    if (name === 'footstep')
      name = scene === 'MedBay' ? 'mat' : ['Storage', 'Reactor'].includes(scene) ? 'grate' : name
    const bus = ['error', 'sabotageAlarm', 'reactorMeltdown', 'meetingCalled'].includes(name)
      ? alertsGain
      : ['click', 'toggle', 'notify'].includes(name)
        ? uiGain
        : effectsGain
    if (voices.size >= 12) {
      const oldest = voices.values().next().value
      stop(oldest)
      voices.delete(oldest)
    }
    const voice = play(
      material(name),
      bus,
      quiet ? 0.33 : 0.92,
      false,
      [1, 0.97, 1.02, 0.985][take++ % 4],
    )
    if (quiet) voice.source.stop(at + 0.29)
  }
  const sfx = Object.fromEntries(Object.keys(cues).map((k) => [k, () => strike(k)]))
  sfx.startReactorLoop = () => {
    requested = true
    refreshBed()
  }
  sfx.stopReactorLoop = () => {
    requested = false
    refreshBed()
  }
  function setMuted(m) {
    settings.muted = !!m
    if (masterGain) masterGain.gain.value = settings.muted ? 0 : settings.volume

    refreshBed()
    persist()
  }

  function setVolume(v) {
    settings.volume = clampVolume(v, settings.volume)
    if (masterGain && !settings.muted) masterGain.gain.value = settings.volume
    refreshBed()
    persist()
  }

  function setReducedAudio(v) {
    settings.reducedAudio = v === null ? null : !!v

    refreshBed()
    persist()
    try { global.dispatchEvent(new Event('parasite-reduced-audio-changed')) } catch (e) {}
  }

  global.ParasiteAudio = {
    sfx,
    unlock,
    setScene(value) {
      if (value === scene) return
      scene = value
      refreshBed()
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
  }
})(window)
