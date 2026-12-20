const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const { MAPS, TASKS } = require('../server/utils/Constants')
const url = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000'
const out = process.env.UI_SCREENSHOT_DIR

async function run() {
  const browser = await chromium.launch()
  try {
    const p = await browser.newPage({ reducedMotion: 'reduce' })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    await p.goto(url)
    await p.waitForFunction(() => socket.connected && !loading.visible && window.crewSprite)
    await p.click('.locker-launch')
    await p.locator('#suit-locker select').first().selectOption('5')
    await p.click('#store-kit')
    await p.locator('#suit-locker select').first().selectOption('0')
    await p.click('#recall-kit')
    assert.equal(await p.locator('#suit-locker select').first().inputValue(), '5')
    await p.keyboard.press('Escape')
    assert.equal(await p.evaluate(() => Suits.look), '0000')
    for (const [id, spec] of Object.entries(MAPS)) {
      for (const room of Object.keys(spec.adjacency)) {
        await p.evaluate(
          ({ id, spec, room, tasks }) => {
            RoomExplorer.close(false)
            const crew = Array.from({ length: 4 }, (_, i) => ({
              id: 'c' + i,
              name: 'Atlas ' + i,
              currentRoom: room,
              isAlive: true,
              look: ['5243', '2000', '1234', '0101'][i],
            }))
            Object.assign(G, {
              playerId: 'c0',
              roomId: 'FIXTUR',
              role: 'human',
              phase: 'gameplay',
              isAlive: true,
              currentRoom: room,
              players: crew,
              roomPlayers: { [room]: crew },
              tasks,
              map: { ...spec, id },
              visibleBodies: [
                {
                  bodyId: 'b0',
                  playerName: 'Beacon',
                  room,
                  position: RoomPaths.project(RoomPaths.layout(room, id), { x: 560, y: 300 }),
                },
              ],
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
          { id, spec, room, tasks: TASKS },
        )
        for (const [width, height, lens] of [
          [1918, 726, '0.84'],
          [1366, 768, '1.15'],
          [390, 844, '1'],
        ]) {
          await p.setViewportSize({ width, height })
          await p.evaluate((lens) => {
            const select = document.querySelector('#lens-mode')
            select.value = lens
            select.dispatchEvent(new Event('change'))
          }, lens)
          await p.waitForTimeout(180)
          const actor = p.locator('#room-interior .is-self .flight-suit')
          await actor.waitFor({ state: 'visible', timeout: 3000 })
          const box = await actor.boundingBox()
          assert.ok(
            box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height,
            JSON.stringify({ id, room, width, box }),
          )
          assert.equal(await actor.getAttribute('preserveAspectRatio'), 'xMidYMid meet')
          assert.equal(await p.locator('#room-interior .interior-person .flight-suit').count(), 4)
          assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
          if (out) await p.screenshot({ path: out + '/' + id + '-' + room + '-' + width + '.png' })
        }
        console.log('PASS', id, room)
      }
    }
    await p.evaluate(() => {
      showFixProgress(40)
      hideFixProgress()
      showFixProgress(5)
      openSabotagePanel()
    })
    await p.waitForTimeout(300)
    assert.equal(await p.isVisible('#fix-progress'), true)
    assert.equal(await p.isVisible('#sabotage-panel'), false)
    await p.setViewportSize({ width: 1366, height: 768 })
    await p.evaluate(() => {
      resetCrewActivity()
      G.role = 'parasite'
      G.sabotageReadyAt = 0
      renderActionBar()
      openSabotagePanel()
      selectSabotage('lights')
    })
    await p.waitForSelector('#sabotage-detail-icon svg', { timeout: 3000 })
    assert.match(await p.innerText('#sabotage-detail-description'), /Lab/)
    if (out) await p.screenshot({ path: out + '/network.png' })
    await p.evaluate(() => {
      closeSabotagePanel()
      G.role = 'human'
      const zoom = document.querySelector('#manual-zoom')
      zoom.value = 125
      zoom.dispatchEvent(new Event('input'))
      RoomExplorer.close(false)
      const room = G.currentRoom
      const crew = Array.from({ length: 15 }, (_, i) => ({
        id: 'c' + i,
        name: 'Atlas ' + i,
        currentRoom: room,
        isAlive: true,
        look: '1234',
      }))
      G.players = crew
      G.roomPlayers = { [room]: crew }
      G.visibleBodies.push({ ...G.visibleBodies[0], bodyId: 'b1', playerName: 'Beacon 2' })
      renderActionBar()
      RoomExplorer.open()
    })
    await p.waitForTimeout(300)
    assert.equal(await p.evaluate(() => desktopConsoleOpen), false)
    assert.equal(await p.inputValue('#lens-mode'), 'manual')
    assert.equal(await p.innerText('#zoom-value'), '125%')
    assert.equal(await p.locator('#sabotage-detail-icon svg').count(), 0)
    assert.equal(await p.locator('#room-interior .interior-person').count(), 15)
    assert.equal(await p.locator('#room-interior [data-action=report]').count(), 2)
    if (out) await p.screenshot({ path: out + '/crowd.png' })
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
