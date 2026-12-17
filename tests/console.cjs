const assert = require('node:assert/strict')
const { MAPS, TASKS } = require('../server/utils/Constants')
const engine = process.env.BROWSER || 'chromium'
const dir = process.env.UI_SCREENSHOT_DIR
;(async () => {
  const b = await require('playwright')[engine].launch()
  try {
    const p = await b.newPage({ viewport: { width: 1440, height: 840 }, reducedMotion: 'reduce' })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(7500)
    const shot = async (n) => {
      await p.waitForTimeout(250)
      if (dir) await p.screenshot({ path: dir + '/' + n + '.png' })
    }
    await p.goto(process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000')
    await p.waitForFunction(
      () => socket.connected && !loading.visible && document.getElementById('console-settings'),
    )
    await p.click('[aria-label="How to play"]')
    await p.locator('.manual-pages').focus()
    await p.keyboard.press('End')
    await shot('brief-end')
    await p.click('#screen-how .btn-back')
    await p.click('#btn-audio-settings')
    const box = p.locator('#console-settings')
    await shot('settings')
    await p.selectOption('#theme-select', 'spore')
    await p.locator('#volume-track').press('Home')
    await box.getByText('Display', { exact: true }).click()
    await p.selectOption('#render-tier', 'Low')
    await box.getByText('Cancel').click()
    assert.deepEqual(
      await p.evaluate(() => [
        document.documentElement.dataset.theme,
        ParasiteAudio.getVolume(),
        document.getElementById('render-tier').value,
      ]),
      ['abyss', 0.6, 'Auto'],
    )
    console.log('PASS settings cancel')
    await p.evaluate(() => GameLoading.begin('restore', { delay: 0 }))
    await shot('approach')
    await p.evaluate(() => GameLoading.end('restore'))
    for (const id of ['outpost_ring', 'station_core']) {
      await p.evaluate(
        ({ id, spec, tasks }) => {
          const crew = Array.from({ length: 15 }, (_, i) => ({
            id: String(i),
            isAlive: true,
            name: 'Pilot ' + (i + 1),
            currentRoom: 'Lab',
          }))
          Object.assign(G, {
            roomId: 'DRILLS',
            playerId: '0',
            role: 'human',
            phase: 'gameplay',
            isAlive: true,
            players: crew,
            currentRoom: 'Lab',
            roomPlayers: { Lab: crew },
            tasks,
            doors: {},
            visibleBodies: [],
            map: { ...spec, id, vents: [] },
          })
          showScreen('screen-game')
          renderStationMap()
          updateHUD()
          renderActionBar()
          updateTaskPanel()
        },
        { id, spec: MAPS[id], tasks: TASKS },
      )
      await p.waitForTimeout(350)
      await p.evaluate(() => RoomExplorer.close())
      await p.waitForSelector('.ship-cutaway')
      assert.equal(await p.locator('.map-vent,.rc-marker-vent,#btn-vent,[data-action=vent]').count(), 0)
      await shot('atlas-' + id)
      const style = await p.addStyleTag({ content: '#station-map .room-cell{visibility:hidden}' })
      await shot('bare-' + id)
      const grey = await p.addStyleTag({ content: '.ship-cutaway{filter:grayscale(1)}' })
      await shot('mono-' + id)
      await grey.evaluate((s) => s.remove())
      await style.evaluate((s) => s.remove())
      const m = p.locator('#station-map')
      await m.hover()
      await p.mouse.wheel(0, -240)
      await p.waitForFunction(() => document.getElementById('station-map').style.transform.includes('scale'))
      const before = await m.evaluate((e) => e.style.transform)
      await p.mouse.down()
      await p.mouse.move(655, 397, { steps: 10 })
      await p.mouse.up()
      assert.notEqual(await m.evaluate((e) => e.style.transform), before)
      assert.equal(await p.evaluate(() => G.isMoving), false)
      await p.click('[aria-label="Reset map"]')
      if (id === 'outpost_ring') {
        await p.evaluate((vents) => {
          G.role = 'parasite'
          G.map.vents = vents
          renderStationMap()
          renderActionBar()
        }, MAPS[id].vents)
        assert.equal(await p.locator('.map-vent').count(), 2)
        await shot('authorized-ducts')
        await p.evaluate(() => {
          RoomExplorer.open()
          renderActionBar()
        })
        assert.equal(await p.locator('.interior-object[data-action=vent]').count(), 1)
        await shot('duct')
      }
      await p.evaluate(() => {
        G.role = 'human'
        G.map.vents = []
        RoomExplorer.open()
        renderStationMap()
        renderActionBar()
      })
      assert.equal(await p.locator('.map-vent,.rc-marker-vent,#btn-vent,[data-action=vent]').count(), 0)
      await shot('crowd-' + id)
      console.log('PASS', id, 'zoom, drag and role scope')
    }
    await p.evaluate(() => {
      for (let i = 0; i < 20; i++)
        toast('Inspector · Lab / ' + (i + 1) + ' · Contact confirmed', 'info', 12000)
    })
    await shot('rail')
    const collision = await p.evaluate(() => {
      const r = document.querySelector('#action-feedback').getBoundingClientRect()
      return [...document.querySelectorAll('.field-use:not([hidden]),.map-key')].some((node) => {
        const b = node.getBoundingClientRect()
        return (
          Math.max(b.left, r.left) < Math.min(b.right, r.right) &&
          Math.max(b.top, r.top) < Math.min(b.bottom, r.bottom)
        )
      })
    })
    assert.equal(collision, false)
    await p.evaluate(() => {
      setChatOpen(true)
      for (let i = 0; i < 30; i++)
        addChat({
          playerId: String(i % 3),
          playerName: 'Pilot ' + ((i % 3) + 1),
          message: i % 2 ? 'Report received · نمونه تحویل شد' : 'Long ' + '🌑A'.repeat(55),
        })
      document.getElementById('chat-messages').scrollTop = 0
      addChat({ playerId: '2', playerName: 'Pilot 3', message: 'Checking the pressure gate.' })
    })
    assert.equal(await p.locator('#chat-messages').evaluate((n) => n.scrollTop), 0)
    await shot('radio-log')
    await p.keyboard.press('Escape')
    await p.evaluate(() => {
      G.phase = 'meeting'
      addClueEvent('evidence', 'A report was filed in the lab.', 12)
      updateMeetingHud('Pilot 7')
      renderMeetingPreview()
      showScreen('screen-meeting')
    })
    await shot('hearing-15')
    assert.equal(await p.locator('#vote-preview.crew-table .meeting-player').count(), 15)
    await p.click('#table-switch')
    await shot('hearing-list')
    await p.click('#table-switch')
    assert.equal(await p.locator('#vote-preview.crew-table .meeting-player').count(), 15)
    await p.click('#review-clues')
    await p
      .locator('#briefing-notes')
      .getByText(/filed in/)
      .click()
    assert.match(await p.inputValue('#meeting-chat-input'), /report was filed/)
    for (const [width, height] of [
      [1440, 840],
      [1280, 720],
      [1024, 640],
    ]) {
      await p.setViewportSize({ width, height })
      await p.waitForTimeout(220)
      const r = await p.locator('#meeting-chat-input').boundingBox()
      assert(r.y >= 0 && r.y + r.height <= height, 'Composer outside ' + height + 'px')
    }
    assert.deepEqual(errors, [])
    console.log('PASS notice burst, mixed script log, 15 crew, draft and composer')
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
