// Against an isolated local server with PARASITE_BODY_DECAY_MS=2000.
const { io } = require('socket.io-client')
const assert = require('node:assert/strict')
const { event, walk, travel, P } = require('../scripts/spatial-test-helpers')
const url = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000'
async function trial(first) {
  const crew = []
  let roomId
  try {
    for (let i = 0; i < 6; i++) {
      const socket = io(url, { transports: ['websocket'], reconnection: false })
      const joined = event(socket, i ? 'room_joined' : 'room_created')
      socket.emit(i ? 'join_room' : 'create_room', {
        roomId,
        playerName: 'Test ' + i,
        look: '5341',
        settings: { parasiteCount: 2, enableRoleVariants: true, killCooldown: 10000 },
      })
      const data = await joined
      roomId = data.roomId
      const playerId = data.playerId
      const send = (name, body) => socket.emit(name, { roomId, playerId, ...body })
      crew.push({ playerId, socket, send })
    }
    const ready = event(crew[0].socket, 'phase_changed', (d) => d.phase === 'gameplay')
    const assigned = crew.map((p) =>
      event(p.socket, 'role_assigned').then((a) => (p.variant = a.variant)),
    )
    crew[0].send('start_game')
    await Promise.all([...assigned, ready])
    const role = (key) => crew.find((p) => p.variant === key)
    const medic = role('medic'),
      attacker = role('alpha'),
      cleaner = role('janitor'),
      victim = role('engineer'),
      reporter = role('detective')
    const room = first === 'report' ? 'Storage' : 'Lab'
    if (room === 'Storage') await Promise.all(crew.map((p) => travel(p, roomId, room)))
    const plan = P.layout(room, 'station_core')
    const center =
      room === 'Lab' ? P.project(plan, { x: 600, y: 300 }) : P.actionPoint(plan, 'exit', 'Lab')
    await Promise.all(crew.map((p) => walk(p.socket, roomId, p.playerId, room, center)))
    const target = { targetPlayerId: victim.playerId }
    async function expectError(p, name, data, pattern) {
      const failed = event(p.socket, 'error')
      p.send(name, data)
      assert.match((await failed).message, pattern)
    }
    if (first === 'protect') {
      const confirmation = event(medic.socket, 'medic_protect_confirmed')
      medic.send('medic_protect', target)
      await confirmation
      const blocked = event(attacker.socket, 'kill_confirmed')
      const save = event(victim.socket, 'medic_save')
      attacker.send('kill_player', target)
      assert((await blocked).blocked)
      await save
      await expectError(medic, 'medic_protect', target, /already used/i)
    } else {
      const discovered = event(reporter.socket, 'body_discovered_in_room')
      attacker.send('kill_player', target)
      const { bodyId, kit } = await discovered
      assert.equal(kit.look, '5341')
      await expectError(medic, 'medic_protect', target, /Invalid target/i)
      if (first === 'clean') {
        const cleaned = event(cleaner.socket, 'body_cleaned')
        cleaner.send('clean_body', { bodyId })
        assert.deepEqual((await cleaned).kit, kit)
        await expectError(reporter, 'report_body', { bodyId }, /not found/i)
        await expectError(cleaner, 'clean_body', { bodyId }, /already used/i)
      } else if (first === 'report') {
        const hearing = event(reporter.socket, 'meeting_started')
        reporter.send('report_body', { bodyId })
        assert.deepEqual((await hearing).scan.kit, kit)
        await expectError(cleaner, 'clean_body', { bodyId }, /Cannot clean/i)
        await expectError(reporter, 'report_body', { bodyId }, /already reported/i)
      } else {
        await event(reporter.socket, 'evidence_decayed', (data) => data.bodyId === bodyId, 65000)
        await expectError(reporter, 'report_body', { bodyId }, /decayed/i)
        await expectError(cleaner, 'clean_body', { bodyId }, /decayed/i)
      }
    }
    console.log('PASS first accepted action:', first, room)
  } finally {
    for (const p of crew) p.socket.close()
  }
}
Promise.all(['protect', 'report', 'clean', 'decay'].map(trial)).catch((err) => {
  console.error(err)
  process.exitCode = 1
})
