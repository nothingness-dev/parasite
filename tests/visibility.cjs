const test = require('node:test')
const assert = require('node:assert/strict')
const { snapshot, walkRecipients } = require('../server/Visibility')

for (const map of ['station_core', 'outpost_ring']) {
  test(map + ' | blackout, witness, passenger, meeting and restoration', () => {
    const member = (id, x, y = 300) => {
      const to = { x, y }
      return {
        id,
        name: id,
        currentRoom: 'MedBay',
        interiorWalk: { room: 'MedBay', path: [to], to, startedAt: 1, duration: 0 },
      }
    }
    const a = member('A', 110),
      b = member('B', 170),
      c = member('C', 740),
      d = member('D', 160)
    const members = [a, b, c, d]
    const state = {
      phase: 'gameplay',
      roomMoves: {},
      aliveStatus: { A: true, B: true, C: true, D: false },
      parasiteIds: ['B'],
    }
    const bodies = [{ room: 'MedBay', playerId: 'D', position: d.interiorWalk.to, reported: false }]
    const view = (who) => snapshot(state, who, members, bodies, map, 100)
    assert.equal(view(c).visibleBodies.length, 1)
    state.activeSabotage = { type: 'lights' }
    assert.equal(view(c).visibleBodies.length, 0)
    assert.deepEqual(
      view(a).roomPlayers.MedBay.map((x) => x.id),
      ['A', 'B', 'D'],
    )
    assert.equal(view(a).roomPlayers.MedBay[1].interior.duration, 0)
    assert.deepEqual(walkRecipients(state, members, b), [b])
    assert.equal(JSON.stringify(view(a)).includes('parasiteIds'), false)
    state.roomMoves.A = {}
    assert.deepEqual(
      view(a).roomPlayers.MedBay.map((x) => x.id),
      ['A'],
    )
    assert.equal(view(a).visibleBodies.length, 0)
    assert(!view(b).roomPlayers.MedBay.some((p) => p.id === 'A'))
    state.roomMoves = {}
    state.activeSabotage = null
    for (const phase of ['meeting', 'voting', 'results']) {
      state.phase = phase
      assert.deepEqual(
        view(a).roomPlayers.MedBay.map((x) => x.id),
        ['A'],
      )
      assert.deepEqual(view(a).visibleBodies, [])
      assert.deepEqual(walkRecipients(state, members, b), [])
    }
  })
}
