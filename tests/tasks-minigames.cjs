// Isolated Socket.IO + Playwright verification for multi-stage tasks, sample carry,
// checkpoint/resume safety, cooperative task assist, idempotent redistribution,
// wires drag preview, modal status header retention, and responsive instrument UI.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { io } = require('socket.io-client')
const Bench = require('../server/Bench')
const { order } = require('../public/js/bench')
const TaskSystem = require('../server/systems/TaskSystem')
const spatial = require('../scripts/spatial-test-helpers')
const orders = require('./orders.cjs')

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
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'parasite-tasks-data-'))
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

function testBenchAndRedistributionUnit() {
  // Memory checkpoint validation & non-mutating reverse copy.
  const mem = Bench.issue('memory')
  const md = order('memory', mem.seed)
  const originalTape2 = [...md.tapes[1]]
  assert.equal(Bench.verifyCheckpoint(mem, { attempt: mem.id, stage: 'tape2', answer: [9, 9, 9] }), null)
  assert.equal(Bench.verifyCheckpoint(mem, { attempt: 'wrong', stage: 'tape2', answer: md.tapes[0] }), null)
  const cp = Bench.verifyCheckpoint(mem, { attempt: mem.id, stage: 'tape2', answer: md.tapes[0] })
  assert.equal(cp?.stage, 'tape2')
  const expectedTape2 = md.reverse ? [...md.tapes[1]].reverse() : md.tapes[1]
  assert.equal(
    Bench.verify(mem, { attempt: mem.id, answer: [...md.tapes[0], ...expectedTape2] }, 2500, {
      kind: 'memory',
      seed: mem.seed,
      stage: 'tape2',
    }),
    true,
    'resumed tape2 must verify at 2500ms',
  )
  assert.equal(
    Bench.verify(mem, { attempt: mem.id, answer: [...md.tapes[0], ...expectedTape2] }, 2500, null),
    false,
    'fresh memory attempt must reject premature completion',
  )
  assert.deepEqual(md.tapes[1], originalTape2, 'memory verify must not mutate tape order')

  // Reboot, scan, cleanse checkpoints.
  const reb = Bench.issue('reboot')
  const rd = order('reboot', reb.seed)
  assert.equal(Bench.verifyCheckpoint(reb, { attempt: reb.id, stage: 'isolated', answer: [9, (rd.fault + 1) % 3] }), null)
  assert.equal(Bench.verifyCheckpoint(reb, { attempt: reb.id, stage: 'isolated', answer: [9, rd.fault] })?.stage, 'isolated')

  const scn = Bench.issue('scan')
  const sd = order('scan', scn.seed)
  assert.equal(Bench.verifyCheckpoint(scn, { attempt: scn.id, stage: 'peak', answer: [(sd.sample + 1) % 6] }), null)
  assert.equal(Bench.verifyCheckpoint(scn, { attempt: scn.id, stage: 'peak', answer: [sd.sample] })?.stage, 'peak')

  const cln = Bench.issue('cleanse')
  const cd = order('cleanse', cln.seed)
  assert.equal(Bench.verifyCheckpoint(cln, { attempt: cln.id, stage: 'source_closed', answer: [cd.sites[1]] }), null)
  assert.equal(Bench.verifyCheckpoint(cln, { attempt: cln.id, stage: 'source_closed', answer: [cd.sites[0]] })?.stage, 'source_closed')

  // Idempotent redistribution preserving stage-2 delivery & checkpoint.
  const sys = new TaskSystem()
  const state = {
    tasks: { h1: [], h2: [] },
    completedTasks: { h1: ['done1'], h2: [] },
  }
  const doneTask = { id: 'done1', minigame: 'code', room: 'Security', isFake: false }
  const fakeTask = { id: 'fake1', minigame: 'wires', room: 'Lab', isFake: true }
  const sampleTask = {
    id: 'scan1_delivery',
    minigame: 'delivery',
    room: 'Lab',
    stage: 2,
    transfer: true,
    isFake: false,
  }
  const cpTask = {
    id: 'mem1',
    minigame: 'memory',
    room: 'Reactor',
    isFake: false,
    checkpoint: { kind: 'memory', seed: mem.seed, stage: 'tape2', state: { tape1: [...md.tapes[0]] } },
  }
  assert.equal(sys.assignTaskToHuman('R1', 'h2', doneTask, 'h1', state), null)
  assert.equal(sys.assignTaskToHuman('R1', 'h2', fakeTask, 'h1', state), null)
  const firstSample = sys.assignTaskToHuman('R1', 'h2', sampleTask, 'h1', state)
  assert(firstSample && firstSample.stage === 2 && firstSample.minigame === 'delivery' && firstSample.room === 'Lab')
  assert.equal(sys.assignTaskToHuman('R1', 'h2', sampleTask, 'h1', state), null, 'duplicate transfer must be skipped')
  const firstCp = sys.assignTaskToHuman('R1', 'h2', cpTask, 'h1', state)
  assert(firstCp && firstCp.checkpoint?.stage === 'tape2' && firstCp.checkpoint.seed === mem.seed)
  assert.match(firstCp.id, /^task_redist_/)
  assert.notEqual(firstCp.id, firstSample.id)
}

async function testLiveCheckpointsAssistAndSampleTransfer(url) {
  const crew = []
  let roomId
  try {
    for (let i = 0; i < 6; i++) {
      const socket = io(url, { transports: ['websocket'], forceNew: true })
      const p = { socket, room: 'Lab' }
      crew.push(p)
      const ack = spatial.event(socket, i ? 'room_joined' : 'room_created')
      socket.emit(
        i ? 'join_room' : 'create_room',
        i
          ? { roomId, playerName: 'Pilot' + i }
          : { playerName: 'Pilot0', settings: { mapId: 'station_core', maxPlayers: 6, taskCount: 8, parasiteCount: 1 } },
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
    await spatial.pause(150)

    const humans = crew.filter((p) => p.role === 'human')
    const parasite = crew.find((p) => p.role === 'parasite')
    const [owner, helper, receiver] = humans

    // 1. Test checkpoint save + forged rejection + cancel + resume on same seed.
    const cpTask = owner.tasks.find((t) => ['reboot', 'cleanse', 'memory', 'scan'].includes(t.minigame))
    assert(cpTask, 'expected at least one multi-stage checkpointable task in 8-task shift')
    await spatial.travel(owner, roomId, cpTask.room)
    await owner.walk(spatial.P.taskPoint(spatial.P.layout(cpTask.room), cpTask))

    let parasiteSawStation = false
    parasite.socket.on('task_station_active', () => (parasiteSawStation = true))

    const started1 = spatial.event(owner.socket, 'task_started')
    owner.send('start_task', { taskId: cpTask.id })
    const start1 = await started1
    const d1 = order(cpTask.minigame, start1.attempt.seed)
    const stagePayload =
      cpTask.minigame === 'memory'
        ? { stage: 'tape2', answer: [...d1.tapes[0]] }
        : cpTask.minigame === 'reboot'
          ? { stage: 'isolated', answer: [9, d1.fault] }
          : cpTask.minigame === 'scan'
            ? { stage: 'peak', answer: [d1.sample] }
            : { stage: 'source_closed', answer: [d1.sites[0]] }

    // Forged checkpoint and wrong attempt ID rejected.
    const err1 = spatial.event(owner.socket, 'error')
    owner.send('task_checkpoint', { taskId: cpTask.id, attempt: 'bad-id', ...stagePayload })
    await err1
    const err2 = spatial.event(owner.socket, 'error')
    owner.send('task_checkpoint', { taskId: cpTask.id, attempt: start1.attempt.id, stage: stagePayload.stage, answer: [999] })
    await err2

    // Valid checkpoint persisted.
    const savedEv = spatial.event(owner.socket, 'task_checkpoint_saved')
    owner.send('task_checkpoint', { taskId: cpTask.id, attempt: start1.attempt.id, ...stagePayload })
    const saved = await savedEv
    assert.equal(saved.checkpoint.seed, start1.attempt.seed)
    assert.equal(saved.checkpoint.stage, stagePayload.stage)

    // Cancel and reopen => resumes same seed + checkpoint!
    const interrupted = spatial.event(owner.socket, 'task_interrupted')
    owner.send('cancel_task', { taskId: cpTask.id })
    await interrupted
    const started2 = spatial.event(owner.socket, 'task_started')
    owner.send('start_task', { taskId: cpTask.id })
    const start2 = await started2
    assert.equal(start2.attempt.seed, start1.attempt.seed, 'resumed task must retain original seed')
    assert.equal(start2.checkpoint?.stage, stagePayload.stage, 'resumed task must return saved checkpoint')
    assert.equal(parasiteSawStation, false, 'parasites must never receive task_station_active')

    // 2. Cooperative assist: reject parasite & wrong room, accept living human in range.
    const parasiteErr = spatial.event(parasite.socket, 'error')
    parasite.send('task_assist', { ownerId: owner.playerId, taskId: cpTask.id })
    await parasiteErr

    await spatial.travel(helper, roomId, cpTask.room)
    await helper.walk(spatial.P.taskPoint(spatial.P.layout(cpTask.room), cpTask))
    const ownerAssist = spatial.event(owner.socket, 'task_assist_updated', (d) => d.active && d.role === 'owner')
    const helperAssist = spatial.event(helper.socket, 'task_assist_updated', (d) => d.active && d.role === 'helper')
    helper.send('task_assist', { ownerId: owner.playerId, taskId: cpTask.id })
    await Promise.all([ownerAssist, helperAssist])

    // Finish task (if memory resumed at tape2, wait >= 2450ms; if scan transfer, expect sample_ready!).
    if (cpTask.minigame === 'memory') await spatial.pause(2500)
    const sol = await orders.solution(start2)
    const ownerClear = spatial.event(owner.socket, 'task_assist_updated', (d) => !d.active)
    const helperClear = spatial.event(helper.socket, 'task_assist_updated', (d) => !d.active)
    const doneEv = spatial.event(owner.socket, cpTask.transfer ? 'sample_ready' : 'task_completed')
    const updEv = spatial.event(owner.socket, 'tasks_updated')
    owner.send('submit_task_early', { taskId: cpTask.id, ...sol })
    const doneRes = await doneEv
    const updRes = await updEv
    await Promise.all([ownerClear, helperClear])
    if (cpTask.transfer) {
      assert.equal(updRes.completedTasks.length, 0, 'stage-1 sample pickup must stay unpaid')
    } else {
      assert.equal(doneRes.assisted, true, 'assisted completion must flag assisted: true')
      assert.equal(updRes.completedTasks.length, 1, 'assisted completion must count exactly once')
    }

    // 3. Test sample carry -> permanent exit -> task_redistributed preserves stage-2 delivery -> 1 credit!
    const sampleCarrier = humans.find((h) => h.tasks.some((t) => t.transfer && t.minigame === 'scan'))
    if (sampleCarrier && sampleCarrier !== receiver) {
      const scanTask = sampleCarrier.tasks.find((t) => t.transfer && t.minigame === 'scan')
      if (!(sampleCarrier === owner && cpTask === scanTask)) {
        await spatial.travel(sampleCarrier, roomId, scanTask.room)
        await sampleCarrier.walk(spatial.P.taskPoint(spatial.P.layout(scanTask.room), scanTask))
        const st = spatial.event(sampleCarrier.socket, 'task_started')
        sampleCarrier.send('start_task', { taskId: scanTask.id })
        const sAck = await st
        const sSol = await orders.solution(sAck)
        const sReady = spatial.event(sampleCarrier.socket, 'sample_ready')
        const sUpd = spatial.event(sampleCarrier.socket, 'tasks_updated')
        sampleCarrier.send('submit_task_early', { taskId: scanTask.id, ...sSol })
        await sReady
        const carrierTasks = await sUpd
        const stage2 = carrierTasks.tasks.find((t) => t.stage === 2 && t.minigame === 'delivery')
        assert(stage2 && stage2.room === 'Lab')
      }
      const redistPromises = humans
        .filter((h) => h !== sampleCarrier)
        .map((h) =>
          new Promise((resolve) => {
            const onR = (d) => resolve({ h, d })
            h.socket.once('task_redistributed', onR)
            setTimeout(() => {
              h.socket.off('task_redistributed', onR)
              resolve(null)
            }, 3000)
          }),
        )
      const leftEv = spatial.event(sampleCarrier.socket, 'left_game')
      sampleCarrier.send('exit_game')
      await leftEv
      const redistHits = (await Promise.all(redistPromises)).filter(Boolean)
      const sampleHit = redistHits.find((item) => item.d.transferredSample)
      assert(sampleHit, 'leaving with a sealed sample must notify receiving human with transferredSample: true')
    }
  } finally {
    crew.forEach((p) => p.socket.disconnect())
  }
}

async function testBrowserInstrumentUxAndSheets(browser, url) {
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
      await page.waitForFunction(() => socket.connected && window.ServiceBench && !GameLoading.visible)
      await page.evaluate((large) => {
        if (large) document.documentElement.dataset.large = 'on'
        showScreen('screen-game')
        G.roomId = 'TEST'
        G.playerId = 'u0'
        G.currentRoom = 'Lab'
        G.role = 'human'
        G.isAlive = true
      }, vp.large)
      await page.waitForTimeout(420)

      // 1. Wires drag preview + pointercancel cleanup + retained Station header.
      await page.evaluate(() => {
        const task = { id: 'w1', name: 'Reconnect Wires', minigame: 'wires', room: 'Lab' }
        G.tasks = [task]
        G.activeTaskId = task.id
        openMinigame(task, { attempt: { id: 'a1', seed: 12345, kind: 'wires' } })
      })
      const headerWires = await page.locator('#modal-task-info').textContent()
      assert.match(headerWires, /Station: Lab/, 'modal-task-info must retain station context')
      if (vp.name === 'desktop') {
        const startBtn = page.locator('.service-bench .keys > div:first-child button').first()
        const endBtn = page.locator('.service-bench .keys > div:nth-child(2) button').first()
        const sb = await startBtn.boundingBox()
        const eb = await endBtn.boundingBox()
        await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2)
        await page.mouse.down()
        await page.mouse.move(eb.x - 12, eb.y + eb.height / 2, { steps: 6 })
        assert.equal(await page.locator('.wire-drag-preview path').count(), 1, 'wires drag must show preview cable')
        await saveShot(page, 'wires-drag-preview')
        await page.evaluate(() => {
          const btn = document.querySelector('.service-bench .keys > div:first-child button')
          btn.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true }))
        })
        await page.mouse.up()
        assert.equal(await page.locator('.wire-drag-preview path').count(), 0, 'pointercancel must clear preview cable')
      }

      // 2. Resumed reboot checkpoint + retained stage header.
      await page.evaluate(() => {
        const seed = 777
        const d = ServiceBench.order('reboot', seed)
        const cp = { kind: 'reboot', seed, stage: 'isolated', state: { fault: d.fault } }
        const task = { id: 'r1', name: 'Reboot System', minigame: 'reboot', room: 'Storage', checkpoint: cp }
        G.tasks = [task]
        G.activeTaskId = task.id
        G.activeTaskCheckpoint = cp
        openMinigame(task, { attempt: { id: 'a2', seed, kind: 'reboot' }, checkpoint: cp })
      })
      assert.match(await page.locator('#modal-task-info').textContent(), /Checkpoint saved/)
      assert.match(await page.locator('.bench-meta').textContent(), /Resumed/)
      const overflowReboot = await page.evaluate(() => {
        const box = document.querySelector('#minigame-modal .modal-box')
        return box.scrollWidth > box.clientWidth + 1
      })
      assert.equal(overflowReboot, false, `reboot modal horizontal overflow at ${vp.name}`)
      await page.waitForTimeout(260)
      await saveShot(page, `reboot-resumed-${vp.name}`)

      // 3. Stage-2 sample delivery header & pills.
      if (vp.name === 'desktop' || vp.name === 'mobile-390x844') {
        await page.evaluate(() => {
          const task = { id: 'd1', name: 'Seal sample · Lab', minigame: 'delivery', room: 'Lab', stage: 2, transfer: true }
          G.tasks = [task]
          G.activeTaskId = task.id
          G.activeTaskCheckpoint = null
          G.taskAssist = { active: true, role: 'owner', taskId: 'd1', helpers: ['Carol'] }
          openMinigame(task, { attempt: { id: 'a3', seed: 99, kind: 'delivery' } })
        })
        const deliveryInfo = await page.locator('#modal-task-info').textContent()
        assert.match(deliveryInfo, /Station: Lab/)
        assert.match(deliveryInfo, /Stage 2 \/ 2/)
        assert.match(deliveryInfo, /Assisted by Carol/)
        assert.match(await page.locator('.bench-meta').textContent(), /Stage 2 \/ 2/)
        await saveShot(page, `delivery-stage2-${vp.name}`)
      }
      assert.deepEqual(errors, [])
    } finally {
      await ctx.close()
    }
  }
}

;(async () => {
  testBenchAndRedistributionUnit()
  console.log('PASS unit checkpoint validators, non-mutating memory reverse, and idempotent redistribution')
  const srv = await startIsolatedServer()
  const browser = await chromium.launch()
  try {
    await testLiveCheckpointsAssistAndSampleTransfer(srv.url)
    console.log('PASS live checkpoints, forged rejection, cooperative assist, and sample redistribution')
    await testBrowserInstrumentUxAndSheets(browser, srv.url)
    console.log('PASS wires drag preview, modal header retention, resumed pills, and responsive matrix')
  } finally {
    await browser.close()
    await srv.stop()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
