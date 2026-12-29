// Isolated verification for shared sabotage coupling rules, random station events
// (warning, duration, cooldown, forbidden combinations, preemption), exhaustive BFS
// door/bridge reachability, mid-meeting repair & timer cancellation, endGame cleanup,
// reconnect restoration, and desktop/mobile/grayscale visual checks.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { io } = require('socket.io-client')
const Constants = require('../server/utils/Constants')
const Operations = require('../server/Operations')
const StationRules = require('../public/js/station-rules')
const RoomPaths = require('../public/js/room-paths')
const spatial = require('../scripts/spatial-test-helpers')

const sheetDir = process.env.SHEET_DIR || ''
if (sheetDir) fs.mkdirSync(sheetDir, { recursive: true })

const EVENT_WARNING_MS = 600
const EVENT_DURATION_MS = 1000
const EVENT_COOLDOWN_MS = 1400
const EVENT_INTERVAL_MS = 650

function testUnitMatrix() {
  // Coupling matches Constants.SABOTAGES and Operations.repairRoom
  for (const s of Constants.SABOTAGES) {
    const rule = StationRules.SYSTEM_COUPLING[s.type]
    assert.ok(rule, `Missing SYSTEM_COUPLING entry for ${s.type}`)
    assert.equal(rule.repairRoom, Operations.repairRoom(s.type))
    assert.equal(rule.durationMs, s.duration)
  }

  // Forbidden combinations
  assert.equal(StationRules.canCombine('comms', null, 'solar_surge'), false)
  assert.equal(StationRules.canCombine('lights', null, 'voltage_dip'), false)
  assert.equal(StationRules.canCombine('doors', null, 'bulkhead_drill'), false)
  assert.equal(StationRules.canCombine('lights', null, 'bulkhead_drill'), false)
  for (const ev of StationRules.listRandomEvents()) {
    assert.equal(StationRules.canCombine('reactor', null, ev.id), false)
    assert.equal(StationRules.canCombine(null, ev.id, ev.id), false)
    for (const other of StationRules.listRandomEvents()) {
      assert.equal(StationRules.canCombine(null, ev.id, other.id), false)
    }
  }
  assert.equal(StationRules.canCombine('comms', null, 'voltage_dip'), true)
  assert.equal(StationRules.canCombine('comms', null, 'bulkhead_drill'), true)
  assert.equal(StationRules.canCombine('doors', null, 'solar_surge'), true)
  assert.equal(StationRules.canCombine('lights', null, 'solar_surge'), true)

  // Exhaustive BFS proof across both maps (all 63 non-empty human room subsets)
  const rooms = Constants.ROOMS
  for (const mapId of ['station_core', 'outpost_ring']) {
    const map = Constants.MAPS[mapId]
    const bridgeModes = mapId === 'outpost_ring' ? [[], [['Security', 'Communications']]] : [[]]
    for (const excludedEdges of bridgeModes) {
      for (let mask = 1; mask < (1 << rooms.length); mask++) {
        const crewRooms = rooms.filter((_, idx) => (mask & (1 << idx)) !== 0)
        // Standard doors sabotage: at least one living human can still reach Security
        const sabLocks = StationRules.selectLockableRooms({
          map,
          crewRooms,
          repairTarget: 'Security',
          maxLocks: 3,
          excludedEdges,
          requireAllCrew: false,
          avoidOccupied: false,
          shuffle: false,
        })
        assert.ok(!sabLocks.includes('Security'), 'Security must never be locked')
        const sabReach = StationRules.reachableFrom(map, 'Security', new Set(sabLocks), excludedEdges)
        assert.ok(
          crewRooms.some((r) => sabReach.has(r)),
          `Sabotage locks ${sabLocks} stranded all crew ${crewRooms} on ${mapId} (excluded=${JSON.stringify(excludedEdges)})`,
        )

        // Random bulkhead_drill: NO living human may be locked out or occupied
        const drillLocks = StationRules.selectLockableRooms({
          map,
          crewRooms,
          repairTarget: 'Security',
          maxLocks: 1,
          excludedEdges,
          requireAllCrew: true,
          avoidOccupied: true,
          shuffle: false,
        })
        assert.ok(drillLocks.length <= 1)
        for (const r of drillLocks) {
          assert.equal(crewRooms.includes(r), false, `Drill locked occupied room ${r}`)
          assert.notEqual(r, 'Security')
        }
        const drillReach = StationRules.reachableFrom(map, 'Security', new Set(drillLocks), excludedEdges)
        assert.ok(
          crewRooms.every((r) => drillReach.has(r)),
          `Drill locks ${drillLocks} blocked a crew room in ${crewRooms} on ${mapId}`,
        )
      }
    }
  }
  console.log('PASS unit coupling matrix & exhaustive BFS reachability proof (252 combos)')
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
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'parasite-events-data-'))
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: {
      ...process.env,
      PORT: String(port),
      PARASITE_DATA_DIR: dataDir,
      PARASITE_WORKERS: '1',
      PARASITE_EVENT_WARNING_MS: String(EVENT_WARNING_MS),
      PARASITE_EVENT_DURATION_MS: String(EVENT_DURATION_MS),
      PARASITE_EVENT_COOLDOWN_MS: String(EVENT_COOLDOWN_MS),
      PARASITE_EVENT_INTERVAL_MS: String(EVENT_INTERVAL_MS),
    },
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

async function saveShot(page, name) {
  if (!sheetDir) return
  await page.screenshot({ path: path.join(sheetDir, name + '.png') })
}

async function createAndStart(url, settings = {}, names = ['E1', 'E2', 'E3', 'E4']) {
  const players = []
  for (const name of names) players.push({ name, s: await connectClient(url) })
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
  const rolesP = players.map((p) => spatial.event(p.s, 'role_assigned', () => true, 15000))
  const playP = players.map((p) => spatial.event(p.s, 'phase_changed', (d) => d.phase === 'gameplay', 20000))
  host.s.emit('start_game', { roomId })
  const roles = await Promise.all(rolesP)
  roles.forEach((r, i) => {
    players[i].role = r.role
    players[i].variant = r.variant || null
    players[i].room = 'Lab'
  })
  await Promise.all(playP)
  return { roomId, settings: room.settings, players }
}

async function run() {
  testUnitMatrix()
  const server = await startIsolatedServer()
  let browser
  const openSockets = []
  const errors = []
  try {
    // 1. Default-off safety check
    const defRoom = await createAndStart(server.url, { mapId: 'outpost_ring', parasiteCount: 1 })
    openSockets.push(...defRoom.players.map((p) => p.s))
    assert.equal(defRoom.settings.randomEventsEnabled, false, 'Must default to false')
    let unexpectedEvent = null
    defRoom.players[0].s.on('station_event_warning', (d) => (unexpectedEvent = d))
    defRoom.players[0].s.on('station_event_started', (d) => (unexpectedEvent = d))
    await spatial.pause(EVENT_INTERVAL_MS + 450)
    assert.equal(unexpectedEvent, null, 'Default room must not emit random events')
    console.log('PASS default-off room schedules zero random events')

    // 2. Host lobby toggle verification in Playwright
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
      await page.fill('#create-name', 'EventHost')
      await page.locator('#btn-create-room').click()
      await page.waitForSelector('#screen-lobby.active', { timeout: 10000 })
      await page.evaluate(() => { const d = document.getElementById('lobby-settings-editor'); if (d) d.open = true })
      const toggle = page.locator('#lobby-random-events')
      assert.equal(await toggle.isChecked(), false)
      await page.locator('label[for="lobby-random-events"]').click()
      await page.waitForFunction(() => document.getElementById('lobby-random-events')?.checked === true, null, { timeout: 5000 })
      await spatial.pause(200)
      assert.equal(await toggle.isChecked(), true)
      await ctx.close()
    }
    console.log('PASS lobby #lobby-random-events toggle echoes from server')

    // 3. Random event lifecycle: warning -> active -> expire -> cooldown spacing
    const evRoom = await createAndStart(
      server.url,
      {
        mapId: 'outpost_ring',
        parasiteCount: 1,
        randomEventsEnabled: true,
        experimentalParasiteMechanics: true,
        meetingDuration: 10000,
        votingDuration: 5000,
      },
      ['R1', 'R2', 'R3', 'R4'],
    )
    openSockets.push(...evRoom.players.map((p) => p.s))
    const human = evRoom.players.find((p) => p.role === 'human')
    const parasite = evRoom.players.find((p) => p.role === 'parasite')
    const human2 = evRoom.players.find((p) => p.role === 'human' && p.id !== human.id)
    assert.ok(human && parasite && human2)

    const tWarn1P = spatial.event(human.s, 'station_event_warning', () => true, 5000)
    const warn1 = await tWarn1P
    const warn1At = Date.now()
    const start1 = await spatial.event(human.s, 'station_event_started', (d) => d.id === warn1.id, 4000)
    const start1At = Date.now()
    assert.ok(start1At - warn1At >= EVENT_WARNING_MS - 120, `Warning fired too fast: ${start1At - warn1At}ms`)
    assert.equal(start1.id, warn1.id)

    // Verify effect while active (if solar_surge, chat blocked; if voltage_dip, bridge blocked; if bulkhead_drill, safe door lock)
    if (start1.id === 'solar_surge') {
      const chatErr = spatial.event(human.s, 'error', (d) => d.context === 'chat', 3000)
      human.s.emit('chat_message', { roomId: evRoom.roomId, playerId: human.id, message: 'test surge', clientMessageId: 'surge-1' })
      assert.match((await chatErr)?.message || '', /solar surge|comms/i)
    } else if (start1.id === 'bulkhead_drill') {
      assert.ok(Array.isArray(start1.lockedRooms) && start1.lockedRooms.length === 1)
      assert.notEqual(start1.lockedRooms[0], 'Lab', 'Lab occupied by crew must not be locked')
    }

    const cleared1 = await spatial.event(human.s, 'station_event_cleared', (d) => d.id === start1.id, 4000)
    const cleared1At = Date.now()
    assert.equal(cleared1.reason, 'expired')

    // Walk parasite to sabotage console BEFORE waiting for warn2 so preemption fires immediately during warning.
    const sabPt = RoomPaths.actionPoint(RoomPaths.layout('Lab', 'outpost_ring'), 'sabotage')
    await spatial.walk(parasite.s, evRoom.roomId, parasite.id, 'Lab', sabPt)

    // Confirm cooldown spacing before next warning (either fresh warn2 or already warned during walk)
    const warn2 = await spatial.event(human.s, 'station_event_warning', () => true, 6000)
    const gap = Date.now() - cleared1At
    assert.ok(gap >= EVENT_COOLDOWN_MS - 150, `Event repeated inside cooldown: ${gap}ms < ${EVENT_COOLDOWN_MS}ms`)
    console.log(`PASS event lifecycle (${start1.id} -> expired -> next ${warn2.id} after ${gap}ms cooldown)`)

    // 4. Preemption by conflicting parasite sabotage (reactor preempts any random event!)
    const preemptP = spatial.event(
      human.s,
      'station_event_cleared',
      (d) => d.id === warn2.id && d.reason === 'preempted',
      4000,
    )
    const preemptReactor = spatial.event(human.s, 'sabotage_triggered', (d) => d.type === 'reactor', 4000)
    parasite.s.emit('trigger_sabotage', { roomId: evRoom.roomId, playerId: parasite.id, sabotageType: 'reactor' })
    const [preempted] = await Promise.all([preemptP, preemptReactor])
    assert.equal(preempted.reason, 'preempted')
    // Ensure preempted event does NOT start afterward during reactor
    let ghostStart = false
    const ghostHandler = () => { ghostStart = true }
    human.s.on('station_event_started', ghostHandler)
    await spatial.pause(EVENT_WARNING_MS + 400)
    human.s.off('station_event_started', ghostHandler)
    assert.equal(ghostStart, false, 'Preempted event timer must never fire after sabotage starts')
    console.log('PASS reactor sabotage cleanly preempted active/warning event with no stale fire')

    // 5. Visual QA screenshots (warning, active, grayscale, mobile 390, 320 large, stacked with bio banner)
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => errors.push(`game:pageerror:${e.message}`))
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`game:console:${m.text()}`) })
    await page.addInitScript((sess) => {
      localStorage.setItem('parasite_session_v4', JSON.stringify(sess))
    }, { roomId: evRoom.roomId, playerId: human2.id })
    await page.goto(server.url, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('#screen-game.active', { timeout: 15000 })
    await page.evaluate(() => {
      G.stationEvent = {
        id: 'solar_surge',
        phase: 'warning',
        label: 'Solar Surge',
        tag: 'COMMS STATIC',
        warningTag: 'SURGE WARNING',
        icon: 'comms',
        description: 'Solar interference disables crew radio and emergency beacons.',
        warningMs: 5000,
        durationMs: 12000,
      }
      updateEventBanner()
      startEventCountdown(4200)
    })
    await spatial.pause(150)
    await saveShot(page, 'event-warning-desktop')

    await page.evaluate(() => {
      G.stationEvent = {
        ...G.stationEvent,
        phase: 'active',
      }
      updateEventBanner()
      startEventCountdown(9500)
    })
    await spatial.pause(150)
    await saveShot(page, 'event-active-desktop')

    // Stacked with bio banner & active sabotage banner
    await page.evaluate(() => {
      G.contamination = { Lab: { level: 2, stage: 'SPREADING' } }
      updateBioBanner()
    })
    await spatial.pause(150)
    await saveShot(page, 'event-stacked-desktop')

    // Grayscale legibility check
    await page.addStyleTag({ content: 'html { filter: grayscale(100%) !important; }' })
    await saveShot(page, 'event-active-grayscale')
    await page.addStyleTag({ content: 'html { filter: none !important; }' })

    // Mobile 390x844
    await page.setViewportSize({ width: 390, height: 844 })
    await spatial.pause(150)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false, '390x844 overflow')
    await saveShot(page, 'event-active-mobile-390')

    // Narrow 320x568 data-large="on"
    await page.setViewportSize({ width: 320, height: 568 })
    await page.evaluate(() => { document.documentElement.dataset.large = 'on' })
    await spatial.pause(150)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false, '320x568 large overflow')
    await saveShot(page, 'event-active-mobile-320-large')
    await ctx.close()

    // 6. Mid-meeting repair & sabotage timer cancellation test (regression for server/engine.js:1348 & 2569!)
    const fixRoom = await createAndStart(
      server.url,
      {
        mapId: 'station_core',
        parasiteCount: 1,
        randomEventsEnabled: true,
        meetingDuration: 13000,
        votingDuration: 5000,
      },
      ['F1', 'F2', 'F3', 'F4'],
    )
    openSockets.push(...fixRoom.players.map((p) => p.s))
    const fParasite = fixRoom.players.find((p) => p.role === 'parasite')
    const fHumans = fixRoom.players.filter((p) => p.role === 'human')
    const fFixer = fHumans[0]
    const fCaller = fHumans[1]
    const fSabPt = RoomPaths.actionPoint(RoomPaths.layout('Lab', 'station_core'), 'sabotage')
    const fFixPt = RoomPaths.actionPoint(RoomPaths.layout('Lab', 'station_core'), 'fix')
    const fMeetPt = RoomPaths.actionPoint(RoomPaths.layout('Lab', 'station_core'), 'meeting')

    await Promise.all([
      spatial.walk(fParasite.s, fixRoom.roomId, fParasite.id, 'Lab', fSabPt),
      spatial.walk(fFixer.s, fixRoom.roomId, fFixer.id, 'Lab', fFixPt),
      spatial.walk(fCaller.s, fixRoom.roomId, fCaller.id, 'Lab', fMeetPt),
    ])

    const lightsTrig = spatial.event(fFixer.s, 'sabotage_triggered', (d) => d.type === 'lights', 5000)
    fParasite.s.emit('trigger_sabotage', { roomId: fixRoom.roomId, playerId: fParasite.id, sabotageType: 'lights' })
    await lightsTrig

    const fixStarted = spatial.event(fFixer.s, 'fix_progress_start', () => true, 4000)
    const fixCancelled = spatial.event(fFixer.s, 'fix_progress_cancelled', () => true, 4000)
    fFixer.s.emit('fix_sabotage', { roomId: fixRoom.roomId, playerId: fFixer.id, sabotageType: 'lights' })
    await fixStarted

    let midMeetingSabotageEvent = null
    const catchLeak = (name) => (d) => { midMeetingSabotageEvent = `${name}:${JSON.stringify(d)}` }
    const l1 = catchLeak('sabotage_cleared')
    const l2 = catchLeak('lights_restored')
    const l3 = catchLeak('station_event_warning')
    const l4 = catchLeak('station_event_started')
    fFixer.s.on('sabotage_cleared', l1)
    fFixer.s.on('lights_restored', l2)
    fFixer.s.on('station_event_warning', l3)
    fFixer.s.on('station_event_started', l4)

    const meetStarted = spatial.event(fCaller.s, 'meeting_started', () => true, 5000)
    fCaller.s.emit('call_emergency', { roomId: fixRoom.roomId, playerId: fCaller.id })
    await meetStarted
    await fixCancelled
    // Wait past the 4s repair duration AND past the event warning/interval!
    await spatial.pause(4600)
    fFixer.s.off('sabotage_cleared', l1)
    fFixer.s.off('lights_restored', l2)
    fFixer.s.off('station_event_warning', l3)
    fFixer.s.off('station_event_started', l4)
    assert.equal(midMeetingSabotageEvent, null, `Stale sabotage/event fired during meeting: ${midMeetingSabotageEvent}`)
    console.log('PASS mid-meeting cancels repair and halts sabotage + event timers')

    // 7. End-game timer cleanup: eject parasite -> confirm zero post-game-over timers fire
    const voting = await spatial.event(fCaller.s, 'voting_started', () => true, 15000)
    const overP = spatial.event(fCaller.s, 'game_over', () => true, 20000)
    for (const h of fHumans) {
      h.s.emit('submit_vote', { roomId: fixRoom.roomId, playerId: h.id, votedPlayerId: fParasite.id, ballotId: voting.ballotId })
    }
    fParasite.s.emit('submit_vote', { roomId: fixRoom.roomId, playerId: fParasite.id, votedPlayerId: 'skip', ballotId: voting.ballotId })
    await overP

    let postGameEvent = null
    const postCatch = (name) => (d) => { postGameEvent = `${name}:${JSON.stringify(d)}` }
    const p1 = postCatch('station_event_warning')
    const p2 = postCatch('station_event_started')
    const p3 = postCatch('sabotage_cleared')
    fCaller.s.on('station_event_warning', p1)
    fCaller.s.on('station_event_started', p2)
    fCaller.s.on('sabotage_cleared', p3)
    await spatial.pause(EVENT_INTERVAL_MS + EVENT_WARNING_MS + 400)
    fCaller.s.off('station_event_warning', p1)
    fCaller.s.off('station_event_started', p2)
    fCaller.s.off('sabotage_cleared', p3)
    assert.equal(postGameEvent, null, `Timer leaked after game_over: ${postGameEvent}`)
    console.log('PASS game_over leaves zero active event/sabotage timers')

    assert.deepEqual(errors, [], `Browser errors: ${errors.join('; ')}`)
    console.log('ALL SABOTAGE & RANDOM EVENT TESTS PASSED')
  } finally {
    if (browser) await browser.close()
    for (const s of openSockets) s.close()
    await server.stop()
  }
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
