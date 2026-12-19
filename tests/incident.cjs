// Run on an isolated local server. No fabricated socket messages or role overrides.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const url = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000'

async function round(browser, count, parasiteCount) {
  const contexts = await Promise.all(
    Array.from({ length: count }, () => browser.newContext({ viewport: { width: 1120, height: 672 } })),
  )
  const pages = await Promise.all(contexts.map((context) => context.newPage()))
  let frame = 0,
    recording,
    recordPage
  const errors = []
  for (const p of pages) p.on('pageerror', (err) => errors.push(err.message))
  try {
    await Promise.all(
      pages.map(async (p) => {
        p.setDefaultTimeout(15000)
        await p.goto(url)
        await p.waitForFunction(() => socket.connected && window.RoleBriefing && !GameLoading.visible)
        await p.evaluate(() => {
          window.audit = {}
          for (const key of [
            'meeting_started',
            'game_over',
            'voting_results',
            'body_cleaned',
            'you_were_killed',
          ])
            socket.on(key, (data) => (window.audit[key] = data))
        })
      }),
    )
    const [host] = pages
    const roomId = await host.evaluate(
      (parasiteCount) =>
        new Promise((resolve) => {
          socket.once('room_created', (d) => resolve(d.roomId))
          socket.emit('create_room', {
            look: '5341',
            playerName: 'Pilot 0',
            settings: {
              maxPlayers: 8,
              parasiteCount,
              enableRoleVariants: true,
              meetingDuration: 10000,
              votingDuration: 10000,
            },
          })
        }),
      parasiteCount,
    )
    await Promise.all(
      pages.slice(1).map((p, i) =>
        p.evaluate(
          ({ i, roomId }) =>
            new Promise((resolve) => {
              socket.once('room_joined', () => resolve())
              socket.emit('join_room', { look: '5341', playerName: 'Pilot ' + (i + 1), roomId })
            }),
          { i, roomId },
        ),
      ),
    )
    await host.evaluate((roomId) => {
      socket.emit('start_game', { roomId })
    }, roomId)
    await Promise.all(pages.map((p) => p.waitForSelector('#screen-role.active .vb-pilot svg')))
    const out = process.env.UI_SCREENSHOT_DIR
    const shot = async (p, name) => {
      if (out && (!cleaner || name === 'clean')) await p.screenshot({ path: out + '/' + name + '.png' })
    }
    await Promise.all(pages.map((p) => p.waitForSelector('#screen-game.active')))
    const info = await Promise.all(pages.map((p) => p.evaluate(() => [G.role, G.variant, G.playerId])))
    const humans = pages.filter((p, i) => info[i][0] === 'human')
    const [victim, witness] = humans
    const attacker = pages[info.findIndex((i) => i[0] === 'parasite' && i[1] !== 'janitor')]
    const cleaner = pages[info.findIndex((i) => i[1] === 'janitor')]
    const id = (p) => info[pages.indexOf(p)][2]
    const send = (p, event, data) =>
      p.evaluate(
        ([event, data]) => {
          socket.emit(event, { roomId: G.roomId, playerId: G.playerId, ...data })
        },
        [event, data],
      )
    const near = async (p) => {
      await send(p, 'walk_in_room', { room: 'Lab', targetPlayerId: id(victim), gap: 72 })
      await p.waitForFunction((v) => RoomExplorer.canAt('kill', RoomExplorer.positionOf(v)), id(victim))
    }
    await Promise.all([attacker, witness, cleaner].filter(Boolean).map(near))
    await witness.waitForTimeout(500)
    if (process.env.INCIDENT_FRAMES) {
      recordPage = witness
      let busy = false
      recording = setInterval(async () => {
        if (busy) return
        busy = true
        try {
          await recordPage.screenshot({
            path: process.env.INCIDENT_FRAMES + '/' + String(frame++).padStart(5, '0') + '.jpg',
            quality: 90,
            timeout: 1800,
          })
        } catch {
        } finally {
          busy = false
        }
      }, 90)
      await witness.waitForTimeout(650)
    }
    await witness.addStyleTag({
      content: '.interior-name,.interior-fullname,.object-caption{visibility:hidden!important}',
    })
    await shot(witness, 'alive')
    await send(attacker, 'kill_player', { targetPlayerId: id(victim) })
    await witness.waitForSelector('[data-object^="body:"]', { state: 'attached' })
    await witness.evaluate(() => {
      for (const a of document.querySelector('[data-object^="body:"]').getAnimations({ subtree: true })) {
        a.currentTime = 100
        a.pause()
      }
    })
    await shot(witness, 'fall')
    await witness.evaluate(() =>
      document
        .querySelector('[data-object^="body:"]')
        .getAnimations({ subtree: true })
        .forEach((a) => a.play()),
    )
    recordPage = victim
    await shot(victim, 'loss')
    await shot(attacker, 'strike')
    const body = await witness.evaluate(() => G.visibleBodies[0])
    assert(!('killedBy' in body))
    assert.equal(body.kit.look, '5341')
    assert.equal(
      body.kit.seat,
      await witness.evaluate((id) => G.players.findIndex((m) => m.id === id), id(victim)),
    )
    assert.deepEqual(await victim.evaluate(() => audit.you_were_killed), { kit: body.kit })
    assert.equal(await witness.locator('[data-object^="body:"] svg ellipse').count(), 0)
    assert.equal(await witness.evaluate(() => audit.you_were_killed), undefined)
    await witness.waitForTimeout(1750)
    recordPage = witness
    await shot(witness, 'fallen')
    await shot(victim, 'ghost')
    await witness
      .locator('[data-object^="body:"]')
      .first()
      .evaluate((b) => b.click())
    await shot(witness, 'selected')
    const svg = await witness
      .locator('[data-object^="body:"] svg')
      .first()
      .evaluate((node) => node.outerHTML)
    if (!cleaner) {
      await victim.reload()
      await victim.waitForSelector('#ghost-banner')
      await victim.waitForFunction(() => !G.isAlive)
      assert.equal(
        await witness
          .locator('[data-object^="body:"] svg')
          .first()
          .evaluate((node) => node.outerHTML),
        svg,
      )
    }
    if (cleaner) {
      recordPage = cleaner
      await send(cleaner, 'clean_body', { bodyId: body.bodyId })
      await cleaner.waitForFunction(() => G.janitorUsed)
      await shot(cleaner, 'clean')
      await witness.waitForFunction(() => G.visibleBodies.length === 0)
      assert.deepEqual(await cleaner.evaluate(() => audit.body_cleaned.kit), body.kit)
      assert.equal(await witness.evaluate(() => audit.body_cleaned), undefined)
      await witness.waitForTimeout(1350)
      assert.deepEqual(errors, [])
      return
    }
    await send(witness, 'report_body', { bodyId: body.bodyId })
    await witness.waitForSelector('#screen-meeting.active')
    await witness.waitForTimeout(440)
    await shot(witness, 'report')
    assert.deepEqual(await witness.evaluate(() => audit.meeting_started.scan.kit), body.kit)
    await witness.waitForTimeout(1700)
    await shot(witness, 'hearing')
    await witness.waitForSelector('#screen-voting.active')
    await witness.waitForTimeout(480)
    await shot(witness, 'ballot')
    for (const p of pages.filter((p) => p !== victim))
      await send(p, 'submit_vote', { votedPlayerId: p === attacker ? 'skip' : id(attacker) })
    await witness.waitForSelector('#screen-results.active')
    await witness.waitForTimeout(700)
    await shot(witness, 'eject')
    await witness.waitForTimeout(1020)
    await shot(witness, 'release')
    await witness.waitForSelector('#screen-gameover.active')
    await witness.waitForTimeout(650)
    await shot(witness, 'end')
    await witness.locator('.event-review summary').click()
    await witness.locator('.log-filter select').selectOption('kill')
    await witness.locator('.event-review').scrollIntoViewIfNeeded()
    await shot(witness, 'review')
    const audit = await witness.evaluate(() => window.audit)
    assert.equal(audit.voting_results.votes, null)
    assert.equal(audit.game_over.players.find((p) => p.id === id(witness)).stats.reports, 1)
    assert(audit.game_over.timeline.every((e, i, a) => !i || a[i - 1].seq < e.seq))
    assert.deepEqual(errors, [])
    for (const p of pages) await p.locator('#btn-rematch').click()
    await witness.waitForSelector('#screen-lobby.active')
    await shot(witness, 'rematch')
    assert.equal(
      await witness.locator('.event-review,.in-cut,.truth-timeline-item,.in-ending').count(),
      0,
    )
  } finally {
    clearInterval(recording)
    await Promise.all(contexts.map((c) => c.close()))
  }
}
;(async () => {
  const b = await chromium.launch()
  try {
    if (!process.env.CLEAN_ONLY) await round(b, 4, 1)
    if (!process.env.ONE_ROUND) await round(b, 6, 2)
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
