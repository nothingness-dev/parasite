const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { MAPS, ROOMS, TASKS } = require('../server/utils/Constants');

const URL = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000';
const sheetDir = process.env.AMBIENT_SHEET_DIR || '';

async function openRoom(page, id, spec, room, tasks, extra = {}) {
  await page.evaluate(
    ({ room, id, spec, tasks, extra }) => {
      RoomExplorer.reset();
      const people = [{ id: 'pilot', name: 'Nova', look: '5243', isAlive: true, currentRoom: room, ...(extra.self || {}) }];
      Object.assign(G, {
        playerId: 'pilot',
        roomId: 'AMBTST',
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
        ...(extra.G || {}),
      });
      showScreen('screen-game');
      renderStationMap();
      updateHUD();
      renderActionBar();
      updateTaskPanel();
      RoomExplorer.open();
    },
    { room, id, spec, tasks, extra },
  );
  await page.waitForSelector('#room-interior .ambient-layer', { state: 'attached' });
  await page.waitForTimeout(100);
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const consoleErrors = [];
  try {
    // 1. Door visual <-> passability sync while stationary (both station_core and outpost_ring bridge).
    const doorPage = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
    doorPage.on('pageerror', (e) => errors.push(`door: ${e.message}`));
    doorPage.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`door: ${m.text()}`); });
    await doorPage.goto(URL, { waitUntil: 'domcontentloaded' });
    await doorPage.waitForFunction(() => socket.connected && !loading.visible && window.Habitat?.ambient);
    await doorPage.evaluate(() => {
      const tier = document.getElementById('render-tier');
      if (tier) { tier.value = 'High'; tier.dispatchEvent(new Event('change')); }
      document.documentElement.dataset.quality = 'High';
      document.documentElement.dataset.moving = 'on';
    });

    // station_core:Lab -> Reactor (left door)
    await openRoom(doorPage, 'station_core', MAPS.station_core, 'Lab', TASKS.filter((t) => t.room === 'Lab'));
    await doorPage.evaluate(() => {
      const s = RoomPaths.layout('Lab', 'station_core');
      const to = RoomPaths.exitLanding(s, 'Reactor');
      G.roomPlayers.Lab[0].interior = { room: 'Lab', to, path: [to], duration: 0, startedAt: Date.now() + 100 };
      RoomExplorer.render();
    });
    await doorPage.waitForTimeout(140);
    const getDoor = (target) =>
      doorPage.evaluate((room) => {
        const el = document.querySelector(`#room-interior .interior-object[data-action="exit"][data-room="${room}"]`);
        const shutter = el?.querySelector('.shutter');
        return {
          exists: Boolean(el),
          locked: el?.classList.contains('is-locked'),
          disabled: el?.disabled,
          passing: el?.classList.contains('passing'),
          shutterTransform: shutter ? getComputedStyle(shutter).transform : '',
        };
      }, target);

    const coreOpen = await getDoor('Reactor');
    assert.equal(coreOpen.locked, false);
    assert.equal(coreOpen.disabled, false);
    assert.equal(coreOpen.passing, true, 'unlocked occupied door must be passing');

    await doorPage.evaluate(() => { G.doors = { Reactor: true }; renderStationMap(); });
    await doorPage.waitForTimeout(120);
    const coreLocked = await getDoor('Reactor');
    assert.equal(coreLocked.locked, true);
    assert.equal(coreLocked.disabled, true);
    assert.equal(coreLocked.passing, false, 'locking door while stationary must clear passing immediately');

    await doorPage.evaluate(() => { G.doors = {}; renderStationMap(); });
    await doorPage.waitForTimeout(120);
    const coreReopened = await getDoor('Reactor');
    assert.equal(coreReopened.locked, false);
    assert.equal(coreReopened.disabled, false);
    assert.equal(coreReopened.passing, true, 'unlocking door while stationary must restore passing automatically');

    // outpost_ring:Security <-> Communications bridge during lights blackout
    await openRoom(doorPage, 'outpost_ring', MAPS.outpost_ring, 'Security', TASKS.filter((t) => t.room === 'Security'));
    await doorPage.evaluate(() => {
      const s = RoomPaths.layout('Security', 'outpost_ring');
      const to = RoomPaths.exitLanding(s, 'Communications');
      G.roomPlayers.Security[0].interior = { room: 'Security', to, path: [to], duration: 0, startedAt: Date.now() + 100 };
      RoomExplorer.render();
    });
    await doorPage.waitForTimeout(140);
    assert.equal((await getDoor('Communications')).passing, true);
    await doorPage.evaluate(() => { G.activeSabotage = { type: 'lights' }; renderStationMap(); });
    await doorPage.waitForTimeout(120);
    assert.equal((await getDoor('Communications')).locked, true);
    assert.equal((await getDoor('Communications')).passing, false, 'offline bridge must close shutter while stationary');
    await doorPage.evaluate(() => { G.activeSabotage = null; renderStationMap(); });
    await doorPage.waitForTimeout(120);
    assert.equal((await getDoor('Communications')).locked, false);
    assert.equal((await getDoor('Communications')).passing, true, 'restored lights must reopen bridge shutter while stationary');
    console.log('PASS stationary door visual sync (doors_locked/unlocked + outpost_ring bridge lights)');

    // 2. Capture visual comparison sheet (desktop open/locked doors, viewport vs shutter, fans) outside repo.
    if (sheetDir) {
      fs.mkdirSync(sheetDir, { recursive: true });
      await doorPage.screenshot({ path: path.join(sheetDir, 'ambient-bridge-open.png') });
      await doorPage.evaluate(() => { G.activeSabotage = { type: 'lights' }; renderStationMap(); });
      await doorPage.waitForTimeout(340);
      await doorPage.screenshot({ path: path.join(sheetDir, 'ambient-bridge-locked.png') });
      await doorPage.evaluate(() => { G.activeSabotage = null; renderStationMap(); });
      await openRoom(doorPage, 'station_core', MAPS.station_core, 'Lab', TASKS.filter((t) => t.room === 'Lab'));
      await doorPage.waitForTimeout(150);
      await doorPage.screenshot({ path: path.join(sheetDir, 'ambient-lab-desktop.png') });
      await openRoom(doorPage, 'station_core', MAPS.station_core, 'Reactor', TASKS.filter((t) => t.room === 'Reactor'));
      await doorPage.waitForTimeout(150);
      await doorPage.screenshot({ path: path.join(sheetDir, 'ambient-reactor-desktop.png') });
    }

    // 3. Repeated room-entry leak check: 10 full cycles (60 entries) across all 6 rooms.
    const measure = () =>
      doorPage.evaluate(() => {
        const roomEl = document.getElementById('room-interior');
        const infiniteAnims = roomEl
          .getAnimations({ subtree: true })
          .filter((a) => a.playState !== 'finished' && a.effect?.getComputedTiming?.().iterations === Infinity);
        return {
          animCount: infiniteAnims.length,
          fanCount: document.querySelectorAll('#room-interior .ambient-fan').length,
          winCount: document.querySelectorAll('#room-interior .ambient-window').length,
          dustCount: document.querySelectorAll('.orbital-dust').length,
          layerCount: document.querySelectorAll('#room-interior .ambient-layer').length,
        };
      });

    await openRoom(doorPage, 'station_core', MAPS.station_core, 'Lab', TASKS.filter((t) => t.room === 'Lab'));
    const labBase = await measure();
    await openRoom(doorPage, 'station_core', MAPS.station_core, 'Security', TASKS.filter((t) => t.room === 'Security'));
    const secBase = await measure();

    for (let cycle = 0; cycle < 10; cycle++) {
      for (const room of ROOMS) {
        await openRoom(doorPage, 'station_core', MAPS.station_core, room, TASKS.filter((t) => t.room === room));
      }
    }
    await openRoom(doorPage, 'station_core', MAPS.station_core, 'Lab', TASKS.filter((t) => t.room === 'Lab'));
    const labAfter = await measure();
    await openRoom(doorPage, 'station_core', MAPS.station_core, 'Security', TASKS.filter((t) => t.room === 'Security'));
    const secAfter = await measure();

    assert.deepEqual(labAfter, labBase, `Lab animation/node leak after 10 cycles: ${JSON.stringify({ labBase, labAfter })}`);
    assert.deepEqual(secAfter, secBase, `Security animation/node leak after 10 cycles: ${JSON.stringify({ secBase, secAfter })}`);
    assert.equal(labAfter.layerCount, 1);
    assert.ok(labAfter.dustCount <= 1);
    console.log('PASS repeated entry leak check (60 entries, 0 growth):', { labBase, secBase });

    // 4. Room-appropriate viewport vs shutter windows + live animations across all 12 rooms.
    for (const [id, spec] of Object.entries(MAPS)) {
      for (const room of ROOMS) {
        await openRoom(doorPage, id, spec, room, TASKS.filter((t) => t.room === room));
        const info = await doorPage.evaluate(() => ({
          fans: document.querySelectorAll('#room-interior .ambient-fan').length,
          wins: document.querySelectorAll('#room-interior .ambient-window').length,
          running: document.querySelectorAll('#room-interior .ambient-fan .fan-rotor, #room-interior .rigid-insert [class]').length,
        }));
        assert.ok(info.fans >= 1, `${id}/${room}: expected at least 1 ambient fan`);
        if (room === 'Reactor' || room === 'Storage') {
          assert.equal(info.wins, 0, `${id}/${room}: armored shutters must NOT have twinkling star overlays`);
        } else {
          assert.ok(info.wins >= 1, `${id}/${room}: expected glazed viewport ambient window overlays`);
        }
      }
    }
    console.log('PASS all 12 rooms have ambient fans and room-appropriate viewport overlays (0 on Reactor/Storage shutters)');

    // 5. Accessibility & quality gating (Low, quiet=on, reduced-motion, hidden room).
    await openRoom(doorPage, 'station_core', MAPS.station_core, 'Security', TASKS.filter((t) => t.room === 'Security'));
    await doorPage.evaluate(() => { document.documentElement.dataset.quiet = 'on'; });
    await doorPage.waitForTimeout(80);
    const quietAnims = await doorPage.evaluate(() =>
      [...document.querySelectorAll('.rec-blink, .bay-led, .tx-led, .cell-led, .lab-led, .map-blip, .ecg-pulse, .gate-led')].map(
        (el) => getComputedStyle(el).animationName,
      ),
    );
    assert.ok(quietAnims.length > 0 && quietAnims.every((n) => n === 'none'), `data-quiet=on must stop blinking pips: ${quietAnims}`);
    await doorPage.evaluate(() => {
      document.documentElement.dataset.quiet = 'off';
      document.documentElement.dataset.quality = 'Low';
    });
    await doorPage.waitForTimeout(80);
    const lowRunning = await doorPage.evaluate(() =>
      document.querySelectorAll('#room-interior .fan-rotor, #room-interior .win-star, #room-interior .cctv-scan, #room-interior .core-spin').length
        ? [...document.querySelectorAll('#room-interior .fan-rotor, #room-interior .win-star, #room-interior .cctv-scan, #room-interior .core-spin')].filter(
            (el) => getComputedStyle(el).animationName !== 'none',
          ).length
        : 0,
    );
    assert.equal(lowRunning, 0, 'data-quality=Low must disable ambient animations');
    await doorPage.evaluate(() => { document.documentElement.dataset.quality = 'High'; });

    // Hidden room pauses subtree animations.
    await doorPage.evaluate(() => { RoomExplorer.close(false); });
    await doorPage.waitForTimeout(80);
    const hiddenRunning = await doorPage.evaluate(() =>
      [...document.querySelectorAll('#room-interior .ambient-fan .fan-rotor')].filter(
        (el) => getComputedStyle(el).animationPlayState === 'running',
      ).length,
    );
    assert.equal(hiddenRunning, 0, 'hidden #room-interior must pause subtree animations');
    console.log('PASS quiet=on, quality=Low and hidden-room pausing');

    // 6. Offscreen viewport culling at mobile (390x844) and desktop Manual 135%.
    await doorPage.setViewportSize({ width: 390, height: 844 });
    await openRoom(doorPage, 'station_core', MAPS.station_core, 'Lab', TASKS.filter((t) => t.room === 'Lab'));
    await doorPage.evaluate(() => {
      const s = RoomPaths.layout('Lab', 'station_core');
      const to = RoomPaths.exitLanding(s, 'Reactor');
      G.roomPlayers.Lab[0].interior = { room: 'Lab', to, path: [to], duration: 0, startedAt: Date.now() + 100 };
      RoomExplorer.render();
    });
    await doorPage.waitForTimeout(140);
    const cullLeft = await doorPage.evaluate(() => {
      const all = [...document.querySelectorAll('#room-interior .ambient-window, #room-interior .ambient-fan, #room-interior .interior-object[data-action="exit"]')];
      const off = all.filter((el) => el.classList.contains('is-offscreen'));
      const on = all.filter((el) => !el.classList.contains('is-offscreen'));
      return {
        offCount: off.length,
        onCount: on.length,
        offPaused: off.every((el) => getComputedStyle(el).animationPlayState === 'paused'),
      };
    });
    assert.ok(cullLeft.offCount >= 1, `expected offscreen elements on 390x844, got ${JSON.stringify(cullLeft)}`);
    assert.ok(cullLeft.onCount >= 1, `expected visible elements on 390x844, got ${JSON.stringify(cullLeft)}`);
    assert.equal(cullLeft.offPaused, true, 'offscreen elements must have animationPlayState=paused');

    if (sheetDir) {
      await doorPage.screenshot({ path: path.join(sheetDir, 'ambient-lab-mobile.png') });
    }

    // Move to opposite side of room -> verify previously offscreen right door becomes visible.
    const beforeRightOff = await doorPage.evaluate(() =>
      document.querySelector('#room-interior .interior-object[data-action="exit"][data-room="Security"]').classList.contains('is-offscreen'),
    );
    await doorPage.evaluate(() => {
      const s = RoomPaths.layout('Lab', 'station_core');
      const to = RoomPaths.exitLanding(s, 'Security');
      G.roomPlayers.Lab[0].interior = { room: 'Lab', to, path: [to], duration: 0, startedAt: Date.now() + 200 };
      RoomExplorer.render();
    });
    await doorPage.waitForTimeout(260);
    const afterRightOff = await doorPage.evaluate(() =>
      document.querySelector('#room-interior .interior-object[data-action="exit"][data-room="Security"]').classList.contains('is-offscreen'),
    );
    assert.equal(beforeRightOff, true, 'right door should start offscreen from left door on 390x844');
    assert.equal(afterRightOff, false, 'right door must un-cull after moving to it');
    console.log('PASS offscreen viewport culling & dynamic un-culling on pan', cullLeft);

    await doorPage.close();

    // Reduced-motion browser context check.
    const rmPage = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    await rmPage.goto(URL, { waitUntil: 'domcontentloaded' });
    await rmPage.waitForFunction(() => socket.connected && !loading.visible && window.Habitat?.ambient);
    await openRoom(rmPage, 'station_core', MAPS.station_core, 'Security', TASKS.filter((t) => t.room === 'Security'));
    const rmRunning = await rmPage.evaluate(() =>
      [...document.querySelectorAll('#room-interior .fan-rotor, #room-interior .win-star, #room-interior .cctv-scan, #room-interior .rec-blink, #room-interior .tape-reel')].filter(
        (el) => getComputedStyle(el).animationName !== 'none',
      ).length,
    );
    assert.equal(rmRunning, 0, 'prefers-reduced-motion: reduce must disable ambient animations');
    console.log('PASS prefers-reduced-motion disables ambient animations');
    await rmPage.close();

    assert.deepEqual(errors, [], `page errors: ${errors.join('; ')}`);
    assert.deepEqual(consoleErrors, [], `console errors: ${consoleErrors.join('; ')}`);
    console.log('PASS ambient suite (0 pageerror, 0 console.error)');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
