const assert = require('node:assert/strict')
const engine = process.env.BROWSER || 'chromium'
const baseline = process.env.BEFORE === '1'
;(async () => {
  const b = await require('playwright')[engine].launch()
  try {
    const p = await b.newPage()
    p.setDefaultTimeout(5000)
    await p.goto(process.env.TEST_SERVER_URL || 'http://localhost:3000')
    await p.waitForFunction(() => !loading.visible && socket.connected)
    for (const [width, height] of [
      [1920, 840],
      [1366, 600],
      [640, 360],
      [390, 844],
      [2560, 1080],
    ]) {
      await p.setViewportSize({ width, height })
      await p.waitForTimeout(500)
      const measure = () =>
        p.evaluate(() => {
          const d = document.scrollingElement,
            l = document.querySelector('#screen-landing'),
            a = l.querySelector('button').getBoundingClientRect()
          return [
            d.scrollWidth,
            d.scrollHeight,
            d.clientWidth,
            d.clientHeight,
            d.scrollTop,
            l.scrollHeight,
            a.left,
            a.top,
          ]
        })
      const start = await measure()
      let max = 0
      for (const [x, y] of [
        [1, 1],
        [width - 1, height - 1],
        [width - 2, 2],
        [8, height - 8],
        [width - 1, height / 2],
      ]) {
        await p.mouse.move(x, y, { steps: 4 })
        for (const delay of [110, 460]) {
          await p.waitForTimeout(delay)
          const now = await measure()
          max = Math.max(max, ...now.map((v, i) => Math.abs(v - start[i])))
        }
      }
      console.log(engine, width, height, start.join(','), 'shift', max)
      if (!baseline) {
        assert(max <= 1)
        assert.equal(start[1], height)
      }
      await p.click('[aria-label="How to play"]')
      await p.waitForTimeout(450)
      const loc = p.locator(baseline ? '.screen-instructions' : '.manual-pages')
      await loc.hover()
      for (let i = 0; i < 6; i++) await p.mouse.wheel(0, 1200)
      await p.waitForTimeout(300)
      const m = await loc.evaluate((n) => [window.scrollY, n.scrollTop, n.scrollHeight - n.clientHeight])
      console.log('briefing', m)
      if (!baseline) {
        assert.equal(m[0], 0)
        assert(Math.abs(m[1] - m[2]) < 2)
        if (height <= 600) assert(m[1] > 0)
        await loc.focus()
        await p.keyboard.press('Home')
        await p.waitForTimeout(450)
        assert.equal(await loc.evaluate((e) => e.scrollTop), 0)
      }
      await p.click('#screen-how .btn-back')
    }
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
