const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { io } = require('socket.io-client')
const { chromium } = require('playwright')

const url = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000'
const sheetDir = process.env.SHEET_DIR || null

const waitEvt = (socket, name, pred = () => true, ms = 8000) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => { socket.off(name, fn); reject(new Error('Timeout ' + name)) }, ms)
    function fn(d) { if (pred(d)) { clearTimeout(t); socket.off(name, fn); resolve(d) } }
    socket.on(name, fn)
  })

async function expectSocketError(socket, name, payload, pattern) {
  const errP = waitEvt(socket, 'error', (e) => pattern.test(String(e?.message || '')))
  socket.emit(name, payload)
  return errP
}

async function run() {
  if (sheetDir) fs.mkdirSync(sheetDir, { recursive: true })
  const browser = await chromium.launch()
  const peers = []
  const errors = []
  try {
    const hostPage = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
    hostPage.on('pageerror', (e) => errors.push('[host] ' + e.message))
    hostPage.on('console', (m) => { if (m.type() === 'error') errors.push('[host console] ' + m.text()) })

    await hostPage.goto(url, { waitUntil: 'domcontentloaded' })
    await hostPage.waitForFunction(() => typeof socket !== 'undefined' && socket.connected && typeof loading !== 'undefined' && !loading.visible)

    // Keyboard-only Create Room flow via Enter + capture Create Room pixel map previews.
    await hostPage.click('#screen-landing .btn-primary')
    await hostPage.waitForSelector('#screen-create.active')
    if (sheetDir) {
      await hostPage.screenshot({ path: path.join(sheetDir, 'create-join-desktop.png') })
    }
    const mapPreviewChecks = await hostPage.evaluate(() =>
      [...document.querySelectorAll('#seg-map svg')].map((s) => ({
        par: s.getAttribute('preserveAspectRatio'),
        shape: s.getAttribute('shape-rendering'),
      })),
    )
    assert.deepEqual(mapPreviewChecks, [
      { par: 'xMidYMid meet', shape: 'crispEdges' },
      { par: 'xMidYMid meet', shape: 'crispEdges' },
    ])
    await hostPage.fill('#create-name', 'NovaHost')
    await hostPage.locator('#create-name').press('Enter')
    await hostPage.waitForSelector('#screen-lobby.active')
    const roomId = (await hostPage.innerText('#lobby-room-code')).trim()
    assert.match(roomId, /^[A-Z0-9]{6}$/)

    // Second player joins via keyboard Enter in real Chromium page (non-host verification!).
    const guestPage = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' })
    guestPage.on('pageerror', (e) => errors.push('[guest] ' + e.message))
    await guestPage.goto(url, { waitUntil: 'domcontentloaded' })
    await guestPage.waitForFunction(() => typeof socket !== 'undefined' && socket.connected && typeof loading !== 'undefined' && !loading.visible)
    await guestPage.click('#screen-landing button:has-text("Join Room")')
    await guestPage.waitForSelector('#screen-join.active')
    await guestPage.fill('#join-code', roomId.toLowerCase())
    await guestPage.fill('#join-name', 'GuestOne')
    await guestPage.locator('#join-name').press('Enter')
    await guestPage.waitForSelector('#screen-lobby.active')

    // Verify non-host has zero UI access to host settings or start controls.
    assert.equal(await guestPage.locator('#lobby-settings-editor').isVisible(), false)
    assert.equal(await guestPage.locator('#host-controls').isVisible(), false)

    // Two more socket peers with varied suits so launch bay has 4 crew members.
    for (const [name, look] of [['Atlas', '5432'], ['Vega', '2345']]) {
      const s = io(url, { transports: ['websocket'], reconnection: false })
      const joined = waitEvt(s, 'room_joined')
      s.emit('join_room', { roomId, playerName: name, look })
      const d = await joined
      peers.push({ s, id: d.playerId, name })
    }

    // Server rejects non-host settings mutation & start_game!
    await expectSocketError(peers[0].s, 'update_room_settings', { roomId, settings: { taskCount: 8 } }, /Only host/i)
    await expectSocketError(peers[0].s, 'start_game', { roomId }, /Only host/i)

    // Capture desktop lobby + mobile/narrow single-line room code check!
    await hostPage.waitForFunction(() => document.querySelectorAll('.player-card').length === 4)
    if (sheetDir) {
      await hostPage.screenshot({ path: path.join(sheetDir, 'lobby-desktop.png') })
      await guestPage.screenshot({ path: path.join(sheetDir, 'lobby-mobile.png') })
    }
    for (const [page, vp, label] of [
      [hostPage, { width: 1440, height: 900 }, 'desktop'],
      [guestPage, { width: 390, height: 844 }, 'mobile'],
      [guestPage, { width: 320, height: 568 }, 'narrow'],
    ]) {
      await page.setViewportSize(vp)
      if (label === 'narrow') {
        await page.evaluate(() => { document.documentElement.dataset.large = 'on' })
      }
      const check = await page.evaluate(() => {
        const code = document.getElementById('lobby-room-code')
        const cr = code.getBoundingClientRect()
        const cs = getComputedStyle(code)
        const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2
        const btns = [...document.querySelectorAll('#screen-lobby .lobby-header button')].filter((b) => getComputedStyle(b).display !== 'none')
        const minH = Math.min(...btns.map((b) => b.getBoundingClientRect().height))
        const hall = document.getElementById('lobby-hall')
        return {
          overflow: document.documentElement.scrollWidth > innerWidth + 1,
          codeHeight: cr.height,
          maxLine: lh * 1.4,
          minH,
          hallW: hall ? hall.getBoundingClientRect().width : 0,
        }
      })
      assert.equal(check.overflow, false, `lobby overflow at ${label}`)
      assert(check.codeHeight <= check.maxLine, `room code wrapped at ${label}: h=${check.codeHeight} max=${check.maxLine}`)
      assert(check.minH >= 43.5, `lobby button below 44px at ${label}: ${check.minH}`)
      if (label === 'desktop') assert(check.hallW < 220, `Hall button stretched too wide on desktop: ${check.hallW}`)
      if (sheetDir && label === 'narrow') {
        await page.screenshot({ path: path.join(sheetDir, 'lobby-narrow.png') })
      }
    }
    await guestPage.evaluate(() => { document.documentElement.dataset.large = 'off' })
    await guestPage.setViewportSize({ width: 390, height: 844 })

    // Open Departure Hall on host & verify Arrow + WASD movement + facing updates!
    // Spawn cells fill row 1 left-to-right (host=(0,1), guest=(1,1)), so move Up first!
    await hostPage.getByRole('button', { name: 'Hall', exact: true }).click()
    await hostPage.waitForSelector('#assembly[open]')
    await hostPage.keyboard.press('ArrowUp')
    await hostPage.waitForFunction(() => document.querySelector('.assembly-self')?.style.gridArea.startsWith('1 / 1'))
    assert.equal(await hostPage.locator('.assembly-self').getAttribute('data-facing'), 'back')
    await hostPage.waitForTimeout(140)
    await hostPage.keyboard.press('KeyD')
    await hostPage.waitForFunction(() => document.querySelector('.assembly-self')?.style.gridArea.startsWith('1 / 2'))
    assert.equal(await hostPage.locator('.assembly-self').getAttribute('data-facing'), 'side')
    await hostPage.waitForTimeout(140)
    await hostPage.keyboard.press('KeyA')
    await hostPage.waitForFunction(() => document.querySelector('.assembly-self')?.style.gridArea.startsWith('1 / 1'))
    assert.equal(await hostPage.locator('.assembly-self').evaluate((el) => el.classList.contains('faces-left')), true)
    await hostPage.locator('#assembly').getByRole('button', { name: 'Mark ready', exact: true }).click()
    await hostPage.waitForFunction(() => document.querySelector('.assembly-self')?.classList.contains('is-ready'))
    if (sheetDir) {
      await hostPage.screenshot({ path: path.join(sheetDir, 'departure-hall-desktop.png') })
    }

    // Verify guest Hall D-pad works, Terminal/Deploy are hidden, and privacy mode masks room code/names.
    await guestPage.getByRole('button', { name: 'Hall', exact: true }).tap()
    await guestPage.waitForSelector('#assembly[open]')
    assert.equal(await guestPage.locator('#assembly button:has-text("Terminal")').isVisible(), false)
    assert.equal(await guestPage.locator('#assembly button:has-text("Deploy")').isVisible(), false)
    const beforeArea = await guestPage.locator('.assembly-self').evaluate((el) => el.style.gridArea)
    await guestPage.locator('#assembly .assembly-down').tap()
    await guestPage.waitForFunction((prev) => document.querySelector('.assembly-self')?.style.gridArea !== prev, beforeArea)
    await guestPage.waitForTimeout(140)
    await guestPage.evaluate(() => { document.documentElement.dataset.privacy = 'sealed' })
    await guestPage.locator('#assembly .assembly-right').tap()
    await guestPage.waitForFunction((code) => !document.querySelector('#assembly p').textContent.includes(code), roomId)
    assert.match(await guestPage.locator('#assembly p').textContent(), /••••••/)
    await guestPage.evaluate(() => { document.documentElement.dataset.privacy = 'off' })
    if (sheetDir) {
      await guestPage.screenshot({ path: path.join(sheetDir, 'departure-hall-mobile.png') })
    }

    // Leave lobby with peer[0] and verify server broadcasts updated assembly_positions!
    const posUpdate = waitEvt(peers[1].s, 'assembly_positions', (d) => d.roomId === roomId && d.players.length === 3)
    peers[0].s.emit('leave_room', { roomId })
    await posUpdate
    // Rejoin so we have 4 players to start the round while #assembly is still open!
    const rejoin = waitEvt(peers[0].s, 'room_joined')
    peers[0].s.emit('join_room', { roomId, playerName: 'Atlas', look: '5432' })
    await rejoin
    await hostPage.waitForFunction(() => document.querySelectorAll('.assembly-crew').length === 4)

    // Launch round directly from inside #assembly via Deploy -> dialog must auto-close!
    await hostPage.getByRole('button', { name: 'Deploy', exact: true }).click()
    await hostPage.waitForFunction(() => !document.getElementById('assembly')?.open && document.getElementById('screen-role')?.classList.contains('active'), undefined, { timeout: 15000 })

    // Also test host migration in a second tiny room (host leaves -> peer becomes host).
    const h2 = io(url, { transports: ['websocket'], reconnection: false })
    const g2 = io(url, { transports: ['websocket'], reconnection: false })
    peers.push({ s: h2 }, { s: g2 })
    const r2P = waitEvt(h2, 'room_created')
    h2.emit('create_room', { playerName: 'OldHost' })
    const r2 = await r2P
    const g2J = waitEvt(g2, 'room_joined')
    g2.emit('join_room', { roomId: r2.roomId, playerName: 'NewHost' })
    const g2Data = await g2J
    const left = waitEvt(g2, 'player_left', (d) => d.hostId === g2Data.playerId)
    const asmAfterLeave = waitEvt(g2, 'assembly_positions', (d) => d.roomId === r2.roomId && d.players.length === 1)
    h2.emit('leave_room', { roomId: r2.roomId })
    await Promise.all([left, asmAfterLeave])

    assert.deepEqual(errors, [], `Browser errors: ${errors.join(' | ')}`)
    console.log('PASS lobby-flow suite (keyboard/touch, single-line 320px code, WASD/D-pad bay, host auth, migration, auto-close, privacy)')
  } finally {
    for (const p of peers) p.s.close()
    await browser.close()
  }
}

run().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
