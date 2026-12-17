const { randomUUID, randomInt } = require('node:crypto')
const { order } = require('../public/js/bench')
function issue(kind) {
  return { id: randomUUID(), seed: randomInt(0x100000000), kind }
}
function verify(attempt, reply, elapsed) {
  if (
    !attempt ||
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
    case 'memory':
      return elapsed >= 4800 && same([...d.tapes[0], ...(d.reverse ? d.tapes[1].reverse() : d.tapes[1])])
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
module.exports = { issue, verify }
