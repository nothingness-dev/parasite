const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { MAPS, TASKS } = require('../server/utils/Constants');

const URL = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000';

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const consoleErrors = [];
  try {
    const setupPage = async (initScript, opts = {}) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        reducedMotion: 'no-preference',
        ...opts,
      });
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') consoleErrors.push(m.text());
      });
      if (initScript) await page.addInitScript(initScript);
      await page.goto(URL, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => socket.connected && !loading.visible);
      return page;
    };

    const mountRoom = (page, mapId, room) =>
      page.evaluate(
        ({ mapId, spec, room, tasks }) => {
          const crew = [{ id: 'c0', name: 'Nova', currentRoom: room, isAlive: true }];
          Object.assign(G, {
            playerId: 'c0',
            roomId: 'CAMTST',
            role: 'human',
            phase: 'gameplay',
            isAlive: true,
            currentRoom: room,
            players: crew,
            roomPlayers: { [room]: crew },
            tasks,
            map: { ...spec, id: mapId, vents: [] },
            visibleBodies: [],
            doors: {},
            isMoving: false,
          });
          showScreen('screen-game');
          renderStationMap();
          updateHUD();
          renderActionBar();
          updateTaskPanel();
          RoomExplorer.open();
        },
        { mapId, spec: MAPS[mapId], room, tasks: TASKS },
      );

    // 1. Corrupted localStorage values clamp/normalize safely.
    for (const [stored, expected] of [
      ['999', '135'],
      ['10', '84'],
      ['abc', '100'],
    ]) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      page.on('pageerror', (e) => errors.push(e.message));
      await page.addInitScript((z) => {
        localStorage.setItem('flight.lens', 'manual');
        localStorage.setItem('flight.zoom', z);
      }, stored);
      await page.goto(URL, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => socket.connected && !loading.visible);
      const state = await page.evaluate(() => ({
        lens: document.querySelector('#lens-mode').value,
        slider: document.querySelector('#manual-zoom').value,
        out: document.querySelector('#zoom-value').textContent,
      }));
      assert.deepEqual(state, { lens: 'manual', slider: expected, out: expected + '%' });
      await page.close();
    }
    console.log('PASS corrupted stored zoom clamps and normalizes safely');

    // 2. Lens <-> slider sync, persistence across reload, and zero synthetic window resize events.
    const page = await setupPage();
    await mountRoom(page, 'station_core', 'Lab');
    await page.waitForTimeout(150);
    const sync = await page.evaluate(() => {
      let globalResizes = 0;
      window.addEventListener('resize', () => globalResizes++);
      const lens = document.querySelector('#lens-mode');
      const zoom = document.querySelector('#manual-zoom');
      const out = document.querySelector('#zoom-value');
      const world = document.querySelector('.interior-world');
      const snap = (label) => {
        const m = new DOMMatrix(getComputedStyle(world).transform);
        return {
          label,
          lens: lens.value,
          slider: zoom.value,
          out: out.textContent,
          scale: +m.a.toFixed(4),
          scaleY: +m.d.toFixed(4),
          resizes: globalResizes,
        };
      };
      const rows = [];
      for (const v of ['1', '0.84', '1.15']) {
        lens.value = v;
        lens.dispatchEvent(new Event('change'));
        rows.push(snap('lens=' + v));
      }
      zoom.value = '125';
      zoom.dispatchEvent(new Event('input'));
      rows.push(snap('slider=125'));
      lens.value = '0.84';
      lens.dispatchEvent(new Event('change'));
      rows.push(snap('lens=0.84-after-125'));
      lens.value = 'manual';
      lens.dispatchEvent(new Event('change'));
      rows.push(snap('lens=manual-restored'));
      document.querySelector('#reset-camera').click();
      rows.push(snap('reset'));
      return rows;
    });
    assert.equal(sync[0].slider, '100');
    assert.equal(sync[0].out, '100%');
    assert.equal(sync[1].slider, '84');
    assert.equal(sync[1].out, '84%');
    assert.equal(sync[2].slider, '115');
    assert.equal(sync[2].out, '115%');
    assert.equal(sync[3].lens, 'manual');
    assert.equal(sync[3].slider, '125');
    assert.equal(sync[3].out, '125%');
    assert.equal(sync[4].lens, '0.84');
    assert.equal(sync[4].slider, '84');
    assert.equal(sync[4].out, '84%');
    assert.equal(sync[5].lens, 'manual');
    assert.equal(sync[5].slider, '125');
    assert.equal(sync[5].out, '125%');
    assert.ok(sync[1].scale < sync[0].scale && sync[0].scale < sync[2].scale && sync[2].scale < sync[3].scale);
    for (const row of sync) {
      assert.equal(row.resizes, 0, `${row.label} must not emit synthetic window resize`);
      assert.equal(row.scale, row.scaleY, `${row.label} must preserve uniform aspect ratio`);
    }
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => socket.connected && !loading.visible);
    assert.deepEqual(
      await page.evaluate(() => ({
        lens: document.querySelector('#lens-mode').value,
        slider: document.querySelector('#manual-zoom').value,
        out: document.querySelector('#zoom-value').textContent,
      })),
      { lens: 'manual', slider: '125', out: '125%' },
    );
    console.log('PASS lens/slider sync, persistence, uniform scale and zero synthetic resize');

    // 3. Live controls modal updates camera without moving player or losing focus.
    await mountRoom(page, 'station_core', 'Lab');
    await page.evaluate(() => {
      document.getElementById('flight-help').showModal();
    });
    const beforeModalPos = await page.evaluate(() => RoomExplorer.positionOf(G.playerId));
    await page.locator('#lens-mode').focus();
    await page.selectOption('#lens-mode', '0.84');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'lens-mode');
    const wideScale = await page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.interior-world')).transform).a);
    await page.locator('#manual-zoom').focus();
    await page.evaluate(() => {
      const z = document.getElementById('manual-zoom');
      z.value = '135';
      z.dispatchEvent(new Event('input'));
    });
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'manual-zoom');
    const maxScale = await page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.interior-world')).transform).a);
    assert.ok(maxScale > wideScale);
    assert.deepEqual(await page.evaluate(() => RoomExplorer.positionOf(G.playerId)), beforeModalPos);
    await page.evaluate(() => document.getElementById('flight-help').close());
    console.log('PASS live Flight controls zoom updates camera behind modal without moving crew');

    // 4. Evidence, Tasks and Chat overlays keep exact camera matrix when zoomed (1440x900 & 390x844).
    for (const vp of [
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(vp);
      for (const mode of ['1.15', '135']) {
        await page.evaluate((mode) => {
          if (mode === '135') {
            const z = document.getElementById('manual-zoom');
            z.value = '135';
            z.dispatchEvent(new Event('input'));
          } else {
            const l = document.getElementById('lens-mode');
            l.value = mode;
            l.dispatchEvent(new Event('change'));
          }
        }, mode);
        await page.waitForTimeout(120);
        const snap = () =>
          page.evaluate(() => {
            const w = document.querySelector('.interior-world');
            const m = new DOMMatrix(getComputedStyle(w).transform);
            const r = document.getElementById('room-interior').getBoundingClientRect();
            return [m.a, m.b, m.c, m.d, m.e, m.f, r.width, r.height];
          });
        const base = await snap();
        for (const [label, openFn, closeFn] of [
          ['evidence', () => toggleEvidence(), () => closeEvidence(true, true)],
          ['tasks', () => toggleMissionPanel('tasks'), () => closeGamePanel()],
          ['chat', () => toggleChat(), () => setChatOpen(false, false)],
        ]) {
          await page.evaluate(openFn);
          await page.waitForTimeout(80);
          const opened = await snap();
          const maxDelta = Math.max(...opened.map((v, i) => Math.abs(v - base[i])));
          assert.ok(maxDelta <= 1, `${label} ${vp.width}x${vp.height} mode=${mode} delta=${maxDelta}`);
          await page.evaluate(closeFn);
          await page.waitForTimeout(80);
          const closed = await snap();
          const closeDelta = Math.max(...closed.map((v, i) => Math.abs(v - base[i])));
          assert.ok(closeDelta <= 1, `${label} close ${vp.width}x${vp.height} mode=${mode} delta=${closeDelta}`);
        }
      }
    }
    console.log('PASS Evidence, Tasks and Chat keep camera matrix locked while zoomed (desktop & mobile)');

    // 5. Window resize continuity: idle off-center + mid-walk smooth tracking (zero snap).
    await page.setViewportSize({ width: 1440, height: 900 });
    await mountRoom(page, 'station_core', 'Lab');
    await page.evaluate(() => {
      const l = document.getElementById('lens-mode');
      l.value = '1.15';
      l.dispatchEvent(new Event('change'));
    });
    await page.waitForTimeout(100);
    // Idle off-center resize check (player paused at x=560, y=320): camera center must stay pinned.
    await page.evaluate(() => {
      const now = performance.timeOrigin + performance.now();
      G.roomPlayers.Lab[0].interior = {
        room: 'Lab',
        path: [{ x: 560, y: 320 }],
        to: { x: 560, y: 320 },
        startedAt: now,
        sentAt: now,
        duration: 0,
        steering: true,
      };
      RoomExplorer.render();
      document.getElementById('reset-camera').click();
    });
    const getWorldCenter = () =>
      page.evaluate(() => {
        const w = document.querySelector('.interior-world');
        const m = new DOMMatrix(getComputedStyle(w).transform);
        const r = document.getElementById('room-interior').getBoundingClientRect();
        const self = RoomExplorer.positionOf(G.playerId);
        return {
          a: m.a,
          d: m.d,
          wx: (r.width / 2 - m.e) / m.a,
          wy: (r.height / 2 - m.f) / m.d,
          px: self.x,
          py: self.y,
          rw: r.width,
          rh: r.height,
        };
      });
    const idleDeltas = [];
    let prevIdle = await getWorldCenter();
    for (const [width, height] of [
      [1280, 720],
      [1024, 768],
      [390, 844],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(40);
      const cur = await getWorldCenter();
      assert.equal(cur.a, cur.d, `aspect ratio stretched at ${width}x${height}`);
      assert.equal(cur.rw, width);
      assert.equal(cur.rh, height);
      const d = Math.hypot(cur.wx - prevIdle.wx, cur.wy - prevIdle.wy);
      idleDeltas.push({ vp: `${width}x${height}`, dWorld: +d.toFixed(2) });
      assert.ok(d <= 1, `idle camera jumped ${d.toFixed(2)} units on resize to ${width}x${height}`);
      prevIdle = cur;
    }
    console.log('PASS idle off-center resize pinned:', JSON.stringify(idleDeltas));

    // Mid-walk resize check: compare camera delta relative to actual player travel during resize.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => {
      const now = performance.timeOrigin + performance.now();
      G.roomPlayers.Lab[0].interior = {
        room: 'Lab',
        path: [
          { x: 200, y: 200 },
          { x: 1180, y: 580 },
        ],
        to: { x: 1180, y: 580 },
        startedAt: now - 300,
        sentAt: now,
        duration: 2500,
        steering: true,
      };
      RoomExplorer.render();
    });
    await page.waitForTimeout(140);
    const deltas = [];
    let prev = await getWorldCenter();
    for (const [width, height] of [
      [1280, 720],
      [1024, 768],
      [390, 844],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(30);
      const cur = await getWorldCenter();
      assert.equal(cur.a, cur.d, `aspect ratio stretched at ${width}x${height}`);
      assert.equal(cur.rw, width);
      assert.equal(cur.rh, height);
      const dCam = Math.hypot(cur.wx - prev.wx, cur.wy - prev.wy);
      const dPlayer = Math.hypot(cur.px - prev.px, cur.py - prev.py);
      const excess = dCam - dPlayer;
      deltas.push({ vp: `${width}x${height}`, dCam: +dCam.toFixed(2), dPlayer: +dPlayer.toFixed(2), excess: +excess.toFixed(2) });
      // Camera must not jump ahead of actual player movement by more than look-ahead/smooth tolerance.
      assert.ok(excess < 24, `camera snapped ${excess.toFixed(2)} units beyond player travel on resize to ${width}x${height}`);
      const actor = await page.locator('#room-interior .is-self .flight-suit').boundingBox();
      assert.ok(
        actor.x >= -1 && actor.y >= -1 && actor.x + actor.width <= width + 1 && actor.y + actor.height <= height + 1,
        `player clipped at ${width}x${height}: ${JSON.stringify(actor)}`,
      );
      prev = cur;
    }
    console.log('PASS smooth mid-walk window resize continuity:', JSON.stringify(deltas));

    // 6. Room-edge clamping across both maps, corners, and extreme aspect ratios (zero void outside habitat).
    for (const mapId of ['station_core', 'outpost_ring']) {
      for (const [width, height] of [
        [320, 568],
        [390, 844],
        [640, 360],
        [1920, 1080],
        [3440, 1440],
        [5120, 1440],
      ]) {
        await page.setViewportSize({ width, height });
        await mountRoom(page, mapId, 'Lab');
        await page.evaluate(() => {
          const l = document.getElementById('lens-mode');
          l.value = '1';
          l.dispatchEvent(new Event('change'));
          document.getElementById('reset-camera').click();
        });
        await page.waitForTimeout(40);
        const boundsCheck = await page.evaluate(() => {
          const w = document.querySelector('.interior-world');
          const m = new DOMMatrix(getComputedStyle(w).transform);
          const left = (0 - m.e) / m.a;
          const right = (innerWidth - m.e) / m.a;
          const top = (0 - m.f) / m.d;
          const bottom = (innerHeight - m.f) / m.d;
          const suit = document.querySelector('#room-interior .is-self .flight-suit');
          const sar = suit?.getAttribute('preserveAspectRatio');
          return {
            a: m.a,
            d: m.d,
            sar,
            left: Math.round(left),
            top: Math.round(top),
            right: Math.round(right),
            bottom: Math.round(bottom),
            outsideHabitat: left < -192.5 || right > 1584.5 || top < -192.5 || bottom > 888.5,
          };
        });
        assert.equal(boundsCheck.a, boundsCheck.d, `non-uniform scale on ${mapId} ${width}x${height}`);
        assert.equal(boundsCheck.sar, 'xMidYMid meet');
        assert.equal(
          boundsCheck.outsideHabitat,
          false,
          `exposed void outside habitat on ${mapId} ${width}x${height}: ${JSON.stringify(boundsCheck)}`,
        );
      }
    }
    console.log('PASS room-edge clamping and habitat containment across 12 extreme viewports');

    assert.deepEqual(errors, []);
    assert.deepEqual(consoleErrors, []);
    console.log('PASS camera suite (0 pageerror, 0 console.error)');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
