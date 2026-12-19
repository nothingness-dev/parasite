const assert = require('node:assert/strict')
const { io } = require('socket.io-client')
const { event, walk, travel, P, pause } = require('../scripts/spatial-test-helpers')
const url = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000'

async function round(mapId) {
  const crew = []
  let roomId
  const connect = () => io(url, { transports: ['websocket'], reconnection: false })
  try {
    for (let i = 0; i < 5; i++) {
      const p = { name: 'Witness' + i, socket: connect() }
      crew.push(p)
      const ack = event(p.socket, i ? 'room_joined' : 'room_created')
      p.socket.emit(i ? 'join_room' : 'create_room', {
        roomId,
        playerName: p.name,
        look: '5341',
        settings: {
          mapId,
          parasiteCount: 1,
          revealEjected: false,
          killCooldown: 10000,
          meetingDuration: 10000,
          votingDuration: 10000,
        },
      })
      const joined = await ack
      roomId = joined.roomId
      p.playerId = joined.playerId
      p.send = (name, data) => p.socket.emit(name, { roomId, playerId: p.playerId, ...data })
      p.walk = (point) => walk(p.socket, roomId, p.playerId, 'MedBay', point)
    }
    const roles = crew.map((p) => event(p.socket, 'role_assigned').then((d) => (p.role = d.role)))
    const play = event(crew[0].socket, 'phase_changed', (d) => d.phase === 'gameplay')
    crew[0].send('start_game')
    await Promise.all([...roles, play])
    const attacker = crew.find((p) => p.role === 'parasite')
    const [near, far, victim, remote] = crew.filter((p) => p.role === 'human')
    await Promise.all([near, far, victim, attacker].map((p) => travel(p, roomId, 'MedBay', mapId)))
    const scene = P.layout('MedBay', mapId)
    const panel = P.actionPoint(scene, 'sabotage')
    const floor = P.project(scene, { x: 190, y: 300 })
    const neighbor = P.approach(scene, floor, floor, 44)
    await Promise.all([
      attacker.walk(panel),
      near.walk(neighbor),
      victim.walk(floor),
      far.walk({ x: 1090, y: 300 }),
    ])
    const dark = event(near.socket, 'lights_out')
    attacker.send('trigger_sabotage', { sabotageType: 'lights' })
    await dark
    await attacker.walk(neighbor)
    const discovery = event(near.socket, 'body_discovered_in_room')
    const death = event(victim.socket, 'you_were_killed')
    attacker.send('kill_player', { targetPlayerId: victim.playerId })
    const [body] = await Promise.all([discovery, death])
    assert(!Object.hasOwn(body, 'killerId'))
    assert.equal(body.kit.look, '5341')
    assert.deepEqual(Object.keys(body.kit).sort(), ['flip', 'look', 'pose', 'seat'])
    for (const p of [far, remote]) {
      const view = await event(p.socket, 'bodies_update')
      assert.equal(view.visibleBodies.length, 0)
      assert.deepEqual(view.bodySuits, {})
      assert(!view.roomPlayers.MedBay.some((other) => other.id === attacker.playerId))
    }
    const meeting = event(far.socket, 'meeting_started')
    near.send('report_body', { bodyId: body.bodyId })
    assert.deepEqual((await meeting).scan.kit, body.kit)
    far.socket.disconnect()
    await pause(120)
    far.socket = connect()
    const seen = event(far.socket, 'bodies_update')
    const session = event(far.socket, 'reconnect_success')
    far.send('attempt_reconnect')
    const restored = await session
    assert.equal(restored.phase, 'meeting')
    assert.deepEqual(restored.meeting.scan.kit, body.kit)
    assert.deepEqual(restored.parasiteIds, [])
    assert.deepEqual(restored.map.vents, [])
    assert(!restored.gameOver)
    assert.deepEqual(
      (await seen).roomPlayers.MedBay.map((p) => p.id),
      [far.playerId],
    )
    await event(far.socket, 'voting_started', () => true, 20000)
    const verdict = event(far.socket, 'voting_results')
    const result = event(far.socket, 'game_over', () => true, 30000)
    for (const p of [near, far, attacker, remote])
      p.send('submit_vote', { votedPlayerId: p === attacker ? near.playerId : attacker.playerId })
    const ballot = await verdict
    assert.equal(ballot.votes, null)
    assert.equal(ballot.wasParasite, null)
    const end = await result
    assert.equal(end.winner, 'humans')
    for (const type of ['kill', 'report']) {
      const entry = end.timeline.find((e) => e.type === type)
      assert.equal(entry.room, 'MedBay')
      assert.equal(entry.mapId, mapId)
    }
    assert.equal(
      end.timeline.filter((e) => e.type === 'kill' && e.text.includes(attacker.name)).length,
      1,
    )
    const oldIds = new Set(crew.map((p) => p.playerId))
    for (const [accept, count] of [
      [true, 1],
      [true, 1],
      [false, 0],
    ]) {
      const pending = event(near.socket, 'rematch_status')
      near.send('rematch_vote', { accept })
      const status = await pending
      assert.equal(status.count, count)
      assert.equal(status.accepted, accept)
    }
    const next = crew.map((p) => event(p.socket, 'rematch_started'))
    const waiting = event(near.socket, 'rematch_status', (d) => d.count === 4)
    for (const p of crew.slice(1)) p.send('rematch_vote', { accept: true })
    assert.equal((await waiting).online, 5)
    crew[0].send('rematch_vote', { accept: true })
    const seats = await Promise.all(next)
    for (const [i, seat] of seats.entries()) {
      assert(!oldIds.has(seat.playerId))
      assert.equal(seat.hostId, seats[0].playerId)
      const p = crew[i]
      p.playerId = seat.playerId
      p.socket.disconnect()
      p.socket = connect()
      const joined = event(p.socket, 'reconnect_success')
      p.send('attempt_reconnect')
      const lobby = await joined
      assert.equal(lobby.phase, 'lobby')
      assert.equal(lobby.settings.mapId, mapId)
      assert.equal(lobby.role, null)
      assert.equal(lobby.isAlive, true)
      assert.equal(lobby.gameOver, null)
      assert.deepEqual(lobby.tasks, [])
      assert.deepEqual(lobby.parasiteIds, [])
      assert(lobby.players.every((member) => !member.ready && !oldIds.has(member.id)))
    }
    const nextRoles = crew.map((p) => event(p.socket, 'role_assigned'))
    crew[0].send('start_game')
    assert.equal((await Promise.all(nextRoles)).filter((p) => p.role === 'parasite').length, 1)
    console.log(
      'PASS',
      mapId,
      'MedBay blackout, local witness, distant observer, death, report, rejoin, verdict, consent and new round',
    )
  } finally {
    for (const p of crew) p.socket.disconnect()
  }
}
Promise.all(['station_core', 'outpost_ring'].map(round)).catch((e) => {
  console.error(e)
  process.exitCode = 1
})
