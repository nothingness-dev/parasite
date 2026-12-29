// Isolated end-to-end verification for opt-in experimental parasite mechanics:
// default-off gating, gradual contamination (levels 1->2->3, meeting pause & resume,
// purge counterplay), fake clues (visit unstable seals + quota + vent echo),
// two-sided anonymous vent disturbances + hatch vibration logs, strict raw payload
// privacy audits, game-over timeline recording, and desktop/mobile/grayscale screenshots.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { io } = require('socket.io-client')
const spatial = require('../scripts/spatial-test-helpers')
const RoomPaths = require('../public/js/room-paths')

const sheetDir = process.env.SHEET_DIR || ''
if (sheetDir) fs.mkdirSync(sheetDir, { recursive: true })

const FORBIDDEN_LIVE_KEYS = new Set([
  'isParasite',
  'parasiteIds',
  'parasiteTeam',
  'authorId',
  'contaminatedBy',
  'spoofedBy',
  'decoyBy',
  'isFake',
  'spoofed',
])

const CONTAM_STEP_MS = 450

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
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'parasite-exp-data-'))
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: {
      ...process.env,
      PORT: String(port),
      PARASITE_DATA_DIR: dataDir,
      PARASITE_WORKERS: '1',
      PARASITE_CONTAM_STEP_MS: String(CONTAM_STEP_MS),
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

function scanForbiddenKeys(value, eventName, playerName, trail = '') {
  if (!value || typeof value !== 'object') return
  if (Array.isArray(value)) {
    value.forEach((item, idx) => scanForbiddenKeys(item, eventName, playerName, `${trail}[${idx}]`))
    return
  }
  for (const [k, v] of Object.entries(value)) {
    if (FORBIDDEN_LIVE_KEYS.has(k)) {
      // Recipient's own role/task flags are allowed ONLY when strictly false for living humans.
      if (eventName === 'bodies_update' && trail === '' && k === 'isParasite' && v === false) continue
      if (eventName === 'tasks_updated' && /^\.tasks\[\d+\]$/.test(trail) && k === 'isFake' && v === false) continue
      throw new Error(`Privacy leak for ${playerName} in ${eventName}${trail}.${k}=${JSON.stringify(v)}`)
    }
    scanForbiddenKeys(v, eventName, playerName, `${trail}.${k}`)
  }
}

async function connectClient(url) {
  const s = io(url, { transports: ['websocket'], forceNew: true })
  await spatial.event(s, 'connect')
  return s
}

async function expectError(socket, pattern, action) {
  const errPromise = spatial.event(socket, 'error', () => true, 6000)
  action()
  const err = await errPromise
  assert.match(String(err?.message || ''), pattern, `Expected error matching ${pattern}, got: ${err?.message}`)
}

async function saveShot(page, name) {
  if (!sheetDir) return
  await page.screenshot({ path: path.join(sheetDir, name + '.png') })
}

async function createLobby(url, settings = {}, playerNames = ['Alpha', 'Bravo', 'Charlie', 'Delta']) {
  const sockets = []
  for (const name of playerNames) {
    sockets.push({ name, s: await connectClient(url) })
  }
  const host = sockets[0]
  const created = spatial.event(host.s, 'room_created')
  host.s.emit('create_room', { playerName: host.name, settings })
  const room = await created
  host.id = room.playerId
  const roomId = room.roomId

  for (let i = 1; i < sockets.length; i++) {
    const p = sockets[i]
    const joined = spatial.event(p.s, 'room_joined')
    p.s.emit('join_room', { roomId, playerName: p.name })
    const res = await joined
    p.id = res.playerId
  }

  // Wait for every client to be ready and start the game.
  const rolePromises = sockets.map((p) => spatial.event(p.s, 'role_assigned', () => true, 15000))
  const gameplayPromises = sockets.map((p) =>
    spatial.event(p.s, 'phase_changed', (d) => d.phase === 'gameplay', 20000),
  )
  host.s.emit('start_game', { roomId })
  const roles = await Promise.all(rolePromises)
  sockets.forEach((p, idx) => {
    p.role = roles[idx].role
    p.variant = roles[idx].variant || null
    p.room = 'Lab'
  })
  await Promise.all(gameplayPromises)

  // Attach strict live privacy audit to every human AFTER role_assigned.
  for (const p of sockets) {
    if (p.role !== 'human') continue
    p.leaks = []
    p.s.onAny((ev, payload) => {
      if (ev === 'game_over' || ev === 'role_assigned') return
      try {
        scanForbiddenKeys(payload, ev, p.name)
      } catch (err) {
        p.leaks.push(err.message)
      }
    })
  }

  return { roomId, settings: room.settings, players: sockets }
}

async function openSessionPage(browser, url, session, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport })
  const page = await ctx.newPage()
  await page.addInitScript((sess) => {
    localStorage.setItem('parasite_session_v4', JSON.stringify(sess))
  }, session)
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('#screen-game.active', { timeout: 15000 })
  await page.waitForSelector('#bio-banner, #sabotage-banner', { state: 'attached', timeout: 10000 })
  return { ctx, page }
}

async function run() {
  const server = await startIsolatedServer()
  let browser
  const openSockets = []
  try {
    // 1. Default opt-in gating (experimentalParasiteMechanics === false)
    console.log('[step] checking default-off room')
    const defaultRoom = await createLobby(server.url, {
      mapId: 'station_core',
      parasiteCount: 1,
      enableRoleVariants: true,
      meetingDuration: 10000,
      votingDuration: 5000,
    })
    openSockets.push(...defaultRoom.players.map((p) => p.s))
    assert.equal(defaultRoom.settings.experimentalParasiteMechanics, false, 'Must default to false')

    const defParasite = defaultRoom.players.find((p) => p.role === 'parasite')
    assert.ok(defParasite, 'Expected a parasite')
    await expectError(defParasite.s, /disabled/i, () =>
      defParasite.s.emit('contaminate_room', { roomId: defaultRoom.roomId, playerId: defParasite.id }),
    )
    await expectError(defParasite.s, /disabled/i, () =>
      defParasite.s.emit('plant_fake_clue', {
        roomId: defaultRoom.roomId,
        playerId: defParasite.id,
        mode: 'visit',
        targetRoom: 'Lab',
      }),
    )

    browser = await chromium.launch()

    // Verify lobby toggle exists & works and default-off room hides experimental buttons.
    {
      const { ctx, page } = await openSessionPage(browser, server.url, {
        roomId: defaultRoom.roomId,
        playerId: defParasite.id,
      })
      const btnCount = await page.locator('#btn-contaminate, #btn-spoof, #btn-purge').count()
      assert.equal(btnCount, 0, 'Experimental buttons must not appear when disabled')
      await ctx.close()
    }

    console.log('[step] default-off UI verified; testing lobby toggle')
    // 2. Host toggles experimental setting ON in the real lobby UI on outpost_ring.
    const expSockets = []
    const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const hostPage = await hostCtx.newPage()
    await hostPage.goto(server.url, { waitUntil: 'domcontentloaded' })
    await hostPage.waitForSelector('#screen-landing.active', { timeout: 10000 })
    await hostPage.locator('#screen-landing button:has-text("Create")').first().click()
    await hostPage.waitForSelector('#screen-create.active', { timeout: 10000 })
    await hostPage.fill('#create-name', 'HostEye')
    await hostPage.locator('#btn-create-room').click()
    await hostPage.waitForSelector('#screen-lobby.active', { timeout: 10000 })
    const lobbyCode = (await hostPage.locator('#lobby-room-code').textContent()).trim()
    assert.match(lobbyCode, /^[A-Z0-9]{4,8}$/)
    await hostPage.evaluate(() => {
      const det = document.getElementById('lobby-settings-editor')
      if (det) det.open = true
    })
    await hostPage.selectOption('#lobby-map', 'outpost_ring')
    await hostPage.selectOption('#lobby-parasites', '1')
    await hostPage.fill('#lobby-discussion', '10')
    await hostPage.dispatchEvent('#lobby-discussion', 'change')
    await hostPage.fill('#lobby-voting', '5')
    await hostPage.dispatchEvent('#lobby-voting', 'change')
    const expToggle = hostPage.locator('#lobby-experimental')
    assert.equal(await expToggle.isChecked(), false, 'Lobby toggle must start unchecked')
    await hostPage.locator('label[for="lobby-experimental"]').click()
    await hostPage.waitForFunction(
      () => document.getElementById('lobby-experimental')?.checked === true,
      null,
      { timeout: 5000 },
    )
    await spatial.pause(200)
    assert.equal(await expToggle.isChecked(), true, 'Lobby toggle must stay checked after server echo')
    await hostCtx.close()
    console.log('[step] lobby toggle verified; starting experimental outpost_ring room')

    // Now run full experimental scenario over controlled sockets on outpost_ring.
    const exp = await createLobby(
      server.url,
      {
        mapId: 'outpost_ring',
        parasiteCount: 1,
        enableRoleVariants: true,
        experimentalParasiteMechanics: true,
        meetingDuration: 10000,
        votingDuration: 5000,
      },
      ['Kestrel', 'Maren', 'Orin', 'Talia'],
    )
    expSockets.push(...exp.players.map((p) => p.s))
    openSockets.push(...expSockets)
    assert.equal(exp.settings.experimentalParasiteMechanics, true)

    const parasite = exp.players.find((p) => p.role === 'parasite')
    const humans = exp.players.filter((p) => p.role === 'human')
    const humanA = humans[0]
    const humanB = humans[1]
    const humanC = humans[2]
    assert.ok(parasite && humanA && humanB && humanC)

    // 2a. Two-sided anonymous vent disturbance (Lab -> Storage on outpost_ring)
    const labVentPt = RoomPaths.actionPoint(RoomPaths.layout('Lab', 'outpost_ring'), 'vent')
    const storageVentPt = RoomPaths.actionPoint(RoomPaths.layout('Storage', 'outpost_ring'), 'vent')

    await spatial.walk(humanA.s, exp.roomId, humanA.id, 'Lab', labVentPt)
    await spatial.travel(humanB, exp.roomId, 'Storage', 'outpost_ring')
    await spatial.walk(humanB.s, exp.roomId, humanB.id, 'Storage', storageVentPt)
    await spatial.walk(parasite.s, exp.roomId, parasite.id, 'Lab', labVentPt)

    const exitDisturbance = spatial.event(
      humanA.s,
      'vent_disturbance',
      (d) => d.room === 'Lab' && d.direction === 'exit',
      6000,
    )
    const entryDisturbance = spatial.event(
      humanB.s,
      'vent_disturbance',
      (d) => d.room === 'Storage' && d.direction === 'entry',
      6000,
    )
    const vented = spatial.event(parasite.s, 'vent_completed', (d) => d.room === 'Storage', 6000)
    parasite.s.emit('vent_move', { roomId: exp.roomId, playerId: parasite.id, targetRoom: 'Storage' })
    const [exitEv, entryEv] = await Promise.all([exitDisturbance, entryDisturbance, vented])
    parasite.room = 'Storage'
    assert.equal(exitEv.direction, 'exit')
    assert.equal(entryEv.direction, 'entry')
    assert.equal(exitEv.playerName, undefined)
    assert.equal(entryEv.playerName, undefined)
    console.log('[step] two-sided vent disturbance verified')

    // 2b. Fake clue ('visit') with discoverable unstable seal & quota exhaustion
    const storageSabPt = RoomPaths.actionPoint(RoomPaths.layout('Storage', 'outpost_ring'), 'sabotage')
    await spatial.walk(parasite.s, exp.roomId, parasite.id, 'Storage', storageSabPt)
    const planted = spatial.event(parasite.s, 'fake_clue_planted', () => true, 6000)
    parasite.s.emit('plant_fake_clue', {
      roomId: exp.roomId,
      playerId: parasite.id,
      mode: 'visit',
      targetRoom: 'Lab',
    })
    const plantedData = await planted
    assert.equal(plantedData.mode, 'visit')
    assert.equal(plantedData.targetRoom, 'Lab')

    await expectError(parasite.s, /quota/i, () =>
      parasite.s.emit('plant_fake_clue', {
        roomId: exp.roomId,
        playerId: parasite.id,
        mode: 'visit',
        targetRoom: 'Storage',
      }),
    )

    // Human B walks to Security cameras and checks Lab logs.
    await spatial.travel(humanB, exp.roomId, 'Security', 'outpost_ring')
    const camPt = RoomPaths.actionPoint(RoomPaths.layout('Security', 'outpost_ring'), 'camera')
    await spatial.walk(humanB.s, exp.roomId, humanB.id, 'Security', camPt)
    const camResultPromise = spatial.event(humanB.s, 'camera_result', (d) => d.room === 'Lab', 6000)
    humanB.s.emit('use_camera', { roomId: exp.roomId, playerId: humanB.id, targetRoom: 'Lab' })
    const camRes = await camResultPromise
    assert.ok(Array.isArray(camRes.visits) && camRes.visits.length >= 2, 'Expected hatch + decoy visit logs')
    assert.ok(
      camRes.visits.some((v) => v.signal === 'unstable'),
      `Expected unstable seal in Lab camera log: ${JSON.stringify(camRes.visits)}`,
    )
    assert.ok(
      camRes.visits.some((v) => v.signal === 'hatch' && v.playerName === 'Hatch vibration'),
      `Expected anonymous Hatch vibration in Lab camera log: ${JSON.stringify(camRes.visits)}`,
    )
    console.log('[step] unstable seal & hatch vibration camera log verified')

    // 2c. Gradual contamination: 1 -> 2 -> (meeting pause!) -> resume -> 3 -> purge counterplay
    // Move Human C into Storage (fix point) and Human A to Lab emergency button BEFORE contaminating
    // so the meeting fires immediately at level 2 before level 3 auto-escalates.
    const labMeetPt = RoomPaths.actionPoint(RoomPaths.layout('Lab', 'outpost_ring'), 'meeting')
    await spatial.walk(humanA.s, exp.roomId, humanA.id, 'Lab', labMeetPt)
    await spatial.travel(humanC, exp.roomId, 'Storage', 'outpost_ring')
    const storageFixPt = RoomPaths.actionPoint(RoomPaths.layout('Storage', 'outpost_ring'), 'fix')
    await spatial.walk(humanC.s, exp.roomId, humanC.id, 'Storage', storageFixPt)

    const contam1 = spatial.event(
      humanC.s,
      'contamination_updated',
      (d) => d.room === 'Storage' && d.level === 1 && d.stage === 'TRACE',
      6000,
    )
    const contam2 = spatial.event(
      humanC.s,
      'contamination_updated',
      (d) => d.room === 'Storage' && d.level === 2 && d.stage === 'SPREADING',
      6000,
    )
    parasite.s.emit('contaminate_room', { roomId: exp.roomId, playerId: parasite.id })
    await contam1

    await expectError(parasite.s, /cooldown/i, () =>
      parasite.s.emit('contaminate_room', { roomId: exp.roomId, playerId: parasite.id }),
    )
    await contam2
    console.log('[step] contamination escalated 1 -> 2; calling emergency meeting')

    // Trigger emergency meeting at level 2 and confirm NO escalation happens during the meeting.
    const meetingEv = spatial.event(humanA.s, 'meeting_started', () => true, 6000)
    let escalatedDuringMeeting = false
    const duringMeetingHandler = (d) => {
      if (d.room === 'Storage' && d.level >= 3) escalatedDuringMeeting = true
    }
    humanC.s.on('contamination_updated', duringMeetingHandler)
    humanA.s.emit('call_emergency', { roomId: exp.roomId, playerId: humanA.id })
    await meetingEv
    console.log('[step] meeting paused at level 2')
    await spatial.pause(CONTAM_STEP_MS * 2 + 200)
    assert.equal(escalatedDuringMeeting, false, 'Contamination must pause during meeting')
    humanC.s.off('contamination_updated', duringMeetingHandler)

    // Vote skip to resume gameplay and verify escalation resumes to level 3 (HAZARD).
    const votingEv = await spatial.event(humanA.s, 'voting_started', () => true, 15000)
    const resumeGameplay = spatial.event(humanC.s, 'phase_changed', (d) => d.phase === 'gameplay', 20000)
    const contam3 = spatial.event(
      humanC.s,
      'contamination_updated',
      (d) => d.room === 'Storage' && d.level === 3 && d.stage === 'HAZARD',
      20000,
    )
    for (const p of exp.players) {
      p.s.emit('submit_vote', {
        roomId: exp.roomId,
        playerId: p.id,
        votedPlayerId: 'skip',
        ballotId: votingEv.ballotId,
      })
    }
    await resumeGameplay
    await contam3
    console.log('[step] contamination resumed to HAZARD (level 3)')

    // 2d. Parasite cannot purge; visual UI inspection of Human C & Parasite views!
    await expectError(parasite.s, /humans/i, () =>
      parasite.s.emit('purge_contamination', { roomId: exp.roomId, playerId: parasite.id }),
    )

    // Screenshot Human C in Storage at HAZARD (level 3) — also verifies reconnect restores contamination!
    const { ctx: cCtx, page: cPage } = await openSessionPage(browser, server.url, {
      roomId: exp.roomId,
      playerId: humanC.id,
    })
    await cPage.waitForFunction(() => document.getElementById('screen-game')?.dataset.bioLevel === '3', null, {
      timeout: 8000,
    })
    const hazardText = await cPage.locator('#bio-banner #bio-text').textContent()
    assert.match(hazardText || '', /\[BIO: HAZARD\]/, `Expected [BIO: HAZARD], got ${hazardText}`)
    // Open command menu so #btn-purge is visible in desktop screenshot.
    await cPage.locator('#btn-actions').click()
    await cPage.waitForSelector('#btn-purge', { state: 'visible', timeout: 5000 })
    await saveShot(cPage, 'bio-hazard-desktop')

    // Grayscale check (non-color readability).
    await cPage.addStyleTag({ content: 'html { filter: grayscale(100%) !important; }' })
    await saveShot(cPage, 'bio-hazard-grayscale')
    await cPage.addStyleTag({ content: 'html { filter: none !important; }' })

    // Also render TRACE stage on desktop (read-only visual state override on screen-game) after closing menu
    await cPage.locator('#btn-actions').click()
    await cPage.evaluate(() => {
      const b = document.getElementById('bio-banner')
      const t = document.getElementById('bio-text')
      const g = document.getElementById('screen-game')
      if (g) { g.dataset.contamination = 'on'; g.dataset.bioLevel = '1' }
      if (b) { b.classList.remove('hidden'); b.dataset.stage = 'TRACE' }
      if (t) t.innerHTML = '<span class="bio-tag">[BIO: TRACE]</span> <span class="bio-msg">Residual leak in Storage. Purge at repair console.</span>'
    })
    await saveShot(cPage, 'bio-trace-desktop')

    // Restore HAZARD for mobile 390x844 and narrow 320x568 data-large="on" overflow checks.
    await cPage.evaluate(() => {
      const b = document.getElementById('bio-banner')
      const t = document.getElementById('bio-text')
      const g = document.getElementById('screen-game')
      if (g) { g.dataset.contamination = 'on'; g.dataset.bioLevel = '3' }
      if (b) { b.classList.remove('hidden'); b.dataset.stage = 'HAZARD' }
      if (t) t.innerHTML = '<span class="bio-tag">[BIO: HAZARD]</span> <span class="bio-msg">Severe hazard in Storage: solo tasks slowed. Purge at repair console.</span>'
    })
    await cPage.setViewportSize({ width: 390, height: 844 })
    await spatial.pause(150)
    const overflow390 = await cPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
    assert.equal(overflow390, false, '390x844 must not overflow horizontally with bio banner')
    await saveShot(cPage, 'bio-hazard-mobile-390')

    await cPage.setViewportSize({ width: 320, height: 568 })
    await cPage.evaluate(() => { document.documentElement.dataset.large = 'on' })
    await spatial.pause(150)
    const overflow320 = await cPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
    assert.equal(overflow320, false, '320x568 data-large="on" must not overflow horizontally with bio banner')
    await saveShot(cPage, 'bio-hazard-mobile-320-large')

    // Click #btn-purge inside the UI to verify end-to-end client purge? Re-sync Storage room via real click:
    await cPage.setViewportSize({ width: 1440, height: 900 })
    await cPage.evaluate(() => { delete document.documentElement.dataset.large })
    await cPage.waitForSelector('#btn-actions', { state: 'visible', timeout: 5000 })
    const purgedEvent = spatial.event(humanA.s, 'contamination_updated', (d) => d.room === 'Storage' && d.level === 0, 6000)
    await cPage.locator('#btn-actions').click()
    await cPage.locator('#btn-purge').click()
    await purgedEvent
    await cPage.waitForFunction(() => !document.getElementById('screen-game')?.dataset.contamination, null, { timeout: 6000 })
    await cCtx.close()

    // Screenshot Evidence drawer on Human B showing [UNSTABLE SEAL] and [VENT] Hatch vibration!
    {
      const { ctx: bCtx, page: bPage } = await openSessionPage(browser, server.url, {
        roomId: exp.roomId,
        playerId: humanB.id,
      })
      // Re-run camera result presentation by adding the exact recorded server visits from camRes.
      await bPage.evaluate((visits) => {
        const lines = visits.map((v) =>
          v.signal === 'hatch'
            ? `Hatch vibration (${v.secondsAgo}s ago) [VENT]`
            : v.signal === 'unstable'
              ? `${v.playerName} (${v.secondsAgo}s ago) [UNSTABLE SEAL]`
              : `${v.playerName} (${v.secondsAgo}s ago)`,
        ).join(', ')
        addClueEvent('camera', `Lab: ${lines}`, 12, 'Lab')
        const btn = document.getElementById('btn-evidence')
        if (btn) btn.click()
      }, camRes.visits)
      await bPage.waitForSelector('#evidence-overlay.is-open', { timeout: 5000 })
      await spatial.pause(450)
      const evText = await bPage.locator('#evidence-drawer').textContent()
      assert.match(evText || '', /\[UNSTABLE SEAL\]/)
      assert.match(evText || '', /Hatch vibration.*\[VENT\]/)
      await saveShot(bPage, 'clue-unstable-desktop')
      await bCtx.close()
    }

    // 2e. Verify parasite reconnect restores spoofUsed=true and shows #btn-contaminate + disabled #btn-spoof.
    {
      const { ctx: pCtx, page: pPage } = await openSessionPage(browser, server.url, {
        roomId: exp.roomId,
        playerId: parasite.id,
      })
      await pPage.locator('#btn-actions').click()
      await pPage.waitForSelector('#btn-contaminate', { state: 'visible', timeout: 5000 })
      const spoofDisabled = await pPage.locator('#btn-spoof').isDisabled()
      assert.equal(spoofDisabled, true, 'Parasite #btn-spoof must stay disabled after reconnect')
      await saveShot(pPage, 'parasite-controls-desktop')
      await pCtx.close()
    }

    // 2f. Separate vent echo decoy test on outpost_ring (verifies mode: 'vent' produces anonymous 'echo')
    const echoRoom = await createLobby(
      server.url,
      {
        mapId: 'outpost_ring',
        parasiteCount: 1,
        enableRoleVariants: true,
        experimentalParasiteMechanics: true,
        meetingDuration: 10000,
        votingDuration: 5000,
      },
      ['Echo1', 'Echo2', 'Echo3', 'Echo4'],
    )
    openSockets.push(...echoRoom.players.map((p) => p.s))
    const eParasite = echoRoom.players.find((p) => p.role === 'parasite')
    const eHuman = echoRoom.players.find((p) => p.role === 'human')
    const eLabSab = RoomPaths.actionPoint(RoomPaths.layout('Lab', 'outpost_ring'), 'sabotage')
    const eLabVent = RoomPaths.actionPoint(RoomPaths.layout('Lab', 'outpost_ring'), 'vent')
    await spatial.walk(eHuman.s, echoRoom.roomId, eHuman.id, 'Lab', eLabVent)
    await spatial.walk(eParasite.s, echoRoom.roomId, eParasite.id, 'Lab', eLabSab)
    const echoEvPromise = spatial.event(
      eHuman.s,
      'vent_disturbance',
      (d) => d.room === 'Lab' && d.direction === 'echo',
      6000,
    )
    eParasite.s.emit('plant_fake_clue', {
      roomId: echoRoom.roomId,
      playerId: eParasite.id,
      mode: 'vent',
      targetRoom: 'Lab',
    })
    const echoEv = await echoEvPromise
    assert.equal(echoEv.room, 'Lab')
    assert.equal(echoEv.direction, 'echo')
    assert.equal(echoEv.playerName, undefined)

    // 2g. Finish the first experimental round (vote out parasite) and verify game_over.timeline records secret actions.
    // Note: humanB, humanC, and parasite sockets were replaced during Playwright reconnect verification above;
    // humanA remains active and can call the meeting and cast the decisive vote.
    console.log('[step] starting final meeting to verify game_over timeline')
    await spatial.walk(humanA.s, exp.roomId, humanA.id, 'Lab', labMeetPt)
    const meeting2 = spatial.event(humanA.s, 'meeting_started', () => true, 8000)
    humanA.s.emit('call_emergency', { roomId: exp.roomId, playerId: humanA.id })
    await meeting2
    const voting2 = await spatial.event(humanA.s, 'voting_started', () => true, 15000)
    const gameOverPromise = spatial.event(humanA.s, 'game_over', () => true, 25000)
    humanA.s.emit('submit_vote', {
      roomId: exp.roomId,
      playerId: humanA.id,
      votedPlayerId: parasite.id,
      ballotId: voting2.ballotId,
    })
    const over = await gameOverPromise
    assert.equal(over.winner, 'humans')
    const types = new Set((over.timeline || []).map((e) => e.type))
    assert.ok(types.has('contaminate'), `Timeline missing contaminate: ${[...types]}`)
    assert.ok(types.has('purge'), `Timeline missing purge: ${[...types]}`)
    assert.ok(types.has('spoof'), `Timeline missing spoof: ${[...types]}`)

    // Confirm ZERO live privacy leaks on every human across both experimental rounds.
    for (const p of [...exp.players, ...echoRoom.players]) {
      if (p.role !== 'human') continue
      assert.deepEqual(p.leaks, [], `Privacy leaks for ${p.name}: ${p.leaks.join('; ')}`)
    }

    console.log('ALL PARASITE MECHANICS TESTS PASSED')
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
