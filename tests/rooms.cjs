const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { MAPS, ROOMS, TASKS } = require('../server/utils/Constants');

const URL = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000';
const sheetDir = process.env.ROOMS_SHEET_DIR || '';

async function openRoom(page, id, spec, room, tasks) {
  await page.evaluate(
    ({ room, id, spec, tasks }) => {
      RoomExplorer.reset();
      const people = [{ id: 'pilot', name: 'Nova', look: '5243', isAlive: true, currentRoom: room }];
      Object.assign(G, {
        playerId: 'pilot',
        roomId: 'RMSTST',
        role: 'human',
        phase: 'gameplay',
        isAlive: true,
        currentRoom: room,
        players: people,
        roomPlayers: { [room]: people },
        tasks,
        completedTasks: [],
        map: { id, ...spec, vents: [] },
        visibleBodies: [],
        doors: {},
        isMoving: false,
        activeSabotage: null,
      });
      showScreen('screen-game');
      renderStationMap();
      updateHUD();
      renderActionBar();
      updateTaskPanel();
      RoomExplorer.open();
    },
    { room, id, spec, tasks },
  );
  await page.waitForSelector('.rigid-insert');
  await page.waitForTimeout(120);
}

async function stitchGrid(browser, tiles, outPath, tileW, tileH, grayscale = false) {
  const cols = 3;
  const rows = Math.ceil(tiles.length / cols);
  const page = await browser.newPage({ viewport: { width: cols * tileW, height: rows * tileH } });
  const imgs = tiles.map((buf) => 'data:image/png;base64,' + buf.toString('base64'));
  await page.setContent(
    `<!doctype html><body style="margin:0;background:#050912;overflow:hidden"><div style="display:grid;grid-template-columns:repeat(${cols},${tileW}px);grid-auto-rows:${tileH}px;${grayscale ? 'filter:grayscale(1)' : ''}">${imgs
      .map(
        (src) =>
          `<div style="position:relative;overflow:hidden;border:2px solid #26384d;box-sizing:border-box"><img src="${src}" style="width:100%;height:100%;object-fit:contain;background:#060c18;display:block"></div>`,
      )
      .join('')}</div></body>`,
  );
  await page.waitForTimeout(100);
  await page.screenshot({ path: outPath, fullPage: true });
  await page.close();
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const consoleErrors = [];
  try {
    // 1. Programmatic verification across all 12 rooms on desktop & mobile.
    for (const vp of [
      { width: 1440, height: 900, label: 'desktop' },
      { width: 390, height: 844, label: 'mobile' },
    ]) {
      const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height }, reducedMotion: 'reduce' });
      page.on('pageerror', (e) => errors.push(`${vp.label}: ${e.message}`));
      page.on('console', (m) => {
        if (m.type() === 'error') consoleErrors.push(`${vp.label}: ${m.text()}`);
      });
      await page.goto(URL, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => socket.connected && !loading.visible && window.StationInserts);

      for (const [id, spec] of Object.entries(MAPS)) {
        const ring = id === 'outpost_ring';
        for (const room of ROOMS) {
          await openRoom(
            page,
            id,
            spec,
            room,
            TASKS.filter((t) => t.room === room),
          );

          const report = await page.evaluate(
            ({ room, ring }) => {
              const scene = RoomPaths.layout(room, ring ? 'outpost_ring' : 'station_core');
              const missing = [];
              const cargoSet = new Set();
              for (let i = 0; i < scene.equipment.length; i++) {
                const eq = scene.equipment[i];
                const raw = window.StationInserts(eq.kind, ring, i, room);
                if (!raw || !raw.trim()) missing.push(`${eq.kind}#${i}`);
                if (eq.kind === 'cargo') cargoSet.add(raw);
              }
              const nodes = [...document.querySelectorAll('.rigid-insert')];
              const bad = [];
              const ratios = [];
              for (const node of nodes) {
                if (node.querySelector('circle,ellipse,text')) bad.push('smooth-element');
                if (/\brx\s*=/.test(node.innerHTML)) bad.push('rx-attr');
                for (const pEl of node.querySelectorAll('path')) {
                  const d = pEl.getAttribute('d') || '';
                  if (/[QTCSqtcs]/.test(d)) bad.push('curve-cmd:' + d.slice(0, 24));
                }
                const m = node.getScreenCTM();
                if (m) ratios.push(Math.hypot(m.a, m.b) / Math.hypot(m.c, m.d));
              }
              return {
                eqCount: scene.equipment.length,
                insertCount: nodes.length,
                missing,
                bad,
                ratios,
                cargoDistinct: cargoSet.size,
                hasCoreAnimNodes: Boolean(
                  room === 'Reactor' && document.querySelector('.core-spin') && document.querySelector('.core-pulse'),
                ),
                hasSpecimenAnimNode: Boolean(room === 'Lab' && document.querySelector('.culture-float')),
                hasRadarAnimNode: Boolean(room === 'Communications' && document.querySelector('.radar-arm')),
              };
            },
            { room, ring },
          );

          assert.equal(report.missing.length, 0, `${vp.label} ${id}/${room}: missing StationInserts for ${report.missing.join(',')}`);
          assert.equal(report.insertCount, report.eqCount, `${vp.label} ${id}/${room}: insert count mismatch`);
          assert.equal(report.bad.length, 0, `${vp.label} ${id}/${room}: smooth fallback detected: ${report.bad.join(',')}`);
          assert.ok(
            report.ratios.length === report.eqCount && report.ratios.every((r) => Math.abs(r - 1) <= 0.02),
            `${vp.label} ${id}/${room}: non-uniform scale ${report.ratios.join(',')}`,
          );
          if (room === 'Storage') {
            assert.ok(report.cargoDistinct >= 3, `${vp.label} ${id}/Storage: expected >=3 distinct cargo bays, got ${report.cargoDistinct}`);
          }
          if (room === 'Reactor') assert.ok(report.hasCoreAnimNodes, `${vp.label} ${id}/Reactor: missing .core-spin / .core-pulse`);
          if (room === 'Lab') assert.ok(report.hasSpecimenAnimNode, `${vp.label} ${id}/Lab: missing .culture-float`);
          if (room === 'Communications') assert.ok(report.hasRadarAnimNode, `${vp.label} ${id}/Communications: missing .radar-arm`);
        }
      }
      console.log(`PASS ${vp.label} (${vp.width}x${vp.height}): 12 rooms, pure integer StationInserts, uniform scale, varied cargo`);
      await page.close();
    }

    // 2. Verify Reactor core stepped animation runs when active and stops under Low quality / reduced motion.
    for (const cfg of [
      { label: 'motion-on-high', reducedMotion: 'no-preference', quality: 'High', moving: 'on', expectActive: true },
      { label: 'motion-on-low', reducedMotion: 'no-preference', quality: 'Low', moving: 'on', expectActive: false },
      { label: 'reduced-motion', reducedMotion: 'reduce', quality: 'High', moving: 'on', expectActive: false },
    ]) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: cfg.reducedMotion });
      await page.goto(URL, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => socket.connected && !loading.visible && window.StationInserts);
      await openRoom(
        page,
        'station_core',
        MAPS.station_core,
        'Reactor',
        TASKS.filter((t) => t.room === 'Reactor'),
      );
      await page.evaluate(
        ({ quality, moving }) => {
          document.documentElement.dataset.quality = quality;
          document.documentElement.dataset.moving = moving;
        },
        { quality: cfg.quality, moving: cfg.moving },
      );
      await page.waitForTimeout(80);
      const anim = await page.evaluate(() => {
        const spin = getComputedStyle(document.querySelector('.core-spin'));
        const pulse = getComputedStyle(document.querySelector('.core-pulse'));
        return {
          spinName: spin.animationName,
          spinState: spin.animationPlayState,
          pulseName: pulse.animationName,
          pulseState: pulse.animationPlayState,
        };
      });
      if (cfg.expectActive) {
        assert.notEqual(anim.spinName, 'none', `${cfg.label}: .core-spin must animate`);
        assert.notEqual(anim.pulseName, 'none', `${cfg.label}: .core-pulse must animate`);
        assert.equal(anim.spinState, 'running', `${cfg.label}: .core-spin must run`);
        assert.equal(anim.pulseState, 'running', `${cfg.label}: .core-pulse must run`);
      } else {
        assert.equal(anim.spinName, 'none', `${cfg.label}: .core-spin must be disabled`);
        assert.equal(anim.pulseName, 'none', `${cfg.label}: .core-pulse must be disabled`);
      }
      console.log(`PASS reactor core animation state (${cfg.label}): ${JSON.stringify(anim)}`);
      await page.close();
    }

    // 3. Optional blind-recognition contact sheets (desktop, mobile, grayscale) + normal labeled overview.
    if (sheetDir) {
      fs.mkdirSync(sheetDir, { recursive: true });
      // Blind capture: suppress Canvas fillText (floor department labels) + hide all UI/code labels.
      const blindPage = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
      await blindPage.addInitScript(() => {
        CanvasRenderingContext2D.prototype.fillText = () => {};
      });
      await blindPage.goto(URL, { waitUntil: 'domcontentloaded' });
      await blindPage.waitForFunction(() => socket.connected && !loading.visible && window.StationInserts);
      await blindPage.addStyleTag({
        content: `
          .map-key, .room-heading, .machine-head b, .gate-sign, .flight-tip, .field-use, .interior-name, #flight-controls, .action-bar, .hud-top { display: none !important; visibility: hidden !important; }
        `,
      });
      for (const [id, spec] of Object.entries(MAPS)) {
        const deskTiles = [];
        const mobTiles = [];
        for (const room of ROOMS) {
          await blindPage.setViewportSize({ width: 1440, height: 900 });
          await openRoom(blindPage, id, spec, room, TASKS.filter((t) => t.room === room));
          await blindPage.evaluate(() => {
            const w = document.querySelector('.interior-world');
            if (w) w.style.setProperty('transform', 'translate3d(24px,102px,0) scale(1)', 'important');
          });
          await blindPage.waitForTimeout(80);
          deskTiles.push(await blindPage.screenshot());

          await blindPage.setViewportSize({ width: 390, height: 844 });
          await openRoom(blindPage, id, spec, room, TASKS.filter((t) => t.room === room));
          await blindPage.waitForTimeout(100);
          mobTiles.push(await blindPage.screenshot());
        }
        await stitchGrid(browser, deskTiles, path.join(sheetDir, `blind-${id}-desktop.png`), 640, 400, false);
        await stitchGrid(browser, deskTiles, path.join(sheetDir, `blind-${id}-grayscale.png`), 640, 400, true);
        await stitchGrid(browser, mobTiles, path.join(sheetDir, `blind-${id}-mobile.png`), 260, 562, false);
      }
      await blindPage.close();

      // Normal labeled frames (real Pilot framing) for visual alignment sanity check.
      const normalPage = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
      await normalPage.goto(URL, { waitUntil: 'domcontentloaded' });
      await normalPage.waitForFunction(() => socket.connected && !loading.visible && window.StationInserts);
      const normalCore = [];
      const normalRing = [];
      for (const room of ROOMS) {
        await openRoom(normalPage, 'station_core', MAPS.station_core, room, TASKS.filter((t) => t.room === room));
        normalCore.push(await normalPage.screenshot());
        await openRoom(normalPage, 'outpost_ring', MAPS.outpost_ring, room, TASKS.filter((t) => t.room === room));
        normalRing.push(await normalPage.screenshot());
      }
      await stitchGrid(browser, normalCore, path.join(sheetDir, 'normal-station_core-desktop.png'), 640, 400, false);
      await stitchGrid(browser, normalRing, path.join(sheetDir, 'normal-outpost_ring-desktop.png'), 640, 400, false);
      await normalPage.close();
      console.log(`PASS contact sheets written to ${sheetDir}`);
    }

    assert.deepEqual(errors, [], `page errors: ${errors.join('; ')}`);
    assert.deepEqual(consoleErrors, [], `console errors: ${consoleErrors.join('; ')}`);
    console.log('PASS rooms suite (0 pageerror, 0 console.error)');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
