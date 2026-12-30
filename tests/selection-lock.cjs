const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const { MAPS, TASKS } = require(path.join(process.cwd(), 'server', 'utils', 'Constants'));

async function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
  });
}

async function waitFor(url) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Server timeout');
}

async function dragSweep(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(40);
  return page.evaluate(() => window.getSelection()?.toString() || '');
}

async function dragBox(page, selector) {
  const box = await page.locator(selector).first().boundingBox();
  assert(box && box.width > 0 && box.height > 0, `Missing box for ${selector}`);
  const sel = await dragSweep(
    page,
    { x: box.x + 2, y: box.y + box.height / 2 },
    { x: box.x + box.width - 2, y: box.y + box.height / 2 },
  );
  assert.equal(sel, '', `Unexpected selection on ${selector}: ${JSON.stringify(sel)}`);
}

async function assertUserSelectNone(page, selector, label = selector) {
  const info = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const cs = getComputedStyle(el);
    return { userSelect: cs.userSelect, webkitUserSelect: cs.webkitUserSelect };
  }, selector);
  assert(info, `Missing element for ${label}`);
  assert.equal(info.userSelect, 'none', `${label} userSelect should be none, got ${info.userSelect}`);
  if (info.webkitUserSelect !== undefined) {
    assert.equal(info.webkitUserSelect, 'none', `${label} webkitUserSelect should be none, got ${info.webkitUserSelect}`);
  }
}

async function assertUserSelectText(page, selector) {
  const info = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const cs = getComputedStyle(el);
    return { userSelect: cs.userSelect, webkitUserSelect: cs.webkitUserSelect };
  }, selector);
  assert(info, `Missing editable input ${selector}`);
  assert.equal(info.userSelect, 'text', `${selector} userSelect should be text, got ${info.userSelect}`);
}

async function assertEventsPrevented(page, selector) {
  const res = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const drag = new DragEvent('dragstart', { bubbles: true, cancelable: true });
    el.dispatchEvent(drag);
    const select = new Event('selectstart', { bubbles: true, cancelable: true });
    el.dispatchEvent(select);
    return { dragPrevented: drag.defaultPrevented, selectPrevented: select.defaultPrevented };
  }, selector);
  assert(res, `Missing element for events check: ${selector}`);
  assert.equal(res.dragPrevented, true, `dragstart not prevented on ${selector}`);
  assert.equal(res.selectPrevented, true, `selectstart not prevented on ${selector}`);
}

async function seedGameplay(page, mapId = 'station_core') {
  await page.evaluate(({ mapId, spec, tasks }) => {
    const crew = Array.from({ length: 6 }, (_, i) => ({
      id: i === 0 ? 'self' : 'p' + i,
      name: i === 0 ? 'Nova' : 'Crew' + i,
      look: '5243',
      crewSeat: i,
      currentRoom: 'Lab',
      isAlive: true,
    }));
    Object.assign(G, {
      playerId: 'self',
      roomId: 'SEL01',
      role: 'human',
      variant: null,
      phase: 'gameplay',
      isAlive: true,
      currentRoom: 'Lab',
      players: crew,
      roomPlayers: { Lab: crew },
      tasks: tasks.slice(0, 6),
      completedTasks: [],
      map: { id: mapId, ...spec },
      visibleBodies: [],
      doors: {},
      isMoving: false,
      activeSabotage: null,
      clueEvents: [],
    });
    showScreen('screen-game');
    renderStationMap();
    updateHUD();
    updateTaskBar();
    renderActionBar();
    updateTaskPanel();
  }, { mapId, spec: MAPS[mapId], tasks: TASKS });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

(async () => {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'parasite-sel-'));
  const child = spawn(process.execPath, [path.join(process.cwd(), 'server.js')], {
    env: { ...process.env, PORT: String(port), PARASITE_DATA_DIR: dataDir, PARASITE_WORKERS: '1' },
    stdio: 'ignore',
  });
  const url = `http://127.0.0.1:${port}`;
  let browser;
  try {
    await waitFor(url);
    browser = await chromium.launch();

    for (const [label, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
      const ctx = await browser.newContext({ viewport, reducedMotion: 'reduce' });
      const page = await ctx.newPage();
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => typeof socket !== 'undefined' && socket.connected && typeof G !== 'undefined' && typeof renderStationMap === 'function');

      // 1. Landing & editable inputs
      await assertUserSelectNone(page, 'body');
      await assertUserSelectNone(page, '#screen-landing');
      await page.evaluate(() => showScreen('screen-create'));
      await assertUserSelectText(page, '#create-name');
      await page.fill('#create-name', 'AtlasScout');
      await page.click('#create-name');
      await page.keyboard.press('Control+A');
      const selectedName = await page.evaluate(() => {
        const el = document.getElementById('create-name');
        return el.value.slice(el.selectionStart, el.selectionEnd);
      });
      assert.equal(selectedName, 'AtlasScout', `${label}: Ctrl+A must still select text in #create-name`);

      await page.evaluate(() => showScreen('screen-join'));
      await assertUserSelectText(page, '#join-code');
      await assertUserSelectText(page, '#join-name');

      // 2. Settings dialog lock + drag sweep
      await page.click('#btn-audio-settings');
      await page.waitForSelector('#console-settings[open]');
      await assertUserSelectNone(page, '#console-settings');
      await dragBox(page, '#console-settings nav button');
      await assertEventsPrevented(page, '#console-settings nav button');
      await page.keyboard.press('Escape');

      // 3. Lobby, assembly, role reveal, meeting, voting, results, gameover
      await page.evaluate(() => {
        G.roomId = 'SEL01';
        G.players = [{ id: 'self', name: 'Nova', isAlive: true, crewSeat: 0, look: '5243' }, { id: 'p1', name: 'Vex', isAlive: true, crewSeat: 1, look: '1234' }];
        showScreen('screen-lobby');
      });
      await assertUserSelectNone(page, '#screen-lobby');
      await assertUserSelectNone(page, '#lobby-room-code');
      await assertUserSelectNone(page, '#assembly');
      await page.evaluate(() => showScreen('screen-role'));
      await assertUserSelectNone(page, '#screen-role');

      // 4. Gameplay: Room interior first
      await seedGameplay(page, 'station_core');
      await assertUserSelectNone(page, '#room-interior');
      await assertUserSelectNone(page, '.interior-object');
      await assertUserSelectNone(page, '.interior-person');
      await assertEventsPrevented(page, '.interior-object');
      await assertEventsPrevented(page, '.interior-person');
      await assertEventsPrevented(page, '#room-interior canvas');
      await dragBox(page, '.interior-object');
      await dragBox(page, '.interior-person');

      // 5. Gameplay: Station map 1x + zoomed pan-drag over labels + double-click reset
      await page.evaluate(() => window.RoomExplorer?.close?.(false));
      await page.waitForTimeout(80);
      await assertUserSelectNone(page, '#station-map');
      await assertUserSelectNone(page, '.room-cell[data-room="Security"]');
      await assertUserSelectNone(page, '.room-cell[data-room="Reactor"]');
      await assertEventsPrevented(page, '.room-cell[data-room="Security"]');
      await assertEventsPrevented(page, '#station-map canvas');
      await dragBox(page, '.room-cell[data-room="Security"] .rc-top');
      await dragBox(page, '.room-cell[data-room="Reactor"] .rc-top');

      // Zoom in via mouse wheel (desktop) and pan across Security label
      if (label === 'desktop') {
        await page.mouse.move(720, 450);
        await page.mouse.wheel(0, -500);
        await page.waitForTimeout(80);
        const zoomedTransform = await page.evaluate(() => getComputedStyle(document.getElementById('station-map')).transform);
        assert.notEqual(zoomedTransform, 'none', 'Wheel zoom should still zoom #station-map');
        const secBox = await page.locator('.room-cell[data-room="Security"] .rc-top').boundingBox();
        const panSel = await dragSweep(page, { x: secBox.x + 4, y: secBox.y + secBox.height / 2 }, { x: secBox.x + 120, y: secBox.y + 40 });
        assert.equal(panSel, '', `Pan drag over Security selected text: ${JSON.stringify(panSel)}`);
        const pannedTransform = await page.evaluate(() => getComputedStyle(document.getElementById('station-map')).transform);
        assert.notEqual(pannedTransform, zoomedTransform, 'Drag pan should still translate zoomed #station-map');
        await page.mouse.click(20, 450, { clickCount: 2 });
        await page.waitForTimeout(80);
        const resetSel = await page.evaluate(() => window.getSelection()?.toString() || '');
        assert.equal(resetSel, '', 'Double-click reset must not select text');
        const resetTransform = await page.evaluate(() => getComputedStyle(document.getElementById('station-map')).transform);
        assert.equal(resetTransform, 'none', 'Double-click empty space should reset zoom');
      }

      // 6. Side panel & chat composer
      await page.evaluate(() => {
        if (typeof toggleMissionConsole === 'function') toggleMissionConsole();
        else document.getElementById('side-panel')?.classList.add('open');
      });
      await assertUserSelectNone(page, '#side-panel');
      await page.evaluate(() => {
        document.getElementById('side-panel')?.classList.remove('open');
        const chat = document.getElementById('chat-panel');
        if (chat && !chat.open) chat.showModal();
      });
      await assertUserSelectNone(page, '#chat-panel .chat-header');
      await assertUserSelectText(page, '#chat-input');
      const chatSelectAllowed = await page.evaluate(() => {
        const el = document.getElementById('chat-input');
        const ev = new Event('selectstart', { bubbles: true, cancelable: true });
        el.dispatchEvent(ev);
        return !ev.defaultPrevented;
      });
      assert.equal(chatSelectAllowed, true, `${label}: selectstart must be allowed on #chat-input`);
      await page.keyboard.press('Escape');

      // 7. Meeting, voting, results, gameover
      await page.evaluate(() => {
        showScreen('screen-meeting');
        if (typeof renderVoteCards === 'function') renderVoteCards();
      });
      await assertUserSelectNone(page, '#screen-meeting');
      await assertUserSelectText(page, '#meeting-chat-input');
      await page.evaluate(() => showScreen('screen-voting'));
      await assertUserSelectNone(page, '#screen-voting');
      await page.evaluate(() => showScreen('screen-results'));
      await assertUserSelectNone(page, '#screen-results');
      await page.evaluate(() => showScreen('screen-gameover'));
      await assertUserSelectNone(page, '#screen-gameover');

      // 8. Wires minigame remains interactive via drag
      await page.evaluate(() => {
        showScreen('screen-game');
        window.RoomExplorer?.close?.(false);
        openMinigame({ id: 'wire-sel-test', name: 'Wire check', room: 'Lab', minigame: 'wires' });
      });
      await assertUserSelectNone(page, '#minigame-modal');
      if (label === 'desktop') {
        const leftNodes = page.locator('#minigame-modal .wire-node[data-side="left"]');
        const count = await leftNodes.count();
        assert(count > 0, 'Wires minigame should render left nodes');
        for (let i = 0; i < count; i++) {
          const left = leftNodes.nth(i);
          const color = await left.getAttribute('data-color');
          const right = page.locator(`#minigame-modal .wire-node[data-side="right"][data-color="${color}"]`).first();
          const lb = await left.boundingBox();
          const rb = await right.boundingBox();
          await dragSweep(page, { x: lb.x + lb.width / 2, y: lb.y + lb.height / 2 }, { x: rb.x + rb.width / 2, y: rb.y + rb.height / 2 });
        }
        await page.waitForTimeout(150);
        const selAfterWires = await page.evaluate(() => window.getSelection()?.toString() || '');
        assert.equal(selAfterWires, '', 'Wires drag must not select text');
        const connected = await page.evaluate(() => document.querySelectorAll('#wires-svg .wire-connection').length);
        const closed = await page.evaluate(() => document.getElementById('minigame-modal')?.classList.contains('hidden'));
        assert(connected >= count || closed, `Wires drag should connect nodes (connected=${connected}/${count}, closed=${closed})`);
      }

      console.log(`PASS selection-lock (${label})`);
      await ctx.close();
    }
  } finally {
    if (browser) await browser.close();
    child.kill();
    await new Promise((r) => child.once('exit', r));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
