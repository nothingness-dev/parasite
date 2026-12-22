const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { MAPS, ROOMS, TASKS } = require('../server/utils/Constants');
const RoomPaths = require('../public/js/room-paths.js');

const URL = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000';
const sheetDir = process.env.DETAILS_SHEET_DIR || '';
const { width: W, height: H } = RoomPaths.WORLD;

const habitatSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'habitat.js'), 'utf8');
assert.ok(!habitatSrc.includes('W-1200'), 'habitat.js must not contain legacy (W-1200) coordinate offset');
assert.ok(!habitatSrc.includes('H-600'), 'habitat.js must not contain legacy (H-600) coordinate offset');
assert.ok(!habitatSrc.includes('c.lineTo('), 'habitat.js must not use anti-aliased decorative lineTo strokes');
assert.ok(!habitatSrc.includes('c.arc('), 'habitat.js must not use smooth arc strokes for plinth rings');
console.log('PASS habitat.js source free of legacy 1200x600 offset, lineTo and arc strokes');

async function openRoom(page, id, spec, room, tasks) {
  await page.evaluate(
    ({ room, id, spec, tasks }) => {
      RoomExplorer.reset();
      const people = [{ id: 'pilot', name: 'Nova', look: '5243', isAlive: true, currentRoom: room }];
      Object.assign(G, {
        playerId: 'pilot',
        roomId: 'DTLTST',
        role: 'human',
        phase: 'gameplay',
        isAlive: true,
        currentRoom: room,
        players: people,
        roomPlayers: { [room]: people },
        tasks,
        completedTasks: [],
        map: { id, ...spec, vents: [] },
        visibleBodies: [],
        doors: {},
        isMoving: false,
        activeSabotage: null,
      });
      showScreen('screen-game');
      renderStationMap();
      updateHUD();
      renderActionBar();
      updateTaskPanel();
      RoomExplorer.open();
    },
    { room, id, spec, tasks },
  );
  await page.waitForSelector('#room-interior canvas.habitat', { state: 'attached' });
  await page.waitForTimeout(100);
}

async function stitchGrid(browser, tiles, outPath, cols, tileW, tileH) {
  const rows = Math.ceil(tiles.length / cols);
  const page = await browser.newPage({ viewport: { width: cols * tileW, height: rows * tileH } });
  const imgs = tiles.map((buf) => 'data:image/png;base64,' + buf.toString('base64'));
  await page.setContent(
    `<!doctype html><body style="margin:0;background:#050912;overflow:hidden"><div style="display:grid;grid-template-columns:repeat(${cols},${tileW}px);grid-auto-rows:${tileH}px">${imgs
      .map(
        (src) =>
          `<div style="overflow:hidden;border:2px solid #26384d;box-sizing:border-box"><img src="${src}" style="width:100%;height:100%;object-fit:contain;background:#060c18;display:block"></div>`,
      )
      .join('')}</div></body>`,
  );
  await page.waitForTimeout(100);
  await page.screenshot({ path: outPath, fullPage: true });
  await page.close();
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const consoleErrors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });
    await page.goto(URL, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => socket.connected && !loading.visible && window.Habitat?.inspect);

    const overlap = (a, b, pad = 0) => a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;
    const onBox = (x, y, b, tol = 2) => x >= b.x - tol && x <= b.x + b.w + tol && y >= b.y - tol && y <= b.y + b.h + tol;
    const segHitsBox = (s, b, pad = 0) =>
      Math.min(s.x1, s.x2) < b.x + b.w + pad &&
      Math.max(s.x1, s.x2) > b.x - pad &&
      Math.min(s.y1, s.y2) < b.y + b.h + pad &&
      Math.max(s.y1, s.y2) > b.y - pad;

    for (const [id, spec] of Object.entries(MAPS)) {
      const overviewTiles = [];
      for (const room of ROOMS) {
        const scene = RoomPaths.layout(room, id);
        const links = spec.adjacency[room];
        await openRoom(
          page,
          id,
          spec,
          room,
          TASKS.filter((t) => t.room === room),
        );

        // Verify live canvas sampling, Habitat.inspect invariants, and wall-to-gate flushness.
        const result = await page.evaluate(
          ({ room, id, links }) => {
            const s = RoomPaths.layout(room, id);
            const info = Habitat.inspect(s, links);
            const canvas = document.querySelector('#room-interior canvas.habitat');
            const ir = getComputedStyle(canvas).imageRendering;
            const gateRects = [...document.querySelectorAll('#room-interior .interior-object[data-action="exit"]')].map((el) => {
              const svg = el.querySelector('.pressure-gate');
              return {
                edge: el.dataset.edge,
                left: parseFloat(el.style.left),
                top: parseFloat(el.style.top),
                hasSvg: Boolean(svg),
              };
            });
            const ids = Array.from({ length: 15 }, (_, i) => 'p' + String(i).padStart(2, '0'));
            const spawns = Object.values(RoomPaths.spawnPositions(s, ids));
            return { info, ir, gateRects, spawns, equipment: s.equipment };
          },
          { room, id, links },
        );

        assert.match(result.ir, /pixelated|crisp-edges/i, `${id}/${room}: habitat must be pixelated`);
        const { info, equipment, spawns } = result;
        const [topTrunk, botTrunk] = info.trunks;

        // Trunks touch both left & right walls (48..1344).
        assert.equal(topTrunk.x, 48, `${id}/${room}: top trunk must anchor left wall`);
        assert.equal(topTrunk.x + topTrunk.w, W - 48, `${id}/${room}: top trunk must anchor right wall`);
        assert.equal(botTrunk.x, 48, `${id}/${room}: bottom trunk must anchor left wall`);
        assert.equal(botTrunk.x + botTrunk.w, W - 48, `${id}/${room}: bottom trunk must anchor right wall`);

        // Every trunk riser connects trunk -> wall face cleanly and stays outside all doorways.
        for (const r of info.trunkRisers) {
          const wallY = r.edge === 'top' ? 58 : H - 58;
          assert.equal(r.y2, wallY, `${id}/${room}: trunk riser must touch ${r.edge} wall`);
          for (const g of info.gates.filter((x) => x.edge === r.edge)) {
            assert.ok(r.x + r.w <= g.p.x - 66 || r.x >= g.p.x + 66, `${id}/${room}: riser hits door ${g.name}`);
          }
        }

        // Every service run, feed pipe, and battery pipe is orthogonal, connected at both ends, and avoids doors & other eq.
        const checkPipe = (label, item, allowTargetKinds = []) => {
          const segs = item.segments;
          assert.ok(segs.length > 0, `${label}: empty segments`);
          for (const s of segs) {
            assert.ok(s.x1 === s.x2 || s.y1 === s.y2, `${label}: diagonal segment not allowed ${JSON.stringify(s)}`);
            for (const g of info.gates) {
              const dbox = { x: g.p.x - 66, y: g.p.y - 66, w: 132, h: 132 };
              if (g.edge === 'top' || g.edge === 'bottom') {
                assert.ok(!segHitsBox(s, { x: g.p.x - 66, y: g.edge === 'top' ? 0 : H - 90, w: 132, h: 90 }), `${label}: crosses door ${g.name}`);
              } else {
                assert.ok(!segHitsBox(s, dbox), `${label}: crosses side door ${g.name}`);
              }
            }
          }
          // Check continuity between consecutive segments.
          for (let i = 1; i < segs.length; i++) {
            assert.ok(
              Math.hypot(segs[i].x1 - segs[i - 1].x2, segs[i].y1 - segs[i - 1].y2) <= 2,
              `${label}: disconnected elbow`,
            );
          }
          // Start anchors on owning equipment.
          const own = equipment[item.eqIdx];
          assert.ok(onBox(segs[0].x1, segs[0].y1, own, 2), `${label}: start not anchored on ${own.kind}`);
          // End anchors on trunk or allowed target equipment.
          const last = segs.at(-1);
          const endAnchored =
            onBox(last.x2, last.y2, topTrunk, 2) ||
            onBox(last.x2, last.y2, botTrunk, 2) ||
            equipment.some((o, j) => j !== item.eqIdx && allowTargetKinds.includes(o.kind) && onBox(last.x2, last.y2, o, 2));
          assert.ok(endAnchored, `${label}: floating endpoint (${last.x2},${last.y2})`);
        };

        for (const run of info.serviceRuns) checkPipe(`${id}/${room}:service:${run.kind}[${run.eqIdx}]`, run);
        for (const f of info.feedPipes) checkPipe(`${id}/${room}:feed[${f.side}]`, f);
        for (const bp of info.batteryPipes) checkPipe(`${id}/${room}:battery[${bp.eqIdx}]`, bp, ['battery']);

        // Every equipment piece has at least one connected floor run/feed.
        for (let i = 0; i < equipment.length; i++) {
          const e = equipment[i];
          if (e.kind === 'cargo') continue;
          const connected =
            info.serviceRuns.some((r) => r.eqIdx === i) ||
            info.feedPipes.some((f) => f.eqIdx === i) ||
            info.batteryPipes.some((b) => b.eqIdx === i);
          assert.ok(connected, `${id}/${room}: equipment ${e.kind}[${i}] has no conduit`);
        }

        // Zero wall grates inside doorway openings.
        for (const gr of info.grates) {
          for (const g of info.gates.filter((x) => x.edge === gr.edge)) {
            assert.ok(gr.x + gr.w <= g.p.x - 66 || gr.x >= g.p.x + 66, `${id}/${room}: grate overlaps door ${g.name}`);
          }
        }

        // Floor sector labels clear of every equipment, door threshold, conduit segment, and all 15 spawn points.
        const allSegs = [...info.serviceRuns, ...info.feedPipes, ...info.batteryPipes].flatMap((p) => p.segments);
        for (const [lname, lbox] of Object.entries(info.labels)) {
          for (const e of equipment) {
            assert.ok(!overlap(lbox, e, 10), `${id}/${room}: ${lname} label overlaps ${e.kind}`);
          }
          for (const g of info.gates) {
            assert.ok(!overlap(lbox, { x: g.p.x - 74, y: g.p.y - 74, w: 148, h: 148 }), `${id}/${room}: ${lname} label overlaps door ${g.name}`);
          }
          for (const s of allSegs) {
            assert.ok(!segHitsBox(s, lbox, 8), `${id}/${room}: ${lname} label overlaps conduit ${JSON.stringify(s)}`);
          }
          for (const sp of spawns) {
            assert.ok(!onBox(sp.x, sp.y, { x: lbox.x - 16, y: lbox.y - 18, w: lbox.w + 32, h: lbox.h + 36 }, 0), `${id}/${room}: ${lname} label overlaps spawn (${sp.x},${sp.y})`);
          }
        }
        assert.ok(!overlap(info.labels.main, info.labels.sub, 8), `${id}/${room}: main/sub labels overlap`);

        // Reactor & Storage use armored shutters, Lab/MedBay/Comms/Security use glazed viewports.
        for (const win of info.windows) {
          const expectKind = room === 'Reactor' || room === 'Storage' ? 'shutter' : 'viewport';
          assert.equal(win.kind, expectKind, `${id}/${room}: wrong window kind ${win.kind}`);
        }

        // Doorway .pressure-gate anchor percentages match Habitat.mount() exactly.
        assert.equal(result.gateRects.length, links.length);
        for (const g of info.gates) {
          const dom = result.gateRects.find((d) => d.edge === g.edge && Math.abs((d.left * W) / 100 - g.anchor.x) <= 2 && Math.abs((d.top * H) / 100 - g.anchor.y) <= 2);
          assert.ok(dom && dom.hasSvg, `${id}/${room}: door ${g.name} misaligned with wall mount`);
        }

        if (sheetDir) {
          await page.evaluate(() => {
            const w = document.querySelector('.interior-world');
            if (w) w.style.setProperty('transform', 'translate3d(24px,102px,0) scale(1)', 'important');
          });
          await page.waitForTimeout(80);
          overviewTiles.push(await page.screenshot());
        }
      }

      if (sheetDir) {
        fs.mkdirSync(sheetDir, { recursive: true });
        await stitchGrid(browser, overviewTiles, path.join(sheetDir, `details-${id}-overview.png`), 3, 640, 400);
      }
      console.log(`PASS ${id}: all 6 rooms connected, door-safe grates/runs, clear labels, flush gates`);
    }

    // Zoomed 2x seam close-ups when DETAILS_SHEET_DIR is set.
    if (sheetDir) {
      const seamTiles = [];
      const shots = [
        // 1. station_core:Security top Communications door + security[0] service run
        { id: 'station_core', room: 'Security', clip: { x: 460, y: 0, width: 580, height: 320 }, tx: 0, ty: 0 },
        // 2. station_core:Reactor core + battery pipes
        { id: 'station_core', room: 'Reactor', clip: { x: 180, y: 80, width: 1020, height: 560 }, tx: 0, ty: 0 },
        // 3. outpost_ring:Reactor core + twin batteries + side manifold
        { id: 'outpost_ring', room: 'Reactor', clip: { x: 320, y: 80, width: 920, height: 560 }, tx: 0, ty: 0 },
        // 4. outpost_ring:Communications antenna conduits + right wall + vent/meeting
        { id: 'outpost_ring', room: 'Communications', clip: { x: 760, y: 0, width: 640, height: 700 }, tx: 0, ty: 0 },
        // 5. station_core:Storage bay rails + skid wear + armored shutter + vent
        { id: 'station_core', room: 'Storage', clip: { x: 0, y: 40, width: 1392, height: 620 }, tx: 0, ty: 0 },
        // 6. station_core:Lab specimen drain seepage + left door seam
        { id: 'station_core', room: 'Lab', clip: { x: 0, y: 220, width: 920, height: 460 }, tx: 0, ty: 0 },
      ];
      await page.setViewportSize({ width: 1440, height: 900 });
      for (const s of shots) {
        await openRoom(page, s.id, MAPS[s.id], s.room, TASKS.filter((t) => t.room === s.room));
        await page.evaluate(() => {
          const w = document.querySelector('.interior-world');
          if (w) w.style.setProperty('transform', 'translate3d(0px,0px,0) scale(1)', 'important');
        });
        await page.waitForTimeout(80);
        seamTiles.push(await page.screenshot({ clip: s.clip }));
      }
      await stitchGrid(browser, seamTiles, path.join(sheetDir, 'details-seam-closeups.png'), 2, 700, 420);
      console.log(`PASS detail sheets written to ${sheetDir}`);
    }

    assert.deepEqual(errors, [], `page errors: ${errors.join('; ')}`);
    assert.deepEqual(consoleErrors, [], `console errors: ${consoleErrors.join('; ')}`);
    console.log('PASS details suite (0 pageerror, 0 console.error)');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
