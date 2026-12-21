const assert = require('node:assert/strict');
const { io } = require('socket.io-client');
const { chromium } = require('playwright');
const GameState = require('../server/core/GameState');
const SabotageSystem = require('../server/systems/SabotageSystem');
const Constants = require('../server/utils/Constants');
const { P, event, walk, pause } = require('../scripts/spatial-test-helpers');

const url = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000';

function skewInit(offsetMs) {
  return `(() => {
    const RealDate = Date;
    window.__skewOffset = ${offsetMs};
    class SkewDate extends RealDate {
      constructor(...args) {
        if (args.length === 0) super(RealDate.now() + window.__skewOffset);
        else super(...args);
      }
      static now() { return RealDate.now() + window.__skewOffset; }
    }
    window.Date = SkewDate;
    window.__notices = [];
    window.addEventListener('station-notice', (e) => window.__notices.push(e.detail));
  })();`;
}

function verifyUnitContracts() {
  const game = new GameState();
  game.initializeRoom('P1UNIT');
  const emitted = [];
  const ioStub = { to: () => ({ emit: (name, payload) => emitted.push([name, payload]) }) };
  const sys = new SabotageSystem();

  sys.triggerSabotage('P1UNIT', 'reactor', game, ioStub);
  const active = game.getState('P1UNIT').activeSabotage;
  const triggered = emitted.find(([name]) => name === 'sabotage_triggered')[1];
  const meltdown = emitted.find(([name]) => name === 'reactor_meltdown')[1];
  assert.equal(triggered.serverNow, active.startedAt);
  assert.equal(triggered.remainingMs, Constants.REACTOR_TIMER);
  assert.equal(meltdown.serverNow, active.startedAt);
  assert.equal(meltdown.remainingMs, Constants.REACTOR_TIMER);
  assert.equal(meltdown.duration, active.endsAt - active.startedAt);

  emitted.length = 0;
  sys.clearSabotage('P1UNIT', 'reactor', game, ioStub, { reason: 'fixed', fixedBy: 'Alice', assisted: true });
  assert.equal(emitted.some(([name]) => name === 'sabotage_fixed'), false);
  assert.deepEqual(emitted.find(([name]) => name === 'sabotage_cleared')[1], {
    type: 'reactor', reason: 'fixed', fixedBy: 'Alice', assisted: true,
  });
  assert.deepEqual(emitted.find(([name]) => name === 'reactor_stabilized')[1], { reason: 'fixed' });

  sys.cooldowns.set('P1UNIT', 0);
  sys.triggerSabotage('P1UNIT', 'doors', game, ioStub);
  emitted.length = 0;
  sys.clearSabotage('P1UNIT', 'doors', game, ioStub, { reason: 'expired' });
  assert.deepEqual(emitted.find(([name]) => name === 'sabotage_cleared')[1], {
    type: 'doors', reason: 'expired',
  });
  assert.deepEqual(emitted.find(([name]) => name === 'doors_unlocked')[1], { reason: 'expired' });

  sys.cooldowns.set('P1UNIT', 0);
  sys.triggerSabotage('P1UNIT', 'lights', game, ioStub);
  emitted.length = 0;
  sys.clearSabotage('P1UNIT', 'lights', game, ioStub, { reason: 'reset' });
  assert.deepEqual(emitted.find(([name]) => name === 'sabotage_cleared')[1], {
    type: 'lights', reason: 'reset',
  });
  console.log('PASS unit sabotage payload and reason contracts');
}

async function createRoom(browser, prefix, errors) {
  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
  await ctxA.addInitScript(skewInit(-300000));
  await ctxB.addInitScript(skewInit(+300000));

  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();
  for (const [label, page] of [['A', pageA], ['B', pageB]]) {
    page.on('pageerror', (e) => errors.push(`${prefix}:${label}:pageerror:${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${prefix}:${label}:console:${m.text()}`); });
  }

  await Promise.all([
    pageA.goto(url, { waitUntil: 'domcontentloaded' }),
    pageB.goto(url, { waitUntil: 'domcontentloaded' }),
  ]);
  await Promise.all([
    pageA.waitForFunction(() => socket.connected && !loading.visible && window.crewSprite),
    pageB.waitForFunction(() => socket.connected && !loading.visible && window.crewSprite),
  ]);

  const roomInfoA = await pageA.evaluate(async (name) => {
    const done = new Promise((res) => socket.once('room_created', res));
    socket.emit('create_room', { playerName: name, settings: { mapId: 'station_core', maxPlayers: 4, taskCount: 3, enableRoleVariants: false } });
    return done;
  }, prefix + 'A');
  const roomId = roomInfoA.roomId;

  const roomInfoB = await pageB.evaluate(async ({ rid, name }) => {
    const done = new Promise((res) => socket.once('room_joined', res));
    socket.emit('join_room', { roomId: rid, playerName: name });
    return done;
  }, { rid: roomId, name: prefix + 'B' });

  const botSockets = [];
  const players = [
    { kind: 'browser', page: pageA, playerId: roomInfoA.playerId, name: prefix + 'A' },
    { kind: 'browser', page: pageB, playerId: roomInfoB.playerId, name: prefix + 'B' },
  ];
  for (let i = 0; i < 2; i++) {
    const s = io(url, { transports: ['websocket'] });
    botSockets.push(s);
    await event(s, 'connect');
    const joined = event(s, 'room_joined');
    s.emit('join_room', { roomId, playerName: `${prefix}Bot${i}` });
    const data = await joined;
    players.push({ kind: 'bot', socket: s, playerId: data.playerId, name: `${prefix}Bot${i}` });
  }

  const startPromises = players.map((p) =>
    p.kind === 'browser'
      ? p.page.evaluate(() => new Promise((res) => socket.once('role_assigned', res)))
      : event(p.socket, 'role_assigned'),
  );
  const gameplayPromises = players.map((p) =>
    p.kind === 'browser'
      ? p.page.evaluate(() => new Promise((res) => {
          const onPhase = (d) => {
            if (d?.phase !== 'gameplay') return;
            socket.off('phase_changed', onPhase);
            res(d);
          };
          socket.on('phase_changed', onPhase);
        }))
      : event(p.socket, 'phase_changed', (d) => d.phase === 'gameplay'),
  );
  await pageA.evaluate((rid) => socket.emit('start_game', { roomId: rid }), roomId);
  const roles = await Promise.all(startPromises);
  await Promise.all(gameplayPromises);
  roles.forEach((r, i) => { players[i].role = r.role; });

  await Promise.all([pageA, pageB].map((p) => p.waitForFunction(() => G.phase === 'gameplay')));
  await pause(150);

  return {
    roomId, ctxA, ctxB, pageA, pageB, botSockets, players,
    async walkTo(player, room, point) {
      if (player.kind === 'bot') return walk(player.socket, roomId, player.playerId, room, point);
      return player.page.evaluate(async ({ rid, pid, roomName, pt }) => {
        const done = new Promise((res, rej) => {
          const timer = setTimeout(() => {
            socket.off('room_walk', onOk);
            socket.off('room_walk_rejected', onBad);
            rej(new Error('walk timeout'));
          }, 12000);
          const onOk = (d) => {
            if (d.playerId !== pid) return;
            clearTimeout(timer);
            socket.off('room_walk', onOk);
            socket.off('room_walk_rejected', onBad);
            setTimeout(() => res(d.to), Math.max(0, (d.duration || 0) + 120));
          };
          const onBad = (d) => {
            clearTimeout(timer);
            socket.off('room_walk', onOk);
            socket.off('room_walk_rejected', onBad);
            rej(new Error(d?.message || 'walk rejected'));
          };
          socket.on('room_walk', onOk);
          socket.on('room_walk_rejected', onBad);
        });
        socket.emit('walk_in_room', { roomId: rid, playerId: pid, room: roomName, point: pt });
        return done;
      }, { rid: roomId, pid: player.playerId, roomName: room, pt: point });
    },
    async travel(player, targetRoom) {
      if (player.kind === 'bot') {
        const done = event(player.socket, 'move_completed', (d) => d.room === targetRoom, 10000);
        const curRoom = 'Lab';
        await walk(player.socket, roomId, player.playerId, curRoom, P.actionPoint(P.layout(curRoom, 'station_core'), 'exit', targetRoom));
        player.socket.emit('move_to_room', { roomId, playerId: player.playerId, targetRoom });
        await done;
        return;
      }
      await this.walkTo(player, 'Lab', P.actionPoint(P.layout('Lab', 'station_core'), 'exit', targetRoom));
      await player.page.evaluate(async ({ rid, pid, to }) => {
        const done = new Promise((res) => socket.once('move_completed', res));
        socket.emit('move_to_room', { roomId: rid, playerId: pid, targetRoom: to });
        return done;
      }, { rid: roomId, pid: player.playerId, to: targetRoom });
    },
    async emit(player, evt, data = {}) {
      const payload = { roomId, playerId: player.playerId, ...data };
      if (player.kind === 'bot') player.socket.emit(evt, payload);
      else await player.page.evaluate(([name, body]) => socket.emit(name, body), [evt, payload]);
    },
    async clearNotices() {
      await Promise.all([pageA, pageB].map((p) => p.evaluate(() => { window.__notices.length = 0; })));
    },
    async getNotices() {
      return {
        A: await pageA.evaluate(() => [...window.__notices]),
        B: await pageB.evaluate(() => [...window.__notices]),
      };
    },
    async close() {
      botSockets.forEach((s) => s.disconnect());
      await ctxA.close();
      await ctxB.close();
    },
  };
}

async function run() {
  verifyUnitContracts();
  const browser = await chromium.launch();
  const errors = [];
  try {
    // --- Scenario 1 & 2: Clock skew + reconnect + solo repair ---
    const r1 = await createRoom(browser, 'R1', errors);
    try {
      const parasite = r1.players.find((p) => p.role === 'parasite');
      const repairer = r1.players.find((p) => p.role === 'human');
      await r1.walkTo(parasite, 'Lab', P.actionPoint(P.layout('Lab', 'station_core'), 'sabotage'));
      await r1.travel(repairer, 'Reactor');
      await r1.walkTo(repairer, 'Reactor', P.actionPoint(P.layout('Reactor', 'station_core'), 'fix'));

      await r1.clearNotices();
      const meltdownA = r1.pageA.waitForSelector('#reactor-countdown:not(.hidden)');
      const meltdownB = r1.pageB.waitForSelector('#reactor-countdown:not(.hidden)');
      await r1.emit(parasite, 'trigger_sabotage', { sabotageType: 'reactor' });
      await Promise.all([meltdownA, meltdownB]);
      await pause(300);

      const parseSec = async (page) => Number((await page.textContent('#reactor-countdown-num')).trim());
      const secA1 = await parseSec(r1.pageA);
      const secB1 = await parseSec(r1.pageB);
      assert(secA1 >= 41 && secA1 <= 45, `Client A (-5m skew) countdown out of range: ${secA1}`);
      assert(secB1 >= 41 && secB1 <= 45, `Client B (+5m skew) countdown out of range: ${secB1}`);
      assert(Math.abs(secA1 - secB1) <= 1, `Skewed countdowns diverged: A=${secA1}, B=${secB1}`);

      // Shift Client A clock by another -10 min mid-countdown; monotonic clock must ignore it.
      await r1.pageA.evaluate(() => { window.__skewOffset -= 600000; });
      await pause(400);
      const secA2 = await parseSec(r1.pageA);
      assert(secA2 <= secA1 && secA2 >= 40, `Mid-countdown clock jump corrupted timer: ${secA2}`);

      // Reload Client B (+5m skew) to test reconnect_success recovery.
      await r1.pageB.reload({ waitUntil: 'domcontentloaded' });
      await r1.pageB.waitForFunction(() => G.phase === 'gameplay' && G.activeSabotage?.type === 'reactor', { timeout: 10000 });
      await r1.pageB.waitForSelector('#reactor-countdown:not(.hidden)', { timeout: 5000 });
      await pause(300);
      const secA3 = await parseSec(r1.pageA);
      const secB3 = await parseSec(r1.pageB);
      assert(Math.abs(secA3 - secB3) <= 2, `After reconnect, skewed countdowns diverged: A=${secA3}, B=${secB3}`);
      console.log(`PASS reactor clock sync (-5m=${secA1}s, +5m=${secB1}s, mid-jump=${secA2}s, post-reconnect A=${secA3}s/B=${secB3}s)`);

      // Solo repair
      await r1.clearNotices();
      await r1.emit(repairer, 'fix_sabotage', { sabotageType: 'reactor' });
      await r1.pageA.waitForFunction(() => !G.activeSabotage, { timeout: 10000 });
      await r1.pageB.waitForFunction(() => !G.activeSabotage, { timeout: 10000 });
      await pause(400);

      const soloNotices = await r1.getNotices();
      for (const [k, list] of Object.entries(soloNotices)) {
        assert.equal(list.length, 1, `Client ${k} expected exactly 1 notice on solo repair, got: ${JSON.stringify(list)}`);
        assert.equal(list[0].type, 'success');
        assert.match(list[0].msg, new RegExp(`^Reactor stabilized by ${repairer.name}$`));
      }
      for (const page of [r1.pageA, r1.pageB]) {
        const state = await page.evaluate(() => ({
          active: G.activeSabotage,
          repairing: G.isRepairing,
          countdownHidden: document.getElementById('reactor-countdown').classList.contains('hidden'),
          emergency: document.getElementById('screen-game').dataset.emergency,
          feedback: document.getElementById('action-feedback').textContent.trim(),
        }));
        assert.equal(state.active, null);
        assert.equal(Boolean(state.repairing), false);
        assert.equal(state.countdownHidden, true);
        assert.equal(state.emergency, '');
        assert(!/MELTDOWN/i.test(state.feedback), `Stale alarm lingered in action-feedback: ${state.feedback}`);
      }
      console.log('PASS solo repair single accurate notification and full cleanup');
    } finally {
      await r1.close();
    }

    // --- Scenario 3: Assisted (team) repair ---
    const r2 = await createRoom(browser, 'R2', errors);
    try {
      const parasite = r2.players.find((p) => p.role === 'parasite');
      const [h1, h2] = r2.players.filter((p) => p.role === 'human');
      const lab = P.layout('Lab', 'station_core');
      await r2.walkTo(parasite, 'Lab', P.actionPoint(lab, 'sabotage'));
      await r2.walkTo(h1, 'Lab', P.actionPoint(lab, 'fix'));
      await r2.walkTo(h2, 'Lab', P.actionPoint(lab, 'fix'));

      await r2.emit(parasite, 'trigger_sabotage', { sabotageType: 'lights' });
      await Promise.all([r2.pageA, r2.pageB].map((p) => p.waitForFunction(() => G.activeSabotage?.type === 'lights')));
      await r2.clearNotices();

      await Promise.all([r2.emit(h1, 'fix_sabotage', { sabotageType: 'lights' }), r2.emit(h2, 'fix_sabotage', { sabotageType: 'lights' })]);
      await Promise.all([r2.pageA, r2.pageB].map((p) => p.waitForFunction(() => !G.activeSabotage, { timeout: 10000 })));
      await pause(400);

      const teamNotices = await r2.getNotices();
      for (const [k, list] of Object.entries(teamNotices)) {
        assert.equal(list.length, 1, `Client ${k} expected exactly 1 notice on team repair, got: ${JSON.stringify(list)}`);
        assert.match(list[0].msg, /^Lights fixed by .+ \(team repair\)$/);
      }
      console.log('PASS assisted/team repair single accurate notification');
    } finally {
      await r2.close();
    }

    // --- Scenario 4: Auto-expiration of doors sabotage (10s real timer) ---
    const r3 = await createRoom(browser, 'R3', errors);
    try {
      const parasite = r3.players.find((p) => p.role === 'parasite');
      await r3.walkTo(parasite, 'Lab', P.actionPoint(P.layout('Lab', 'station_core'), 'sabotage'));
      await r3.emit(parasite, 'trigger_sabotage', { sabotageType: 'doors' });
      await Promise.all([r3.pageA, r3.pageB].map((p) => p.waitForFunction(() => G.activeSabotage?.type === 'doors')));
      await r3.clearNotices();

      await Promise.all([r3.pageA, r3.pageB].map((p) => p.waitForFunction(() => !G.activeSabotage, { timeout: 14000 })));
      await pause(400);

      const expNotices = await r3.getNotices();
      for (const [k, list] of Object.entries(expNotices)) {
        assert.equal(list.length, 1, `Client ${k} expected exactly 1 notice on auto-expiry, got: ${JSON.stringify(list)}`);
        assert.equal(list[0].type, 'info');
        assert.equal(list[0].msg, 'Doors unlocked automatically');
        assert(!/fixed/i.test(list[0].msg), `Auto-expiry must never say fixed: ${list[0].msg}`);
      }
      for (const page of [r3.pageA, r3.pageB]) {
        const locked = await page.evaluate(() => Object.values(G.doors).some(Boolean));
        assert.equal(locked, false, 'Doors must all be unlocked after expiry');
      }
      console.log('PASS doors automatic expiration sends single neutral notification');

      // Verify legacy fixture shape { type: 'reactor', name: 'Reactor' } never throws.
      const fixtureCheck = await r3.pageA.evaluate(() => {
        G.activeSabotage = { type: 'reactor', name: 'Reactor' };
        updateSabotageBanner();
        startReactorCountdown(remainingFromServer(G.activeSabotage, 0));
        return {
          banner: document.getElementById('sabotage-text')?.textContent || '',
          hidden: document.getElementById('reactor-countdown')?.classList.contains('hidden'),
        };
      });
      assert.match(fixtureCheck.banner, /Reactor/);
      assert.equal(fixtureCheck.hidden, true);
      console.log('PASS fixture compatibility without remainingMs/endsAt');

      // Verify reactor_exploded + game_over stops countdown and emits zero "fixed" alerts.
      await r3.clearNotices();
      const explodedState = await r3.pageA.evaluate(() => {
        G.phase = 'gameplay';
        G.activeSabotage = { type: 'reactor', name: 'Reactor Meltdown' };
        G.lastSabotageAlarmText = 'REACTOR MELTDOWN - Fix immediately!';
        startReactorCountdown(30000);
        socket.listeners('reactor_exploded').forEach((fn) => fn());
        socket.listeners('game_over').forEach((fn) => fn({ winner: 'parasites', reason: 'Reactor exploded!', players: [], timeline: [] }));
        return {
          active: G.activeSabotage,
          interval: G.reactorCountdownInterval,
          hidden: document.getElementById('reactor-countdown')?.classList.contains('hidden'),
          notices: [...window.__notices],
        };
      });
      assert.equal(explodedState.interval, null);
      assert.equal(explodedState.hidden, true);
      assert.equal(explodedState.notices.some((n) => /fixed|stabilized|restored/i.test(n.msg)), false);
      console.log('PASS reactor_exploded stops countdown without spurious fixed alert');
    } finally {
      await r3.close();
    }

    assert.deepEqual(errors, [], `Browser errors: ${errors.join(' | ')}`);
    console.log('ALL SABOTAGE CHECKS PASSED');
  } finally {
    await browser.close();
  }
}

run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
