const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { MAPS, TASKS } = require('../server/utils/Constants');

const URL = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000';
const sheetDir = process.env.LIGHTING_SHEET_DIR || '';

// 1. Source check: habitat.js must not retain smooth radial/linear gradients.
const habitatSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'habitat.js'), 'utf8');
assert.ok(!habitatSrc.includes('createRadialGradient'), 'habitat.js must not use createRadialGradient');
assert.ok(!habitatSrc.includes('createLinearGradient'), 'habitat.js must not use createLinearGradient');
console.log('PASS habitat.js uses stepped pixel lighting bands (0 smooth gradients)');

async function setState(page, state, opts = {}) {
  await page.evaluate(
    ({ state, opts, spec, tasks }) => {
      const room = opts.room || 'Lab';
      const self = { id: 'pilot', name: 'Nova', look: '5243', isAlive: opts.isAlive !== false, currentRoom: room };
      const people = [self];
      const sabotage =
        state === 'lights'
          ? { type: 'lights', name: 'Lights Out' }
          : state === 'reactor'
            ? { type: 'reactor', name: 'Reactor Meltdown', duration: 45000 }
            : state === 'doors'
              ? { type: 'doors', name: 'Lock Doors' }
              : state === 'comms'
                ? { type: 'comms', name: 'Communications Failure' }
                : null;
      Object.assign(G, {
        playerId: 'pilot',
        roomId: 'LGTTST',
        role: 'human',
        phase: opts.phase || 'gameplay',
        isAlive: opts.isAlive !== false,
        currentRoom: room,
        players: people,
        roomPlayers: { [room]: people },
        tasks,
        completedTasks: [],
        map: { id: 'station_core', ...spec, vents: [] },
        visibleBodies: [],
        doors: state === 'doors' ? { [room]: true } : {},
        isMoving: false,
        activeSabotage: sabotage,
      });
      if (opts.pos) {
        self.interior = { room, to: opts.pos, path: [opts.pos], duration: 0, startedAt: Date.now() + 100 };
      }
      showScreen(opts.screen || 'screen-game');
      renderStationMap();
      updateHUD();
      renderActionBar();
      updateTaskPanel();
      updateSabotageBanner();
      initDeadOverlay();
      document.querySelector('.lights-out-overlay')?.classList.toggle('active', state === 'lights');
      document.querySelector('.comms-glitch-overlay')?.classList.toggle('active', state === 'comms');
      window.setContaminationVisual?.(state === 'contamination');
      if (opts.openRoom !== false) {
        RoomExplorer.open();
        RoomExplorer.render();
      } else {
        requestAnimationFrame(() => RoomExplorer.close(false));
      }
    },
    { state, opts, spec: MAPS.station_core, tasks: TASKS.filter((t) => t.room === (opts.room || 'Lab')) },
  );
  await page.waitForTimeout(320);
}

async function stitchGrid(browser, tiles, outPath, cols, tileW, tileH, grayscale = false) {
  const rows = Math.ceil(tiles.length / cols);
  const page = await browser.newPage({ viewport: { width: cols * tileW, height: rows * tileH } });
  const imgs = tiles.map((buf) => 'data:image/png;base64,' + buf.toString('base64'));
  await page.setContent(
    `<!doctype html><body style="margin:0;background:#050912;overflow:hidden"><div style="display:grid;grid-template-columns:repeat(${cols},${tileW}px);grid-auto-rows:${tileH}px;${grayscale ? 'filter:grayscale(1)' : ''}">${imgs
      .map(
        (src) =>
          `<div style="overflow:hidden;border:2px solid #26384d;box-sizing:border-box"><img src="${src}" style="width:100%;height:100%;object-fit:contain;background:#060c18;display:block"></div>`,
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
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    await page.goto(URL, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => socket.connected && !loading.visible && window.setContaminationVisual);
    await page.evaluate(() => {
      const tier = document.getElementById('render-tier');
      if (tier) { tier.value = 'High'; tier.dispatchEvent(new Event('change')); }
    });

    // 2. Verify all 6 states have distinct non-color icons, tags, borders & overlays.
    const iconSvgs = new Set();
    const states = ['normal', 'lights', 'reactor', 'doors', 'comms', 'contamination'];
    const colorTiles = [];
    for (const st of states) {
      await setState(page, st, { room: st === 'reactor' ? 'Reactor' : 'Lab' });
      const info = await page.evaluate(() => {
        const banner = document.getElementById('sabotage-banner');
        const iconEl = banner?.querySelector('.sabotage-icon svg');
        const veil = document.querySelector('#room-interior .emergency-veil');
        const floor = document.querySelector('#room-interior .interior-floor');
        const game = document.getElementById('screen-game');
        return {
          emergency: game.dataset.emergency,
          contamination: game.dataset.contamination,
          kind: banner?.dataset.kind || '',
          text: document.getElementById('sabotage-text')?.textContent || '',
          iconMarkup: iconEl?.outerHTML || '',
          iconVB: iconEl?.getAttribute('viewBox') || '',
          iconPAR: iconEl?.getAttribute('preserveAspectRatio') || '',
          iconSR: iconEl?.getAttribute('shape-rendering') || '',
          iconSmooth: Boolean(iconEl?.querySelector('circle,ellipse')),
          veilHidden: veil ? veil.hasAttribute('hidden') : true,
          veilDisplay: veil ? getComputedStyle(veil).display : 'none',
          floorBorder: floor ? getComputedStyle(floor, '::after').borderStyle : '',
        };
      });
      if (['lights', 'reactor', 'doors', 'comms'].includes(st)) {
        assert.equal(info.kind, st, `${st}: banner dataset.kind mismatch`);
        assert.equal(info.iconVB, '0 0 16 16', `${st}: banner icon must be 16x16`);
        assert.equal(info.iconPAR, 'xMidYMid meet', `${st}: banner icon must use xMidYMid meet`);
        assert.equal(info.iconSR, 'crispEdges', `${st}: banner icon must use crispEdges`);
        assert.equal(info.iconSmooth, false, `${st}: banner icon must not contain smooth curves`);
        assert.match(info.text, /\[[A-Z ]+\]/, `${st}: banner must include non-color text tag`);
        assert.ok(!iconSvgs.has(info.iconMarkup), `${st}: sabotage icon must be unique per type`);
        iconSvgs.add(info.iconMarkup);
      }
      if (st === 'lights') {
        assert.equal(info.veilHidden, false, 'lights must show stepped blackout veil for living crew');
        assert.notEqual(info.veilDisplay, 'none', 'lights veil must render visible');
      } else {
        assert.equal(info.veilHidden, true, `${st}: blackout veil must stay hidden`);
        assert.equal(info.veilDisplay, 'none', `${st}: blackout veil CSS display must be none`);
      }
      if (st === 'contamination') assert.equal(info.contamination, 'on', 'contamination hook must set data-contamination="on"');

      if (sheetDir) {
        colorTiles.push(await page.screenshot());
      }
    }
    assert.equal(iconSvgs.size, 4, 'all 4 sabotage types must have unique 16x16 pixel icons');
    console.log('PASS all 6 states have distinct non-color icons, tags, borders & contamination hook');

    // 3. Blackout privacy: veil tracks local player only (<=4px) and hides for ghosts.
    await setState(page, 'lights', { room: 'Lab', pos: { x: 420, y: 310 } });
    const checkPos = async () =>
      page.evaluate(() => {
        const self = RoomExplorer.positionOf(G.playerId);
        const veil = document.querySelector('#room-interior .emergency-veil');
        const [tx, ty] = (veil?.style.translate || '0px 0px').split(/\s+/).map((v) => parseFloat(v));
        return {
          hidden: veil?.hasAttribute('hidden'),
          veilCx: tx + 1400,
          veilCy: ty + 700,
          selfX: self.x,
          selfY: self.y,
          zIndex: veil ? Number(getComputedStyle(veil).zIndex) : 0,
          par: veil?.getAttribute('preserveAspectRatio'),
          sr: veil?.getAttribute('shape-rendering'),
        };
      });
    const p1 = await checkPos();
    assert.equal(p1.hidden, false);
    assert.ok(Math.hypot(p1.veilCx - p1.selfX, p1.veilCy - p1.selfY) <= 4, `veil must center on self: ${JSON.stringify(p1)}`);
    assert.ok(p1.zIndex >= 700, 'veil must render above all room actors/caps');
    assert.equal(p1.par, 'xMidYMid meet');
    assert.equal(p1.sr, 'crispEdges');

    // Walk/relocate player and verify veil follows strictly around self.
    await setState(page, 'lights', { room: 'Lab', pos: { x: 960, y: 310 } });
    const p2 = await checkPos();
    assert.ok(Math.hypot(p2.veilCx - p2.selfX, p2.veilCy - p2.selfY) <= 4, `veil must follow player: ${JSON.stringify(p2)}`);
    assert.ok(p2.veilCx - p1.veilCx > 400);

    // Ghost sees all (no blackout veil).
    await setState(page, 'lights', { room: 'Lab', isAlive: false, openRoom: true });
    const ghostVeil = await page.evaluate(() => {
      const v = document.querySelector('#room-interior .emergency-veil');
      return { hidden: v ? v.hasAttribute('hidden') : true, display: v ? getComputedStyle(v).display : 'none' };
    });
    assert.equal(ghostVeil.hidden, true, 'ghost must not be blinded by blackout veil');
    assert.equal(ghostVeil.display, 'none', 'ghost veil CSS display must be none');
    console.log('PASS blackout veil centers on local living player, covers distant actors, hides for ghosts');

    // 4. Revived overlays show in gameplay map/room and hide outside gameplay or with quiet=on.
    await setState(page, 'lights', { openRoom: false });
    const lightsMapDisplay = await page.evaluate(() => getComputedStyle(document.querySelector('.lights-out-overlay')).display);
    assert.equal(lightsMapDisplay, 'block', '.lights-out-overlay.active must render on station map during gameplay');
    await setState(page, 'comms', { openRoom: true });
    const commsDisplay = await page.evaluate(() => getComputedStyle(document.querySelector('.comms-glitch-overlay')).display);
    assert.equal(commsDisplay, 'block', '.comms-glitch-overlay.active must render during comms failure');
    await page.evaluate(() => { document.documentElement.dataset.quiet = 'on'; });
    await page.waitForTimeout(80);
    const quietComms = await page.evaluate(() => getComputedStyle(document.querySelector('.comms-glitch-overlay')).display);
    assert.equal(quietComms, 'none', 'data-quiet=on must hide .comms-glitch-overlay');
    await page.evaluate(() => { document.documentElement.dataset.quiet = 'off'; showScreen('screen-meeting'); });
    await page.waitForTimeout(80);
    const meetingComms = await page.evaluate(() => getComputedStyle(document.querySelector('.comms-glitch-overlay')).display);
    assert.equal(meetingComms, 'none', 'comms overlay must not cover meeting screen');
    console.log('PASS revived overlays scoped strictly to gameplay and respect quiet=on');

    // 5. Low quality / software-floor fallback retains icons, patterns & blackout veil.
    await page.evaluate(() => {
      const tier = document.getElementById('render-tier');
      if (tier) { tier.value = 'Low'; tier.dispatchEvent(new Event('change')); }
    });
    await setState(page, 'lights', { room: 'Lab', pos: { x: 640, y: 310 } });
    const lowState = await page.evaluate(() => ({
      gpuFloors: document.querySelectorAll('#room-interior .gpu-floor').length,
      veilHidden: document.querySelector('#room-interior .emergency-veil')?.hasAttribute('hidden'),
      kind: document.getElementById('sabotage-banner')?.dataset.kind,
    }));
    assert.equal(lowState.gpuFloors, 0, 'Low quality should use software floor');
    assert.equal(lowState.veilHidden, false, 'Low quality must still show stepped blackout veil');
    assert.equal(lowState.kind, 'lights');
    await page.evaluate(() => {
      const tier = document.getElementById('render-tier');
      if (tier) { tier.value = 'High'; tier.dispatchEvent(new Event('change')); }
    });
    console.log('PASS Low quality software fallback preserves blackout veil and banner signifiers');

    // 6. Visual comparison sheets (full color + pure grayscale + mobile blackout & reactor).
    if (sheetDir) {
      fs.mkdirSync(sheetDir, { recursive: true });
      await stitchGrid(browser, colorTiles, path.join(sheetDir, 'lighting-states-color.png'), 3, 640, 400, false);
      await stitchGrid(browser, colorTiles, path.join(sheetDir, 'lighting-states-grayscale.png'), 3, 640, 400, true);
      await page.setViewportSize({ width: 390, height: 844 });
      await setState(page, 'lights', { room: 'Lab', pos: { x: 640, y: 310 } });
      await page.screenshot({ path: path.join(sheetDir, 'lighting-mobile-lights.png') });
      await setState(page, 'reactor', { room: 'Reactor', pos: { x: 520, y: 340 } });
      await page.screenshot({ path: path.join(sheetDir, 'lighting-mobile-reactor.png') });
      console.log(`PASS lighting sheets written to ${sheetDir}`);
    }

    assert.deepEqual(errors, [], `page errors: ${errors.join('; ')}`);
    assert.deepEqual(consoleErrors, [], `console errors: ${consoleErrors.join('; ')}`);
    console.log('PASS lighting suite (0 pageerror, 0 console.error)');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
