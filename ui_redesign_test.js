const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const { TASKS } = require('./server/utils/Constants');
const URL = process.env.TEST_SERVER_URL || 'http://localhost:3000';
const desktopOnly = process.env.UI_DESKTOP_ONLY === '1';
const fixtureViewport = desktopOnly ? {width:1440,height:992} : {width:390,height:844};
const output = process.env.UI_SCREENSHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'parasite-ui-'));
fs.mkdirSync(output, { recursive: true });
const errors = [];
const contrastFailures = [];
let browser;
let checks = 0;
function pass(message) { checks++; console.log(`PASS ${message}`); }
async function shot(page, name) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  if (name === 'vote-result') {
    const frame = await page.locator('.results-inner').boundingBox();
    const actions = await page.locator('.results-return-actions').boundingBox();
    assert(actions.y >= frame.y && actions.y + actions.height <= frame.y + frame.height, 'Result actions must stay inside their panel');
    pass('Result actions stay inside the verdict panel');
  }
  if (name === 'gameplay-desktop') {
    assert(await page.locator('#btn-actions').isVisible(), 'Actions has a visible trigger');
    assert(await page.locator('#btn-pause').isHidden(), 'The mission menu is grouped inside Actions');
    assert(await page.locator('#evidence-overlay').evaluate(n => n.hidden), 'Evidence should be closed by default');
    assert(await page.locator('#btn-evidence').isVisible());
    pass('Consolidated menu aligns; Evidence is available on demand without occupying the map');
  }
  if (name === 'gameover') await page.waitForTimeout(1500);
  contrastFailures.push(...await page.evaluate(label => {
    const rgb = color => { const parts = color.match(/[\d.]+/g)?.map(Number) || [0,0,0]; return [...parts.slice(0,3), parts[3] ?? 1]; };
    const blend = (front, back) => front.slice(0,3).map((value,i) => value * front[3] + back[i] * (1-front[3])).concat(1);
    const light = color => color.slice(0,3).map(c => { const v=c/255; return v<=.04045 ? v/12.92 : ((v+.055)/1.055)**2.4; }).reduce((total,c,i)=>total+c*[.2126,.7152,.0722][i],0);
    const failures=[];
    for (const node of document.querySelectorAll('body *')) {
      if (!Array.from(node.childNodes).some(child => child.nodeType===3 && child.textContent.trim())) continue;
      if (!node.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) || node.closest('[inert],button:disabled')) continue;
      const rect=node.getBoundingClientRect();
      if (!rect.width || !rect.height || rect.bottom<0 || rect.top>innerHeight) continue;
      const chain=[]; for(let parent=node;parent;parent=parent.parentElement) chain.unshift(parent);
      let background=[18,22,21,1];
      for(const parent of chain) background=blend(rgb(getComputedStyle(parent).backgroundColor),background);
      const segment=node.closest('.seg-sliding button');
      const selection=segment?.parentElement.querySelector('.seg-selection');
      if(selection?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) {
        const surface=selection.getBoundingClientRect(), x=rect.left+rect.width/2, y=rect.top+rect.height/2;
        if(x>=surface.left&&x<=surface.right&&y>=surface.top&&y<=surface.bottom)
          background=blend(rgb(getComputedStyle(selection).backgroundColor),background);
      }
      const style=getComputedStyle(node), foreground=blend(rgb(style.color),background);
      const a=light(foreground),b=light(background), ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
      const large=parseFloat(style.fontSize)>=24 || (parseFloat(style.fontSize)>=18.66 && Number(style.fontWeight)>=700);
      if(ratio<(large?3:4.5)) failures.push(`${label}: ${node.textContent.trim().slice(0,45)} (${ratio.toFixed(2)}:1)`);
    }
    return failures;
  }, name));
  await page.screenshot({ path: path.join(output, `${name}.png`), fullPage: true, style: '#toast-container { visibility: hidden; }' });
}
async function fits(page, label) {
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label} overflows horizontally`);
  const clipped = await page.locator('.screen.active .room-cell').evaluateAll(nodes => nodes.filter(n => {
    const r = n.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth;
  }).length);
  assert.equal(clipped, 0, `${label} clips room controls`);
  const overlapCount = await page.locator('.screen.active .room-cell').evaluateAll(nodes => {
    let overlaps = 0;
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i].getBoundingClientRect(), b = nodes[j].getBoundingClientRect();
      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) overlaps++;
    }
    return overlaps;
  });
  assert.equal(overlapCount, 0, `${label} overlaps room controls`);
  pass(`${label}: no horizontal overflow, clipped or overlapping room buttons`);
}
async function newPage(reducedMotion = 'reduce') {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(URL);
  await page.waitForFunction(() => socket.connected);
  return page;
}
(async () => {
  browser = await chromium.launch({ headless: true });
  const host = await newPage();
  await shot(host, 'entry-desktop');
  await fits(host, 'Desktop entry');
  await host.locator('#btn-audio-settings').click();
  for (const theme of ['spore','cinder']) {
    await host.locator('#theme-select').selectOption(theme);
    assert.equal(await host.evaluate(() => document.documentElement.dataset.theme), theme);
    await shot(host, `entry-${theme}`);
  }
  await host.reload();
  await host.waitForFunction(() => socket.connected);
  assert.equal(await host.evaluate(() => document.documentElement.dataset.theme), 'cinder');
  await host.locator('#btn-audio-settings').click();
  await host.locator('#theme-select').selectOption('abyss');
  await host.keyboard.press('Escape');
  pass('All three dark habitat palettes switch through Settings and persist after refresh');
  await host.getByRole('button', { name: 'How to play', exact: true }).click();
  assert(await host.locator('#screen-how').isVisible());
  await host.locator('#screen-how .btn-block').click();
  await host.locator('#screen-landing .btn-primary').click();
  await host.locator('#btn-create-room').click();
  assert.match(await host.locator('#create-feedback').innerText(), /2–20/);
  await host.locator('#create-name').fill('Quarantine Lead');
  await host.locator('#seg-map [data-v=outpost_ring]').click();
  if (!await host.locator('.advanced-settings').first().evaluate(node => node.open)) {
    await host.locator('.advanced-settings summary').first().click();
  }
  await host.locator('#create-discussion').fill('10');
  await host.locator('#create-voting').fill('5');
  await shot(host, 'create-room');
  await host.locator('#btn-create-room').click();
  await host.waitForSelector('#screen-lobby.active');
  assert(await host.locator('#btn-start-round').isDisabled());
  const code = await host.locator('#lobby-room-code').innerText();
  const pages = [host];
  for (const name of ['Station Medic', 'Maintenance', 'Field Analyst']) {
    const page = await newPage();
    await page.locator('#screen-landing .btn-ghost').first().click();
    await page.locator('#join-code').fill(code.toLowerCase());
    await page.locator('#join-name').fill(name);
    await page.locator('#btn-join-room').click();
    await page.waitForSelector('#screen-lobby.active');
    pages.push(page);
  }
  await host.waitForFunction(() => G.players.length === 4);
  await host.locator('#lobby-settings-editor summary').click();
  await host.locator('#lobby-parasites').selectOption('2');
  await host.waitForFunction(() => G.settings.parasiteCount === 2);
  assert(await host.locator('#btn-start-round').isDisabled());
  assert.match(await host.locator('#start-hint').textContent(), /4\/5/);
  await host.locator('#lobby-parasites').selectOption('auto');
  await host.waitForFunction(() => G.settings.parasiteCount === null);
  assert(await host.locator('#btn-start-round').isEnabled());
  await host.locator('#lobby-kill').fill('10');
  await host.locator('#lobby-kill').press('Tab');
  await host.waitForFunction(() => G.settings.killCooldown === 10000);
  await pages[1].waitForFunction(() => G.settings.killCooldown === 10000);
  await host.locator('#lobby-settings-editor summary').click();
  await host.locator('.btn-copy').click();
  await shot(host, 'lobby');
  pass('Entry: help, invalid name, creation, lowercase room code, four joins, host settings, copy, start eligibility');
  await host.locator('#btn-start-round').click();
  await host.waitForSelector('#screen-role.active');
  await host.waitForFunction(() => G.role !== null);
  await shot(host, 'role-reveal');
  await host.waitForSelector('#screen-game.active', { timeout: 12000 });
  const roles = await Promise.all(pages.map(page => page.evaluate(() => ({ role: G.role, variant: G.variant }))));
  const human = pages[roles.findIndex(role => role.role === 'human')];
  const parasite = pages[roles.findIndex(role => role.role === 'parasite')];
  await human.waitForFunction(() => G.taskProgress.total > 0);
  const taskAssignments = await Promise.all(pages.map(page => page.evaluate(() => G.role === 'human' ? G.tasks.map(task => task.minigame) : null)));
  for (const assigned of taskAssignments.filter(Boolean)) assert.equal(new Set(assigned).size, assigned.length, 'Each human should receive distinct task types');
  pass('Human task lists do not repeat the same operation');
  await human.waitForSelector('#room-interior:not([hidden])');
  assert.deepEqual(await human.locator('#room-interior').boundingBox(),{x:0,y:0,...human.viewportSize()});
  await shot(human, 'walk-desktop');
  await human.locator('.map-key').click();
  await shot(human, 'gameplay-desktop');
  await fits(human, 'Desktop gameplay');
  assert.equal(await human.locator('.room-cell').count(), 6);
  assert(await human.locator('.room-cell.unreachable').count() > 0);
  assert.equal(await human.locator('.rc-code, .rc-occ, .map-instruction').count(), 0);
  assert.match(await human.locator('.map-privacy-note').innerText(), /shown in your room only/);
  assert.equal(await human.locator('.room-cell[aria-current="location"]').count(), 1);
  await human.emulateMedia({ reducedMotion: 'no-preference' });
  await human.locator('#btn-evidence').click();
  await human.waitForSelector('#evidence-overlay.is-open');
  const evidenceOverlay = human.locator('#evidence-overlay');
  const evidenceDrawer = human.locator('#evidence-drawer');
  await evidenceDrawer.evaluate(async node => {
    await Promise.all(node.getAnimations().map(animation => animation.finished));
  });
  const evidence = await evidenceDrawer.boundingBox();
  const viewport = human.viewportSize();
  assert.deepEqual(await evidenceOverlay.boundingBox(), { x: 0, y: 0, ...viewport }, 'The animated Evidence overlay should cover the viewport');
  assert(evidence.x === 16 && evidence.y === 16 && evidence.x + evidence.width <= viewport.width &&
    evidence.y + evidence.height <= viewport.height, 'The animated Evidence drawer should settle inside the viewport');
  assert.equal(await human.locator('#screen-game').evaluate(node => node.scrollLeft), 0, 'Opening Evidence should not scroll the map sideways');
  assert.equal(await human.evaluate(() => document.activeElement.id), 'btn-close-evidence');
  assert.equal(await human.locator('#evidence-drawer input, #evidence-drawer textarea, #evidence-drawer select').count(), 0, 'Simplified Evidence drawer must have zero typing/dropdown inputs');
  assert.equal(await human.locator('#open-notes, #field-notes').count(), 0, 'Manual Notes dialog must be removed from Evidence');
  assert.deepEqual(await human.locator('#clue-feed-tabs [role="tab"]').allInnerTexts(), ['All', 'Key', 'Here']);
  for (const expectedId of ['evidence-tab-all', 'evidence-tab-key', 'evidence-tab-here']) {
    await human.keyboard.press('Tab');
    if (expectedId === 'evidence-tab-all') {
      assert.equal(await human.evaluate(() => document.activeElement.id), 'evidence-tab-all');
      await human.keyboard.press('ArrowRight');
      assert.equal(await human.evaluate(() => document.activeElement.id), 'evidence-tab-key');
      await human.keyboard.press('ArrowRight');
      assert.equal(await human.evaluate(() => document.activeElement.id), 'evidence-tab-here');
      await human.keyboard.press('ArrowLeft');
      await human.keyboard.press('ArrowLeft');
      assert.equal(await human.evaluate(() => document.activeElement.id), 'evidence-tab-all');
      break;
    }
  }
  await human.keyboard.press('Tab');
  assert.equal(await human.evaluate(() => document.activeElement.id), 'clue-feed-list');
  const firstToggle = human.locator('.clue-feed-toggle').first();
  if (await firstToggle.count() > 0) {
    await human.keyboard.press('Tab');
    assert.equal(await firstToggle.evaluate(n => n === document.activeElement), true);
    await human.keyboard.press('Enter');
    assert.equal(await firstToggle.getAttribute('aria-expanded'), 'true');
  }
  await shot(human, 'evidence-drawer');
  await human.keyboard.press('Escape');
  await evidenceOverlay.waitFor({ state: 'hidden' });
  assert.equal(await human.evaluate(() => document.activeElement.id), 'btn-evidence');
  await human.keyboard.press('q');
  await human.waitForSelector('#evidence-overlay.is-open');
  await human.locator('.evidence-backdrop').click({position:{x:1000,y:400}});
  await evidenceOverlay.waitFor({ state: 'hidden' });
  await human.emulateMedia({ reducedMotion: 'reduce' });
  pass('Animated Evidence drawer opens within the viewport without scrolling the map, traps focus, and closes with Escape/backdrop');
  await human.locator('#btn-actions').click();
  await human.locator('#btn-pause').click();
  await human.locator('#btn-audio-settings').click();
  await human.locator('#volume-track').focus();
  await human.keyboard.press('Home');
  assert.equal(await human.locator('#volume-track').getAttribute('aria-valuenow'), '0');
  await human.keyboard.press('End');
  await human.locator('#btn-reduced-audio').click();
  await human.keyboard.press('Escape');
  await human.locator('#screen-pause .btn-primary').click();
  await human.waitForFunction(()=>document.querySelectorAll('#toast-container .toast').length===0,null,{timeout:5000});
  await human.keyboard.press('m');
  await human.keyboard.press('m');
  assert(await human.locator('#action-feedback').isVisible());
  assert.equal(await human.locator('#toast-container .toast').count(), 0);
  pass('Routine audio feedback stays in the action dock without covering the map');
  if(await human.locator('.map-key').isVisible())await human.locator('.map-key').click();
  const fullMapWidth = (await human.locator('.station-wrap').boundingBox()).width;
  const fullNavBox = await human.locator('.hud-tabs').boundingBox();
  await human.locator('.hud-tab[data-panel=console]').click();
  await human.waitForTimeout(320);
  assert(Math.abs((await human.locator('.station-wrap').boundingBox()).width - fullMapWidth) <= 1);
  assert(await human.locator('#side-panel').isVisible());
  assert.deepEqual(await human.locator('.hud-tabs').boundingBox(), fullNavBox, 'Opening the console must preserve launcher geometry');
  assert.equal(await human.locator('.station-wrap').evaluate(n => !!n.closest('[inert]')), false);
  await shot(human, 'tasks-sidebar');
  await human.locator('#players-tab').click();
  await shot(human, 'crew-sidebar');
  await human.locator('.hud-tab[data-panel=chat]').click();
  assert.equal(await human.locator('.hud-tab[data-panel=chat]').getAttribute('aria-expanded'), 'true');
  assert.equal(await human.locator('.hud-tab[data-panel=console]').getAttribute('aria-expanded'), 'false');
  assert.equal(await human.getByRole('dialog', {name:'Communications'}).count(), 1);
  assert.equal(await human.locator('#side-panel').getAttribute('aria-hidden'), 'true');
  await human.locator('#chat-input').fill('Lab observation: maintenance is underway.');
  await human.locator('#chat-input').press('Enter');
  await host.waitForFunction(() => document.getElementById('chat-messages').textContent.includes('maintenance is underway'));
  await shot(human, 'communications');
  await human.locator('.chat-close').click();
  await human.locator('#chat-panel').waitFor({state:'hidden'});
  await human.waitForTimeout(320);
  assert(Math.abs((await human.locator('.station-wrap').boundingBox()).width - fullMapWidth) < 2);
  pass('Right sidebar preserves the map; the modal chat takes over the controls and submits to the real crew');
  const medic = pages[roles.findIndex(role => role.variant === 'medic')];
  if (medic) {
    const medicId = await medic.evaluate(() => G.playerId);
    if(await medic.locator('.map-key').isVisible())await medic.locator('.map-key').click();
    await medic.locator('.room-cell.current').click();
    const nearest=await medic.evaluate(id=>{
      const origin=RoomExplorer.positionOf(id);
      const dist=p=>RoomPaths.distance(origin,RoomExplorer.positionOf(p.id));
      return G.roomPlayers[G.currentRoom].filter(p=>p.id!==id).sort((a,b)=>dist(a)-dist(b))[0].id;
    },medicId);
    await medic.locator(`.interior-person[data-player-id="${nearest}"]`).press('Enter');
    await medic.locator('.interior-context button[data-action="protect"]').click();
    await medic.waitForFunction(() => G.medicUsed);
    assert(await medic.locator('#btn-protect').isDisabled());
    assert.equal(await medic.locator('.action-picker-dialog').count(), 0);
    await medic.getByRole('button', { name: /^Back to .+ map$/i }).click();
  }
  const detective = pages[roles.findIndex(role => role.variant === 'detective')];
  if (detective) {
    await detective.locator('#btn-actions').click();
    await detective.locator('#btn-inspect').press('Enter');
    await detective.waitForFunction(() => G.detectiveUsed);
    assert(await detective.locator('#btn-inspect').isDisabled());
    assert.equal(await detective.locator('.action-picker-dialog').count(), 0);
    if (await detective.locator('#room-interior').isVisible()) await detective.getByRole('button', { name: /^Back to .+ map$/i }).click();
  }
  pass('Medic approaches and protects a nearby player; Detective walks to the room console; both abilities reach the server and lock after use without target lists');
  const beforeRefresh = await human.evaluate(() => ({ role:G.role,variant:G.variant,room:G.currentRoom,medicUsed:G.medicUsed,detectiveUsed:G.detectiveUsed }));
  await human.reload();
  await human.waitForFunction(() => G.phase==='gameplay' && document.getElementById('reconnecting-overlay').classList.contains('hidden'));
  assert.deepEqual(await human.evaluate(() => ({ role:G.role,variant:G.variant,room:G.currentRoom,medicUsed:G.medicUsed,detectiveUsed:G.detectiveUsed })), beforeRefresh);
  await human.waitForFunction(() => (G.roomPlayers[G.currentRoom] || []).some(player => player.id === G.playerId));
  assert.match(await human.locator('#action-feedback').innerText(), /Reconnected/);
  assert.equal(await human.locator('#toast-container .toast').count(), 0);
  pass('Browser refresh restores the role, location and consumed abilities');
  pass('Live gameplay: map visibility, room rules, audio slider keyboard controls, reduced audio, mute, delivered chat');
  await human.waitForSelector('.map-key');
  await human.locator('.map-key').click();
  for (const width of desktopOnly ? [1024] : [320, 375, 390, 768, 1024]) {
    await human.setViewportSize({ width, height: 844 });
    await fits(human, `Gameplay ${width}px`);
    if (width <= 768) {
      await human.keyboard.press('t');
      assert(await human.locator('#side-panel').evaluate(n => n.classList.contains('open')));
      await human.locator('.panel-tabs [data-panel=players]').click();
      await human.locator('.mobile-panel-header button').focus();
      await human.keyboard.press('Shift+Tab');
      assert.equal(await human.evaluate(() => document.activeElement.id), 'players-tab');
      await human.locator('.mobile-panel-header button').click();
      if (width === 390) {
        await human.locator('#btn-evidence').click();
        await human.waitForSelector('#evidence-overlay.is-open');
        const evidence = await human.locator('#evidence-drawer').boundingBox();
        assert(evidence.x >= 0 && evidence.x + evidence.width <= width);
        await human.keyboard.press('Escape');
        await human.waitForFunction(() => document.getElementById('action-feedback').hidden, null, { timeout: 4000 });
        await shot(human, 'gameplay-mobile');
        pass('Evidence drawer remains accessible in the existing narrow layout');
      }
    }
  }
  await human.setViewportSize({ width: 1440, height: 900 });
  const destination = await human.locator('.room-cell:not(.current):not(:disabled)').first().getAttribute('aria-label');
  await human.locator('.room-cell:not(.current):not(:disabled)').first().press('Enter');
  await human.waitForFunction(label => label.includes(G.currentRoom), destination);
  await human.getByRole('button', { name: /^Back to .+ map$/i }).click();
  await human.locator('#btn-actions').click();
  await human.locator('#btn-pause').click();
  assert.match(await human.locator('#pause-sub').innerText(), /round continues/);
  await human.locator('#screen-pause .btn-primary').click();
  await human.locator('#btn-actions').click();
  await human.locator('#btn-pause').click();
  await human.locator('#btn-exit-game').click();
  await human.locator('#btn-cancel-game-exit').click();
  await human.locator('#screen-pause .btn-primary').click();
  pass('Live gameplay: room movement, local menu, exit confirmation cancellation, mobile Tasks/Crew drawers');
  await parasite.locator('#btn-actions').click();
  await parasite.locator('#btn-sabotage').click();
  await shot(parasite, 'sabotage-selector');
  await parasite.locator('.sab-btn[data-type=reactor]').click();
  await parasite.locator('.sabotage-confirm').press('Enter');
  await human.waitForFunction(() => G.activeSabotage?.type === 'reactor');
  await shot(human, 'reactor-emergency');
  await human.locator('#btn-actions').click();
  await human.locator('#btn-meeting').press('Enter');
  await human.waitForFunction(() => RoomExplorer.canAt('meeting', RoomPaths.actionPoint(RoomPaths.layout(G.currentRoom, G.map.id), 'meeting')));
  await human.locator('.interior-object[data-action="meeting"]').click();
  await human.waitForSelector('#screen-meeting.active');
  const discussion = human.locator('#meeting-messages');
  const observation = 'Discuss the movement records.';
  const reply = 'I was in the reactor.';
  await human.locator('#meeting-chat-input').fill(observation);
  await human.locator('#meeting-chat-input').press('Enter');
  await discussion.getByText(observation, { exact: true }).waitFor();
  const sentAt = await discussion.locator('.chat-time').textContent();
  await human.reload({ waitUntil: 'domcontentloaded' });
  await human.waitForSelector('#screen-meeting.active');
  await discussion.getByText(observation, { exact: true }).waitFor();
  assert.equal(await discussion.locator('.chat-time').textContent(), sentAt);
  await parasite.locator('#meeting-chat-input').fill(reply);
  await parasite.locator('#meeting-chat-input').press('Enter');
  await discussion.getByText(reply, { exact: true }).waitFor();
  assert.deepEqual(await discussion.locator('.chat-text').allTextContents(), [observation, reply]);
  pass('Meeting chat restores the transcript and timestamps after refresh and continues receiving messages');
  await shot(human, 'meeting');
  await human.waitForSelector('#screen-voting.active', { timeout: 15000 });
  await shot(human, 'voting');
  const parasiteId = await parasite.evaluate(() => G.playerId);
  for (const page of pages) {
    if (page === parasite) await page.locator('#btn-skip-vote').click();
    else await page.locator(`.vote-card[data-id="${parasiteId}"]`).click();
    await page.locator('#confirm-vote button').last().click();
  }
  await human.waitForSelector('#screen-results.active', { timeout: 10000 });
  await shot(human, 'vote-result');
  await human.waitForSelector('#screen-gameover.active', { timeout: 12000 });
  assert.match(await human.locator('#gameover-title').innerText(), /HUMANS WIN/);
  assert(await human.locator('.truth-timeline-item').count() > 0);
  await shot(human, 'gameover');
  pass('Live full round: sabotage, emergency discussion, delivered meeting chat, locked votes, ejection, victory, Truth Timeline');

  await human.locator('.event-review summary').click();
  await human.locator('.log-filter select').selectOption('sabotage');
  await human.waitForSelector('.event-review svg');
  await shot(human, 'review-sector');
  const previous = await Promise.all(pages.map(page => page.evaluate(() => G.playerId)));
  for (const page of pages) await page.locator('#btn-rematch').click();
  await Promise.all(pages.map(async page => {
    await page.waitForSelector('#screen-lobby.active', {timeout: 20000});
    const fresh = await page.evaluate(() => [G.playerId, G.role, G.tasks.length, G.clueEvents.length,
      document.querySelectorAll('.truth-timeline-item').length, G.players.length]);
    assert(!previous.includes(fresh[0]));
    assert.deepEqual(fresh.slice(1), [null, 0, 0, 0, 4]);
  }));
  pass('Four clients opt into a fresh lobby with no previous roles, tasks or timeline');

  const fixture = await newPage();
  await fixture.evaluate(() => renderVotingResults({ skipped: true, votes: {}, duration: 0 }));
  await fixture.locator('#btn-view-results').click();
  assert.equal(await fixture.locator('#vote-breakdown').textContent(), 'No votes were cast.');
  assert.match(await fixture.locator('#results-return-text').textContent(), /Waiting for the next phase/);
  assert.equal(await fixture.evaluate(() => G.phase), 'results');
  await fixture.evaluate(() => showScreen('screen-landing'));
  pass('The verdict waits for the server and an empty public tally is labeled correctly');
  const instrumentModes = {};
  await fixture.evaluate(() => {
    window.completeTaskSuccess = () => { window.instrumentComplete = true; };
  });
  await fixture.evaluate(() => {
    openMinigame({id:'cancel', name:'Playback', minigame:'memory'});
    closeMinigame();
    openMinigame({id:'next', name:'Keypad', minigame:'code'});
  });
  await fixture.waitForTimeout(850);
  assert(await fixture.locator('.code-reference').isVisible());
  await fixture.keyboard.press('Escape');
  pass('Cancelling memory playback leaves the next instrument intact');
  for (const task of [...TASKS,{id:'delivery',name:'Seal sample',minigame:'delivery',room:'Lab'}]) {
    const kind = task.minigame;
    const mode = instrumentModes[kind] || kind;
    await fixture.evaluate(({task, mode}) => {
      window.instrumentComplete = false;
      const random = Math.random;
      if (mode === 'memory') Math.random = () => 0;
      try { openMinigame(task); }
      finally { Math.random = random; }
    }, {task, mode});
    const bench=fixture.locator('.workbench');
    if(kind==='delivery'){
      assert(await bench.locator('button').last().isDisabled());
      for(const b of await bench.locator('button').all())await b.click();
    }else if(kind==='cleanse'){
      for(const b of await bench.locator('.bad').all())await b.click();
    }else if(kind==='encrypt'){
      for(const symbol of (await bench.locator('b').textContent()).split(' ').reverse())await bench.getByText(symbol,{exact:true}).click();
    }else if(kind==='calibrate'){
      const goals=(await bench.locator('b').textContent()).split('/');
      for(let i=0;i<2;i++)for(let j=0;j<parseInt(goals[i])/90;j++)await bench.locator('.optic').nth(i).click();
    }else if(kind==='restore'){
      for(let i=0;i<2;i++){
        const count=Number((await bench.locator('b').textContent()).slice(3));
        await bench.locator('input').press('Home');
        for(let j=0;j<count;j++)await fixture.keyboard.press('ArrowRight');
        await bench.locator('button').click();
      }
    }else if (mode === 'wires') {
      for (const color of await fixture.locator('#left-col button').evaluateAll(nodes => nodes.map(n => n.dataset.color))) {
        await fixture.locator(`#left-col [data-color="${color}"]`).click();
        await fixture.locator(`#right-col [data-color="${color}"]`).click();
      }
    } else if (mode === 'memory') {
      await fixture.waitForFunction(() => document.getElementById('mem-status').textContent.startsWith('Repeat'));
      for (let i = 0; i < 4; i++) await fixture.locator('.memory-cell').first().click();
      assert.equal(await fixture.locator('.memory-cell:enabled').count(), 0);
    } else if (mode === 'code') {
      for (const digit of await fixture.locator('.code-reference').innerText()) await fixture.locator(`.key-btn[data-k="${digit}"]`).click();
      await fixture.locator('.key-btn.del').click();
      assert.equal(await fixture.locator('#code-disp').innerText(), (await fixture.locator('.code-reference').innerText()).split('').join(' '));
    } else if (mode === 'stabilize') {
      await fixture.locator('#stab-sl').evaluate(slider => { slider.value = parseFloat(document.getElementById('stab-zone').style.left) + 8; slider.dispatchEvent(new Event('input')); });
      await fixture.locator('#cool-sl').evaluate(slider => {
        slider.value=100-Number(document.getElementById('stab-sl').value);
        slider.dispatchEvent(new Event('input'));
      });
      await fixture.locator('#stab-ok').click();
    } else {
      if(mode==='scan'){
        const pattern=(await fixture.locator('.scan-game output').textContent()).split(' ')[1];
        await fixture.locator('.samples').getByText(pattern,{exact:true}).click();
      }
      if(mode==='reboot')for(const name of ['AUX','BUS','CPU'])await fixture.locator('.breaker').getByText(name).click();
      await fixture.locator(mode === 'scan' ? '#scan-btn' : '#hold-btn').focus();
      await fixture.keyboard.down('Space'); await fixture.waitForTimeout(3300); await fixture.keyboard.up('Space');
    }
    await fixture.waitForFunction(() => window.instrumentComplete);
    await shot(fixture, `instrument-${kind}`);
    await fixture.keyboard.press('Escape');
    assert(await fixture.locator('#minigame-modal').evaluate(n => n.classList.contains('hidden')));
    pass(`${kind} instrument: actual controls reach success, keyboard dismissal works`);
  }
  for (const width of desktopOnly ? [] : [375,390]) {
    await fixture.setViewportSize({ width, height: 844 });
    await fits(fixture, `Entry ${width}px`);
    if (width === 390) await shot(fixture, 'entry-mobile');
  }
  await fixture.setViewportSize(fixtureViewport);
  for (const variant of [null,'medic','engineer','detective','alpha','janitor']) {
    await fixture.evaluate(variant => {
      const role = ['alpha','janitor'].includes(variant) ? 'parasite' : 'human';
      Object.assign(G,{ playerId:'fixture-self',roomId:'FIXTUR',role,variant,isAlive:true,phase:'gameplay',currentRoom:'Lab',medicUsed:false,detectiveUsed:false,janitorUsed:false,killCooldown:0,teammates:[],
        players:[{id:'fixture-self',name:'Fixture Self',isAlive:true,currentRoom:'Lab'},{id:'fixture-other',name:'Fixture Crew',isAlive:true,currentRoom:'Lab'}],
        roomPlayers:{Lab:[{id:'fixture-self',isAlive:true},{id:'fixture-other',isAlive:true}]},visibleBodies:[],tasks:[],map:{id:'outpost_ring',name:'Outpost Ring',adjacency:{Lab:['Reactor','Communications']},vents:[{a:'Lab',b:'Storage'}]}});
      showScreen('screen-game');renderStationMap();renderActionBar();updateTaskPanel();updateHUD();
    }, variant);
    await fits(fixture, `${variant || 'standard human'} ${desktopOnly ? 'desktop' : 'mobile'} action layout`);
  }
  await shot(fixture, desktopOnly ? 'janitor-desktop' : 'janitor-mobile');
  await fixture.setViewportSize({ width:1440, height:900 });
  await fixture.evaluate(() => {
    G.map = { id:'station_core',name:'Station Core',adjacency:Object.fromEntries(ALL_ROOMS.map(room=>[room,ALL_ROOMS.filter(other=>other!==room)])),vents:[] };
    G.role='human';G.variant=null;renderStationMap();renderActionBar();updateTaskPanel();updateHUD();
  });
  await fixture.locator('.map-key').click();
  await fits(fixture, 'Station Core desktop layout');
  await shot(fixture, 'station-core');
  await fixture.setViewportSize(fixtureViewport);
  await fixture.evaluate(() => renderStationMap());
  await fits(fixture, `Station Core ${desktopOnly ? 'desktop' : 'mobile'} layout`);
  await shot(fixture, desktopOnly ? 'station-core' : 'station-core-mobile');
  await fixture.setViewportSize(fixtureViewport);
  await fixture.evaluate(() => { G.isAlive=false; renderActionBar();updateTaskPanel();initDeadOverlay();updateChatConnectionState(); });
  assert.match(await fixture.locator('.ghost-sub').innerText(), /cannot move, work, report or vote/);
  await shot(fixture, desktopOnly ? 'ghost-desktop' : 'ghost-mobile');
  await fixture.setViewportSize({ width:1440,height:900 });
  for (const theme of ['abyss','spore','cinder']) {
    await fixture.evaluate(theme => { setHabitatTheme(theme);G.isAlive=true;G.role='parasite';G.variant='janitor';initDeadOverlay();renderStationMap();renderActionBar();updateTaskPanel(); }, theme);
    await shot(fixture, `habitat-${theme}`);
  }
  pass('Every dark palette covers gameplay surfaces, role controls and enabled text contrast');
  const motion = await newPage('no-preference');
  assert(await motion.evaluate(() => { showScreen('screen-create'); return document.getElementById('screen-create').getAnimations().some(animation => animation.playState === 'running'); }));
  await motion.evaluate(() => openMinigame({ id:'motion-fixture',name:'Membrane instrument',room:'Lab',minigame:'code' }));
  assert(await motion.locator('.modal-box').evaluate(node => node.getAnimations().some(animation => animation.playState === 'running')));
  await motion.locator('#minigame-modal .btn-icon').click();
  await motion.evaluate(() => {
    Object.assign(G,{phase:'gameplay',role:'human',isAlive:true,currentRoom:'Lab',isMoving:true,map:{id:'station_core',name:'Station Core',adjacency:Object.fromEntries(ALL_ROOMS.map(room=>[room,ALL_ROOMS.filter(other=>other!==room)])),vents:[]},movementRoute:{from:'Lab',to:'Reactor',startedAt:Date.now()}});
    showScreen('screen-game');renderStationMap();updateTaskPanel();renderActionBar();
  });
  assert.equal(await motion.locator('.movement-bead').count(), 1);
  const before = await motion.locator('.movement-bead').boundingBox();
  await motion.waitForTimeout(300);
  const after = await motion.locator('.movement-bead').boundingBox();
  assert(Math.hypot(after.x-before.x,after.y-before.y)>1, 'Local movement bead should actually travel');
  assert((await motion.locator('.map-corridor').first().getAttribute('d')).includes('L'), 'Station Core spokes use straight radial paths');
  await motion.evaluate(() => {
    Object.assign(G, { map: { id: 'outpost_ring', name: 'Outpost Ring', adjacency: Object.fromEntries(ALL_ROOMS.map(room => [room, ALL_ROOMS.filter(other => other !== room)])), vents: [] }, movementRoute: { from: 'Reactor', to: 'Lab', startedAt: Date.now() } });
    renderStationMap();
  });
  assert((await motion.locator('.map-corridor:not(.is-bridge)').first().getAttribute('d')).includes('Q'), 'Outpost Ring rim corridors curve symmetrically');
  await shot(motion, 'movement-animation');
  await motion.emulateMedia({ reducedMotion:'reduce' });
  await motion.evaluate(() => renderStationMap());
  assert.equal(await motion.locator('.movement-bead').count(), 0);
  assert.equal(await motion.locator('.modal-box').evaluate(node => node.getAnimations().length), 0);
  pass('Screen and dialog motion runs; a local bead travels along curved tubes; reduced motion removes animation');
  assert.deepEqual([...new Set(contrastFailures)], [], 'Rendered text contrast must meet WCAG AA');
  pass('Rendered text contrast meets WCAG AA across captured screens (disabled controls excluded)');
  assert.deepEqual(errors, [], `Browser exceptions: ${errors.join('; ')}`);
  pass('No browser JavaScript exceptions across all players and instrument fixtures');
  console.log(`${checks} checks passed. Screenshots: ${output}`);
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { await browser?.close(); });
