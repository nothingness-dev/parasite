const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const { MAPS, TASKS } = require('../server/utils/Constants')
const url = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000'
const rounds = Number(process.env.PANEL_CYCLES || 20)
const animated = process.env.PANEL_MOTION === '1'
const baseline = !!process.env.BASELINE
;(async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ reducedMotion: animated ? 'no-preference' : 'reduce' })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(url)
    await page.waitForFunction(() => socket.connected && !loading.visible)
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
    await page.waitForTimeout(650)
    const gpu = page.locator('.gpu-floor')
    if (process.env.TEST_GPU) {
      await gpu.waitFor({ timeout: 8000 })
      await gpu.evaluate((el) => {
        const ext = el.getContext('webgl2').getExtension('WEBGL_lose_context')
        ext.loseContext()
        setTimeout(() => ext.restoreContext(), 300)
      })
      const cpu = page.locator('canvas.habitat:not(.gpu-floor)')
      await cpu.waitFor({ state: 'visible', timeout: 2000 })
      await cpu.waitFor({ state: 'hidden', timeout: 5000 })
      assert(await gpu.isVisible())
      console.log('PASS WebGL loss and restoration')
    }
    for (const [width, height] of [
      [1440, 900],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height })
      for (const deck of [false, true]) {
        await page.evaluate((deck) => {
          if (deck) RoomExplorer.open()
          else RoomExplorer.close()
          if (!deck) document.querySelector('[aria-label="Zoom in"]')?.click()
        }, deck)
        await page.waitForTimeout(380)
        for (const side of ['default', 'mirror']) {
          const results = await page.evaluate(
            async ({ side, deck, rounds, baseline, animated }) => {
              const id = (v) => document.getElementById(v)
              document.documentElement.dataset.panels = side
              const tick = () => new Promise((r) => requestAnimationFrame(r))
              const rect = (el) => {
                const r = el.getBoundingClientRect()
                return [r.x, r.y, r.width, r.height]
              }
              const stage = deck ? document.querySelector('.interior-world') : id('station-map')
              const display = deck ? stage.querySelector('canvas:not([hidden])') : stage
              const player = stage.querySelector(deck ? '.is-self' : '.current')
              const [a, b] = stage.querySelectorAll(deck ? '.interior-object' : '.room-cell')
              const sample = () => {
                const ma = new DOMMatrix(getComputedStyle(stage).transform)
                const [ax, ay] = rect(a),
                  [bx, by] = rect(b)
                return [
                  ma.a,
                  ma.d,
                  ma.b,
                  ma.c,
                  ma.e,
                  ma.f,
                  ...rect(display),
                  ...rect(player),
                  Math.hypot(ax - bx, ay - by),
                ]
              }
              const windows = [
                ['evidence', toggleEvidence, () => closeEvidence(true, true), 'clue-feed-list'],
                ['tasks', () => toggleMissionPanel('tasks'), closeGamePanel, 'side-panel'],
                ['players', () => toggleMissionPanel('players'), closeGamePanel, 'side-panel'],
                ['chat', toggleChat, () => setChatOpen(false, false), 'chat-panel'],
                ['actions', toggleCommandMenu, closeCommandMenu, 'mission-actions'],
                [
                  'controls',
                  () => id('flight-help').showModal(),
                  () => id('flight-help').close(),
                  'flight-help',
                ],
              ]
              await tick()
              const before = sample(),
                delta = {}
              for (let i = 0; i < rounds; i++) {
                for (const [name, open, close, selector] of windows) {
                  const record = () => {
                    const now = sample()
                    if (now[0] !== before[0] || now[1] !== before[1])
                      throw Error('Scale changed ' + name)
                    delta[name] = Math.max(
                      delta[name] || 0,
                      ...now.map((v, j) => Math.abs(v - before[j])),
                    )
                  }
                  open()
                  record()
                  await tick()
                  record()
                  await tick()
                  if (animated && i === 0) {
                    for (const ms of [125, 220]) {
                      await new Promise((resolve) => setTimeout(resolve, ms))
                      record()
                    }
                  }
                  const target = id(selector)
                  if (!target.getClientRects().length || target.closest('[inert]'))
                    throw Error('Panel did not open: ' + name)
                  target.scrollTop = 100
                  record()
                  if (name === 'evidence' && document.activeElement !== id('btn-close-evidence'))
                    throw Error('Evidence focus lost')
                  close()
                  await tick()
                  record()
                  if (animated && i === 0) {
                    await new Promise((resolve) => setTimeout(resolve, 350))
                    record()
                  }
                }
              }
              return { width: before[8], delta }
            },
            { side, deck, rounds, baseline, animated },
          )
          console.log({ width, deck, side, ...results })
          if (!baseline) assert(Math.max(...Object.values(results.delta)) <= 1)
        }
      }
    }
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
