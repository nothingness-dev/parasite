const assert = require('node:assert/strict');
const {chromium} = require('playwright');

(async () => {
  const browser = await chromium.launch({headless: true});
  const errors = [];
  try {
    const page = await browser.newPage({viewport: {width: 1440, height: 900}, locale: 'fa-IR'});
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000', {waitUntil: 'networkidle'});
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
    const chat = page.locator('#chat-panel');
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const hud = document.querySelectorAll('#screen-game, .hud-left, .hud-tabs');
      await Promise.allSettled([...hud].flatMap(node => node.getAnimations().map(animation => animation.finished)));
    });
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
        const panel = document.getElementById('chat-panel');
        return {modal:panel.matches(':modal'), width:innerWidth, height:innerHeight,
          chat:panel.getBoundingClientRect(), send:document.getElementById('chat-send').getBoundingClientRect(),
          close:panel.querySelector('.chat-close').getBoundingClientRect(),
          input:document.getElementById('chat-input').getBoundingClientRect()};
      });
      assert(await dock.isVisible(), 'Labeled chat launcher stays available');
      assert.equal(geometry.modal, open);
      if (open) {
        assert.equal(geometry.chat.x,16,'Chat has the same desktop edge gap as Evidence');
        assert.equal(geometry.width-geometry.chat.right,16);
        assert.equal(geometry.height-geometry.chat.bottom,16);
        assert(geometry.chat.height >= geometry.height * .75,'Transcript has enough vertical room');
        assert.equal(geometry.send.width, geometry.send.height, 'Send remains square');
        assert.equal(geometry.send.height, geometry.input.height, 'Send and input align in the composer');
        assert(Math.abs(geometry.close.right - geometry.send.right) < 1, 'Close aligns with Send');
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
    await dock.click();
    const entryMotion = await chat.evaluate(async panel => {
      const slide = panel.getAnimations().find(a => a.transitionProperty === 'transform');
      if (!slide) return null;
      const duration = slide.effect.getTiming().duration;
      slide.pause();
      const offsets = [0, duration / 3, duration].map(time => {
        slide.currentTime = time;
        return panel.getBoundingClientRect().top;
      });
      slide.finish();
      return offsets;
    });
    assert(entryMotion && entryMotion[0] >= 899 && entryMotion[1] < entryMotion[0] && entryMotion[1] > entryMotion[2],
      'Chat enters from below the viewport and travels through an intermediate position');
    await checkDockGeometry(true);
    await page.locator('#chat-input').fill('Unsent fixture draft');
    assert.equal(await edge.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('#side-panel').getAttribute('aria-hidden'), 'true');
    const close = page.locator('.chat-close');
    await close.focus();
    for (const key of ['t','p','a','e','m','c']) await page.keyboard.press(key);
    assert.equal(await dock.getAttribute('aria-expanded'), 'true');
    assert.equal(await edge.getAttribute('aria-expanded'), 'false');
    assert(await page.locator('#evidence-overlay').isHidden());
    assert.equal(await page.locator('#mission-actions').evaluate(node => node.open), false);
    await edge.focus();
    assert(await close.evaluate(node => node === document.activeElement), 'The background cannot receive focus');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'chat-send', 'Backwards tab wraps inside chat');
    await page.keyboard.press('Tab');
    assert(await close.evaluate(node => node === document.activeElement), 'Forward tab wraps inside chat');
    const room = page.locator('.room-cell[data-room="Security"]');
    await room.evaluate(node => node.addEventListener('click', event => {
      event.stopImmediatePropagation(); node.dataset.fixtureClicked = 'true';
    }, {capture: true, once: true}));
    const chatBox = await chat.boundingBox();
    await page.mouse.click(chatBox.x + 24, chatBox.y + chatBox.height / 2);
    assert.equal(await room.getAttribute('data-fixture-clicked'), null, 'Click cannot reach a room through the chat');
    assert.equal(await dock.getAttribute('aria-expanded'), 'true');
    assert.equal(await edge.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('#mission-actions').evaluate(node => node.open), false);
    assert.equal(await page.locator('#chat-input').inputValue(), 'Unsent fixture draft');
    await checkDockGeometry(true);
    await page.evaluate(() => addChat({playerId: 'fixture-other', playerName: 'Clock fixture', message: 'Clock display fixture'}));
    assert.match(await page.locator('#chat-messages .chat-time').last().innerText(), /^\d{2}:\d{2}$/, 'Persian browser locale still uses Latin message timestamps');
    assert(await page.locator('#chat-messages .chat-bubble').last().evaluate(node => parseFloat(getComputedStyle(node).fontSize) >= 17));
    const missionBox = await edge.boundingBox();
    await page.mouse.click(missionBox.x + missionBox.width / 2, missionBox.y + missionBox.height / 2);
    assert.equal(await edge.getAttribute('aria-expanded'), 'false', 'Backdrop dismissal does not activate Mission');
    const exitMotion = await chat.evaluate(panel => {
      const slide = panel.getAnimations().find(a => a.transitionProperty === 'transform');
      if (!slide) return null;
      const duration = slide.effect.getTiming().duration;
      slide.pause();
      const offsets = [0, duration / 2].map(time => {
        slide.currentTime = time;
        return panel.getBoundingClientRect().top;
      });
      return {offsets, modal:panel.matches(':modal')};
    });
    assert(exitMotion?.modal && exitMotion.offsets[1] > exitMotion.offsets[0] && exitMotion.offsets[1] < 900,
      'Clicking the backdrop slides chat down and keeps the modal lock until the end');
    await page.keyboard.press('t');
    const blockedRoom = await room.boundingBox();
    await page.mouse.click(blockedRoom.x + blockedRoom.width / 2, blockedRoom.y + blockedRoom.height / 2);
    assert.equal(await edge.getAttribute('aria-expanded'), 'false');
    assert.equal(await room.getAttribute('data-fixture-clicked'), null, 'Game remains locked during the exit');
    await chat.evaluate(panel => panel.getAnimations().find(a => a.transitionProperty === 'transform').play());
    await chat.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(() => document.activeElement.dataset.panel), 'chat');
    await room.click({position: {x: 20, y: 20}});
    assert.equal(await room.getAttribute('data-fixture-clicked'), 'true', 'Room input resumes after close');
    assert(Math.abs(await mapWidth() - fullWidth) < 2);
    await page.evaluate(() => markChatUnread({playerId: 'fixture-other'}));
    assert.equal(await page.locator('#chat-badge').innerText(), '1');
    await dock.click();
    assert(await page.locator('#chat-badge').evaluate(node => node.hidden));
    assert.equal(await page.locator('#chat-input').inputValue(), 'Unsent fixture draft');
    await page.locator('.chat-close').click();
    await chat.waitFor({state:'hidden'}); await checkDockGeometry(false);
    await page.locator('.room-cell.current').click();
    await page.locator('.interior-walk-surface').press('c');
    assert(await page.locator('#chat-panel').isVisible());
    await page.keyboard.press('Escape');
    await chat.waitFor({state:'hidden'});
    assert(await page.locator('#room-interior').isVisible(), 'Escape closes chat before the current room');
    assert(await page.evaluate(() => document.activeElement.matches('.interior-walk-surface')));
    const distantExit = page.locator('.interior-object[data-action="exit"]:not(.is-near)').first();
    await distantExit.click();
    await page.getByText('Invalid room or player', {exact: true}).waitFor();
    assert.equal(await page.locator('.interior-hint').textContent(), 'Click to walk', 'A rejected approach clears the walking status');
    await page.locator('.interior-goal').waitFor({state: 'hidden'});
    await page.keyboard.press('Escape');
    assert(await page.locator('#room-interior').isHidden());
    assert(await page.locator('#screen-game').evaluate(node => node.classList.contains('active')));
    await edge.click(); await page.locator('#players-tab').focus();
    await page.keyboard.press('Escape');
    assert.equal(await edge.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.panel), 'console');
    await edge.click(); await page.setViewportSize({width: 768, height: 900});
    await page.waitForFunction(() => document.getElementById('side-panel').inert);
    await page.setViewportSize({width: 1440, height: 900});
    await page.waitForFunction(() => !document.getElementById('side-panel').inert);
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
    await dock.click();
    await checkDockGeometry(true);
    assert.equal(await page.locator('#chat-panel').evaluate(node => node.getAnimations().length), 0);
    await page.keyboard.press('Escape');
    assert(await chat.isHidden(), 'Reduced motion also skips the exit slide');
    await dock.click();
    await page.evaluate(() => showScreen('screen-meeting'));
    assert(await page.locator('#chat-panel').isHidden(), 'Changing phase dismisses the modal');
    assert(await page.locator('#screen-meeting').evaluate(node => node === document.activeElement));
    assert.deepEqual(errors, []);
    console.log('PASS: Mission reflow at five widths; animated chat entry and exit; background locked during closing; larger bubbles, aligned buttons, focus wrap, Escape, draft, unread, Latin timestamps, phase changes, reduced motion and rejected room approaches');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
