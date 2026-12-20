const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const { order } = require('../public/js/bench')
const { solve, kinds } = require('./orders.cjs')
const url = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000'
const out = process.env.UI_SCREENSHOT_DIR
async function interact(page, attempt) {
  const d = order(attempt.kind, attempt.seed)
  const a = solve(d)
  const scope = page.locator('.service-bench')
  let captured = false
  const capture = async () => {
    if (!out || captured || !(await scope.isVisible())) return
    captured = true
    await page.screenshot({ path: out + '/active-' + d.kind + '.png' })
  }
  const tap = async (name) => {
    await scope.getByRole('button', { name, exact: true }).click()
    await capture()
  }
  const slider = async (i, v) => {
    const el = scope.locator('input[type=range]').nth(i)
    await el.press('Home')
    for (let j = 0; j < v; j++) await el.press('ArrowRight')
    await capture()
  }
  if (d.kind === 'stabilize') await scope.locator('canvas').waitFor()
  if (out) await page.screenshot({ path: out + '/bench-' + d.kind + '.png' })
  switch (d.kind) {
    case 'wires':
      for (const [i, n] of a.entries()) {
        if (i === 0) {
          await scope
            .getByRole('button', { name: '1 ○', exact: true })
            .dragTo(scope.getByRole('button', { name: '◆●▲■'[n], exact: true }))
          await scope.getByRole('button', { name: '1 ' + '◆●▲■'[n], exact: true }).waitFor()
        } else {
          await tap(i + 1 + ' ○')
          await tap('◆●▲■'[n])
        }
      }
      await page.setViewportSize({ width: 844, height: 390 })
      if (out) await page.screenshot({ path: out + '/patching.png' })
      await page.setViewportSize({ width: 1280, height: 720 })
      await tap('Test circuit')
      break
    case 'code':
      await scope.locator('input').fill(a.join(''))
      await capture()
      await tap('Unlock')
      break
    case 'scan':
      for (const n of a) await tap(n + 1 + ' · ' + d.spectrum[n])
      await tap('Seal')
      break
    case 'delivery':
      for (const n of a) await tap(['Left', 'Right'][n])
      await tap('Release seal')
      break
    case 'stabilize':
      await slider(0, a[0])
      await slider(1, a[1])
      break
    case 'calibrate':
      for (const [i, n] of a.entries()) for (let j = 0; j < n; j++) await tap('AB'[i] + ' +')
      await tap('Receive')
      break
    case 'cleanse':
      for (const [i, n] of a.entries()) await tap('Site ' + (n + 1) + (i ? ' colony' : ' source'))
      break
    case 'restore':
      for (const [i, n] of a.entries()) await slider(i, n)
      await tap('Lock')
      break
    case 'memory':
      for (const tape of [a.slice(0, 3), a.slice(3)]) {
        await scope
          .locator('.scope')
          .getByText(/Read from/)
          .waitFor()
        for (const n of tape) await tap('◆●▲■'[n])
      }
      break
    case 'reboot':
      await tap('Test fuses')
      await tap('Cut ' + 'ABC'[a[1]])
      await tap('Feed ' + 'ABC'[a[2]])
      await tap('Start CPU')
      break
    case 'encrypt': {
      const b = [...d.blocks]
      for (let i = 0; i < 4; i++) {
        const j = b.indexOf(a[i])
        if (i === j) continue
        await tap('ABCD'[b[i]])
        await tap('ABCD'[b[j]])
        ;[b[i], b[j]] = [b[j], b[i]]
      }
      await tap('Encode')
    }
  }
}
async function round(browser, needed) {
  const pages = [],
    errors = []
  try {
    for (let i = 0; i < 6; i++) {
      const p = await browser.newPage({ reducedMotion: 'reduce' })
      p.setDefaultTimeout(14000)
      p.on('pageerror', (e) => errors.push(e.message))
      await p.goto(url)
      await p.waitForFunction(() => socket.connected && !loading.visible)
      await p.evaluate(() => {
        socket.on('task_started', (d) => (window.currentOrder = d.attempt))
        socket.on('error', (d) => console.log('server', d.message))
      })
      p.on('console', (m) => {
        if (m.text().startsWith('server')) console.log(m.text())
      })
      if (!i) {
        await p.click('#screen-landing .btn-primary')
        await p.fill('#create-name', 'Beacon')
        await p.click('#seg-map [data-v=station_core]')
        await p.click('#seg-task [data-v="8"]')
        await p.click('#btn-create-room')
      } else {
        await p.locator('#screen-landing .btn-ghost').first().click()
        await p.fill('#join-code', await pages[0].innerText('#lobby-room-code'))
        await p.fill('#join-name', 'Beacon ' + i)
        await p.click('#btn-join-room')
      }
      await p.waitForSelector('#screen-lobby.active')
      pages.push(p)
    }
    await pages[0].click('#btn-start-round')
    const manifest = new Map()
    for (const p of pages) {
      await p.waitForSelector('.map-key')
      const tasks = await p.evaluate(() => G.tasks.filter((t) => !t.isFake))
      for (const t of tasks) manifest.set(t.minigame, { p, t })
    }
    console.log('Live instruments', Array.from(manifest.keys()))
    for (const kind of [...needed]) {
      if (!manifest.has(kind)) continue
      const { p, t } = manifest.get(kind)
      await p.bringToFront()
      const perform = async (task) => {
        console.log('Starting', task.minigame)
        await p.evaluate((room) => {
          if (room !== G.currentRoom) moveToRoom(room)
        }, task.room)
        await p.waitForFunction((room) => !G.isMoving && G.currentRoom === room, task.room)
        await p.evaluate((id) => openTask(G.tasks.find((t) => t.id === id)), task.id)
        await p.locator('.service-bench').waitFor()
        const attempt = await p.evaluate(() => window.currentOrder)
        assert.equal(task.minigame, attempt.kind)
        await interact(p, attempt)
        await p.waitForFunction(
          (id) =>
            !G.activeTaskId &&
            (G.completedTasks.includes(id) || G.tasks.some((t) => t.minigame === 'delivery')),
          task.id,
        )
        if (task.minigame !== 'scan')
          assert(await p.evaluate((id) => G.completedTasks.filter((t) => t === id).length === 1, task.id))
        if (out) await p.screenshot({ path: out + '/accepted-' + task.minigame + '.png' })
        needed.delete(task.minigame)
        console.log('PASS', task.minigame, 'through station controls')
      }
      await perform(t)
      if (t.transfer) await perform(await p.evaluate(() => G.tasks.find((t) => t.minigame === 'delivery')))
      await p.waitForTimeout(3050)
    }
    assert.deepEqual(errors, [])
  } finally {
    await Promise.all(pages.map((p) => p.close()))
  }
}
;(async () => {
  const b = await chromium.launch()
  try {
    const need = new Set(kinds)
    for (let i = 0; i < 3 && need.size; i++) await round(b, need)
    assert.deepEqual([...need], [])
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
