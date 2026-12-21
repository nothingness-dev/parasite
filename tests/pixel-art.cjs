const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { MAPS, TASKS } = require('../server/utils/Constants');

const URL = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000';
const sheetDir = process.env.PIXEL_SHEET_DIR || '';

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
    await page.waitForFunction(() => socket.connected && !loading.visible && window.crewSprite);

    const checkSvgCrisp = (svgList, label) => {
      assert.ok(svgList.length > 0, `${label}: expected at least one SVG`);
      for (const s of svgList) {
        const attrSR = (s.attrSR || '').toLowerCase();
        const cssSR = (s.cssSR || '').toLowerCase();
        assert.ok(
          attrSR === 'crispedges' || cssSR === 'crispedges',
          `${label} ${s.sel}: expected crispEdges, got attr=${s.attrSR} css=${s.cssSR}`,
        );
        assert.equal(
          s.par,
          'xMidYMid meet',
          `${label} ${s.sel}: expected preserveAspectRatio="xMidYMid meet", got ${s.par}`,
        );
        if (s.vbRatio > 0 && s.renRatio > 0) {
          assert.ok(
            Math.abs(s.vbRatio - s.renRatio) <= 0.02,
            `${label} ${s.sel}: stretched aspect vb=${s.vbRatio.toFixed(3)} rendered=${s.renRatio.toFixed(3)}`,
          );
        }
      }
    };

    const inspectSelectors = (selectors) =>
      page.evaluate((sels) => {
        const out = [];
        for (const sel of sels) {
          for (const el of document.querySelectorAll(sel)) {
            const r = el.getBoundingClientRect();
            const vb = el.viewBox?.baseVal;
            const cs = getComputedStyle(el);
            out.push({
              sel,
              attrSR: el.getAttribute('shape-rendering'),
              cssSR: cs.shapeRendering,
              par: el.getAttribute('preserveAspectRatio'),
              vb: el.getAttribute('viewBox'),
              vbRatio: vb && vb.height ? vb.width / vb.height : 0,
              renRatio: r.width > 0 && r.height > 0 ? r.width / r.height : 0,
              hasSmooth: el.querySelector('circle,ellipse') !== null,
              hasRoundJoin: /round/i.test(el.outerHTML),
            });
          }
        }
        return out;
      }, selectors);

    // 1. Landing & lobby pixel icons + fallback suit audit.
    const landingSvgs = await inspectSelectors(['.landing-actions svg', '.locker-launch .flight-suit']);
    checkSvgCrisp(landingSvgs, 'landing');
    for (const s of landingSvgs.filter((x) => x.sel === '.landing-actions svg')) {
      assert.equal(s.vb, '0 0 16 16', `landing icon must be 16x16, got ${s.vb}`);
      assert.equal(s.hasSmooth, false, 'landing icon must not contain smooth circle/ellipse');
    }

    const startSvg = await inspectSelectors(['#btn-start-round svg']);
    checkSvgCrisp(startSvg, 'lobby');
    assert.equal(startSvg[0].vb, '0 0 16 16');
    assert.equal(startSvg[0].hasSmooth, false);

    const fallbackSuit = await page.evaluate(() => {
      const saved = window.Suits;
      window.Suits = undefined;
      const html = flightSuit('#6cebd6', 'test');
      window.Suits = saved;
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const el = doc.querySelector('svg');
      return {
        sr: el?.getAttribute('shape-rendering'),
        par: el?.getAttribute('preserveAspectRatio'),
        vb: el?.getAttribute('viewBox'),
        hasSmooth: Boolean(el?.querySelector('circle,ellipse')),
        hasRoundJoin: /round/i.test(html),
      };
    });
    assert.deepEqual(fallbackSuit, {
      sr: 'crispEdges',
      par: 'xMidYMid meet',
      vb: '0 0 40 50',
      hasSmooth: false,
      hasRoundJoin: false,
    });
    console.log('PASS landing, lobby and fallback suit follow pixel-art standard');

    // 2. Live station map & room interior across desktop (1440x900) and mobile (390x844).
    for (const vp of [
      { width: 1440, height: 900, label: 'desktop' },
      { width: 390, height: 844, label: 'mobile' },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.evaluate(
        ({ spec, tasks }) => {
          const room = 'Security';
          const crew = [
            { id: 'c0', name: 'Nova', currentRoom: room, isAlive: true, look: '5243' },
            { id: 'c1', name: 'Vega', currentRoom: room, isAlive: true, look: '1234' },
          ];
          Object.assign(G, {
            playerId: 'c0',
            roomId: 'ARTCHK',
            role: 'human',
            variant: 'detective',
            phase: 'gameplay',
            isAlive: true,
            currentRoom: room,
            players: crew,
            roomPlayers: { [room]: crew },
            tasks: tasks.filter((t) => t.room === room),
            completedTasks: [],
            map: { ...spec, id: 'station_core', vents: [] },
            visibleBodies: [],
            doors: {},
            isMoving: false,
          });
          showScreen('screen-game');
          renderStationMap();
          updateHUD();
          renderActionBar();
          updateTaskPanel();
          RoomExplorer.close(false);
        },
        { spec: MAPS.station_core, tasks: TASKS },
      );
      await page.waitForTimeout(100);
      const mapSvgs = await inspectSelectors([
        '.rc-occupancy svg',
        '.interior-heading .btn-ghost svg',
        '.hud-tab[data-panel="chat"] svg',
        '#btn-actions svg',
      ]);
      checkSvgCrisp(mapSvgs, vp.label + '-map');
      for (const s of mapSvgs.filter((x) => x.sel === '.rc-occupancy svg')) {
        assert.equal(s.vb, '0 0 16 16');
        assert.equal(s.hasSmooth, false);
      }

      await page.evaluate(() => RoomExplorer.open());
      await page.waitForTimeout(160);
      const roomSvgs = await inspectSelectors([
        '#room-interior .pressure-gate',
        '#room-interior .flight-suit',
        '#room-interior .interior-object[data-action="inspect"] svg',
        '#room-interior .interior-object[data-action="meeting"] svg',
        '.hud-tab[data-panel="chat"] svg',
        '#btn-actions svg',
      ]);
      checkSvgCrisp(roomSvgs, vp.label + '-room');
      for (const s of roomSvgs.filter((x) => x.sel === '#btn-actions svg')) {
        assert.equal(s.vb, '0 0 16 16');
        assert.equal(s.hasSmooth, false);
      }

      const canvases = await page.evaluate(() =>
        [...document.querySelectorAll('#room-interior canvas.habitat, #room-interior canvas.gpu-floor')].map((c) => ({
          cls: c.className,
          ir: getComputedStyle(c).imageRendering,
        })),
      );
      assert.ok(canvases.length > 0, 'expected habitat canvas');
      for (const c of canvases) {
        assert.match(c.ir, /pixelated|crisp-edges/i, `${c.cls} must use pixelated/crisp-edges, got ${c.ir}`);
      }

      // 3. Optional side-by-side multi-scale visual comparison sheet (1x, 2x, 3x, 4x) in temp dir outside repo.
      if (sheetDir) {
        fs.mkdirSync(sheetDir, { recursive: true });
        await page.evaluate(() => {
          document.getElementById('pixel-compare-sheet')?.remove();
          const doorSvg = document.querySelector('#room-interior .pressure-gate')?.outerHTML || '';
          const suitSvg = document.querySelector('#room-interior .is-self .flight-suit')?.outerHTML || '';
          const chatSvg = document.querySelector('.hud-tab[data-panel="chat"] svg')?.outerHTML || '';
          const equipSvg =
            document.querySelector('#room-interior .interior-object[data-action="inspect"] svg')?.outerHTML || '';
          const host = document.createElement('div');
          host.id = 'pixel-compare-sheet';
          host.style.cssText =
            'position:fixed;inset:0;z-index:99999;background:#08101d;color:#d6f3ff;padding:16px;overflow:auto;font:12px monospace';
          const title = document.createElement('div');
          title.textContent = `PARASITE Multi-Scale Pixel Check (${innerWidth}x${innerHeight}) — 1x / 2x / 3x / 4x`;
          title.style.marginBottom = '12px';
          host.append(title);
          const rows = [
            ['Door edge', doorSvg, 44, 21],
            ['Flight suit', suitSvg, 28, 35],
            ['Chat icon', chatSvg, 16, 16],
            ['Equipment', equipSvg, 22, 17],
          ];
          for (const [name, markup, w, h] of rows) {
            const row = document.createElement('div');
            row.style.cssText = 'display:flex;align-items:center;gap:14px;padding:10px;border:1px solid #2d4660;margin-bottom:8px;background:#0e1b2d;flex-wrap:wrap';
            const lbl = document.createElement('strong');
            lbl.textContent = name;
            lbl.style.width = '90px';
            row.append(lbl);
            for (const mult of [1, 2, 3, 4]) {
              const cell = document.createElement('div');
              cell.style.cssText = 'display:grid;justify-items:center;gap:4px';
              const box = document.createElement('div');
              box.style.cssText = `width:${w * mult}px;height:${h * mult}px;display:flex;align-items:center;justify-content:center;border:1px dashed #3e607c;background:#07101c`;
              box.innerHTML = markup;
              const svg = box.querySelector('svg');
              if (svg) {
                svg.style.width = '100%';
                svg.style.height = '100%';
              }
              const cap = document.createElement('span');
              cap.textContent = `${mult}x (${w * mult}×${h * mult})`;
              cell.append(box, cap);
              row.append(cell);
            }
            host.append(row);
          }
          document.body.append(host);
        });
        await page.waitForTimeout(80);
        await page.screenshot({ path: path.join(sheetDir, `pixel-compare-${vp.label}.png`), fullPage: false });
        await page.evaluate(() => document.getElementById('pixel-compare-sheet')?.remove());
      }
      console.log(`PASS ${vp.label} (${vp.width}x${vp.height}) crispEdges, aspect ratio and canvas sampling`);
    }

    assert.deepEqual(errors, []);
    assert.deepEqual(consoleErrors, []);
    console.log('PASS pixel-art suite (0 pageerror, 0 console.error)');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
