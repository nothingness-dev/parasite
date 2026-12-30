const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const { MAPS, TASKS } = require(path.join(process.cwd(), 'server', 'utils', 'Constants'));

const previewDir = path.join(os.tmpdir(), 'parasite-evidence-preview');
fs.mkdirSync(previewDir, { recursive: true });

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

async function seedEvidenceFixture(page) {
  await page.evaluate(({ spec, tasks }) => {
    const crew = Array.from({ length: 5 }, (_, i) => ({
      id: i === 0 ? 'self' : 'p' + i,
      name: i === 0 ? 'Nova' : 'Crew' + i,
      look: '5243',
      crewSeat: i,
      currentRoom: 'Lab',
      isAlive: true,
    }));
    Object.assign(G, {
      playerId: 'self',
      roomId: 'EVD01',
      role: 'human',
      variant: 'detective',
      phase: 'gameplay',
      isAlive: true,
      currentRoom: 'Lab',
      players: crew,
      roomPlayers: { Lab: crew },
      tasks: tasks.slice(0, 4),
      completedTasks: [],
      map: { id: 'station_core', ...spec },
      visibleBodies: [],
      doors: {},
      isMoving: false,
      activeSabotage: null,
      clueEvents: [
        { type: 'start', text: 'Round started', t: 0, room: null },
        { type: 'move', text: 'Entered Security', t: 14, room: 'Security' },
        { type: 'camera', text: 'Lab: Crew1 (4s ago) [UNSTABLE SEAL]', t: 38, room: 'Lab' },
        { type: 'sabotage', text: 'Reactor alert triggered', t: 62, room: 'Reactor' },
        { type: 'claim', text: 'Crew2 says Reactor is clear', t: 84, room: null },
      ],
    });
    showScreen('screen-game');
  }, { spec: MAPS.station_core, tasks: TASKS });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.evaluate(() => {
    window.RoomExplorer?.close?.(false);
    renderStationMap();
    updateHUD();
    updateTaskBar();
    renderActionBar();
    updateTaskPanel();
    renderClueFeed();
  });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

(async () => {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'parasite-ev-'));
  const child = spawn(process.execPath, [path.join(process.cwd(), 'server.js')], {
    env: { ...process.env, PORT: String(port), PARASITE_DATA_DIR: dataDir, PARASITE_WORKERS: '1' },
    stdio: 'ignore',
  });
  const url = `http://127.0.0.1:${port}`;
  let browser;
  try {
    await waitFor(url);
    browser = await chromium.launch();

    // 1. Desktop behavior, keyboard navigation, details, focus-on-map, and meeting brief clues
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof socket !== 'undefined' && socket.connected && typeof G !== 'undefined' && typeof renderClueFeed === 'function');
    await seedEvidenceFixture(page);

    await page.keyboard.press('q');
    await page.waitForSelector('#evidence-overlay.is-open');

    // Zero typing, zero dropdowns, zero legacy buttons
    assert.equal(await page.locator('#evidence-drawer input, #evidence-drawer textarea, #evidence-drawer select').count(), 0);
    assert.equal(await page.locator('#open-notes, #field-notes').count(), 0);
    const nonRowButtons = await page.locator('#evidence-drawer button:not(.clue-feed-toggle):not(.clue-focus-map)').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') || e.textContent.trim()));
    assert.deepEqual(nonRowButtons, ['Close evidence', 'All', 'Key', 'Here']);

    // Default order is newest-first
    const allTexts = await page.locator('#clue-feed-list .clue-feed-text').allInnerTexts();
    assert.equal(allTexts[0], 'Crew2 says Reactor is clear');
    assert.equal(allTexts[allTexts.length - 1], 'Round started');

    // Summary line is accurate
    const summary = await page.locator('#clue-feed-summary').innerText();
    assert.match(summary, /3 key clues · Latest: Claim \(1:24\)/);

    // Keyboard tab switching: All -> Key -> Here
    await page.locator('#evidence-tab-all').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'evidence-tab-key');
    const keyTexts = await page.locator('#clue-feed-list .clue-feed-text').allInnerTexts();
    assert.deepEqual(keyTexts, [
      'Crew2 says Reactor is clear',
      'Reactor alert triggered',
      'Lab: Crew1 (4s ago) [UNSTABLE SEAL]',
    ]);

    // Expand claim (no room -> NO Focus on map button, honest Station-wide + unverified)
    const claimToggle = page.locator('#clue-feed-list .clue-feed-toggle').first();
    await claimToggle.click();
    assert.equal(await claimToggle.getAttribute('aria-expanded'), 'true');
    const claimDetail = page.locator('#clue-feed-list .clue-feed-item').first().locator('.clue-feed-detail');
    const claimDetailText = await claimDetail.innerText();
    assert.match(claimDetailText, /Crew statement — unverified/);
    assert.match(claimDetailText, /Station-wide/);
    assert.match(claimDetailText, /1:24/);
    assert.equal(await claimDetail.locator('.clue-focus-map').count(), 0);

    // Expand private camera clue in Lab -> shows Private sensor + Focus on map
    const camRow = page.locator('#clue-feed-list .clue-feed-item[data-type="camera"]');
    await camRow.locator('.clue-feed-toggle').click();
    const camDetailText = await camRow.locator('.clue-feed-detail').innerText();
    assert.match(camDetailText, /Private sensor — visible only to you/);
    assert.match(camDetailText, /Lab/);
    assert.match(camDetailText, /Camera/);
    assert.equal(await camRow.locator('.clue-focus-map').count(), 1);
    await page.screenshot({ path: path.join(previewDir, 'evidence-desktop-1440x900.png') });

    // Switch to Here -> updates live when G.currentRoom changes
    await page.locator('#evidence-tab-key').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'evidence-tab-here');
    assert.deepEqual(await page.locator('#clue-feed-list .clue-feed-text').allInnerTexts(), [
      'Lab: Crew1 (4s ago) [UNSTABLE SEAL]',
    ]);
    await page.evaluate(() => {
      G.currentRoom = 'Security';
      renderStationMap();
    });
    await page.waitForTimeout(80);
    assert.deepEqual(await page.locator('#clue-feed-list .clue-feed-text').allInnerTexts(), [
      'Entered Security',
    ]);

    // Switch back to All, expand Reactor, click Focus on map -> closes drawer & focuses Reactor cell
    await page.locator('#evidence-tab-all').click();
    const reactorRow = page.locator('#clue-feed-list .clue-feed-item[data-type="sabotage"]');
    await reactorRow.locator('.clue-feed-toggle').click();
    await reactorRow.locator('.clue-focus-map').click();
    await page.waitForTimeout(80);
    assert.equal(await page.evaluate(() => document.getElementById('evidence-overlay').hidden), true);
    assert.equal(await page.evaluate(() => document.activeElement?.dataset?.room), 'Reactor');

    // Meeting quick-quote auto-populates from Key clues without manual starring
    await page.evaluate(() => showScreen('screen-meeting'));
    await page.waitForSelector('#brief-clues');
    const quoteOptions = await page.locator('#brief-clues option').allInnerTexts();
    assert.deepEqual(quoteOptions, [
      'Quote an observation…',
      'Crew2 says Reactor is clear',
      'Reactor alert triggered',
      'Lab: Crew1 (4s ago) [UNSTABLE SEAL]',
    ]);
    await ctx.close();

    // 2. Responsive & large text overflow checks (390x844, 320x568)
    for (const [w, h, large, shotName] of [
      [390, 844, false, 'evidence-mobile-390x844.png'],
      [320, 568, true, 'evidence-mobile-320x568-large.png'],
    ]) {
      const mCtx = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: 'reduce' });
      const mPage = await mCtx.newPage();
      await mPage.goto(url, { waitUntil: 'domcontentloaded' });
      await mPage.waitForFunction(() => typeof socket !== 'undefined' && socket.connected && typeof G !== 'undefined' && typeof renderClueFeed === 'function');
      await seedEvidenceFixture(mPage);
      if (large) await mPage.evaluate(() => { document.documentElement.dataset.large = 'on'; });
      await mPage.click('#btn-evidence');
      await mPage.waitForSelector('#evidence-overlay.is-open');
      await mPage.locator('#clue-feed-list .clue-feed-toggle').first().click();
      const overflow = await mPage.evaluate(() => {
        const d = document.getElementById('evidence-drawer');
        return d.scrollWidth - d.clientWidth;
      });
      assert(overflow <= 1, `Horizontal overflow at ${w}x${h} (large=${large}): ${overflow}px`);
      await mPage.screenshot({ path: path.join(previewDir, shotName) });
      await mCtx.close();
    }

    console.log('PASS evidence-drawer (desktop, mobile 390x844, narrow 320x568 large)');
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
