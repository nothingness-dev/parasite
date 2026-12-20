// Run against the local game. Only the browser fixture owns synthetic state.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const dest = process.env.UI_SCREENSHOT_DIR
async function review() {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce' })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    await page.goto(process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000')
    await page.waitForFunction(() => window.Incident && socket.connected && !GameLoading.visible)
    const sizes = [
      [1120, 672],
      [794, 467],
      [768, 465],
      [600, 420],
      [750, 456],
      [375, 812],
      [390, 844],
      [320, 568],
      [640, 360],
      [844, 390],
      [768, 1024],
      [1024, 768],
      [1366, 768],
      [1920, 1080],
      [2560, 1440],
      [3440, 1440],
    ]
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      async function shot(name) {
        await page.waitForTimeout(180)
        if (dest) await page.screenshot({ path: dest + '/' + width + 'x' + height + '-' + name + '.png' })
        const issues = await page.evaluate((name) => {
          const find = (k) => document.querySelector(k)
          const box = (k) => find(k).getBoundingClientRect()
          const bad = []
          const check = (ok, message) => {
            if (!ok) bad.push(message)
          }
          const screen = find('.screen.active:not(.fade-out)')
          check(!find('vite-error-overlay'), 'error overlay')
          check(screen.scrollWidth <= screen.clientWidth + 1, 'screen overflow')
          for (const node of screen.querySelectorAll(
            'button,summary,select,dd,.manifest-name,.sector-label,.meeting-player-name,.meeting-title,.meeting-alert,.result-role-badge',
          )) {
            const rect = node.getBoundingClientRect()
            if (!rect.width || (node.closest('details:not([open])') && node.tagName !== 'SUMMARY'))
              continue
            check(
              rect.left >= 0 && rect.right <= innerWidth + 1 && node.scrollWidth <= node.clientWidth + 1,
              node.tagName +
                ' ' +
                node.className +
                ' overflow ' +
                [rect.left, rect.right, node.scrollWidth, node.clientWidth],
            )
          }
          if (name === 'meeting') {
            const chamber = box('.chamber'),
              timer = box('.meeting-timer-row'),
              send = box('.meeting-chat-wrap button[aria-label="Send message"]')
            check(chamber.right <= timer.left + 1, 'timer overlap')
            check(box('.meeting-header').height <= (innerWidth < 600 ? 160 : 130), 'banner height')
            check(
              send.height >= 44 && send.width >= 44 && send.bottom <= innerHeight + 1,
              'send bounds ' + send.bottom,
            )
            check(
              box('.quiet-channel').height > 0 && send.top > box('.quiet-channel').bottom - 1,
              'empty chat',
            )
            check(!find('#screen-meeting .result-role-badge'), 'hidden role exposed')
            check(box('.meeting-inner').width >= innerWidth * 0.94, 'hearing does not use viewport')
            check(find('.meeting-hud-actions').querySelectorAll('button').length === 1,
              'redundant header controls returned')
            check(box('#screen-meeting .round-menu-button').height >= 44, 'menu touch target')
            check(box('.meeting-hud-alive').width > 0, 'alive count missing')
          } else if (name === 'voting') {
            check(box('.voting-inner').width >= innerWidth * (innerWidth >= 769 ? 0.94 : 0.8), 'ballot too narrow')
            check(box('#screen-voting .round-menu-button').height >= 44, 'ballot menu touch target')
            check(!find('#screen-voting #audio-controls'), 'duplicate ballot audio controls')
            check(box('#btn-skip-vote').height >= 44, 'skip touch target')
          } else if (name === 'verdict') {
            check(box('#results-inner').width >= innerWidth * (innerWidth >= 769 ? 0.94 : 0.8), 'verdict too narrow')
            check(box('#btn-view-results').height >= 44, 'vote details touch target')
            check(box('.results-title').top >= 0, 'verdict title clipped')
            check(box('.results-icon').height === 0, 'redundant oversized result icon')
            check(!find('.skip-film'), 'redundant film control')
          } else if (name === 'end') {
            check(box('#gameover-title').left - box('.gameover-inner').left >= 18, 'title inset')
            check(document.querySelectorAll('.crew-stats').length === 4, 'missing stats')
            for (const card of document.querySelectorAll('.result-card')) {
              const last = card.querySelector('dd:last-child')
              check(
                card.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom >= 8,
                'card bottom padding',
              )
            }
          } else {
            check(box('.in-sector').width >= 240, 'undersized map')
            check(box('.transport').bottom <= innerHeight + 1, 'transport offscreen')
            check(box('.transport select').width < box('.transport').width * 0.3, 'speed stretches')
            check(
              find('.sector-label.active')?.textContent === 'Lab' &&
                find('.log-entry[aria-current=true]')?.textContent.includes('killed'),
              'cursor drift',
            )
            check(
              box('.replay-map').bottom <= box('.record-head').top ||
                box('.replay-map').right <= box('.record-head').left,
              'map overlaps controls',
            )
          }
          return bad
        }, name)
        errors.push(...issues.map((issue) => [width, height, name, issue]))
      }
      await page.evaluate(() => {
        const players = ['Nova', 'Sage', 'Vega', 'Orion'].map((name, i) => ({
          id: 'u' + i,
          name,
          role: i === 3 ? 'parasite' : 'human',
          look: ['5341', '0130', '1121', '3443'][i],
          alive: i === 1 || i === 2,
          isAlive: i !== 0,
          stats: {
            survival: [11, 59, 59, 54][i],
            tasks: [1, 3, 2, 0][i],
            reports: i === 1 ? 1 : 0,
            saves: 0,
            sabotages: i === 3 ? 1 : 0,
          },
        }))
        Object.assign(G, {
          players,
          roomId: 'OVXBYB',
          playerId: 'u1',
          hostId: 'u1',
          currentRoom: 'Lab',
          map: { id: 'station_core', name: 'Station Core' },
          isAlive: true,
          phase: 'meeting',
          meetingCount: 0,
          clueEvents: [],
        })
        const scan = {
          room: 'Lab',
          playerName: 'Nova',
          bodyId: 'case1',
          kit: { seat: 0, look: '5341', pose: 1 },
        }
        socket
          .listeners('meeting_started')
          .forEach((fn) =>
            fn({ callerId: 'u1', callerName: 'Sage', reason: 'body_reported', scan, duration: 30000 }),
          )
        Incident.screen('screen-meeting')
      })
      await shot('meeting')
      // The visible menu and keyboard shortcut share a real round-aware path.
      await page.locator('#meeting-chat-input').fill('Draft remains private')
      await page.locator('#screen-meeting .round-menu-button').click()
      await page.waitForSelector('#screen-pause.active')
      assert.equal(await page.locator('#pause-tools #audio-controls').count(), 1)
      assert(await page.locator('#btn-exit-game').isEnabled())
      await page.keyboard.press('Escape')
      await page.waitForSelector('#screen-meeting.active:not(.fade-out)')
      assert.equal(await page.locator('#meeting-chat-input').inputValue(), 'Draft remains private')
      assert(await page.locator('#screen-meeting .round-menu-button').evaluate((n) => n === document.activeElement))
      await page.locator('#meeting-chat-input').fill('')
      await page.evaluate(() => {
        G.players[2].isAlive = false
        renderMeetingPreview()
      })
      assert.equal(await page.locator('#meeting-hud-alive').textContent(), '2')
      await page.evaluate(() => {
        G.players[2].isAlive = true
        renderMeetingPreview()
        const players = G.players.filter((p) => p.isAlive)
        socket.listeners('voting_started').forEach((fn) =>
          fn({ players, duration: 30000, ballotId: 'fixture' }),
        )
      })
      await shot('voting')
      if (width === 390 || width === 1920) {
        await page.evaluate(() => {
          renderVoteGrid(Array.from({length: 15}, (_, i) => ({
            ...G.players[i % G.players.length],
            id: 'ballot-' + i, name: 'Crew ' + (i + 1),
          })))
        })
        assert.equal(await page.locator('#vote-grid .vote-card').count(), 15)
        await page.locator('#vote-grid .vote-card').last().scrollIntoViewIfNeeded()
        assert(await page.locator('#btn-skip-vote').isEnabled())
        const skip = await page.locator('#btn-skip-vote').boundingBox()
        assert(skip.y + skip.height <= height + 1, 'skip hidden by full roster')
        await page.evaluate(() => renderVoteGrid(G.votingPlayers))
      }
      await page.locator('#screen-voting .round-menu-button').click()
      await page.waitForSelector('#screen-pause.active')
      assert.equal(await page.locator('#pause-tools #audio-controls').count(), 1)
      // Authoritative phase changes supersede the open mission menu.
      await page.evaluate(() => renderVotingResults({
        ejected: 'u3', ejectedName: 'Orion', wasParasite: null,
        votes: {u3: 2, skip: 1}, duration: 30000,
      }))
      await shot('verdict')
      assert.equal(await page.locator('#ejected-verdict').textContent(), 'TEAM SEALED')
      await page.locator('#btn-view-results').click()
      assert.equal(await page.locator('#vote-breakdown').getAttribute('aria-hidden'), 'false')
      await page.locator('#btn-view-results').click()
      assert.equal(await page.locator('#vote-breakdown').getAttribute('aria-hidden'), 'true')
      await page.evaluate(() => renderVotingResults({ votes: null, duration: 30000 }))
      assert(await page.locator('#btn-view-results').isHidden())
      assert(await page.locator('#vote-breakdown').isVisible())
      assert.match(await page.locator('#vote-breakdown').textContent(), /Anonymous voting enabled/)
      await page.evaluate(() => {
        const timeline = [
          ['start', 'Game started'],
          ['move', 'Orion arrived in Lab', 'Lab', 3],
          ['kill', 'Orion killed Nova in Lab', 'Lab', 3],
          ['report', 'Sage reported Nova’s body', 'Lab', 1],
          ['claim', 'Vega said “I saw Orion at the hatch.”', null, 2],
          ['vote', 'Orion was ejected (Parasite)'],
        ].map(([type, text, room, i], seq) => ({
          t: [0, 7, 11, 12, 23, 54][seq],
          seq: seq + 1,
          type,
          text,
          room,
          mapId: 'station_core',
          actorId: i == null ? null : 'u' + i,
        }))
        renderGameOver({
          winner: 'humans',
          players: G.players,
          reason: 'All parasites eliminated',
          timeline,
        })
        document.querySelector('.gameover-inner').scrollTop = 0
        document.querySelector('#screen-gameover').scrollTop = 0
      })
      await shot('end')
      await page.locator('.event-review summary').click()
      await page.locator('.event-review input').fill('2')
      await page.evaluate(() =>
        document.querySelector('.truth-timeline').scrollIntoView({ block: 'start', behavior: 'instant' }),
      )
      await shot('review')
      await page.locator('.log-filter select').selectOption('kill')
      assert.equal(await page.locator('.truth-timeline-item:not([hidden])').count(), 1)
      assert(await page.locator('.transport button').nth(1).isDisabled())
      await page.locator('.in-actor').selectOption('u1')
      assert.equal(await page.locator('.event-review output').textContent(), 'No matching records')
      await page.evaluate(() => {
        renderTruthTimeline([
          { type: 'task', room: 'Reactor', mapId: 'outpost_ring', text: 'Reactor online', t: 41 },
        ])
      })
      await page.locator('.log-entry').click()
      await page.waitForSelector('.is-reviewing .sector-pin')
      assert.equal(await page.locator('.sector-label.active').textContent(), 'Reactor')
      const bottomInset = await page.evaluate(() => {
        const frame = document.querySelector('.replay-map').getBoundingClientRect()
        return frame.bottom - document.querySelector('.map-source').getBoundingClientRect().bottom
      })
      assert(bottomInset >= 10, 'Map caption too close to frame at ' + width)
      if (dest && width === 1120) await page.screenshot({ path: dest + '/ring.png' })
      if (width === 320 || width === 794) {
        await page.evaluate(() => {
          const players = G.players.map((p, i) => ({
            ...p,
            name: i === 0 ? 'VeryLongCrewName' : 'ناوبان ایستگاه',
            disconnected: i === 1,
          }))
          renderGameOver({ winner: 'parasites', reason: 'Reactor exploded!', players, timeline: [] })
        })
        assert.equal(await page.locator('.event-review').count(), 0)
        assert.equal(await page.locator('.truth-timeline-empty').count(), 1)
        assert(
          await page.evaluate(() =>
            Array.from(document.querySelectorAll('#gameover-results .result-card')).every(
              (card) => card.scrollWidth <= card.clientWidth + 1,
            ),
          ),
        )
      }
      await page.evaluate(() => showScreen('screen-landing'))
    }
    assert.deepEqual(errors, [])
    console.log('PASS meeting, manifest, playback, filters and redraw at', sizes.length, 'viewport sizes')
  } finally {
    await browser.close()
  }
}
review().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
