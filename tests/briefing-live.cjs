// Run on an isolated local server. No fabricated socket messages or role overrides.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const url = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000'

async function round(browser, count, parasiteCount) {
  const contexts = await Promise.all(
    Array.from({ length: count }, () => browser.newContext({ viewport: { width: 1024, height: 768 } })),
  )
  const pages = await Promise.all(contexts.map((context) => context.newPage()))
  try {
    await Promise.all(
      pages.map(async (p) => {
        p.setDefaultTimeout(15000)
        await p.goto(url)
        await p.waitForFunction(() => socket.connected && window.RoleBriefing && !GameLoading.visible)
        await p.evaluate(() => {
          socket.on('role_assigned', (data) => {
            window.received = {
              family: data.role,
              base: !data.variant,
              count: data.parasiteIds.length,
              names: data.parasiteTeam.length,
              time: data.revealRemainingMs,
              id: data.revealId,
            }
          })
        })
      }),
    )
    const [host, second] = pages
    const roomId = await host.evaluate(
      (parasiteCount) =>
        new Promise((resolve) => {
          socket.once('room_created', (d) => resolve(d.roomId))
          socket.emit('create_room', {
            playerName: 'Pilot 0',
            settings: { maxPlayers: 8, parasiteCount, enableRoleVariants: false },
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
              socket.emit('join_room', { playerName: 'Pilot ' + (i + 1), roomId })
            }),
          { i, roomId },
        ),
      ),
    )
    await host.evaluate((roomId) => {
      socket.emit('start_game', { roomId })
    }, roomId)
    await Promise.all(pages.map((p) => p.waitForSelector('#screen-role.active .vb-pilot svg')))
    const records = await Promise.all(
      pages.map((p) =>
        p.evaluate(() => ({
          ...window.received,
          allies: document.querySelector('.vb-team')?.textContent || '',
          self: G.playerName,
        })),
      ),
    )
    assert.equal(new Set(records.map((r) => r.id)).size, 1)
    assert.equal(records.filter((r) => r.family === 'parasite').length, parasiteCount)
    for (const r of records) {
      assert(r.base && r.id && r.time > 0)
      const expected = r.family === 'parasite' ? parasiteCount : 0
      assert.equal(r.count, expected)
      assert.equal(r.names, expected)
      assert.equal(!!r.allies, expected > 1)
      assert(!r.allies.includes(r.self))
    }
    for (const p of pages) {
      assert(
        await p.evaluate(
          () =>
            !['parasite_game_state_v1', 'parasite_session_v4'].some((key) => {
              const value = JSON.parse(localStorage.getItem(key) || '{}')
              return 'role' in value || 'variant' in value || 'teammates' in value
            }),
        ),
      )
    }
    await host.click('.vb-privacy')
    assert.equal(await host.locator('.vb-pilot svg').count(), 0)
    assert.equal(await second.locator('.vb-pilot svg').count(), 1)
    if (parasiteCount === 1) {
      await second.evaluate(() => {
        socket.disconnect()
      })
      await second.waitForFunction(() => !document.querySelector('.vb-pilot svg'))
      await host.waitForFunction(() => document.querySelector('.vb-time').textContent.endsWith('1s'))
      await second.evaluate(() => {
        socket.connect()
      })
      await second.waitForFunction(
        () => socket.connected && G.phase === 'role_reveal' && !GameLoading.visible,
      )
      assert.equal(await second.locator('.vb-pilot svg').count(), 0)
      assert.match(await second.locator('.vb-time').innerText(), /1s|Waiting/)
    } else {
      const takeover = await second.context().newPage()
      try {
        await takeover.goto(url)
        await second.waitForSelector('#screen-session-replaced.active')
        assert.equal(await second.locator('.vb-pilot svg,.vb-data h2').count(), 0)
        await takeover.waitForSelector('#screen-role.active .vb-privacy')
        assert.equal(await takeover.locator('.vb-privacy').textContent(), 'Show role')
        await takeover.click('.vb-privacy')
        await takeover.waitForSelector('.vb-pilot svg')
        await second.close()
        pages[1] = takeover
      } catch (error) {
        await takeover.close()
        throw error
      }
    }
    await Promise.all(pages.map((p) => p.waitForSelector('#screen-game.active:not([inert])')))
    for (const p of pages) assert.equal(await p.locator('.vb-pilot svg,.vb-data h2').count(), 0)
    console.log(
      'PASS private delivery and independent concealment for',
      count,
      'players with',
      parasiteCount,
      'infected',
    )
  } finally {
    await Promise.all(contexts.map((c) => c.close()))
  }
}

;(async () => {
  const browser = await chromium.launch()
  try {
    await round(browser, 4, 1)
    await round(browser, 5, 2)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
