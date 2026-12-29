const { randomUUID, randomInt } = require('node:crypto')
const { order } = require('../public/js/bench')
function issue(kind) {
  return { id: randomUUID(), seed: randomInt(0x100000000), kind }
}
function verifyCheckpoint(attempt, reply) {
  if (
    !attempt ||
    !reply ||
    reply.attempt !== attempt.id ||
    !Array.isArray(reply.answer) ||
    reply.answer.length > 8 ||
    !reply.answer.every(Number.isSafeInteger)
  )
    return null
  const d = order(attempt.kind, attempt.seed),
    a = reply.answer
  const same = (b) => b.length === a.length && b.every((v, i) => a[i] === v)
  switch (d.kind) {
    case 'memory':
      if (reply.stage === 'tape2' && same(d.tapes[0])) {
        return { stage: 'tape2', state: { tape1: [...d.tapes[0]] } }
      }
      return null
    case 'reboot':
      if (reply.stage === 'isolated' && same([9, d.fault])) {
        return { stage: 'isolated', state: { fault: d.fault } }
      }
      return null
    case 'scan':
      if (reply.stage === 'peak' && same([d.sample])) {
        return { stage: 'peak', state: { sample: d.sample } }
      }
      return null
    case 'cleanse':
      if (reply.stage === 'source_closed' && same([d.sites[0]])) {
        return { stage: 'source_closed', state: { source: d.sites[0] } }
      }
      return null
    default:
      return null
  }
}

function verify(attempt, reply, elapsed, checkpoint = null) {
  if (
    !attempt ||
    !reply ||
    reply.attempt !== attempt.id ||
    !Array.isArray(reply.answer) ||
    reply.answer.length > 12 ||
    !reply.answer.every(Number.isSafeInteger)
  )
    return false
  const d = order(attempt.kind, attempt.seed),
    a = reply.answer
  const same = (b) => b.length === a.length && b.every((v, i) => a[i] === v)
  const [x, y, z] = a
  switch (d.kind) {
    case 'wires':
      return same(d.pins.map((_, i) => d.pins[i === 0 ? d.relay : i === d.relay ? 0 : i]))
    case 'memory': {
      const resumedTape2 =
        checkpoint && checkpoint.kind === 'memory' && checkpoint.stage === 'tape2' && checkpoint.seed === attempt.seed
      const minElapsed = resumedTape2 ? 2400 : 4800
      const tape2 = d.reverse ? [...d.tapes[1]].reverse() : d.tapes[1]
      return elapsed >= minElapsed && same([...d.tapes[0], ...tape2])
    }
    case 'code':
      return same([...d.path.map((i) => d.tags[i]), d.tags.reduce((a, b) => a + b, 0) % 10])
    case 'reboot':
      return a.length === 4 && x === 9 && y === d.fault && z !== y && z >= 0 && z <= 2 && a[3] === 8
    case 'stabilize':
      return (
        elapsed >= 1200 &&
        a.length === 2 &&
        x >= 0 &&
        x <= 14 &&
        y >= 0 &&
        y <= 8 &&
        x - Math.floor(y / 2) === d.power &&
        Math.abs(x - 2 * y + d.heat - 4) <= 1
      )
    case 'calibrate':
      return same(d.angles)
    case 'scan':
      return (
        a.length === 3 &&
        x === d.sample &&
        y !== z &&
        [y, z].every((i) => i === (x + 5) % 6 || i === (x + 1) % 6)
      )
    case 'encrypt':
      return same(d.blocks.map((_, i) => d.blocks[((d.flip ? 3 - i : i) + d.rotate) % 4]))
    case 'cleanse':
      return a.length === 4 && x === d.sites[0] && d.sites.every((i) => a.includes(i))
    case 'restore':
      return same([d.channel, d.frequency, d.phase])
    case 'delivery':
      return same([d.first, 1 - d.first])
    default:
      return false
  }
}
module.exports = { issue, verify, verifyCheckpoint }
