window.Orbit = (() => {
  'use strict';
  const root = document.documentElement;
  const panel = document.getElementById('audio-settings-panel');
  const landing = document.getElementById('screen-landing');
  const scene = landing?.querySelector('.orbital-scene') || null;
  const logo = new Image();
  logo.alt = 'PARASITE';
  logo.onload = () => document.querySelector('.logo-title')?.replaceChildren(logo);
  logo.src = '/art/wordmark.svg';
  const game = document.getElementById('screen-game');
  const roomInterior = document.getElementById('room-interior');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const quality = ['Auto', 'Low', 'Medium', 'High', 'Ultra'];
  const low = panel.querySelector('[data-preference=lowFx]');
  const prefs = {
    quality: 'Auto', particles: true, lighting: true, parallax: true, contrast: false,
    distinguish: false, large: false, quiet: false, ambient: 35, effects: 100, music: 25,
  };
  try {
    const saved = JSON.parse(localStorage.getItem('parasite_display_v2') || '{}');
    for (const key of Object.keys(prefs)) {
      if (typeof saved[key] === typeof prefs[key]) prefs[key] = saved[key];
    }
  } catch {}
  if (!quality.includes(prefs.quality)) prefs.quality = 'Auto';
  const save = () => { try { localStorage.setItem('parasite_display_v2', JSON.stringify(prefs)); } catch {} };

  // ---- Landing backdrop engine -------------------------------------------------
  const TAU = Math.PI * 2;
  const MAX_PARTICLES = 200;
  const OVERSCAN = 8;
  const LANDING_COUNTS = { Medium: 48, High: 110, Ultra: 200 };
  // Depth mix per tier: [distant, mid, foreground]. The pool sequence is built
  // in three segments so raising the tier keeps existing particles and adds
  // the next balanced group instead of reallocating or reshuffling.
  const DEPTH_SEGMENTS = [
    { from: 0, to: 48, counts: [22, 16, 10] },
    { from: 48, to: 110, counts: [29, 21, 12] },
    { from: 110, to: 200, counts: [44, 30, 16] },
  ];
  const DEPTH_SEQUENCE = (() => {
    const seq = new Array(MAX_PARTICLES).fill(2);
    for (const { from, to, counts } of DEPTH_SEGMENTS) {
      const len = to - from;
      const acc = [0, 0, 0];
      for (let i = from; i < to; i++) {
        let best = 0;
        for (let d = 0; d < 3; d++) {
          acc[d] += counts[d] / len;
          if (acc[d] > acc[best] + 1e-9) best = d;
        }
        acc[best] -= 1;
        seq[i] = best;
      }
    }
    return seq;
  })();
  const DPR_CAPS = { Medium: 1.25, High: 1.5, Ultra: 2 };
  const PARALLAX_BASE = [6, 4];
  const POINTER_RATE = 9.5;
  const PALETTE = {
    white: [238, 247, 255], ice: [191, 233, 255], blue: [143, 216, 255], amber: [255, 194, 122],
    warm: [255, 223, 174], ember: [255, 125, 115], violet: [195, 156, 255], gold: [255, 181, 107],
  };
  const LIGHT_COLORS = {
    red: [255, 86, 78], warm: [255, 196, 124], amber: [255, 174, 96],
    cyan: [126, 220, 255], gold: [255, 190, 108], ice: [170, 232, 255],
  };
  // Three atmospheric depths: distant dust, mid motes and soft foreground bokeh.
  // Speeds are scene-heights per second; angle is radians; radii are CSS px.
  const DEPTHS = [
    {
      speed: [0.0012, 0.0038],
      size: [1.0, 1.8], alpha: [0.40, 0.76], life: [16, 29],
      driftAmp: [3, 7], driftRate: [0.12, 0.28],
      px: [10, 6], pushRadius: 84, pushMax: 6,
      angle: [-3.45, -2.57], softChance: 0,
      palette: [['white', 0.34], ['blue', 0.30], ['ice', 0.16], ['violet', 0.12], ['warm', 0.06], ['amber', 0.02]],
    },
    {
      speed: [0.0038, 0.0085],
      size: [1.4, 2.7], alpha: [0.36, 0.72], life: [11, 23],
      driftAmp: [5, 12], driftRate: [0.15, 0.33],
      px: [18, 12], pushRadius: 116, pushMax: 11,
      angle: [-3.36, -2.41], softChance: 0,
      palette: [['blue', 0.30], ['ice', 0.20], ['amber', 0.22], ['white', 0.10], ['ember', 0.04], ['violet', 0.04], ['warm', 0.10]],
    },
    {
      speed: [0.0085, 0.016],
      size: [2.2, 4.4], alpha: [0.26, 0.56], life: [9, 18],
      driftAmp: [8, 18], driftRate: [0.20, 0.40],
      px: [28, 18], pushRadius: 156, pushMax: 20,
      angle: [-3.24, -2.35], softChance: 0.62,
      palette: [['amber', 0.32], ['ice', 0.22], ['ember', 0.15], ['violet', 0.14], ['blue', 0.10], ['warm', 0.07]],
    },
  ];
  // Environmental lights sit on real pixels of the artwork (normalised [u, v]).
  // kind 0 = slow breathing, 1 = beacon pulse, 2 = city twinkle.
  const LIGHTS = [];
  const addLight = (u, v, c, r, lo, hi, period, phase, kind) => LIGHTS.push({ u, v, c, r, lo, hi, period, phase, kind });
  const frac = (n) => n - Math.floor(n);
  // The eye uses only the painted halo. Keep the surrounding socket stationary.
  addLight(0.6655, 0.0790, 'red', 0.016, 0.00, 0.62, 2.9, 0.15, 1);   // tower beacon
  addLight(0.9160, 0.6320, 'amber', 0.060, 0.10, 0.24, 7.3, 0.42, 0); // sun glint
  const WARM_WINDOWS = [
    [0.8320, 0.3663, 0.019, 0.05, 0.17], [0.7773, 0.3472, 0.018, 0.04, 0.15],
    [0.9062, 0.4722, 0.017, 0.05, 0.16], [0.5156, 0.5573, 0.018, 0.05, 0.17],
    [0.4365, 0.5451, 0.018, 0.05, 0.16], [0.6855, 0.1406, 0.020, 0.05, 0.16],
    [0.4434, 0.3993, 0.017, 0.04, 0.15], [0.4775, 0.3750, 0.016, 0.04, 0.14],
    [0.8682, 0.3698, 0.018, 0.05, 0.17], [0.4619, 0.5000, 0.018, 0.05, 0.16],
    [0.5059, 0.3316, 0.016, 0.04, 0.14], [0.8662, 0.5382, 0.018, 0.05, 0.16],
    [0.7881, 0.5608, 0.018, 0.04, 0.15], [0.7178, 0.3889, 0.018, 0.05, 0.16],
    [0.6279, 0.4514, 0.017, 0.04, 0.15], [0.7981, 0.5434, 0.016, 0.04, 0.14],
  ];
  const CYAN_WINDOWS = [
    [0.3926, 0.4427, 0.018, 0.03, 0.13], [0.5596, 0.3490, 0.016, 0.03, 0.12],
    [0.6035, 0.2986, 0.016, 0.03, 0.12], [0.6250, 0.2708, 0.017, 0.03, 0.13],
    [0.4268, 0.2031, 0.017, 0.03, 0.12], [0.3750, 0.4288, 0.015, 0.03, 0.11],
    [0.8008, 0.2552, 0.018, 0.03, 0.12], [0.6582, 0.2465, 0.015, 0.03, 0.11],
    [0.8154, 0.3125, 0.018, 0.03, 0.13], [0.6621, 0.5104, 0.017, 0.03, 0.12],
    [0.6692, 0.1406, 0.016, 0.03, 0.12], [0.5996, 0.3872, 0.015, 0.03, 0.11],
  ];
  const CITY_LIGHTS = [
    [0.5796, 0.9453, 0.008], [0.5913, 0.9505, 0.007], [0.5420, 0.9566, 0.009],
    [0.7563, 0.6970, 0.008], [0.6704, 0.7474, 0.008], [0.8555, 0.7960, 0.008],
    [0.5884, 0.8047, 0.008], [0.6040, 0.8281, 0.009], [0.5762, 0.7908, 0.007],
    [0.7900, 0.6823, 0.007], [0.8921, 0.7700, 0.008], [0.8354, 0.7925, 0.007],
    [0.7725, 0.6901, 0.007], [0.6714, 0.6910, 0.007], [0.8970, 0.7387, 0.009],
    [0.7202, 0.7135, 0.007], [0.8433, 0.7960, 0.007], [0.8042, 0.8411, 0.008],
    [0.7778, 0.9583, 0.008], [0.8672, 0.7717, 0.007],
  ];
  WARM_WINDOWS.forEach((w, i) => addLight(w[0], w[1], i % 3 === 2 ? 'amber' : 'warm', w[2], w[3], w[4],
    3.6 + frac(i * 0.61803398875) * 4.8, frac(i * 0.38196601125 + 0.17), 0));
  CYAN_WINDOWS.forEach((w, i) => addLight(w[0], w[1], 'cyan', w[2], w[3], w[4],
    4.1 + frac(i * 0.61803398875) * 4.4, frac(i * 0.38196601125 + 0.31), 0));
  CITY_LIGHTS.forEach((w, i) => addLight(w[0], w[1], 'gold', w[2], 0.02, 0.32,
    2.2 + frac(i * 0.61803398875) * 3.4, frac(i * 0.38196601125 + 0.07), 2));
  // Broad city glow over the largest lit clusters.
  addLight(0.5920, 0.9450, 'gold', 0.042, 0.03, 0.10, 9.5, 0.22, 0);
  addLight(0.8550, 0.7850, 'gold', 0.038, 0.025, 0.09, 11.2, 0.61, 0);
  addLight(0.6800, 0.7250, 'gold', 0.032, 0.02, 0.07, 8.7, 0.83, 0);
  // Foreground habitat windows on the near structure.
  addLight(0.9854, 0.8151, 'warm', 0.012, 0.05, 0.20, 4.7, 0.36, 0);
  addLight(0.7769, 0.9627, 'warm', 0.012, 0.05, 0.20, 5.9, 0.74, 0);
  // The original artwork remains the fallback. Ship layers use the supplied
  // cutouts. Lids sample the master directly, avoiding a second lossy copy.
  const SHIPS = [
    { name:'left', x:739, y:626, span:43, donor:[-108,10], size:0.86, period:23, phase:0.4, amp:0.0085, depth:0.75 },
    { name:'low', x:933, y:864, span:46, donor:[-107,13], size:1.00, period:27, phase:2.6, amp:0.0105, depth:1 },
    { name:'right', x:1555, y:760, span:50, donor:[98,-23], size:1.11, period:21, phase:4.4, amp:0.0072, depth:0.92 },
    { name:'far', x:1979, y:591, span:43, donor:[-3,-184], size:0.88, period:25, phase:1.5, amp:0.0070, depth:0.62 },
  ];
  const layerImages = {};
  let layersState = 0; // 0 not started, 1 loading, 2 ready, -1 failed
  function loadLayers() {
    if (layersState !== 0) return;
    layersState = 1;
    setData(scene, 'landingLayers', 'loading');
    const names = SHIPS.map(ship=>'ship-'+ship.name);
    Promise.all(names.map((name) => new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => { layerImages[name] = img; resolve(); };
      img.onerror = reject;
      img.src = `/art/landing-layers/${name}.webp`;
    }))).then(() => {
      layersState = 2;
      setData(scene, 'landingLayers', 'ready');
      if (landingLightsOn) {
        setData(scene, 'landingShips', 'on');
        startLandingLoop();
      }
    }).catch(() => {
      layersState = -1;
      setData(scene, 'landingLayers', 'failed');
      setData(scene, 'landingShips', 'off');
    });
  }
  const layersReady = () => layersState === 2;

  const artImg = scene?.querySelector('.landing-art') || null;
  const artLayer = scene?.querySelector('.landing-art-layer') || null;
  const landingCanvas = scene?.querySelector('canvas.landing-particles') || null;
  let landingCtx = null, landingCtxState = 0; // 0 unchecked, 1 ready, -1 unavailable
  let sprites = null, spritesState = 0, spritesReady = false;
  let geo = { W: 0, H: 0, dpr: 1, offX: 0, offY: 0, dispW: 0, dispH: 0 };
  let lastLayoutKey = '';
  let landingArt = artImg ? (artImg.complete ? (artImg.naturalWidth > 0 ? 'ready' : 'fallback') : 'loading') : 'fallback';
  let landingTier = 'High';
  let landingCount = 0, landingMovingOn = false, landingParallaxOn = false, landingLightsOn = false;
  let sceneTime = 0;
  let landingLoopId = 0, landingLastT = 0;
  let ptrTargetX = 0, ptrTargetY = 0, ptrCurX = 0, ptrCurY = 0;
  let ptrInside = false, ptrRawX = 0, ptrRawY = 0, ptrSmoothX = NaN, ptrSmoothY = NaN;
  let ptrStrength = 0, ptrStrengthTarget = 0;
  let appliedBaseX = 0, appliedBaseY = 0;
  const pool = Array.from({ length: MAX_PARTICLES }, () => ({
    depth: 0, u: 0, v: 0, speed: 0, angle: 0, size: 1, alpha: 0, life: 1, age: 0,
    driftAmp: 0, driftRate: 0, driftPhase: 0, parallaxMul: 1, twinkleRate: 0, twinklePhase: 0,
    bright: 1, soft: false, key: 'white',
  }));

  // ---- Settings controls & gameplay dust (contract preserved) -------------------
  const fields = document.createElement('div');
  fields.className = 'orbit-controls';
  fields.innerHTML = `<label>Quality<select id="render-tier">${quality.map(q => `<option>${q}</option>`).join('')}</select></label>`;
  panel.append(fields);
  const tier = fields.querySelector('select');
  tier.value = prefs.quality;
  const dustCanvas = document.createElement('canvas');
  dustCanvas.className = 'orbital-dust';
  dustCanvas.ariaHidden = 'true';
  let dustCtx = null;
  try { dustCtx = dustCanvas.getContext('2d'); } catch {}
  let current = '', dustCount = -1, slowDisplay = false;
  // One bounded sample after warm-up. Never oscillate between levels in a match.
  let last = 0, sampled = 0, late = 0;
  function probe(t) {
    if (document.hidden || prefs.quality !== 'Auto' || reducedNow()) return;
    if (last && sampled > 10 && t - last > 27) late++;
    last = t;
    if (++sampled < 72) requestAnimationFrame(probe);
    else if (late > 14) { slowDisplay = true; refresh(); }
  }
  requestAnimationFrame(probe);
  const dustParticles = Array.from({ length: 164 }, (_, i) => [Math.random(), Math.random(), i % 5 ? 1 : 2]);

  // ---- Landing helpers ---------------------------------------------------------
  function reducedNow() {
    return typeof prefersReducedMotion === 'function' ? prefersReducedMotion() : reduce.matches;
  }
  function setData(el, key, value) {
    if (el && el.dataset[key] !== value) el.dataset[key] = value;
  }
  const smooth = (a, b, x) => {
    const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return k * k * (3 - 2 * k);
  };
  function pickColor(table) {
    let total = 0;
    for (const entry of table) total += entry[1];
    let roll = Math.random() * total;
    for (const entry of table) {
      roll -= entry[1];
      if (roll <= 0) return entry[0];
    }
    return table[table.length - 1][0];
  }
  function slotDepth(i) {
    return DEPTH_SEQUENCE[i] ?? 2;
  }
  function getLandingCtx() {
    if (landingCtxState < 0) return null;
    if (landingCtxState === 0) {
      try { landingCtx = landingCanvas?.getContext('2d') || null; } catch { landingCtx = null; }
      landingCtxState = landingCtx ? 1 : -1;
      setData(scene, 'landingCanvas', landingCtx ? 'ok' : 'unavailable');
      if (!landingCtx && landingCanvas) landingCanvas.hidden = true;
    }
    return landingCtx;
  }
  function ensureSprites() {
    if (spritesState !== 0) return spritesReady;
    spritesState = -1;
    try {
      const made = {};
      for (const [key, rgb] of Object.entries({ ...PALETTE, ...LIGHT_COLORS })) {
        const c = document.createElement('canvas');
        c.width = c.height = 64;
        const g = c.getContext('2d');
        if (!g) return false;
        const [r, gr, b] = rgb;
        const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        grad.addColorStop(0, `rgba(${r},${gr},${b},1)`);
        grad.addColorStop(0.16, `rgba(${r},${gr},${b},.62)`);
        grad.addColorStop(0.42, `rgba(${r},${gr},${b},.2)`);
        grad.addColorStop(0.72, `rgba(${r},${gr},${b},.045)`);
        grad.addColorStop(1, `rgba(${r},${gr},${b},0)`);
        g.fillStyle = grad;
        g.fillRect(0, 0, 64, 64);
        made[key] = c;
      }
      sprites = made;
      spritesState = 1;
      spritesReady = true;
    } catch { sprites = null; spritesReady = false; spritesState = -1; }
    return spritesReady;
  }
  function parsePosition(value) {
    const one = (t) => {
      if (!t) return 0.5;
      if (t === 'left' || t === 'top') return 0;
      if (t === 'right' || t === 'bottom') return 1;
      if (t === 'center') return 0.5;
      const n = parseFloat(t);
      return Number.isFinite(n) ? Math.min(1, Math.max(0, n / 100)) : 0.5;
    };
    const parts = String(value || '50% 50%').trim().split(/\s+/);
    return [one(parts[0]), one(parts[1])];
  }
  function layoutLanding(force) {
    if (!scene) return false;
    const rect = scene.getBoundingClientRect();
    const W = rect.width, H = rect.height;
    if (!(W > 0 && H > 0)) return false;
    const cap = DPR_CAPS[landingTier] || 1.5;
    const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), cap);
    const pos = artImg ? parsePosition(getComputedStyle(artImg).objectPosition) : [0.5, 0.5];
    const key = `${W.toFixed(2)}x${H.toFixed(2)}@${dpr.toFixed(3)}:${pos[0].toFixed(4)},${pos[1].toFixed(4)}`;
    if (!force && key === lastLayoutKey) return false;
    lastLayoutKey = key;
    const layerW = W + OVERSCAN * 2, layerH = H + OVERSCAN * 2;
    const nw = artImg?.naturalWidth || 2048, nh = artImg?.naturalHeight || 1152;
    const scale = Math.max(layerW / nw, layerH / nh);
    const dispW = nw * scale, dispH = nh * scale;
    geo = {
      W, H, dpr, dispW, dispH,
      offX: -OVERSCAN + (layerW - dispW) * pos[0],
      offY: -OVERSCAN + (layerH - dispH) * pos[1],
    };
    setData(scene, 'landingDpr', String(Math.round(dpr * 100) / 100));
    if (landingCanvas && landingCanvas.width && landingCanvas.height) {
      const bw = Math.max(1, Math.round(W * dpr)), bh = Math.max(1, Math.round(H * dpr));
      if (landingCanvas.width !== bw || landingCanvas.height !== bh) {
        landingCanvas.width = bw;
        landingCanvas.height = bh;
      }
    }
    return true;
  }
  function clearLandingCanvas() {
    const ctx = getLandingCtx();
    if (!ctx || !landingCanvas) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, landingCanvas.width, landingCanvas.height);
  }
  function seedParticle(p, depth, stagger) {
    const D = DEPTHS[depth];
    p.depth = depth;
    p.dx = p.dy = p.vx = p.vy = 0;
    p.u = 0.02 + Math.random() * 0.96;
    p.v = 0.02 + Math.random() * 0.96;
    p.speed = D.speed[0] + Math.random() * (D.speed[1] - D.speed[0]);
    p.angle = D.angle[0] + Math.random() * (D.angle[1] - D.angle[0]);
    p.size = D.size[0] + Math.pow(Math.random(), 1.4) * (D.size[1] - D.size[0]);
    p.alpha = D.alpha[0] + Math.random() * (D.alpha[1] - D.alpha[0]);
    p.life = D.life[0] + Math.random() * (D.life[1] - D.life[0]);
    p.age = stagger ? Math.random() * p.life : 0;
    p.driftAmp = D.driftAmp[0] + Math.random() * (D.driftAmp[1] - D.driftAmp[0]);
    p.driftRate = D.driftRate[0] + Math.random() * (D.driftRate[1] - D.driftRate[0]);
    p.driftPhase = Math.random() * TAU;
    p.parallaxMul = 0.72 + Math.random() * 0.28;
    p.twinkleRate = 0.45 + Math.random() * 0.9;
    p.twinklePhase = Math.random() * TAU;
    p.bright = 0.76 + Math.random() * 0.42;
    p.soft = Math.random() < D.softChance && spritesReady;
    p.key = pickColor(D.palette);
  }
  function setLandingCount(n) {
    if (n !== landingCount) {
      if (n > landingCount) {
        for (let i = landingCount; i < n; i++) seedParticle(pool[i], slotDepth(i), true);
      }
      landingCount = n;
    }
    setData(scene, 'landingParticles', String(n));
  }
  function applyArtTransform(bx, by) {
    if (!artLayer) return;
    if (bx === 0 && by === 0) {
      if (appliedBaseX === 0 && appliedBaseY === 0) return;
      appliedBaseX = 0;
      appliedBaseY = 0;
      artLayer.style.transform = '';
      return;
    }
    if (Math.abs(bx - appliedBaseX) < 0.01 && Math.abs(by - appliedBaseY) < 0.01) return;
    appliedBaseX = bx;
    appliedBaseY = by;
    artLayer.style.transform = `translate3d(${bx.toFixed(2)}px,${by.toFixed(2)}px,0)`;
  }
  function parallaxNeedsFrame() {
    if (!landingParallaxOn) return false;
    if (Math.abs(ptrCurX - ptrTargetX) > 0.0006 || Math.abs(ptrCurY - ptrTargetY) > 0.0006) return true;
    if (landingCount > 0) {
      if (Math.abs(ptrStrength - ptrStrengthTarget) > 0.002) return true;
      if (ptrStrength > 0.002 && (Math.abs(ptrSmoothX - ptrRawX) > 0.2 || Math.abs(ptrSmoothY - ptrRawY) > 0.2)) return true;
    }
    return false;
  }
  function landingWanted() {
    if (current !== 'screen-landing' || document.hidden || !landingMovingOn) return false;
    if (!(geo.W > 0 && geo.H > 0)) return false;
    return landingCount > 0 || landingLightsOn || parallaxNeedsFrame();
  }
  function startLandingLoop() {
    if (landingLoopId || !landingWanted()) return;
    landingLastT = 0;
    landingLoopId = requestAnimationFrame(landingFrame);
    setData(scene, 'landingLoop', 'running');
  }
  function stopLandingLoop() {
    if (landingLoopId) cancelAnimationFrame(landingLoopId);
    landingLoopId = 0;
    landingLastT = 0;
    setData(scene, 'landingLoop', 'stopped');
  }
  function advanceParticles(dt, W, H) {
    const aspect = W / H;
    for (let i = 0; i < landingCount; i++) {
      const p = pool[i];
      p.age += dt;
      if (p.age >= p.life) { seedParticle(p, p.depth, false); continue; }
      p.u += (Math.cos(p.angle) * p.speed * dt) / aspect;
      p.v += Math.sin(p.angle) * p.speed * dt;
      if (p.u < -0.08 || p.u > 1.08 || p.v < -0.08 || p.v > 1.08) seedParticle(p, p.depth, false);
    }
  }
  function drawLights(ctx, tSec, bx, by, D) {
    if (!sprites || geo.dispW < 1) return;
    const gain = landingTier === 'Ultra' ? 1.08 : landingTier === 'Medium' ? 0.88 : 1;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < LIGHTS.length; i++) {
      const L = LIGHTS[i];
      const w = TAU / L.period, ph = L.phase * TAU;
      let env;
      if (L.kind === 1) {
        const cyc = (tSec / L.period + L.phase) % 1;
        env = Math.pow(0.5 + 0.5 * Math.cos(cyc * TAU), 7);
      } else if (L.kind === 2) {
        env = Math.max(0, 0.5 + 0.34 * Math.sin(tSec * w + ph) + 0.22 * Math.sin(tSec * w * 2.17 + ph * 2.7));
      } else {
        env = Math.max(0, 0.5 + 0.34 * Math.sin(tSec * w + ph) + 0.17 * Math.sin(tSec * w * 0.618 + ph * 3.1));
      }
      if (prefs.quiet) env = 0.42;
      const alpha = (L.lo + (L.hi - L.lo) * env) * gain;
      if (alpha < 0.006) continue;
      const sprite = sprites[L.c];
      if (!sprite) continue;
      const xd = (geo.offX + L.u * geo.dispW + bx) * D;
      const yd = (geo.offY + L.v * geo.dispH + by) * D;
      const size = L.r * geo.dispH * 2.3 * D;
      if (xd < -size || yd < -size || xd > geo.W * D + size || yd > geo.H * D + size) continue;
      ctx.globalAlpha = alpha > 1 ? 1 : alpha;
      ctx.drawImage(sprite, xd - size * 0.5, yd - size * 0.5, size, size);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }
  // All hulls use the same local frame. +X is the bow. Both engines and
  // their light sources use these exact anchors, even during a bank.
  const nozzles = [[-25,-6],[-28,6]];
  function buildHull(ship, plate) {
    const c = document.createElement('canvas');
    c.width=152; c.height=72;
    const g=c.getContext('2d');
    if (!g) return null;
    g.translate(76,36); g.scale(2,2);
    const rect=(color,x,y,w,h)=>{g.fillStyle=color;g.fillRect(x,y,w,h);};
    function panel(color,...xy) {
      g.fillStyle=color; g.beginPath(); g.moveTo(xy[0],xy[1]);
      for(let i=2;i<xy.length;i+=2) g.lineTo(xy[i],xy[i+1]);
      g.closePath(); g.fill();
    }
    const ink='#080f21', steel='#576983', edge='#aec1d2', amber='#ffbf83';
    const trim={left:'#649da7',low:'#cd7843',right:'#c27b53',far:'#7799af'}[ship.name];
    // Swept stabilisers and the structural beam between the two nacelles.
    panel(ink,-19,-3,-22,-14,-15,-14,2,-6,11,2,-7,13,-23,13,-19,6);
    panel(steel,-18,-8,-20,-13,-16,-13,-3,-6);
    panel(edge,-20,-13,-16,-13,-6,-8,-17,-12);
    rect(trim,-18,-12,2,4);
    panel('#29354d',-19,4,11,3,-9,12,-21,12);
    panel('#ae725d',-21,12,-8,11,5,5,-7,12);
    function engine(x,y) {
      g.save(); g.translate(x,y);
      panel(ink,0,-2,4,-2,6,-4,23,-4,27,0,23,4,6,4,4,2,0,2);
      rect('#74534c',0,-1.5,5,3);
      rect('#aeb6be',3,-2,1,4);
      panel(steel,5,-1,7,-3,22,-3,25,0,8,1);
      rect(edge,8,-3,12,1);
      rect('#212939',6,0,17,2);
      rect('#ca8360',7,2,15,1);
      rect(trim,10,-3,3,5);
      for(const dx of [8,15,18,21]) rect(ink,dx,-2,1,4);
      rect('#ffdfae',19,1,1.5,1);
      rect('#ff9f56',0,-1.5,1,3);
      g.restore();
    }
    engine(...nozzles[0]);
    // Armoured spine, underside in reflected planetary light, forward bridge.
    panel(ink,-22,-4,-12,-7,12,-7,25,-4,33,0,29,4,15,7,-12,7,-23,4);
    panel('#1c2a40',-21,-1,26,-2,31,1,25,4,13,6,-13,6,-21,3);
    panel('#916255',-9,5,28,2,20,5,9,6);
    panel(steel,-20,-4,-11,-6,13,-6,28,-2,30,0,-20,0);
    panel(edge,-18,-4,-9,-6,13,-6,22,-4,10,-5,-10,-5);
    rect('#324962',-17,-2,25,2);
    for (let i=-12;i<8;i+=5) {
      rect('#182537',i,-5,1,10);
      rect('#8195a6',i+1,-4,1,3);
      rect('#ffd19c',i+2,3,2,1);
      rect('#59d4ef',i+1,0,3,1);
    }
    rect(trim,4,-6,3,6);
    panel(ink,8,-5,15,-7,23,-4,26,-1,10,-1);
    panel('#317694',10,-4,15,-6,22,-4,24,-2,12,-2);
    panel('#a9f5ff',13,-5,16,-6,22,-4,17,-4);
    rect(ink,17,-5,1,4);
    panel('#b9afab',23,-3,28,-2,32,0,27,2,21,2,26,0);
    panel('#ffcf96',22,3,32,0,28,3,16,5);
    rect('#fff0c9',29,0,2,1);
    engine(...nozzles[1]);
    // Individual loadouts give the convoy distinct silhouettes.
    if (ship.name==='right') {
      for (const x of [-12,-5,2]) {
        panel(ink,x,-5,x+1,-9,x+6,-9,x+6,-4,x+5,-2,x,-2);
        rect('#8b92a0',x+1,-8,5,4);
        rect('#d5d1cb',x+1,-8,4,1);
        rect('#455065',x+1,-5,5,2);
        rect(trim,x+3,-8,1,4);
      }
      rect('#ffcb8d',6,5,10,1);
    } else if (ship.name==='low') {
      panel(ink,-11,-4,-9,-9,3,-9,10,-4);
      panel(steel,-10,-5,-8,-8,2,-8,7,-5);
      rect(edge,-8,-8,9,1);
      rect('#a4f3ff',-6,-6,7,1);
      rect(trim,-9,-7,2,3);
      rect('#ffc796',-3,7,9,1);
    } else if (ship.name==='far') {
      panel(ink,-10,-5,-14,-12,-9,-12,0,-5);
      panel('#aebacf',-10,-6,-12,-11,-9,-11,-2,-6);
      rect('#ff8953',-12,-11,3,1);
    }
    // Retain a little of the painted plating within the silhouette only.
    g.save();
    g.globalCompositeOperation='source-atop';
    g.globalAlpha=0.30;
    g.rotate(0.46);
    g.drawImage(plate,-plate.naturalWidth/2,-plate.naturalHeight/2);
    g.restore();
    return c;
  }
  // Wide, slow station-keeping arcs with independent in-plane and depth phases.
  // Continuous tangential motion prevents a pause and reversal at each extreme.
  function shipPose(ship, t) {
    const p = ship.phase;
    const a = TAU * t / (ship.period * 1.86) + p;
    const b = a + 0.13 * Math.sin(a * 0.63 + p);
    const reach = ship.amp * 2048;
    const along = reach * Math.sin(b);
    const cross = reach * (0.32 * Math.cos(b) + 0.055 * Math.sin(1.43 * a + p));
    const bank = 0.014 * Math.sin(b + 0.7);
    return {
      x: 0.897 * along + 0.442 * cross,
      y: -0.442 * along + 0.897 * cross,
      bank, scale: 1 + 0.009 * ship.depth * Math.cos(b),
      power: 0.36 + 0.29 * (1 - Math.sin(b)) + 0.04 * Math.sin(1.9 * t + p),
    };
  }
  // Patch each painted silhouette once in native artwork pixels. Opaque
  // coverage includes the old engine flare. Only the outer fringe feathers.
  function buildSky(ship) {
    const c=document.createElement('canvas');
    c.width=122; c.height=96;
    const g=c.getContext('2d');
    if (!g) return null;
    const {x,y,donor,span}=ship;
    g.save();
    g.translate(61,48);
    g.rotate(-0.46);
    g.scale(span,ship.name==='right'?24:21);
    const mask=g.createRadialGradient(0,0,0,0,0,1);
    mask.addColorStop(0,'#000');
    mask.addColorStop(0.82,'#000');
    mask.addColorStop(1,'#0000');
    g.fillStyle=mask;g.fillRect(-1,-1,2,2);
    g.restore();
    g.globalCompositeOperation='source-in';
    g.drawImage(artImg,x-61+donor[0],y-48+donor[1],122,96,0,0,122,96);
    // Compensate for the blue falloff and the brighter horizon at the
    // sampled positions. Preserve the existing mask alpha at the edges.
    g.globalCompositeOperation='source-atop';
    g.fillStyle={left:'#0032391e',low:'#003c501e',right:'#042c541f',far:'#48477632'}[ship.name];
    g.fillRect(0,0,c.width,c.height);
    return c;
  }
  function drawShips(ctx,t,bx,by,D) {
    if (!layersReady() || geo.dispW < 1) return;
    const unit=geo.dispW*D/2048;
    for (const ship of SHIPS) {
      const x=(geo.offX+bx)*D+ship.x*unit, y=(geo.offY+by)*D+ship.y*unit;
      const pad=unit*94;
      if(x < -pad || y < -pad || x>geo.W*D+pad || y>geo.H*D+pad) continue;
      if (!ship.hull) ship.hull=buildHull(ship,layerImages['ship-'+ship.name]);
      if (!ship.sky) ship.sky=buildSky(ship);
      if (!ship.hull || !ship.sky) continue;
      const pose=shipPose(ship,t);
      ctx.save();
      ctx.translate(x,y);
      ctx.scale(unit,unit);
      ctx.drawImage(ship.sky,-61,-48);
      ctx.translate(pose.x+ptrCurX*ship.depth*2,pose.y+ptrCurY*ship.depth);
      ctx.rotate(-0.46+pose.bank);
      ctx.scale(ship.size*pose.scale,ship.size*pose.scale);
      const power=pose.power;
      ctx.globalCompositeOperation='lighter';
      for(const [nx,ny] of nozzles) {
        const length=4+power*7;
        const jet=ctx.createLinearGradient(nx+1,ny,nx-length,ny);
        jet.addColorStop(0,'#ffdb9b');
        jet.addColorStop(0.25,'#f38f555c');
        jet.addColorStop(1,'#ed763900');
        ctx.fillStyle=jet;
        ctx.globalAlpha=0.38+0.3*power;
        ctx.beginPath();
        ctx.moveTo(nx+1,ny-1.3);ctx.lineTo(nx-length,ny);
        ctx.lineTo(nx+1,ny+1.3);ctx.fill();
      }
      ctx.globalCompositeOperation='source-over';
      ctx.globalAlpha=1;
      ctx.drawImage(ship.hull,-38,-18,76,36);
      ctx.globalCompositeOperation='lighter';
      for(const [nx,ny] of nozzles) {
        ctx.globalAlpha=0.30+0.30*power;
        if(sprites?.amber)ctx.drawImage(sprites.amber,nx-4,ny-4,8,8);
        ctx.fillStyle='#ffd9ad';ctx.fillRect(nx-0.5,ny-1,1.4,2);
      }
      const phase=TAU*t/(3.7+ship.depth*1.6)+ship.phase;
      ctx.globalAlpha=prefs.quiet?0.18:0.15+0.48*Math.pow(0.5+0.5*Math.cos(phase),8);
      ctx.fillStyle='#ff6e50';ctx.fillRect(-19,-13,2,1.5);
      ctx.restore();
    }
  }
  // Diamond in landing-station.webp, measured in the native 2048 x 1152 art.
  // Tracks are [scanline, left incandescent edge, right incandescent edge].
  // Move only the aperture. Neither the station nor the veins follow the lids.
  const slitTracks = [
    [414,1357.0,1357.0], [419,1355.3,1358.9], [426,1353.0,1360.8],
    [433,1351.1,1362.1], [441,1349.0,1364.1], [448,1347.2,1366.7],
    [452,1345.9,1367.3], [456,1347.1,1366.1], [464,1349.0,1364.3],
    [472,1351.0,1362.5], [481,1353.9,1360.1], [487,1355.3,1358.8],
    [492,1356.9,1356.9],
  ];
  const slitBox = {x: 1338, y: 412, w: 38, h: 83};
  let eyeSurface, eyeContext, eyeFrame, eyePixels;
  const eyeRows = [];
  function prepareEye() {
    if (eyeSurface) return !!eyePixels;
    const {x,y,w,h} = slitBox;
    eyeSurface = document.createElement('canvas');
    eyeSurface.width = w;
    eyeSurface.height = h;
    try {
      eyeContext = eyeSurface.getContext('2d');
      // Keep a small, unmodified strip of neighboring material for the contact fold.
      const strip = document.createElement('canvas');
      strip.width = w+32;
      strip.height = h;
      const src = strip.getContext('2d');
      src.drawImage(artImg,x-16,y,w+32,h,0,0,w+32,h);
      eyePixels = src.getImageData(0,0,w+32,h).data;
      eyeFrame = eyeContext.createImageData(w,h);
      for (let k=1; k<slitTracks.length; k++) {
        const [y0,l0,r0] = slitTracks[k-1], [y1,l1,r1] = slitTracks[k];
        for (let line=y0; line<y1; line++) {
          const u = (line-y0)/(y1-y0);
          const left = l0+(l1-l0)*u-x, right = r0+(r1-r0)*u-x;
          const center = (left+right)*0.5;
          const radius = (right-left)*0.5;
          eyeRows.push({ start:(line-y)*w*4, srcStart:((line-y)*(w+32)+16)*4, center, radius,
            tip:smooth(414,420,line)*(1-smooth(486,492,line)) });
        }
      }
    } catch { eyePixels = null; }
    return !!eyePixels;
  }

  let blinkIndex = 0, blinkAt = 3.25;
  function blinkState(t) {
    // The points stay fixed. Close faster than reopening and rest briefly at contact.
    while (t > blinkAt + 1.2) {
      blinkIndex++;
      blinkAt += 5.2 + 4.3*frac(blinkIndex*0.618034) + 0.8*Math.sin(blinkIndex*2.1);
    }
    const age = t - blinkAt;
    const close = 0.205 + 0.018*Math.cos(blinkIndex*2);
    const hold = close + 0.074;
    const end = hold + 0.39 + 0.035*Math.sin(blinkIndex);
    return smooth(0,close,age)*(1-smooth(hold,end,age));
  }

  function paintLids(amount) {
    const out = eyeFrame.data;
    const aperture = 1-amount;
    for (const {start,srcStart,center,radius,tip} of eyeRows) {
      const open = aperture*radius;
      const extent = radius + 4.3;
      for (let col=Math.floor(center-extent); col<=center+extent; col++) {
        const i = start+col*4;
        const d = Math.abs(col-center);
        const side = col<center ? -1 : 1;
        const mask = tip*(1-smooth(radius+1.4,extent,d));
        if (mask<=0) continue;
        // Remap the original dark opening and carry the bright rim inward
        // without narrowing its fine texture to a single flickering pixel.
        const edge = d-open;
        const travel = radius*amount;
        const source = center+side*(d + travel*Math.min(1,d/Math.max(0.65,open-1.6)));
        const j = srcStart+4*Math.floor(source), mix = frac(source);
        // Fixed material is gradually uncovered behind the advancing rim.
        // Match the hue of the neighboring skin on the same scanline.
        const ref = center+side*(radius+4.6+Math.max(0,radius+4.2-d)*0.89);
        const anchor = srcStart+4*Math.round(center+side*(radius+4.3));
        const m = srcStart+4*Math.floor(ref), f = frac(ref);
        const fold = smooth(0,0.28,amount)*smooth(0.6,3.8,edge);
        const seal = smooth(0.65,1,amount);
        const contact = 1-smooth(0.15,1.42,d);
        const light = (1-0.23*amount)*(1-0.55*seal);
        const inner = smooth(-2.0,0.2,edge);
        for (let c=0;c<3;c++) {
          const rim = eyePixels[j+c]*(1-mix)+eyePixels[j+4+c]*mix;
          const neighbor = eyePixels[m+c]*(1-f)+eyePixels[m+4+c]*f;
          const scatter = 1-smooth(radius-1,radius+4.3,d);
          const skin = neighbor*(1-0.34*scatter) +
            (0.18*eyePixels[anchor+c]+(c===0?36:c===1?2:6))*scatter;
          const lit = rim*(1+(light-1)*inner);
          const color = lit+(skin-lit)*Math.max(fold,seal*0.88);
          out[i+c] = color*(1-0.59*seal*contact) + seal*(c===0?24:4)*(1-smooth(0,1.8,Math.abs(d-1.6)));
        }
        out[i+3] = 255*mask*smooth(0,0.055,amount);
      }
    }
    eyeContext.putImageData(eyeFrame,0,0);
  }
  function drawEye(ctx,t,bx,by,D) {
    if (!layersReady() || geo.dispW<1) return;
    const amount = blinkState(t);
    setData(scene,'landingEye',amount>0.42?'blinking':'open');
    // No tint or additional glow in the resting frame.
    if (!amount) return;
    const {x,y,w,h} = slitBox;
    const unit = geo.dispW*D/2048;
    const left = (geo.offX+bx)*D+x*unit, top = (geo.offY+by)*D+y*unit;
    if (left+w*unit<0 || top+h*unit<0 || left>geo.W*D || top>geo.H*D || !prepareEye()) return;
    paintLids(amount);
    ctx.drawImage(eyeSurface,left,top,w*unit,h*unit);
  }
  function drawParticles(ctx, D, W, H, dt) {
    const px = ptrCurX, py = ptrCurY;
    for (let i = 0; i < landingCount; i++) {
      const p = pool[i];
      const D0 = DEPTHS[p.depth];
      const lifeT = p.age / p.life;
      const fade = smooth(0, 0.14, lifeT) * (1 - smooth(0.80, 1, lifeT));
      if (fade <= 0.004) continue;
      const tw = prefs.quiet ? 0.81 : 0.81 + 0.13 * Math.sin(p.age * p.twinkleRate + p.twinklePhase);
      const swayX = Math.sin(p.age * p.driftRate + p.driftPhase) * p.driftAmp;
      const swayY = Math.cos(p.age * p.driftRate * 0.83 + p.driftPhase * 1.7) * p.driftAmp * 0.45;
      let x = p.u * W + px * D0.px[0] * p.parallaxMul + swayX;
      let y = p.v * H + py * D0.px[1] * p.parallaxMul + swayY;
      // A bounded continuous vector field avoids a direction flip under the
      // pointer. Exact critical damping lets the mote coast back at any FPS.
      let tx = 0, ty = 0;
      if (landingParallaxOn && ptrStrength > 0.002) {
        const dx = (x-ptrSmoothX)/D0.pushRadius, dy = (y-ptrSmoothY)/D0.pushRadius;
        const fall = Math.max(0,1-dx*dx-dy*dy);
        const push = fall*fall*D0.pushMax*ptrStrength*2.35;
        tx = dx*push; ty = dy*push;
      }
      const rate = 6 + p.depth*1.6;
      const decay = Math.exp(-rate*dt);
      const ax = p.dx-tx, ay = p.dy-ty;
      const ux = p.vx+rate*ax, uy = p.vy+rate*ay;
      p.dx = tx+(ax+ux*dt)*decay; p.dy = ty+(ay+uy*dt)*decay;
      p.vx = (p.vx-rate*ux*dt)*decay; p.vy = (p.vy-rate*uy*dt)*decay;
      x += p.dx; y += p.dy;
      const alpha = Math.min(1,p.alpha*fade*tw*p.bright);
      const margin = p.size * 3 + 4;
      if (x < -margin || y < -margin || x > W + margin || y > H + margin) continue;
      const rgb = PALETTE[p.key] || PALETTE.white;
      // Slow dust has no comet tail. Preserve fractional positions at low DPI.
      const sprite = p.soft ? sprites?.[p.key] : null;
      if (sprite) {
        const radPx = p.size * 3.1 * D;
        ctx.globalAlpha = alpha;
        ctx.drawImage(sprite, x * D - radPx, y * D - radPx, radPx * 2, radPx * 2);
      } else {
        const sd = Math.max(1, Math.round(p.size * D * 0.8));
        ctx.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha.toFixed(3)})`;
        ctx.fillRect(x * D - sd / 2, y * D - sd / 2, sd, sd);
      }
    }
    ctx.globalAlpha = 1;
  }
  function drawLanding(tSec, bx, by, dt) {
    const ctx = landingCtx;
    if (!ctx || !landingCanvas) return;
    const D = geo.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, landingCanvas.width, landingCanvas.height);
    if (landingLightsOn) {
      drawLights(ctx, tSec, bx, by, D);
      drawShips(ctx, tSec, bx, by, D);
      drawEye(ctx, tSec, bx, by, D);
    }
    if (landingCount > 0) drawParticles(ctx, D, geo.W, geo.H, dt);
    ctx.globalAlpha = 1;
  }
  function stepLanding(dt, tSec) {
    const W = geo.W, H = geo.H;
    if (!(W > 0 && H > 0)) return;
    const k = 1 - Math.exp(-dt * POINTER_RATE);
    if (landingParallaxOn) {
      ptrCurX += (ptrTargetX - ptrCurX) * k;
      ptrCurY += (ptrTargetY - ptrCurY) * k;
      if (Math.abs(ptrTargetX - ptrCurX) < 0.0006) ptrCurX = ptrTargetX;
      if (Math.abs(ptrTargetY - ptrCurY) < 0.0006) ptrCurY = ptrTargetY;
    } else {
      ptrCurX = 0; ptrCurY = 0;
    }
    if (landingParallaxOn && landingCount > 0) {
      ptrStrength += (ptrStrengthTarget - ptrStrength) * k;
      if (Math.abs(ptrStrengthTarget - ptrStrength) < 0.002) ptrStrength = ptrStrengthTarget;
      if (!Number.isFinite(ptrSmoothX)) { ptrSmoothX = ptrRawX; ptrSmoothY = ptrRawY; }
      ptrSmoothX += (ptrRawX - ptrSmoothX) * k;
      ptrSmoothY += (ptrRawY - ptrSmoothY) * k;
    } else if (!landingParallaxOn) {
      ptrStrength = 0;
    }
    const bx = ptrCurX * PARALLAX_BASE[0], by = ptrCurY * PARALLAX_BASE[1];
    applyArtTransform(bx, by);
    if (landingCount > 0) advanceParticles(dt, W, H);
    if (landingCtx && (landingCount > 0 || landingLightsOn)) drawLanding(tSec, bx, by, dt);
  }
  function landingFrame(t) {
    landingLoopId = 0;
    if (!landingWanted()) { setData(scene, 'landingLoop', 'stopped'); return; }
    const raw = landingLastT ? (t - landingLastT) / 1000 : 1 / 60;
    const dt = Math.min(Math.max(raw, 0.001), 0.05);
    landingLastT = t;
    sceneTime += dt;
    stepLanding(dt, sceneTime);
    if (landingWanted()) {
      landingLoopId = requestAnimationFrame(landingFrame);
    } else {
      setData(scene, 'landingLoop', 'stopped');
    }
  }
  function syncLanding(level, still) {
    if (!scene) return;
    const active = current === 'screen-landing';
    const ctxOk = !!getLandingCtx();
    const movingOn = !still && !document.hidden;
    const budget = active && ctxOk && movingOn && prefs.particles ? (LANDING_COUNTS[level] || 0) : 0;
    const parallaxOn = active && movingOn && !!prefs.parallax;
    const lightsOn = active && movingOn && ctxOk && spritesReady && !!prefs.lighting && level !== 'Low' && landingArt === 'ready';
    landingTier = level;
    landingMovingOn = movingOn;
    landingParallaxOn = parallaxOn;
    landingLightsOn = lightsOn;
    setData(scene, 'landingTier', level);
    setData(scene, 'landingParallax', parallaxOn ? 'on' : 'off');
    setData(scene, 'landingLights', lightsOn ? 'on' : 'off');
    if (lightsOn) loadLayers();
    setData(scene, 'landingShips', lightsOn && layersReady() ? 'on' : lightsOn ? 'loading' : 'off');
    if (!lightsOn) setData(scene, 'landingEye', 'open');
    setData(scene, 'landingState', !active ? 'inactive' : document.hidden ? 'hidden' : still ? 'still' : 'active');
    setLandingCount(budget);
    if (!budget && !lightsOn) clearLandingCanvas();
    if (!active || !parallaxOn) {
      ptrInside = false;
      ptrTargetX = 0; ptrTargetY = 0;
      ptrCurX = 0; ptrCurY = 0;
      ptrStrength = 0; ptrStrengthTarget = 0;
      applyArtTransform(0, 0);
    }
    if (!active || !movingOn) {
      ptrStrengthTarget = 0;
      stopLandingLoop();
      return;
    }
    layoutLanding(false);
    if (landingCount > 0 || lightsOn || parallaxOn) {
      startLandingLoop();
    } else {
      stopLandingLoop();
    }
  }
  function syncDust(level, still) {
    const host = current === 'screen-game' ? document.querySelector('#room-interior:not([hidden]) .interior-world') : null;
    const total = dustCtx && host && prefs.particles && !still && !document.hidden
      ? ({ Medium: 32, High: 84, Ultra: 164 }[level] || 0) : 0;
    if (!total) { dustCanvas.remove(); return; }
    if (dustCanvas.parentNode !== host) host.append(dustCanvas);
    if (dustCount !== total) {
      dustCanvas.width = level === 'Ultra' ? 1440 : 920;
      dustCanvas.height = dustCanvas.width / 2;
      for (const [u, v, r] of dustParticles.slice(0, total)) {
        dustCtx.fillStyle = r === 2 ? '#f6deb5' : '#c8f4ff';
        dustCtx.fillRect(u * dustCanvas.width, v * dustCanvas.height, r, r);
      }
      dustCount = total;
    }
  }
  function refresh() {
    const auto = (slowDisplay || navigator.hardwareConcurrency <= 4 || navigator.deviceMemory <= 4 || matchMedia('(pointer:coarse)').matches) ? 'Medium' : 'High';
    const level = root.dataset.lowFx === 'on' ? 'Low' : (prefs.quality === 'Auto' ? auto : prefs.quality);
    const still = reducedNow() || level === 'Low';
    root.dataset.quality = level;
    root.toggleAttribute('data-adaptive', prefs.quality === 'Auto');
    root.dataset.moving = still ? 'off' : 'on';
    for (const key of ['contrast', 'distinguish', 'large', 'quiet']) root.dataset[key] = prefs[key] ? 'on' : 'off';
    root.dataset.light = prefs.lighting && level !== 'Low' ? 'on' : 'off';
    syncLanding(level, still);
    syncDust(level, still);
    root.classList.toggle('page-hidden', document.hidden);
  }
  function apply() {
    ParasiteAudio?.setMix?.(prefs.ambient / 100, prefs.effects / 100, prefs.music / 100);
    refresh();
  }

  // ---- Controls, input and observers -------------------------------------------
  tier.onchange = () => {
    prefs.quality = tier.value;
    if ((tier.value === 'Low') !== (root.dataset.lowFx === 'on')) low.click();
    save(); refresh();
  };
  low.addEventListener('click', () => {
    if (root.dataset.lowFx === 'on') prefs.quality = 'Low';
    else if (prefs.quality === 'Low') prefs.quality = 'Auto';
    tier.value = prefs.quality; save(); refresh();
  });
  panel.querySelector('[data-preference=still]').addEventListener('click', refresh);
  for (const [key, label] of Object.entries({
    ambient: 'Ambient', effects: 'Effects', music: 'Menu music', particles: 'Particles', lighting: 'Lighting',
    parallax: 'Parallax', contrast: 'High contrast', distinguish: 'Color cues + patterns',
    large: 'Larger text & controls', quiet: 'Reduce flashing',
  })) {
    const row = document.createElement('label');
    const input = document.createElement('input');
    input.type = typeof prefs[key] === 'boolean' ? 'checkbox' : 'range';
    input.dataset.option = key;
    if (input.type === 'checkbox') input.checked = prefs[key];
    else { input.min = 0; input.max = 100; input.value = prefs[key]; }
    input.oninput = () => {
      prefs[key] = input.type === 'checkbox' ? input.checked : input.valueAsNumber;
      apply(); save();
    };
    row.append(label, input);
    fields.append(row);
  }
  if (landing) {
    landing.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || !landingParallaxOn || !scene) return;
      const r = scene.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) return;
      const nx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
      const ny = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
      ptrTargetX = nx; ptrTargetY = ny;
      ptrRawX = e.clientX - r.left; ptrRawY = e.clientY - r.top;
      if (!ptrInside) {
        ptrInside = true;
        ptrSmoothX = ptrRawX; ptrSmoothY = ptrRawY;
      }
      ptrStrengthTarget = 1;
      startLandingLoop();
    });
    const neutral = () => {
      if (!ptrInside && ptrTargetX === 0 && ptrTargetY === 0 && ptrStrengthTarget === 0) return;
      ptrInside = false;
      ptrTargetX = 0; ptrTargetY = 0;
      ptrStrengthTarget = 0;
      startLandingLoop();
    };
    landing.addEventListener('pointerleave', neutral);
    landing.addEventListener('pointercancel', neutral);
    // Leaving the viewport or switching windows should also relax the backdrop.
    document.documentElement.addEventListener('pointerleave', neutral);
    window.addEventListener('blur', neutral);
  }
  function updateArtState(state) {
    if (landingArt === state) return;
    landingArt = state;
    setData(scene, 'landingArt', state);
    if (state === 'ready') { lastLayoutKey = ''; layoutLanding(false); }
    refresh();
  }
  if (artImg) {
    artImg.addEventListener('load', () => updateArtState(artImg.naturalWidth > 0 ? 'ready' : 'fallback'));
    artImg.addEventListener('error', () => updateArtState('fallback'));
    if (artImg.complete) landingArt = artImg.naturalWidth > 0 ? 'ready' : 'fallback';
  }
  landingCanvas?.addEventListener('webglcontextlost', (e) => e.preventDefault());
  document.addEventListener('visibilitychange', refresh);
  reduce.addEventListener('change', refresh);
  window.addEventListener('parasite-reduced-audio-changed', refresh);
  if (roomInterior) new MutationObserver(refresh).observe(roomInterior, { attributes: true, attributeFilter: ['hidden'] });
  window.addEventListener('station-rendered', station);
  function onLandingResize() {
    if (!scene) return;
    if (current !== 'screen-landing') { lastLayoutKey = ''; return; }
    layoutLanding(false);
    if (landingWanted() || (landingParallaxOn && landingCount > 0 && (ptrTargetX !== ptrCurX || ptrTargetY !== ptrCurY))) startLandingLoop();
  }
  window.addEventListener('resize', onLandingResize);
  window.addEventListener('orientationchange', onLandingResize);
  if (typeof ResizeObserver === 'function' && scene) {
    new ResizeObserver(() => {
      if (current !== 'screen-landing') { lastLayoutKey = ''; return; }
      layoutLanding(false);
      if (landingWanted()) startLandingLoop();
    }).observe(scene);
  }

  // ---- Public contract ---------------------------------------------------------
  function station() {
    if (current !== 'screen-game') return;
    game.dataset.emergency = G.activeSabotage?.type || '';
    game.dataset.chart = G.map?.id || 'station_core';
    game.dataset.observer = G.isAlive ? 'off' : 'on';
    ParasiteAudio.setScene(G.isAlive ? G.currentRoom : '');
    refresh();
  }
  function screen(id) {
    current = id;
    if (id === 'screen-game') station();
    else {
      ParasiteAudio?.setScene?.(id.replace('screen-', ''));
      refresh();
    }
  }
  function verdict(data) {
    const pane = document.getElementById('results-icon');
    document.querySelector('.airlock-window')?.remove();
    if (!data.ejected || data.tie) return;
    const strip = document.createElement('div');
    strip.className = 'airlock-window';
    strip.ariaHidden = 'true';
    strip.innerHTML = window.Incident?.eject(data.ejected, data.kit) || flightSuit(playerColorById(data.ejected), data.ejected);
    pane.before(strip);
    sfx('hatch');
  }
  function showRecordedSector(container, event) {
    container.replaceChildren();
    const geometry = window.StationMapGeometry;
    if (!geometry?.rooms.includes(event?.room) || !Object.hasOwn(geometry.layouts, event.mapId)) return '';
    const layout = geometry.layouts[event.mapId];
    const shell = geometry.shells[event.mapId];
    // Draw only the known sector. The event log contains no continuous track.
    const element = (tag, attrs) => {
      const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
      return node;
    };
    const plan = element('svg', { viewBox: '0 0 100 100', width: '100%', height: 136, 'aria-hidden': true });
    plan.setAttribute('shape-rendering', 'crispEdges');
    plan.append(element('path', { d: shell.hull, fill: '#14283c', stroke: '#87a9bf' }),
      element('path', { d: shell.ribs, stroke: '#58738e', fill: 'none' }));
    for (const room of geometry.rooms) {
      const { x, y } = layout[room];
      if (room === event.room) {
        plan.append(element('path', {
          d: 'M-6 -6H6V4H3V8H-3V4H-6ZM-4 -3V0H4V-3Z', 'fill-rule': 'evenodd', transform: 'translate(' + x + ' ' + y + ')',
          stroke: '#fff', fill: '#ffca63', 'stroke-width': 1.5,
        }));
      } else {
        plan.append(element('rect', { x: x - 2, y: y - 2, width: 5, height: 5, fill: '#b7cedd' }));
      }
    }
    container.append(plan);
    return ' · ' + event.room;
  }
  function timeline(list, events, players) {
    if (window.Incident) return window.Incident.timeline(list, events, players);
    document.querySelector('.log-filter')?.remove();
    document.querySelector('.event-review')?.remove();
    if (!events.length) return;
    const filter = document.createElement('label');
    filter.className = 'log-filter';
    const select = document.createElement('select');
    select.add(new Option('All events', ''));
    for (const type of new Set(events.map(e => e.type || 'evidence'))) {
      select.add(new Option(type.replaceAll('_', ' '), type));
    }
    select.onchange = () => {
      for (const node of list.children) node.hidden = !!select.value && node.dataset.type !== select.value;
      list.scrollTop = 0;
    };
    const review = document.createElement('details');
    review.className = 'event-review';
    review.innerHTML = '<summary>Review events</summary><output></output><input type="range" aria-label="Recorded event" min="0" step="1">';
    const location = document.createElement('div');
    review.append(location);
    const scrub = review.querySelector('input');
    const caption = review.querySelector('output');
    function seek() {
      const visible = events.filter(e => !select.value || (e.type || 'evidence') === select.value);
      scrub.max = String(visible.length - 1);
      const event = visible[scrub.valueAsNumber];
      const sector = showRecordedSector(location, event);
      caption.textContent = event ? formatEventTime(event.t) + ' · ' + event.text + sector : '';
      scrub.setAttribute('aria-valuetext', caption.textContent);
    }
    scrub.value = '0';
    scrub.oninput = seek;
    select.addEventListener('change', () => { scrub.value = '0'; seek(); });
    seek();
    list.before(review);
    filter.append('Show ', select);
    list.before(filter);
  }

  // ---- Boot --------------------------------------------------------------------
  setData(scene, 'landingArt', landingArt);
  if (landingCanvas && scene) {
    if (getLandingCtx() && !spritesReady) ensureSprites();
  }
  apply();
  screen(document.querySelector('.screen.active:not(.fade-out)')?.id || 'screen-landing');
  return { screen, verdict, timeline };
})();
