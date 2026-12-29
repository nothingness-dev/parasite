// Isolated verification for group-size balance rules, server-side parasite ratio
// validation, defensive role clamping, balanced lobby preset UI, single-verdict
// victory precedence (eliminated, parity, disconnect grace vs leave, reactor vs task,
// idempotent endGame), and desktop/mobile/large-text lobby screenshots.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { io } = require('socket.io-client')
const Constants = require('../server/utils/Constants')
const TaskSystem = require('../server/systems/TaskSystem')
const RoomManager = require('../server/rooms/RoomManager')
const BalanceRules = require('../public/js/balance-rules')
const spatial = require('../scripts/spatial-test-helpers')

const sheetDir = process.env.SHEET_DIR || ''
if (sheetDir) fs.mkdirSync(sheetDir, { recursive: true })

function testUnitBalanceAndRatio() {
  for (let n = 4; n <= 15; n++) {
    const rec = BalanceRules.recommendedSettings(n)
    assert.equal(rec.parasiteCount, Constants.PARASITE_COUNT[n], `Mismatch for ${n} players`)
    assert.equal(BalanceRules.isValidParasiteRatio(n, rec.parasiteCount), true)
    assert.equal(BalanceRules.isValidParasiteRatio(n, Math.ceil(n / 2)), false)
    assert.equal(BalanceRules.isValidParasiteRatio(n, n), false)
    assert.equal(BalanceRules.isValidParasiteRatio(n, 0), false)
  }

  // Monotonic progression across brackets
  const bSmall = BalanceRules.bracketFor(4)
  const bMed = BalanceRules.bracketFor(7)
  const bLarge = BalanceRules.bracketFor(10)
  const bFull = BalanceRules.bracketFor(13)
  assert.ok(bSmall.taskCount < bMed.taskCount && bMed.taskCount < bLarge.taskCount && bLarge.taskCount < bFull.taskCount)
  assert.ok(bSmall.killCooldownMs > bMed.killCooldownMs && bMed.killCooldownMs > bLarge.killCooldownMs && bLarge.killCooldownMs > bFull.killCooldownMs)
  assert.ok(bSmall.meetingDurationMs < bMed.meetingDurationMs && bMed.meetingDurationMs < bLarge.meetingDurationMs && bLarge.meetingDurationMs < bFull.meetingDurationMs)

  // Defensive TaskSystem.assignRoles upper clamp
  const ts = new TaskSystem()
  const four = [1, 2, 3, 4].map((i) => ({ id: 'p' + i, name: 'P' + i }))
  const clamped = ts.assignRoles(four, 3, true)
  assert.equal(clamped.filter((a) => a.role === 'parasite').length, 1, '4 players with override 3 must clamp to 1 parasite')

  // RoomManager createRoom and updateSettings ratio validation
  const rm = new RoomManager()
  assert.throws(
    () => rm.createRoom('BAD1', { id: 'h1', name: 'Host' }, { maxPlayers: 4, parasiteCount: 2 }),
    /fewer parasites/i,
  )
  rm.createRoom('GOOD', { id: 'h2', name: 'Host' }, { maxPlayers: 5, parasiteCount: 2 })
  assert.throws(() => rm.updateSettings('GOOD', { maxPlayers: 4 }), /fewer parasites/i)
  assert.equal(rm.getSettings('GOOD').maxPlayers, 5, 'Rejected update must leave maxPlayers unchanged')
  assert.throws(() => rm.updateSettings('GOOD', { parasiteCount: 3 }), /fewer parasites/i)
  assert.equal(rm.getSettings('GOOD').parasiteCount, 2, 'Rejected update must leave parasiteCount unchanged')

  console.log('PASS unit balance brackets, ratio validation, TaskSystem clamp and RoomManager atomicity')
}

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
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'parasite-balance-data-'))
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

async function connectClient(url) {
  const s = io(url, { transports: ['websocket'], forceNew: true })
  await spatial.event(s, 'connect')
  return s
}

async function expectError(socket, pattern, action) {
  const p = spatial.event(socket, 'error', () => true, 5000)
  action()
  const err = await p
  assert.match(String(err?.message || ''), pattern, `Expected error matching ${pattern}, got: ${err?.message}`)
}

async function createLobby(url, settings = {}, count = 4) {
  const players = []
  for (let i = 0; i < count; i++) {
    players.push({ name: `Bal${i}`, s: await connectClient(url) })
  }
  const host = players[0]
  const created = spatial.event(host.s, 'room_created')
  host.s.emit('create_room', { playerName: host.name, settings })
  const room = await created
  host.id = room.playerId
  const roomId = room.roomId
  for (let i = 1; i < players.length; i++) {
    const joined = spatial.event(players[i].s, 'room_joined')
    players[i].s.emit('join_room', { roomId, playerName: players[i].name })
    players[i].id = (await joined).playerId
  }
  return { roomId, settings: room.settings, players }
}

async function startRound(lobby) {
  const rolesP = lobby.players.map((p) => spatial.event(p.s, 'role_assigned', () => true, 15000))
  const playP = lobby.players.map((p) => spatial.event(p.s, 'phase_changed', (d) => d.phase === 'gameplay', 20000))
  lobby.players[0].s.emit('start_game', { roomId: lobby.roomId })
  const roles = await Promise.all(rolesP)
  roles.forEach((r, i) => {
    lobby.players[i].role = r.role
    lobby.players[i].room = 'Lab'
  })
  await Promise.all(playP)
}

function trackVerdicts(socket) {
  const tracker = { over: [], explosions: 0 }
  socket.on('game_over', (d) => tracker.over.push(d))
  socket.on('reactor_exploded', () => tracker.explosions++)
  return tracker
}

async function run() {
  testUnitBalanceAndRatio()
  const server = await startIsolatedServer()
  let browser
  const sockets = []
  const errors = []
  try {
    // 1. Server-side lobby update validation
    const valHost = await connectClient(server.url)
    sockets.push(valHost)
    const createdP = spatial.event(valHost, 'room_created')
    valHost.emit('create_room', { playerName: 'ValHost', settings: { maxPlayers: 4 } })
    const valRoom = await createdP
    await expectError(valHost, /fewer parasites/i, () =>
      valHost.emit('update_room_settings', { roomId: valRoom.roomId, settings: { parasiteCount: 2 } }),
    )
    const upOk = spatial.event(valHost, 'room_settings_updated', (d) => d.settings.maxPlayers === 5)
    valHost.emit('update_room_settings', { roomId: valRoom.roomId, settings: { maxPlayers: 5, parasiteCount: 2 } })
    await upOk
    await expectError(valHost, /fewer parasites/i, () =>
      valHost.emit('update_room_settings', { roomId: valRoom.roomId, settings: { maxPlayers: 4 } }),
    )
    console.log('PASS server-side update_room_settings rejects invalid parasite ratios')

    // 2. Playwright lobby balanced preset UI + visual QA screenshots
    browser = await chromium.launch()
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
      const page = await ctx.newPage()
      page.on('pageerror', (e) => errors.push(`lobby:pageerror:${e.message}`))
      page.on('console', (m) => { if (m.type() === 'error') errors.push(`lobby:console:${m.text()}`) })
      await page.goto(server.url, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('#screen-landing.active', { timeout: 10000 })
      await page.locator('#screen-landing button:has-text("Create")').first().click()
      await page.waitForSelector('#screen-create.active', { timeout: 10000 })
      await page.fill('#create-name', 'PresetHost')
      await page.locator('#btn-create-room').click()
      await page.waitForSelector('#screen-lobby.active', { timeout: 10000 })
      await page.evaluate(() => { const d = document.getElementById('lobby-settings-editor'); if (d) d.open = true })
      await page.waitForSelector('#lobby-balance-preset', { state: 'visible', timeout: 5000 })
      const hintText = await page.locator('#lobby-balance-hint').textContent()
      assert.match(hintText || '', /Recommended for 4 crew/)
      await page.locator('#lobby-balance-preset').click()
      await page.waitForFunction(() => document.getElementById('lobby-kill')?.value === '35', null, { timeout: 5000 })
      assert.equal(await page.locator('#lobby-discussion').inputValue(), '25')
      assert.equal(await page.locator('#lobby-voting').inputValue(), '20')
      assert.equal(await page.locator('#lobby-tasks').inputValue(), '3')
      assert.equal(await page.locator('#lobby-parasites').inputValue(), '1')

      if (sheetDir) {
        await page.screenshot({ path: path.join(sheetDir, 'lobby-balance-desktop.png') })
        await page.setViewportSize({ width: 390, height: 844 })
        await spatial.pause(150)
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false, '390x844 overflow')
        await page.screenshot({ path: path.join(sheetDir, 'lobby-balance-mobile-390.png') })
        await page.setViewportSize({ width: 320, height: 568 })
        await page.evaluate(() => {
          document.documentElement.dataset.large = 'on'
          document.getElementById('lobby-balance-preset')?.scrollIntoView({ block: 'center' })
        })
        await spatial.pause(150)
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false, '320x568 large overflow')
        await page.screenshot({ path: path.join(sheetDir, 'lobby-balance-mobile-320-large.png') })
      }
      await ctx.close()
    }
    console.log('PASS lobby balanced preset button applies settings & fits desktop/mobile/large')

    // 3. Last parasite eliminated via vote -> single game_over verdict
    {
      const lobby = await createLobby(server.url, { mapId: 'station_core', parasiteCount: 1, meetingDuration: 10000, votingDuration: 5000 })
      sockets.push(...lobby.players.map((p) => p.s))
      await startRound(lobby)
      const parasite = lobby.players.find((p) => p.role === 'parasite')
      const humans = lobby.players.filter((p) => p.role === 'human')
      const tracker = trackVerdicts(humans[0].s)

      // Temporary socket drop within grace window must NOT end the round!
      const dropped = spatial.event(humans[0].s, 'player_disconnected', (d) => d.playerId === parasite.id)
      parasite.s.disconnect()
      await dropped
      await spatial.pause(400)
      assert.equal(tracker.over.length, 0, 'Temporary disconnect inside grace window must not end the round')

      // Reconnect parasite then eject via vote.
      const reParasite = await connectClient(server.url)
      sockets.push(reParasite)
      const recOk = spatial.event(reParasite, 'reconnect_success')
      reParasite.emit('attempt_reconnect', { roomId: lobby.roomId, playerId: parasite.id })
      await recOk

      const meetPt = spatial.P.actionPoint(spatial.P.layout('Lab', 'station_core'), 'meeting')
      await spatial.walk(humans[0].s, lobby.roomId, humans[0].id, 'Lab', meetPt)
      const meetP = spatial.event(humans[0].s, 'meeting_started', () => true, 6000)
      humans[0].s.emit('call_emergency', { roomId: lobby.roomId, playerId: humans[0].id })
      await meetP
      const voteP = await spatial.event(humans[0].s, 'voting_started', () => true, 15000)
      const overP = spatial.event(humans[0].s, 'game_over', () => true, 20000)
      for (const h of humans) h.s.emit('submit_vote', { roomId: lobby.roomId, playerId: h.id, votedPlayerId: parasite.id, ballotId: voteP.ballotId })
      reParasite.emit('submit_vote', { roomId: lobby.roomId, playerId: parasite.id, votedPlayerId: 'skip', ballotId: voteP.ballotId })
      const over = await overP
      await spatial.pause(400)
      assert.equal(tracker.over.length, 1, 'Vote ejection must emit game_over strictly once')
      assert.equal(over.winner, 'humans')
      assert.equal(over.reason, 'All parasites eliminated')
    }
    console.log('PASS grace drop preserves round; vote ejection emits single game_over')

    // 4. Last parasite permanent exit (exit_game) -> single game_over verdict
    {
      const lobby = await createLobby(server.url, { mapId: 'station_core', parasiteCount: 1 })
      sockets.push(...lobby.players.map((p) => p.s))
      await startRound(lobby)
      const parasite = lobby.players.find((p) => p.role === 'parasite')
      const human = lobby.players.find((p) => p.role === 'human')
      const tracker = trackVerdicts(human.s)
      const overP = spatial.event(human.s, 'game_over', () => true, 6000)
      parasite.s.emit('exit_game', { roomId: lobby.roomId, playerId: parasite.id })
      const over = await overP
      await spatial.pause(350)
      assert.equal(tracker.over.length, 1)
      assert.equal(over.winner, 'humans')
      assert.equal(over.reason, 'All parasites eliminated')
    }
    console.log('PASS permanent parasite exit ends match once with All parasites eliminated')

    // 5. Permanent human departures reaching parity (1 parasite vs 1 human) -> single parasites win
    {
      const lobby = await createLobby(server.url, { mapId: 'station_core', parasiteCount: 1 })
      sockets.push(...lobby.players.map((p) => p.s))
      await startRound(lobby)
      const parasite = lobby.players.find((p) => p.role === 'parasite')
      const humans = lobby.players.filter((p) => p.role === 'human')
      const tracker = trackVerdicts(parasite.s)
      const overP = spatial.event(parasite.s, 'game_over', () => true, 6000)
      humans[0].s.emit('exit_game', { roomId: lobby.roomId, playerId: humans[0].id })
      await spatial.pause(200)
      assert.equal(tracker.over.length, 0, '2 humans vs 1 parasite must continue')
      humans[1].s.emit('exit_game', { roomId: lobby.roomId, playerId: humans[1].id })
      const over = await overP
      // Leave the last human AFTER game_over to prove repeated triggers stay idempotent!
      humans[2].s.emit('exit_game', { roomId: lobby.roomId, playerId: humans[2].id })
      await spatial.pause(350)
      assert.equal(tracker.over.length, 1, 'Extra departure after game_over must not emit a second verdict')
      assert.equal(over.winner, 'parasites')
      assert.equal(over.reason, 'Parasites outnumber humans')
    }
    console.log('PASS parity departure ends match once; post-game exit stays idempotent')

    // 6. Reactor meltdown vs simultaneous departure -> zero phantom reactor_exploded after game_over
    {
      const lobby = await createLobby(server.url, { mapId: 'station_core', parasiteCount: 1 })
      sockets.push(...lobby.players.map((p) => p.s))
      await startRound(lobby)
      const parasite = lobby.players.find((p) => p.role === 'parasite')
      const human = lobby.players.find((p) => p.role === 'human')
      const tracker = trackVerdicts(human.s)
      const sabPt = spatial.P.actionPoint(spatial.P.layout('Lab', 'station_core'), 'sabotage')
      await spatial.walk(parasite.s, lobby.roomId, parasite.id, 'Lab', sabPt)
      const trigP = spatial.event(human.s, 'sabotage_triggered', (d) => d.type === 'reactor', 5000)
      parasite.s.emit('trigger_sabotage', { roomId: lobby.roomId, playerId: parasite.id, sabotageType: 'reactor' })
      await trigP
      const overP = spatial.event(human.s, 'game_over', () => true, 6000)
      parasite.s.emit('exit_game', { roomId: lobby.roomId, playerId: parasite.id })
      const over = await overP
      await spatial.pause(400)
      assert.equal(over.winner, 'humans')
      assert.equal(tracker.over.length, 1)
      assert.equal(tracker.explosions, 0, 'Must never emit phantom reactor_exploded after match ended')
    }
    console.log('PASS reactor meltdown cleared on game_over with zero phantom reactor_exploded')

    assert.deepEqual(errors, [], `Browser errors: ${errors.join('; ')}`)
    console.log('ALL BALANCE & VICTORY TESTS PASSED')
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
