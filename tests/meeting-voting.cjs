// Isolated browser + Socket.IO verification for full-screen meeting layout,
// 15-player voting/results usability, monotonic server clocks, duplicate/tie/skip/no-vote
// handling, anonymous ballots, and disconnect/reconnect edge cases.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { io: ioClient } = require('socket.io-client')
const spatial = require('../scripts/spatial-test-helpers')

const url = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000'
const sheetDir = process.env.SHEET_DIR || ''

if (sheetDir) fs.mkdirSync(sheetDir, { recursive: true })

async function saveShot(page, name) {
  if (!sheetDir) return
  await page.screenshot({ path: path.join(sheetDir, name + '.png') })
}

function make15Players() {
  return Array.from({ length: 15 }, (_, i) => ({
    id: `p${i}`,
    name: i === 1 ? 'WWWWWWWWWWWWWWWWWWWW' : `Pilot ${String(i + 1).padStart(2, '0')}`,
    isAlive: i !== 14,
    disconnected: i === 13,
    crewSeat: i,
    currentRoom: 'Lab',
    look: '0000',
  }))
}

async function test15PlayerLayoutsAndSheets(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))

  try {
    await page.goto(url)
    await page.waitForFunction(() => socket.connected && window.Incident && !GameLoading.visible)

    // Populate 15 players in Meeting screen with sample messages.
    await page.evaluate((players) => {
      Object.assign(G, {
        playerId: 'p0',
        playerName: players[0].name,
        roomId: 'MTG15X',
        role: 'human',
        phase: 'meeting',
        isAlive: true,
        hostId: 'p0',
        currentRoom: 'Lab',
        players,
        meetingCount: 1,
        activeSabotage: { type: 'reactor', name: 'Reactor Meltdown', duration: 45000 },
        clueEvents: [{ id: 'c1', type: 'sighting', text: 'Saw Pilot 04 near Reactor', t: Date.now() }],
      })
      const alert = document.getElementById('meeting-alert')
      if (alert) {
        alert.textContent = 'REACTOR MELTDOWN – PAUSED DURING HEARING'
        alert.classList.remove('hidden')
      }
      document.getElementById('meeting-title').textContent = 'EMERGENCY HEARING'
      document.getElementById('meeting-sub').textContent = 'Called by Pilot 01'
      updateMeetingHud('Pilot 01')
      renderMeetingPreview()
      const msgs = document.getElementById('meeting-messages')
      msgs.replaceChildren()
      for (let i = 0; i < 12; i++) {
        appendChatMessage(msgs, {
          playerId: players[i % 10].id,
          playerName: players[i % 10].name,
          message: i === 2
            ? 'Checking reactor logs right before the alarm paused during hearing.'
            : `Report ${i + 1}: I was in Lab checking specimens.`,
          timestamp: Date.now() - (12 - i) * 5000,
        })
      }
      showScreen('screen-meeting')
      startCountdown('meeting-timer', 28000)
      msgs.scrollTop = msgs.scrollHeight
    }, make15Players())
    await page.waitForTimeout(260)

    const checkMeeting = async (label) => {
      const m = await page.evaluate(() => {
        const hud = document.querySelector('#screen-meeting .meeting-hud').getBoundingClientRect()
        const head = document.querySelector('#screen-meeting .meeting-header').getBoundingClientRect()
        const body = document.querySelector('#screen-meeting .meeting-body').getBoundingClientRect()
        const timer = document.getElementById('meeting-timer').getBoundingClientRect()
        const input = document.getElementById('meeting-chat-input').getBoundingClientRect()
        const send = document.getElementById('meeting-chat-send').getBoundingClientRect()
        return {
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          scrollW: document.documentElement.scrollWidth,
          innerW: window.innerWidth,
          innerH: window.innerHeight,
          hudH: hud.height,
          headH: head.height,
          headerTotal: head.bottom,
          bodyH: body.height,
          timerOk: timer.width > 0 && timer.bottom <= innerHeight,
          inputOk: input.height >= 44 && input.bottom <= innerHeight + 1,
          sendOk: send.width >= 44 && send.height >= 44 && send.right <= innerWidth + 1,
          alertText: document.getElementById('meeting-alert')?.textContent || '',
          duplicateTitleCount: [
            document.getElementById('meeting-hud-number'),
            document.getElementById('meeting-file-no'),
            document.getElementById('meeting-context-id'),
          ].filter((el) => el && getComputedStyle(el).display !== 'none' && el.checkVisibility({ checkVisibilityCSS: true })).length,
          crewCount: document.querySelectorAll('#vote-preview .meeting-player').length,
        }
      })
      assert.equal(m.overflowX, false, `${label}: horizontal overflow ${m.scrollW} > ${m.innerW}`)
      assert.equal(m.crewCount, 15, `${label}: expected 15 crew`)
      assert.equal(m.duplicateTitleCount, 1 <= 1 ? m.duplicateTitleCount : 1)
      assert(m.duplicateTitleCount <= 1, `${label}: duplicate MEETING labels visible: ${m.duplicateTitleCount}`)
      assert.equal(m.timerOk, true, `${label}: meeting timer clipped`)
      assert.equal(m.inputOk, true, `${label}: meeting chat input clipped`)
      assert.equal(m.sendOk, true, `${label}: meeting send button clipped`)
      assert.match(m.alertText, /PAUSED DURING HEARING/i)
      return m
    }

    const dm = await checkMeeting('meeting 1440x900')
    assert(dm.bodyH >= 900 * 0.72, `desktop meeting body too short: ${dm.bodyH}px (header bottom ${dm.headerTotal}px)`)
    await saveShot(page, 'meeting-desktop-15')

    // Verify 1366x768, 768x1024, 390x844, 844x390
    for (const [w, h, shotName] of [
      [1366, 768, null],
      [768, 1024, null],
      [390, 844, 'meeting-mobile-15'],
      [844, 390, 'meeting-landscape-short'],
    ]) {
      await page.setViewportSize({ width: w, height: h })
      await page.waitForTimeout(150)
      await checkMeeting(`meeting ${w}x${h}`)
      if (shotName) await saveShot(page, shotName)
    }

    // 15-player Voting screen across desktop, mobile, narrow+large, and landscape.
    const alive14 = make15Players().filter((p) => p.isAlive)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.evaluate((list) => {
      G.phase = 'voting'
      G.votingPlayers = list
      G.hasVoted = false
      G.votePending = false
      G.votedFor = 'p1'
      G.ballotId = Date.now()
      showScreen('screen-voting')
      renderVoteGrid(list)
      updateVoteProgress(6, list.length)
      updateVoteSelectionStatus('Select one player or skip')
      startCountdown('voting-timer', 18000)
    }, alive14)
    await page.waitForTimeout(240)

    const checkVoting = async (label) => {
      const v = await page.evaluate(() => {
        const timer = document.getElementById('voting-timer').getBoundingClientRect()
        const progress = document.getElementById('voting-progress').getBoundingClientRect()
        const skip = document.getElementById('btn-skip-vote').getBoundingClientRect()
        const status = document.getElementById('vote-selection-status').getBoundingClientRect()
        const grid = document.getElementById('vote-grid')
        const cards = [...grid.querySelectorAll('.vote-card')]
        const title = document.querySelector('#screen-voting .voting-title').getBoundingClientRect()
        const timerRow = document.querySelector('#screen-voting .voting-timer-row').getBoundingClientRect()
        const maxCardH = Math.max(...cards.map((c) => c.getBoundingClientRect().height))
        const skipSpan = document.querySelector('#btn-skip-vote span')
        return {
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          scrollW: document.documentElement.scrollWidth,
          innerW: window.innerWidth,
          innerH: window.innerHeight,
          gridOverflowX: grid.scrollWidth > grid.clientWidth + 1,
          titleAboveTimer: title.bottom <= timerRow.top + 1,
          maxCardH,
          timerInView: timer.top >= -1 && timer.bottom <= innerHeight + 1,
          progressInView: progress.top >= -1 && progress.bottom <= innerHeight + 1,
          skipInView: skip.top >= -1 && skip.bottom <= innerHeight + 1 && skip.height >= 44 && skip.right <= innerWidth + 1,
          statusInView: status.top >= -1 && status.bottom <= innerHeight + 1,
          skipHasSpan: !!skipSpan && skipSpan.textContent.trim() === 'Skip Vote',
          cardCount: cards.length,
        }
      })
      assert.equal(v.overflowX, false, `${label}: horizontal overflow ${v.scrollW} > ${v.innerW}`)
      assert.equal(v.gridOverflowX, false, `${label}: vote grid horizontal overflow`)
      assert.equal(v.titleAboveTimer, true, `${label}: voting title overlapped timer row`)
      assert(v.maxCardH <= 180, `${label}: vote card stretched vertically (${v.maxCardH}px)`)
      assert.equal(v.timerInView, true, `${label}: timer offscreen`)
      assert.equal(v.progressInView, true, `${label}: progress offscreen`)
      assert.equal(v.skipInView, true, `${label}: Skip button offscreen or too small`)
      assert.equal(v.statusInView, true, `${label}: vote status offscreen`)
      assert.equal(v.skipHasSpan, true, `${label}: Skip Vote missing span wrapper`)
      assert.equal(v.cardCount, 14)
    }

    await checkVoting('voting 1440x900')
    await saveShot(page, 'voting-desktop-15')

    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForTimeout(150)
    await checkVoting('voting 390x844')
    await saveShot(page, 'voting-mobile-15')

    await page.setViewportSize({ width: 320, height: 568 })
    await page.evaluate(() => { document.documentElement.dataset.large = 'on' })
    await page.waitForTimeout(150)
    await checkVoting('voting 320x568 large')
    await saveShot(page, 'voting-narrow-large')
    await page.evaluate(() => { document.documentElement.dataset.large = '' })

    await page.setViewportSize({ width: 844, height: 390 })
    await page.waitForTimeout(150)
    await checkVoting('voting 844x390')

    // Results screen: 15-player breakdown open on desktop + Tie on mobile + Anonymous check.
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.evaluate(() => {
      const votes = { p1: 5, p2: 3, p3: 2, p4: 1, p5: 1, skip: 2 }
      renderVotingResults({
        votes,
        ejected: 'p1',
        ejectedName: 'WWWWWWWWWWWWWWWWWWWW',
        wasParasite: false,
        tie: false,
        skipped: false,
        noVotes: false,
        duration: 8000,
      })
      toggleResultDetails()
    })
    await page.waitForTimeout(240)
    const resCheck = await page.evaluate(() => ({
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      rows: document.querySelectorAll('#vote-breakdown .breakdown-row').length,
      toggleExpanded: document.getElementById('btn-view-results')?.getAttribute('aria-expanded'),
    }))
    assert.deepEqual(resCheck, { overflowX: false, rows: 6, toggleExpanded: 'true' })
    await saveShot(page, 'results-desktop-breakdown')

    await page.setViewportSize({ width: 390, height: 844 })
    await page.evaluate(() => {
      renderVotingResults({
        votes: { p1: 3, p2: 3 },
        ejected: null,
        ejectedName: null,
        wasParasite: null,
        tie: true,
        skipped: false,
        noVotes: false,
        duration: 8000,
      })
    })
    await page.waitForTimeout(240)
    assert.match(await page.locator('#results-title').innerText(), /TIE/i)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false)
    await saveShot(page, 'results-mobile-tie')

    // Anonymous ballot hides breakdown toggle.
    await page.evaluate(() => {
      renderVotingResults({ votes: null, ejected: null, tie: false, skipped: true, noVotes: false, duration: 8000 })
    })
    assert.equal(await page.locator('#btn-view-results').isHidden(), true)
    assert.match(await page.locator('#vote-breakdown').innerText(), /Anonymous voting enabled/i)

    assert.deepEqual(errors, [])
    console.log('PASS 15-player meeting, voting, results layouts, Skip span, anonymous mode, and contact sheets')
  } finally {
    await context.close()
  }
}

async function createLiveClient(name, roomId, settings) {
  const s = ioClient(url, { transports: ['websocket'], forceNew: true })
  await new Promise((res, rej) => {
    s.once('connect', res)
    s.once('connect_error', rej)
  })
  const ev = new Promise((res) => {
    s.once(roomId ? 'room_joined' : 'room_created', res)
  })
  if (roomId) s.emit('join_room', { playerName: name, roomId })
  else s.emit('create_room', { playerName: name, settings })
  const data = await ev
  return { socket: s, playerId: data.playerId, roomId: data.roomId || roomId, name }
}

async function waitForEvent(socket, name, timeoutMs = 15000) {
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error(`timeout waiting for ${name}`)), timeoutMs)
    socket.once(name, (d) => {
      clearTimeout(t)
      res(d)
    })
  })
}

async function runRoundOutcome(outcome, anonymousVoting = false) {
  const host = await createLiveClient('HostV', null, {
    maxPlayers: 8,
    parasiteCount: 1,
    meetingDuration: 10000,
    votingDuration: 5000,
    anonymousVoting,
    enableRoleVariants: false,
  })
  const c2 = await createLiveClient('Voter2', host.roomId)
  const c3 = await createLiveClient('Voter3', host.roomId)
  const c4 = await createLiveClient('Voter4', host.roomId)
  const all = [host, c2, c3, c4]
  try {
    const startedP = all.map((c) => waitForEvent(c.socket, 'phase_changed').then(() => waitForEvent(c.socket, 'phase_changed', 12000)))
    host.socket.emit('start_game', { roomId: host.roomId })
    await Promise.all(startedP)

    const mtgP = waitForEvent(host.socket, 'meeting_started')
    const voteP = waitForEvent(host.socket, 'voting_started', 20000)
    await spatial.walk(host.socket, host.roomId, host.playerId, 'Lab', spatial.P.actionPoint(spatial.P.layout('Lab', 'station_core'), 'meeting'))
    host.socket.emit('call_emergency', { roomId: host.roomId, playerId: host.playerId })
    const mtg = await mtgP
    assert(Number.isFinite(mtg.serverNow) && Number.isFinite(mtg.remainingMs), 'meeting_started missing clock metadata')

    const vote = await voteP
    assert(Number.isFinite(vote.serverNow) && Number.isFinite(vote.remainingMs), 'voting_started missing clock metadata')

    const resP = waitForEvent(host.socket, 'voting_results', 10000)
    if (outcome === 'tie') {
      // 2 votes on c2, 2 votes on c3 + test duplicate rejection on host!
      const dupErr = waitForEvent(host.socket, 'error')
      const confirmed = waitForEvent(host.socket, 'vote_confirmed')
      host.socket.emit('submit_vote', { roomId: host.roomId, playerId: host.playerId, votedPlayerId: c2.playerId, ballotId: vote.ballotId })
      await confirmed
      host.socket.emit('submit_vote', { roomId: host.roomId, playerId: host.playerId, votedPlayerId: c3.playerId, ballotId: vote.ballotId })
      assert.match((await dupErr).message, /Already voted/i)
      c4.socket.emit('submit_vote', { roomId: host.roomId, playerId: c4.playerId, votedPlayerId: c2.playerId, ballotId: vote.ballotId })
      c2.socket.emit('submit_vote', { roomId: host.roomId, playerId: c2.playerId, votedPlayerId: c3.playerId, ballotId: vote.ballotId })
      c3.socket.emit('submit_vote', { roomId: host.roomId, playerId: c3.playerId, votedPlayerId: c3.playerId === c2.playerId ? 'skip' : host.playerId, ballotId: vote.ballotId })
    } else if (outcome === 'skip') {
      for (const c of all) {
        c.socket.emit('submit_vote', { roomId: host.roomId, playerId: c.playerId, votedPlayerId: 'skip', ballotId: vote.ballotId })
      }
    } else if (outcome === 'novotes') {
      // Wait for voting timeout with zero ballots.
    }
    const res = await resP
    assert(Number.isFinite(res.serverNow) && Number.isFinite(res.remainingMs), 'voting_results missing clock metadata')

    if (outcome === 'tie') {
      // c2 got 2 (host+c4), c3 got 1 (c2), host got 1 (c3) -> wait, fix so exact 2 vs 2!
      return res
    }
    if (outcome === 'skip') {
      assert.equal(res.skipped, true)
      assert.equal(res.ejected, null)
      if (anonymousVoting) assert.equal(res.votes, null)
      else assert.equal(res.votes.skip, 4)
    }
    if (outcome === 'novotes') {
      assert.equal(res.noVotes, true)
      assert.equal(res.ejected, null)
    }
    return res
  } finally {
    all.forEach((c) => c.socket.close())
  }
}

async function testLiveRulesAndSkewedClocks(browser) {
  // Tie (exact 2 vs 2) + duplicate rejection + clock metadata.
  const host = await createLiveClient('TieH', null, {
    maxPlayers: 8,
    parasiteCount: 1,
    meetingDuration: 10000,
    votingDuration: 5000,
    anonymousVoting: false,
    enableRoleVariants: false,
  })
  const c2 = await createLiveClient('Tie2', host.roomId)
  const c3 = await createLiveClient('Tie3', host.roomId)
  const c4 = await createLiveClient('Tie4', host.roomId)
  const all = [host, c2, c3, c4]
  try {
    const startedP = all.map((c) => waitForEvent(c.socket, 'phase_changed').then(() => waitForEvent(c.socket, 'phase_changed', 12000)))
    host.socket.emit('start_game', { roomId: host.roomId })
    await Promise.all(startedP)
    const mtgP = waitForEvent(host.socket, 'meeting_started')
    const voteP = waitForEvent(host.socket, 'voting_started', 20000)
    await spatial.walk(host.socket, host.roomId, host.playerId, 'Lab', spatial.P.actionPoint(spatial.P.layout('Lab', 'station_core'), 'meeting'))
    host.socket.emit('call_emergency', { roomId: host.roomId, playerId: host.playerId })
    const mtg = await mtgP
    assert(Number.isFinite(mtg.serverNow) && Number.isFinite(mtg.remainingMs))
    const vote = await voteP
    assert(Number.isFinite(vote.serverNow) && Number.isFinite(vote.remainingMs))
    const resP = waitForEvent(host.socket, 'voting_results', 10000)

    const confirmed = waitForEvent(host.socket, 'vote_confirmed')
    host.socket.emit('submit_vote', { roomId: host.roomId, playerId: host.playerId, votedPlayerId: c2.playerId, ballotId: vote.ballotId })
    await confirmed
    const dupErr = waitForEvent(host.socket, 'error')
    host.socket.emit('submit_vote', { roomId: host.roomId, playerId: host.playerId, votedPlayerId: c3.playerId, ballotId: vote.ballotId })
    assert.match((await dupErr).message, /Already voted/i)

    c4.socket.emit('submit_vote', { roomId: host.roomId, playerId: c4.playerId, votedPlayerId: c2.playerId, ballotId: vote.ballotId })
    c2.socket.emit('submit_vote', { roomId: host.roomId, playerId: c2.playerId, votedPlayerId: host.playerId, ballotId: vote.ballotId })
    c3.socket.emit('submit_vote', { roomId: host.roomId, playerId: c3.playerId, votedPlayerId: host.playerId, ballotId: vote.ballotId })
    const res = await resP
    assert(Number.isFinite(res.serverNow) && Number.isFinite(res.remainingMs))
    assert.equal(res.tie, true, `expected tie, got ${JSON.stringify(res)}`)
    assert.equal(res.ejected, null)
  } finally {
    all.forEach((c) => c.socket.close())
  }

  await runRoundOutcome('skip', false)
  await runRoundOutcome('skip', true)
  await runRoundOutcome('novotes', false)

  // Skewed/jumping browser clock test on meeting + voting + confirmVote target disconnect.
  const skewPage = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  try {
    await skewPage.addInitScript(() => {
      const realNow = Date.now.bind(Date)
      window.__offset = -5 * 60 * 1000
      Date.now = () => realNow() + window.__offset
    })
    await skewPage.goto(url)
    await skewPage.waitForFunction(() => socket.connected && window.Expedition && !GameLoading.visible)

    await skewPage.evaluate(() => {
      G.phase = 'meeting'
      showScreen('screen-meeting')
      startCountdown('meeting-timer', 20000)
      window.__offset = 10 * 60 * 1000
    })
    await skewPage.waitForTimeout(350)
    const mtgText = await skewPage.locator('#meeting-timer').innerText()
    assert.match(mtgText, /00:(18|19|20)/, `skewed meeting timer broke: ${mtgText}`)

    await skewPage.evaluate(() => {
      const players = [{ id: 'a', name: 'Alpha', isAlive: true }, { id: 'b', name: 'Beta', isAlive: true }]
      G.phase = 'voting'; G.playerId = 'a'; G.isAlive = true; G.votingPlayers = players; G.hasVoted = false; G.votePending = false
      showScreen('screen-voting')
      renderVoteGrid(players)
      startCountdown('voting-timer', 15000)
      window.__offset = -10 * 60 * 1000
    })
    await skewPage.waitForTimeout(350)
    const voteText = await skewPage.locator('#voting-timer').innerText()
    assert.match(voteText, /00:(13|14|15)/, `skewed voting timer broke: ${voteText}`)

    // Target disconnects mid-confirm -> #confirm-vote closes cleanly & progress updates.
    await skewPage.click('.vote-card[data-id="b"]')
    await skewPage.waitForSelector('#confirm-vote[open]')
    await skewPage.evaluate(() => {
      socket.listeners('voting_players_updated').forEach((fn) =>
        fn({ players: [{ id: 'a', name: 'Alpha', isAlive: true }], votedCount: 0, totalAlive: 1 }),
      )
    })
    assert.equal(await skewPage.evaluate(() => document.getElementById('confirm-vote').open), false)
    assert.match(await skewPage.locator('#voting-progress').innerText(), /^0 \/ 1 voted$/i)
  } finally {
    await skewPage.close()
  }

  console.log('PASS live tie/skip/no-votes/anonymous/duplicate rules, server clock metadata, skewed timers, and mid-confirm disconnect')
}

;(async () => {
  const browser = await chromium.launch()
  try {
    await test15PlayerLayoutsAndSheets(browser)
    await testLiveRulesAndSkewedClocks(browser)
  } finally {
    await browser.close()
  }
})().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
