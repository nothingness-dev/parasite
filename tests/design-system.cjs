const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { chromium } = require('playwright')

const url = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000'
const sheetDir = process.env.SHEET_DIR || null
const LONG_NAME = 'WWWWWWWWWWWWWWWWWWWW'

async function seedMockCrew(page) {
  await page.evaluate((longName) => {
    const players = Array.from({ length: 6 }, (_, i) => ({
      id: 'p' + i,
      name: i % 2 === 0 ? longName : 'Crew' + String(i).padStart(2, '0') + '_' + longName.slice(0, 12),
      isAlive: true,
      ready: i % 3 === 0,
      crewSeat: i,
      look: ['5432', '2345', '4513', '0123', '3210', '1045'][i],
      currentRoom: ['Lab', 'Reactor', 'Security', 'Storage', 'MedBay', 'Communications'][i],
    }))
    Object.assign(G, {
      roomId: 'UI15XX',
      playerId: 'p0',
      playerName: longName,
      hostId: 'p0',
      isHost: true,
      role: 'human',
      isAlive: false,
      phase: 'gameplay',
      currentRoom: 'Lab',
      players,
      tasks: [
        { id: 't1', name: 'Recalibrate Primary Coolant Manifold Valve', room: 'Reactor' },
        { id: 't2', name: 'Cross-Check Biosafety Specimen Container Logs', room: 'Lab' },
      ],
      completedTasks: [],
      visibleBodies: [
        { bodyId: 'b1', playerId: 'p2', playerName: longName, room: 'Reactor', position: { x: 560, y: 340 }, reported: false },
      ],
      roomPlayers: {
        Lab: [{ id: 'p1', name: players[1].name, isAlive: true, interior: { to: { x: 420, y: 310 } } }],
        Reactor: [{ id: 'p3', name: players[3].name, isAlive: true, interior: { to: { x: 700, y: 350 } } }],
      },
      map: {
        id: 'station_core',
        name: 'Station Core',
        adjacency: { Lab: ['Reactor'], Reactor: ['Lab', 'Security'], Security: ['Reactor'], Storage: ['Lab'], MedBay: ['Lab'], Communications: ['Security'] },
        vents: [],
      },
      activeSabotage: { type: 'reactor', name: 'Reactor Meltdown', endsAt: Date.now() + 45000 },
      votingPlayers: players,
      clueEvents: [
        { type: 'evidence', text: longName + ' discovered near Reactor coolant console at 04:12', room: 'Reactor', t: 252 },
      ],
      settings: { mapId: 'station_core', maxPlayers: 10, taskCount: 6, killCooldown: 45000, enableRoleVariants: true },
    })
    document.documentElement.dataset.large = 'on'
    document.documentElement.dataset.moving = 'off'
  }, LONG_NAME)
}

async function checkPaddingAndRadius(page, selectors, label) {
  const report = await page.evaluate((sels) => {
    const issues = []
    for (const sel of sels) {
      for (const el of document.querySelectorAll(sel)) {
        const style = getComputedStyle(el)
        if (style.display === 'none' || style.visibility === 'hidden') continue
        const r = el.getBoundingClientRect()
        if (r.width === 0 || r.height === 0) continue
        if (style.borderRadius !== '0px') {
          issues.push(`${sel}: non-zero borderRadius=${style.borderRadius}`)
        }
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
        let node
        while ((node = walker.nextNode())) {
          if (!node.textContent || !node.textContent.trim()) continue
          const parent = node.parentElement
          if (!parent) continue
          const ps = getComputedStyle(parent)
          if (ps.display === 'none' || ps.visibility === 'hidden' || ps.clipPath === 'inset(100%)' || ps.clipPath === 'inset(50%)') continue
          const range = document.createRange()
          range.selectNodeContents(node)
          const tr = range.getBoundingClientRect()
          if (tr.width === 0 || tr.height === 0) continue
          if (tr.left < r.left + 1 || tr.right > r.right - 1) {
            issues.push(`${sel}: text horizontal clip/flush ("${node.textContent.trim().slice(0, 18)}") text=[${Math.round(tr.left)}..${Math.round(tr.right)}] box=[${Math.round(r.left)}..${Math.round(r.right)}]`)
          }
          if (tr.top < r.top - 1 || tr.bottom > r.bottom + 1) {
            issues.push(`${sel}: text vertical clip/flush ("${node.textContent.trim().slice(0, 18)}") text=[${Math.round(tr.top)}..${Math.round(tr.bottom)}] box=[${Math.round(r.top)}..${Math.round(r.bottom)}]`)
          }
        }
      }
    }
    return issues
  }, selectors)
  assert.deepEqual(report, [], `${label}: ${report.join('; ')}`)
}

async function checkFocusStandard(page, selectors, label) {
  const issues = await page.evaluate((sels) => {
    const out = []
    for (const sel of sels) {
      const el = document.querySelector(sel)
      if (!el) continue
      const st = getComputedStyle(el)
      if (st.display === 'none' || st.visibility === 'hidden') continue
      el.focus({ preventScroll: true })
      const fs = getComputedStyle(el)
      const ow = parseFloat(fs.outlineWidth) || 0
      const focusVisible = el.matches(':focus-visible')
      if (focusVisible && (ow < 2 || fs.outlineStyle === 'none')) {
        out.push(`${sel}: weak/missing outline (${fs.outlineWidth} ${fs.outlineStyle})`)
      }
      if (focusVisible && fs.clipPath && fs.clipPath !== 'none') {
        out.push(`${sel}: focus-visible still clipped by clip-path=${fs.clipPath}`)
      }
    }
    return out
  }, selectors)
  assert.deepEqual(issues, [], `${label}: ${issues.join('; ')}`)
}

async function run() {
  if (sheetDir) fs.mkdirSync(sheetDir, { recursive: true })
  const browser = await chromium.launch()
  const errors = []
  try {
    for (const vp of [
      { width: 1440, height: 900, name: 'desktop' },
      { width: 390, height: 844, name: 'mobile' },
      { width: 320, height: 568, name: 'narrow' },
    ]) {
      const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height }, reducedMotion: 'reduce' })
      page.on('pageerror', (e) => errors.push(`[${vp.name}] ${e.message}`))
      page.on('console', (m) => { if (m.type() === 'error') errors.push(`[${vp.name} console] ${m.text()}`) })
      await page.goto(url, { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(() => typeof socket !== 'undefined' && socket.connected && typeof loading !== 'undefined' && !loading.visible && window.Incident)
      await page.evaluate(() => document.fonts.ready)

      // Confirm zero dead .organic-panel-shape SVGs remain in DOM.
      const organicCount = await page.locator('.organic-panel-shape').count()
      assert.equal(organicCount, 0, 'dead .organic-panel-shape SVGs should be removed')

      await seedMockCrew(page)

      // 1. Lobby screen with 20-char names + Large Text
      await page.evaluate(() => {
        G.phase = 'lobby'
        G.isAlive = true
        showScreen('screen-lobby')
        renderLobby()
        updateLobbyControls()
      })
      const lobbyOverflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)
      assert.equal(lobbyOverflow, false, `lobby horizontal overflow at ${vp.name}`)
      await checkPaddingAndRadius(page, ['.player-card', '.lobby-settings > *'], `lobby ${vp.name}`)
      if (sheetDir && (vp.name === 'desktop' || vp.name === 'narrow')) {
        await page.screenshot({ path: path.join(sheetDir, `lobby-large-${vp.name}.png`), fullPage: true })
      }

      // 2. Gameplay with ghost banner + sabotage banner + chat + evidence
      await page.evaluate(() => {
        G.phase = 'gameplay'
        G.isAlive = false
        showScreen('screen-game')
        renderStationMap()
        updateHUD()
        updateTaskPanel()
        updateSabotageBanner()
        initDeadOverlay()
        renderClueFeed()
        window.Incident?.observe(G.roomPlayers)
      })
      const gameOverflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)
      assert.equal(gameOverflow, false, `gameplay horizontal overflow at ${vp.name}`)
      await checkPaddingAndRadius(page, ['#ghost-banner', '#sabotage-banner'], `gameplay banners ${vp.name}`)
      await checkFocusStandard(page, ['#ghost-banner button', '#ghost-banner select', '#btn-evidence'], `gameplay focus ${vp.name}`)
      if (sheetDir && (vp.name === 'desktop' || vp.name === 'mobile')) {
        await page.screenshot({ path: path.join(sheetDir, `gameplay-banners-${vp.name}.png`) })
      }

      // Check Meeting chat focus & padding
      await page.evaluate(() => {
        G.phase = 'meeting'
        G.isAlive = true
        showScreen('screen-meeting')
        renderMeetingPreview()
      })
      const meetingOverflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)
      assert.equal(meetingOverflow, false, `meeting horizontal overflow at ${vp.name}`)
      await checkPaddingAndRadius(page, ['#meeting-chat-input', '.meeting-chat-wrap .chat-input-row > button'], `meeting chat ${vp.name}`)
      await checkFocusStandard(page, ['#meeting-chat-input', '.meeting-chat-wrap .chat-input-row > button'], `meeting focus ${vp.name}`)

      // 3. Voting screen with 20-char names + Large Text + selected card focus
      await page.evaluate(() => {
        G.phase = 'voting'
        G.isAlive = true
        G.hasVoted = false
        G.votedFor = null
        showScreen('screen-voting')
        renderVoteGrid(G.votingPlayers)
        const first = document.querySelector('.vote-card')
        if (first) {
          first.classList.add('voted')
          first.setAttribute('aria-pressed', 'true')
        }
      })
      const voteOverflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)
      assert.equal(voteOverflow, false, `voting horizontal overflow at ${vp.name}`)
      await checkPaddingAndRadius(page, ['.vote-card', '#btn-skip-vote'], `voting ${vp.name}`)
      await page.locator('.vote-card').first().focus()
      await checkFocusStandard(page, ['.vote-card', '#btn-skip-vote'], `voting focus ${vp.name}`)
      if (sheetDir && (vp.name === 'desktop' || vp.name === 'mobile')) {
        await page.screenshot({ path: path.join(sheetDir, `voting-large-${vp.name}.png`), fullPage: true })
      }

      // Check keyboard Tab triggers visible unclipped outline via keyboard navigation
      await page.keyboard.press('Tab')
      const tabFocus = await page.evaluate(() => {
        const el = document.activeElement
        if (!el || el === document.body) return { ok: true }
        const cs = getComputedStyle(el)
        return {
          ok: parseFloat(cs.outlineWidth) >= 2 && cs.outlineStyle !== 'none' && cs.clipPath === 'none',
          tag: el.tagName,
          cls: el.className,
          ow: cs.outlineWidth,
          clip: cs.clipPath,
        }
      })
      assert.equal(tabFocus.ok, true, `keyboard Tab focus broken at ${vp.name}: ${JSON.stringify(tabFocus)}`)

      // Check icon preservation across buttons/banners
      const badIcons = await page.evaluate(() => {
        const bad = []
        for (const svg of document.querySelectorAll('button svg, .ghost-chip svg, .sabotage-icon svg, .lobby-setting-icon svg')) {
          const st = getComputedStyle(svg)
          if (st.display === 'none' || st.visibility === 'hidden') continue
          const r = svg.getBoundingClientRect()
          if (r.width === 0 || r.height === 0) continue
          const vb = svg.viewBox?.baseVal
          if (!vb || !vb.width || !vb.height) continue
          const ratioA = vb.width / vb.height
          const ratioB = r.width / r.height
          const par = (svg.getAttribute('preserveAspectRatio') || 'xMidYMid meet').trim()
          if (Math.abs(ratioA - ratioB) / ratioA > 0.12 && !par.includes('meet')) {
            bad.push(`${svg.closest('button,div,span')?.className}: aspect ${ratioA.toFixed(2)} vs ${ratioB.toFixed(2)} (${par})`)
          }
        }
        return bad
      })
      assert.deepEqual(badIcons, [], `stretched icons at ${vp.name}: ${badIcons.join('; ')}`)

      // Test all 3 themes + high contrast mode render zero overflow & crisp tokens
      for (const theme of ['abyss', 'spore', 'cinder']) {
        await page.evaluate((t) => {
          document.documentElement.dataset.theme = t
          document.documentElement.dataset.contrast = t === 'cinder' ? 'on' : 'off'
        }, theme)
        const ov = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)
        assert.equal(ov, false, `theme ${theme} overflow at ${vp.name}`)
      }
      await page.close()
    }

    // Theme + component state matrix capture
    if (sheetDir) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, reducedMotion: 'reduce' })
      await page.goto(url, { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(() => document.fonts.ready)
      await page.evaluate(() => {
        const themes = [
          ['abyss', 'off', 'Abyss'],
          ['spore', 'off', 'Spore'],
          ['cinder', 'off', 'Cinder'],
          ['abyss', 'on', 'High Contrast'],
        ]
        const cards = themes.map(([t, c, label]) => `
          <div data-theme="${t}" data-contrast="${c}" style="background:var(--bg);color:var(--text);padding:16px;border:2px solid var(--border2);display:grid;gap:12px">
            <h3 style="margin:0;font:400 16px var(--command-type)">${label}</h3>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
              <button class="btn">Default</button>
              <button class="btn btn-primary" aria-pressed="true">Selected</button>
              <button class="btn" disabled>Disabled</button>
              <button class="btn" aria-busy="true">Busy</button>
              <button class="btn" style="outline:var(--focus-width) solid var(--focus-ink);outline-offset:2px;clip-path:none;box-shadow:0 0 0 2px var(--void)">Focused</button>
            </div>
            <div class="player-card" style="display:flex;align-items:center;gap:10px;border:1px solid var(--panel-edge);background:var(--surface-sunken)">
              <div class="player-card-meta"><div class="player-card-name">WWWWWWWWWWWWWWWWWWWW</div><div class="player-card-sub">CREW 01 / HOST · READY</div></div>
              <span class="player-you-badge">YOU</span>
            </div>
            <div class="vote-card voted" style="display:flex;align-items:center;gap:12px;border:2px solid var(--selected-edge);background:var(--surface2)">
              <div class="vote-name">WWWWWWWWWWWWWWWWWWWW</div>
            </div>
            <div class="toast" style="position:static;opacity:1;transform:none">Toast alert with WWWWWWWWWWWWWWWWWWWW long name</div>
          </div>`).join('')
        document.getElementById('application').innerHTML = `<div style="padding:18px;background:#040812;display:grid;grid-template-columns:1fr 1fr;gap:14px">${cards}</div>`
      })
      await page.screenshot({ path: path.join(sheetDir, 'themes-matrix.png'), fullPage: true })
      await page.close()
    }

    assert.deepEqual(errors, [], `Browser errors: ${errors.join(' | ')}`)
    console.log('PASS design-system suite (1440×900, 390×844, 320×568, data-large=on, 20-char names, 3 themes + high contrast)')
  } finally {
    await browser.close()
  }
}

run().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
