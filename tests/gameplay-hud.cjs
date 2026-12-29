// Browser verification for gameplay HUD chrome, hotkey labels, duplicate shortcut
// suppression, focus restoration, world/map stability, and responsive alert stacking.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { MAPS, TASKS } = require('../server/utils/Constants')

const url = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000'
const sheetDir = process.env.SHEET_DIR || ''

if (sheetDir) fs.mkdirSync(sheetDir, { recursive: true })

async function saveShot(page, name) {
  if (!sheetDir) return
  await page.screenshot({ path: path.join(sheetDir, name + '.png') })
}

function rectsOverlap(a, b, pad = 1) {
  if (!a || !b || a.width < 1 || a.height < 1 || b.width < 1 || b.height < 1) return false
  return !(
    a.right <= b.left + pad ||
    b.right <= a.left + pad ||
    a.bottom <= b.top + pad ||
    b.bottom <= a.top + pad
  )
}

async function setupFixture(page, { role = 'human', variant = null, alive = true, explore = false, expanded = false, sabotage = null } = {}) {
  await page.evaluate(
    ({ spec, tasks, role, variant, alive, explore, expanded, sabotage }) => {
      const crew = [
        { id: 'one', name: 'Nova Pilot', isAlive: alive, currentRoom: 'Lab', crewSeat: 0 },
        { id: 'two', name: 'Vega Engineer', isAlive: true, currentRoom: 'Lab', crewSeat: 1 },
        { id: 'three', name: 'Rigel Medic', isAlive: true, currentRoom: 'Reactor', crewSeat: 2 },
        { id: 'four', name: 'Altair Scout', isAlive: true, currentRoom: 'Security', crewSeat: 3 },
      ]
      Object.assign(G, {
        playerId: 'one',
        playerName: 'Nova Pilot',
        roomId: 'HUDFIX',
        role,
        variant,
        phase: 'gameplay',
        isAlive: alive,
        currentRoom: 'Lab',
        players: crew,
        roomPlayers: { Lab: crew.slice(0, 2) },
        tasks: role === 'human' ? tasks.slice(0, 3) : [],
        completedTasks: [],
        map: { id: 'station_core', ...spec, vents: [] },
        visibleBodies: alive
          ? [{ bodyId: 'body1', room: 'Lab', victimId: 'ghost1', victimName: 'Ghost', reported: false, x: 420, y: 348 }]
          : [],
        doors: {},
        activeSabotage: sabotage,
        killCooldown: 0,
        isMoving: false,
        isRepairing: false,
        clueEvents: [{ id: 'c1', type: 'sighting', text: 'Spotted movement in Reactor', t: Date.now() }],
      })
      const screen = document.getElementById('screen-game')
      screen.dataset.expanded = expanded ? 'on' : 'off'
      screen.dataset.showPad = 'off'
      showScreen('screen-game')
      renderStationMap()
      updateHUD()
      updateTaskPanel()
      updatePlayersPanel()
      renderActionBar()
      updateSabotageBanner()
      initDeadOverlay()
      renderClueFeed()
      if (sabotage?.type === 'reactor') startReactorCountdown(42000)
      else stopReactorCountdown()
      if (explore && alive) RoomExplorer.open()
      else RoomExplorer.close()
    },
    { spec: MAPS.station_core, tasks: TASKS, role, variant, alive, explore, expanded, sabotage },
  )
  await page.waitForTimeout(120)
  if (!explore) {
    await page.evaluate(() => RoomExplorer.close())
  }
  await page.waitForTimeout(180)
}

async function testHotkeysAndDeduplication(browser) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  try {
    await page.goto(url)
    await page.waitForFunction(() => socket.connected && window.RoleBriefing && !GameLoading.visible)

    // Verify initial HTML hotkey attributes before any dynamic re-render.
    const rawHints = await page.evaluate(() => ({
      evidenceTitle: document.getElementById('btn-evidence')?.getAttribute('title') || '',
      evidenceAria: document.getElementById('btn-evidence')?.getAttribute('aria-label') || '',
      actionsTitle: document.getElementById('btn-actions')?.getAttribute('title') || '',
      actionsAria: document.getElementById('btn-actions')?.getAttribute('aria-label') || '',
    }))
    assert.match(rawHints.evidenceTitle, /\(Q\)/, `expected (Q) on #btn-evidence title, got ${rawHints.evidenceTitle}`)
    assert.doesNotMatch(rawHints.evidenceTitle, /\(E\)/)
    assert.match(rawHints.actionsTitle, /\(H\)/, `expected (H) on #btn-actions title, got ${rawHints.actionsTitle}`)
    assert.doesNotMatch(rawHints.actionsTitle, /\(A\)/)

    // Room Exploring with expanded=off: #flight-shortcuts visible inside Actions menu, .hud-top hidden.
    await setupFixture(page, { explore: true, expanded: false })
    await page.click('#btn-actions')
    await page.waitForFunction(() => {
      const m = document.getElementById('mission-actions')
      const menu = document.getElementById('mission-command-menu')
      return m?.open && menu && Number(getComputedStyle(menu).opacity) > 0.5
    })
    const collapsedState = await page.evaluate(() => {
      const topHidden = getComputedStyle(document.querySelector('#screen-game .hud-top')).visibility === 'hidden'
      const shortcutDisplay = getComputedStyle(document.getElementById('flight-shortcuts')).display
      const visibleCmds = [...document.querySelectorAll('#mission-command-menu button')].filter((b) =>
        b.checkVisibility({ checkVisibilityCSS: true }),
      ).length
      return { topHidden, shortcutDisplay, visibleCmds }
    })
    assert.equal(collapsedState.topHidden, true)
    assert.equal(collapsedState.shortcutDisplay, 'grid')
    assert(collapsedState.visibleCmds >= 5, `expected flight shortcuts + menu commands when collapsed: ${JSON.stringify(collapsedState)}`)
    await page.keyboard.press('Escape')

    // Room Exploring with expanded=on: .hud-top visible, #flight-shortcuts hidden (zero duplicates!).
    await setupFixture(page, { explore: true, expanded: true })
    await page.click('#btn-actions')
    await page.waitForFunction(() => {
      const m = document.getElementById('mission-actions')
      const menu = document.getElementById('mission-command-menu')
      return m?.open && menu && Number(getComputedStyle(menu).opacity) > 0.5
    })
    const expandedState = await page.evaluate(() => {
      const topVisible = getComputedStyle(document.querySelector('#screen-game .hud-top')).visibility === 'visible'
      const shortcutDisplay = getComputedStyle(document.getElementById('flight-shortcuts')).display
      const visibleLabels = [
        ...document.querySelectorAll('#screen-game .hud-tabs button, #mission-command-menu button'),
      ]
        .filter((b) => b.checkVisibility({ checkVisibilityCSS: true }))
        .map((b) => b.textContent.replace(/\s+/g, ' ').trim())
      return { topVisible, shortcutDisplay, visibleLabels }
    })
    assert.equal(expandedState.topVisible, true)
    assert.equal(expandedState.shortcutDisplay, 'none', '#flight-shortcuts must hide when .hud-top is visible')
    assert.equal(
      expandedState.visibleLabels.filter((l) => /^Evidence/i.test(l)).length,
      1,
      `duplicate Evidence buttons: ${JSON.stringify(expandedState.visibleLabels)}`,
    )
    assert.equal(
      expandedState.visibleLabels.filter((l) => /^Chat\b/i.test(l)).length,
      1,
      `duplicate Chat buttons: ${JSON.stringify(expandedState.visibleLabels)}`,
    )
    await page.keyboard.press('Escape')

    // Verify all visible HUD commands open real UI surfaces & do not no-op.
    await page.click('#btn-evidence')
    await page.waitForSelector('#evidence-overlay:not([hidden])')
    await page.keyboard.press('Escape')
    await page.click('.hud-tab[data-panel="console"]')
    await page.waitForSelector('#screen-game.console-open')
    await page.keyboard.press('Escape')
    await page.click('.hud-tab[data-panel="chat"]')
    await page.waitForSelector('#chat-panel[open]')
    await page.keyboard.press('Escape')
    await page.click('#btn-actions')
    await page.getByRole('button', { name: 'Flight controls' }).click()
    await page.waitForSelector('#flight-help[open]')
    await page.keyboard.press('Escape')
    await page.click('#btn-actions')
    await page.click('#btn-pause')
    await page.waitForSelector('#screen-pause.active')
    await page.keyboard.press('Escape')
    await page.waitForSelector('#screen-game.active')

    assert.deepEqual(errors, [])
    console.log('PASS hotkeys (Q/H), deduplicated shortcuts, and working visible HUD commands')
  } finally {
    await page.close()
  }
}

async function testFocusReturnAndStability(browser) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  try {
    await page.goto(url)
    await page.waitForFunction(() => socket.connected && window.RoleBriefing && !GameLoading.visible)

    const assertActiveFocusVisible = async (label) => {
      const info = await page.evaluate(() => {
        const el = document.activeElement
        if (!el || el === document.body) return { ok: false, tag: el?.tagName || 'null', reason: 'body' }
        if (el.closest('[inert], [hidden], [aria-hidden="true"], details:not([open]) > :not(summary)')) {
          return { ok: false, id: el.id, tag: el.tagName, reason: 'hidden-ancestor' }
        }
        const st = getComputedStyle(el)
        if (st.visibility === 'hidden' || st.display === 'none') {
          return { ok: false, id: el.id, tag: el.tagName, reason: 'css-hidden' }
        }
        return { ok: true, id: el.id, cls: el.className, tag: el.tagName }
      })
      assert.equal(info.ok, true, `Focus lost after ${label}: ${JSON.stringify(info)}`)
    }

    const measureWorld = async (explore) =>
      page.evaluate((explore) => {
        const el = explore ? document.querySelector('.interior-world') : document.getElementById('station-map')
        const r = el.getBoundingClientRect()
        return { x: r.x, y: r.y, w: r.width, h: r.height }
      }, explore)

    const closeEnough = (a, b, label) => {
      for (const k of ['x', 'y', 'w', 'h']) {
        assert(Math.abs(a[k] - b[k]) <= 0.5, `${label} shifted ${k}: ${a[k]} vs ${b[k]}`)
      }
    }

    for (const [vp, explore, expanded] of [
      [{ width: 1440, height: 900 }, true, false],
      [{ width: 1440, height: 900 }, true, true],
      [{ width: 1440, height: 900 }, false, false],
      [{ width: 390, height: 844 }, true, false],
      [{ width: 390, height: 844 }, false, false],
    ]) {
      await page.setViewportSize(vp)
      await setupFixture(page, { explore, expanded, role: 'parasite' })
      const base = await measureWorld(explore)
      const tag = `${vp.width}x${vp.height} explore=${explore} expanded=${expanded}`

      // Evidence via Q hotkey
      await page.keyboard.press('q')
      await page.waitForSelector('#evidence-overlay:not([hidden])')
      closeEnough(base, await measureWorld(explore), `${tag} evidence open`)
      await page.keyboard.press('Escape')
      await page.waitForSelector('#evidence-overlay[hidden]', { state: 'attached' })
      await assertActiveFocusVisible(`${tag} evidence close`)
      closeEnough(base, await measureWorld(explore), `${tag} evidence close`)

      // Chat via C hotkey
      await page.keyboard.press('c')
      await page.waitForSelector('#chat-panel[open]')
      closeEnough(base, await measureWorld(explore), `${tag} chat open`)
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => !document.getElementById('chat-panel').open)
      await assertActiveFocusVisible(`${tag} chat close`)
      closeEnough(base, await measureWorld(explore), `${tag} chat close`)

      // Mission console via T hotkey
      await page.keyboard.press('t')
      await page.waitForTimeout(80)
      closeEnough(base, await measureWorld(explore), `${tag} tasks open`)
      await page.keyboard.press('Escape')
      await page.waitForTimeout(80)
      await assertActiveFocusVisible(`${tag} tasks close`)
      closeEnough(base, await measureWorld(explore), `${tag} tasks close`)

      // Open Evidence via Actions menu #flight-shortcuts when collapsed
      if (explore && !expanded) {
        await page.click('#btn-actions')
        await page.locator('#flight-shortcuts button', { hasText: 'Evidence' }).click()
        await page.waitForSelector('#evidence-overlay:not([hidden])')
        await page.keyboard.press('Escape')
        await assertActiveFocusVisible(`${tag} shortcut->evidence close`)
      }

      // Sabotage panel open/close
      await page.click('#btn-actions')
      await page.click('#btn-sabotage')
      await page.waitForSelector('#sabotage-panel:not(.hidden)')
      closeEnough(base, await measureWorld(explore), `${tag} sabotage open`)
      await page.keyboard.press('Escape')
      await assertActiveFocusVisible(`${tag} sabotage close`)
      closeEnough(base, await measureWorld(explore), `${tag} sabotage close`)
    }

    assert.deepEqual(errors, [])
    console.log('PASS focus restoration and <=0.5px world/map stability across all panels and viewports')
  } finally {
    await page.close()
  }
}

async function testResponsiveBannersAndSheets(browser) {
  const reactorSab = { type: 'reactor', name: 'Reactor Meltdown', duration: 45000 }
  const errors = []
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  try {
    await page.goto(url)
    await page.waitForFunction(() => socket.connected && window.RoleBriefing && !GameLoading.visible)

    const inspectGeometry = async (label, { expectNoOverlapPairs = true } = {}) => {
      const report = await page.evaluate(() => {
        const vis = (el) => {
          if (!el || !el.isConnected) return null
          const st = getComputedStyle(el)
          if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return null
          const r = el.getBoundingClientRect()
          if (r.width < 1 || r.height < 1) return null
          return { x: r.x, y: r.y, left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
        }
        const ids = {
          banner: document.getElementById('sabotage-banner'),
          countdown: document.getElementById('reactor-countdown'),
          ghost: document.getElementById('ghost-banner'),
          mapKey: document.querySelector('#flight-controls .map-key'),
          actions: document.getElementById('btn-actions'),
          hudTop: document.querySelector('#screen-game .hud-top'),
          stick: document.querySelector('#flight-controls .stick'),
          fieldUse: document.querySelector('#flight-controls .field-use'),
          reportBtn: document.getElementById('btn-report'),
          killBtn: document.getElementById('btn-kill'),
          cleanBtn: document.getElementById('btn-clean'),
        }
        const rects = Object.fromEntries(Object.entries(ids).map(([k, el]) => [k, vis(el)]))
        return {
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          scrollW: document.documentElement.scrollWidth,
          innerW: window.innerWidth,
          innerH: window.innerHeight,
          rects,
          bannerText: document.getElementById('sabotage-text')?.textContent || '',
          bannerKind: document.getElementById('sabotage-banner')?.dataset.kind || '',
          bannerRadius: getComputedStyle(document.getElementById('sabotage-banner')).borderRadius,
        }
      })
      assert.equal(report.overflowX, false, `${label}: horizontal overflow ${report.scrollW} > ${report.innerW}`)
      if (report.rects.banner) {
        assert.equal(report.bannerRadius, '0px', `${label}: sabotage banner radius must be 0px`)
        assert(report.rects.banner.left >= -1 && report.rects.banner.right <= report.innerW + 1, `${label}: banner clipped horizontally`)
      }
      if (report.rects.countdown && report.rects.banner) {
        assert(report.rects.countdown.right <= report.rects.banner.right + 2, `${label}: countdown overflows banner`)
      }
      if (expectNoOverlapPairs) {
        const pairs = [
          ['banner', 'ghost'],
          ['banner', 'mapKey'],
          ['banner', 'actions'],
          ['banner', 'hudTop'],
          ['ghost', 'hudTop'],
          ['stick', 'fieldUse'],
          ['stick', 'killBtn'],
          ['stick', 'reportBtn'],
          ['fieldUse', 'killBtn'],
          ['killBtn', 'reportBtn'],
          ['reportBtn', 'cleanBtn'],
          ['actions', 'cleanBtn'],
        ]
        for (const [a, b] of pairs) {
          assert(
            !rectsOverlap(report.rects[a], report.rects[b]),
            `${label}: ${a} overlaps ${b}: ${JSON.stringify([report.rects[a], report.rects[b]])}`,
          )
        }
      }
      return report
    }

    // 1. Desktop Map view
    await page.setViewportSize({ width: 1440, height: 900 })
    await setupFixture(page, { explore: false, role: 'human', sabotage: null })
    await inspectGeometry('desktop map')
    await saveShot(page, 'hud-desktop-map')

    // 2. Desktop Room Exploring + Reactor active
    await setupFixture(page, { explore: true, expanded: true, role: 'human', sabotage: reactorSab })
    await inspectGeometry('desktop room reactor')
    await saveShot(page, 'hud-desktop-room')

    // 3. Desktop Ghost + Reactor simultaneous banners
    await setupFixture(page, { explore: false, role: 'human', alive: false, sabotage: reactorSab })
    await inspectGeometry('desktop ghost+reactor')
    await saveShot(page, 'hud-desktop-ghost-reactor')

    // 4. Mobile 390x844 Room Exploring + Reactor + expanded=on (historically overlapped!)
    await page.setViewportSize({ width: 390, height: 844 })
    await setupFixture(page, { explore: true, expanded: true, role: 'human', sabotage: reactorSab })
    await inspectGeometry('mobile 390 room reactor expanded')
    await saveShot(page, 'hud-mobile-reactor')

    // 5. Mobile 390x844 Station Map + Reactor active
    await setupFixture(page, { explore: false, role: 'human', sabotage: reactorSab })
    await inspectGeometry('mobile 390 map reactor')
    await saveShot(page, 'hud-mobile-map-reactor')

    // 6. Narrow 320x568 with data-large="on", Room Exploring + Reactor + Stick + Kill/Clean
    await page.setViewportSize({ width: 320, height: 568 })
    await setupFixture(page, { explore: true, expanded: false, role: 'parasite', variant: 'janitor', sabotage: reactorSab })
    await page.evaluate(() => {
      document.documentElement.dataset.large = 'on'
      const sc = document.getElementById('screen-game')
      sc.dataset.showPad = 'on'
      const kill = document.getElementById('btn-kill')
      kill.classList.remove('hidden')
      kill.disabled = false
      const report = document.getElementById('btn-report')
      report.classList.remove('hidden')
      report.disabled = false
      const use = document.querySelector('#flight-controls .field-use')
      use.hidden = false
      use.textContent = 'E · Use console'
    })
    await page.waitForTimeout(150)
    await inspectGeometry('narrow 320 large room reactor stick+actions')
    await saveShot(page, 'hud-narrow-large')
    // Also test left-hand stick flip.
    await page.evaluate(() => { document.getElementById('screen-game').dataset.leftHand = 'on' })
    await page.waitForTimeout(80)
    await inspectGeometry('narrow 320 left-hand stick')
    await page.evaluate(() => {
      document.documentElement.dataset.large = ''
      document.getElementById('screen-game').dataset.leftHand = 'off'
      document.getElementById('screen-game').dataset.showPad = 'off'
    })

    // 7. Short landscape 844x390 Room Exploring + Reactor + actions
    await page.setViewportSize({ width: 844, height: 390 })
    await setupFixture(page, { explore: true, expanded: false, role: 'parasite', variant: 'janitor', sabotage: reactorSab })
    await page.evaluate(() => {
      document.getElementById('screen-game').dataset.showPad = 'on'
      const kill = document.getElementById('btn-kill')
      kill.classList.remove('hidden'); kill.disabled = false
      const rep = document.getElementById('btn-report')
      rep.classList.remove('hidden'); rep.disabled = false
      const clean = document.getElementById('btn-clean')
      clean.classList.remove('hidden'); clean.disabled = false
    })
    await page.waitForTimeout(120)
    await inspectGeometry('landscape 844x390 reactor')
    await saveShot(page, 'hud-landscape-short')

    // 8. Very short landscape 640x360 + all 4 sabotage types text check
    await page.setViewportSize({ width: 640, height: 360 })
    for (const [type, name] of [
      ['lights', 'Lights Out'],
      ['reactor', 'Reactor Meltdown'],
      ['doors', 'Lock Doors'],
      ['comms', 'Communications Failure'],
    ]) {
      await setupFixture(page, { explore: true, expanded: false, role: 'human', sabotage: { type, name, duration: 20000 } })
      const rep = await inspectGeometry(`640x360 ${type}`)
      assert.equal(rep.bannerKind, type)
    }

    assert.deepEqual(errors, [])
    console.log('PASS responsive banners (desktop, 390x844, 320x568 large, 844x390, 640x360), ghost+reactor stack, and touch stick clearance')
  } finally {
    await context.close()
  }
}

;(async () => {
  const browser = await chromium.launch()
  try {
    await testHotkeysAndDeduplication(browser)
    await testFocusReturnAndStability(browser)
    await testResponsiveBannersAndSheets(browser)
  } finally {
    await browser.close()
  }
})().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
