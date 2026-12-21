const assert = require('node:assert/strict');
const { io } = require('socket.io-client');
const { chromium } = require('playwright');
const P = require('../public/js/room-paths');
const { event, walk, pause } = require('../scripts/spatial-test-helpers');

const url = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000';

function skewInit(offsetMs) {
  return `(() => {
    const RealDate = Date;
    const shift = ${offsetMs};
    class SkewDate extends RealDate {
      constructor(...args) {
        if (args.length === 0) super(RealDate.now() + shift);
        else super(...args);
      }
      static now() { return RealDate.now() + shift; }
    }
    window.Date = SkewDate;
  })();`;
}

function testGeometryAndFrameRates() {
  const rates = [30, 60, 90, 120, 144];
  const speedSummary = {};

  for (const mapId of ['station_core', 'outpost_ring']) {
    const scene = P.layout('Lab', mapId);
    const origin = P.project(scene, { x: 600, y: 348 });

    // Diagonal speed equals cardinal speed
    const cardinal = P.steer(scene, origin, { x: 1, y: 0 }, 0);
    for (const dir of [{ x: 1, y: 1 }, { x: -1, y: 1 }, { x: 1, y: -1 }, { x: -1, y: -1 }]) {
      const diag = P.steer(scene, origin, dir, 0);
      assert(Math.abs(P.length(diag.path) - P.length(cardinal.path)) < 1e-6);
      assert(Math.abs(diag.duration - cardinal.duration) < 1e-6);
    }

    // Fixed-path traversal across 30/60/90/120/144 Hz stays identical
    const goal = P.project(scene, { x: 960, y: 348 });
    const motion = P.plan(scene, origin, goal, 0, true);
    const totalLen = P.length(motion.path);
    const perRate = {};
    for (const hz of rates) {
      const dt = 1000 / hz;
      let t = 0;
      let prev = P.sample(motion, 0);
      let traveled = 0;
      while (t < motion.duration) {
        t = Math.min(motion.duration, t + dt);
        const cur = P.sample(motion, t);
        assert(P.pointValid(scene, cur), `${mapId} invalid point at ${hz}Hz t=${t}`);
        traveled += P.distance(prev, cur);
        prev = cur;
      }
      assert(Math.abs(traveled - totalLen) < 0.05, `${mapId} drift at ${hz}Hz: ${traveled} vs ${totalLen}`);
      assert(P.distance(prev, motion.to) < 1e-4, `${mapId} endpoint mismatch at ${hz}Hz`);
      perRate[hz + 'Hz'] = Number((traveled / motion.duration).toFixed(4));
    }
    speedSummary[mapId] = perRate;
  }

  // Tangential sliding on station_core 45-deg chamfer and outpost_ring rounded corner
  const core = P.layout('Lab', 'station_core');
  for (const dir of [{ x: -1, y: -0.3 }, { x: -0.3, y: -1 }]) {
    const start = P.project(core, { x: 68, y: 72 });
    const slide = P.steer(core, start, dir, 0);
    assert(P.length(slide.path) > 15, `station_core chamfer snagged for ${JSON.stringify(dir)}: ${P.length(slide.path)}`);
    assert(slide.path.slice(1).every((pt, i) => P.segmentClear(core, slide.path[i], pt)));
  }

  const ring = P.layout('Lab', 'outpost_ring');
  for (const dir of [{ x: -1, y: -0.3 }, { x: -0.3, y: -1 }]) {
    const start = P.project(ring, { x: 70, y: 76 });
    const slide = P.steer(ring, start, dir, 0);
    assert(P.length(slide.path) > 15, `outpost_ring rounded corner snagged for ${JSON.stringify(dir)}: ${P.length(slide.path)}`);
    assert(slide.path.slice(1).every((pt, i) => P.segmentClear(ring, slide.path[i], pt)));
  }

  console.log('PASS geometry: diagonal=cardinal, corner sliding (chamfer+arc), frame-rate invariance', JSON.stringify(speedSummary));
}

async function runLive() {
  const browser = await chromium.launch();
  const peers = [];
  const errors = [];
  try {
    const ctxA = await browser.newContext({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' });
    const ctxB = await browser.newContext({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' });
    await ctxA.addInitScript(skewInit(-300000));
    await ctxB.addInitScript(skewInit(+300000));

    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();
    for (const [label, page] of [['A', pageA], ['B', pageB]]) {
      page.on('pageerror', (e) => errors.push(`${label}:pageerror:${e.message}`));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(`${label}:console:${m.text()}`); });
    }

    await Promise.all([
      pageA.goto(url, { waitUntil: 'domcontentloaded' }),
      pageB.goto(url, { waitUntil: 'domcontentloaded' }),
    ]);
    await Promise.all([
      pageA.waitForFunction(() => socket.connected && !loading.visible && window.crewSprite),
      pageB.waitForFunction(() => socket.connected && !loading.visible && window.crewSprite),
    ]);

    const roomA = await pageA.evaluate(() => new Promise((res) => {
      socket.once('room_created', res);
      socket.emit('create_room', { playerName: 'MoverA', settings: { mapId: 'outpost_ring', enableRoleVariants: false } });
    }));
    const roomB = await pageB.evaluate((rid) => new Promise((res) => {
      socket.once('room_joined', res);
      socket.emit('join_room', { roomId: rid, playerName: 'MoverB' });
    }), roomA.roomId);

    for (let i = 0; i < 2; i++) {
      const s = io(url, { transports: ['websocket'], reconnection: false });
      peers.push(s);
      await event(s, 'connect', () => true, 5000);
      const joined = event(s, 'room_joined');
      s.emit('join_room', { roomId: roomA.roomId, playerName: `MoverBot${i}` });
      await joined;
    }

    const startedA = pageA.waitForSelector('.map-key', { timeout: 14000 });
    const startedB = pageB.waitForSelector('.map-key', { timeout: 14000 });
    await pageA.evaluate((rid) => socket.emit('start_game', { roomId: rid }), roomA.roomId);
    await Promise.all([startedA, startedB]);
    await Promise.all([
      pageA.waitForFunction(() => G.roomPlayers.Lab?.length === 4),
      pageB.waitForFunction(() => G.roomPlayers.Lab?.length === 4),
    ]);
    await pause(150);

    // 1. Malformed walk_in_room(null) rejected cleanly
    const rejectedNull = await pageA.evaluate(() => new Promise((res) => {
      socket.once('room_walk_rejected', res);
      socket.emit('walk_in_room', null);
    }));
    assert(!/Cannot destructure/i.test(rejectedNull.message), `Malformed walk_in_room threw: ${rejectedNull.message}`);
    console.log('PASS malformed walk_in_room(null) rejected cleanly');

    // 2. Urgent tap-and-release (<80ms) stop is accepted instead of throttled
    const stopCheck = await pageA.evaluate(async () => {
      const events = [];
      const rejected = [];
      const onWalk = (d) => { if (d.playerId === G.playerId) events.push({ req: d.requestId, dur: d.duration, to: d.to }); };
      const onRej = (d) => rejected.push(d);
      socket.on('room_walk', onWalk);
      socket.on('room_walk_rejected', onRej);
      socket.emit('walk_in_room', { roomId: G.roomId, playerId: G.playerId, room: 'Lab', direction: { x: 1, y: 0 }, requestId: 'tap-go' });
      await new Promise((r) => setTimeout(r, 25));
      socket.emit('walk_in_room', { roomId: G.roomId, playerId: G.playerId, room: 'Lab', direction: { x: 0, y: 0 }, requestId: 'tap-stop' });
      await new Promise((r) => setTimeout(r, 220));
      socket.off('room_walk', onWalk);
      socket.off('room_walk_rejected', onRej);
      return { events, rejected };
    });
    assert.equal(stopCheck.rejected.length, 0, `Urgent stop was rejected: ${JSON.stringify(stopCheck.rejected)}`);
    assert(stopCheck.events.some((e) => e.req === 'tap-stop' && e.dur === 0), `Missing urgent stop echo: ${JSON.stringify(stopCheck.events)}`);
    console.log('PASS urgent tap-and-release (<80ms) stop accepted immediately');

    // 3. Mouse click on floor does NOT move player
    const beforeClick = await pageA.evaluate(() => RoomExplorer.positionOf(G.playerId));
    await pageA.mouse.click(900, 420);
    await pause(300);
    const afterClick = await pageA.evaluate(() => RoomExplorer.positionOf(G.playerId));
    assert(P.distance(beforeClick, afterClick) < 0.01, `Floor mouse click moved character: ${JSON.stringify({ beforeClick, afterClick })}`);
    console.log('PASS mouse floor click does not move character');

    // 4. Typing WASD in chat does NOT move player
    const beforeChat = await pageA.evaluate(() => RoomExplorer.positionOf(G.playerId));
    await pageA.keyboard.press('c');
    await pageA.waitForSelector('#chat-input:focus');
    await pageA.keyboard.type('wasdwasd');
    await pause(300);
    const afterChat = await pageA.evaluate(() => RoomExplorer.positionOf(G.playerId));
    assert(P.distance(beforeChat, afterChat) < 0.01, `Typing in chat moved character: ${JSON.stringify({ beforeChat, afterChat })}`);
    await pageA.keyboard.press('Escape');
    console.log('PASS typing WASD in chat does not move character');

    // 5. Remote peer movement sync under -5m / +5m clock skew + jitter
    const startB = await pageB.evaluate(() => RoomExplorer.positionOf(G.playerId));
    const latestFromServer = await pageB.evaluate(async () => {
      let last = null;
      const onWalk = (d) => { if (d.playerId === G.playerId) last = d; };
      socket.on('room_walk', onWalk);
      for (const dir of [{ x: 1, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: 0 }]) {
        socket.emit('walk_in_room', { roomId: G.roomId, playerId: G.playerId, room: 'Lab', direction: dir });
        await new Promise((r) => setTimeout(r, 140));
      }
      await new Promise((r) => setTimeout(r, 300));
      socket.off('room_walk', onWalk);
      return last;
    });
    await pause(500);
    const seenByA = await pageA.evaluate((bid) => ({
      pos: RoomExplorer.positionOf(bid),
      valid: RoomPaths.pointValid(RoomPaths.layout('Lab', 'outpost_ring'), RoomExplorer.positionOf(bid)),
    }), roomB.playerId);
    assert(seenByA.valid, 'Remote peer rendered at invalid position');
    assert(P.distance(startB, latestFromServer.to) > 20, 'Peer did not travel far enough');
    assert(P.distance(seenByA.pos, latestFromServer.to) < 1, `Clock-skewed peer mismatch: ${JSON.stringify({ seenByA, target: latestFromServer.to })}`);
    console.log(`PASS remote peer sync across -5m/+5m clock skew (travel=${P.distance(startB, latestFromServer.to).toFixed(1)}, error=${P.distance(seenByA.pos, latestFromServer.to).toFixed(3)})`);

    assert.deepEqual(errors, [], `Browser errors: ${errors.join(' | ')}`);
    await ctxA.close();
    await ctxB.close();
    console.log('ALL MOVEMENT CHECKS PASSED');
  } finally {
    peers.forEach((s) => s.disconnect());
    await browser.close();
  }
}

testGeometryAndFrameRates();
runLive().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
