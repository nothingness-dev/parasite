const assert = require('node:assert/strict');
const {chromium} = require('playwright');

(async () => {
  const browser = await chromium.launch({headless: true});
  const errors = [];
  try {
    const page = await browser.newPage({viewport: {width: 1440, height: 900}, locale: 'fa-IR'});
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('http://127.0.0.1:3000', {waitUntil: 'networkidle'});
    await page.evaluate(() => {
      Object.assign(G, {
        phase: 'gameplay', roomId: 'DOCK01', playerId: 'fixture-self', playerName: 'Dock fixture',
        currentRoom: 'Lab', role: 'human', isAlive: true, tasks: [],
        players: [{id: 'fixture-self', name: 'Dock fixture', isAlive: true, currentRoom: 'Lab'}],
        roomPlayers: {}, visibleBodies: [],
        map: {id: 'station_core', name: 'Station Core', vents: [],
          adjacency: Object.fromEntries(ALL_ROOMS.map(room => [room, ALL_ROOMS.filter(other => other !== room)]))}
      });
      showScreen('screen-game'); renderStationMap(); updateTaskPanel(); updateHUD(); renderActionBar();
    });
    const edge = page.locator('.hud-tab[data-panel="console"]');
    const dock = page.locator('.hud-tab[data-panel="chat"]');
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(350);
    const mapWidth = () => page.locator('.station-wrap').evaluate(node => node.getBoundingClientRect().width);
    const fullWidth = await mapWidth();
    const hudGeometry = () => page.evaluate(() => Object.fromEntries(
      ['.hud-left', '.hud-tabs', '#audio-controls']
        .map(selector => [selector, document.querySelector(selector).getBoundingClientRect().toJSON()])
    ));
    const closedHud = await hudGeometry();
    assert.equal(await edge.getAttribute('aria-expanded'), 'false');
    assert(await page.locator('#side-panel').evaluate(node => node.inert));
    const checkDockGeometry = async open => {
      const geometry = await page.evaluate(() => {
        const map = document.getElementById('station-map').getBoundingClientRect();
        const actions = document.getElementById('action-controls').getBoundingClientRect();
        const chat = document.getElementById('chat-panel').getBoundingClientRect();
        const send = document.getElementById('chat-send').getBoundingClientRect();
        return {map, actions, chat, send};
      });
      assert(await dock.isVisible(), 'Labeled chat launcher stays available');
      if (open) {
        assert(Math.abs(geometry.chat.x - geometry.map.x) < 2);
        assert(Math.abs(geometry.chat.width - geometry.map.width) < 2, 'Chat spans the map workspace');
        assert(geometry.chat.bottom <= geometry.actions.y-16, 'Chat preserves access to actions');
        assert.equal(geometry.send.width, 56); assert.equal(geometry.send.height, 56);
      }
    };
    await checkDockGeometry(false);
    await edge.click(); await page.waitForTimeout(80);
    const inFlightWidth = await mapWidth();
    assert(inFlightWidth < fullWidth && inFlightWidth > fullWidth - 410, 'Map should reflow during the drawer transition');
    await page.waitForTimeout(250);
    assert(await mapWidth() < fullWidth - 300);
    assert.equal(await page.locator('#side-panel').getAttribute('aria-hidden'), 'false');
    assert(await edge.isVisible());
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Close game panel');
    assert.deepEqual(await hudGeometry(), closedHud, 'Opening the drawer preserves every HUD group position and size');
    const drawer = await page.locator('#side-panel').boundingBox();
    assert.equal(drawer.y,100,'Drawer starts below the panel launchers');
    assert.equal(drawer.y + drawer.height, 884);
    assert.equal(drawer.x + drawer.width, 1424);
    assert(await page.locator('.game-body').evaluate(node => node.scrollHeight <= node.clientHeight + 2), 'Map and legend fit above the footer at 1440x900');
    await checkDockGeometry(false);
    await page.locator('#players-tab').focus(); await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => !!document.activeElement.closest('#side-panel')), false);
    await page.locator('#players-tab').click();
    await dock.click(); await page.waitForTimeout(250);
    await checkDockGeometry(true);
    await page.locator('#chat-input').fill('Unsent fixture draft');
    assert.equal(await page.locator('.hud-tab[data-panel="console"]').getAttribute('aria-expanded'), 'true');
    await page.locator('#tasks-tab').click();
    assert.equal(await dock.getAttribute('aria-expanded'), 'true');
    const room = page.locator('.room-cell[data-room="Security"]');
    await room.evaluate(node => node.addEventListener('click', event => {
      event.stopImmediatePropagation(); node.dataset.fixtureClicked = 'true';
    }, {capture: true, once: true}));
    await room.click({position: {x: 20, y: 20}});
    assert.equal(await room.getAttribute('data-fixture-clicked'), 'true');
    assert.equal(await page.locator('.station-wrap').evaluate(node => !!node.closest('[inert]')), false);
    await page.locator('.mobile-panel-header button').click(); await page.waitForTimeout(330);
    assert.equal(await edge.isVisible(), true);
    assert(Math.abs(await mapWidth() - fullWidth) < 2);
    assert.equal(await dock.getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator('#chat-input').inputValue(), 'Unsent fixture draft');
    await checkDockGeometry(true);
    await page.evaluate(() => addChat({playerId: 'fixture-other', playerName: 'Clock fixture', message: 'Clock display fixture'}));
    assert.match(await page.locator('#chat-messages .chat-time').last().innerText(), /^\d{2}:\d{2}$/, 'Persian browser locale still uses Latin message timestamps');
    await page.locator('#chat-input').focus(); await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.panel), 'chat');
    await page.evaluate(() => markChatUnread({playerId: 'fixture-other'}));
    assert.equal(await page.locator('#chat-badge').innerText(), '1');
    await dock.click();
    assert(await page.locator('#chat-badge').evaluate(node => node.hidden));
    assert.equal(await page.locator('#chat-input').inputValue(), 'Unsent fixture draft');
    await page.locator('.chat-close').click();
    await page.waitForTimeout(250); await checkDockGeometry(false);
    await edge.click(); await page.locator('#players-tab').focus();
    await page.keyboard.press('Escape');
    assert.equal(await edge.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.panel), 'console');
    await edge.click(); await page.setViewportSize({width: 768, height: 900});
    assert(await page.locator('#side-panel').evaluate(node => node.inert));
    await page.setViewportSize({width: 1440, height: 900});
    assert.equal(await page.locator('#side-panel').evaluate(node => node.inert), false);
    await page.locator('.mobile-panel-header button').click();
    assert.equal(await edge.getAttribute('aria-expanded'), 'false');
    for (const [width, height] of [[1024, 768], [1280, 720], [1586, 992], [1920, 1080]]) {
      await page.setViewportSize({width, height}); await page.waitForTimeout(330);
      const before = await hudGeometry();
      await edge.click(); await page.waitForTimeout(330);
      assert.deepEqual(await hudGeometry(), before, `HUD remains fixed at ${width}px`);
      assert(await edge.isVisible());
      await page.locator('.mobile-panel-header button').click();
      assert.equal(await edge.isVisible(), true);
    }
    await page.emulateMedia({reducedMotion: 'reduce'});
    assert.equal(await page.locator('.game-body').evaluate(node => getComputedStyle(node).transitionDuration), '0s');
    assert.equal(await page.locator('#chat-panel').evaluate(node => getComputedStyle(node).transitionDuration), '0s');
    assert.deepEqual(errors, []);
    console.log('PASS: labeled launchers preserve geometry at five desktop sizes; right drawer starts below launchers; workspace-width chat preserves actions; square send, Latin clock, independent states, map pointer access, Tab/Escape/focus restoration, draft/unread state, breakpoint inert state and reduced motion; no browser exceptions');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
