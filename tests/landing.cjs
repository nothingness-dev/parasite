const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const BASE = process.env.TEST_SERVER_URL || 'http://localhost:3000';
const COUNTS = { Low: 0, Medium: 48, High: 110, Ultra: 200 };
const DPR_CAPS = { Medium: 1.25, High: 1.5, Ultra: 2 };
let checks = 0;

const pass = (message) => {
  checks++;
  console.log(`PASS ${message}`);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function sceneState(page) {
  return page.evaluate(() => {
    const root = document.documentElement;
    const scene = document.querySelector('.orbital-scene');
    const layer = scene.querySelector('.landing-art-layer');
    const canvas = scene.querySelector('canvas.landing-particles');
    const img = scene.querySelector('.landing-art');
    const sceneRect = scene.getBoundingClientRect();
    const layerRect = layer.getBoundingClientRect();
    const mainRect = document.querySelector('.landing-main').getBoundingClientRect();
    const inner = document.querySelector('.landing-inner');
    const buttonRect = document.querySelector('#screen-landing .landing-actions .btn-primary').getBoundingClientRect();
    let tx = 0;
    let ty = 0;
    const matrix = getComputedStyle(layer).transform;
    const match = matrix.match(/^matrix\(([^)]+)\)$/);
    if (match) {
      const parts = match[1].split(',').map(Number);
      tx = parts[4];
      ty = parts[5];
    }
    return {
      art: scene.dataset.landingArt,
      canvasState: scene.dataset.landingCanvas,
      tier: scene.dataset.landingTier,
      state: scene.dataset.landingState,
      particles: Number(scene.dataset.landingParticles),
      lights: scene.dataset.landingLights,
      ships: scene.dataset.landingShips,
      eye: scene.dataset.landingEye,
      parallax: scene.dataset.landingParallax,
      loop: scene.dataset.landingLoop,
      dpr: Number(scene.dataset.landingDpr),
      quality: root.dataset.quality,
      moving: root.dataset.moving,
      light: root.dataset.light,
      adaptive: root.hasAttribute('data-adaptive'),
      lowFx: root.dataset.lowFx,
      still: root.dataset.still,
      pageHidden: root.classList.contains('page-hidden'),
      transform: layer.style.transform,
      tx,
      ty,
      canvas: {
        width: canvas.width,
        height: canvas.height,
        hidden: canvas.hidden,
        display: getComputedStyle(canvas).display,
      },
      img: {
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        display: getComputedStyle(img).display,
        objectFit: getComputedStyle(img).objectFit,
        objectPosition: getComputedStyle(img).objectPosition,
      },
      sceneBackground: getComputedStyle(scene).backgroundImage,
      layerRect: { left: layerRect.left, top: layerRect.top, right: layerRect.right, bottom: layerRect.bottom },
      sceneRect: { left: sceneRect.left, top: sceneRect.top, right: sceneRect.right, bottom: sceneRect.bottom, width: sceneRect.width, height: sceneRect.height },
      mainRect: { left: mainRect.left, top: mainRect.top, right: mainRect.right, bottom: mainRect.bottom },
      innerScroll: inner.scrollHeight > inner.clientHeight + 1,
      buttonRect: { left: buttonRect.left, top: buttonRect.top, width: buttonRect.width, height: buttonRect.height },
      doc: { sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight },
    };
  });
}

async function canvasAlpha(page) {
  return page.evaluate(() => {
    const canvas = document.querySelector('.landing-particles');
    if (!canvas || canvas.hidden || !canvas.width || !canvas.height) return { count: 0, hash: 0 };
    let ctx = null;
    try { ctx = canvas.getContext('2d'); } catch { return { count: 0, hash: 0 }; }
    if (!ctx) return { count: 0, hash: 0 };
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let count = 0;
    let hash = 0;
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a > 2) {
        count++;
        hash = (Math.imul(hash, 31) + a + data[i] * 3 + data[i + 1] * 7 + data[i + 2] * 11) >>> 0;
      }
    }
    return { count, hash };
  });
}

async function waitBooted(page) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof socket !== 'undefined' && socket.connected && typeof loading !== 'undefined' && !loading.visible, null, { timeout: 20000 });
}

async function waitReady(page) {
  await waitBooted(page);
  await page.waitForFunction(() => document.querySelector('.orbital-scene')?.dataset.landingArt === 'ready', null, { timeout: 15000 });
  await page.waitForFunction(() => document.querySelector('.orbital-scene')?.dataset.landingLoop === 'running', null, { timeout: 5000 });
}

async function setTier(page, tier) {
  await page.evaluate((value) => {
    const select = document.getElementById('render-tier');
    select.value = value;
    select.dispatchEvent(new Event('change'));
  }, tier);
  await sleep(60);
}

async function setOption(page, key, on) {
  await page.evaluate(({ key, on }) => {
    const input = document.querySelector(`[data-option="${key}"]`);
    if (input.checked !== on) {
      input.checked = on;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }, { key, on });
  await sleep(100);
}

async function waitTransform(page, tx, ty, tolerance = 0.2) {
  await page.waitForFunction(({ tx, ty, tolerance }) => {
    const layer = document.querySelector('.landing-art-layer');
    const raw = layer.style.transform;
    if (!raw) return Math.abs(tx) <= tolerance && Math.abs(ty) <= tolerance;
    const match = raw.match(/translate3d\(\s*([-\d.]+)px,\s*([-\d.]+)px/);
    if (!match) return false;
    return Math.abs(parseFloat(match[1]) - tx) <= tolerance && Math.abs(parseFloat(match[2]) - ty) <= tolerance;
  }, { tx, ty, tolerance }, { timeout: 3000 });
}

async function releasePointer(page) {
  await page.evaluate(() => {
    document.getElementById('screen-landing').dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
  });
}

function sameRect(a, b, tolerance = 0.75) {
  return ['left', 'top', 'width', 'height'].every((key) => Math.abs(a[key] - b[key]) <= tolerance);
}

(async () => {
  const browser = await chromium.launch();
  try {
    // ---------------------------------------------------------------- desktop flow
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(`console: ${message.text()}`); });
      await waitReady(page);

      let state = await sceneState(page);
      assert.equal(state.art, 'ready');
      assert.equal(state.canvasState, 'ok');
      assert.equal(state.state, 'active');
      assert.equal(state.parallax, 'on');
      assert.equal(state.loop, 'running');
      assert.equal(state.moving, 'on');
      assert.equal(state.lights, 'on');
      assert.equal(state.adaptive, true, 'Auto is the default quality mode');
      assert(['Medium', 'High'].includes(state.tier), `Auto resolved to ${state.tier}`);
      assert.equal(state.quality, state.tier);
      assert.equal(state.particles, COUNTS[state.tier]);
      assert.equal(state.img.naturalWidth, 2048);
      assert.equal(state.img.naturalHeight, 1152);
      assert.equal(state.img.objectFit, 'cover');
      assert(!/orbit\.webp/.test(state.sceneBackground), 'landing no longer references the shared orbit artwork');
      assert((await canvasAlpha(page)).count > 0, 'landing canvas renders particles and lights');
      pass('landing uses the dedicated 2048x1152 cover artwork with live Auto quality and a drawn canvas');

      const tiers = [['Medium', 48, 1.25], ['High', 110, 1.5], ['Ultra', 200, 2]];
      for (const [tier, expected, cap] of tiers) {
        await setTier(page, tier);
        await page.waitForFunction((value) => {
          const scene = document.querySelector('.orbital-scene');
          return scene.dataset.landingTier === value && scene.dataset.landingState === 'active' && scene.dataset.landingLoop === 'running';
        }, tier);
        state = await sceneState(page);
        assert.equal(state.quality, tier);
        assert.equal(state.tier, tier);
        assert.equal(state.particles, expected);
        assert(expected >= { Medium: 30, High: 75, Ultra: 140 }[tier] && expected <= { Medium: 50, High: 110, Ultra: 200 }[tier]);
        assert.equal(state.lights, 'on');
        assert.equal(state.parallax, 'on');
        assert.equal(state.loop, 'running');
        assert.equal(state.adaptive, false);
        assert(state.dpr <= cap + 1e-9, `${tier} DPR ${state.dpr} exceeds ${cap}`);
        assert.equal(state.canvas.width, Math.round(state.sceneRect.width * state.dpr));
        assert.equal(state.canvas.height, Math.round(state.sceneRect.height * state.dpr));
        assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('parasite_display_v2')).quality), tier);
        await sleep(80);
        assert((await canvasAlpha(page)).count > 0, `${tier} canvas has visible content`);
      }
      pass('Medium/High/Ultra apply particle budgets 48/110/200, persist and redraw within tier budgets');

      await setTier(page, 'Low');
      await page.waitForFunction(() => {
        const scene = document.querySelector('.orbital-scene');
        return scene.dataset.landingState === 'still' && scene.dataset.landingLoop === 'stopped';
      });
      state = await sceneState(page);
      assert.equal(state.quality, 'Low');
      assert.equal(state.tier, 'Low');
      assert.equal(state.lowFx, 'on');
      assert.equal(state.particles, 0);
      assert.equal(state.lights, 'off');
      assert.equal(state.parallax, 'off');
      assert.equal(state.moving, 'off');
      assert.equal(state.loop, 'stopped');
      assert.equal(state.transform, '');
      assert.equal((await canvasAlpha(page)).count, 0, 'Low clears the landing canvas');

      await setTier(page, 'Auto');
      await page.waitForFunction(() => {
        const scene = document.querySelector('.orbital-scene');
        return scene.dataset.landingState === 'active' && scene.dataset.landingLoop === 'running';
      });
      state = await sceneState(page);
      assert.equal(state.lowFx, 'off');
      assert.equal(state.adaptive, true);
      assert(['Medium', 'High'].includes(state.tier));
      assert.equal(state.quality, state.tier);
      assert.equal(state.particles, COUNTS[state.tier]);
      assert.equal(state.lights, 'on');
      pass('Low graphics clears and freezes the landing, and Auto restores the adaptive tier');

      await setTier(page, 'High');
      await page.waitForFunction(() => {
        const scene = document.querySelector('.orbital-scene');
        return scene.dataset.landingTier === 'High' && scene.dataset.landingLoop === 'running';
      });

      // Lights only: anchored environmental animations must keep running on the canvas.
      await setOption(page, 'particles', false);
      await page.waitForFunction(() => document.querySelector('.orbital-scene').dataset.landingParticles === '0');
      await page.waitForFunction(() => document.querySelector('.orbital-scene').dataset.landingShips === 'on', null, { timeout: 10000 });
      await sleep(120);
      state = await sceneState(page);
      assert.equal(state.particles, 0);
      assert.equal(state.lights, 'on');
      assert.equal(state.ships, 'on', 'anchored ships drift with lighting on, particles off');
      assert(['open', 'blinking'].includes(state.eye), 'eye blink state is exposed');
      assert.equal(state.loop, 'running');
      const lightMotion = await page.evaluate(async () => {
        const canvas = document.querySelector('.landing-particles');
        const ctx = canvas.getContext('2d');
        const read = () => {
          const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          const sample = [];
          for (let i = 0; i < data.length; i += 4 * 29) sample.push(data[i], data[i + 1], data[i + 2], data[i + 3]);
          return sample;
        };
        const first = read();
        let lit = 0;
        for (let i = 3; i < first.length; i += 4) if (first[i] > 2) lit++;
        await new Promise((resolve) => setTimeout(resolve, 800));
        const second = read();
        let changed = 0;
        for (let i = 0; i < first.length; i++) if (Math.abs(first[i] - second[i]) > 3) changed++;
        return { lit, changed };
      });
      assert(lightMotion.lit > 0, 'anchored lights draw at real artwork positions');
      assert(lightMotion.changed > 0, 'anchored lights animate asynchronously over time');
      pass('anchored lights, drifting ships and the blinking eye animate on the artwork with particles disabled');

      await setOption(page, 'particles', true);
      await page.waitForFunction(() => {
        const scene = document.querySelector('.orbital-scene');
        return scene.dataset.landingParticles === '110' && scene.dataset.landingLoop === 'running';
      });

      await setOption(page, 'lighting', false);
      await setOption(page, 'particles', false);
      await page.waitForFunction(() => document.querySelector('.orbital-scene').dataset.landingLoop === 'stopped', null, { timeout: 4000 });
      state = await sceneState(page);
      assert.equal(state.particles, 0);
      assert.equal(state.lights, 'off');
      assert.equal(state.ships, 'off');
      assert.equal(state.loop, 'stopped');
      assert.equal((await canvasAlpha(page)).count, 0);
      pass('disabling particles and lighting clears effects and stops the landing loop');

      await setOption(page, 'particles', true);
      await setOption(page, 'lighting', true);
      await page.waitForFunction(() => {
        const scene = document.querySelector('.orbital-scene');
        return scene.dataset.landingParticles === '110' && scene.dataset.landingLights === 'on' && scene.dataset.landingLoop === 'running';
      });

      // Pointer parallax: base layer maxima are +-6 / +-4 CSS px.
      const baseButton = state.buttonRect;
      await page.mouse.move(720, 450, { steps: 8 });
      await waitTransform(page, 0, 0, 0.15);
      state = await sceneState(page);
      assert(Math.abs(state.tx) <= 0.15 && Math.abs(state.ty) <= 0.15);

      await page.mouse.move(1, 1, { steps: 8 });
      const leftTx = ((1 / 1440) * 2 - 1) * 6;
      const leftTy = ((1 / 900) * 2 - 1) * 4;
      await waitTransform(page, leftTx, leftTy, 0.25);
      state = await sceneState(page);
      assert(state.tx < -5.5 && state.tx >= -6.05, `top-left parallax x ${state.tx}`);
      assert(state.ty < -3.5 && state.ty >= -4.05, `top-left parallax y ${state.ty}`);
      assert(state.layerRect.left <= state.sceneRect.left && state.layerRect.top <= state.sceneRect.top
        && state.layerRect.right >= state.sceneRect.right && state.layerRect.bottom >= state.sceneRect.bottom,
      'top-left parallax must not expose an image edge');
      assert(sameRect(state.buttonRect, baseButton), 'menu controls must not move with parallax');

      await page.mouse.move(1439, 899, { steps: 8 });
      const rightTx = ((1439 / 1440) * 2 - 1) * 6;
      const rightTy = ((899 / 900) * 2 - 1) * 4;
      await waitTransform(page, rightTx, rightTy, 0.25);
      state = await sceneState(page);
      assert(state.tx > 5.5 && state.tx <= 6.05, `bottom-right parallax x ${state.tx}`);
      assert(state.ty > 3.5 && state.ty <= 4.05, `bottom-right parallax y ${state.ty}`);
      assert(state.layerRect.left <= state.sceneRect.left && state.layerRect.top <= state.sceneRect.top
        && state.layerRect.right >= state.sceneRect.right && state.layerRect.bottom >= state.sceneRect.bottom,
      'bottom-right parallax must not expose an image edge');
      assert(sameRect(state.buttonRect, baseButton), 'menu controls stay fixed at every pointer position');
      pass('pointer parallax stays within +-6/+-4 px, keeps the artwork covered and leaves menu controls static');

      await releasePointer(page);
      await page.waitForFunction(() => document.querySelector('.landing-art-layer').style.transform === '', null, { timeout: 3000 });
      pass('pointer leave returns the landing backdrop to neutral');

      // Settle with no particles or lights so the loop itself can wind down.
      await setOption(page, 'particles', false);
      await setOption(page, 'lighting', false);
      await page.waitForFunction(() => document.querySelector('.orbital-scene').dataset.landingLoop === 'stopped', null, { timeout: 4000 });
      await page.mouse.move(1000, 300, { steps: 6 });
      await page.waitForFunction(() => document.querySelector('.orbital-scene').dataset.landingLoop === 'stopped', null, { timeout: 4000 });
      state = await sceneState(page);
      const settleTx = ((1000 / 1440) * 2 - 1) * 6;
      const settleTy = ((300 / 900) * 2 - 1) * 4;
      assert(Math.abs(state.tx - settleTx) < 0.2 && Math.abs(state.ty - settleTy) < 0.2, 'parallax settles on the pointer target');
      const settledTransform = state.transform;
      await sleep(350);
      state = await sceneState(page);
      assert.equal(state.loop, 'stopped');
      assert.equal(state.transform, settledTransform);
      await releasePointer(page);
      await page.waitForFunction(() => {
        const scene = document.querySelector('.orbital-scene');
        return scene.dataset.landingLoop === 'stopped' && document.querySelector('.landing-art-layer').style.transform === '';
      }, null, { timeout: 4000 });
      pass('parallax settles smoothly, stops requesting frames at rest and returns to neutral on leave');

      // Parallax preference disables pointer movement entirely.
      await setOption(page, 'parallax', false);
      state = await sceneState(page);
      assert.equal(state.parallax, 'off');
      assert.equal(state.transform, '');
      await page.mouse.move(1, 1, { steps: 6 });
      await sleep(450);
      state = await sceneState(page);
      assert.equal(state.parallax, 'off');
      assert.equal(state.transform, '');
      assert(Math.abs(state.tx) < 1e-9 && Math.abs(state.ty) < 1e-9);
      assert(sameRect(state.buttonRect, baseButton));
      await setOption(page, 'parallax', true);
      state = await sceneState(page);
      assert.equal(state.parallax, 'on');
      await page.mouse.move(1, 1, { steps: 6 });
      await waitTransform(page, leftTx, leftTy, 0.25);
      await releasePointer(page);
      await waitTransform(page, 0, 0, 0.05);
      pass('Parallax preference immediately disables and restores pointer movement');

      await setOption(page, 'particles', true);
      await setOption(page, 'lighting', true);
      await page.waitForFunction(() => {
        const scene = document.querySelector('.orbital-scene');
        return scene.dataset.landingParticles === '110' && scene.dataset.landingLights === 'on' && scene.dataset.landingLoop === 'running';
      });
      await sleep(200);

      // Reduced motion via media preference.
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.waitForFunction(() => document.querySelector('.orbital-scene').dataset.landingState === 'still', null, { timeout: 3000 });
      state = await sceneState(page);
      assert.equal(state.particles, 0);
      assert.equal(state.lights, 'off');
      assert.equal(state.parallax, 'off');
      assert.equal(state.loop, 'stopped');
      assert.equal(state.moving, 'off');
      assert.equal(state.transform, '');
      assert.equal(state.img.display, 'block');
      assert.equal((await canvasAlpha(page)).count, 0);
      await page.mouse.move(2, 2, { steps: 4 });
      await sleep(350);
      state = await sceneState(page);
      assert.equal(state.transform, '');
      pass('prefers-reduced-motion freezes particles, lights and parallax while keeping the artwork');

      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.waitForFunction(() => {
        const scene = document.querySelector('.orbital-scene');
        return scene.dataset.landingState === 'active' && scene.dataset.landingLoop === 'running'
          && scene.dataset.landingParticles === '110' && scene.dataset.landingLights === 'on';
      }, null, { timeout: 3000 });
      state = await sceneState(page);
      assert.equal(state.moving, 'on');
      assert.equal(state.parallax, 'on');
      pass('removing reduced-motion preference restores ambient animation');

      // In-app Reduce motion and Low graphics buttons.
      await page.evaluate(() => document.querySelector('[data-preference=still]').click());
      await page.waitForFunction(() => document.querySelector('.orbital-scene').dataset.landingState === 'still', null, { timeout: 3000 });
      state = await sceneState(page);
      assert.equal(state.still, 'on');
      assert.equal(state.particles, 0);
      assert.equal(state.lights, 'off');
      assert.equal(state.ships, 'off');
      assert.equal(state.loop, 'stopped');
      assert.equal(state.moving, 'off');
      assert.equal(state.transform, '');
      await page.evaluate(() => document.querySelector('[data-preference=still]').click());
      await page.waitForFunction(() => {
        const scene = document.querySelector('.orbital-scene');
        return scene.dataset.landingState === 'active' && scene.dataset.landingLoop === 'running';
      }, null, { timeout: 3000 });

      await page.evaluate(() => document.querySelector('[data-preference=lowFx]').click());
      await page.waitForFunction(() => {
        const scene = document.querySelector('.orbital-scene');
        return document.documentElement.dataset.lowFx === 'on' && scene.dataset.landingState === 'still'
          && scene.dataset.landingParticles === '0' && scene.dataset.landingLoop === 'stopped';
      }, null, { timeout: 3000 });
      state = await sceneState(page);
      assert.equal(state.quality, 'Low');
      assert.equal(state.lights, 'off');
      assert.equal(state.moving, 'off');
      assert.equal((await canvasAlpha(page)).count, 0);
      await page.evaluate(() => document.querySelector('[data-preference=lowFx]').click());
      await page.waitForFunction(() => {
        const scene = document.querySelector('.orbital-scene');
        return document.documentElement.dataset.lowFx === 'off' && scene.dataset.landingState === 'active'
          && scene.dataset.landingLoop === 'running';
      }, null, { timeout: 3000 });
      state = await sceneState(page);
      assert(['Medium', 'High'].includes(state.tier));
      assert.equal(state.particles, COUNTS[state.tier]);
      pass('Reduce-motion and Low-graphics preferences take effect immediately and restore cleanly');

      await setTier(page, 'High');
      await page.waitForFunction(() => {
        const scene = document.querySelector('.orbital-scene');
        return scene.dataset.landingTier === 'High' && scene.dataset.landingLoop === 'running'
          && scene.dataset.landingParticles === '110' && scene.dataset.landingLights === 'on';
      });
      await releasePointer(page);
      await waitTransform(page, 0, 0, 0.05);

      // Visibility gating.
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await page.waitForFunction(() => document.querySelector('.orbital-scene').dataset.landingState === 'hidden', null, { timeout: 3000 });
      state = await sceneState(page);
      assert.equal(state.particles, 0);
      assert.equal(state.lights, 'off');
      assert.equal(state.parallax, 'off');
      assert.equal(state.loop, 'stopped');
      assert.equal(state.pageHidden, true);
      assert.equal((await canvasAlpha(page)).count, 0);
      await page.evaluate(() => {
        delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await page.waitForFunction(() => {
        const scene = document.querySelector('.orbital-scene');
        return scene.dataset.landingState === 'active' && scene.dataset.landingLoop === 'running'
          && scene.dataset.landingParticles === '110' && scene.dataset.landingLights === 'on';
      }, null, { timeout: 3000 });
      await sleep(160);
      state = await sceneState(page);
      assert.equal(state.pageHidden, false);
      assert.equal(state.parallax, 'on');
      assert((await canvasAlpha(page)).count > 0);
      pass('visibilitychange clears the canvas, stops the loop and resumes cleanly');

      // Screen transitions and repeated entry.
      for (let i = 0; i < 3; i++) {
        await page.evaluate(() => showScreen('screen-how'));
        await page.waitForFunction(() => {
          const scene = document.querySelector('.orbital-scene');
          return scene.dataset.landingState === 'inactive' && scene.dataset.landingLoop === 'stopped';
        }, null, { timeout: 3000 });
        if (i === 0) {
          state = await sceneState(page);
          assert.equal(state.particles, 0);
          assert.equal(state.lights, 'off');
          assert.equal(state.parallax, 'off');
          assert.equal((await canvasAlpha(page)).count, 0);
        }
        await sleep(260);
        await page.evaluate(() => showScreen('screen-landing'));
        await page.waitForFunction(() => {
          const scene = document.querySelector('.orbital-scene');
          return scene.dataset.landingState === 'active' && scene.dataset.landingLoop === 'running'
            && scene.dataset.landingParticles === '110' && scene.dataset.landingLights === 'on';
        }, null, { timeout: 3000 });
        await sleep(160);
        state = await sceneState(page);
        assert.equal(state.art, 'ready');
        assert.equal(state.canvasState, 'ok');
        assert((await canvasAlpha(page)).count > 0);
        const nodes = await page.evaluate(() => ({
          landing: document.querySelectorAll('.landing-particles').length,
          dust: document.querySelectorAll('.orbital-dust').length,
        }));
        assert.deepEqual(nodes, { landing: 1, dust: 0 });
      }
      assert.deepEqual(errors, []);
      pass('screen transitions release the loop; repeated entry restores one live canvas with no errors');
      await context.close();
    }

    // ------------------------------------------------------------ image load failure
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.route('**/art/landing-station.webp', (route) => route.abort());
      await waitBooted(page);
      await page.waitForFunction(() => document.querySelector('.orbital-scene')?.dataset.landingArt === 'fallback', null, { timeout: 10000 });
      await setTier(page, 'High');
      await page.waitForFunction(() => {
        const scene = document.querySelector('.orbital-scene');
        return scene.dataset.landingTier === 'High' && scene.dataset.landingLoop === 'running';
      });
      await sleep(140);
      const state = await sceneState(page);
      assert.equal(state.art, 'fallback');
      assert.equal(state.canvasState, 'ok');
      assert.equal(state.img.display, 'none');
      assert.equal(state.particles, 110);
      assert.equal(state.lights, 'off', 'anchored lights wait for the real artwork');
      assert.equal(state.loop, 'running', 'particles still run over the CSS fallback');
      assert.equal(state.state, 'active');
      assert(!/orbit\.webp/.test(state.sceneBackground));
      assert(state.sceneBackground !== 'none');
      assert((await canvasAlpha(page)).count > 0);
      assert.deepEqual(errors, []);
      pass('image load failure hides the img, keeps the CSS fallback and particles, and skips anchored lights');
      await context.close();
    }

    // ------------------------------------------------------------ canvas init failure
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      await context.addInitScript(() => {
        HTMLCanvasElement.prototype.getContext = function getContext() { return null; };
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await waitBooted(page);
      await page.waitForFunction(() => {
        const scene = document.querySelector('.orbital-scene');
        return scene?.dataset.landingArt === 'ready' && scene.dataset.landingCanvas === 'unavailable';
      }, null, { timeout: 15000 });
      let state = await sceneState(page);
      assert.equal(state.art, 'ready');
      assert.equal(state.canvasState, 'unavailable');
      assert.equal(state.particles, 0);
      assert.equal(state.lights, 'off');
      assert.equal(state.ships, 'off');
      assert.equal(state.loop, 'stopped');
      assert.equal(state.state, 'active');
      assert.equal(state.canvas.hidden, true);
      assert.equal(state.canvas.display, 'none');

      await setTier(page, 'Ultra');
      await page.waitForFunction(() => document.querySelector('.orbital-scene').dataset.landingTier === 'Ultra');
      state = await sceneState(page);
      assert.equal(state.canvasState, 'unavailable');
      assert.equal(state.particles, 0);
      assert.equal(state.loop, 'stopped');

      await page.mouse.move(1, 1, { steps: 8 });
      await waitTransform(page, ((1 / 1280) * 2 - 1) * 6, ((1 / 720) * 2 - 1) * 4, 0.3);
      state = await sceneState(page);
      assert(state.tx < -5.5 && state.tx >= -6.05, 'parallax still shifts the base layer without a canvas');
      assert(state.ty < -3.5 && state.ty >= -4.05);
      assert.deepEqual(errors, []);
      pass('canvas getContext failure hides the canvas, keeps parallax alive and never throws');
      await context.close();
    }

    // ------------------------------------------------------------ DPR caps
    {
      const context = await browser.newContext({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 3 });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await waitReady(page);
      for (const [tier, cap] of [['Medium', 1.25], ['High', 1.5], ['Ultra', 2]]) {
        await setTier(page, tier);
        await page.waitForFunction((value) => {
          const scene = document.querySelector('.orbital-scene');
          return scene.dataset.landingTier === value && scene.dataset.landingLoop === 'running';
        }, tier);
        const state = await sceneState(page);
        assert.equal(state.dpr, cap, `${tier} DPR cap`);
        assert.equal(state.canvas.width, Math.round(800 * cap));
        assert.equal(state.canvas.height, Math.round(600 * cap));
      }
      assert.deepEqual(errors, []);
      pass('canvas backing store respects Medium 1.25 / High 1.5 / Ultra 2 DPR caps on a 3x display');
      await context.close();
    }

    // ------------------------------------------------------------ responsive framing & resize
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await waitReady(page);
      await setTier(page, 'High');
      await page.waitForFunction(() => {
        const scene = document.querySelector('.orbital-scene');
        return scene.dataset.landingTier === 'High' && scene.dataset.landingLoop === 'running';
      });
      const cases = [
        [2560, 1440, '50% 50%', false],
        [1920, 1080, '50% 50%', false],
        [1440, 900, '66% 50%', false],
        [1366, 768, '50% 50%', false],
        [1280, 720, '50% 50%', false],
        [1024, 768, '94% 50%', false],
        [390, 844, '92% 50%', true],
        [360, 800, '92% 50%', true],
        [844, 390, '50% 18%', false],
        [768, 1024, '92% 50%', true],
        [2560, 1080, '50% 18%', false],
        [3440, 1440, '50% 18%', false],
      ];
      for (const [width, height, objectPosition, portrait] of cases) {
        await page.setViewportSize({ width, height });
        await sleep(60);
        // Crossing a breakpoint restarts the app's existing screen entrance animation;
        // wait for it to finish before measuring layout.
        await page.waitForFunction(() => {
          const landing = document.getElementById('screen-landing');
          return landing.getAnimations().every((animation) => animation.playState !== 'running');
        }, null, { timeout: 3000 });
        await sleep(140);
        const state = await sceneState(page);
        assert.equal(state.img.objectPosition, objectPosition, `${width}x${height} object-position`);
        assert.equal(state.img.objectFit, 'cover');
        assert(Math.abs(state.sceneRect.left) <= 0.05, `${width}x${height} scene left ${state.sceneRect.left}`);
        assert(Math.abs(state.sceneRect.top) <= 0.05, `${width}x${height} scene top ${state.sceneRect.top}`);
        assert(Math.abs(state.sceneRect.width - width) <= 0.5, `${width}x${height} scene width`);
        if (portrait) {
          assert(Math.abs(state.sceneRect.height - height * 0.54) <= 1, `${width}x${height} portrait scene height ${state.sceneRect.height}`);
        } else {
          assert(Math.abs(state.sceneRect.height - height) <= 0.5, `${width}x${height} scene height`);
        }
        assert.equal(state.doc.sw, width, `${width}x${height} horizontal overflow`);
        assert.equal(state.doc.sh, height, `${width}x${height} vertical overflow`);
        assert.equal(state.innerScroll, false, `${width}x${height} menu should fit`);
        assert(state.mainRect.bottom <= height + 0.5 && state.mainRect.top >= -0.5, `${width}x${height} menu inside viewport`);
        assert.equal(state.particles, 110);
        assert.equal(state.lights, 'on');
        assert.equal(state.loop, 'running');
        assert(state.dpr <= DPR_CAPS[state.tier] + 1e-9);
        assert.equal(state.canvas.width, Math.round(state.sceneRect.width * state.dpr));
        assert.equal(state.canvas.height, Math.round(state.sceneRect.height * state.dpr));
        await sleep(80);
        assert((await canvasAlpha(page)).count > 0, `${width}x${height} canvas redraws after resize`);
      }
      assert.deepEqual(errors, []);
      pass('responsive framing, cover crop, portrait stacking, menu fit and canvas redraw pass at all required viewports');
      await context.close();
    }

    // ------------------------------------------------------------ mobile ambient motion
    {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
        deviceScaleFactor: 3, reducedMotion: 'no-preference',
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await waitReady(page);
      const state = await sceneState(page);
      assert.equal(state.quality, 'Medium', 'coarse-pointer Auto maps to Medium');
      assert.equal(state.tier, 'Medium');
      assert.equal(state.particles, 48);
      assert.equal(state.dpr, 1.25);
      assert.equal(state.lights, 'on');
      assert.equal(state.parallax, 'on');
      assert.equal(state.loop, 'running');
      assert.equal(state.moving, 'on');
      assert.equal(state.img.objectPosition, '92% 50%');
      assert(Math.abs(state.sceneRect.height - 844 * 0.54) <= 1);
      assert.equal(state.canvas.width, Math.round(390 * 1.25));
      assert.equal(state.canvas.height, Math.round(state.sceneRect.height * 1.25));
      assert.equal(state.doc.sw, 390);
      assert.equal(state.doc.sh, 844);
      assert.equal(state.innerScroll, false);
      assert(state.mainRect.bottom <= 844.5);
      const frameHash = () => page.evaluate(() => {
        const canvas = document.querySelector('.landing-particles');
        const ctx = canvas.getContext('2d');
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let hash = 0;
        for (let i = 0; i < data.length; i += 4 * 97) {
          hash = (Math.imul(hash, 31) + data[i] + data[i + 1] * 3 + data[i + 2] * 7 + data[i + 3] * 11) >>> 0;
        }
        return hash;
      });
      const first = await frameHash();
      await sleep(700);
      const second = await frameHash();
      assert.notEqual(first, second, 'ambient canvas should animate without mouse or gyro input');
      assert((await canvasAlpha(page)).count > 0);
      assert.deepEqual(errors, []);
      pass('mobile Auto resolves to Medium, renders 48 ambient particles and animates without pointer input');
      await context.close();
    }
  } finally {
    await browser.close();
  }
  console.log(`ALL ${checks} LANDING CHECKS PASSED`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
