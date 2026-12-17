const test = require('node:test')
const assert = require('node:assert/strict')
const { MAPS } = require('../server/utils/Constants')
const P = require('../public/js/room-paths')
const { contacts } = require('../server/Operations')
const { readFileSync } = require('node:fs')
const { transpileModule, ModuleKind, ScriptTarget } = require('typescript')
const source = readFileSync('client/navigation/routes.ts', 'utf8')
const lib = {}
const { outputText } = transpileModule(source, {
  compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 },
})
require('node:vm').runInNewContext(outputText, { exports: lib })

test('All live gates match a return route and a reachable landing', () => {
  for (const [id, map] of Object.entries(MAPS)) {
    for (const [room, links] of Object.entries(map.adjacency)) {
      const scene = P.layout(room, id)
      for (const to of links) {
        assert(map.adjacency[to].includes(room))
        const start = P.exitLanding(scene, to)
        assert(P.pointValid(scene, start))
        assert(P.inReach(scene, start, P.actionPoint(scene, 'exit', to), 'exit'))
      }
      for (const alarm of ['lights', 'reactor', undefined]) {
        const paths = lib.routes({ ...map, id }, room, {}, P.passage, alarm)
        assert.equal(paths.size, 6)
        for (const { ms } of paths.values()) assert(ms <= 10200)
      }
    }
  }
})
test('Bridge loses power in a blackout, but the rim still works', () => {
  const map = { id: 'outpost_ring', ...MAPS.outpost_ring }
  const travel = (alarm, doors = {}) =>
    lib.routes(map, 'Security', doors, P.passage, alarm).get('Communications')
  assert.equal(travel().ms, 5200)
  assert.equal(travel('lights').ms, 10200)
  assert.equal(travel('lights', { Storage: true }).steps[0], 'Reactor')
  assert.equal(travel('lights', { Reactor: true, Storage: true }), undefined)
  assert.equal(travel(null, { Security: true }), undefined)
})
test('Only living occupants of the same visible stretch may be named', () => {
  const a = { fromRoom: 'Lab', targetRoom: 'Reactor', endsAt: 3000, duration: 3000 }
  const b = { ...a, fromRoom: a.targetRoom, targetRoom: a.fromRoom, lane: 1 }
  const state = {
    phase: 'gameplay',
    roomMoves: { a, b, c: { ...a, targetRoom: 'Storage' }, d: a },
    aliveStatus: { a: true, b: true, c: true, d: false },
  }
  const visible = (t) => contacts(state, 'a', t, (name) => name)
  assert.deepEqual(visible(10), [])
  assert.deepEqual(visible(1500), [{ name: 'b', lane: 1, x: 0.5 }])
  state.activeSabotage = { type: 'lights' }
  assert.deepEqual(visible(1500), [])
  state.activeSabotage = null
  state.phase = 'meeting'
  assert.deepEqual(visible(1500), [])
})
