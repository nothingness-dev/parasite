// Isolated end-to-end verification for separated persisted audio buses,
// unified Settings hub, UI declutter (landing / Training bay / live menu / pause utilities),
// muted-round visual alert captions, keyboard-only round & focus hygiene,
// and desktop/mobile/large-text/high-contrast visual QA screenshots.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { io } = require('socket.io-client')
const spatial = require('../scripts/spatial-test-helpers')

const sheetDir = process.env.SHEET_DIR || ''
if (sheetDir) fs.mkdirSync(sheetDir, { recursive: true })

async function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      srv.close(() => resolve(addr.port))
    })
  })
}

async function waitForServer(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url)
      if (res.ok) return
    } catch {}
    await spatial.pause(150)
  }
  throw new Error('Server did not start at ' + url)
}

async function startIsolatedServer() {
  const port = await freePort()
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'parasite-a11y-data-'))
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(port), PARASITE_DATA_DIR: dataDir, PARASITE_WORKERS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let logs = ''
  child.stdout.on('data', (c) => (logs += c.toString()))
  child.stderr.on('data', (c) => (logs += c.toString()))
  const url = `http://127.0.0.1:${port}`
  try {
    await waitForServer(url)
  } catch (err) {
    child.kill()
    throw new Error(`${err.message}\n${logs}`)
  }
  return {
    url,
    stop: async () => {
      child.kill()
      await new Promise((r) => child.once('exit', r))
      fs.rmSync(dataDir, { recursive: true, force: true })
    },
  }
}

async function saveShot(page, name) {
  if (!sheetDir) return
  await page.screenshot({ path: path.join(sheetDir, name + '.png') })
}

async function connectClient(url) {
  const s = io(url, { transports: ['websocket'], forceNew: true })
  await spatial.event(s, 'connect')
  return s
}

async function run() {
  const server = await startIsolatedServer()
  let browser
  const sockets = []
  const errors = []
  try {
    browser = await chromium.launch()

    // 1. Declutter check on Landing + How to Play (Training bay inside How to Play)
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => errors.push(`pageerror:${e.message}`))
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console:${m.text()}`) })
    await page.goto(server.url, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('#screen-landing.active', { timeout: 10000 })

    const landingTraining = await page.locator('.landing-actions button:has-text("Training bay")').count()
    assert.equal(landingTraining, 0, 'Landing screen must not show duplicate Training bay button')
    await saveShot(page, 'landing-decluttered-desktop')

    // Open unified #console-settings via keyboard, adjust 4 independent channels + contrast/large/captions
    await page.locator('#btn-audio-settings').focus()
    await page.keyboard.press('Enter')
    await page.waitForSelector('#console-settings[open]', { timeout: 5000 })
    await page.waitForSelector('#audio-ch-footsteps', { state: 'visible', timeout: 5000 })
    assert.equal(await page.locator('#audio-ch-equipment').isVisible(), true)
    assert.equal(await page.locator('#audio-ch-ambient').isVisible(), true)
    assert.equal(await page.locator('#audio-ch-danger').isVisible(), true)

    await page.evaluate(() => {
      for (const [id, val] of [
        ['audio-ch-footsteps', '35'],
        ['audio-ch-equipment', '60'],
        ['audio-ch-ambient', '20'],
        ['audio-ch-danger', '90'],
      ]) {
        const el = document.getElementById(id)
        el.value = val
        el.dispatchEvent(new Event('input', { bubbles: true }))
      }
    })
    await saveShot(page, 'settings-audio-desktop')

    // Check mobile 390x844 and narrow 320x568 data-large="on" inside unified settings
    await page.setViewportSize({ width: 390, height: 844 })
    await spatial.pause(150)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false, 'Settings 390px overflow')
    await saveShot(page, 'a11y-settings-mobile-390')

    await page.setViewportSize({ width: 320, height: 568 })
    await page.evaluate(() => { document.documentElement.dataset.large = 'on' })
    await spatial.pause(150)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false, 'Settings 320px large overflow')
    await saveShot(page, 'a11y-settings-mobile-320-large')

    // Restore desktop and verify persistence across reload
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.evaluate(() => { delete document.documentElement.dataset.large })
    await page.keyboard.press('Escape')
    await page.waitForSelector('#console-settings[open]', { state: 'detached', timeout: 5000 }).catch(() => {})
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => !!window.ParasiteAudio?.getChannels, null, { timeout: 10000 })
    const persisted = await page.evaluate(() => window.ParasiteAudio.getChannels())
    assert.deepEqual(persisted, { footsteps: 0.35, equipment: 0.6, ambient: 0.2, danger: 0.9 })
    console.log('PASS independent 4-bus audio sliders persist across reload')

    // Verify Training bay lives cleanly inside How to Play
    await page.locator('#screen-landing button:has-text("How to Play")').click()
    await page.waitForSelector('#screen-how.active:not(.fade-out)', { timeout: 5000 })
    await spatial.pause(450)
    await page.locator('#screen-how button:has-text("Training bay")').scrollIntoViewIfNeeded()
    await spatial.pause(150)
    await saveShot(page, 'how-training-desktop')
    await page.locator('#screen-how button:has-text("Training bay")').click()
    await page.waitForSelector('#drill[open]', { timeout: 5000 })
    assert.equal(await page.locator('#drill button:has-text("Role & vent practice")').isVisible(), true)
    await page.keyboard.press('Escape')
    await page.locator('#screen-how button:has-text("Got It - Back")').click()
    await page.waitForSelector('#screen-landing.active', { timeout: 5000 })
    console.log('PASS Training bay & Role drill consolidated cleanly inside How to Play')

    // 2. Full MUTED + KEYBOARD-ONLY round verification
    await page.keyboard.press('m')
    assert.equal(await page.evaluate(() => window.ParasiteAudio.isMuted()), true, 'M key must mute audio')
    await page.evaluate(() => {
      document.documentElement.dataset.captions = 'on'
      document.documentElement.dataset.contrast = 'on'
      document.documentElement.dataset.large = 'on'
      try { localStorage.setItem('parasite.controls.captions', 'on') } catch {}
    })

    // Start a 4-player room via real host sockets + reconnect human player into keyboard-driven page
    const players = []
    for (const name of ['KeyP0', 'KeyP1', 'KeyP2', 'KeyP3']) {
      players.push({ name, s: await connectClient(server.url) })
    }
    sockets.push(...players.map((p) => p.s))
    const host = players[0]
    const createdP = spatial.event(host.s, 'room_created')
    host.s.emit('create_room', {
      playerName: host.name,
      settings: { mapId: 'station_core', parasiteCount: 1, meetingDuration: 10000, votingDuration: 5000 },
    })
    const room = await createdP
    host.id = room.playerId
    for (let i = 1; i < players.length; i++) {
      const joined = spatial.event(players[i].s, 'room_joined')
      players[i].s.emit('join_room', { roomId: room.roomId, playerName: players[i].name })
      players[i].id = (await joined).playerId
    }
    const rolesP = players.map((p) => spatial.event(p.s, 'role_assigned', () => true, 15000))
    const playP = players.map((p) => spatial.event(p.s, 'phase_changed', (d) => d.phase === 'gameplay', 20000))
    host.s.emit('start_game', { roomId: room.roomId })
    const roles = await Promise.all(rolesP)
    roles.forEach((r, i) => { players[i].role = r.role })
    await Promise.all(playP)

    const human = players.find((p) => p.role === 'human')
    const parasite = players.find((p) => p.role === 'parasite')
    assert.ok(human && parasite)

    await page.evaluate((sess) => {
      localStorage.setItem('parasite_session_v4', JSON.stringify(sess))
    }, { roomId: room.roomId, playerId: human.id })
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('#screen-game.active', { timeout: 15000 })
    await page.evaluate(() => {
      document.documentElement.dataset.captions = 'on'
      document.documentElement.dataset.contrast = 'on'
      document.documentElement.dataset.large = 'on'
      window.ParasiteAudio.setMuted(true)
    })

    // Keyboard-only menu check: H opens streamlined #mission-command-menu
    await page.keyboard.press('h')
    await page.waitForSelector('#mission-actions[open]', { timeout: 5000 })
    const visibleItems = await page.evaluate(() => {
      const menu = document.getElementById('mission-command-menu')
      if (!menu) return []
      return Array.from(menu.querySelectorAll('button')).filter((b) => {
        if (b.hidden || b.classList.contains('hidden')) return false
        const cs = getComputedStyle(b)
        return cs.display !== 'none' && cs.visibility !== 'hidden'
      }).map((b) => b.textContent.trim())
    })
    assert.ok(visibleItems.length <= 8, `Expected streamlined command menu <= 8 items, got ${visibleItems.length}: ${visibleItems.join(', ')}`)
    for (const moved of ['Flight controls', 'Fullscreen', 'Deck & routes', 'Notifications', 'Copy code']) {
      assert.equal(visibleItems.includes(moved), false, `${moved} must live in Mission menu, not live command menu`)
    }
    await saveShot(page, 'menu-decluttered-desktop')

    // Check Escape closes menu and restores valid focus
    await page.keyboard.press('Escape')
    const afterEsc = await page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName)
    assert.notEqual(afterEsc, 'BODY', 'Closing menu with Escape must restore focus to an interactive element')

    // Open Mission menu (#screen-pause) via Escape and verify secondary utilities moved cleanly inside
    await page.keyboard.press('Escape')
    await page.waitForSelector('#screen-pause.active', { timeout: 5000 })
    assert.equal(await page.locator('#pause-utils button:has-text("Flight controls")').isVisible(), true)
    assert.equal(await page.locator('#pause-utils button:has-text("Deck & routes")').isVisible(), true)
    assert.equal(await page.locator('#pause-utils button:has-text("Notifications")').isVisible(), true)
    assert.equal(await page.locator('#pause-utils button:has-text("Copy code")').isVisible(), true)
    await saveShot(page, 'pause-utils-desktop')
    await page.keyboard.press('Escape')
    await page.waitForSelector('#screen-game.active', { timeout: 5000 })

    // Verify typing gameplay keys in chat NEVER triggers shortcuts or moves character
    await page.keyboard.press('c')
    await page.waitForSelector('#chat-panel[open]', { timeout: 5000 })
    await page.locator('#chat-input').focus()
    await page.keyboard.type('wasd m t p q h')
    assert.equal(await page.evaluate(() => window.ParasiteAudio.isMuted()), true, 'Typing m in chat must not toggle mute')
    assert.equal(await page.locator('#evidence-overlay:not([hidden])').count(), 0, 'Typing q in chat must not open evidence')
    await page.keyboard.press('Escape')

    // Verify muted-mode live caption fires during real sabotage!
    const sabPt = spatial.P.actionPoint(spatial.P.layout('Lab', 'station_core'), 'sabotage')
    await spatial.walk(parasite.s, room.roomId, parasite.id, 'Lab', sabPt)
    const trigP = spatial.event(players.find((p) => p.id !== human.id && p.id !== parasite.id).s, 'sabotage_triggered', (d) => d.type === 'reactor', 5000)
    parasite.s.emit('trigger_sabotage', { roomId: room.roomId, playerId: parasite.id, sabotageType: 'reactor' })
    await trigP
    await page.waitForFunction(() => {
      const cap = document.querySelector('.crew-signal')
      return cap && !cap.hidden && /reactor|meltdown|sabotage/i.test(cap.textContent || '')
    }, null, { timeout: 5000 })
    await saveShot(page, 'a11y-contrast-large-desktop')
    console.log('PASS muted round displays live alert captions & high-contrast large-text reactor banner')

    // Complete round via keyboard-only meeting/voting -> game_over
    const otherHuman = players.find((p) => p.role === 'human' && p.id !== human.id)
    const meetPt = spatial.P.actionPoint(spatial.P.layout('Lab', 'station_core'), 'meeting')
    await spatial.walk(otherHuman.s, room.roomId, otherHuman.id, 'Lab', meetPt)
    const voteEvP = spatial.event(otherHuman.s, 'voting_started', () => true, 16000)
    otherHuman.s.emit('call_emergency', { roomId: room.roomId, playerId: otherHuman.id })
    await page.waitForSelector('#screen-meeting.active', { timeout: 6000 })
    const voteEv = await voteEvP
    await page.waitForSelector('#screen-voting.active', { timeout: 6000 })
    const overP = page.evaluate(() => new Promise((res) => socket.once('game_over', res)))
    // Vote out the parasite cleanly (3 votes for parasite vs 1 skip = decisive ejection).
    for (const p of players) {
      if (p.id === human.id) continue
      p.s.emit('submit_vote', {
        roomId: room.roomId,
        playerId: p.id,
        votedPlayerId: p.id === parasite.id ? 'skip' : parasite.id,
        ballotId: voteEv.ballotId,
      })
    }
    const targetCard = page.locator(`#vote-grid .vote-card[data-player-id="${parasite.id}"], #vote-grid button`).filter({ hasText: parasite.name }).first()
    await targetCard.focus()
    await page.keyboard.press('Enter')
    await spatial.pause(200)
    await page.evaluate(() => {
      const dlg = document.getElementById('confirm-vote')
      if (dlg?.open) dlg.querySelector('button.btn-primary, button[data-confirm], button')?.focus()
    })
    await page.keyboard.press('Enter')
    await overP
    await page.waitForSelector('#screen-gameover.active', { timeout: 15000 })
    console.log('PASS keyboard-only + muted full round reached game_over cleanly')

    await ctx.close()
    assert.deepEqual(errors, [], `Browser errors: ${errors.join('; ')}`)
    console.log('ALL AUDIO, ACCESSIBILITY & DECLUTTER TESTS PASSED')
  } finally {
    if (browser) await browser.close()
    for (const s of sockets) s.close()
    await server.stop()
  }
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
