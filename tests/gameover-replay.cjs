// Isolated verification for Game Over ending scenes, honest structured timeline
// metadata, Truth Timeline replay map/markers/controls, rematch cleanup, and
// 15-player responsive layout across all target viewports.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const spatial = require('../scripts/spatial-test-helpers')
const RoomPaths = require('../public/js/room-paths')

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
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'parasite-replay-data-'))
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(port), PARASITE_DATA_DIR: dataDir, PARASITE_WORKERS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let logs = ''
  child.stdout.on('data', (chunk) => (logs += chunk.toString()))
  child.stderr.on('data', (chunk) => (logs += chunk.toString()))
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

async function saveGrayShot(page, name) {
  if (!sheetDir) return
  const prev = await page.evaluate(() => {
    const old = document.documentElement.style.filter
    document.documentElement.style.filter = 'grayscale(1)'
    return old
  })
  await page.screenshot({ path: path.join(sheetDir, name + '.png') })
  await page.evaluate((old) => {
    document.documentElement.style.filter = old
  }, prev)
}

function make15Players() {
  return Array.from({ length: 15 }, (_, i) => ({
    id: `p${i}`,
    name: i === 1 ? 'WWWWWWWWWWWWWWWWWWWW' : `Pilot ${String(i + 1).padStart(2, '0')}`,
    alive: i !== 14 && i !== 12,
    disconnected: i === 13,
    role: i < 2 ? 'parasite' : 'human',
    variant: i === 0 ? 'alpha' : i === 2 ? 'medic' : i === 3 ? 'detective' : 'human',
    crewSeat: i,
    stats: {
      tasks: i < 2 ? 0 : (i % 5) + 1,
      reports: i % 3,
      sabotages: i < 2 ? i + 1 : 0,
      saves: i === 2 ? 2 : 0,
      survival: 65 + i * 11,
    },
  }))
}

async function testEndingsAndReplayUnit(browser, url) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))

  try {
    await page.goto(url)
    await page.waitForFunction(() => socket.connected && window.Incident && !GameLoading.visible)

    const modes = [
      ['humans', 'All tasks done', 'power', 'POWER RESTORED'],
      ['humans', 'All parasites eliminated', 'clear', 'SECTOR CLEARED'],
      ['humans', 'Evacuation complete', 'rescue', 'CREW EVACUATED'],
      ['parasites', 'Reactor exploded!', 'fire', 'CORE MELTDOWN'],
      ['parasites', 'Parasites outnumber humans', 'breach', 'HULL BREACHED'],
    ]

    const htmlSet = new Set()
    for (const [winner, reason, expectedMode, expectedStamp] of modes) {
      const info = await page.evaluate(
        ([winner, reason]) => {
          const players = [
            { id: 'u0', name: 'Alice', role: 'human', alive: true, crewSeat: 0, stats: { tasks: 4, reports: 1, survival: 120 } },
            { id: 'u1', name: 'Bob', role: 'parasite', alive: false, crewSeat: 1, stats: { sabotages: 2, reports: 0, survival: 80 } },
            { id: 'u2', name: 'Carol', role: 'human', alive: true, crewSeat: 2, stats: { tasks: 3, reports: 0, survival: 120 } },
            { id: 'u3', name: 'Dave', role: 'human', alive: false, crewSeat: 3, stats: { tasks: 1, reports: 1, survival: 45 } },
          ]
          G.playerId = 'u0'
          G.role = 'human'
          renderGameOver({ winner, reason, players, timeline: [] })
          const screen = document.getElementById('screen-gameover')
          return {
            ending: screen.dataset.ending,
            html: document.querySelector('.in-ending')?.innerHTML || '',
            stamp: document.querySelector('.end-stamp')?.textContent || '',
            hasMotif: Boolean(document.querySelector(`.end-motif-${screen.dataset.ending} svg`)),
            hasImgClass: Boolean(document.querySelector(`.in-ending img.end-${screen.dataset.ending}`)),
          }
        },
        [winner, reason],
      )
      assert.equal(info.ending, expectedMode, `dataset.ending mismatch for ${reason}`)
      assert.equal(info.stamp, expectedStamp, `end-stamp mismatch for ${reason}`)
      assert.equal(info.hasMotif, true, `missing motif SVG for ${expectedMode}`)
      assert.equal(info.hasImgClass, true, `missing img class for ${expectedMode}`)
      htmlSet.add(info.html)
      if (expectedMode !== 'rescue') {
        await page.waitForTimeout(380)
        await saveShot(page, `ending-${expectedMode}`)
        if (expectedMode === 'power' || expectedMode === 'clear' || expectedMode === 'fire' || expectedMode === 'breach') {
          await saveGrayShot(page, `ending-${expectedMode}-gray`)
        }
      }
    }
    assert.equal(htmlSet.size, 5, 'all 5 ending modes must render distinct markup')

    // Re-running renderGameOver clears prior reveal timers without duplicate SFX/errors.
    await page.evaluate(() => {
      const players = [
        { id: 'u0', name: 'Alice', role: 'human', alive: true, crewSeat: 0 },
        { id: 'u1', name: 'Bob', role: 'parasite', alive: false, crewSeat: 1 },
      ]
      window.__parasiteSfxCalls = 0
      const origSfx = window.sfx
      window.sfx = (name) => {
        if (name === 'roleParasite') window.__parasiteSfxCalls++
        return origSfx?.(name)
      }
      renderGameOver({ winner: 'humans', reason: 'All parasites eliminated', players, timeline: [] })
      renderGameOver({ winner: 'humans', reason: 'All parasites eliminated', players, timeline: [] })
      renderGameOver({ winner: 'humans', reason: 'All parasites eliminated', players, timeline: [] })
    })
    await page.waitForTimeout(550)
    const sfxCount = await page.evaluate(() => window.__parasiteSfxCalls)
    assert.equal(sfxCount, 1, `expected stale reveal timers to be cleared, got ${sfxCount} parasite reveals`)

    // Truth Timeline honesty invariants + markers + expand map + transport + keyboard + participant filter.
    await page.evaluate(() => {
      const players = [
        { id: 'u0', name: 'Alice', role: 'human', alive: true, crewSeat: 0 },
        { id: 'u1', name: 'Bob', role: 'parasite', alive: false, crewSeat: 1 },
        { id: 'u2', name: 'Carol', role: 'human', alive: false, crewSeat: 2 },
        { id: 'u3', name: 'Dave', role: 'human', alive: true, crewSeat: 3 },
      ]
      const timeline = [
        { seq: 2, t: 0, type: 'start', text: 'Game started' },
        {
          seq: 3,
          t: 5,
          type: 'move',
          text: 'Alice arrived in Reactor',
          room: 'Reactor',
          fromRoom: 'Lab',
          mapId: 'outpost_ring',
          actorId: 'u0',
          participants: [{ id: 'u0', name: 'Alice', role: 'mover' }],
        },
        {
          seq: 4,
          t: 11,
          type: 'vent',
          text: 'Bob vented from Security to MedBay',
          room: 'MedBay',
          fromRoom: 'Security',
          mapId: 'outpost_ring',
          actorId: 'u1',
          participants: [{ id: 'u1', name: 'Bob', role: 'actor' }],
        },
        {
          seq: 5,
          t: 18,
          type: 'kill',
          text: 'Bob killed Carol in MedBay',
          room: 'MedBay',
          mapId: 'outpost_ring',
          actorId: 'u1',
          participants: [
            { id: 'u1', name: 'Bob', role: 'killer' },
            { id: 'u2', name: 'Carol', role: 'victim' },
          ],
        },
        {
          seq: 6,
          t: 24,
          type: 'claim',
          text: 'Alice mentioned Dave in chat',
        },
        {
          seq: 7,
          t: 31,
          type: 'report',
          text: "Dave reported Carol's body",
          room: 'MedBay',
          mapId: 'outpost_ring',
          actorId: 'u3',
          participants: [
            { id: 'u3', name: 'Dave', role: 'reporter' },
            { id: 'u2', name: 'Carol', role: 'victim' },
          ],
        },
      ]
      G.playerId = 'u0'
      G.players = players
      renderGameOver({ winner: 'humans', reason: 'All parasites eliminated', players, timeline })
    })

    await page.locator('.event-review summary').click()
    // Event 0 ('start'): unrecorded sector, unrecorded participants, earlier records expired note.
    let state = await page.evaluate(() => ({
      quiet: document.querySelector('.sector-quiet')?.textContent || '',
      pins: document.querySelectorAll('.sector-pin').length,
      links: document.querySelectorAll('.sector-link').length,
      mapSource: document.querySelector('.map-source')?.textContent || '',
      participants: document.querySelector('.record-participants')?.textContent || '',
      ticks: document.querySelectorAll('.scrub-tick').length,
      valueText: document.querySelector('.event-review input')?.getAttribute('aria-valuetext') || '',
      playPressed: document.querySelector('.transport button:nth-child(2)')?.getAttribute('aria-pressed'),
    }))
    assert.match(state.quiet, /No sector recorded/)
    assert.equal(state.pins, 0)
    assert.equal(state.links, 0)
    assert.equal(state.mapSource, '')
    assert.match(state.participants, /Participants not recorded/)
    assert.equal(state.ticks, 6)
    assert.match(state.valueText, /earlier records expired/)
    assert.equal(state.playPressed, 'false')
    await saveShot(page, 'replay-unrecorded')

    // Event 1 ('move'): solid recorded origin -> destination link.
    await page.locator('.transport button').nth(2).click()
    state = await page.evaluate(() => ({
      moveLink: document.querySelectorAll('.sector-link-move').length,
      ventLink: document.querySelectorAll('.sector-link-vent').length,
      origin: document.querySelectorAll('.sector-origin').length,
      mapSource: document.querySelector('.map-source')?.textContent || '',
      participants: document.querySelector('.record-participants')?.textContent || '',
    }))
    assert.equal(state.moveLink, 1)
    assert.equal(state.ventLink, 0)
    assert.equal(state.origin, 1)
    assert.equal(state.mapSource, 'Outpost Ring / Lab → Reactor')
    assert.match(state.participants, /Alice \(mover\)/)

    // Event 2 ('vent'): dashed vent link + clickable room markers.
    await page.locator('.transport button').nth(2).click()
    state = await page.evaluate(() => ({
      ventLink: document.querySelectorAll('.sector-link-vent').length,
      mapSource: document.querySelector('.map-source')?.textContent || '',
      markers: document.querySelectorAll('.sector-marker').length,
      medbayCount: document.querySelector('.sector-marker[data-room="MedBay"]')?.textContent || '',
    }))
    assert.equal(state.ventLink, 1)
    assert.equal(state.mapSource, 'Outpost Ring / Security → MedBay')
    assert.equal(state.markers, 2)
    assert.equal(state.medbayCount, '3')
    await saveShot(page, 'replay-split')

    // Expand map toggle enlarges map without horizontal overflow.
    const splitWidth = await page.locator('.in-sector').evaluate((el) => el.getBoundingClientRect().width)
    await page.locator('.map-expand-btn').click()
    assert.equal(await page.locator('.map-expand-btn').getAttribute('aria-pressed'), 'true')
    const expandedWidth = await page.locator('.in-sector').evaluate((el) => el.getBoundingClientRect().width)
    assert(expandedWidth > splitWidth + 120, `expected expanded map wider than split (${expandedWidth} vs ${splitWidth})`)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false)
    await saveShot(page, 'replay-expanded')
    await page.locator('.map-expand-btn').click()
    assert.equal(await page.locator('.map-expand-btn').getAttribute('aria-pressed'), 'false')

    // Clicking Reactor room marker jumps back to Reactor event (index 1).
    await page.locator('.sector-marker[data-room="Reactor"]').click()
    assert.equal(await page.locator('.event-review input').inputValue(), '1')

    // Event 3 ('kill'): NO fromRoom => zero origin-destination link; shows both killer and victim!
    await page.locator('.event-review input').fill('3')
    state = await page.evaluate(() => ({
      links: document.querySelectorAll('.sector-link').length,
      participants: document.querySelector('.record-participants')?.textContent || '',
      mapSource: document.querySelector('.map-source')?.textContent || '',
    }))
    assert.equal(state.links, 0, 'events without fromRoom must never fabricate route links')
    assert.match(state.participants, /Bob \(killer\)/)
    assert.match(state.participants, /Carol \(victim\)/)
    assert.equal(state.mapSource, 'Outpost Ring / MedBay')

    // Event 4 ('claim' with text naming Alice & Dave but NO actorId/participants): MUST NOT scrape text!
    await page.locator('.event-review input').fill('4')
    assert.match(await page.locator('.record-participants').textContent(), /Participants not recorded/)
    assert.match(await page.locator('.sector-quiet').textContent(), /No sector recorded/)
    assert.equal(await page.locator('.sector-link').count(), 0)

    // Keyboard shortcuts on .event-review container (Space play/pause, ArrowLeft/ArrowRight step).
    await page.locator('.event-review input').fill('1')
    await page.evaluate(() => {
      const box = document.querySelector('.event-review')
      box.tabIndex = -1
      box.focus()
    })
    await page.keyboard.press('ArrowRight')
    assert.equal(await page.locator('.event-review input').inputValue(), '2')
    await page.keyboard.press('ArrowLeft')
    assert.equal(await page.locator('.event-review input').inputValue(), '1')
    await page.keyboard.press('Space')
    assert.equal(await page.locator('.transport button').nth(1).getAttribute('aria-pressed'), 'true')
    assert.equal(await page.locator('.transport button').nth(1).textContent(), 'Pause')

    // visibilitychange immediately pauses playback.
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
      document.dispatchEvent(new Event('visibilitychange'))
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
    })
    assert.equal(await page.locator('.transport button').nth(1).getAttribute('aria-pressed'), 'false')
    assert.equal(await page.locator('.transport button').nth(1).textContent(), 'Play')

    // Selecting <select> and pressing ArrowDown must NOT hijack replay seeking.
    await page.locator('.transport select').focus()
    await page.locator('.transport select').selectOption('2')
    assert.equal(await page.locator('.transport select').inputValue(), '2')
    assert.equal(await page.locator('.event-review input').inputValue(), '1')

    // Participant filter includes victims (Carol, never an actorId!).
    await page.locator('.in-actor').selectOption('u2')
    assert.equal(await page.locator('.truth-timeline-item:not([hidden])').count(), 2)
    // Filter to 0 matches => exact 'No matching records' + speed disabled.
    await page.locator('.log-filter select').selectOption('vent')
    assert.equal(await page.locator('.event-review output').textContent(), 'No matching records')
    assert.equal(await page.locator('.transport select').isDisabled(), true)
    assert.equal(await page.locator('.transport button').nth(1).isDisabled(), true)

    assert.deepEqual(errors, [])
  } finally {
    await ctx.close()
  }
}

async function testLiveRoundMetadataAndRematch(browser, url) {
  const contexts = await Promise.all(
    Array.from({ length: 4 }, () => browser.newContext({ viewport: { width: 1280, height: 760 } })),
  )
  const pages = await Promise.all(contexts.map((c) => c.newPage()))
  const errors = []
  for (const p of pages) p.on('pageerror', (e) => errors.push(e.message))

  try {
    await Promise.all(
      pages.map(async (p) => {
        p.setDefaultTimeout(15000)
        await p.goto(url)
        await p.waitForFunction(() => socket.connected && window.Incident && !GameLoading.visible)
        await p.evaluate(() => {
          window.audit = { clues: [], gameOver: null, votingResults: null }
          socket.on('clue_event', (d) => window.audit.clues.push(d))
          socket.on('game_over', (d) => (window.audit.gameOver = d))
          socket.on('voting_results', (d) => (window.audit.votingResults = d))
        })
      }),
    )

    const [host] = pages
    const roomId = await host.evaluate(
      () =>
        new Promise((resolve) => {
          socket.once('room_created', (d) => resolve(d.roomId))
          socket.emit('create_room', {
            look: '0000',
            playerName: 'Host',
            settings: {
              maxPlayers: 6,
              parasiteCount: 1,
              enableRoleVariants: false,
              anonymousVoting: true,
              mapId: 'station_core',
              meetingDuration: 10000,
              votingDuration: 10000,
            },
          })
        }),
    )
    await Promise.all(
      pages.slice(1).map((p, i) =>
        p.evaluate(
          ({ roomId, i }) =>
            new Promise((resolve) => {
              socket.once('room_joined', () => resolve())
              socket.emit('join_room', { look: '0000', playerName: 'Crew' + (i + 1), roomId })
            }),
          { roomId, i },
        ),
      ),
    )

    const ids = await Promise.all(pages.map((p) => p.evaluate(() => G.playerId)))
    const rolePromise = pages.map((p) =>
      p.evaluate(() => new Promise((resolve) => socket.once('role_assigned', resolve))),
    )
    await host.evaluate((roomId) => socket.emit('start_game', { roomId }), roomId)
    const roles = await Promise.all(rolePromise)
    const pIdx = roles.findIndex((r) => r.role === 'parasite')
    const hIndices = roles.map((r, i) => (r.role !== 'parasite' ? i : -1)).filter((i) => i >= 0)
    const parasite = pages[pIdx]
    const witness = pages[hIndices[0]]
    const victim = pages[hIndices[1]]
    await pages[0].waitForSelector('#screen-game.active', { timeout: 20000 })

    // Move parasite out to Reactor then back to Lab so a real 'move' event with fromRoom is logged.
    const moveTo = async (p, targetRoom) => {
      const pid = await p.evaluate(() => G.playerId)
      const curRoom = await p.evaluate(() => G.currentRoom)
      if (curRoom === targetRoom) return
      const door = RoomPaths.actionPoint(RoomPaths.layout(curRoom, 'station_core'), 'exit', targetRoom)
      await p.evaluate(
        ({ roomId, pid, curRoom, door }) =>
          new Promise((resolve, reject) => {
            const rid = 'mv-' + Math.random().toString(36).slice(2)
            const t = setTimeout(() => reject(new Error('walk timeout')), 8000)
            const onWalk = (d) => {
              if (d.requestId !== rid) return
              clearTimeout(t)
              socket.off('room_walk', onWalk)
              setTimeout(resolve, (d.duration || 0) + 120)
            }
            socket.on('room_walk', onWalk)
            socket.emit('walk_in_room', { roomId, playerId: pid, room: curRoom, point: door, requestId: rid })
          }),
        { roomId, pid, curRoom, door },
      )
      await p.evaluate(
        ({ roomId, pid, targetRoom }) =>
          new Promise((resolve, reject) => {
            const t = setTimeout(() => reject(new Error('move timeout')), 8000)
            const onMove = (d) => {
              if (d.currentRoom !== targetRoom) return
              clearTimeout(t)
              socket.off('room_moved', onMove)
              resolve()
            }
            socket.on('room_moved', onMove)
            socket.emit('move_to_room', { roomId, playerId: pid, targetRoom })
          }),
        { roomId, pid, targetRoom },
      )
      await p.waitForTimeout(2150)
    }

    await moveTo(parasite, 'Reactor')
    await moveTo(parasite, 'Lab')

    // Call emergency meeting from witness & vote out the parasite (anonymous voting enabled!).
    const witnessId = ids[hIndices[0]]
    const parasiteId = ids[pIdx]
    const meetingPoint = RoomPaths.actionPoint(RoomPaths.layout('Lab', 'station_core'), 'meeting')
    await witness.evaluate(
      ({ roomId, witnessId, meetingPoint }) =>
        new Promise((resolve, reject) => {
          const rid = 'mtg-' + Math.random().toString(36).slice(2)
          const t = setTimeout(() => reject(new Error('walk meeting timeout')), 8000)
          const onWalk = (d) => {
            if (d.requestId !== rid) return
            clearTimeout(t)
            socket.off('room_walk', onWalk)
            setTimeout(resolve, (d.duration || 0) + 120)
          }
          socket.on('room_walk', onWalk)
          socket.emit('walk_in_room', { roomId, playerId: witnessId, room: 'Lab', point: meetingPoint, requestId: rid })
        }),
      { roomId, witnessId, meetingPoint },
    )
    await witness.evaluate(({ roomId, witnessId }) => socket.emit('call_emergency', { roomId, playerId: witnessId }), {
      roomId,
      witnessId,
    })
    await witness.waitForSelector('#screen-meeting.active', { timeout: 10000 })
    await witness.waitForSelector('#screen-voting.active', { timeout: 16000 })

    // Vote out parasite (victim & witness & other human vote parasite; parasite skips).
    for (const p of pages) {
      const pid = await p.evaluate(() => G.playerId)
      const votedPlayerId = pid === parasiteId ? 'skip' : parasiteId
      await p.evaluate(
        ({ roomId, pid, votedPlayerId }) => socket.emit('submit_vote', { roomId, playerId: pid, votedPlayerId }),
        { roomId, pid, votedPlayerId },
      )
    }

    await witness.waitForSelector('#screen-gameover.active', { timeout: 18000 })
    const audit = await witness.evaluate(() => window.audit)
    assert.equal(audit.votingResults.votes, null, 'anonymous voting must redact raw ballot map')
    assert.equal(audit.gameOver.winner, 'humans')
    assert.equal(audit.gameOver.reason, 'All parasites eliminated')

    // Live clue_event payloads MUST NOT leak private structured review metadata.
    for (const clue of audit.clues) {
      assert.deepEqual(Object.keys(clue).sort(), ['t', 'text', 'type'], 'live clue_event leaked extra fields')
    }

    const tl = audit.gameOver.timeline
    const moveEv = tl.find((e) => e.type === 'move' && e.actorId === parasiteId && e.room === 'Reactor')
    assert(moveEv, 'expected recorded move event to Reactor')
    assert.equal(moveEv.fromRoom, 'Lab', 'expected structured fromRoom on move event')
    assert.equal(moveEv.mapId, 'station_core')
    assert(Array.isArray(moveEv.participants) && moveEv.participants[0]?.id === parasiteId)

    const mtgEv = tl.find((e) => e.type === 'meeting')
    assert(mtgEv, 'expected recorded meeting event')
    assert.equal(mtgEv.actorId, witnessId)
    assert.equal(mtgEv.room, 'Lab')
    assert(mtgEv.participants?.some((p) => p.id === witnessId && p.role === 'caller'))

    const ejectEv = tl.find((e) => e.type === 'vote' && /ejected/i.test(e.text))
    assert(ejectEv, 'expected recorded ejection event')
    assert.deepEqual(
      ejectEv.participants?.map((p) => ({ id: p.id, role: p.role })),
      [{ id: parasiteId, role: 'ejected' }],
      'anonymous vote ejection must record only ejected participant, never voters',
    )

    // Verify rematch cleanly removes all replay/ending DOM artifacts.
    for (const p of pages) await p.locator('#btn-rematch').click()
    await witness.waitForSelector('#screen-lobby.active', { timeout: 15000 })
    assert.equal(await witness.locator('.event-review,.in-cut,.truth-timeline-item,.in-ending').count(), 0)
    assert.deepEqual(errors, [])
  } finally {
    await Promise.all(contexts.map((c) => c.close()))
  }
}

async function test15PlayerMatrix(browser, url) {
  const viewports = [
    { name: '1440x900', width: 1440, height: 900, large: false },
    { name: '1366x768', width: 1366, height: 768, large: false },
    { name: '768x1024', width: 768, height: 1024, large: false },
    { name: '390x844', width: 390, height: 844, large: false },
    { name: '320x568-large', width: 320, height: 568, large: true },
    { name: '844x390', width: 844, height: 390, large: false },
  ]
  const players = make15Players()
  const timeline = [
    { seq: 1, t: 0, type: 'start', text: 'Game started' },
    {
      seq: 2,
      t: 8,
      type: 'move',
      text: 'WWWWWWWWWWWWWWWWWWWW arrived in Security',
      fromRoom: 'Lab',
      room: 'Security',
      mapId: 'station_core',
      actorId: 'p1',
      participants: [{ id: 'p1', name: 'WWWWWWWWWWWWWWWWWWWW', role: 'mover' }],
    },
    {
      seq: 3,
      t: 14,
      type: 'kill',
      text: 'Pilot 01 killed Pilot 15 in Security',
      room: 'Security',
      mapId: 'station_core',
      actorId: 'p0',
      participants: [
        { id: 'p0', name: 'Pilot 01', role: 'killer' },
        { id: 'p14', name: 'Pilot 15', role: 'victim' },
      ],
    },
  ]

  for (const vp of viewports) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } })
    const page = await ctx.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    try {
      await page.goto(url)
      await page.waitForFunction(() => socket.connected && window.Incident && !GameLoading.visible)
      await page.evaluate(
        ({ players, timeline, large }) => {
          if (large) document.documentElement.dataset.large = 'on'
          G.playerId = 'p2'
          G.players = players
          renderGameOver({
            winner: 'parasites',
            reason: 'Parasites outnumber humans',
            players,
            timeline,
          })
          document.querySelector('#screen-gameover').scrollTop = 0
        },
        { players, timeline, large: vp.large },
      )
      await page.waitForSelector('.result-card')
      const overflowClosed = await page.evaluate(() => ({
        doc: document.documentElement.scrollWidth > innerWidth + 1,
        badCards: Array.from(document.querySelectorAll('#gameover-results .result-card')).filter(
          (c) => c.scrollWidth > c.clientWidth + 1,
        ).length,
      }))
      assert.equal(overflowClosed.doc, false, `horizontal overflow (closed) at ${vp.name}`)
      assert.equal(overflowClosed.badCards, 0, `card overflow at ${vp.name}`)

      await page.locator('.event-review summary').click()
      await page.locator('.event-review input').fill('1')
      const overflowOpen = await page.evaluate(() => ({
        doc: document.documentElement.scrollWidth > innerWidth + 1,
        summaryClipped: (() => {
          const s = document.querySelector('.event-review summary').getBoundingClientRect()
          return s.left < -1 || s.right > innerWidth + 1
        })(),
        expandBox: (() => {
          const btn = document.querySelector('.map-expand-btn')
          return getComputedStyle(btn).display === 'none' ? null : btn.getBoundingClientRect()
        })(),
      }))
      assert.equal(overflowOpen.doc, false, `horizontal overflow (review open) at ${vp.name}`)
      assert.equal(overflowOpen.summaryClipped, false, `summary clipped at ${vp.name}`)
      if (overflowOpen.expandBox) {
        assert(overflowOpen.expandBox.height >= 44, `expand button below 44px at ${vp.name}`)
      }

      if (vp.name === '390x844' || vp.name === '320x568-large') {
        await page.evaluate(() => document.querySelector('#screen-gameover').scrollTo(0, 0))
        await saveShot(page, `matrix-${vp.name}-top`)
        await page.evaluate(() => document.querySelector('.truth-timeline').scrollIntoView({ block: 'start', behavior: 'instant' }))
        await saveShot(page, `matrix-${vp.name}-replay`)
      }
      if (vp.name === '844x390') {
        await page.evaluate(() => document.querySelector('.truth-timeline').scrollIntoView({ block: 'start', behavior: 'instant' }))
        await saveShot(page, `matrix-${vp.name}-replay`)
      }
      assert.deepEqual(errors, [])
    } finally {
      await ctx.close()
    }
  }
}

;(async () => {
  const srv = await startIsolatedServer()
  const browser = await chromium.launch()
  try {
    await testEndingsAndReplayUnit(browser, srv.url)
    console.log('PASS endings, honesty invariants, markers, expand map, transport and keyboard')
    await testLiveRoundMetadataAndRematch(browser, srv.url)
    console.log('PASS live round structured timeline metadata, anonymous voting privacy and rematch')
    await test15PlayerMatrix(browser, srv.url)
    console.log('PASS 15-player matrix across 6 viewports with 20-char names and Large Text')
  } finally {
    await browser.close()
    await srv.stop()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
