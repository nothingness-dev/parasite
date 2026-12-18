// Development fixture only. Drive a local, built client without creating a room.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const url = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000'
const out = process.env.UI_SCREENSHOT_DIR
const frame = Number(process.env.ROLE_FRAME_MS ?? 1600)
const roles = ['medic', 'human', 'engineer', 'detective', 'parasite', 'alpha', 'janitor']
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
if (out) fs.mkdirSync(out, { recursive: true })
const errors = []

async function preview(browser, deviceScaleFactor = 1) {
  const page = await browser.newPage({ deviceScaleFactor })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto(url)
  await page.waitForFunction(() => window.RoleBriefing && socket.connected && !GameLoading.visible)
  await page.evaluate(() => {
    document.documentElement.dataset.moving = 'on'
  })
  await page.clock.setFixedTime(new Date())
  return page
}
async function pose(page, key, ms = frame, left = 5000) {
  return page.evaluate(
    ({ key, ms, left }) => {
      const role = ['parasite', 'alpha', 'janitor'].includes(key) ? 'parasite' : 'human'
      const data = {
        role,
        variant: role === key ? null : key,
        parasiteIds: ['self', 'b', 'c'],
        parasiteTeam: ['SELF', 'Solar Wind 01234', 'Test Pilot 56789'],
      }
      RoleBriefing.prepare()
      RoleBriefing.show(data, 'self', Date.now() + left, 7000, false)
      if (!document.querySelector('#screen-role.active')) showScreen('screen-role')
      const root = document.querySelector('#screen-role')
      const animations = root.getAnimations({ subtree: true })
      for (const animation of animations) {
        animation.pause()
        animation.currentTime = ms
      }
      return animations.filter((a) => a.animationName?.startsWith('vb-')).length
    },
    { key, ms, left },
  )
}
async function check(page, key, large = false) {
  const failures = await page.evaluate(
    ({ key, large }) => {
      const failed = []
      const select = (s) => document.querySelector('#screen-role ' + s)
      const rect = (s) => select(s).getBoundingClientRect()
      const text = select('.vb-data')
      const pilot = rect('.vb-pilot svg'),
        seal = rect('.vb-seal svg')
      const button = rect('.vb-privacy'),
        time = rect('.vb-time'),
        panel = rect('.vb-data')
      if (
        Math.abs(pilot.width * 5 - pilot.height * 6) > 1 ||
        pilot.width < 1 ||
        Math.abs(seal.width - seal.height) > 1
      )
        failed.push('aspect')
      if (pilot.top < -1 || pilot.right > innerWidth + 1 || pilot.left < -1) failed.push('art')
      if (
        text.scrollWidth > text.clientWidth + 1 ||
        (!large && text.scrollHeight > text.clientHeight + 1)
      )
        failed.push(['overflow', text.scrollHeight, text.clientHeight])
      if (
        time.right > button.left + 1 ||
        button.bottom > innerHeight + 1 ||
        button.right > innerWidth ||
        button.height < 44 ||
        button.width < 44 ||
        Math.min(time.top, button.top) < panel.bottom - 1
      )
        failed.push('rail')
      if (!large && rect('h2').height > parseFloat(getComputedStyle(select('h2')).lineHeight) * 1.5)
        failed.push('wrapped title')
      const nodes = [...text.children]
      if (
        nodes.some(
          (n, i) => i && n.getBoundingClientRect().top < nodes[i - 1].getBoundingClientRect().bottom - 1,
        )
      )
        failed.push('overlap')
      if (
        text.textContent.includes('SELF') ||
        !!select('.vb-team') !== ['parasite', 'alpha', 'janitor'].includes(key)
      )
        failed.push('team')
      if (!select('.vb-data h2').textContent.includes(key)) failed.push('role')
      return failed
    },
    { key, large },
  )
  assert.deepEqual(failures, [], JSON.stringify([key, page.viewportSize(), large, failures]))
}
async function shot(page, name) {
  if (out) await page.screenshot({ path: out + '/' + name + '.png' })
}

async function gallery(page) {
  const badges = []
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    for (const key of roles) {
      await pose(page, key)
      await check(page, key)
      if (width === 390) await shot(page, key + '-phone')
      if (width === 1440) {
        await shot(page, key)
        badges.push(
          await page.evaluate((key) => {
            const team = ['parasite', 'alpha', 'janitor'].includes(key) ? 'parasite' : 'human'
            const mark = document.querySelector('.vb-seal svg')
            return [
              RoleBriefing.insignia(team, key),
              mark.outerHTML,
              document.querySelector('#screen-role').style.cssText,
            ]
          }, key),
        )
        for (const t of [0, 600, 1600]) {
          await pose(page, key, t)
          await shot(page, key + '-' + t)
        }
      }
    }
  }
  await page.setViewportSize({ width: 960, height: 400 })
  const sheet = await page.evaluate((badges) => {
    const sheet = document.createElement('div')
    sheet.id = 'sheet'
    sheet.style.cssText =
      'position:fixed;inset:0;background:#0b1423;z-index:99999;display:grid;grid-template-columns:repeat(7,1fr);padding:16px'
    sheet.innerHTML = badges
      .map(
        ([mini, full, colors]) =>
          `<div style="display:flex;align-items:center;justify-content:space-evenly;flex-direction:column;${colors}">` +
          [16, 24, 32, 48, 96]
            .map(
              (size) => `<div style="width:${size}px;height:${size}px">${size <= 24 ? mini : full}</div>`,
            )
            .join('') +
          '</div>',
      )
      .join('')
    sheet
      .querySelectorAll('span,svg')
      .forEach((n) => (n.style.cssText += ';display:block;width:100%;height:100%'))
    document.body.append(sheet)
    return [...sheet.querySelectorAll('svg')].map((n) => n.getBoundingClientRect().width)
  }, badges)
  assert.deepEqual(
    sheet,
    roles.flatMap(() => [16, 24, 32, 48, 96]),
  )
  await shot(page, 'badges')
  await page.evaluate(() => (document.querySelector('#sheet').style.filter = 'grayscale(1)'))
  await shot(page, 'mono')
  await page.evaluate(() => document.querySelector('#sheet').remove())
}

async function privacy(page) {
  await page.setViewportSize({ width: 1366, height: 768 })
  assert((await pose(page, 'medic', 0)) > 0)
  assert.equal(await pose(page, 'human', 0, 900), 0)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(await pose(page, 'engineer'), 0)
  await pose(page, 'alpha')
  const toggle = page.locator('.vb-privacy')
  await toggle.focus()
  await page.keyboard.press('Space')
  const hidden = async () => {
    const root = page.locator('#screen-role')
    assert.equal(await toggle.textContent(), 'Show role')
    assert.doesNotMatch(await root.innerHTML(), /Solar Wind|alpha|Infected|--beam:|strike when/i)
    assert.doesNotMatch(await root.ariaSnapshot(), /Solar Wind|alpha|Infected|strike when/i)
    assert.equal(await root.locator('.vb-pilot svg,.vb-seal').count(), 0)
  }
  await hidden()
  await page.keyboard.press('Enter')
  assert.match(await page.locator('.vb-data').innerText(), /ALPHA/)
  await page.evaluate(() => {
    dispatchEvent(new Event('blur'))
    dispatchEvent(new Event('focus'))
  })
  await hidden()
  await shot(page, 'sealed')
  await page.evaluate(() => RoleBriefing.resume(Date.now() - 10, 7000))
  assert.match(await page.locator('.vb-time').innerText(), /Waiting/)
  await hidden()
  await page.evaluate(() => RoleBriefing.end())
  const session = await page.context().newCDPSession(page)
  async function sample() {
    await session.send('HeapProfiler.collectGarbage')
    return session.send('Memory.getDOMCounters')
  }
  const series = async (n) =>
    page.evaluate((n) => {
      for (let i = 0; i < n; i++) {
        RoleBriefing.prepare()
        RoleBriefing.show({ role: 'human', variant: 'medic' }, 'a', Date.now() + 1000, 5000, false)
        RoleBriefing.protect()
        RoleBriefing.end()
      }
      return document.querySelectorAll('#screen-role .vb-pilot svg,#screen-role h2').length
    }, n)
  await series(2)
  const before = await sample()
  assert.equal(await series(30), 0)
  const after = await sample()
  console.log('30 cycles', before, after)
  assert(after.jsEventListeners <= before.jsEventListeners + 1)
  assert(after.nodes <= before.nodes + 10)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await pose(page, 'medic')
  const frames = await page.evaluate(async () => {
    const values = []
    for (let i = 0; i < 36; i++) values.push(await new Promise(requestAnimationFrame))
    return values
      .slice(1)
      .map((n, i) => n - values[i])
      .sort((a, b) => a - b)
  })
  console.log('Frame intervals in ms, median / p95', frames[17].toFixed(1), frames[33].toFixed(1))
}

async function events(page) {
  const result = await page.evaluate(() => {
    showScreen('screen-lobby')
    G.phase = 'lobby'
    const send = (event, data) => socket.listeners(event).forEach((handler) => handler(data))
    const phase = { phase: 'role_reveal', duration: 5800, revealId: 11 }
    const data = { role: 'human', variant: 'medic', revealId: 11, revealRemainingMs: 800 }
    send('phase_changed', phase)
    send('role_assigned', { ...data, revealId: 10 })
    const neutral = !document.querySelector('.vb-pilot svg')
    send('role_assigned', data)
    const first = document.querySelector('.vb-pilot svg')
    send('phase_changed', phase)
    send('role_assigned', { ...data, variant: 'detective', revealRemainingMs: 7000 })
    const stable =
      first !== null &&
      first === document.querySelector('.vb-pilot svg') &&
      G.variant === 'medic' &&
      document.querySelector('.vb-time').textContent.endsWith('1s')
    send('phase_changed', { phase: 'game_over' })
    send('role_assigned', data)
    return [
      neutral,
      stable,
      !document.querySelector('.vb-pilot svg') && !document.querySelector('.vb-data').textContent,
    ]
  })
  assert.deepEqual(result, [true, true, true])
}

;(async () => {
  const browser = await chromium.launch()
  try {
    const page = await preview(browser)
    await gallery(page)
    await privacy(page)
    await events(page)
    await page.close()
    for (const ratio of [1.25, 2, 3]) {
      const sample = await preview(browser, ratio)
      await sample.evaluate(() => (document.documentElement.style.fontSize = '200%'))
      for (const [width, height] of [
        [320, 568],
        [844, 390],
        [1366, 768],
      ]) {
        await sample.setViewportSize({ width, height })
        await pose(sample, 'janitor')
        await check(sample, 'janitor', true)
      }
      await sample.close()
    }
    assert.deepEqual(errors, [])
    console.log('PASS seven roles, 14 viewports, four DPRs, large type, privacy, timing and cleanup')
  } finally {
    await browser.close()
  }
})().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
