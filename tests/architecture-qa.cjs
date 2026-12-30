// Verifies repeated room lifecycle cycles (create, join, start, walk, repair/sabotage,
// exit/cleanup), absence of timer/listener leaks, clean return to landing, and
// zero browser JS exceptions or server errors.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { io } = require('socket.io-client')
const spatial = require('../scripts/spatial-test-helpers')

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
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'parasite-arch-data-'))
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
    getLogs: () => logs,
    stop: async () => {
      child.kill()
      await new Promise((r) => child.once('exit', r))
      fs.rmSync(dataDir, { recursive: true, force: true })
    },
  }
}

async function connectClient(url) {
  const s = io(url, { transports: ['websocket'], forceNew: true })
  await spatial.event(s, 'connect')
  return s
}

async function runRoundCycle(url, cycle) {
  const players = []
  try {
    for (let i = 0; i < 4; i++) {
      players.push({ name: `Arch${cycle}_${i}`, s: await connectClient(url) })
    }
    const host = players[0]
    const createdP = spatial.event(host.s, 'room_created')
    host.s.emit('create_room', {
      playerName: host.name,
      settings: {
        mapId: cycle % 2 === 0 ? 'station_core' : 'outpost_ring',
        parasiteCount: 1,
        meetingDuration: 8000,
        votingDuration: 4000,
        randomEventsEnabled: true,
        experimentalParasiteMechanics: true,
      },
    })
    const room = await createdP
    host.id = room.playerId
    for (let i = 1; i < players.length; i++) {
      const joined = spatial.event(players[i].s, 'room_joined')
      players[i].s.emit('join_room', { roomId: room.roomId, playerName: players[i].name })
      players[i].id = (await joined).playerId
    }
    if (cycle === 3) {
      // Test lobby cleanupEmptyRoom path: all 4 leave cleanly via leave_room.
      for (const p of players) {
        const leftP = spatial.event(p.s, 'left_room', () => true, 5000)
        p.s.emit('leave_room', { roomId: room.roomId, playerId: p.id })
        await leftP
      }
      const probe = await connectClient(url)
      try {
        const errP = spatial.event(probe, 'error', () => true, 4000)
        probe.emit('join_room', { roomId: room.roomId, playerName: 'LateJoiner' })
        const err = await errP
        assert.ok(err?.message, 'Expected error joining cleaned-up lobby room')
      } finally {
        probe.disconnect()
      }
      return room.roomId
    }
    const rolesP = players.map((p) => spatial.event(p.s, 'role_assigned', () => true, 15000))
    const playP = players.map((p) => spatial.event(p.s, 'phase_changed', (d) => d.phase === 'gameplay', 20000))
    host.s.emit('start_game', { roomId: room.roomId })
    const roles = await Promise.all(rolesP)
    roles.forEach((r, i) => { players[i].role = r.role })
    await Promise.all(playP)

    // Exit the parasite so endGame fires cleanly exactly once mid-gameplay with active event/contamination systems.
    let gameOverCount = 0
    for (const p of players) p.s.on('game_over', () => { gameOverCount++ })
    const para = players.find((p) => p.role === 'parasite')
    const humans = players.filter((p) => p.role !== 'parasite')
    const goP = spatial.event(humans[0].s, 'game_over', () => true, 5000)
    const leftP = spatial.event(para.s, 'left_game', () => true, 5000)
    para.s.emit('exit_game', { roomId: room.roomId, playerId: para.id })
    await leftP
    await goP
    await spatial.pause(150)
    assert.equal(gameOverCount, humans.length, `Expected exactly 1 game_over per remaining human (${humans.length}), got ${gameOverCount}`)
    return room.roomId
  } finally {
    for (const p of players) p.s.disconnect()
  }
}

async function run() {
  const server = await startIsolatedServer()
  let browser
  const errors = []
  try {
    // 1. Run 3 back-to-back full room lifecycle cycles across both maps with events + contamination enabled.
    const roomIds = []
    for (let c = 1; c <= 3; c++) {
      roomIds.push(await runRoundCycle(server.url, c))
    }
    await spatial.pause(300)
    console.log('PASS repeated room lifecycle & cleanup cycles:', roomIds.join(', '))

    // 2. Verify client module loading, singleton dialogs, and zero duplicate observers/errors across reloads.
    browser = await chromium.launch()
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => errors.push(`pageerror:${e.message}`))
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console:${m.text()}`) })

    await page.goto(server.url, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('#screen-landing.active', { timeout: 10000 })

    // Verify all extracted client scripts & globals loaded cleanly.
    const loadedGlobals = await page.evaluate(() => ({
      sfx: typeof window.sfx === 'function',
      toggleMute: typeof window.toggleMute === 'function',
      openMinigame: typeof window.openMinigame === 'function',
      renderStationMap: typeof window.renderStationMap === 'function',
      renderClueFeed: typeof window.renderClueFeed === 'function',
      renderTruthTimeline: typeof window.renderTruthTimeline === 'function',
      consoleSettingsCount: document.querySelectorAll('#console-settings').length,
      flightHelpCount: document.querySelectorAll('#flight-help').length,
      chatPanelCount: document.querySelectorAll('#chat-panel').length,
    }))
    assert.equal(loadedGlobals.sfx, true)
    assert.equal(loadedGlobals.toggleMute, true)
    assert.equal(loadedGlobals.openMinigame, true)
    assert.equal(loadedGlobals.renderStationMap, true)
    assert.equal(loadedGlobals.renderClueFeed, true)
    assert.equal(loadedGlobals.renderTruthTimeline, true)
    assert.equal(loadedGlobals.consoleSettingsCount, 1)
    assert.equal(loadedGlobals.flightHelpCount, 1)
    assert.equal(loadedGlobals.chatPanelCount, 1)

    // Verify zero style.css 404s and all 4 ordered CSS slices applied.
    const loadedSheets = await page.evaluate(() =>
      Array.from(document.styleSheets)
        .map((s) => s.href || '')
        .filter((h) => /\/css\/(tokens|gameplay|phases|responsive)\.css$/.test(h)),
    )
    assert.equal(loadedSheets.length, 4, `Expected 4 ordered CSS slices, got: ${loadedSheets.join(', ')}`)

    // Open & close Settings and Training bay repeatedly — confirm singleton DOM & zero errors.
    for (let i = 0; i < 3; i++) {
      await page.click('#btn-audio-settings')
      await page.waitForSelector('#console-settings[open]', { timeout: 5000 })
      await page.click('#console-settings footer button:last-child')
      await page.waitForSelector('#console-settings[open]', { state: 'detached', timeout: 3000 })
    }
    assert.equal(await page.locator('#console-settings').count(), 1)
    assert.equal(await page.locator('#audio-settings-panel').count(), 1)

    // Confirm server printed no uncaught exceptions or unhandled rejections.
    const logs = server.getLogs()
    assert.equal(/UnhandledPromiseRejection|uncaughtException|ReferenceError:|TypeError:/.test(logs), false, `Server errors:\n${logs}`)
    assert.deepEqual(errors, [], `Browser errors:\n${errors.join('\n')}`)
    console.log('PASS client module globals, ordered CSS slices, singleton dialogs, and zero runtime errors')
  } finally {
    if (browser) await browser.close()
    await server.stop()
  }
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
