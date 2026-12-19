const assert = require('node:assert/strict')
const { MAPS, TASKS } = require('../server/utils/Constants')
const engine = process.env.BROWSER || 'chromium'
const sizes = [
  [320, 568],
  [360, 800],
  [375, 812],
  [390, 844],
  [412, 915],
  [430, 932],
  [640, 360],
  [844, 390],
  [915, 412],
  [768, 1024],
  [1024, 768],
  [1280, 720],
  [1366, 768],
  [1440, 900],
  [1536, 864],
  [1920, 1080],
  [2560, 1440],
  [3440, 1440],
  [5120, 1440],
]

async function verify() {
  const browser = await require('playwright')[engine].launch()
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce' })
    page.setDefaultTimeout(12000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000')
    await page.waitForFunction(() => socket.connected && !loading.visible && window.flightCode)
    await page.evaluate(
      ({ map, tasks }) => {
        const crew = [{ id: 'one', name: 'Nova', isAlive: true, currentRoom: 'Security' }]
        Object.assign(G, {
          playerId: 'one',
          roomId: 'FIXTUR',
          role: 'human',
          phase: 'gameplay',
          isAlive: true,
          currentRoom: 'Security',
          players: crew,
          roomPlayers: { Security: crew },
          tasks,
          map: { id: 'outpost_ring', ...map, vents: [] },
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
      { map: MAPS.outpost_ring, tasks: TASKS },
    )
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      await page.waitForFunction(() => document.querySelector('.map-key').offsetWidth > 0)
      const visible = await page.evaluate(() =>
        ['.map-key', '#btn-actions'].every((s) => {
          const r = document.querySelector(s).getBoundingClientRect()
          return (
            r.width > 0 &&
            r.height > 0 &&
            r.x >= -1 &&
            r.y >= -1 &&
            r.right <= innerWidth + 1 &&
            r.bottom <= innerHeight + 1
          )
        }),
      )
      assert(visible, engine + ' controls ' + width + 'x' + height)
    }
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.evaluate(() => document.querySelector('#flight-help').showModal())
    await page.click('#flight-help summary')
    const use = page
      .locator('#flight-help details label')
      .filter({ hasText: 'Evidence' })
      .locator('select')
    await use.selectOption('W')
    assert.equal(await use.inputValue(), 'Q')
    await use.selectOption('I')
    await page.keyboard.press('Escape')
    await page.focus('.interior-walk-surface')
    await page.keyboard.press('i')
    await page.waitForSelector('#evidence-overlay.is-open')
    await page.keyboard.press('Escape')
    await page.waitForSelector('#evidence-overlay', { state: 'hidden' })
    await page.evaluate(() => {
      G.activeSabotage = { type: 'lights' }
      RoomExplorer.close()
    })
    await page.getByRole('button', { name: 'Open routes' }).click()
    assert.match(await page.innerText('#deck-atlas'), /Communications · 3 gates · 10.2s/)
    await page.keyboard.press('Escape')
    assert.equal(
      await page.evaluate(() => document.activeElement.getAttribute('aria-label')),
      'Open routes',
    )
    const replay = await page.evaluate(() => {
      renderTruthTimeline([
        { type: 'start', t: 0, text: 'Start' },
        { type: 'kill', t: 23, text: 'Test', room: 'MedBay', mapId: 'outpost_ring' },
        { type: 'vote', t: 54, text: 'Tie' },
      ])
      const filter = document.querySelector('.log-filter select')
      const review = document.querySelector('.event-review')
      return ['start', 'kill', 'vote'].map((type) => {
        filter.value = type
        filter.dispatchEvent(new Event('change'))
        return [
          review.querySelectorAll('svg .sector-room').length,
          review.querySelectorAll('svg .sector-pin').length,
          review.querySelector('input').getAttribute('aria-valuetext').includes('MedBay'),
        ]
      })
    })
    assert.deepEqual(replay, [
      [0, 0, false],
      [5, 1, true],
      [0, 0, false],
    ])
    assert.deepEqual(errors, [])
    console.log(
      'PASS',
      engine,
      sizes.length,
      'viewports, conflicting binding, reassignment, blackout detour and focus return',
    )
  } finally {
    await browser.close()
  }
}
verify().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
