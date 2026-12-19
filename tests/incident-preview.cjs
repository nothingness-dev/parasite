// Offline fixtures inside Playwright only. No test commands are registered in the game.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const out = process.env.UI_SCREENSHOT_DIR
const url = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000'
const sizes = [
  [320, 568],
  [360, 800],
  [390, 844],
  [430, 932],
  [640, 360],
  [844, 390],
  [768, 1024],
  [1024, 768],
  [1366, 768],
  [1440, 900],
  [1918, 726],
  [1920, 1080],
  [2560, 1440],
  [3440, 1440],
]
const errors = []
async function preview(browser, dpr) {
  const page = await browser.newPage({ deviceScaleFactor: dpr })
  page.on('pageerror', (err) => errors.push(err.message))
  await page.goto(url)
  await page.waitForFunction(() => window.Incident && socket.connected && !GameLoading.visible)
  await page.evaluate(() => {
    G.players = Array.from({ length: 6 }, (_, i) => ({
      id: 'p' + i,
      name: i ? 'Pilot ' + i : 'Long-Name-012345',
      look: '5341',
      isAlive: true,
    }))
    G.playerId = 'p0'
    G.isAlive = true
    document.documentElement.dataset.moving = 'on'
    G.phase = 'gameplay'
  })
  for (const [width, height] of dpr === 1 ? sizes : [sizes[0], sizes[8]]) {
    await page.setViewportSize({ width, height })
    const issues = await page.evaluate(() => {
      const failures = []
      const body = {
        kit: { seat: 1, look: '5341', pose: 2 },
        bodyId: 'a',
        room: 'Storage',
        playerName: 'Long-Name-012345',
      }
      G.phase = 'gameplay'
      Incident.effect('loss', body)
      const cut = document.querySelector('.in-cut'),
        rect = cut.getBoundingClientRect()
      if (
        rect.x < 0 ||
        rect.right > innerWidth ||
        rect.bottom > innerHeight ||
        cut.scrollWidth > cut.clientWidth + 1
      )
        failures.push('overflow')
      const pic = cut.querySelector('svg').getBoundingClientRect()
      if (Math.abs((pic.width * 56) / 128 - pic.height) > 1 || pic.width < 80) failures.push('art')
      if (cut.querySelector('strong').getBoundingClientRect().left < pic.right) failures.push('overlap')
      Incident.screen('screen-lobby')
      G.phase = 'meeting'
      Incident.meeting({ scan: null, reason: 'emergency_called' })
      if (!document.querySelector('.in-cut .in-lever')) failures.push('emergency')
      Incident.meeting({ scan: body, reason: 'body_reported' })
      if (!document.querySelector('.in-cut .in-scan')) failures.push('scanner')
      Incident.screen('screen-voting')
      G.phase = 'voting'
      G.votingPlayers = G.players
      renderVoteGrid(G.players)
      if (
        !document.querySelector('.vote-card').disabled ||
        document.querySelectorAll('.vote-card:enabled').length !== 5
      )
        failures.push('eligibility')
      if (document.querySelector('.in-cut')) failures.push('stale cut')
      return failures
    })
    assert.deepEqual(issues, [], [width, height, dpr].join(' / '))
  }
  if (dpr !== 1) return page.close()
  await page.setViewportSize({ width: 1120, height: 672 })
  await page.evaluate(() => {
    const sheet = document.createElement('div')
    sheet.id = 'poses'
    sheet.style.cssText =
      'position:fixed;background:#14273b;inset:0;z-index:99000;display:grid;grid-template-columns:repeat(3,1fr);gap:12px;padding:20px;align-content:center'
    document.body.append(sheet)
    for (let i = 0; i < 6; i++) {
      const body = { bodyId: 'fixture', kit: { seat: i, look: '5341', pose: i } }
      const tile = document.createElement('div')
      tile.innerHTML = Incident.fallen(body)
      sheet.append(tile)
    }
    G.phase = 'gameplay'
    const random = Math.random
    try {
      for (let i = 0; i < 6; i++) {
        Math.random = () => i / 6
        Incident.effect('loss', { kit: { look: '5341', seat: i } })
        const tile = document.createElement('div')
        tile.innerHTML = document.querySelector('.in-cut svg').outerHTML
        sheet.append(tile)
      }
    } finally {
      Math.random = random
    }
    Incident.screen('screen-lobby')
    for (const el of sheet.children) el.style.height = 'auto'
    for (const child of sheet.querySelectorAll(':scope>div>svg'))
      child.style.cssText = 'display:block;width:100%;height:140px'
  })
  assert.equal(await page.locator('#poses .body-selection').count(), 6)
  assert.equal(await page.locator('#poses ellipse,#poses circle').count(), 0)
  for (const ms of [0, 450, 1200]) {
    await page.evaluate(
      (ms) =>
        document
          .querySelector('#poses')
          .getAnimations({ subtree: true })
          .forEach((a) => {
            a.pause()
            a.currentTime = ms
          }),
      ms,
    )
    if (out) await page.screenshot({ path: out + '/poses-' + ms + '.png' })
  }
  await page.evaluate(() => document.querySelector('#poses').remove())
  const result = async (data) =>
    page.evaluate((data) => renderVotingResults({ votes: null, duration: 8000, ...data }), data)
  for (const [key, data, pattern] of [
    ['empty', { noVotes: true }, /NO VOTES/],
    ['skip', { skipped: true }, /SKIP/],
    ['tie', { tie: true }, /TIE/],
    ['sealed', { ejected: 'p1', ejectedName: 'Iris', wasParasite: null }, /EJECTED/],
  ]) {
    await result(data)
    assert.match(await page.innerText('#results-title'), pattern)
    if (key === 'sealed') {
      assert.equal(await page.innerText('#ejected-verdict'), 'TEAM SEALED')
      assert(!/parasite|human/i.test(await page.locator('#results-inner').ariaSnapshot()))
    }
    if (out) await page.screenshot({ path: out + '/' + key + '.png' })
  }
  const endings = []
  for (const [winner, reason] of [
    ['humans', 'All tasks done'],
    ['humans', 'All parasites eliminated'],
    ['humans', ''],
    ['parasites', 'Reactor exploded!'],
    ['parasites', 'Parasites outnumber humans'],
  ]) {
    endings.push(
      await page.evaluate(
        ([winner, reason]) => {
          showScreen('screen-gameover')
          Incident.ending({ winner, reason, players: [] })
          return document.querySelector('.in-ending').innerHTML
        },
        [winner, reason],
      ),
    )
    if (out)
      await page.locator('.in-ending').evaluate((el) => {
        el.style.cssText = 'background:#0c1730;width:900px'
      })
    if (out)
      await page.locator('.in-ending').screenshot({ path: out + '/ending-' + endings.length + '.png' })
  }
  assert.equal(new Set(endings).size, 5)
  const client = await page.context().newCDPSession(page)
  await client.send('Performance.enable')
  async function census() {
    await client.send('HeapProfiler.collectGarbage')
    return Object.fromEntries(
      (await client.send('Performance.getMetrics')).metrics
        .filter((m) => ['JSHeapUsedSize', 'Nodes', 'JSEventListeners'].includes(m.name))
        .map((m) => [m.name, m.value]),
    )
  }
  const cycle = () =>
    page.evaluate(() => {
      G.phase = 'gameplay'
      Incident.effect('clean', { bodyId: 'b' })
      Incident.screen('screen-gameover')
      const list = document.querySelector('#truth-timeline-list')
      Orbit.timeline(
        list,
        [
          { type: 'kill', t: 2, text: 'First', mapId: 'station_core', room: 'Lab' },
          { type: 'vote', t: 8, text: 'Last' },
        ],
        G.players,
      )
      const review = document.querySelector('.event-review')
      review.open = true
      review.querySelectorAll('button')[1].click()
      Incident.screen('screen-lobby')
      return [
        document.querySelectorAll('.in-cut,.event-review,.in-actor,.log-filter').length,
        document.querySelectorAll('canvas').length,
      ]
    })
  const first = await cycle()
  await page.waitForTimeout(200)
  const before = await census()
  for (let i = 0; i < 30; i++) assert.deepEqual(await cycle(), first)
  await page.waitForTimeout(300)
  const after = await census()
  console.log({ before, after, canvas: first[1] })
  assert.equal(first[0], 0)
  assert(after.JSEventListeners <= before.JSEventListeners + 5)
  assert(after.JSHeapUsedSize < before.JSHeapUsedSize + 2000000)
  await page.close()
}
;(async () => {
  const browser = await chromium.launch()
  try {
    for (const dpr of [1.25, 2, 3, 1]) await preview(browser, dpr)
    assert.deepEqual(errors, [])
    console.log('PASS incident art, verdicts, 14 sizes, four DPRs and 30 release cycles')
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
