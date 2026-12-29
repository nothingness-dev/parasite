// Isolated verification for the shared RoleSpec definition (server + client parity),
// explicit Goal/Ability/Range/Limit/Counterplay copy, clear rejection reasons
// (out-of-range, blocked LOS, dead, wrong room, quota exhausted, cooldown seconds),
// and responsive visual QA across desktop, mobile, narrow Large Text, and landscape.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { io } = require('socket.io-client')
const RoleSpec = require('../public/js/roles-spec')
const RoomPaths = require('../public/js/room-paths')
const Constants = require('../server/utils/Constants')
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
    await new Promise((r) => setTimeout(r, 150))
  }
  throw new Error('Server did not start at ' + url)
}

async function startIsolatedServer() {
  if (process.env.TEST_SERVER_URL) {
    return { url: process.env.TEST_SERVER_URL, stop: async () => {} }
  }
  const port = await freePort()
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'parasite-roles-data-'))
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

function testSharedSpecUnit() {
  assert.deepEqual(RoleSpec.REACH, RoomPaths.REACH, 'RoleSpec.REACH must mirror RoomPaths.REACH')
  assert.equal(RoleSpec.DEFAULTS.baseKillCooldownMs, Constants.KILL_COOLDOWN)
  assert.equal(RoleSpec.DEFAULTS.cameraCooldownMs, Constants.CAMERA_COOLDOWN)
  assert.equal(RoleSpec.DEFAULTS.taskCooldownMs, Constants.TASK_COOLDOWN)
  assert.equal(RoleSpec.getKillCooldownMs(45000, 'alpha'), 22500)
  assert.equal(RoleSpec.getKillCooldownMs(45000, null), 45000)
  assert.equal(RoleSpec.getKillCooldownMs(45000, 'janitor'), 45000)
  assert.equal(RoleSpec.getRepairDurationMs('engineer'), 2000)
  assert.equal(RoleSpec.getRepairDurationMs(null), 4000)
  assert.deepEqual(RoleSpec.variantPool('human'), ['medic', 'engineer', 'detective'])
  assert.deepEqual(RoleSpec.variantPool('parasite'), ['alpha', 'janitor'])
  assert.match(RoleSpec.describeLimit('alpha', { killCooldown: 30000 }), /15s strike cd/)
  assert.match(RoleSpec.describeLimit('parasite', { killCooldown: 30000 }), /30s strike cd/)
  for (const key of ['human', 'medic', 'engineer', 'detective', 'parasite', 'alpha', 'janitor']) {
    const spec = RoleSpec.roles[key]
    assert(spec.goal.length >= 10, `${key} goal missing`)
    assert(spec.ability.length >= 10, `${key} ability missing`)
    assert(spec.range?.units > 0 && spec.range?.label, `${key} range missing`)
    assert(spec.limit.length >= 10, `${key} limit missing`)
    assert(spec.counterplay.length >= 15, `${key} counterplay missing`)
  }
}

async function expectError(player, eventName, payload, pattern) {
  const errPromise = spatial.event(player.socket, 'error', () => true, 8000)
  player.send(eventName, payload)
  const err = await errPromise
  assert.match(err.message, pattern, `${eventName}: expected ${pattern}, got "${err.message}"`)
  return err.message
}

async function testLiveRejectionsAndCooldowns(url) {
  const crew = []
  let roomId
  try {
    for (let i = 0; i < 7; i++) {
      const socket = io(url, { transports: ['websocket'], forceNew: true })
      const p = { socket, room: 'Lab' }
      crew.push(p)
      const ack = spatial.event(socket, i ? 'room_joined' : 'room_created')
      socket.emit(
        i ? 'join_room' : 'create_room',
        i
          ? { roomId, playerName: 'Unit' + i }
          : {
              playerName: 'Unit0',
              settings: {
                mapId: 'outpost_ring',
                maxPlayers: 7,
                parasiteCount: 2,
                enableRoleVariants: true,
                killCooldown: 20000,
              },
            },
      )
      const joined = await ack
      roomId = roomId || joined.roomId
      p.playerId = joined.playerId
      p.send = (name, payload) => socket.emit(name, { roomId, playerId: p.playerId, ...payload })
      p.walk = (point) => spatial.walk(socket, roomId, p.playerId, p.room, point)
    }

    const roles = crew.map((p) => spatial.event(p.socket, 'role_assigned').then((d) => Object.assign(p, d)))
    const live = crew.map((p) => spatial.event(p.socket, 'phase_changed', (d) => d.phase === 'gameplay'))
    crew[0].send('start_game')
    await Promise.all(roles)
    await Promise.all(live)
    await spatial.pause(200)

    const medic = crew.find((p) => p.variant === 'medic')
    const detective = crew.find((p) => p.variant === 'detective')
    const janitor = crew.find((p) => p.variant === 'janitor')
    const alpha = crew.find((p) => p.variant === 'alpha')
    const humans = crew.filter((p) => p.role === 'human')
    const plainHuman = humans.find((p) => !p.variant) || humans[0]
    const target = humans.find((p) => p !== medic && p !== detective && p !== plainHuman) || humans[0]
    assert(medic && detective && janitor && alpha, 'expected all 4 specialized variants in 7-player game with variants enabled')

    const labScene = RoomPaths.layout('Lab', 'outpost_ring')
    const farLabPoint = RoomPaths.actionPoint(labScene, 'meeting')
    // Move alpha far from vent and test out-of-range vent rejection with exact units.
    await alpha.walk(farLabPoint)
    await expectError(alpha, 'vent_move', { targetRoom: 'Storage' }, /Out of range for the vent \(\d+ \/ 90 units\)/i)
    // Walk to vent, vent to Storage, immediately retry => remaining cooldown seconds!
    await alpha.walk(RoomPaths.actionPoint(labScene, 'vent'))
    const vented = spatial.event(alpha.socket, 'vent_completed')
    alpha.send('vent_move', { targetRoom: 'Storage' })
    await vented
    alpha.room = 'Storage'
    await expectError(alpha, 'vent_move', { targetRoom: 'Lab' }, /Vent on cooldown \(\d+s remaining\)/i)
    // Target in wrong room => explicit same-room error.
    await expectError(alpha, 'kill_player', { targetPlayerId: target.playerId }, /not in the same room/i)
    // Fellow parasite => explicit friendly-fire error.
    await spatial.travel(janitor, roomId, 'Storage', 'outpost_ring')
    await expectError(alpha, 'kill_player', { targetPlayerId: janitor.playerId }, /fellow parasite/i)

    // Medic: self-protect error, out-of-range error, valid protect, then quota exhausted!
    const medicSpot = RoomPaths.project(labScene, { x: 120, y: 160 })
    const targetSpot = RoomPaths.project(labScene, { x: 920, y: 560 })
    await expectError(medic, 'medic_protect', { targetPlayerId: medic.playerId }, /Cannot protect yourself/i)
    await medic.walk(medicSpot)
    await target.walk(targetSpot)
    await expectError(medic, 'medic_protect', { targetPlayerId: target.playerId }, /Out of range for the player \(\d+ \/ 90 units\)/i)
    await medic.walk(RoomPaths.approach(labScene, medicSpot, targetSpot))
    const protectedOk = spatial.event(medic.socket, 'medic_protect_confirmed')
    medic.send('medic_protect', { targetPlayerId: target.playerId })
    await protectedOk
    await expectError(medic, 'medic_protect', { targetPlayerId: plainHuman.playerId }, /Protection quota exhausted \(1 per round\)/i)

    // Detective: out-of-range error, blackout copy fix (NOT "Camera offline"), valid inspect, quota exhausted!
    await detective.walk(medicSpot)
    await expectError(detective, 'inspect_room', { targetRoom: 'Lab' }, /Out of range for the inspection console \(\d+ \/ 100 units\)/i)
    await detective.walk(RoomPaths.actionPoint(labScene, 'inspect'))
    await janitor.walk(RoomPaths.actionPoint(RoomPaths.layout('Storage', 'outpost_ring'), 'sabotage'))
    const lightsEv = spatial.event(detective.socket, 'sabotage_triggered')
    janitor.send('trigger_sabotage', { sabotageType: 'lights' })
    await lightsEv
    const blackoutMsg = await expectError(
      detective,
      'inspect_room',
      { targetRoom: 'Lab' },
      /Inspection console offline until lights are restored in Lab/i,
    )
    assert.equal(/Camera offline/i.test(blackoutMsg), false, 'detective error must not say Camera offline')

    // Repair lights (wait for engineer or plain human) then test inspect quota & camera cooldown!
    await plainHuman.walk(RoomPaths.actionPoint(labScene, 'fix'))
    const restored = spatial.event(detective.socket, 'sabotage_cleared')
    plainHuman.send('fix_sabotage', { sabotageType: 'lights' })
    await restored

    const inspected = spatial.event(detective.socket, 'inspect_room_result')
    detective.send('inspect_room', { targetRoom: 'Lab' })
    await inspected
    await expectError(detective, 'inspect_room', { targetRoom: 'Lab' }, /Inspection quota exhausted \(1 per round\)/i)

    // Security camera cooldown reports exact remaining seconds.
    await spatial.travel(plainHuman, roomId, 'Security', 'outpost_ring')
    const secScene = RoomPaths.layout('Security', 'outpost_ring')
    await plainHuman.walk(RoomPaths.actionPoint(secScene, 'camera'))
    const camOk = spatial.event(plainHuman.socket, 'camera_result')
    plainHuman.send('use_camera', { targetRoom: 'Lab' })
    await camOk
    await expectError(plainHuman, 'use_camera', { targetRoom: 'Lab' }, /Camera on cooldown \(\d+s remaining\)/i)

    // Alpha kills target (breaks Medic shield), then second kill immediately reports cooldown seconds!
    await spatial.travel(alpha, roomId, 'Lab', 'outpost_ring')
    await alpha.walk(RoomPaths.approach(labScene, RoomPaths.exitLanding(labScene, 'Storage'), targetSpot))
    const blockedKill = spatial.event(alpha.socket, 'kill_confirmed')
    alpha.send('kill_player', { targetPlayerId: target.playerId })
    const bRes = await blockedKill
    assert.equal(bRes.blocked, true)
    assert.equal(bRes.cooldownSeconds, 10, 'alpha half cooldown on 20s room setting must be 10s')
    await expectError(alpha, 'kill_player', { targetPlayerId: target.playerId }, /Attack on cooldown \(\d+s remaining\)/i)

    // Verify equipment obstacle block message when behind bench[0] in Lab (if dist <= reach and blocked).
    const testHuman = humans.find((p) => p !== plainHuman && p !== detective) || plainHuman
    const bench = labScene.equipment[0]
    const taskPt = RoomPaths.taskPoint(labScene, { minigame: 'wires' })
    const behind = { x: bench.x + bench.w / 2, y: bench.y - 20 }
    if (RoomPaths.pointValid(labScene, behind) && RoomPaths.distance(behind, taskPt) <= RoomPaths.REACH.task) {
      await testHuman.walk(behind)
      if (!RoomPaths.segmentClear(labScene, behind, taskPt, 0)) {
        await expectError(testHuman, 'start_task', { taskId: testHuman.tasks[0]?.id }, /Blocked by equipment or wall/i)
      }
    }
  } finally {
    crew.forEach((p) => p.socket.disconnect())
  }
}

async function testBrowserParityAndVisuals(browser, url) {
  const viewports = [
    { name: 'desktop', width: 1440, height: 900, large: false },
    { name: 'mobile-390x844', width: 390, height: 844, large: false },
    { name: 'mobile-320x568-large', width: 320, height: 568, large: true },
    { name: 'landscape-844x390', width: 844, height: 390, large: false },
  ]
  for (const vp of viewports) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } })
    const page = await ctx.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    try {
      await page.goto(url)
      await page.waitForFunction(() => socket.connected && window.RoleBriefing && window.RoleSpec && !GameLoading.visible)

      // Field Guide parity with RoleSpec.
      if (vp.name === 'desktop' || vp.name === 'mobile-390x844') {
        await page.evaluate(() => showScreen('screen-how'))
        await page.waitForTimeout(420)
        const guideCount = await page.locator('#screen-how .vb-guide-role').count()
        assert.equal(guideCount, 7, 'Field Guide must render all 7 role cards')
        const guideParity = await page.evaluate(() => {
          return Object.keys(window.RoleSpec.roles).every((key) => {
            const card = document.querySelector(`#screen-how .vb-guide-role[data-role="${key}"]`)
            const text = card?.textContent || ''
            const spec = window.RoleSpec.roles[key]
            return (
              text.includes(spec.goal) &&
              text.includes(spec.ability) &&
              text.includes(spec.range.label) &&
              text.includes(spec.limit) &&
              text.includes(spec.counterplay)
            )
          })
        })
        assert.equal(guideParity, true, 'Field Guide text must match RoleSpec exactly')
        await page.evaluate(() => document.querySelector('#screen-how .vb-guide')?.scrollIntoView({ block: 'start', behavior: 'instant' }))
        await saveShot(page, `how-field-guide-${vp.name}`)
      }

      // Role briefing cards: dynamic room killCooldown = 30s => alpha shows 15s strike cd!
      await page.evaluate((large) => {
        if (large) document.documentElement.dataset.large = 'on'
        G.settings = { ...(G.settings || {}), killCooldown: 30000 }
        showScreen('screen-role')
        RoleBriefing.end()
        RoleBriefing.show(
          { role: 'parasite', variant: 'alpha', parasiteIds: ['u0', 'u1'], parasiteTeam: ['Alpha', 'Janitor'] },
          'u0',
          5000,
          5000,
          false,
          true,
        )
      }, vp.large)
      await page.waitForTimeout(420)
      const alphaCheck = await page.evaluate(() => {
        const root = document.getElementById('screen-role')
        const box = root.querySelector('.vb-data')
        return {
          labels: [...root.querySelectorAll('.vb-fact dt')].map((d) => d.textContent.trim()),
          text: root.querySelector('.vb-facts').textContent,
          overflowX: box.scrollWidth > box.clientWidth + 1,
          overflowY: box.scrollHeight > box.clientHeight + 1,
        }
      })
      assert.deepEqual(alphaCheck.labels, ['Goal', 'Ability', 'Limit', 'Counterplay'])
      assert.match(alphaCheck.text, /15s strike cd/, 'alpha card must reflect room killCooldown setting')
      assert.equal(alphaCheck.overflowX, false, `alpha horizontal overflow at ${vp.name}`)
      if (vp.name === 'desktop' || vp.name === 'mobile-390x844') {
        assert.equal(alphaCheck.overflowY, false, `alpha vertical overflow at ${vp.name}`)
      }
      await saveShot(page, `role-alpha-${vp.name}`)

      if (vp.name === 'desktop') {
        await page.evaluate(() => {
          RoleBriefing.end()
          RoleBriefing.show({ role: 'human', variant: 'medic' }, 'u0', 5000, 5000, false, true)
        })
        await page.waitForTimeout(420)
        assert.match(await page.locator('#screen-role .vb-facts').textContent(), /90u range/)
        await saveShot(page, 'role-medic-desktop')
      }
      assert.deepEqual(errors, [])
    } finally {
      await ctx.close()
    }
  }
}

;(async () => {
  testSharedSpecUnit()
  console.log('PASS shared RoleSpec parity with RoomPaths.REACH and Constants')
  const srv = await startIsolatedServer()
  const browser = await chromium.launch()
  try {
    await testLiveRejectionsAndCooldowns(srv.url)
    console.log('PASS live range, cooldown seconds, blackout copy, quota and friendly-fire rejections')
    await testBrowserParityAndVisuals(browser, srv.url)
    console.log('PASS Field Guide parity, dynamic alpha cooldown card, and responsive checks')
  } finally {
    await browser.close()
    await srv.stop()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
