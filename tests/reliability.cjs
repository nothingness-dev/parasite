const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { mkdtemp, rm } = require('node:fs/promises');
const { createServer } = require('node:net');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { io } = require('socket.io-client');
const { chromium } = require('playwright');
const ChatReceipts = require('../server/core/ChatReceipts');
const PersistenceManager = require('../server/PersistenceManager');
const { P, event, walk, pause } = require('../scripts/spatial-test-helpers');

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise((r) => probe.close(r));
  return port;
}

async function startServer(dataDir, port) {
  const url = `http://127.0.0.1:${port}`;
  const proc = spawn(process.execPath, ['server.js'], {
    cwd: join(__dirname, '..'),
    env: { ...process.env, PORT: String(port), PARASITE_WORKERS: '1', PARASITE_DATA_DIR: dataDir },
    stdio: ['ignore', 'ignore', 'inherit'],
    windowsHide: true,
  });
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline && proc.exitCode === null) {
    const ok = await fetch(url, { signal: AbortSignal.timeout(500) }).then((r) => r.ok).catch(() => false);
    if (ok) return { proc, url };
    await delay(100);
  }
  proc.kill();
  throw new Error('Test server failed to start');
}

async function stopServer(proc) {
  if (proc && proc.exitCode === null && proc.signalCode === null) {
    const exited = once(proc, 'exit');
    proc.kill();
    await exited;
  }
}

function testUnitChatReceipts() {
  const state = {};
  const h = ChatReceipts.receipts(state, 'p1', 'crew');
  for (let i = 0; i < 140; i++) ChatReceipts.remember(h, `m${i}`, 2);
  const exported = ChatReceipts.exportReceipts(state);
  assert.equal(exported['crew:p1'].length, 128, 'Receipts must stay bounded to 128');
  assert.equal(exported['crew:p1'][0][0], 'm12');
  assert.equal(exported['crew:p1'][127][0], 'm139');

  const restoredState = {};
  ChatReceipts.importReceipts(restoredState, {
    ...exported,
    'bad:key': [['x', 1]],
    'ghost:p2': [['ok', 1], ['badCount', 0], ['badType', '1'], ['tooLong', -2]],
  });
  assert.equal(ChatReceipts.receipts(restoredState, 'p1', 'crew').get('m139'), 2);
  assert.equal(ChatReceipts.receipts(restoredState, 'p1', 'crew').has('m0'), false);
  assert.equal(ChatReceipts.receipts(restoredState, 'p2', 'ghost').get('ok'), 1);
  assert.equal(ChatReceipts.receipts(restoredState, 'p2', 'ghost').size, 1);

  const pm = new PersistenceManager();
  assert.ok(pm.serialize);
  console.log('PASS unit ChatReceipts bounded export/import');
}

async function connectSocket(url) {
  const s = io(url, { transports: ['websocket'], reconnection: false });
  await event(s, 'connect', () => true, 5000);
  return s;
}

async function createLiveRoom(url, settings = {}) {
  const sockets = [];
  const host = await connectSocket(url);
  sockets.push(host);
  const created = event(host, 'room_created');
  host.emit('create_room', { playerName: 'Host', settings: { mapId: 'station_core', enableRoleVariants: false, ...settings } });
  const c = await created;
  const crew = [{ socket: host, playerId: c.playerId, name: 'Host' }];
  for (let i = 1; i < 4; i++) {
    const s = await connectSocket(url);
    sockets.push(s);
    const joined = event(s, 'room_joined');
    s.emit('join_room', { roomId: c.roomId, playerName: `Crew${i}` });
    const j = await joined;
    crew.push({ socket: s, playerId: j.playerId, name: `Crew${i}` });
  }
  return { roomId: c.roomId, crew, sockets };
}

async function startRound(room) {
  const rolesP = room.crew.map((p) => event(p.socket, 'role_assigned').then((d) => Object.assign(p, d)));
  const liveP = room.crew.map((p) => event(p.socket, 'phase_changed', (d) => d.phase === 'gameplay'));
  room.crew[0].socket.emit('start_game', { roomId: room.roomId });
  await Promise.all(rolesP);
  await Promise.all(liveP);
  await pause(120);
}

async function run() {
  testUnitChatReceipts();
  const dataDir = await mkdtemp(join(tmpdir(), 'parasite-reliability-'));
  const port = await freePort();
  let srv = await startServer(dataDir, port);
  const browser = await chromium.launch();
  const errors = [];

  try {
    // --- Scenario A: Malformed null/undefined payloads + late task submit + stale disconnect race ---
    {
      const room = await createLiveRoom(srv.url);
      try {
        const s = room.crew[0].socket;
        for (const name of ['create_room', 'join_room', 'start_game', 'move_to_room', 'vent_move', 'medic_protect', 'inspect_room', 'use_camera', 'clean_body', 'kill_player', 'report_body', 'call_emergency', 'start_task', 'submit_task_early', 'fix_sabotage', 'trigger_sabotage', 'submit_vote']) {
          const errP = event(s, 'error', () => true, 3000);
          s.emit(name, null);
          const err = await errP;
          assert(!/Cannot destructure/i.test(err.message), `${name} threw destructure error: ${err.message}`);
        }
        console.log('PASS malformed null payloads rejected cleanly without destructure TypeErrors');

        await startRound(room);
        const human = room.crew.find((p) => p.role === 'human');
        const task = human.tasks.find((t) => t.room === 'Lab') || human.tasks[0];
        if (task.room === 'Lab') {
          await walk(human.socket, room.roomId, human.playerId, 'Lab', P.taskPoint(P.layout('Lab', 'station_core'), task));
          const startedP = event(human.socket, 'task_started');
          human.socket.emit('start_task', { roomId: room.roomId, playerId: human.playerId, taskId: task.id });
          const started = await startedP;
          const cancelledP = event(human.socket, 'task_interrupted');
          human.socket.emit('cancel_task', { roomId: room.roomId, playerId: human.playerId, taskId: task.id });
          await cancelledP;
          const lateErrP = event(human.socket, 'error');
          human.socket.emit('submit_task_early', { roomId: room.roomId, playerId: human.playerId, taskId: task.id, attempt: started.attempt.id, answer: [0] });
          assert.match((await lateErrP).message, /not in progress/i);
          console.log('PASS late submit_task_early after cancel rejected cleanly');
        }

        // Delayed old-socket disconnect race after handover
        const victim = room.crew.find((p) => p !== human);
        const oldSocket = victim.socket;
        const newSocket = await connectSocket(srv.url);
        room.sockets.push(newSocket);
        const replacedP = event(oldSocket, 'session_replaced');
        const reconP = event(newSocket, 'reconnect_success');
        const peerReconP = event(human.socket, 'player_reconnected', (d) => d.playerId === victim.playerId);
        newSocket.emit('attempt_reconnect', { roomId: room.roomId, playerId: victim.playerId });
        await replacedP;
        await reconP;
        const peerRecon = await peerReconP;
        assert.ok(peerRecon.hostId, 'player_reconnected must include authoritative hostId');

        let falseDisconnect = false;
        const watchDc = (d) => { if (d.playerId === victim.playerId) falseDisconnect = true; };
        human.socket.on('player_disconnected', watchDc);
        oldSocket.disconnect();
        await pause(250);
        human.socket.off('player_disconnected', watchDc);
        assert.equal(falseDisconnect, false, 'Stale old-socket disconnect must not mark player disconnected');
        console.log('PASS delayed old-socket disconnect does not disturb active rebound session');
      } finally {
        room.sockets.forEach((s) => s.disconnect());
      }
    }

    // --- Scenario B: Disconnect & reconnect during voting (no dup vote, no dup roster, ballotId: null rejected) ---
    {
      const room = await createLiveRoom(srv.url, { meetingDuration: 1000, votingDuration: 20000, anonymousVoting: false });
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
      try {
        await startRound(room);
        const host = room.crew[0];
        const human = room.crew.find((p) => p.role === 'human' && p !== host);
        const page = await ctx.newPage();
        page.on('pageerror', (e) => errors.push(e.message));
        await page.goto(srv.url, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => socket.connected && !loading.visible);

        // Hand over human socket into real browser tab
        const replaced = event(human.socket, 'session_replaced');
        await page.evaluate(async ({ rid, pid }) => {
          localStorage.setItem('parasite_session_v4', JSON.stringify({ roomId: rid, playerId: pid }));
          const done = new Promise((res) => socket.once('reconnect_success', res));
          socket.emit('attempt_reconnect', { roomId: rid, playerId: pid });
          return done;
        }, { rid: room.roomId, pid: human.playerId });
        await replaced;
        await page.waitForFunction(() => G.phase === 'gameplay');

        // Start meeting -> voting
        await walk(host.socket, room.roomId, host.playerId, 'Lab', P.actionPoint(P.layout('Lab', 'station_core'), 'meeting'));
        const votingP = event(host.socket, 'voting_started');
        host.socket.emit('call_emergency', { roomId: room.roomId, playerId: host.playerId });
        const votingData = await votingP;
        await page.waitForSelector('#screen-voting.active');

        // Browser votes skip via real UI flow
        const voteUpdateP = event(host.socket, 'vote_update', (d) => d.votedCount === 1);
        await page.evaluate((bid) => socket.emit('submit_vote', { roomId: G.roomId, playerId: G.playerId, votedPlayerId: 'skip', ballotId: bid }), votingData.ballotId);
        await voteUpdateP;

        // Reload tab to simulate disconnect + reconnect mid-vote
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => G.phase === 'voting' && G.hasVoted === true, { timeout: 10000 });
        const check = await page.evaluate(() => ({
          hasVoted: G.hasVoted,
          votePending: G.votePending,
          rosterCount: G.players.filter((p) => p.id === G.playerId).length,
          ballotId: G.ballotId,
        }));
        assert.equal(check.hasVoted, true);
        assert.equal(check.votePending, false);
        assert.equal(check.rosterCount, 1);
        assert.equal(check.ballotId, votingData.ballotId);

        // Try duplicate vote, ballotId: null, and stale ballotId
        for (const [label, bid, pattern] of [
          ['duplicate', votingData.ballotId, /Already voted/i],
          ['null ballotId', null, /Voting ended/i],
          ['stale ballotId', votingData.ballotId - 1, /Voting ended/i],
        ]) {
          const errMsg = await page.evaluate(async ({ targetBid }) => {
            const p = new Promise((res) => socket.once('error', (e) => res(e.message)));
            socket.emit('submit_vote', { roomId: G.roomId, playerId: G.playerId, votedPlayerId: 'skip', ballotId: targetBid });
            return p;
          }, { targetBid: bid });
          assert.match(errMsg, pattern, `Expected ${label} error`);
        }
        // Finish vote cleanly to verify exact tally (only 1 vote from browser)
        let lastCount = 1;
        host.socket.on('vote_update', (d) => { lastCount = d.votedCount; });
        const resultsP = event(host.socket, 'voting_results');
        for (const other of room.crew.filter((p) => p !== human)) {
          other.socket.emit('submit_vote', { roomId: room.roomId, playerId: other.playerId, votedPlayerId: 'skip', ballotId: votingData.ballotId });
        }
        const results = await resultsP;
        assert.equal(results.votes.skip, 4);
        assert.equal(lastCount, 4);
        console.log('PASS voting disconnect/reconnect keeps hasVoted, prevents dup/null/stale votes and dup roster');
      } finally {
        await ctx.close();
        room.sockets.forEach((s) => s.disconnect());
      }
    }

    // --- Scenario C: Co-op repair disconnect preserves partner progress & unlocks reconnecting UI ---
    {
      const room = await createLiveRoom(srv.url);
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
      try {
        await startRound(room);
        const parasite = room.crew.find((p) => p.role === 'parasite');
        const [hA, hB] = room.crew.filter((p) => p.role === 'human');
        const lab = P.layout('Lab', 'station_core');
        await Promise.all([
          walk(parasite.socket, room.roomId, parasite.playerId, 'Lab', P.actionPoint(lab, 'sabotage')),
          walk(hA.socket, room.roomId, hA.playerId, 'Lab', P.actionPoint(lab, 'fix')),
          walk(hB.socket, room.roomId, hB.playerId, 'Lab', P.actionPoint(lab, 'fix')),
        ]);

        // Hand over hA to browser tab
        const page = await ctx.newPage();
        page.on('pageerror', (e) => errors.push(e.message));
        await page.goto(srv.url, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => socket.connected && !loading.visible);
        await page.evaluate(async ({ rid, pid }) => {
          localStorage.setItem('parasite_session_v4', JSON.stringify({ roomId: rid, playerId: pid }));
          const done = new Promise((res) => socket.once('reconnect_success', res));
          socket.emit('attempt_reconnect', { roomId: rid, playerId: pid });
          return done;
        }, { rid: room.roomId, pid: hA.playerId });
        await page.waitForFunction(() => G.phase === 'gameplay');

        const trig = event(hB.socket, 'sabotage_triggered');
        parasite.socket.emit('trigger_sabotage', { roomId: room.roomId, playerId: parasite.playerId, sabotageType: 'lights' });
        await trig;
        await page.waitForFunction(() => G.activeSabotage?.type === 'lights');

        const assistedP = event(hB.socket, 'fix_progress_update', (d) => d.assisted && d.progress >= 20);
        const startA = page.waitForFunction(() => G.isRepairing === true);
        await page.evaluate(() => socket.emit('fix_sabotage', { roomId: G.roomId, playerId: G.playerId, sabotageType: 'lights' }));
        hB.socket.emit('fix_sabotage', { roomId: room.roomId, playerId: hB.playerId, sabotageType: 'lights' });
        await startA;
        const beforeDc = await assistedP;
        const disconnectAt = Date.now();

        // Reload browser tab (disconnects hA mid-repair)
        const soloTickP = event(hB.socket, 'fix_progress_update', (d) => !d.assisted && d.rate === 1);
        const doneB = event(hB.socket, 'fix_completed');
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => G.phase === 'gameplay', { timeout: 10000 });
        const afterDc = await soloTickP;
        assert.ok(afterDc.progress >= beforeDc.progress, `Partner progress regressed: ${beforeDc.progress} -> ${afterDc.progress}`);
        await doneB;
        const remainingTime = Date.now() - disconnectAt;
        assert.ok(remainingTime < 3600, `Partner lost progress; took ${remainingTime}ms after disconnect`);

        const stateA = await page.evaluate(() => ({
          isRepairing: Boolean(G.isRepairing),
          fixProgressHidden: !document.getElementById('fix-progress') || getComputedStyle(document.getElementById('fix-progress')).display === 'none',
        }));
        assert.equal(stateA.isRepairing, false, 'Reconnected operator must not remain stuck repairing');
        assert.equal(stateA.fixProgressHidden, true, 'Fix progress bar must stay hidden after reconnect');
        console.log(`PASS co-op repair disconnect preserved partner work (${Math.round(beforeDc.progress)}% -> ${Math.round(afterDc.progress)}%, finished in ${remainingTime}ms) and unlocked reconnected client`);
      } finally {
        await ctx.close();
        room.sockets.forEach((s) => s.disconnect());
      }
    }

    // --- Scenario D: Host migration via leave_room + ChatReceipts surviving server restart ---
    {
      const room = await createLiveRoom(srv.url);
      try {
        const [oldHost, newHost, p3, p4] = room.crew;
        const leftP = event(newHost.socket, 'player_left', (d) => d.playerId === oldHost.playerId);
        oldHost.socket.emit('leave_room');
        const left = await leftP;
        assert.equal(left.hostId, newHost.playerId, 'Next player must become host on leave_room');

        // Start a round with a fresh replacement player and persist chat receipt across restart
        const p5 = await connectSocket(srv.url);
        room.sockets.push(p5);
        const joined5 = event(p5, 'room_joined');
        p5.emit('join_room', { roomId: room.roomId, playerName: 'Crew5' });
        const j5 = await joined5;
        const remaining = [newHost, p3, p4, { socket: p5, playerId: j5.playerId, name: 'Crew5' }];

        // Restart server before starting round to confirm state.hostId persisted on leave_room!
        room.sockets.forEach((s) => s.disconnect());
        await pause(1200);
        await stopServer(srv.proc);
        srv = await startServer(dataDir, port);

        const reconSockets = [];
        for (const p of remaining) {
          const s = await connectSocket(srv.url);
          reconSockets.push(s);
          const ok = event(s, 'reconnect_success');
          s.emit('attempt_reconnect', { roomId: room.roomId, playerId: p.playerId });
          p.recon = await ok;
          p.socket = s;
        }
        try {
          assert.equal(remaining[0].recon.hostId, newHost.playerId, 'Migrated hostId must survive server restart');
          const updP = event(remaining[0].socket, 'room_settings_updated');
          remaining[0].socket.emit('update_room_settings', { roomId: room.roomId, settings: { taskCount: 4 } });
          assert.equal((await updP).settings.taskCount, 4);
          console.log('PASS leave_room host migration persisted across server restart');

          // Start round and test ChatReceipts persistence across restart
          const liveP = remaining.map((p) => event(p.socket, 'phase_changed', (d) => d.phase === 'gameplay'));
          remaining[0].socket.emit('start_game', { roomId: room.roomId });
          await Promise.all(liveP);
          await pause(100);

          const msgId = 'persist-receipt-1';
          let receivedCount = 0;
          remaining[1].socket.on('chat_message', (m) => { if (m.clientMessageId === msgId) receivedCount++; });
          const delivered1 = event(remaining[0].socket, 'chat_delivered', (d) => d.clientMessageId === msgId);
          remaining[0].socket.emit('chat_message', { roomId: room.roomId, playerId: remaining[0].playerId, message: 'Persist check', clientMessageId: msgId });
          await delivered1;
          await pause(1200); // Allow debounced save to flush

          reconSockets.forEach((s) => s.disconnect());
          await stopServer(srv.proc);
          srv = await startServer(dataDir, port);

          const afterSockets = [];
          for (const p of remaining) {
            const s = await connectSocket(srv.url);
            afterSockets.push(s);
            const ok = event(s, 'reconnect_success');
            s.emit('attempt_reconnect', { roomId: room.roomId, playerId: p.playerId });
            await ok;
            p.socket = s;
          }
          try {
            let duplicateDelivered = false;
            remaining[1].socket.on('chat_message', (m) => { if (m.clientMessageId === msgId) duplicateDelivered = true; });
            const delivered2 = event(remaining[0].socket, 'chat_delivered', (d) => d.clientMessageId === msgId);
            remaining[0].socket.emit('chat_message', { roomId: room.roomId, playerId: remaining[0].playerId, message: 'Persist check', clientMessageId: msgId });
            await delivered2;
            await pause(250);
            assert.equal(duplicateDelivered, false, 'Retried message must not redeliver after server restart');
            console.log('PASS ChatReceipts persisted across server restart (no duplicate delivery)');
          } finally {
            afterSockets.forEach((s) => s.disconnect());
          }
        } finally {
          reconSockets.forEach((s) => s.disconnect());
        }
      } finally {
        room.sockets.forEach((s) => s.disconnect());
      }
    }

    assert.deepEqual(errors, [], `Browser errors: ${errors.join(' | ')}`);
    console.log('ALL MULTIPLAYER RELIABILITY CHECKS PASSED');
  } finally {
    await browser.close();
    await stopServer(srv.proc);
    await rm(dataDir, { recursive: true, force: true });
  }
}

run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
