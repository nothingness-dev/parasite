const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../public/js/room-paths');
const { MAPS, ROOMS, TASKS } = require('../server/utils/Constants');

const ids = Array.from({ length: 15 }, (_, i) => String(i).padStart(2, '0'));

// 1. All 12 rooms: usable floor, even grid alignment, clearances, spawns, doors, and reachability.
for (const [mapId, map] of Object.entries(MAPS)) {
  for (const room of ROOMS) {
    const scene = P.layout(room, mapId);
    const b = scene.bounds;
    const floorArea = (b.right - b.left) * (b.bottom - b.top);
    const eqArea = scene.equipment.reduce((sum, e) => sum + e.w * e.h, 0);
    const usableRatio = 1 - eqArea / floorArea;
    assert.ok(usableRatio >= 0.8, `${mapId}:${room} usable ratio too low: ${(usableRatio * 100).toFixed(1)}%`);

    let minEqGap = Infinity;
    let minWallGap = Infinity;
    for (let i = 0; i < scene.equipment.length; i++) {
      const a = scene.equipment[i];
      assert.equal(a.x % 2, 0, `${mapId}:${room} equipment[${i}].x must be even for 2-unit texel grid`);
      assert.equal(a.y % 2, 0, `${mapId}:${room} equipment[${i}].y must be even for 2-unit texel grid`);
      const wallGap = Math.min(a.x - b.left, b.right - (a.x + a.w), a.y - b.top, b.bottom - (a.y + a.h)) - 2 * P.RADIUS;
      minWallGap = Math.min(minWallGap, wallGap);
      for (let j = i + 1; j < scene.equipment.length; j++) {
        const c = scene.equipment[j];
        const gx = Math.max(0, c.x - (a.x + a.w), a.x - (c.x + c.w));
        const gy = Math.max(0, c.y - (a.y + a.h), a.y - (c.y + c.h));
        const gap = Math.hypot(gx, gy) - 2 * P.RADIUS;
        minEqGap = Math.min(minEqGap, gap);
      }
    }
    assert.ok(minEqGap >= 72, `${mapId}:${room} chokepoint too tight: ${Math.round(minEqGap)} units`);
    assert.ok(minWallGap >= 44, `${mapId}:${room} wall clearance too tight: ${Math.round(minWallGap)} units`);

    const spawns = Object.values(P.spawnPositions(scene, ids));
    assert.equal(new Set(spawns.map((p) => JSON.stringify(p))).size, 15, `${mapId}:${room} spawns must be unique`);
    for (let i = 0; i < spawns.length; i++) {
      assert.ok(P.pointValid(scene, spawns[i]), `${mapId}:${room} spawn ${i} invalid`);
      for (let j = i + 1; j < spawns.length; j++) {
        assert.ok(P.distance(spawns[i], spawns[j]) >= 2 * P.RADIUS, `${mapId}:${room} spawns ${i}/${j} overlap`);
      }
    }

    const doors = map.adjacency[room].map((to) => ({
      to,
      point: P.actionPoint(scene, 'exit', to),
      landing: P.exitLanding(scene, to),
    }));
    for (const door of doors) {
      assert.ok(P.pointValid(scene, door.point), `${mapId}:${room}->${door.to} door invalid`);
      assert.ok(P.pointValid(scene, door.landing), `${mapId}:${room}->${door.to} landing invalid`);
      assert.ok(P.inReach(scene, door.landing, door.point, 'exit'), `${mapId}:${room}->${door.to} landing out of reach`);
      const edge = P.wallEdge(scene, door.point);
      for (const e of scene.equipment) {
        const dx = Math.max(0, e.x - door.landing.x, door.landing.x - (e.x + e.w));
        const dy = Math.max(0, e.y - door.landing.y, door.landing.y - (e.y + e.h));
        const clear = Math.hypot(dx, dy) - P.RADIUS;
        assert.ok(clear >= 20, `${mapId}:${room}->${door.to} (${edge}) landing crowds ${e.kind} (${clear.toFixed(1)})`);
      }
      for (const sp of spawns) {
        assert.ok(P.distance(sp, door.point) >= 34, `${mapId}:${room} spawn too close to ${door.to} door`);
      }
    }

    const targets = [
      ...TASKS.filter((t) => t.room === room).map((t) => P.taskPoint(scene, t)),
      ...doors.map((d) => d.landing),
      P.actionPoint(scene, 'meeting'),
      P.actionPoint(scene, 'fix'),
    ];
    if (map.vents.some((v) => v.a === room || v.b === room)) targets.push(P.actionPoint(scene, 'vent'));
    for (const sp of spawns) {
      for (const target of targets) {
        const route = P.route(scene, sp, target);
        assert.ok(P.distance(target, route.at(-1)) < 0.1, `${mapId}:${room} unreachable target from spawn`);
      }
    }
    console.log(
      `PASS ${mapId}:${room} usable=${Math.round(usableRatio * 100)}% eqGap=${Math.round(minEqGap)} wallGap=${Math.round(minWallGap)}`,
    );
  }
}

// 2. Exhaustive door-sabotage safety across all 120 shuffle permutations per map/start (+ offline ring bridge).
function reachable(graph, start, blocked) {
  const seen = new Set();
  if (!blocked.has(start)) seen.add(start);
  for (const n of seen) for (const nx of graph[n]) if (!blocked.has(nx)) seen.add(nx);
  return seen;
}
function perms(arr) {
  if (!arr.length) return [[]];
  const out = [];
  for (let i = 0; i < arr.length; i++) {
    const rest = arr.slice(0, i).concat(arr.slice(i + 1));
    for (const p of perms(rest)) out.push([arr[i], ...p]);
  }
  return out;
}
const lockCandidates = ROOMS.filter((r) => r !== 'Security');
const orders = perms(lockCandidates);
let checked = 0;
for (const [mapId, map] of Object.entries(MAPS)) {
  const effectiveGraph =
    mapId === 'outpost_ring'
      ? Object.fromEntries(
          Object.entries(map.adjacency).map(([r, links]) => [
            r,
            links.filter((to) => !P.passage(mapId, r, to, 'lights').blocked),
          ]),
        )
      : map.adjacency;
  for (const graph of mapId === 'outpost_ring' ? [map.adjacency, effectiveGraph] : [map.adjacency]) {
    for (const startRoom of ROOMS) {
      for (const order of orders) {
        const blocked = new Set();
        for (const cand of order) {
          const next = new Set([...blocked, cand]);
          if (reachable(graph, 'Security', next).has(startRoom)) blocked.add(cand);
          if (blocked.size === 3) break;
        }
        assert.ok(reachable(graph, startRoom, blocked).has('Security'), `${mapId} stranded ${startRoom}`);
        checked++;
      }
    }
  }
}
console.log(`PASS exhaustive door-sabotage safety (${checked} permutations incl. offline bridge)`);

// 3. Verify room structural SVG geometry uses WORLD 1392x696 directly (no legacy 1200x600 scale hack).
const interiorSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'room-interior.js'), 'utf8');
const deckArtSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'deck-art.js'), 'utf8');
assert.ok(!interiorSrc.includes('scale(1.16)'), 'room-interior.js must not use legacy scale(1.16)');
assert.ok(interiorSrc.includes('cx="696" cy="348"'), 'room-interior.js stencil center must be (696, 348)');
assert.ok(!deckArtSrc.includes('cx="600" cy="300"'), 'deck-art.js reticle must not use legacy (600, 300)');
assert.ok(deckArtSrc.includes('cx="696" cy="348"'), 'deck-art.js reticle center must be (696, 348)');
assert.ok(deckArtSrc.includes('translate(0 ${i?696:0})'), 'deck-art.js hull mirror must use WORLD height 696');
console.log('PASS room structural SVG coordinates aligned to 1392x696 world grid');
