const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { io } = require('socket.io-client')
const { chromium } = require('playwright')
const { event, walk, travel, P } = require('../scripts/spatial-test-helpers')

const url = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000'
const sheetDir = process.env.SHEET_DIR || null

async function connectPlayer(roomId, name, look = '0000', settings) {
  const socket = io(url, { transports: ['websocket'], reconnection: false })
  const joined = event(socket, roomId ? 'room_joined' : 'room_created')
  socket.emit(roomId ? 'join_room' : 'create_room', {
    roomId,
    playerName: name,
    look,
    ...(settings ? { settings } : {}),
  })
  const data = await joined
  socket.on('room_walk_rejected', (r) => console.error('WALK_REJECTED', name, r?.message))
  const send = (name, payload = {}) => socket.emit(name, { roomId: data.roomId, playerId: data.playerId, ...payload })
  return {
    socket,
    roomId: data.roomId,
    playerId: data.playerId,
    name,
    look,
    send,
    close: () => socket.close(),
  }
}

async function createStartedGame(looks, settings = {}) {
  const crew = []
  const host = await connectPlayer(null, 'Host0', looks[0], {
    mapId: 'station_core',
    parasiteCount: 1,
    enableRoleVariants: true,
    killCooldown: 1000,
    meetingDuration: 8000,
    votingDuration: 8000,
    ...settings,
  })
  crew.push(host)
  for (let i = 1; i < looks.length; i++) {
    crew.push(await connectPlayer(host.roomId, 'Crew' + i, looks[i]))
  }
  const gameplay = crew.map((p) => event(p.socket, 'phase_changed', (d) => d.phase === 'gameplay', 25000))
  const assigned = crew.map((p) =>
    event(p.socket, 'role_assigned').then((a) => {
      p.role = a.role
      p.variant = a.variant
      p.tasks = a.tasks || []
    }),
  )
  host.send('start_game')
  await Promise.all([...assigned, ...gameplay])
  return { roomId: host.roomId, crew }
}

function expectError(player, eventName, payload, pattern, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      player.socket.off('error', onErr)
      reject(new Error(`Expected error ${pattern} for ${eventName}`))
    }, timeoutMs)
    const onErr = (err) => {
      if (!pattern.test(String(err?.message || ''))) return
      clearTimeout(timer)
      player.socket.off('error', onErr)
      resolve(err)
    }
    player.socket.on('error', onErr)
    player.send(eventName, payload)
  })
}

async function testFallbackCoordinateParity() {
  const engineSrc = fs.readFileSync(path.join(__dirname, '../server/engine.js'), 'utf8')
  const interiorSrc = fs.readFileSync(path.join(__dirname, '../public/js/room-interior.js'), 'utf8')
  assert.match(engineSrc, /function bodyPosition[\s\S]{0,180}WORLD\.width\/2,y:RoomPaths\.WORLD\.height\/2/)
  assert.doesNotMatch(engineSrc, /function bodyPosition[\s\S]{0,180}x:600,y:300/)
  assert.match(interiorSrc, /function bodyPoint[\s\S]{0,180}WORLD\.width\/2,y:WORLD\.height\/2/)
  console.log('PASS fallback body coordinate parity (696, 348)')
}

async function testLobbyGhostChatBlocked() {
  const host = await connectPlayer(null, 'LobbyGhost', '1234')
  try {
    await expectError(host, 'dead_chat_message', { message: 'too early', clientMessageId: 'lobby-g-1' }, /until the round begins/i)
    console.log('PASS dead_chat_message blocked in lobby')
  } finally {
    host.close()
  }
}

async function testParitySimultaneousReportAndGhostIsolation() {
  // 7 players (2 parasites, 5 humans) so killing 2 victims keeps the round in gameplay.
  const { roomId, crew } = await createStartedGame(
    ['5432', '2345', '4513', '0123', '3210', '1045', '2401'],
    { parasiteCount: 2, enableRoleVariants: true, killCooldown: 1000 },
  )
  try {
    const killer = crew.find((p) => p.role === 'parasite')
    const secondParasite = crew.find((p) => p.role === 'parasite' && p.playerId !== killer.playerId)
    // Kill second victim with secondParasite so cooldown never blocks this race setup.
    const humans = crew.filter((p) => p.role === 'human')
    const [victimA, victimB, witnessA, witnessB] = humans
    const lab = P.layout('Lab', 'station_core')
    const spot = P.project(lab, { x: 600, y: 300 })
    await Promise.all(crew.map((p) => walk(p.socket, roomId, p.playerId, 'Lab', spot)))

    // Kill victimA in front of witnessA and witnessB.
    const discA = event(witnessA.socket, 'body_discovered_in_room')
    const discB = event(witnessB.socket, 'body_discovered_in_room')
    const killedEvt = event(victimA.socket, 'you_were_killed')
    const killerConfirm = event(killer.socket, 'kill_confirmed')
    killer.send('kill_player', { targetPlayerId: victimA.playerId })
    const [dA, dB, kEvt] = await Promise.all([discA, discB, killedEvt, killerConfirm])

    assert.equal(dA.playerId, victimA.playerId, 'body_discovered_in_room includes playerId')
    assert.equal(dA.playerName, victimA.name, 'body_discovered_in_room includes playerName')
    assert.equal(dA.bodyId, dB.bodyId)
    assert.deepEqual(dA.position, dB.position)
    assert.deepEqual(dA.kit, dB.kit)
    assert.deepEqual(dA.kit, kEvt.kit)
    assert.equal(dA.kit.look, victimA.look)

    // Verify bodies_update delivers identical coordinates and suit to witness & ghost observer.
    const waitSnapshot = (p) => event(p.socket, 'bodies_update', (s) => (s.visibleBodies || []).some((b) => b.bodyId === dA.bodyId))
    const ghostSnap = await waitSnapshot(victimA)
    const ghostBody = ghostSnap.visibleBodies.find((b) => b.bodyId === dA.bodyId)
    assert.deepEqual(ghostBody.position, dA.position)
    assert.deepEqual(ghostSnap.bodySuits[dA.bodyId], dA.kit)
    assert.equal(ghostSnap.canSeeAll, true)

    // Move witnessB to Storage and back; living player in Storage must not see Lab body or ghost.
    await travel(witnessB, roomId, 'Storage')
    const awaySnap = await event(witnessB.socket, 'bodies_update')
    assert.equal(awaySnap.visibleBodies.some((b) => b.bodyId === dA.bodyId), false)
    assert.equal(awaySnap.roomPlayers.Storage.some((p) => p.id === victimA.playerId), false)
    assert.equal(awaySnap.roomPlayers.Lab.some((p) => p.id === victimA.playerId), false)

    // Ghost actions must be rejected; ghost chat must stay isolated & emit chat_delivered on first send.
    await expectError(victimA, 'report_body', { bodyId: dA.bodyId }, /Dead cannot report/i)
    await expectError(victimA, 'call_emergency', {}, /Dead cannot call/i)
    await expectError(victimA, 'move_to_room', { targetRoom: 'Storage' }, /Dead cannot move/i)
    await expectError(victimA, 'signal_station', { alarm: 'lights' }, /Dead cannot signal/i)
    await expectError(victimA, 'chat_message', { message: 'leak?', clientMessageId: 'dead-crew-1' }, /Ghost Chat/i)
    if (victimA.tasks[0]) {
      await expectError(victimA, 'start_task', { taskId: victimA.tasks[0].id }, /Dead/i)
    }

    // Living player cannot send dead_chat_message.
    await expectError(witnessA, 'dead_chat_message', { message: 'snooping', clientMessageId: 'alive-ghost-1' }, /Only dead players/i)

    // Ghost chat delivers ack on first send, never reaches living witnesses.
    let livingSawGhostChat = false
    for (const h of [witnessA, witnessB, killer, secondParasite]) {
      h.socket.on('dead_chat_message', () => { livingSawGhostChat = true })
    }
    const ghostEcho = event(victimA.socket, 'dead_chat_message', (m) => m.clientMessageId === 'ghost-gp-1')
    const ghostAck = event(victimA.socket, 'chat_delivered', (m) => m.clientMessageId === 'ghost-gp-1')
    victimA.send('dead_chat_message', { message: 'ghost secret gameplay', clientMessageId: 'ghost-gp-1' })
    const [echo, ack] = await Promise.all([ghostEcho, ghostAck])
    assert.equal(echo.message, 'ghost secret gameplay')
    assert.equal(ack.recipientCount, 1)

    // Kill second victim with secondParasite so two simultaneous reports can race on distinct bodies.
    const victimBDead = event(victimB.socket, 'you_were_killed')
    const disc2 = event(witnessA.socket, 'body_discovered_in_room', (b) => b.playerId === victimB.playerId)
    secondParasite.send('kill_player', { targetPlayerId: victimB.playerId })
    const [, d2] = await Promise.all([victimBDead, disc2])

    // Reconnect ghost victimA and verify tasks/vents are empty and isAlive is false.
    const reconnectSocket = io(url, { transports: ['websocket'], reconnection: false })
    const recSuccess = event(reconnectSocket, 'reconnect_success')
    reconnectSocket.emit('attempt_reconnect', { roomId, playerId: victimA.playerId })
    const rec = await recSuccess
    assert.equal(rec.isAlive, false)
    assert.deepEqual(rec.tasks, [])
    assert.deepEqual(rec.completedTasks, [])
    assert.deepEqual(rec.map.vents, [])
    reconnectSocket.close()
    // Rebind original victimA back to avoid dangling closed socket.
    const victimA2 = io(url, { transports: ['websocket'], reconnection: false })
    const rec2 = event(victimA2, 'reconnect_success')
    victimA2.emit('attempt_reconnect', { roomId, playerId: victimA.playerId })
    await rec2
    victimA.socket = victimA2
    victimA.send = (n, payload = {}) => victimA2.emit(n, { roomId, playerId: victimA.playerId, ...payload })

    // Move witnessB back to Lab for simultaneous report race on different bodies!
    await travel(witnessB, roomId, 'Lab')
    await walk(witnessB.socket, roomId, witnessB.playerId, 'Lab', spot)

    let meetings = 0
    for (const p of crew) {
      p.socket.on('meeting_started', () => { if (p === witnessA) meetings++ })
    }
    const meetingOnce = event(witnessA.socket, 'meeting_started')
    const loserErr = Promise.race([
      event(witnessA.socket, 'error'),
      event(witnessB.socket, 'error'),
    ])
    // Simultaneous report_body on two DIFFERENT unreported bodies!
    witnessA.send('report_body', { bodyId: dA.bodyId })
    witnessB.send('report_body', { bodyId: d2.bodyId })
    await Promise.all([meetingOnce, loserErr])
    await new Promise((r) => setTimeout(r, 250))
    assert.equal(meetings, 1, 'Simultaneous reports on two different bodies must start strictly one meeting')

    // Reporting the other still-unreported body during a meeting must be rejected as Not gameplay.
    const unreportedId = d2.bodyId
    await expectError(witnessA, 'report_body', { bodyId: unreportedId }, /Not gameplay|Already reported/i)

    // Ghost chat during meeting must only go to ghosts and stay out of living reconnect history.
    const ghostMeetMsg = event(victimB.socket, 'dead_chat_message', (m) => m.clientMessageId === 'ghost-mt-1')
    const ghostMeetAck = event(victimA.socket, 'chat_delivered', (m) => m.clientMessageId === 'ghost-mt-1')
    victimA.send('dead_chat_message', { message: 'ghost secret meeting', clientMessageId: 'ghost-mt-1' })
    const [, mAck] = await Promise.all([ghostMeetMsg, ghostMeetAck])
    assert.equal(mAck.recipientCount, 2)
    await new Promise((r) => setTimeout(r, 150))
    assert.equal(livingSawGhostChat, false, 'Living players must never receive dead_chat_message')

    // Reconnecting living witnessA sees 0 ghost messages; reconnecting ghost sees them.
    const lw = io(url, { transports: ['websocket'], reconnection: false })
    const lwRecP = event(lw, 'reconnect_success')
    lw.emit('attempt_reconnect', { roomId, playerId: witnessA.playerId })
    const lwRec = await lwRecP
    assert.equal((lwRec.meeting?.messages || []).some((m) => /ghost secret/i.test(m.message)), false)
    lw.close()

    const gw = io(url, { transports: ['websocket'], reconnection: false })
    const gwRecP = event(gw, 'reconnect_success')
    gw.emit('attempt_reconnect', { roomId, playerId: victimA.playerId })
    const gwRec = await gwRecP
    assert.equal((gwRec.meeting?.messages || []).some((m) => m.message === 'ghost secret meeting'), true)
    gw.close()

    console.log('PASS body parity, simultaneous different-body reports, ghost isolation & reconnect')
  } finally {
    for (const p of crew) p.close()
  }
}

async function testSameBodyReportRaceAndDeadParasite() {
  // 6 players (2 parasites, 4 humans) so ejecting 1 parasite still returns to gameplay.
  const { roomId, crew } = await createStartedGame(
    ['5432', '1203', '3412', '0451', '2134', '4321'],
    { parasiteCount: 2, enableRoleVariants: true, killCooldown: 10000, votingDuration: 5000, meetingDuration: 10000 },
  )
  try {
    const killer = crew.find((p) => p.role === 'parasite')
    const [victim, witnessA, witnessB, witnessC] = crew.filter((p) => p.role === 'human')
    const lab = P.layout('Lab', 'station_core')
    const spot = P.project(lab, { x: 600, y: 300 })
    await Promise.all(crew.map((p) => walk(p.socket, roomId, p.playerId, 'Lab', spot)))

    const disc = event(witnessA.socket, 'body_discovered_in_room')
    killer.send('kill_player', { targetPlayerId: victim.playerId })
    const body = await disc

    let meetings = 0
    witnessA.socket.on('meeting_started', () => meetings++)
    const meetingDone = event(witnessA.socket, 'meeting_started')
    const errRace = Promise.race([
      event(witnessA.socket, 'error'),
      event(witnessB.socket, 'error'),
    ])
    // Simultaneous report_body on same body!
    witnessA.send('report_body', { bodyId: body.bodyId })
    witnessB.send('report_body', { bodyId: body.bodyId })
    await Promise.all([meetingDone, errRace])
    await new Promise((r) => setTimeout(r, 200))
    assert.equal(meetings, 1, 'Simultaneous same-body reports must create exactly one meeting')

    // Vote out the parasite so we can assert a DEAD parasite cannot kill_player, vent_move, or trigger_sabotage.
    await event(witnessA.socket, 'voting_started', undefined, 20000)
    const deadVoteErr = expectError(victim, 'submit_vote', { votedPlayerId: 'skip' }, /Dead players cannot vote/i)
    await deadVoteErr
    const ejected = event(killer.socket, 'you_were_ejected', undefined, 20000)
    const otherParasite = crew.find((p) => p.role === 'parasite' && p.playerId !== killer.playerId)
    for (const h of [witnessA, witnessB, witnessC]) {
      h.send('submit_vote', { votedPlayerId: killer.playerId })
    }
    otherParasite.send('submit_vote', { votedPlayerId: 'skip' })
    killer.send('submit_vote', { votedPlayerId: 'skip' })
    await ejected
    const nextGameplay = event(killer.socket, 'phase_changed', (d) => d.phase === 'gameplay', 20000)
    await nextGameplay

    await expectError(killer, 'kill_player', { targetPlayerId: witnessA.playerId }, /Dead cannot kill/i)
    await expectError(killer, 'vent_move', { targetRoom: 'Reactor' }, /Dead cannot vent/i)
    await expectError(killer, 'trigger_sabotage', { sabotageType: 'lights' }, /Dead/i)
    console.log('PASS same-body report race and dead parasite kill/vent/sabotage blocked')
  } finally {
    for (const p of crew) p.close()
  }
}

async function testClientCleanupAndVisualSheets() {
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => socket.connected && !loading.visible && window.Incident && window.Suits)

    // Verify victim cleanup on you_were_killed while repairing + ghost observer renders bodies.
    const cleanup = await page.evaluate(() => {
      Object.assign(G, {
        roomId: 'CLEAN1',
        playerId: 'p1',
        playerName: 'Nova',
        role: 'human',
        isAlive: true,
        phase: 'gameplay',
        currentRoom: 'Lab',
        isRepairing: true,
        tasks: [{ id: 't1', name: 'Wires', room: 'Lab' }],
        completedTasks: ['t0'],
        map: { id: 'station_core', name: 'Station Core', adjacency: { Lab: ['Reactor'], Reactor: ['Lab'] }, vents: [{ a: 'Lab', b: 'Reactor' }] },
        players: [
          { id: 'p1', name: 'Nova', look: '5432', crewSeat: 0, isAlive: true },
          { id: 'p2', name: 'Orion', look: '2345', crewSeat: 4, isAlive: true },
          { id: 'p3', name: 'Vega', look: '4513', crewSeat: 11, isAlive: true },
        ],
        visibleBodies: [],
        roomPlayers: { Lab: [], Reactor: [] },
      })
      showScreen('screen-game')
      showFixProgress(42)
      G.bodyDecayTimers.b1 = setTimeout(() => {}, 60000)
      for (const fn of socket.listeners('body_cleaned')) fn({ bodyId: 'b1', room: 'Lab', cleanedById: 'p3' })
      const decayCleared = !G.bodyDecayTimers.b1
      for (const fn of socket.listeners('you_were_killed')) {
        fn({ kit: { look: '5432', seat: 0, pose: 0 } })
      }
      const fixEl = document.getElementById('fix-progress')
      const banner = document.getElementById('ghost-banner')
      // Ghost keeps cross-room visibleBodies from bodies_update and sees bodies in observer camera.
      for (const fn of socket.listeners('bodies_update')) {
        fn({
          canSeeAll: true,
          isDead: true,
          roomPlayers: {
            Lab: [{ id: 'p2', name: 'Orion', isAlive: true, interior: { to: { x: 420, y: 310 } } }],
            Reactor: [{ id: 'p3', name: 'Vega', isAlive: true, interior: { to: { x: 700, y: 350 } } }],
          },
          visibleBodies: [
            { bodyId: 'br1', playerId: 'p1', playerName: 'Nova', room: 'Reactor', position: { x: 560, y: 340 }, reported: false },
          ],
          bodySuits: { br1: { look: '5432', seat: 0, pose: 3, flip: false } },
        })
      }
      const sel = banner?.querySelector('select')
      if (sel) {
        sel.value = '@Reactor'
        sel.dispatchEvent(new Event('change'))
      }
      const camText = banner?.querySelector('.in-camera')?.textContent || ''
      const camSvgs = banner?.querySelectorAll('.in-camera svg svg').length || 0
      return {
        decayCleared,
        isAlive: G.isAlive,
        isRepairing: G.isRepairing,
        tasks: G.tasks.length,
        completed: G.completedTasks.length,
        vents: G.map.vents.length,
        fixHidden: !fixEl || fixEl.style.display === 'none',
        hasBanner: !!banner,
        crossRoomBodies: G.visibleBodies.length,
        camText,
        camSvgs,
      }
    })
    assert.equal(cleanup.decayCleared, true, 'body_cleaned clears decay timer')
    assert.equal(cleanup.isAlive, false)
    assert.equal(cleanup.isRepairing, false, 'you_were_killed clears G.isRepairing')
    assert.equal(cleanup.tasks, 0, 'you_were_killed clears tasks')
    assert.equal(cleanup.completed, 0, 'you_were_killed clears completedTasks')
    assert.equal(cleanup.vents, 0, 'you_were_killed clears vents')
    assert.equal(cleanup.fixHidden, true, 'you_were_killed hides #fix-progress')
    assert.equal(cleanup.hasBanner, true, 'ghost banner renders')
    assert.equal(cleanup.crossRoomBodies, 1, 'ghost retains bodies from other rooms')
    assert.match(cleanup.camText, /1 body/, 'observer camera shows body count in watched sector')
    assert.equal(cleanup.camSvgs, 2, 'observer camera renders both crew member and fallen body')
    assert.equal(errors.length, 0, 'no pageerror during cleanup/ghost observer checks')

    if (sheetDir) {
      fs.mkdirSync(sheetDir, { recursive: true })
      // Capture desktop and mobile ghost banner + observer camera views.
      await page.evaluate(() => { document.querySelector('.in-cut')?.remove() })
      await page.screenshot({ path: path.join(sheetDir, 'ghost-desktop.png') })
      await page.setViewportSize({ width: 390, height: 844 })
      await page.waitForTimeout(150)
      await page.screenshot({ path: path.join(sheetDir, 'ghost-mobile.png') })

      // Render dedicated pixel-crisp contact sheet comparing living suit() vs fallen().
      await page.setViewportSize({ width: 1400, height: 900 })
      const sheet1 = await page.evaluate(() => {
        const recipes = [
          ['0000', 0],
          ['5432', 4],
          ['2345', 11],
          ['4513', 2],
          ['5140', 12],
          ['3524', 1],
          ['1205', 8],
        ]
        const cell = (label, svg, extra = '') =>
          `<div style="display:flex;flex-direction:column;align-items:center;gap:6px;padding:10px;background:#101c2d;border:1px solid #354b66;${extra}">
            <div style="display:flex;align-items:flex-end;gap:10px">${svg}</div>
            <span style="font:600 12px monospace;color:#d6e9f8">${label}</span>
          </div>`
        const livingAndDead = (look, seat, label) => {
          const live = window.crewSprite(playerColor(seat), look)
          const dead = window.Incident.fallen({ bodyId: 'body-' + look, kit: { look, seat, pose: 0, flip: false } })
          return cell(label, live.replace('<svg ', '<svg style="width:120px;height:150px" ') + dead.replace('<svg ', '<svg style="width:216px;height:144px" '))
        }
        document.body.innerHTML = `
          <div style="padding:18px;background:#070e1c;min-height:100vh;color:#fff;font-family:monospace">
            <h2 style="margin:0 0 12px;font-size:16px">Living suit() vs Fallen fallen() — Color</h2>
            <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px">
              ${recipes.map(([look, seat]) => livingAndDead(look, seat, `${look} / seat ${seat} ${playerColor(seat)}`)).join('')}
            </div>
            <h2 style="margin:18px 0 12px;font-size:16px">Close-Color Pairs — Grayscale Check</h2>
            <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;filter:grayscale(1)">
              ${[
                ['5432', 4, 'blue #79c9ff'],
                ['2345', 11, 'blue #6fa4fc'],
                ['4513', 2, 'purple #a29aff'],
                ['5140', 12, 'purple #d5abff'],
                ['3524', 1, 'coral #ff947a'],
                ['1205', 8, 'pink #ff7991'],
              ].map(([look, seat, name]) => livingAndDead(look, seat, `${look} / ${name}`)).join('')}
            </div>
          </div>`
        return true
      })
      assert(sheet1)
      await page.screenshot({ path: path.join(sheetDir, 'suits-vs-fallen.png'), fullPage: true })

      // Render all 7 stances (0..5 + kneeling 6) + flipped rear/front for tall fin (5) & relay antenna (4).
      await page.evaluate(() => {
        const items = []
        for (const pose of [0, 1, 2, 3, 4, 5, 6]) {
          for (const flip of [false, true]) {
            const look = pose % 2 === 0 ? '5442' : '2544'
            const seat = pose % 2 === 0 ? 0 : 1
            const svg = window.Incident.fallen({ bodyId: 'p-' + pose, kit: { look, seat, pose, flip } }, pose === 6)
            items.push(`<div style="padding:8px;background:#101c2d;border:1px solid #354b66;text-align:center">
              ${svg.replace('<svg ', '<svg style="width:216px;height:144px;display:block;margin:0 auto;outline:1px dashed #3f5d7a" ')}
              <div style="font:600 12px monospace;color:#d6e9f8;margin-top:4px">pose ${pose}${pose === 6 ? ' (kneel)' : ''} · flip=${flip} · ${look}</div>
            </div>`)
          }
        }
        document.body.innerHTML = `<div style="padding:18px;background:#070e1c;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px">${items.join('')}</div>`
      })
      await page.screenshot({ path: path.join(sheetDir, 'fallen-poses.png'), fullPage: true })
    }
    console.log('PASS client death cleanup, ghost observer bodies & visual fixtures')
  } finally {
    await browser.close()
  }
}

;(async () => {
  await testFallbackCoordinateParity()
  await testLobbyGhostChatBlocked()
  await testParitySimultaneousReportAndGhostIsolation()
  await testSameBodyReportRaceAndDeadParasite()
  await testClientCleanupAndVisualSheets()
  console.log('PASS death-ghost suite')
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
}).finally(() => setTimeout(() => process.exit(process.exitCode || 0), 50))
