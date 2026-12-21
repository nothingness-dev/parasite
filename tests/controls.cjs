const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { MAPS, TASKS } = require('../server/utils/Constants');

const URL = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000';

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const consoleErrors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });
    await page.goto(URL, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => socket.connected && !loading.visible && window.flightCode);

    // 1. Copy audit: no click-to-move wording in How to play or Flight controls.
    const howText = await page.evaluate(() => document.getElementById('screen-how')?.textContent || '');
    assert.ok(!/or a click/i.test(howText), 'how-to-play must not mention click-to-walk');
    assert.ok(!/Work guides you/i.test(howText), 'how-to-play must not claim Work guides you');
    const helpText = await page.evaluate(() => document.querySelector('#flight-help p')?.textContent || '');
    assert.ok(!/or a click/i.test(helpText), 'flight-help must not mention click-to-walk');
    assert.match(helpText, /WASD/i);

    // Mount a live fixture with distant body, player, equipment, task, sabotage, and door.
    await page.evaluate(
      ({ spec, tasks }) => {
        const room = 'Security';
        const scene = RoomPaths.layout(room, 'station_core');
        const selfStart = RoomPaths.project(scene, { x: 240, y: 360 });
        const farBody = RoomPaths.project(scene, { x: 1120, y: 520 });
        const farPeer = RoomPaths.project(scene, { x: 1080, y: 200 });
        const now = performance.timeOrigin + performance.now();
        const crew = [
          { id: 'self', name: 'Nova', currentRoom: room, isAlive: true, interior: { room, path: [selfStart], to: selfStart, startedAt: now, sentAt: now, duration: 0, steering: true } },
          { id: 'peer', name: 'Vega', currentRoom: room, isAlive: true, interior: { room, path: [farPeer], to: farPeer, startedAt: now, sentAt: now, duration: 0, steering: true } },
        ];
        Object.assign(G, {
          playerId: 'self',
          roomId: 'CTRLTS',
          role: 'human',
          variant: 'detective',
          phase: 'gameplay',
          isAlive: true,
          currentRoom: room,
          players: crew,
          roomPlayers: { [room]: crew },
          tasks: tasks.filter((t) => t.room === room),
          completedTasks: [],
          activeSabotage: { type: 'doors', name: 'Doors' },
          map: { ...spec, id: 'station_core', vents: [] },
          visibleBodies: [{ bodyId: 'b-far', playerName: 'Echo', room, position: farBody }],
          doors: {},
          isMoving: false,
        });
        window.__walks = [];
        const origEmit = socket.emit.bind(socket);
        socket.emit = (ev, ...args) => {
          if (ev === 'walk_in_room') window.__walks.push(ev);
          return origEmit(ev, ...args);
        };
        showScreen('screen-game');
        renderStationMap();
        updateHUD();
        renderActionBar();
        updateTaskPanel();
        RoomExplorer.open();
      },
      { spec: MAPS.station_core, tasks: TASKS },
    );
    await page.waitForTimeout(150);

    // 2. Mouse clicks on floor, dead body, distant body readout, distant equipment, door, and player never move crew.
    const startPos = await page.evaluate(() => RoomExplorer.positionOf('self'));
    const clickMouse = (selector) =>
      page.locator(selector).first().evaluate((el) => {
        el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: 600, clientY: 360 }));
      });
    await clickMouse('.interior-walk-surface');
    await clickMouse('.interior-object[data-action="report"]');
    await page.waitForTimeout(60);
    const bodyCtx = await page.evaluate(() => {
      const btn = document.querySelector('.interior-context button');
      return { action: btn?.dataset.action, text: btn?.textContent || '', feedback: document.getElementById('action-feedback')?.textContent || '' };
    });
    assert.equal(bodyCtx.action, 'bearing', 'distant body must show bearing readout instead of Approach button');
    assert.match(bodyCtx.text, /^[NSEW]{1,2} · \d+ units · move closer$/);
    assert.doesNotMatch(bodyCtx.text, /Approach/i);
    await clickMouse('.interior-context button[data-action="bearing"]');

    for (const sel of [
      '.interior-object[data-action="meeting"]',
      '.interior-object[data-action="camera"]',
      '.interior-object[data-action="inspect"]',
      '.interior-object[data-action="fix"]',
      '.interior-object[data-action="exit"]',
      '.interior-person[data-player-id="peer"]',
    ]) {
      const count = await page.locator(sel).count();
      if (!count) continue;
      await clickMouse(sel);
      await page.waitForTimeout(40);
      const toastText = await page.evaluate(() => document.getElementById('action-feedback')?.textContent || '');
      if (!sel.includes('peer')) {
        assert.match(toastText, /^[NSEW]{1,2} · \d+ units — move closer/, `expected bearing+distance for ${sel}, got: ${toastText}`);
      }
    }
    // Check player click as parasite (distance-gated).
    await page.evaluate(() => {
      G.role = 'parasite';
      G.variant = null;
      renderActionBar();
      RoomExplorer.render();
    });
    await clickMouse('.interior-person[data-player-id="peer"]');
    await page.waitForTimeout(40);
    const peerToast = await page.evaluate(() => document.getElementById('action-feedback')?.textContent || '');
    assert.match(peerToast, /^[NSEW]{1,2} · \d+ units — move closer/, `expected bearing for distant player, got: ${peerToast}`);
    assert.equal(await page.evaluate(() => window.__walks.length), 0, 'mouse clicks must emit zero walk_in_room');
    assert.deepEqual(await page.evaluate(() => RoomExplorer.positionOf('self')), startPos);
    console.log('PASS mouse click lockout and bearing+distance feedback across all distant targets');

    // 3. Pinned objective shows live direction + distance inside the current room.
    await page.evaluate(() => {
      G.role = 'human';
      G.variant = 'detective';
      renderActionBar();
      updateTaskPanel();
      RoomExplorer.render();
    });
    const hasTask = await page.locator('.task-pin option').count();
    if (hasTask > 1) {
      await page.keyboard.press('t');
      await page.waitForSelector('#side-panel[aria-hidden="false"]');
      await page.selectOption('.task-pin', { index: 1 });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(100);
      const guideText = await page.innerText('.flight-guide');
      assert.match(guideText, /◆ Security · .+ · ([NSEW]{1,2} · \d+ units|In reach)/);
      console.log('PASS pinned objective live bearing+distance:', guideText);
    }

    // 4. Typing isolation across chat, meeting chat, evidence search, and flight-help controls.
    await page.keyboard.press('c');
    await page.waitForSelector('#chat-panel[open]');
    await page.locator('#chat-input').pressSequentially('wasdqthpcrfm ');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#chat-panel', { state: 'hidden' });
    await page.keyboard.press('q');
    await page.waitForSelector('#evidence-overlay.is-open');
    await page.locator('.log-tools input').fill('wasdqthpcrfm');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#evidence-overlay', { state: 'hidden' });
    assert.equal(await page.evaluate(() => window.__walks.length), 0);
    assert.deepEqual(await page.evaluate(() => RoomExplorer.positionOf('self')), startPos);
    console.log('PASS typing isolation in chat and evidence search');

    // 5. Rebinding & letters=off & stable mapKey badge.
    await page.evaluate(() => document.getElementById('flight-help').showModal());
    await page.selectOption('#access-mapKey', 'KeyB');
    assert.equal(await page.locator('#flight-help kbd[data-binding="mapKey"]').textContent(), 'B');
    await page.selectOption('#use-key', 'G');
    assert.equal(await page.locator('#flight-help kbd[data-binding="use"]').textContent(), 'G');
    assert.match(await page.innerText('#flight-help p'), /Press G when in reach/);
    await page.selectOption('#access-letters', 'off');
    assert.equal(await page.locator('.flight-tip').textContent(), 'Arrows · Walk   Space · Use');
    assert.equal(await page.locator('#btn-actions').getAttribute('title'), 'Actions');
    assert.equal(await page.locator('#btn-evidence').getAttribute('title'), 'Evidence');
    await page.selectOption('#access-letters', 'on');
    await page.selectOption('#access-mapKey', 'Tab');
    await page.selectOption('#use-key', 'E');
    await page.evaluate(() => document.getElementById('flight-help').close());
    console.log('PASS stable mapKey/use-key badges and letters=off shortcut copy sync');

    // 6. Device-appropriate touch stick vs desktop shortcuts.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(80);
    assert.equal(await page.locator('.stick').isVisible(), false, 'narrow desktop with fine pointer must hide stick by default');
    assert.equal(await page.locator('.flight-tip').isVisible(), true, 'fine pointer desktop keeps keyboard hint visible');
    await page.evaluate(() => {
      document.getElementById('screen-game').dataset.showPad = 'on';
    });
    assert.equal(await page.locator('.stick').isVisible(), true, 'Always show stick must reveal stick on desktop');
    await page.evaluate(() => {
      document.getElementById('screen-game').dataset.showPad = 'off';
    });

    const mobile = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      reducedMotion: 'reduce',
    });
    mobile.on('pageerror', (e) => errors.push(e.message));
    await mobile.goto(URL, { waitUntil: 'domcontentloaded' });
    await mobile.waitForFunction(() => socket.connected && !loading.visible && window.flightCode);
    await mobile.evaluate(
      ({ spec, tasks }) => {
        const crew = [{ id: 'm0', name: 'Nova', currentRoom: 'Lab', isAlive: true }];
        Object.assign(G, {
          playerId: 'm0',
          roomId: 'CTRLMB',
          role: 'human',
          phase: 'gameplay',
          isAlive: true,
          currentRoom: 'Lab',
          players: crew,
          roomPlayers: { Lab: crew },
          tasks,
          map: { ...spec, id: 'station_core', vents: [] },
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
      { spec: MAPS.station_core, tasks: TASKS },
    );
    await mobile.waitForTimeout(80);
    assert.equal(await mobile.locator('.stick').isVisible(), true, 'touch device must show stick');
    assert.equal(await mobile.locator('.flight-tip').isVisible(), false, 'touch device must hide desktop flight-tip');
    await mobile.close();
    console.log('PASS device-appropriate touch stick vs keyboard shortcut display');

    assert.deepEqual(errors, []);
    assert.deepEqual(consoleErrors, []);
    console.log('PASS controls suite (0 pageerror, 0 console.error)');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
