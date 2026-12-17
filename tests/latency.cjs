const { chromium } = require('playwright')
const { io } = require('socket.io-client')
const assert = require('node:assert/strict')
const url = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000'
;(async () => {
  const b = await chromium.launch()
  const peers = []
  const errors = []
  const p = await b.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' })
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  p.setDefaultTimeout(7000)
  const pos = () => p.evaluate(() => RoomExplorer.positionOf(G.playerId))
  try {
    await p.goto(url)
    await p.click('#screen-landing .btn-primary')
    await p.fill('#create-name', 'Pulsar')
    await p.click('#btn-create-room')
    await p.waitForSelector('#screen-lobby.active')
    const roomId = await p.innerText('#lobby-room-code')
    for (let i = 0; i < 3; i++) {
      const s = io(url, { transports: ['websocket'] })
      peers.push(s)
      await new Promise((ok, no) => {
        s.once('room_joined', ok)
        s.once('error', no)
        s.emit('join_room', { roomId, playerName: ['Atlas', 'Kepler', 'Helix'][i] })
      })
    }
    await p.click('#btn-start-round')
    await p.waitForSelector('.map-key', { timeout: 14000 })
    await p.waitForFunction(() => G.roomPlayers.Lab?.length === 4)

    // Delay only the game's incoming walk callbacks. No clocks are mocked.
    // The local room, server path planner and steering keys remain live.
    await p.evaluate(() => {
      const handlers = socket.listeners('room_walk').slice()
      if (!handlers.length) throw Error('Missing steering listener')
      for (const fn of handlers) socket.off('room_walk', fn)
      window.delays = { ms: 0, replies: 0, delivered: 0, duplicates: 0, latest: null }
      socket.on('room_walk', (d) => {
        if (d.playerId !== G.playerId) {
          handlers.forEach((fn) => fn(d))
          return
        }
        delays.latest = d
        const n = ++delays.replies
        const jitter = delays.ms ? [12, -25, 84, 5][n % 4] : 0
        setTimeout(() => {
          handlers.forEach((fn) => fn(d))
          delays.delivered++
        }, delays.ms + jitter)
        if (n % 3 === 0) {
          setTimeout(() => {
            handlers.forEach((fn) => fn(d))
            delays.duplicates++
          }, delays.ms + 240)
        }
      })
    })
    for (const delay of [0, 100, 250]) {
      await p.evaluate((ms) => {
        delays.ms = ms
      }, delay)
      const before = await pos()
      await p.keyboard.down('d')
      await p.waitForTimeout(305)
      const east = await pos()
      assert(east.x > before.x + 5, 'No local prediction')
      await p.keyboard.up('d')
      await p.keyboard.down('a')
      await p.waitForTimeout(245)
      await p.evaluate(() => window.dispatchEvent(new Event('blur')))
      await p.keyboard.up('a')
      await p.waitForTimeout(950)
      const stop = await pos()
      const result = await p.evaluate(() => ({
        ...delays,
        adopted: G.roomPlayers.Lab.find((p) => p.id === G.playerId).interior.requestId,
        valid: RoomPaths.pointValid(
          RoomPaths.layout(G.currentRoom, G.map.id),
          RoomExplorer.positionOf(G.playerId),
        ),
      }))
      assert(result.valid)
      assert(result.duplicates > 0)
      assert.equal(result.delivered, result.replies)
      assert.equal(result.latest.duration, 0)
      assert.deepEqual(stop, result.latest.to)
      assert.equal(result.adopted, result.latest.requestId)
      await p.waitForTimeout(260)
      assert.deepEqual(stop, await pos())
      console.log(
        'PASS',
        delay,
        'ms + simulated event jitter, reversal, blur and duplicate stops',
        result.delivered,
        result.duplicates,
      )
    }
    assert.deepEqual(errors, [])
  } finally {
    for (const peer of peers) peer.disconnect()
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
