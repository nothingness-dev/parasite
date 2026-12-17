const assert = require('node:assert/strict')
const { order } = require('../public/js/bench')
const { verify } = require('../server/Bench')
const kinds = [
  'code',
  'wires',
  'scan',
  'memory',
  'encrypt',
  'cleanse',
  'restore',
  'reboot',
  'calibrate',
  'stabilize',
  'delivery',
]
function solve(d) {
  switch (d.kind) {
    case 'code':
      return [...d.path.map((i) => d.tags[i]), (d.tags[0] + d.tags[1] + d.tags[2]) % 10]
    case 'wires': {
      const a = [...d.pins]
      ;[a[0], a[d.relay]] = [a[d.relay], a[0]]
      return a
    }
    case 'scan': {
      const i = d.spectrum.indexOf(Math.max(...d.spectrum))
      return [i, (i + 1) % 6, (i + 5) % 6]
    }
    case 'memory':
      return d.tapes[0].concat(d.reverse ? [...d.tapes[1]].reverse() : d.tapes[1])
    case 'encrypt': {
      const a = [...d.blocks]
      a.push(...a.splice(0, d.rotate))
      return d.flip ? a.reverse() : a
    }
    case 'cleanse':
      return [...d.sites]
    case 'restore':
      return [d.channel, d.frequency, d.phase]
    case 'reboot':
      return [9, d.fault, (d.fault + 1) % 3, 8]
    case 'calibrate':
      return [...d.angles]
    case 'stabilize':
      for (let i = 0; i < 15; i++)
        for (let j = 0; j < 9; j++) {
          const heat = i - 2 * j + d.heat
          if (i - Math.floor(j / 2) === d.power && heat >= 3 && heat <= 5) return [i, j]
        }
      throw Error('Unstable ' + JSON.stringify(d))
    case 'delivery':
      return [d.first, d.first ? 0 : 1]
  }
}
async function solution({ attempt }) {
  const { kind, id, seed } = attempt
  if (kind === 'memory' || kind === 'stabilize')
    await new Promise((r) => setTimeout(r, kind === 'memory' ? 4900 : 1300))
  return { attempt: id, answer: solve(order(kind, seed)) }
}
if (require.main === module)
  for (const kind of kinds) {
    for (let seed = 0; seed < 256; seed++) {
      const attempt = { kind, seed: Math.imul(seed, 2654435761), id: String(seed) }
      const data = order(kind, attempt.seed)
      const reply = { attempt: attempt.id, answer: solve(data) }
      assert.deepEqual(order(kind, attempt.seed), data)
      assert(!verify(attempt, { ...reply, attempt: 'old' }, 9000))
      assert(!verify(attempt, { ...reply, answer: [] }, 9000))
      assert(!verify(attempt, { ...reply, answer: [-8, ...reply.answer.slice(1)] }, 9000))
      if (['memory', 'stabilize'].includes(kind)) assert(!verify(attempt, reply, 1))
      assert(verify(attempt, reply, 9000))
    }
    console.log('PASS', kind, '256 orders, bad input, stale and valid attempts')
  }
module.exports = { solve, solution, kinds }
