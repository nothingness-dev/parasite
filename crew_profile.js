const { chromium } = require('playwright')
const { io } = require('socket.io-client')
const mapId = process.env.PROFILE_MAP || 'station_core'
const url = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000'
;(async () => {
  const browser = await chromium.launch()
  try {
    for (const n of [4, 8, 15]) {
      const peers = []
      const p = await browser.newPage({ viewport: { width: 1366, height: 768 } })
      const c = await p.context().newCDPSession(p)
      await c.send('Performance.enable')
      await c.send('Network.enable')
      let transferred = 0
      c.on('Network.loadingFinished', ({ encodedDataLength }) => {
        transferred += encodedDataLength
      })
      let bytes = 0,
        incoming = 0,
        outgoing = 0
      p.on('websocket', (s) => {
        s.on('framereceived', (f) => {
          incoming++
          bytes += Buffer.byteLength(f.payload)
        })
        s.on('framesent', (f) => {
          outgoing++
          bytes += Buffer.byteLength(f.payload)
        })
      })
      p.on('pageerror', (e) => console.error(e.message))
      await p.goto(url)
      await p.click('#screen-landing .btn-primary')
      await p.fill('#create-name', 'Pulsar')
      await p.click('#btn-create-room')
      await p.waitForSelector('#screen-lobby.active')
      const roomId = await p.innerText('#lobby-room-code')
      await p.evaluate(
        (mapId) =>
          socket.emit('update_room_settings', { roomId: G.roomId, settings: { maxPlayers: 15, mapId } }),
        mapId,
      )
      await p.waitForFunction((mapId) => G.settings.maxPlayers === 15 && G.settings.mapId === mapId, mapId)
      for (let i = 1; i < n; i++) {
        const s = io(url, { transports: ['websocket'] })
        peers.push(s)
        await new Promise((ok, no) => {
          s.once('room_joined', (d) => {
            s.pid = d.playerId
            ok()
          })
          s.once('error', no)
          s.emit('join_room', { roomId, playerName: 'Atlas ' + i })
        })
      }
      await p.click('#btn-start-round')
      await p.waitForSelector('.map-key')
      await p.waitForFunction((n) => G.roomPlayers.Lab.length === n, n)
      await p.waitForTimeout(1000)
      const heap = async () => {
        await c.send('HeapProfiler.collectGarbage')
        return (await c.send('Performance.getMetrics')).metrics.find((m) => m.name === 'JSHeapUsedSize').value
      }
      const mode = process.env.PROFILE_MODE || 'moving'
      const runs = Math.min(5, Math.max(1, Number(process.env.PROFILE_RUNS) || 1))
      if (mode === 'panel') await p.evaluate(() => toggleMissionPanel('tasks'))
      if (mode === 'crisis')
        await p.evaluate(() => {
          // Isolate rendering cost. This is a local visual fixture, not a server alarm.
          G.activeSabotage = { type: 'reactor', endsAt: Date.now() + 240000 }
          renderStationMap()
          renderActionBar()
        })
      for (let run = 1; run <= runs; run++) {
        const before = await heap()
        await p.evaluate(() => {
          window.deltas = []
          window.timings = []
          let last = performance.now()
          const onKey = () => {
            const t = performance.now()
            requestAnimationFrame(() => timings.push(performance.now() - t))
          }
          window.addEventListener('keydown', onKey, true)
          window.stopSample = () => window.removeEventListener('keydown', onKey, true)
          requestAnimationFrame(function f(t) {
            if (t > last) deltas.push(t - last)
            last = t
            window.anim = requestAnimationFrame(f)
          })
        })
        bytes = incoming = outgoing = 0
        const start = Date.now()
        let i = 0
        const pump =
          mode === 'idle'
            ? null
            : setInterval(() => {
                i++
                peers.forEach((s, j) =>
                  s.emit('walk_in_room', {
                    roomId,
                    playerId: s.pid,
                    room: 'Lab',
                    direction: { x: (Math.floor(i / 8) + j) % 2 ? 1 : -1, y: 0 },
                    requestId: String(i),
                  }),
                )
              }, 120)
        if (['idle', 'panel', 'crowd'].includes(mode)) await p.waitForTimeout(30000)
        else
          for (const key of 'da'.repeat(15)) {
            await p.keyboard.down(key)
            await p.waitForTimeout(900)
            await p.keyboard.up(key)
            await p.waitForTimeout(100)
          }
        clearInterval(pump)
        const dt = Date.now() - start
        const data = await p.evaluate(() => {
          cancelAnimationFrame(anim)
          stopSample()
          deltas.sort((a, b) => a - b)
          timings.sort((a, b) => a - b)
          const resources = performance.getEntriesByType('resource')
          return {
            metric: [
              deltas.length,
              ...[0.5, 0.95, 0.99].map((q) => deltas[Math.floor(deltas.length * q)]),
              document.querySelectorAll('*').length,
              deltas.filter((t) => t > 50).length,
            ],
            keyToFrameP95: timings[Math.floor(timings.length * 0.95)] ?? null,
            requests: resources.length,
            encoded: resources.reduce((n, r) => n + r.encodedBodySize, 0),
          }
        })
        console.log(
          JSON.stringify({
            mapId,
            n,
            mode,
            run,
            dt,
            ...data,
            transferred,
            bytes,
            incoming,
            outgoing,
            before,
            after: await heap(),
          }),
        )
      }
      peers.forEach((s) => s.disconnect())
      await p.close()
    }
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
