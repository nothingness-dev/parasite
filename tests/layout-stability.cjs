// Verifies numeric readout width locking, slider track stability (<= 0.5px drift),
// single-line non-breaking navigation/header text, unclipped Draft select, and
// zero horizontal overflow across viewports in both normal and data-large="on" modes.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { io } = require('socket.io-client')
const spatial = require('../scripts/spatial-test-helpers')

const sheetDir = process.env.SHEET_DIR || ''
if (sheetDir) fs.mkdirSync(sheetDir, { recursive: true })

async function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      srv.close(() => resolve(addr.port))
    })
  })
}

async function waitForServer(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url)
      if (res.ok) return
    } catch {}
    await spatial.pause(150)
  }
  throw new Error('Server did not start at ' + url)
}

async function startIsolatedServer() {
  const port = await freePort()
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'parasite-stability-data-'))
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(port), PARASITE_DATA_DIR: dataDir, PARASITE_WORKERS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let logs = ''
  child.stdout.on('data', (c) => (logs += c.toString()))
  child.stderr.on('data', (c) => (logs += c.toString()))
  const url = `http://127.0.0.1:${port}`
  try {
    await waitForServer(url)
  } catch (err) {
    child.kill()
    throw new Error(`${err.message}\n${logs}`)
  }
  return {
    url,
    stop: async () => {
      child.kill()
      await new Promise((r) => child.once('exit', r))
      fs.rmSync(dataDir, { recursive: true, force: true })
    },
  }
}

async function saveShot(page, name) {
  if (!sheetDir) return
  await page.screenshot({ path: path.join(sheetDir, name + '.png') })
}

async function connectClient(url) {
  const s = io(url, { transports: ['websocket'], forceNew: true })
  await spatial.event(s, 'connect')
  return s
}

async function measureRect(locator) {
  return locator.evaluate((el) => {
    const r = el.getBoundingClientRect()
    return { x: r.x, y: r.y, w: r.width, h: r.height }
  })
}

async function checkTextLineCount(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel)
    if (!el) return { found: false, lines: 0, text: '' }
    const textNodes = []
    for (const node of el.childNodes) {
      if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) textNodes.push(node)
    }
    const node = textNodes[0]
    if (!node) return { found: true, lines: 0, text: el.textContent.trim() }
    const range = document.createRange()
    range.selectNodeContents(node)
    const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0.5 && r.height > 0.5)
    return {
      found: true,
      lines: rects.length,
      text: node.textContent.trim(),
      elWidth: el.getBoundingClientRect().width,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }
  }, selector)
}

async function sweepRangeStability(page, selector, values, outputSelector = null) {
  const deltas = []
  let baseTrack = null
  let baseOut = null
  for (const val of values) {
    await page.locator(selector).evaluate((el, v) => {
      el.value = String(v)
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    }, val)
    const track = await measureRect(page.locator(selector))
    const out = outputSelector ? await measureRect(page.locator(outputSelector)) : null
    if (!baseTrack) {
      baseTrack = track
      baseOut = out
    } else {
      deltas.push({
        val,
        dx: Math.abs(track.x - baseTrack.x),
        dw: Math.abs(track.w - baseTrack.w),
        outDw: out && baseOut ? Math.abs(out.w - baseOut.w) : 0,
      })
    }
  }
  const maxDx = Math.max(0, ...deltas.map((d) => d.dx))
  const maxDw = Math.max(0, ...deltas.map((d) => d.dw))
  const maxOutDw = Math.max(0, ...deltas.map((d) => d.outDw))
  return { maxDx, maxDw, maxOutDw }
}

async function setLargeText(page, on) {
  await page.evaluate((enabled) => {
    document.documentElement.dataset.large = enabled ? 'on' : 'off'
  }, on)
  await spatial.pause(60)
}

async function run() {
  const server = await startIsolatedServer()
  let browser
  const sockets = []
  const errors = []
  const report = {}
  const viewports = [
    [1440, 900],
    [1366, 768],
    [768, 1024],
    [390, 844],
    [320, 568],
  ]

  try {
    browser = await chromium.launch()
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => errors.push(`pageerror:${e.message}`))
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console:${m.text()}`) })

    await page.goto(server.url, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('#screen-landing.active', { timeout: 10000 })

    // 1. Settings dialog nav tabs & audio bus sliders across viewports and normal/large text
    await page.click('#btn-audio-settings')
    await page.waitForSelector('#console-settings[open]', { timeout: 5000 })

    for (const [w, h] of viewports) {
      await page.setViewportSize({ width: w, height: h })
      for (const large of [false, true]) {
        await setLargeText(page, large)
        const navChecks = await page.evaluate(() => {
          const buttons = Array.from(document.querySelectorAll('#console-settings nav button'))
          return buttons.map((btn) => {
            const node = Array.from(btn.childNodes).find((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim())
            const range = document.createRange()
            if (node) range.selectNodeContents(node)
            const rects = node ? Array.from(range.getClientRects()).filter((r) => r.width > 0.5 && r.height > 0.5) : []
            return {
              text: btn.textContent.trim(),
              lines: rects.length,
              overflow: btn.scrollWidth > btn.clientWidth + 1,
            }
          })
        })
        for (const item of navChecks) {
          assert.equal(item.lines, 1, `Settings tab "${item.text}" wrapped at ${w}x${h} large=${large} (lines=${item.lines})`)
          assert.equal(item.overflow, false, `Settings tab "${item.text}" clipped at ${w}x${h} large=${large}`)
        }
        const docOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
        assert.equal(docOverflow, false, `Horizontal overflow with settings open at ${w}x${h} large=${large}`)
      }
    }

    // Check audio slider horizontal locking & master volume track stability on desktop + large text
    await page.setViewportSize({ width: 1440, height: 900 })
    await setLargeText(page, true)
    await page.click('#console-settings nav button[data-category="Audio"]')
    const audioSweep = {}
    for (const key of ['footsteps', 'equipment', 'ambient', 'danger']) {
      const sel = `#audio-ch-${key}`
      const res = await sweepRangeStability(page, sel, [0, 9, 10, 99, 100, 5, 100, 0])
      assert.ok(res.maxDx <= 0.5 && res.maxDw <= 0.5, `${sel} shifted: dx=${res.maxDx} dw=${res.maxDw}`)
      audioSweep[key] = res
    }
    // Check master #volume-track has no duplicate ::after readout, stays locked, and output is vertically centered
    const volumeCheck = await page.evaluate(() => {
      const track = document.getElementById('volume-track')
      const out = track?.parentElement?.querySelector('output')
      const afterContent = getComputedStyle(track, '::after').content
      const samples = [0, 9, 10, 99, 100, 5]
      const rects = samples.map((v) => {
        window.setVolumeFromUI(v / 100)
        const r = track.getBoundingClientRect()
        return { x: r.x, w: r.width, cy: r.y + r.height / 2 }
      })
      const outR = out?.getBoundingClientRect()
      const outCy = outR ? outR.y + outR.height / 2 : 0
      const base = rects[0]
      return {
        afterContent,
        maxDx: Math.max(...rects.map((r) => Math.abs(r.x - base.x))),
        maxDw: Math.max(...rects.map((r) => Math.abs(r.w - base.w))),
        centerDy: Math.abs(outCy - base.cy),
      }
    })
    assert.ok(volumeCheck.afterContent === 'none' || volumeCheck.afterContent === '""', `Duplicate volume-track ::after: ${volumeCheck.afterContent}`)
    assert.ok(volumeCheck.maxDx <= 0.5 && volumeCheck.maxDw <= 0.5, `#volume-track shifted: ${JSON.stringify(volumeCheck)}`)
    assert.ok(volumeCheck.centerDy <= 2, `#volume-track output misaligned vertically: ${volumeCheck.centerDy}px`)
    // Check vertical center alignment of all 4 channel sliders and outputs on desktop
    const chAlign = await page.evaluate(() => {
      return ['footsteps', 'equipment', 'ambient', 'danger'].map((key) => {
        const input = document.getElementById('audio-ch-' + key)
        const out = input?.parentElement?.querySelector('output')
        const ir = input.getBoundingClientRect()
        const or = out.getBoundingClientRect()
        return { key, dy: Math.abs((ir.y + ir.height / 2) - (or.y + or.height / 2)), sameRow: Math.abs(ir.y - or.y) < ir.height }
      })
    })
    for (const item of chAlign) {
      assert.equal(item.sameRow, true, `Channel ${item.key} slider and output not on same row!`)
      assert.ok(item.dy <= 2, `Channel ${item.key} output vertically offset by ${item.dy}px`)
    }
    report.audioSweep = audioSweep
    report.volumeCheck = volumeCheck
    report.chAlign = chAlign
    await saveShot(page, 'settings-large-desktop')

    await page.click('#console-settings nav button[data-category="Accessibility"]')
    await spatial.pause(80)
    await saveShot(page, 'settings-accessibility-large-desktop')

    await page.setViewportSize({ width: 320, height: 568 })
    await page.click('#console-settings nav button[data-category="Audio"]')
    await spatial.pause(80)
    const themeSelCheck = await page.evaluate(() => {
      const sel = document.getElementById('theme-select')
      const r = sel.getBoundingClientRect()
      return { w: r.width, overflow: sel.scrollWidth > sel.clientWidth + 1 }
    })
    assert.ok(themeSelCheck.w >= 210, `Mobile 320px #theme-select too narrow (${themeSelCheck.w}px)`)
    await saveShot(page, 'settings-large-mobile-320')

    await page.click('#console-settings footer button:last-child')
    await page.setViewportSize({ width: 1440, height: 900 })
    await setLargeText(page, true)

    // 2. Task minigames inside Training bay (#station-practice)
    await page.locator('#screen-landing button:has-text("How to Play")').click()
    await page.waitForSelector('#screen-how.active:not(.fade-out)', { timeout: 5000 })
    await spatial.pause(350)
    await page.locator('#screen-how button:has-text("Training bay")').scrollIntoViewIfNeeded()
    await page.locator('#screen-how button:has-text("Training bay")').click()
    await page.waitForSelector('#drill[open]', { timeout: 5000 })
    await page.locator('#drill button:has-text("Practice instruments")').click()
    await page.waitForSelector('#station-practice[open]', { timeout: 5000 })

    // Stabilize
    await page.selectOption('#station-practice select', 'stabilize')
    await spatial.pause(80)
    const stabSliders = await page.locator('#station-practice input[type="range"]').count()
    assert.equal(stabSliders, 2, 'stabilize should expose Drive and Coolant sliders')
    const stabDrive = await sweepRangeStability(page, '#station-practice label:nth-of-type(1) input[type="range"]', [0, 9, 10, 14, 2, 12, 0])
    const stabCool = await sweepRangeStability(page, '#station-practice label:nth-of-type(2) input[type="range"]', [0, 8, 2, 7, 1])
    assert.ok(stabDrive.maxDx <= 0.5 && stabDrive.maxDw <= 0.5, `stabilize Drive shifted: ${JSON.stringify(stabDrive)}`)
    assert.ok(stabCool.maxDx <= 0.5 && stabCool.maxDw <= 0.5, `stabilize Coolant shifted: ${JSON.stringify(stabCool)}`)
    report.stabDrive = stabDrive
    report.stabCool = stabCool
    await saveShot(page, 'stabilize-large-desktop')

    // Restore
    await page.selectOption('#station-practice select', 'restore')
    await spatial.pause(80)
    const restoreSweep = []
    for (let i = 1; i <= 3; i++) {
      const r = await sweepRangeStability(page, `#station-practice label:nth-of-type(${i}) input[type="range"]`, [0, 2, 9, 5, 0])
      assert.ok(r.maxDx <= 0.5 && r.maxDw <= 0.5, `restore slider ${i} shifted: ${JSON.stringify(r)}`)
      restoreSweep.push(r)
    }
    report.restoreSweep = restoreSweep
    await saveShot(page, 'restore-large-desktop')

    // Calibrate
    await page.selectOption('#station-practice select', 'calibrate')
    await spatial.pause(80)
    await page.click('#station-practice button:has-text("A +")')
    await spatial.pause(50)
    await saveShot(page, 'calibrate-large-desktop')

    // Verify all 11 instruments fit with zero horizontal overflow AND zero clipped buttons
    const instruments = ['wires', 'memory', 'code', 'reboot', 'stabilize', 'calibrate', 'scan', 'encrypt', 'cleanse', 'restore', 'delivery']
    for (const [vw, vh] of [[1440, 900], [320, 568]]) {
      await page.setViewportSize({ width: vw, height: vh })
      for (const inst of instruments) {
        await page.selectOption('#station-practice select', inst)
        await spatial.pause(40)
        const check = await page.evaluate(() => {
          const d = document.getElementById('station-practice')
          const clippedButtons = Array.from(d.querySelectorAll('.service-bench .keys button'))
            .filter((b) => b.scrollWidth > b.clientWidth + 1)
            .map((b) => b.textContent.trim())
          return { overflow: d.scrollWidth > d.clientWidth + 2, clippedButtons }
        })
        assert.equal(check.overflow, false, `Training instrument "${inst}" overflows horizontally at ${vw}x${vh} large=on`)
        assert.deepEqual(check.clippedButtons, [], `Training instrument "${inst}" clipped buttons at ${vw}x${vh}: ${check.clippedButtons.join(', ')}`)
      }
    }
    await page.locator('#station-practice button:has-text("Back to drill")').click()
    await page.waitForSelector('#station-practice[open]', { state: 'detached', timeout: 3000 })
    await page.locator('#drill button:has-text("Leave training")').click()
    await page.waitForSelector('#drill[open]', { state: 'detached', timeout: 3000 }).catch(() => {})

    // 3. Real gameplay match for #flight-help zoom slider & #chat-panel header/Draft select
    await page.setViewportSize({ width: 1440, height: 900 })
    await setLargeText(page, false)
    const players = []
    for (const name of ['HostPilot', 'CrewTwo', 'CrewThree', 'CrewFour']) {
      players.push({ name, s: await connectClient(server.url) })
    }
    sockets.push(...players.map((p) => p.s))
    const host = players[0]
    const createdP = spatial.event(host.s, 'room_created')
    host.s.emit('create_room', {
      playerName: host.name,
      settings: { mapId: 'station_core', parasiteCount: 1, meetingDuration: 10000, votingDuration: 5000 },
    })
    const room = await createdP
    host.id = room.playerId
    for (let i = 1; i < players.length; i++) {
      const joined = spatial.event(players[i].s, 'room_joined')
      players[i].s.emit('join_room', { roomId: room.roomId, playerName: players[i].name })
      players[i].id = (await joined).playerId
    }
    const rolesP = players.map((p) => spatial.event(p.s, 'role_assigned', () => true, 15000))
    const playP = players.map((p) => spatial.event(p.s, 'phase_changed', (d) => d.phase === 'gameplay', 20000))
    host.s.emit('start_game', { roomId: room.roomId })
    const roles = await Promise.all(rolesP)
    roles.forEach((r, i) => { players[i].role = r.role })
    await Promise.all(playP)
    const human = players.find((p) => p.role === 'human')
    assert.ok(human)

    await page.evaluate((sess) => {
      localStorage.setItem('parasite_session_v4', JSON.stringify(sess))
    }, { roomId: room.roomId, playerId: human.id })
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('#screen-game.active', { timeout: 15000 })

    // Open #flight-help via Pause -> Flight controls (Phase 27 unified entry)
    await setLargeText(page, true)
    await page.keyboard.press('Escape')
    await page.waitForSelector('#screen-pause.active', { timeout: 5000 })
    await page.click('#pause-utils button:has-text("Flight controls")')
    await page.waitForSelector('#flight-help[open]', { timeout: 5000 })

    const zoomSweep = await sweepRangeStability(page, '#manual-zoom', [84, 92, 99, 100, 117, 129, 135, 90], '#zoom-value')
    assert.ok(zoomSweep.maxDx <= 0.5 && zoomSweep.maxDw <= 0.5, `#manual-zoom shifted: ${JSON.stringify(zoomSweep)}`)
    assert.ok(zoomSweep.maxOutDw <= 0.5, `#zoom-value width shifted: ${JSON.stringify(zoomSweep)}`)
    const opacitySweep = await sweepRangeStability(page, '#flight-help input[data-pref="opacity"]', [25, 65, 99, 100, 40], '#opacity-value')
    assert.ok(opacitySweep.maxDx <= 0.5 && opacitySweep.maxDw <= 0.5, `stick opacity shifted: ${JSON.stringify(opacitySweep)}`)
    report.zoomSweep = zoomSweep
    report.opacitySweep = opacitySweep
    // Park at 117% and scroll Zoom row into view for screenshot
    await page.locator('#manual-zoom').evaluate((el) => {
      el.value = '117'
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.scrollIntoView({ block: 'center' })
    })
    await spatial.pause(60)
    await saveShot(page, 'flight-zoom-locked-desktop')
    await page.click('#flight-help button.btn-primary')
    await page.keyboard.press('Escape')
    await page.waitForSelector('#screen-game.active', { timeout: 5000 })

    // Open Communications (#chat-panel) via keyboard shortcut C and verify across all viewports & large text
    await page.keyboard.press('c')
    await page.waitForSelector('#chat-panel[open]', { timeout: 5000 })

    for (const [w, h] of viewports) {
      await page.setViewportSize({ width: w, height: h })
      for (const large of [false, true]) {
        await setLargeText(page, large)
        const titleCheck = await checkTextLineCount(page, '#chat-title')
        assert.equal(titleCheck.lines, 1, `Chat title "${titleCheck.text}" wrapped at ${w}x${h} large=${large} (lines=${titleCheck.lines})`)
        const draftInfo = await page.evaluate(() => {
          const sel = document.getElementById('radio-insert')
          const inMeta = Boolean(sel?.closest('.chat-channel-meta'))
          const r = sel?.getBoundingClientRect()
          return { exists: Boolean(sel), inMeta, w: r?.width || 0, h: r?.height || 0 }
        })
        assert.equal(draftInfo.exists, true, 'Missing #radio-insert')
        assert.equal(draftInfo.inMeta, true, '#radio-insert should live in .chat-channel-meta, not cramped .chat-header')
        assert.ok(draftInfo.w >= 110, `#radio-insert too narrow (${draftInfo.w}px) at ${w}x${h} large=${large}`)
        assert.ok(draftInfo.h >= 43.5, `#radio-insert tap height too small (${draftInfo.h}px)`)
      }
    }

    // Chat composer character counter stability sweep (0 → 149 → 150 → 199 → 200 → 50)
    await page.setViewportSize({ width: 1440, height: 900 })
    await setLargeText(page, true)
    const composerHeights = []
    for (const len of [10, 149, 150, 189, 199, 200, 50]) {
      await page.fill('#chat-input', 'a'.repeat(len))
      composerHeights.push((await measureRect(page.locator('#chat-composer'))).h)
    }
    const maxComposerDh = Math.max(...composerHeights) - Math.min(...composerHeights)
    assert.ok(maxComposerDh <= 0.5, `#chat-composer height jumped by ${maxComposerDh}px: ${JSON.stringify(composerHeights)}`)
    report.maxComposerDh = maxComposerDh
    await page.fill('#chat-input', '')
    await saveShot(page, 'chat-header-large-desktop')

    await page.setViewportSize({ width: 390, height: 844 })
    await spatial.pause(60)
    await saveShot(page, 'chat-header-mobile-390-large')

    // 4. Verify dynamic HUD countdown numeric locking (reactor countdown + event countdown)
    await page.setViewportSize({ width: 1440, height: 900 })
    const timerLock = await page.evaluate(() => {
      const reactor = document.getElementById('reactor-countdown')
      const banner = document.getElementById('sabotage-banner')
      banner?.classList.remove('hidden')
      reactor?.classList.remove('hidden')
      const vals = ['5s', '9s', '10s', '45s', '100s']
      const widths = vals.map((t) => {
        reactor.textContent = t
        return reactor.getBoundingClientRect().width
      })
      const spread = Math.max(...widths) - Math.min(...widths)
      const tab = getComputedStyle(reactor).fontVariantNumeric
      banner?.classList.add('hidden')
      reactor?.classList.add('hidden')
      reactor.textContent = ''
      return { spread, widths, tab }
    })
    assert.ok(timerLock.spread <= 0.5, `#reactor-countdown width jumped: ${JSON.stringify(timerLock)}`)
    assert.ok(timerLock.tab.includes('tabular-nums'), `#reactor-countdown missing tabular-nums: ${timerLock.tab}`)
    report.reactorTimerLock = timerLock

    assert.equal(errors.length, 0, `Runtime errors:\n${errors.join('\n')}`)
    console.log('PASS layout-stability', JSON.stringify(report))
  } finally {
    for (const s of sockets) s.disconnect()
    if (browser) await browser.close()
    await server.stop()
  }
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
