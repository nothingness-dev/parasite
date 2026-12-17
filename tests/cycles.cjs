const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const { MAPS, TASKS } = require('../server/utils/Constants')
const url = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000'
;(async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce' })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Performance.enable')
    await cdp.send('Network.enable')
    let bytes = 0,
      requests = 0
    cdp.on('Network.loadingFinished', (e) => {
      bytes += e.encodedDataLength
      requests++
    })
    await page.addInitScript(() => {
      let contexts = 0,
        live = 0
      const intervals = new Set()
      const ticks = window.setInterval.bind(window)
      const clear = window.clearInterval.bind(window)
      window.setInterval = (...args) => {
        const id = ticks(...args)
        intervals.add(id)
        return id
      }
      window.clearInterval = (id) => {
        intervals.delete(id)
        clear(id)
      }
      const buffers = new WeakSet()
      let pcm = 0
      class Monitor extends AudioContext {
        constructor(...args) {
          super(...args)
          contexts++
        }
        createBufferSource() {
          const node = super.createBufferSource()
          const play = node.start.bind(node)
          node.start = (...args) => {
            const buf = node.buffer
            if (buf && !buffers.has(buf)) {
              buffers.add(buf)
              pcm += buf.length * buf.numberOfChannels * 4
            }
            play(...args)
            live++
            node.addEventListener('ended', () => live--, { once: true })
          }
          return node
        }
      }
      window.AudioContext = Monitor
      window.counts = () => ({ contexts, live, pcmAllocated: pcm, intervals: intervals.size })
    })
    await page.goto(url)
    await page.waitForFunction(() => socket.connected && !loading.visible)
    await page.waitForTimeout(1200)
    console.log(JSON.stringify({ landingBytesWithHeaders: bytes, requests }))
    await page.mouse.click(10, 10)
    await page.evaluate(
      ({ spec, tasks }) => {
        const crew = [{ id: 'one', name: 'Nova', isAlive: true, currentRoom: 'Lab' }]
        Object.assign(G, {
          playerId: 'one',
          roomId: 'FIXTUR',
          role: 'human',
          phase: 'gameplay',
          isAlive: true,
          currentRoom: 'Lab',
          players: crew,
          roomPlayers: { Lab: crew },
          tasks,
          map: { id: 'outpost_ring', ...spec, vents: [] },
          visibleBodies: [],
          doors: {},
          isMoving: false,
        })
        showScreen('screen-game')
        renderStationMap()
        updateHUD()
        renderActionBar()
        updateTaskPanel()
        RoomExplorer.open()
      },
      { spec: MAPS.outpost_ring, tasks: TASKS },
    )
    const heap = async () => {
      await page.waitForTimeout(1000)
      await cdp.send('HeapProfiler.collectGarbage')
      const metrics = Object.fromEntries(
        (await cdp.send('Performance.getMetrics')).metrics.map(({ name, value }) => [name, value]),
      )
      return {
        heap: metrics.JSHeapUsedSize,
        nodes: metrics.Nodes,
        listeners: metrics.JSEventListeners,
        ...(await page.evaluate(() => ({
          dom: document.querySelectorAll('*').length,
          animations: document.getAnimations().length,
          canvases: document.querySelectorAll('canvas').length,
          ...counts(),
        }))),
      }
    }
    const cycle = async (n) => {
      await page.evaluate(async (n) => {
        const tick = () => new Promise((ok) => requestAnimationFrame(ok))
        for (let i = 0; i < n; i++) {
          for (const [open, close] of [
            [toggleEvidence, () => closeEvidence(true, true)],
            [() => toggleMissionPanel('tasks'), closeGamePanel],
            [() => toggleMissionPanel('players'), closeGamePanel],
            [toggleChat, () => setChatOpen(false, false)],
            [toggleCommandMenu, closeCommandMenu],
            [() => toggleAudioSettingsPanel(true), () => toggleAudioSettingsPanel(false)],
          ]) {
            open()
            await tick()
            close()
            await tick()
          }
          sfx('hatch')
        }
      }, n)
      const sample = await heap()
      console.log(JSON.stringify({ n, ...sample }))
      return sample
    }
    const warm = await cycle(2)
    const middle = await cycle(10)
    const final = await cycle(10)
    assert.equal(warm.canvases, final.canvases)
    assert.equal(warm.contexts, final.contexts)
    assert.equal(middle.intervals, final.intervals)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
