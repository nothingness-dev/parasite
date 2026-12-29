// Isolated browser verification for loading lifecycle, retry recovery,
// monotonic role-reveal clock synchronization, role privacy, and all 7 roles.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const url = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000'
const sheetDir = process.env.SHEET_DIR || ''
const roles = ['human', 'medic', 'engineer', 'detective', 'parasite', 'alpha', 'janitor']
const infectedRoles = new Set(['parasite', 'alpha', 'janitor'])

if (sheetDir) fs.mkdirSync(sheetDir, { recursive: true })

async function saveShot(page, name) {
  if (!sheetDir) return
  await page.screenshot({ path: path.join(sheetDir, name + '.png') })
}

async function testConnectionFailureAndRetry(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  const pageErrors = []
  page.on('pageerror', (e) => pageErrors.push(e.message))

  let blockSocket = true
  await page.route('**/socket.io/**', async (route) => {
    const reqUrl = route.request().url()
    if (reqUrl.includes('socket.io.js') || !blockSocket) {
      await route.continue()
    } else {
      await route.abort('connectionrefused')
    }
  })
  await page.routeWebSocket('**/socket.io/**', (ws) => {
    if (blockSocket) ws.close({ code: 1006, reason: 'Blocked for test' })
    else ws.connectToServer()
  })

  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(
    () => {
      const overlay = document.getElementById('reconnecting-overlay')
      const retry = overlay?.querySelector('.airlock-recovery')
      return overlay && !overlay.hidden && overlay.dataset.failed === 'true' && retry && !retry.hidden
    },
    undefined,
    { timeout: 15000 },
  )

  const checkOverlay = async (viewport) => {
    await page.setViewportSize(viewport)
    await page.waitForTimeout(100)
    const info = await page.evaluate(() => {
      const overlay = document.getElementById('reconnecting-overlay')
      const svg = overlay.querySelector('.isolation-bay')
      const title = document.getElementById('airlock-title')
      const detail = document.getElementById('airlock-detail')
      const retry = overlay.querySelector('.airlock-recovery')
      const secondary = overlay.querySelector('.airlock-secondary')
      const sr = svg.getBoundingClientRect()
      const rr = retry.getBoundingClientRect()
      const sc = secondary.getBoundingClientRect()
      return {
        failed: overlay.dataset.failed,
        stage: overlay.dataset.stage,
        title: title.textContent,
        detail: detail.textContent,
        inert: document.getElementById('application').inert,
        svgPar: svg.getAttribute('preserveAspectRatio'),
        svgCr: svg.getAttribute('shape-rendering'),
        svgRatioOk: Math.abs(sr.width / sr.height - 1280 / 420) < 0.02,
        retryVisible: !retry.hidden && rr.width >= 44 && rr.height >= 44,
        retryText: retry.textContent,
        secondaryVisible: !secondary.hidden && sc.width >= 44 && sc.height >= 44,
        secondaryText: secondary.textContent,
        retryInView: rr.left >= 0 && rr.right <= innerWidth && rr.bottom <= innerHeight,
        secondaryInView: sc.left >= 0 && sc.right <= innerWidth && sc.bottom <= innerHeight,
        copyRadius: getComputedStyle(overlay.querySelector('.airlock-copy')).borderRadius,
        statusRadius: getComputedStyle(overlay.querySelector('.airlock-status')).borderRadius,
      }
    })
    assert.equal(info.failed, 'true')
    assert.match(info.title, /Connection failed/i)
    assert.match(info.detail, /Could not reach|could not be established|stopped/i)
    assert.equal(info.inert, true)
    assert.equal(info.svgPar, 'xMidYMid meet')
    assert.equal(info.svgCr, 'crispEdges')
    assert.equal(info.svgRatioOk, true, `SVG ratio drifted at ${viewport.width}x${viewport.height}`)
    assert.equal(info.retryVisible, true)
    assert.match(info.retryText, /Retry/i)
    assert.equal(info.secondaryVisible, true)
    assert.equal(info.retryInView, true, `Retry clipped at ${viewport.width}x${viewport.height}`)
    assert.equal(info.secondaryInView, true, `Secondary clipped at ${viewport.width}x${viewport.height}`)
    assert.equal(info.copyRadius, '0px')
    assert.equal(info.statusRadius, '0px')
  }

  await checkOverlay({ width: 1440, height: 900 })
  await saveShot(page, 'loading-retry-desktop')
  await checkOverlay({ width: 390, height: 844 })
  await saveShot(page, 'loading-retry-mobile')

  // Unblock socket and verify Retry button recovers cleanly.
  blockSocket = false
  await page.locator('.airlock-recovery').click()
  await page.waitForFunction(
    () => socket.connected && !GameLoading.visible && !document.getElementById('application').inert,
    undefined,
    { timeout: 15000 },
  )
  assert.deepEqual(pageErrors, [])
  await context.close()
  console.log('PASS connection failure stage, Retry + Secondary actions, aspect lock and recovery')
}

async function testSkewedClocksAndPrivacy(browser) {
  const skews = [-5 * 60 * 1000, 5 * 60 * 1000, 0, 0]
  const contexts = await Promise.all(
    skews.map(() => browser.newContext({ viewport: { width: 1024, height: 768 } })),
  )
  const pages = await Promise.all(contexts.map((c) => c.newPage()))
  const errors = []

  try {
    await Promise.all(
      pages.map(async (p, idx) => {
        p.setDefaultTimeout(15000)
        p.on('pageerror', (e) => errors.push(`p${idx}: ${e.message}`))
        p.on('console', (m) => {
          if (m.type() === 'error') errors.push(`p${idx}: ${m.text()}`)
        })
        const skewMs = skews[idx]
        if (skewMs !== 0) {
          await p.addInitScript((offset) => {
            const realNow = Date.now.bind(Date)
            window.__clockOffset = offset
            Date.now = () => realNow() + window.__clockOffset
          }, skewMs)
        } else {
          await p.addInitScript(() => {
            const realNow = Date.now.bind(Date)
            window.__clockOffset = 0
            Date.now = () => realNow() + window.__clockOffset
          })
        }
        await p.goto(url)
        await p.waitForFunction(() => socket.connected && window.RoleBriefing && !GameLoading.visible)
        await p.evaluate(() => {
          window.__audit = {
            phaseChanged: [],
            roleAssigned: [],
            reconnectSuccess: [],
            rosters: [],
          }
          socket.on('phase_changed', (d) => window.__audit.phaseChanged.push(d))
          socket.on('role_assigned', (d) => window.__audit.roleAssigned.push(d))
          socket.on('reconnect_success', (d) => window.__audit.reconnectSuccess.push(d))
          socket.on('player_list', (d) => window.__audit.rosters.push(d))
          socket.on('room_joined', (d) => window.__audit.rosters.push(d.players))
          socket.on('room_created', (d) => window.__audit.rosters.push(d.players))
        })
      }),
    )

    const [host, plusFive, jumper, recon] = pages
    const roomId = await host.evaluate(
      () =>
        new Promise((resolve) => {
          socket.once('room_created', (d) => resolve(d.roomId))
          socket.emit('create_room', {
            playerName: 'ClockHost',
            settings: { maxPlayers: 8, parasiteCount: 1, enableRoleVariants: true },
          })
        }),
    )
    await Promise.all(
      pages.slice(1).map((p, i) =>
        p.evaluate(
          ({ i, roomId }) =>
            new Promise((resolve) => {
              socket.once('room_joined', () => resolve())
              socket.emit('join_room', { playerName: `Crew${i + 1}`, roomId })
            }),
          { i, roomId },
        ),
      ),
    )

    await host.evaluate((roomId) => socket.emit('start_game', { roomId }), roomId)
    await Promise.all(pages.map((p) => p.waitForSelector('#screen-role.active .vb-pilot svg')))

    // Jump client 2's device clock +10 minutes mid-reveal!
    await jumper.evaluate(() => {
      window.__clockOffset = 10 * 60 * 1000
    })

    // Read countdown seconds simultaneously across skewed clients.
    const readSec = async (p) =>
      p.evaluate(() => {
        const text = document.querySelector('.vb-time')?.textContent || ''
        const m = text.match(/(\d+)s/)
        return { text, sec: m ? Number(m[1]) : null }
      })

    await host.waitForTimeout(300)
    const [tHost, tPlus, tJump] = await Promise.all([readSec(host), readSec(plusFive), readSec(jumper)])
    assert(tHost.sec !== null && tHost.sec >= 2, `host (-5m) timer bad: ${JSON.stringify(tHost)}`)
    assert(tPlus.sec !== null && tPlus.sec >= 2, `plus (+5m) timer bad: ${JSON.stringify(tPlus)}`)
    assert(tJump.sec !== null && tJump.sec >= 2, `jumper (+10m mid-reveal) timer bad: ${JSON.stringify(tJump)}`)
    assert(Math.abs(tHost.sec - tPlus.sec) <= 1, `skewed timers diverged: ${tHost.sec} vs ${tPlus.sec}`)
    assert(Math.abs(tHost.sec - tJump.sec) <= 1, `jumped timer diverged: ${tHost.sec} vs ${tJump.sec}`)

    // Reconnect client 3 mid-reveal and check sealed + synced countdown.
    await recon.evaluate(() => socket.disconnect())
    await recon.waitForFunction(() => !document.querySelector('.vb-pilot svg'))
    await recon.evaluate(() => {
      window.__clockOffset = -5 * 60 * 1000
      socket.connect()
    })
    await recon.waitForFunction(
      () => socket.connected && G.phase === 'role_reveal' && !GameLoading.visible,
    )
    const [tHostAfter, tRecon] = await Promise.all([readSec(host), readSec(recon)])
    assert.equal(await recon.locator('.vb-pilot svg').count(), 0, 'reconnected briefing must stay sealed')
    assert.equal(await recon.locator('.vb-privacy').textContent(), 'Show role')
    if (tHostAfter.sec !== null && tHostAfter.sec >= 1) {
      assert(tRecon.sec !== null && Math.abs(tHostAfter.sec - tRecon.sec) <= 1, `reconnect timer diverged: ${tHostAfter.sec} vs ${tRecon.sec}`)
    }

    // Wait for gameplay to verify all clients transition together cleanly.
    await Promise.all(pages.map((p) => p.waitForSelector('#screen-game.active:not([inert])')))

    // Audit raw Socket.IO payloads for clock metadata and zero privacy leaks.
    const audits = await Promise.all(pages.map((p) => p.evaluate(() => window.__audit)))
    for (const [idx, audit] of audits.entries()) {
      const revealPhase = audit.phaseChanged.find((e) => e.phase === 'role_reveal')
      assert(revealPhase, `p${idx} missing phase_changed role_reveal`)
      assert(Number.isFinite(revealPhase.serverNow), `p${idx} phase_changed missing serverNow`)
      assert(Number.isFinite(revealPhase.remainingMs), `p${idx} phase_changed missing remainingMs`)
      for (const secretKey of ['role', 'variant', 'tasks', 'parasiteIds', 'parasiteTeam']) {
        assert(!(secretKey in revealPhase), `p${idx} phase_changed leaked ${secretKey}`)
      }
      assert.equal(audit.roleAssigned.length, 1, `p${idx} should receive exactly one role_assigned`)
      const assigned = audit.roleAssigned[0]
      assert(Number.isFinite(assigned.serverNow), `p${idx} role_assigned missing serverNow`)
      assert(Number.isFinite(assigned.revealRemainingMs), `p${idx} role_assigned missing revealRemainingMs`)
      if (assigned.role !== 'parasite') {
        assert.deepEqual(assigned.parasiteIds, [], `p${idx} human leaked parasiteIds`)
        assert.deepEqual(assigned.parasiteTeam, [], `p${idx} human leaked parasiteTeam`)
      }
      for (const roster of audit.rosters.filter(Array.isArray)) {
        for (const member of roster) {
          for (const secretKey of ['role', 'variant', 'tasks', 'parasiteIds', 'parasiteTeam']) {
            assert(!(secretKey in member), `p${idx} roster leaked ${secretKey}`)
          }
        }
      }
    }
    const reconPayload = audits[3].reconnectSuccess[0]
    assert(reconPayload && Number.isFinite(reconPayload.serverNow) && Number.isFinite(reconPayload.revealRemainingMs))
    if (reconPayload.role !== 'parasite') {
      assert.deepEqual(reconPayload.parasiteIds, [])
      assert.deepEqual(reconPayload.parasiteTeam, [])
    }

    assert.deepEqual(errors, [])
    console.log('PASS skewed clocks (-5m / +5m / +10m jump), mid-reveal reconnect sync, and raw Socket.IO privacy audit')
  } finally {
    await Promise.all(contexts.map((c) => c.close()))
  }
}

async function testAllSevenRolesAndSheets(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })

  try {
    await page.goto(url)
    await page.waitForFunction(() => window.RoleBriefing && socket.connected && !GameLoading.visible)

    // Verify #screen-how Field Guide synced with all 7 roles.
    const guideCheck = await page.evaluate((roles) => {
      const guide = document.querySelector('#screen-how .vb-guide')
      if (!guide) return { ok: false, reason: 'missing guide' }
      const text = guide.textContent.toLowerCase()
      const missing = roles.filter((r) => !text.includes(r))
      const icons = guide.querySelectorAll('.vb-mark svg')
      const badSvg = [...icons].filter(
        (s) => s.getAttribute('shape-rendering') !== 'crispEdges' || s.getAttribute('preserveAspectRatio') !== 'xMidYMid meet',
      ).length
      return { ok: missing.length === 0 && icons.length === 7 && badSvg === 0, missing, count: icons.length, badSvg }
    }, roles)
    assert(guideCheck.ok, `field guide check failed: ${JSON.stringify(guideCheck)}`)

    const poseRole = async (key, locked = false, preservePrivacy = false) => {
      await page.evaluate(
        ({ key, locked, preservePrivacy }) => {
          const isInfected = ['parasite', 'alpha', 'janitor'].includes(key)
          const data = {
            role: isInfected ? 'parasite' : 'human',
            variant: ['human', 'parasite'].includes(key) ? null : key,
            parasiteIds: ['self', 'ally1'],
            parasiteTeam: ['SELF', 'Vega 09'],
          }
          if (!preservePrivacy) document.documentElement.dataset.privacy = ''
          RoleBriefing.prepare()
          RoleBriefing.show(data, 'self', 5000, 7000, locked, true)
          if (!document.querySelector('#screen-role.active')) showScreen('screen-role')
          const root = document.getElementById('screen-role')
          for (const anim of root.getAnimations({ subtree: true })) {
            anim.pause()
            anim.currentTime = 1600
          }
        },
        { key, locked, preservePrivacy },
      )
      await page.waitForFunction(() => {
        const active = [...document.querySelectorAll('.screen.active')]
        return active.length === 1 && active[0].id === 'screen-role'
      })
    }

    const portraitSvgs = new Set()
    const badgeSvgs = new Set()
    const cards = []

    for (const key of roles) {
      await page.setViewportSize({ width: 1440, height: 900 })
      await poseRole(key)
      const data = await page.evaluate((key) => {
        const root = document.getElementById('screen-role')
        const pilotSvg = root.querySelector('.vb-pilot svg')
        const sealSvg = root.querySelector('.vb-seal svg')
        const facts = [...root.querySelectorAll('.vb-fact')].map((row) => ({
          label: row.querySelector('dt')?.textContent?.trim(),
          value: row.querySelector('dd')?.textContent?.trim(),
          rect: row.getBoundingClientRect().toJSON(),
        }))
        const box = root.querySelector('.vb-data')
        const pRect = pilotSvg.getBoundingClientRect()
        const sRect = sealSvg.getBoundingClientRect()
        return {
          title: root.querySelector('.vb-data h2')?.textContent?.trim(),
          portrait: pilotSvg.outerHTML,
          badge: sealSvg.outerHTML,
          pilotPar: pilotSvg.getAttribute('preserveAspectRatio'),
          pilotCr: pilotSvg.getAttribute('shape-rendering'),
          sealPar: sealSvg.getAttribute('preserveAspectRatio'),
          sealCr: sealSvg.getAttribute('shape-rendering'),
          pilotAspectOk: Math.abs(pRect.width * 5 - pRect.height * 6) <= 1.5,
          sealAspectOk: Math.abs(sRect.width - sRect.height) <= 1.5,
          overflowX: box.scrollWidth > box.clientWidth + 1,
          overflowY: box.scrollHeight > box.clientHeight + 1,
          facts,
          style: root.style.cssText,
          hasTeam: !!root.querySelector('.vb-team'),
        }
      }, key)

      assert.equal(data.title, key)
      assert.equal(data.pilotPar, 'xMidYMid meet')
      assert.equal(data.pilotCr, 'crispEdges')
      assert.equal(data.sealPar, 'xMidYMid meet')
      assert.equal(data.sealCr, 'crispEdges')
      assert.equal(data.pilotAspectOk, true, `${key} portrait aspect distorted`)
      assert.equal(data.sealAspectOk, true, `${key} seal aspect distorted`)
      assert.equal(data.overflowX, false, `${key} desktop horizontal overflow`)
      assert.equal(data.overflowY, false, `${key} desktop vertical overflow`)
      assert.deepEqual(data.facts.map((f) => f.label), ['Goal', 'Ability', 'Limit', 'Counterplay'])
      assert(data.facts.every((f) => f.value && f.value.length >= 10), `${key} missing fact text`)
      assert.equal(data.hasTeam, infectedRoles.has(key))

      portraitSvgs.add(data.portrait)
      badgeSvgs.add(data.badge)
      cards.push({ key, ...data })

      if (key === 'engineer') await saveShot(page, 'role-desktop')
    }

    assert.equal(portraitSvgs.size, 7, 'all 7 roles must have distinct portraits')
    assert.equal(badgeSvgs.size, 7, 'all 7 roles must have distinct badges')

    // Mobile 390x844 screenshot and check.
    await page.setViewportSize({ width: 390, height: 844 })
    await poseRole('detective')
    const mobileOk = await page.evaluate(() => {
      const box = document.querySelector('#screen-role .vb-data')
      const btn = document.querySelector('#screen-role .vb-privacy').getBoundingClientRect()
      return {
        ox: box.scrollWidth <= box.clientWidth + 1,
        oy: box.scrollHeight <= box.clientHeight + 1,
        btnOk: btn.width >= 44 && btn.height >= 44 && btn.right <= innerWidth && btn.bottom <= innerHeight,
      }
    })
    assert.deepEqual(mobileOk, { ox: true, oy: true, btnOk: true })
    await saveShot(page, 'role-mobile')

    // Narrow 320x568 with data-large="on".
    await page.setViewportSize({ width: 320, height: 568 })
    await page.evaluate(() => { document.documentElement.dataset.large = 'on' })
    await poseRole('janitor')
    const narrowOk = await page.evaluate(() => {
      const box = document.querySelector('#screen-role .vb-data')
      const btn = document.querySelector('#screen-role .vb-privacy').getBoundingClientRect()
      const time = document.querySelector('#screen-role .vb-time').getBoundingClientRect()
      return {
        ox: box.scrollWidth <= box.clientWidth + 1,
        oy: box.scrollHeight <= box.clientHeight + 1,
        btnOk: btn.width >= 44 && btn.height >= 44 && btn.right <= innerWidth && btn.bottom <= innerHeight,
        noOverlap: time.right <= btn.left + 1,
      }
    })
    assert.deepEqual(narrowOk, { ox: true, oy: true, btnOk: true, noOverlap: true })
    await saveShot(page, 'role-narrow-large')
    await page.evaluate(() => { document.documentElement.dataset.large = '' })

    // Sealed state + data-privacy="sealed" check.
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.evaluate(() => { document.documentElement.dataset.privacy = 'sealed' })
    await poseRole('alpha', false, true)
    const sealed = await page.evaluate(() => {
      const root = document.getElementById('screen-role')
      return {
        html: root.innerHTML,
        pilot: root.querySelectorAll('.vb-pilot svg').length,
        seal: root.querySelectorAll('.vb-seal svg').length,
        facts: root.querySelectorAll('.vb-facts').length,
        style: root.style.cssText,
      }
    })
    assert.equal(sealed.pilot, 0)
    assert.equal(sealed.seal, 0)
    assert.equal(sealed.facts, 0)
    assert.doesNotMatch(sealed.html, /Vega 09|alpha|Infected|Half attack/i)
    assert.doesNotMatch(sealed.style, /--beam|--tint|--core/)
    await saveShot(page, 'role-sealed')
    await page.evaluate(() => { document.documentElement.dataset.privacy = '' })

    // Composite 7-role contact sheet.
    if (sheetDir) {
      await page.setViewportSize({ width: 1680, height: 1020 })
      await page.evaluate((cards) => {
        const grid = document.createElement('div')
        grid.id = 'roles-grid-sheet'
        grid.style.cssText =
          'position:fixed;inset:0;z-index:99999;background:#071121;padding:16px;display:grid;grid-template-columns:repeat(4,1fr);grid-auto-rows:1fr;gap:14px;font-family:Inter,system-ui,sans-serif;color:#eef6ff;overflow:hidden'
        grid.innerHTML = cards
          .map(
            (c) => `
          <div style="${c.style};border:2px solid var(--beam);background:#0c192d;padding:12px;display:flex;flex-direction:column;gap:8px;min-width:0">
            <div style="display:flex;align-items:center;gap:10px">
              <div style="width:42px;height:42px;flex-shrink:0">${c.badge}</div>
              <div style="text-transform:uppercase;font-weight:900;font-size:20px;color:#fff">${c.key}</div>
            </div>
            <div style="width:100%;flex:1;min-height:0;background:#081223;border:1px solid #2b425c;display:grid;place-items:center;padding:8px;box-sizing:border-box">${c.portrait}</div>
            <dl style="margin:0;display:grid;gap:4px;font-size:12px;line-height:1.3">
              ${c.facts.map((f) => `<div style="display:grid;grid-template-columns:54px 1fr;gap:6px"><dt style="color:var(--beam);font-weight:700;text-transform:uppercase">${f.label}</dt><dd style="margin:0">${f.value}</dd></div>`).join('')}
            </dl>
          </div>`,
          )
          .join('')
        grid.querySelectorAll('svg').forEach((s) => {
          s.style.display = 'block'
          s.style.width = '100%'
          s.style.height = '100%'
        })
        document.body.append(grid)
      }, cards)
      await saveShot(page, 'roles-grid')
      await page.evaluate(() => document.getElementById('roles-grid-sheet')?.remove())
    }

    assert.deepEqual(errors, [])
    console.log('PASS all 7 roles unique SVGs, Goal/Ability/Limit, Field Guide sync, sealed state, responsive checks')
  } finally {
    await context.close()
  }
}

;(async () => {
  const browser = await chromium.launch()
  try {
    await testConnectionFailureAndRetry(browser)
    await testSkewedClocksAndPrivacy(browser)
    await testAllSevenRolesAndSheets(browser)
  } finally {
    await browser.close()
  }
})().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
