'use strict';
// Character animation contract: idle, walk, repair, interaction, culling and reduced motion.
// Optional contact sheets are written only outside the repository:
//   ANIMATION_SHEET_DIR=<absolute path outside repo> node tests/animations.cjs
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { io } = require('socket.io-client');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { MAPS } = require('../server/utils/Constants');

const REPO = path.resolve(__dirname, '..');
const SHEET_DIR = process.env.ANIMATION_SHEET_DIR ? path.resolve(process.env.ANIMATION_SHEET_DIR) : '';
if (SHEET_DIR) {
  const rel = path.relative(REPO, SHEET_DIR);
  assert(rel && !rel.startsWith('..') && !path.isAbsolute(rel), 'ANIMATION_SHEET_DIR must point outside the repository');
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
let nodeChecks = 0, pageChecks = 0;
const pageCounts = [];
function check(cond, msg) {
  nodeChecks++;
  if (!cond) throw new Error('FAIL: ' + msg);
}
async function captureChecks(page) {
  try {
    const n = await page.evaluate(() => window.__checks || 0);
    pageCounts.push(n);
    pageChecks += n;
  } catch {}
}
function fnvDelay(id, seat) {
  const source = String(id ?? '') + '|' + String(Number.isFinite(Number(seat)) ? Number(seat) : 0);
  let hash = 2166136261;
  for (let i = 0; i < source.length; i++) { hash ^= source.charCodeAt(i); hash = Math.imul(hash, 16777619); }
  return '-' + (((hash >>> 0) % 3600) / 1000).toFixed(3) + 's';
}
const EXPECT = {
  front: {
    '0': { torso: '0px', bl: '0px', br: '0px', al: '0px -2px', ar: '0px 1px' },
    '1': { torso: '0px -1px', bl: '0px -3px', br: '0px', al: '0px 1px', ar: '0px -2px' },
    '2': { torso: '0px', bl: '0px', br: '0px', al: '0px 1px', ar: '0px -2px' },
    '3': { torso: '0px -1px', bl: '0px', br: '0px -3px', al: '0px -2px', ar: '0px 1px' }
  },
  sideR: {
    '0': { torso: '0px', bl: '-3px', br: '3px', al: '2px -2px', ar: '-2px 1px' },
    '1': { torso: '0px -1px', bl: '-1px -3px', br: '1px', al: '0px 1px', ar: '0px -2px' },
    '2': { torso: '0px', bl: '-3px', br: '3px', al: '-2px 1px', ar: '2px -2px' },
    '3': { torso: '0px -1px', bl: '-1px', br: '1px -3px', al: '0px -2px', ar: '0px 1px' }
  },
  sideL: {
    '0': { torso: '0px', bl: '-3px', br: '3px', al: '0px 1px', ar: '0px -2px' },
    '1': { torso: '0px -1px', bl: '-1px', br: '1px -3px', al: '0px -2px', ar: '0px 1px' },
    '2': { torso: '0px', bl: '-3px', br: '3px', al: '-2px -2px', ar: '2px 1px' },
    '3': { torso: '0px -1px', bl: '-1px -3px', br: '1px', al: '0px 1px', ar: '0px -2px' }
  }
};
const allowedPlayerKeys = ['id', 'name', 'look', 'crewSeat', 'isAlive', 'isHost', 'currentRoom', 'ready', 'disconnected'];
const once = (socket, event, timeout = 10000) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => { socket.off(event, done); reject(new Error('Timeout: ' + event)); }, timeout);
  function done(value) { clearTimeout(timer); resolve(value); }
  socket.once(event, done);
});
async function freePort() {
  const probe = net.createServer();
  await new Promise(r => probe.listen(0, '127.0.0.1', r));
  const port = probe.address().port;
  await new Promise(r => probe.close(r));
  return port;
}

async function sourceChecks() {
  const main = await fs.readFile(path.join(REPO, 'client/main.ts'), 'utf8');
  const suitsCssAt = main.indexOf("import './incident/suits.css'");
  const motionAt = main.indexOf("import './incident/motion.css'");
  check(suitsCssAt >= 0 && motionAt > suitsCssAt, 'motion.css imported immediately after suits.css');
  const between = main.slice(suitsCssAt + "import './incident/suits.css'".length, motionAt).trim();
  check(between === '', 'no import sits between suits.css and motion.css');
  const css = await fs.readFile(path.join(REPO, 'client/incident/motion.css'), 'utf8');
  check(!/\bphase\s*\d+|\bP13\b/i.test(css), 'motion.css contains no phase numbers');
  check(/steps\(/.test(css), 'motion.css uses stepped timing');
  check(/prefers-reduced-motion:\s*no-preference/.test(css) && /prefers-reduced-motion:\s*reduce/.test(css), 'motion.css has both motion preference gates');
  check(/data-moving="on"/.test(css) && /data-quiet="on"/.test(css) && /data-adaptive/.test(css) && /limited-motion-budget/.test(css) && /software-floor/.test(css), 'motion.css gates moving/quiet/adaptive states');
  check(/data-still="on"/.test(css) && /data-low-fx="on"/.test(css), 'motion.css locks still/low-fx');
  check(!/\brole\b|\bvariant\b/.test(css), 'motion.css never keys off role or variant');
  const keyframes = css.slice(css.indexOf('@keyframes'), css.indexOf('@media (prefers-reduced-motion: no-preference)'));
  check(!/\b(left|top|right|bottom|width|height|filter|margin|padding|background)\s*:/.test(keyframes), 'keyframes animate only composited translate/transform/opacity');
  check(!/\.meeting-player-avatar|\.locker-part|\.locker-launch|\.deck-scale/.test(css), 'motion.css does not opt static consumers in');
  const idleSelectors = [...css.matchAll(/([^{}]+)\{\s*animation:\s*crew-idle[^}]*\}/g)].map(m => m[1].trim());
  check(idleSelectors.length === 4 && idleSelectors.every(l => l.includes('#application .player-avatar .flight-suit') && l.includes('#room-interior .interior-person:not(.is-walking, .is-repairing, .is-acting) .flight-suit') && l.includes('#suit-locker[open] .turntable:not(.is-walking) > .flight-suit')), 'idle selectors are scoped to approved consumers: ' + idleSelectors.length);
  const room = await fs.readFile(path.join(REPO, 'public/js/room-interior.js'), 'utf8');
  const paths = await fs.readFile(path.join(REPO, 'public/js/room-paths.js'), 'utf8');
  const html = await fs.readFile(path.join(REPO, 'public/index.html'), 'utf8');
  const gamePage = await fs.readFile(path.join(REPO, 'server/game-page.js'), 'utf8');
  check(/const WORLD = \{width:1392, height:696\}, RADIUS = 14/.test(paths), 'WORLD and RADIUS unchanged');
  check(paths.includes('const REACH={kill:78,protect:90,report:105,clean:90,task:100,fix:100,camera:100,inspect:100,meeting:95,vent:90,exit:85,sabotage:100};'), 'REACH unchanged');
  check(html.indexOf('/css/room-interior.css') > 0 && html.indexOf('/css/walk.css') > html.indexOf('/css/room-interior.css'), 'room CSS is linked in the public page');
  check(gamePage.includes("replace('</head>', styles.join('\\n')+'</head>')"), 'bundle styles are appended after public CSS in head');
  const client = (await Promise.all(['client.js', 'client-audio.js', 'client-minigames.js', 'client-evidence.js', 'client-map.js']
    .map(f => fs.readFile(path.join(REPO, 'public/js', f), 'utf8')))).join('\n');
  check(!/\[style\*=['"]flex['"]\]/.test(room + client + css), "no [style*='flex'] state selector remains");
  check(/data-action=["']repair["']/.test(css) && /\.is-repairing/.test(css) && /data-action=["']interact["']/.test(css), 'explicit repair and interact state selectors exist');
  for (const fn of ['function openTask', 'function beginMeetingRequest', 'window.doCamera = function']) {
    const at = client.indexOf(fn);
    const body = client.slice(at, at + 1600);
    check(at >= 0 && body.includes('crewInteractGesture()'), fn + ' triggers the interaction gesture');
  }
  const idleFn = await fs.readFile(path.join(REPO, 'public/js/suits.js'), 'utf8');
  const idleBody = idleFn.slice(idleFn.indexOf('function idleDelay'), idleFn.indexOf('function reducedMotion'));
  check(!/\brole\b|\bvariant\b/.test(idleBody), 'idleDelay reads no role or variant');
  const suits = await fs.readFile(path.join(REPO, 'client/incident/suit.ts'), 'utf8');
  check(suits.includes('function limb(') && suits.includes('suit-upper'), 'suit rig remains intact');
  // Deterministic delays from public data only.
  const delays = new Set();
  const ids = ['pilot', 'crew-b', 'crew-c', 'abc', 'xyz', '', '0'];
  for (const id of ids) for (let seat = 0; seat < 15; seat++) {
    const value = fnvDelay(id, seat);
    check(/^-\d\.\d{3}s$/.test(value), 'delay format for ' + id + '/' + seat);
    delays.add(value);
  }
  check(delays.size > 60, 'idle delays spread across crew');
  check(fnvDelay('pilot', 0) === fnvDelay('pilot', 0) && fnvDelay('pilot', 0) !== fnvDelay('pilot', 1), 'delay is stable per player/seat and varies by seat');
  const expected = JSON.stringify(EXPECT);
  check(expected.includes('-3px') && expected.includes('0px -1px'), 'geometry contract populated');
  console.log('PASS static motion contract, selectors, gestures, constants and deterministic delays');
}

async function startServer(port, data, errors) {
  const server = spawn(process.execPath, ['server.js'], {
    cwd: REPO,
    env: { ...process.env, PORT: String(port), PARASITE_DATA_DIR: data, PARASITE_WORKERS: '1' },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  server.stderr.on('data', d => process.stderr.write(d));
  const url = 'http://127.0.0.1:' + port;
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(url)).ok) return { server, url }; } catch {}
    await sleep(100);
  }
  throw new Error('Server did not start');
}

async function bootPage(browser, url, options, errors, label) {
  const page = await browser.newPage(options);
  page.on('pageerror', e => errors.push(label + ': ' + e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(label + ' console: ' + msg.text()); });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof socket !== 'undefined' && socket.connected && !loading.visible && typeof window.crewSprite === 'function' && window.Suits && window.Incident && window.RoomExplorer);
  await page.waitForTimeout(200);
  return page;
}

function installPageCheck(page) {
  return page.evaluate(() => {
    window.__checks = 0;
    window.check = (cond, msg) => {
      window.__checks++;
      if (!cond) throw new Error('PAGE FAIL: ' + msg);
    };
    window.wait = ms => new Promise(r => setTimeout(r, ms));
    window.fire = (ev, data) => socket.listeners(ev).forEach(fn => fn(data));
    window.actorOf = id => document.querySelector(`#room-interior .interior-person[data-player-id="${id}"]`);
    window.limbs = el => {
      const q = s => el.querySelector(s);
      const cs = x => getComputedStyle(x);
      return {
        torso: cs(q('.suit-upper')).translate,
        bl: cs(q('.boot-left')).translate,
        br: cs(q('.boot-right')).translate,
        al: cs(q('.arm-left')).translate,
        ar: cs(q('.arm-right')).translate
      };
    };
  });
}
async function snap(page, name, selector) {
  if (!SHEET_DIR) return;
  await fs.mkdir(SHEET_DIR, { recursive: true });
  const target = selector ? page.locator(selector) : page;
  await target.screenshot({ path: path.join(SHEET_DIR, name) });
}

async function openRoom(page, { peers = [], room = 'Lab', id = 'station_core', role = 'human', variant = undefined } = {}) {
  await page.evaluate(({ room, id, spec, peers, role, variant }) => {
    RoomExplorer.reset();
    const people = [{ id: 'pilot', name: 'Nova', look: '5243', isAlive: true, currentRoom: room, crewSeat: 0 }, ...peers];
    Object.assign(G, {
      playerId: 'pilot', roomId: 'ANIMTST', role, variant, phase: 'gameplay', isAlive: true,
      currentRoom: room, players: people, roomPlayers: { [room]: people }, tasks: [], completedTasks: [],
      map: { id, ...spec, vents: [] }, visibleBodies: [], doors: {}, isMoving: false, activeSabotage: null,
      isRepairing: false, pendingTaskId: null, activeTaskId: null, teammates: [], movementRoute: null,
      cameraCooldown: 0, activeTaskId: null
    });
    showScreen('screen-game');
    renderStationMap(); updateHUD(); renderActionBar(); updateTaskPanel();
    RoomExplorer.open();
  }, { room, id, spec: MAPS[id], peers, role, variant });
  await page.waitForSelector('#room-interior .interior-person[data-player-id="pilot"]');
  await page.waitForSelector('#room-interior .ambient-layer', { state: 'attached' });
  await page.waitForTimeout(120);
}
const PEERS = [
  { id: 'crew-b', name: 'Rook', look: '0000', isAlive: true, currentRoom: 'Lab', crewSeat: 1 },
  { id: 'crew-c', name: 'Vega', look: '5344', isAlive: true, currentRoom: 'Lab', crewSeat: 2 }
];

async function roomSuite(browser, url, errors) {
  const page = await bootPage(browser, url, { viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' }, errors, 'room');
  try {
    await installPageCheck(page);
    await openRoom(page, { peers: PEERS });

    // ---- Idle: stepped breathing, public delays, role independence, stable DOM ----
    await page.evaluate(async () => {
      const actors = [...document.querySelectorAll('#room-interior .interior-person')];
      check(actors.length === 3, 'three room actors rendered');
      const rows = actors.map(a => {
        const svg = a.querySelector('.flight-suit');
        const cs = sel => getComputedStyle(svg.querySelector(sel));
        return {
          id: a.dataset.playerId, keys: Object.keys(a.dataset).sort(), delay: a.style.getPropertyValue('--idle-delay'), cls: a.className,
          torso: cs('.suit-upper').animationName, torsoDur: cs('.suit-upper').animationDuration, torsoTiming: cs('.suit-upper').animationTimingFunction, torsoDelay: cs('.suit-upper').animationDelay,
          head: cs('.helmet-front').animationName, al: cs('.arm-left').animationName, ar: cs('.arm-right').animationName,
          bl: cs('.boot-left').animationName, br: cs('.boot-right').animationName, crisp: svg.getAttribute('shape-rendering'), skin: a.dataset.skin
        };
      });
      for (const r of rows) {
        const seat = G.players.find(p => p.id === r.id).crewSeat;
        check(r.delay === Suits.idleDelay(r.id, seat), 'room --idle-delay matches public player/seat for ' + r.id);
        check(r.torso === 'crew-idle-torso' && r.head === 'crew-idle-head' && r.al === 'crew-idle-shoulder-left' && r.ar === 'crew-idle-shoulder-right', 'room idle animation set for ' + r.id);
        check(r.torsoDur === '4.2s' && r.torsoTiming === 'steps(1)' && parseFloat(r.torsoDelay) === parseFloat(r.delay), 'room idle duration/timing/delay for ' + r.id);
        check(r.bl === 'none' && r.br === 'none' && r.crisp === 'crispEdges', 'room idle leaves boots anchored and crisp for ' + r.id);
        check(r.keys.join(',') === 'facing,fullName,playerId,skin,step', 'idle actor exposes only public dataset keys for ' + r.id + ': ' + r.keys);
      }
      check(new Set(rows.map(r => r.delay)).size === 3, 'room crew do not breathe in lockstep');
      check(rows.find(r => r.id === 'pilot').cls.includes('is-self') && rows.filter(r => r.id !== 'pilot').every(r => !r.cls.includes('is-self')), 'only self actor is marked is-self');
      // Role mutation cannot alter public delay or motion.
      const before = rows.map(r => r.delay).join('|');
      G.role = 'parasite'; G.variant = 'medic'; G.players[0].role = 'parasite'; G.players[0].variant = 'medic';
      RoomExplorer.render();
      const after = [...document.querySelectorAll('#room-interior .interior-person')].map(a => a.style.getPropertyValue('--idle-delay')).join('|');
      check(before === after, 'role/variant mutation never changes room idle delays');
      G.role = 'human'; delete G.variant; delete G.players[0].role; delete G.players[0].variant;
      RoomExplorer.render();
      // WAAPI stepped keyframes for torso, head, shoulders (seek all four together).
      const a = actorOf('pilot'), svg = a.querySelector('.flight-suit'), up = svg.querySelector('.suit-upper');
      const idleAnims = svg.getAnimations({ subtree: true }).filter(x => /^crew-idle-/.test(x.animationName));
      const byName = Object.fromEntries(idleAnims.map(x => [x.animationName, x]));
      const anim = byName['crew-idle-torso'];
      check(idleAnims.length === 4 && anim && byName['crew-idle-head'] && byName['crew-idle-shoulder-left'] && byName['crew-idle-shoulder-right'] && anim.effect.getTiming().duration === 4200, 'room idle animations exposed through WAAPI');
      idleAnims.forEach(x => { x.pause(); check(x.effect.getTiming().easing === 'linear' && x.effect.getKeyframes().every(k => k.easing === 'steps(1)'), 'idle keyframes step rather than tween for ' + x.animationName); });
      const delayMs = anim.effect.getTiming().delay;
      const sample = (sel, phase) => {
        idleAnims.forEach(x => { x.currentTime = 4200 + delayMs + phase * 4200; });
        return getComputedStyle(svg.querySelector(sel)).translate;
      };
      check(idleAnims.every(x => x.effect.getTiming().delay === delayMs), 'idle torso, head and shoulders share one phase delay');
      check(sample('.suit-upper', 0.2) === '0px' && sample('.suit-upper', 0.4) === '0px -1px' && sample('.suit-upper', 0.72) === '0px', 'torso breathing steps 1px in its window');
      check(sample('.helmet-front', 0.2) === '0px' && sample('.helmet-front', 0.4) === '0px' && sample('.helmet-front', 0.5) === '0px -1px', 'head breathing steps after torso');
      check(sample('.arm-left', 0.5) === '-1px' && sample('.arm-right', 0.5) === '1px', 'shoulders step outward by 1px at peak');
      idleAnims.forEach(x => { x.currentTime = 4200 + delayMs + 0.72 * 4200; x.play(); });
      // Sampling never moves feet or the suit's layout box (44x55 local units, 4:5 ratio under camera zoom).
      const suitEl = a.querySelector('.interior-suit');
      const suitRect = suitEl.getBoundingClientRect();
      check(suitEl.offsetWidth === 44 && suitEl.offsetHeight === 55, 'room suit uses the 44x55 gameplay box: ' + suitEl.offsetWidth + 'x' + suitEl.offsetHeight);
      check(Math.abs(suitRect.width / suitRect.height - 0.8) < 0.02 && suitRect.height > 45, 'room suit keeps its 4:5 aspect under camera zoom: ' + suitRect.width + 'x' + suitRect.height);
      check(svg.getAttribute('viewBox') === '0 0 40 50', 'suit SVG keeps the 40x50 rig viewBox');
      check(getComputedStyle(svg.querySelector('.boot-left')).animationName === 'none' && getComputedStyle(svg.querySelector('.boot-right')).animationName === 'none', 'boots stay animation-free in room');
      // DOM and skin stability over several frames.
      const refs = actors.map(el => ({ el, svg: el.querySelector('.flight-suit'), html: el.querySelector('.interior-suit').innerHTML, skin: el.dataset.skin }));
      await wait(130);
      check(document.querySelectorAll('#room-interior .interior-person').length === 3, 'actor DOM count stays stable');
      for (const r of refs) {
        check(r.el.isConnected && r.el.querySelector('.flight-suit') === r.svg && r.el.dataset.skin === r.skin && r.el.querySelector('.interior-suit').innerHTML === r.html, 'idle frames never rebuild actor skin or DOM');
      }
    });
    await snap(page, 'room-idle-1440x900.png');

    // ---- Repair: all facings, mirror, spark gating, remote isolation ----
    const repairReport = await page.evaluate(async () => {
      const a = actorOf('pilot');
      const root = document.documentElement;
      const read = () => {
        const q = s => a.querySelector(s), cs = x => getComputedStyle(x), ps = getComputedStyle(a.querySelector('.interior-suit'), '::after');
        return {
          action: a.dataset.action || '', cls: a.className, facing: a.dataset.facing, left: a.classList.contains('faces-left'),
          upper: cs(q('.suit-upper')).translate, upperAnim: cs(q('.suit-upper')).animationName,
          al: cs(q('.arm-left')).translate, ar: cs(q('.arm-right')).translate,
          alAnim: cs(q('.arm-left')).animationName, arAnim: cs(q('.arm-right')).animationName,
          armTiming: cs(a.classList.contains('faces-left') ? q('.arm-left') : q('.arm-right')).animationTimingFunction,
          armDur: cs(a.classList.contains('faces-left') ? q('.arm-left') : q('.arm-right')).animationDuration,
          bl: cs(q('.boot-left')).translate, br: cs(q('.boot-right')).translate,
          spark: { content: ps.content, anim: ps.animationName, timing: ps.animationTimingFunction, dur: ps.animationDuration, left: ps.left, right: ps.right, shadow: ps.boxShadow },
          others: [...document.querySelectorAll('#room-interior .interior-person:not([data-player-id="pilot"])')].map(o => ({ action: o.dataset.action || '', cls: o.className, keys: Object.keys(o.dataset).sort().join(',') }))
        };
      };
      const setFacing = (facing, left) => {
        G.isRepairing = false; renderActionBar();
        a.facing = facing; a.sideLeft = !!left; a.dataset.facing = facing; a.classList.toggle('faces-left', facing === 'side' && !!left);
        G.isRepairing = true; renderActionBar();
      };
      const res = {};
      for (const [key, facing, left] of [['front', 'front', false], ['side', 'side', false], ['sideLeft', 'side', true], ['back', 'back', false]]) {
        setFacing(facing, left);
        const r = read();
        res[key] = r;
        const mirrored = left;
        check(r.action === 'repair' && r.cls.includes('is-repairing') && r.facing === facing && r.left === mirrored, 'repair state applied for ' + key);
        check(r.bl === '0px' && r.br === '0px', 'repair anchors boots for ' + key);
        check(r.spark.content === '""' && r.spark.anim === 'crew-repair-spark' && r.spark.timing === 'steps(1)' && r.spark.dur === '0.36s', 'repair spark exists with stepped timing for ' + key);
        if (mirrored) {
          check(r.upper === '-2px 1px' && r.upperAnim === 'none', 'left repair torso lean mirrors for ' + key);
          check(r.al === '-3px -4px' && r.ar === '0px 1px' && r.alAnim === 'crew-repair-arm-left' && r.arAnim === 'none', 'left repair arm reaches for ' + key);
          check(r.armTiming === 'steps(1)' && r.armDur === '0.52s', 'left repair arm steps for ' + key);
          check(r.spark.left === '3px' && r.spark.shadow.includes('5px -3px'), 'left repair spark mirrors for ' + key);
        } else {
          check(r.upper === '2px 1px' && r.upperAnim === 'none', 'repair torso leans for ' + key);
          check(r.ar === '3px -4px' && r.al === '0px 1px' && r.arAnim === 'crew-repair-arm' && r.alAnim === 'none', 'repair arm reaches for ' + key);
          check(r.armTiming === 'steps(1)' && r.armDur === '0.52s', 'repair arm steps for ' + key);
          check(r.spark.right === '3px' && r.spark.shadow.includes('-5px -3px'), 'repair spark sits opposite the working arm for ' + key);
        }
        check(r.others.every(o => o.action === '' && !o.cls.includes('is-repairing') && o.keys === 'facing,fullName,playerId,skin,step'), 'remote crew never receive repair state for ' + key);
      }
      // Quiet pauses/kills sparks; moving off kills repair animations while keeping the static pose.
      setFacing('front', false);
      root.dataset.quiet = 'on';
      let r = read();
      check(r.spark.anim === 'none' && r.arAnim === 'crew-repair-arm', 'quiet removes only the spark animation');
      root.dataset.quiet = 'off';
      root.dataset.moving = 'off';
      r = read();
      check(r.spark.anim === 'none' && r.arAnim === 'none' && r.upper === '2px 1px' && r.ar === '3px -4px', 'moving-off freezes repair pose without animations');
      root.dataset.moving = 'on';
      check(RoomExplorer.act('repair') === true, 'RoomExplorer.act(repair) reports the active repair pose');
      G.isRepairing = false; renderActionBar();
      const cleared = read();
      check(cleared.action === '' && !cleared.cls.includes('is-repairing') && cleared.arAnim === 'crew-idle-shoulder-right' && cleared.upperAnim === 'crew-idle-torso', 'clearing repair restores idle animations');
      check(cleared.ar === '0px' && cleared.upper === '0px' && cleared.spark.content === 'none', 'clearing repair resets arm, torso and spark');
      check(RoomExplorer.act('repair') === false, 'RoomExplorer.act(repair) reports idle');
      return res;
    });
    check(repairReport.back.facing === 'back' && repairReport.sideLeft.left === true, 'repair geometry sampled on back and left facings');

    // ---- Short role-agnostic interaction gesture and its call sites ----
    await openRoom(page, { peers: PEERS });
    const interactReport = await page.evaluate(async () => {
      const a = actorOf('pilot');
      const root = document.documentElement;
      const read = () => {
        const q = s => a.querySelector(s), cs = x => getComputedStyle(x), ps = getComputedStyle(a.querySelector('.interior-suit'), '::after');
        return {
          action: a.dataset.action || '', cls: a.className, facing: a.dataset.facing, left: a.classList.contains('faces-left'),
          upper: cs(q('.suit-upper')).translate, al: cs(q('.arm-left')).translate, ar: cs(q('.arm-right')).translate,
          alAnim: cs(q('.arm-left')).animationName, arAnim: cs(q('.arm-right')).animationName,
          armTiming: cs(a.classList.contains('faces-left') ? q('.arm-left') : q('.arm-right')).animationTimingFunction,
          armDur: cs(a.classList.contains('faces-left') ? q('.arm-left') : q('.arm-right')).animationDuration,
          spark: ps.content,
          others: [...document.querySelectorAll('#room-interior .interior-person:not([data-player-id="pilot"])')].map(o => ({ action: o.dataset.action || '', cls: o.className }))
        };
      };
      const setFacing = (facing, left) => {
        a.facing = facing; a.sideLeft = !!left;
        a.dataset.facing = facing; a.classList.toggle('faces-left', facing === 'side' && !!left);
      };
      const out = {};
      setFacing('side', false);
      check(RoomExplorer.interact() === true, 'interact starts when room is open and alive');
      out.right = read();
      check(out.right.action === 'interact' && out.right.cls.includes('is-acting'), 'interact adds semantic state');
      check(out.right.upper === '1px' && out.right.ar === '0px' && out.right.al === '0px' && out.right.arAnim === 'crew-interact-right' && out.right.armTiming === 'steps(1)' && out.right.armDur === '0.32s', 'right interact gesture starts grounded and uses the right arm: ' + JSON.stringify(out.right));
      check(out.right.spark === 'none' && out.right.others.every(o => o.action === '' && !o.cls.includes('is-acting')), 'interact never shows repair spark or leaks to remote crew');
      const rightAnim = a.querySelector('.arm-right').getAnimations().find(x => x.animationName === 'crew-interact-right');
      check(!!rightAnim && rightAnim.effect.getTiming().duration === 320 && rightAnim.effect.getTiming().fill === 'both' && rightAnim.effect.getKeyframes().every(k => k.easing === 'steps(1)'), 'interact gesture is a stepped 320ms keyframe reach');
      rightAnim.pause();
      rightAnim.currentTime = 0.2 * 320;
      const earlyRight = getComputedStyle(a.querySelector('.arm-right')).translate;
      rightAnim.currentTime = 0.5 * 320;
      const reachedRight = getComputedStyle(a.querySelector('.arm-right')).translate;
      rightAnim.play();
      check(earlyRight === '0px' && reachedRight === '3px -2px', 'right interact arm holds, then steps out once at 35%: ' + earlyRight + ' -> ' + reachedRight);
      check(RoomExplorer.interact() === true, 'restarting an in-flight interaction keeps a fresh timer');
      await wait(120);
      check(a.dataset.action === 'interact', 'interact gesture holds briefly before auto-clearing');
      await wait(280);
      const done = read();
      check(done.action === '' && !done.cls.includes('is-acting') && done.arAnim === 'crew-idle-shoulder-right' && getComputedStyle(a.querySelector('.suit-upper')).animationName === 'crew-idle-torso', 'interact auto-clears after ~320ms and idle resumes');
      setFacing('side', true);
      check(RoomExplorer.interact() === true, 'left interact starts');
      out.left = read();
      check(out.left.upper === '-1px' && out.left.al === '0px' && out.left.ar === '0px' && out.left.alAnim === 'crew-interact-left' && out.left.arAnim === 'none' && out.left.armDur === '0.32s', 'left interact gesture mirrors to left arm: ' + JSON.stringify(out.left));
      const leftAnim = a.querySelector('.arm-left').getAnimations().find(x => x.animationName === 'crew-interact-left');
      check(!!leftAnim && leftAnim.effect.getTiming().duration === 320, 'left interact arm carries the mirrored animation');
      leftAnim.pause();
      leftAnim.currentTime = 0.5 * 320;
      const reachedLeft = getComputedStyle(a.querySelector('.arm-left')).translate;
      leftAnim.play();
      check(reachedLeft === '-3px -2px', 'left interact arm mirrors the stepped reach: ' + reachedLeft);
      RoomExplorer.cancelInteract();
      const cancelled = read();
      check(cancelled.action === '' && !cancelled.cls.includes('is-acting') && cancelled.al === '0px' && cancelled.upper === '0px', 'cancelInteract clears immediately');
      check(RoomExplorer.act('interact') === true && a.dataset.action === 'interact', 'RoomExplorer.act(interact) triggers the gesture');
      RoomExplorer.act('cancel');
      check(a.dataset.action !== 'interact', 'RoomExplorer.act(cancel) clears the gesture');
      // Refusals: dead, repairing, closed.
      G.isAlive = false; check(RoomExplorer.interact() === false, 'dead crew cannot gesture'); G.isAlive = true;
      G.isRepairing = true; renderActionBar(); check(RoomExplorer.interact() === false, 'repairing crew cannot gesture'); G.isRepairing = false; renderActionBar();
      RoomExplorer.close(); check(RoomExplorer.interact() === false, 'closed room cannot gesture'); RoomExplorer.open(); await wait(80);
      // Meeting and camera call sites use the same gesture.
      setFacing('front', false);
      check(beginMeetingRequest({ reason: 'manual' }) === true, 'meeting request starts');
      check(a.dataset.action === 'interact' && a.classList.contains('is-acting'), 'meeting request triggers interaction gesture');
      finishMeetingRequest();
      check(a.dataset.action !== 'interact', 'finishing meeting request cancels gesture');
      const origSubmit = window.submitCrewAction;
      window.submitCrewAction = () => true;
      try {
        doCamera('Lab');
        check(a.dataset.action === 'interact', 'camera action triggers interaction gesture when submitted');
      } finally {
        window.submitCrewAction = origSubmit;
        RoomExplorer.cancelInteract();
      }
      // Walking interrupts an interaction gesture when movement begins.
      const layout = RoomPaths.layout('Lab', 'station_core');
      const from = RoomPaths.spawnPositions(layout, ['pilot', 'crew-b', 'crew-c']).pilot;
      let member = G.roomPlayers.Lab.find(p => p.id === 'pilot');
      const now = performance.timeOrigin + performance.now();
      member.interior = { room: 'Lab', path: [from], to: from, duration: 0, startedAt: now, sentAt: now, receivedAt: now, leadIn: 0, brake: 0 };
      RoomExplorer.render(); await wait(50);
      setFacing('front', false);
      check(RoomExplorer.interact() === true, 'interact starts before walking');
      const to = { x: from.x + 160, y: from.y };
      const t2 = performance.timeOrigin + performance.now();
      member.interior = { room: 'Lab', path: [from, to], to, duration: 600, startedAt: t2, sentAt: t2, receivedAt: t2, leadIn: 0, brake: 0 };
      RoomExplorer.render();
      await wait(140);
      check(a.dataset.action !== 'interact' && !a.classList.contains('is-acting'), 'walking cancels interaction gesture');
      check(a.classList.contains('is-walking') && a.dataset.facing === 'side' && !a.classList.contains('faces-left'), 'walking continues after cancelling gesture');
      await wait(620);
      const rest = read();
      check(!a.classList.contains('is-walking') && a.dataset.step === '0' && rest.facing === 'side' && !rest.left && rest.action === '', 'walk stop resets gait and retains facing');
      check(getComputedStyle(a.querySelector('.suit-upper')).animationName === 'crew-idle-torso', 'idle breathing resumes after walking');
      out.auto = done;
      return out;
    });
    check(interactReport.left.left === true && interactReport.auto.action === '', 'interaction gesture symmetric and self-clearing');

    // ---- Repair lifecycle: every cancellation path clears the pose independent of HUD fade ----
    await openRoom(page, { peers: PEERS });
    const lifecycle = await page.evaluate(async () => {
      const view = document.getElementById('room-interior');
      const snap = () => {
        const a = actorOf('pilot');
        return {
          open: !view.hidden, action: a?.dataset.action || '', repairCls: a?.classList.contains('is-repairing') || false,
          acting: a?.classList.contains('is-acting') || false, repairing: G.isRepairing, phase: G.phase,
          step: a?.dataset.step, walking: a?.classList.contains('is-walking') || false,
          idleAnim: a ? getComputedStyle(a.querySelector('.suit-upper')).animationName : '',
          armAnim: a ? getComputedStyle(a.querySelector('.arm-right')).animationName : '',
          fix: document.getElementById('fix-progress')?.style.display || ''
        };
      };
      const restore = async () => {
        G.isMoving = false; G.movementRoute = null; G.phase = 'gameplay'; G.isAlive = true;
        showScreen('screen-game'); RoomExplorer.reset(); RoomExplorer.open(); await wait(90);
      };
      const out = {};
      out.start = snap();
      fire('fix_progress_start'); out.started = snap();
      fire('fix_completed'); out.completed = snap();
      fire('fix_progress_start'); out.started2 = snap();
      fire('fix_progress_cancelled', { message: 'interrupted' }); out.cancelled = snap();
      fire('fix_progress_start'); out.started3 = snap();
      fire('move_started', { from: 'Lab', to: 'Reactor', duration: 3000 }); out.moveSync = snap();
      await wait(50); out.moveAfter = snap();
      await restore(); out.reopen1 = snap();
      fire('fix_progress_start'); out.started4 = snap();
      fire('meeting_started', { reason: 'emergency_called', callerName: 'Nova', duration: 30000 }); out.meetingSync = snap();
      await wait(70); out.meetingAfter = snap();
      await restore(); out.reopen2 = snap();
      fire('fix_progress_start'); out.started5 = snap();
      fire('phase_changed', { phase: 'voting' }); out.phaseSync = snap();
      await wait(50); out.phaseAfter = snap();
      await restore(); out.reopen3 = snap();
      fire('fix_progress_start'); out.started6 = snap();
      socket.listeners('disconnect').slice().forEach(fn => fn('transport close')); out.disconnectSync = snap();
      await wait(70); out.disconnectAfter = snap();
      await restore(); out.final = snap();
      return out;
    });
    for (const key of ['started', 'started2', 'started3', 'started4', 'started5', 'started6']) {
      check(lifecycle[key].repairing && lifecycle[key].action === 'repair' && lifecycle[key].repairCls && lifecycle[key].idleAnim === 'none', key + ': repair pose starts before lifecycle event');
    }
    check(lifecycle.completed.repairing === false && lifecycle.completed.action === '' && !lifecycle.completed.repairCls && lifecycle.completed.open && lifecycle.completed.idleAnim === 'crew-idle-torso', 'fix_completed clears pose immediately');
    check(lifecycle.completed.fix !== 'none', 'fix_completed pose clears before the 200ms HUD fade ends');
    check(lifecycle.cancelled.repairing === false && lifecycle.cancelled.action === '' && !lifecycle.cancelled.repairCls && lifecycle.cancelled.open && lifecycle.cancelled.idleAnim === 'crew-idle-torso', 'fix_progress_cancelled clears pose immediately');
    check(!lifecycle.moveSync.open && lifecycle.moveSync.action === '' && !lifecycle.moveSync.repairCls && lifecycle.moveSync.armAnim === 'crew-idle-shoulder-right' && lifecycle.moveSync.repairing === false, 'move_started closes the room and clears the repair pose immediately: ' + JSON.stringify(lifecycle.moveSync));
    check(lifecycle.reopen1.open && !lifecycle.reopen1.repairing && lifecycle.reopen1.action === '', 'room reopens clean after move_started');
    check(lifecycle.meetingSync.repairing === false && lifecycle.meetingAfter.phase === 'meeting' && !lifecycle.meetingAfter.open && lifecycle.meetingAfter.action === '' && !lifecycle.meetingAfter.repairCls, 'meeting_started clears the repair pose in the next state update');
    check(lifecycle.reopen2.open && !lifecycle.reopen2.repairing && lifecycle.reopen2.action === '', 'room reopens clean after meeting');
    check(lifecycle.phaseSync.repairing === false && !lifecycle.phaseSync.open && lifecycle.phaseSync.action === '' && !lifecycle.phaseSync.repairCls, 'phase_changed clears pose and closes room immediately');
    check(lifecycle.reopen3.open && lifecycle.disconnectSync.repairing === false && lifecycle.disconnectAfter.action === '' && !lifecycle.disconnectAfter.repairCls, 'disconnect clears repair in the next state update');
    check(lifecycle.final.open && !lifecycle.final.repairing && lifecycle.final.action === '' && lifecycle.final.idleAnim === 'crew-idle-torso', 'room recovers clean after lifecycle events');

    // ---- Ghost hover, quiet pause, and fall buckle cleanup ----
    await openRoom(page, { peers: PEERS });
    const ghostReport = await page.evaluate(async () => {
      const root = document.documentElement;
      G.isAlive = false; initDeadOverlay();
      await wait(120);
      const banner = document.getElementById('ghost-banner'), ghost = banner?.querySelector('.in-ghost'), led = ghost?.querySelector('.in-led'), chip = banner?.querySelector('.ghost-chip');
      check(banner && ghost && led && chip, 'ghost banner renders observer ghost and LED');
      const cs = getComputedStyle(ghost);
      check(cs.animationName.includes('in-pulse') && cs.animationName.includes('crew-ghost-hover'), 'ghost sprite has pulse plus hover animation: ' + cs.animationName);
      check(cs.animationTimingFunction.includes('steps(5)') && cs.animationTimingFunction.includes('steps(1)'), 'ghost hover uses stepped timing: ' + cs.animationTimingFunction);
      check((cs.animationDuration.includes('2.5s') && cs.animationDuration.includes('1.8s')), 'ghost hover and pulse durations bounded: ' + cs.animationDuration);
      const ledCs = getComputedStyle(led);
      check(ledCs.animationName.includes('in-pulse') && ledCs.animationPlayState.split(',').every(p => p.trim() === 'running'), 'ghost LED pulses normally');
      const banner0 = banner.getBoundingClientRect(), chip0 = chip.getBoundingClientRect();
      check(banner0.left >= -1 && banner0.right <= innerWidth + 1 && banner0.top >= -1, 'ghost banner stays inside viewport');
      const tops = new Set(), heights = [], widths = [], bannerHeights = [], bannerScroll = [];
      for (let i = 0; i < 52; i++) {
        await wait(40);
        const gr = ghost.getBoundingClientRect(), cr = chip.getBoundingClientRect(), br = banner.getBoundingClientRect();
        tops.add(Math.round(gr.top * 10) / 10);
        heights.push(cr.height); widths.push(cr.width); bannerHeights.push(br.height);
        bannerScroll.push([banner.scrollWidth, banner.clientWidth, banner.scrollHeight, banner.clientHeight]);
        check(gr.left >= br.left - 1 && gr.right <= br.right + 1, 'ghost hover stays horizontally inside banner');
      }
      const topList = [...tops];
      const span = Math.max(...heights) - Math.min(...heights);
      const cwSpan = Math.max(...widths) - Math.min(...widths);
      const bhSpan = Math.max(...bannerHeights) - Math.min(...bannerHeights);
      check(topList.length >= 2, 'ghost hover moves the sprite over time');
      check(Math.abs((Math.max(...topList) - Math.min(...topList)) - 2) <= 0.75, 'ghost hover steps exactly 2px vertically: ' + (Math.max(...topList) - Math.min(...topList)));
      check(span <= 0.5 && cwSpan <= 0.5 && bhSpan <= 0.5, 'ghost hover never shifts chip or banner layout');
      check(bannerScroll.every(([sw, cw, sh, ch]) => sw <= cw + 1 && sh <= ch + 1), 'ghost banner never gains scrollbars or clips content');
      check(document.documentElement.scrollWidth <= innerWidth + 1, 'ghost banner introduces no horizontal page scroll');
      root.dataset.quiet = 'on';
      const quietGhost = getComputedStyle(ghost), quietLed = getComputedStyle(led);
      check(quietGhost.animationPlayState.split(',').every(p => p.trim() === 'paused'), 'quiet pauses ghost hover and pulse');
      check(quietLed.animationPlayState.split(',').every(p => p.trim() === 'paused'), 'quiet pauses ghost LED');
      root.dataset.quiet = 'off';
      G.isAlive = true; initDeadOverlay();
      check(!document.getElementById('ghost-banner'), 'living crew removes ghost banner');
      // Incident.fall() buckle and cleanup.
      const world = document.querySelector('#room-interior .interior-world');
      const btn = document.createElement('button');
      btn.innerHTML = Suits.draw(playerColor(1), '5341', 1);
      world.append(btn);
      Incident.discover('body-anim');
      Incident.fall(btn, { bodyId: 'body-anim', kit: { look: '5341', seat: 1 } });
      const pose = btn.querySelector(':scope > svg'), buckle = btn.querySelector('.in-buckle');
      check(pose && buckle && buckle.querySelector('svg'), 'fall appends buckle collapsed artwork');
      const pa = pose.getAnimations()[0], ba = buckle.getAnimations()[0];
      check(pa && pa.effect.getTiming().duration === 440 && pa.effect.getTiming().easing === 'steps(12)', 'fall pose uses stepped 440ms animation');
      check(ba && ba.effect.getTiming().duration === 180 && ba.effect.getTiming().easing === 'steps(6)', 'fall buckle uses stepped bend');
      Incident.fall(btn, { bodyId: 'body-anim', kit: { look: '5341', seat: 1 } });
      check(btn.querySelectorAll(':scope > .in-buckle').length === 1, 'fall is idempotent for a discovered body');
      await wait(620);
      check(!btn.querySelector('.in-buckle'), 'fall removes buckle overlay after animation');
      check(btn.querySelector(':scope > svg') === pose, 'fall restores the original posed suit');
      btn.remove();
      return { hoverSpan: Math.max(...topList) - Math.min(...topList) };
    });
    check(ghostReport.hoverSpan >= 1.25, 'ghost hover span sampled');

    // ---- Adaptive deferral, reduced-audio path, data-attribute kills ----
    await openRoom(page, { peers: PEERS });
    const adaptiveReport = await page.evaluate(async () => {
      const root = document.documentElement, view = document.getElementById('room-interior'), world = view.querySelector('.interior-world');
      const hadAdaptive = root.hasAttribute('data-adaptive');
      if (!hadAdaptive) root.setAttribute('data-adaptive', '');
      const idle = () => [...document.querySelectorAll('#room-interior .interior-person:not(.is-walking)')].map(a => ({ id: a.dataset.playerId, upper: getComputedStyle(a.querySelector('.suit-upper')).animationName, head: getComputedStyle(a.querySelector('.helmet-front')).animationName, arm: getComputedStyle(a.querySelector('.arm-right')).animationName }));
      world.classList.add('limited-motion-budget', 'steering');
      const limited = idle();
      check(limited.every(r => r.upper === 'none' && r.head === 'none' && r.arm === 'none'), 'limited-motion-budget + steering defers idle micro-motion');
      world.classList.remove('steering');
      const limitedOnly = idle();
      check(limitedOnly.every(r => r.upper === 'crew-idle-torso'), 'limited-motion-budget alone keeps idle');
      world.classList.remove('limited-motion-budget');
      view.classList.add('software-floor');
      const soft = idle();
      check(soft.every(r => r.upper === 'none' && r.head === 'none' && r.arm === 'none'), 'software-floor defers idle micro-motion');
      const a = actorOf('crew-b');
      const layout = RoomPaths.layout('Lab', 'station_core');
      const sp = RoomPaths.spawnPositions(layout, ['pilot', 'crew-b', 'crew-c'])['crew-b'];
      const member = G.roomPlayers.Lab.find(p => p.id === 'crew-b');
      const from = { x: sp.x - 10, y: sp.y }, to = { x: from.x - 160, y: from.y };
      let now = performance.timeOrigin + performance.now();
      member.interior = { room: 'Lab', path: [from], to: from, duration: 0, startedAt: now, sentAt: now, receivedAt: now, leadIn: 0, brake: 0 };
      RoomExplorer.render(); await wait(50);
      now = performance.timeOrigin + performance.now();
      member.interior = { room: 'Lab', path: [from, to], to, duration: 700, startedAt: now, sentAt: now, receivedAt: now, leadIn: 0, brake: 0 };
      RoomExplorer.render();
      await wait(150);
      const walking = {
        cls: a.className, step: a.dataset.step, facing: a.dataset.facing, left: a.classList.contains('faces-left'),
        torso: getComputedStyle(a.querySelector('.suit-upper')).translate, bootL: getComputedStyle(a.querySelector('.boot-left')).translate, armL: getComputedStyle(a.querySelector('.arm-left')).translate,
        upperAnim: getComputedStyle(a.querySelector('.suit-upper')).animationName
      };
      check(a.classList.contains('is-walking') && walking.step !== '0' && walking.upperAnim === 'none', 'walk stride still renders under software-floor: ' + JSON.stringify(walking));
      const idleStill = idle();
      check(idleStill.every(r => r.upper === 'none'), 'idle crew stay deferred while another actor walks on the software floor');
      await wait(670);
      const rest = { cls: a.className, step: a.dataset.step, upper: getComputedStyle(a.querySelector('.suit-upper')).animationName };
      check(!a.classList.contains('is-walking') && rest.step === '0' && rest.upper === 'none', 'stopped walker returns to rest without idle on software floor');
      view.classList.remove('software-floor');
      const restored = idle();
      check(restored.every(r => r.upper === 'crew-idle-torso' && r.head === 'crew-idle-head'), 'idle resumes when software floor clears');
      if (!hadAdaptive) root.removeAttribute('data-adaptive');
      // Reduced audio is a first-class reduced-motion path.
      root.dataset.quiet = 'off'; root.dataset.still = 'off'; root.dataset.lowFx = 'off';
      ParasiteAudio.setReducedAudio(true);
      await wait(90);
      check(root.dataset.moving === 'off', 'reduced audio turns root moving off');
      check(Suits.reducedMotion() === true, 'Suits.reducedMotion includes reduced-audio preference');
      const reducedIdle = getComputedStyle(actorOf('pilot').querySelector('.suit-upper')).animationName;
      check(reducedIdle === 'none', 'reduced audio kills idle breathing');
      const p = actorOf('pilot');
      const pEntry = G.roomPlayers.Lab.find(x => x.id === 'pilot');
      const psp = RoomPaths.spawnPositions(layout, ['pilot', 'crew-b', 'crew-c']).pilot;
      const pFrom = { x: psp.x, y: psp.y }, pTo = { x: psp.x + 160, y: psp.y };
      now = performance.timeOrigin + performance.now();
      pEntry.interior = { room: 'Lab', path: [pFrom], to: pFrom, duration: 0, startedAt: now, sentAt: now, receivedAt: now, leadIn: 0, brake: 0 };
      RoomExplorer.render(); await wait(50);
      const samples = [];
      now = performance.timeOrigin + performance.now();
      pEntry.interior = { room: 'Lab', path: [pFrom, pTo], to: pTo, duration: 700, startedAt: now, sentAt: now, receivedAt: now, leadIn: 0, brake: 0 };
      RoomExplorer.render();
      for (let i = 0; i < 6; i++) {
        await wait(70);
        samples.push({
          step: p.dataset.step, walking: p.classList.contains('is-walking'), facing: p.dataset.facing, left: p.classList.contains('faces-left'),
          torso: getComputedStyle(p.querySelector('.suit-upper')).translate, bl: getComputedStyle(p.querySelector('.boot-left')).translate,
          br: getComputedStyle(p.querySelector('.boot-right')).translate, al: getComputedStyle(p.querySelector('.arm-left')).translate, ar: getComputedStyle(p.querySelector('.arm-right')).translate,
          upperAnim: getComputedStyle(p.querySelector('.suit-upper')).animationName
        });
      }
      check(samples.every(s => s.walking && s.step === '1' && s.upperAnim === 'none'), 'reduced audio walk keeps is-walking with static step 1');
      check(samples.every(s => s.torso === '0px -1px' && s.bl === '-1px -3px' && s.br === '1px' && s.al === '0px 1px' && s.ar === '0px -2px'), 'reduced audio walking shows static side-right step 1 pose');
      await wait(320);
      const pRest = { cls: p.className, step: p.dataset.step, facing: p.dataset.facing, upper: getComputedStyle(p.querySelector('.suit-upper')).animationName };
      check(!p.classList.contains('is-walking') && pRest.step === '0' && pRest.facing === 'side' && pRest.upper === 'none', 'reduced audio walk resets step 0 at rest, idle still off');
      ParasiteAudio.setReducedAudio(false);
      await wait(90);
      check(root.dataset.moving === 'on' && getComputedStyle(actorOf('pilot').querySelector('.suit-upper')).animationName === 'crew-idle-torso', 'disabling reduced audio restores moving and idle');
      // Static data attributes kill idle on the no-preference page.
      const oldStill = root.dataset.still, oldLow = root.dataset.lowFx;
      root.dataset.still = 'on';
      const stillAnim = getComputedStyle(actorOf('pilot').querySelector('.suit-upper')).animationName;
      check(stillAnim === 'none' && Suits.reducedMotion() === true, 'data-still kills idle and reports reduced motion');
      root.dataset.still = oldStill;
      root.dataset.lowFx = 'on';
      const lowAnim = getComputedStyle(actorOf('pilot').querySelector('.suit-upper')).animationName;
      check(lowAnim === 'none' && Suits.reducedMotion() === true, 'data-low-fx kills idle and reports reduced motion');
      root.dataset.lowFx = oldLow;
      check(getComputedStyle(actorOf('pilot').querySelector('.suit-upper')).animationName === 'crew-idle-torso', 'idle returns after clearing static attributes');
      return { walking };
    });
    check(adaptiveReport.walking.step !== '0', 'adaptive walking rendered a stride');

    // ---- Virtual clock: cadence, facing, geometry, culling, resync and cost ----
    await openRoom(page, { peers: PEERS });
    const virtualReport = await page.evaluate(async (EXPECT) => {
      const s = RoomPaths.layout('Lab', 'station_core');
      const find = (dx, dy) => {
        for (let y = 120; y <= 580; y += 20) for (let x = 140; x <= 1250; x += 20) {
          const from = { x, y }, to = { x: x + dx, y: y + dy };
          if (RoomPaths.pointValid(s, from) && RoomPaths.pointValid(s, to) && RoomPaths.segmentClear(s, from, to, 0) && RoomPaths.segmentClear(s, { x: x - dx * 0.2, y: y - dy * 0.2 }, from, 0)) return { from, to };
        }
        return null;
      };
      const paths = { right: find(120, 0), left: find(-120, 0), down: find(0, 120), up: find(0, -120), dr: find(100, 100), ul: find(-100, -100), ur: find(100, -100), dl: find(-100, 100) };
      for (const [k, p] of Object.entries(paths)) check(!!p, 'found collision-free lane for ' + k);
      const actors = {};
      for (const id of ['pilot', 'crew-b', 'crew-c']) actors[id] = actorOf(id);
      const members = {};
      for (const p of G.roomPlayers.Lab) members[p.id] = p;

      // Three distinct recipes on the floor, including helmet 5 / visor 5 / pack 4 / mark 5.
      G.players.find(p => p.id === 'pilot').look = '5545';
      G.players.find(p => p.id === 'crew-b').look = '0000';
      G.players.find(p => p.id === 'crew-c').look = '5344';
      RoomExplorer.render();
      check(actors.pilot.dataset.skin.startsWith('5545|0|') && actors['crew-b'].dataset.skin.startsWith('0000|1|') && actors['crew-c'].dataset.skin.startsWith('5344|2|'), 'three recipes rendered on the floor: ' + [actors.pilot.dataset.skin, actors['crew-b'].dataset.skin, actors['crew-c'].dataset.skin].join(' '));
      check(actors.pilot.querySelector('.helmet-front') && actors['crew-b'].querySelector('.helmet-front') && actors['crew-c'].querySelector('.helmet-front'), 'helmet layers rendered for all recipes');
      const skinRefs = {};
      for (const [id, a] of Object.entries(actors)) skinRefs[id] = { node: a, svg: a.querySelector('.flight-suit'), html: a.querySelector('.interior-suit').innerHTML, skin: a.dataset.skin };

      const nativeNow = performance.now.bind(performance);
      const nativeRaf = window.requestAnimationFrame.bind(window);
      const nativeCancel = window.cancelAnimationFrame.bind(window);
      const v = {
        base: nativeNow(), t: 0, queue: [], id: 1,
        install() {
          performance.now = () => v.base + v.t;
          window.requestAnimationFrame = cb => { const id = v.id++; v.queue.push({ id, cb }); return id; };
          window.cancelAnimationFrame = id => { v.queue = v.queue.filter(q => q.id !== id); };
        },
        restore() {
          performance.now = nativeNow;
          window.requestAnimationFrame = nativeRaf;
          window.cancelAnimationFrame = nativeCancel;
          v.queue = [];
        }
      };
      const pump = async (stepMs, frames = 1) => {
        for (let i = 0; i < frames; i++) {
          v.t += stepMs;
          const q = v.queue.splice(0);
          for (const item of q) item.cb(v.base + v.t);
          await Promise.resolve();
        }
      };
      const settle = async (stepMs = 1000 / 60) => {
        let n = 0;
        while (v.queue.length && n < 4000) { await pump(stepMs, 1); n++; }
        return n;
      };
      const clock = () => performance.timeOrigin + performance.now();
      const idleState = a => getComputedStyle(a.querySelector('.suit-upper')).animationName;
      const state = actor => ({
        step: actor.dataset.step, walking: actor.classList.contains('is-walking'), facing: actor.dataset.facing,
        left: actor.classList.contains('faces-left'), look: actor.style.getPropertyValue('--look-x') || '0px',
        translate: actor.style.translate, offscreen: actor.classList.contains('is-offscreen'),
        idle: idleState(actor), keys: Object.keys(actor.dataset).sort().join(','),
        helmetBack: getComputedStyle(actor.querySelector('.helmet-back')).translate
      });
      const capture = actor => {
        const facing = actor.dataset.facing, left = actor.classList.contains('faces-left');
        const key = facing === 'side' ? (left ? 'sideL' : 'sideR') : facing;
        const svg = actor.querySelector('.flight-suit'), upper = svg.querySelector('.suit-upper');
        const sr = svg.getBoundingClientRect(), unit = sr.height / 50;
        // Measure helmet/pack attachment relative to the untransformed suit-upper layout
        // origin: children inherit the torso bob, while the arm swing must not shift the frame.
        const tp = (getComputedStyle(upper).translate || 'none').split(' ');
        const tx = parseFloat(tp[0]) || 0, ty = parseFloat(tp[1] ?? '0') || 0;
        const rel = sel => {
          const el = svg.querySelector(sel);
          if (!el || getComputedStyle(el).display === 'none') return null;
          const r = el.getBoundingClientRect();
          return [Math.round((r.left - sr.left - tx * unit) * 100) / 100, Math.round((r.top - sr.top - ty * unit) * 100) / 100, Math.round(r.width * 100) / 100, Math.round(r.height * 100) / 100];
        };
        const helmetSel = facing === 'front' ? '.helmet-front' : facing === 'back' ? '.helmet-back' : '.helmet-side';
        const packSel = facing === 'back' ? '.back-equipment' : '.pack-front';
        return {
          key, facing, left, step: actor.dataset.step, limbs: limbs(actor),
          helmet: rel(helmetSel), pack: rel(packSel),
          bootL: Math.round((svg.querySelector('.boot-left').getBoundingClientRect().bottom - sr.bottom) * 100) / 100,
          bootR: Math.round((svg.querySelector('.boot-right').getBoundingClientRect().bottom - sr.bottom) * 100) / 100,
          unit: Math.round(sr.height / 50 * 1000) / 1000,
          anim: getComputedStyle(upper).animationName
        };
      };
      const stand = async (id, point, stepMs = 1000 / 60) => {
        const now = clock();
        members[id].interior = { room: 'Lab', path: [point], to: point, duration: 0, startedAt: now, sentAt: now, receivedAt: now, leadIn: 0, brake: 0 };
        RoomExplorer.render();
        const frames = await settle(stepMs);
        await pump(stepMs, 1); // one frame of rest so the next motion has a strictly newer server timestamp
        return frames;
      };
      const runWalk = async opt => {
        const id = opt.id || 'pilot';
        const actor = actors[id];
        const stepMs = opt.stepMs || 1000 / 60;
        await stand(id, opt.from, stepMs);
        const len = Math.hypot(opt.to.x - opt.from.x, opt.to.y - opt.from.y);
        const duration = opt.duration ?? (len / opt.speed * 1000);
        const startT = v.t;
        const writes = [], attrLog = [], facingLog = [], samples = {};
        const flushWrites = records => {
          for (const r of records) writes.push({ t: Math.round((v.t - startT) * 100) / 100, old: r.oldValue, cur: actor.dataset.step });
        };
        const flushAttrs = records => {
          for (const r of records) {
            if (r.attributeName === 'data-facing' && r.oldValue !== actor.dataset.facing) attrLog.push({ kind: 'facing', old: r.oldValue, cur: actor.dataset.facing });
            if (r.attributeName === 'class' && (r.oldValue || '').split(/\s+/).includes('faces-left') !== actor.classList.contains('faces-left')) attrLog.push({ kind: 'left', cur: actor.classList.contains('faces-left') });
          }
        };
        const obs = new MutationObserver(flushWrites);
        obs.observe(actor, { attributes: true, attributeFilter: ['data-step'], attributeOldValue: true });
        const obsAttr = new MutationObserver(flushAttrs);
        obsAttr.observe(actor, { attributes: true, attributeFilter: ['data-facing', 'class'], attributeOldValue: true });
        const now = clock();
        members[id].interior = { room: 'Lab', path: [opt.from, opt.to], to: opt.to, duration, startedAt: now, sentAt: now, receivedAt: now, leadIn: 0, brake: 0 };
        RoomExplorer.render();
        flushWrites(obs.takeRecords()); flushAttrs(obsAttr.takeRecords());
        let walkingSeen = false, maxQueue = v.queue.length, frames = 0, idx = 0;
        const sample = () => {
          if (!actor.classList.contains('is-walking')) return;
          walkingSeen = true;
          const facing = actor.dataset.facing, left = actor.classList.contains('faces-left');
          const key = facing === 'side' ? (left ? 'sideL' : 'sideR') : facing;
          facingLog.push({ facing, left, look: actor.style.getPropertyValue('--look-x') || '0px', helmetBack: getComputedStyle(actor.querySelector('.helmet-back')).translate });
          if (!samples[key]) samples[key] = {};
          if (!samples[key][actor.dataset.step]) samples[key][actor.dataset.step] = capture(actor);
        };
        while (frames < 9000) {
          const ms = opt.pattern ? opt.pattern[idx++ % opt.pattern.length] : stepMs;
          await pump(ms, 1);
          frames++;
          maxQueue = Math.max(maxQueue, v.queue.length);
          flushWrites(obs.takeRecords()); flushAttrs(obsAttr.takeRecords());
          sample();
          if (!v.queue.length && v.t - startT >= duration - 0.001) break;
          if (!v.queue.length) break;
        }
        flushWrites(obs.takeRecords()); flushAttrs(obsAttr.takeRecords());
        obs.disconnect(); obsAttr.disconnect();
        return {
          id, duration, frames, maxQueue, writes, attrLog, walkingSeen, facingLog, samples,
          changes: writes.filter(w => w.cur !== w.old).map(w => ({ t: w.t, step: w.cur })),
          queueEnd: v.queue.length, actor: state(actor)
        };
      };
      const LIFTS = {
        front: { '0': [0, 0], '1': [-3, 0], '2': [0, 0], '3': [0, -3] },
        sideR: { '0': [0, 0], '1': [-3, 0], '2': [0, 0], '3': [0, -3] },
        sideL: { '0': [0, 0], '1': [0, -3], '2': [0, 0], '3': [-3, 0] }
      };
      const assertLimbs = (got, want, msg) => {
        for (const k of ['torso', 'bl', 'br', 'al', 'ar']) check(got[k] === want[k], msg + ' ' + k + ': got ' + got[k] + ' want ' + want[k]);
      };
      const assertGeometry = (res, key, label) => {
        const seen = res.samples[key] || (key === 'front' ? res.samples.back : null);
        check(seen && ['0', '1', '2', '3'].every(st => seen[st]), label + ': all four steps sampled: ' + Object.keys(res.samples).join(','));
        for (const st of ['0', '1', '2', '3']) {
          assertLimbs(seen[st].limbs, EXPECT[key][st], label + ' step ' + st);
          check(seen[st].anim === 'none', label + ' step ' + st + ': idle suppressed while walking');
          const [el, er] = LIFTS[key][st], unit = seen[st].unit;
          check(Math.abs((seen[st].bootL - seen['0'].bootL) - el * unit) <= 0.4, label + ' step ' + st + ': left boot lifts ' + el + 'px (got ' + (seen[st].bootL - seen['0'].bootL) + ', unit ' + unit + ')');
          check(Math.abs((seen[st].bootR - seen['0'].bootR) - er * unit) <= 0.4, label + ' step ' + st + ': right boot lifts ' + er + 'px (got ' + (seen[st].bootR - seen['0'].bootR) + ', unit ' + unit + ')');
        }
        for (const [name, part] of [['helmet', 'helmet'], ['pack', 'pack']]) {
          const arr = ['0', '1', '2', '3'].map(st => seen[st][part]);
          check(arr.every(r => r && r[2] > 0 && r[3] > 0), label + ': visible ' + name + ' layer rendered');
          const dx = Math.max(...arr.map(r => r[0])) - Math.min(...arr.map(r => r[0]));
          const dy = Math.max(...arr.map(r => r[1])) - Math.min(...arr.map(r => r[1]));
          check(dx <= 0.75 && dy <= 0.75, label + ': ' + name + ' stays attached across steps (' + dx + ', ' + dy + ')');
        }
      };

      v.install();
      await pump(1000 / 60, 2);
      await settle();
      const queueAtRest0 = v.queue.length;
      check(queueAtRest0 === 0, 'no rAF loop while room actors rest: ' + queueAtRest0);

      // ---- Cadence: distance-based stepping independent of frame rate ----
      const right = paths.right;
      const c60 = await runWalk({ from: right.from, to: right.to, speed: 360 });
      check(c60.changes.map(c => c.step).join('') === '1230', '60Hz walk steps through 1-2-3-0: ' + JSON.stringify(c60.changes));
      check(c60.writes.length === 4 && c60.writes.every(w => w.old !== w.cur), '60Hz writes only discrete step changes: ' + JSON.stringify(c60.writes));
      check(c60.changes.every((c, i) => Math.abs(c.t - (i + 1) * 1000 / 15) <= 5), '60Hz boundaries at 24px intervals: ' + c60.changes.map(c => c.t).join(','));
      check(c60.maxQueue === 1 && c60.queueEnd === 0, 'walking owns one temporary rAF: ' + c60.maxQueue + '/' + c60.queueEnd);
      check(!c60.actor.walking && c60.actor.step === '0' && c60.actor.translate === '260px 120px' && c60.actor.facing === 'side' && !c60.actor.left && c60.actor.idle === 'crew-idle-torso', '60Hz walk settles to rest with facing retained: ' + JSON.stringify(c60.actor));
      const c144 = await runWalk({ from: right.from, to: right.to, speed: 360, stepMs: 1000 / 144 });
      check(c144.changes.map(c => c.step).join('') === '1230', '144Hz walks the same 4-step cycle: ' + JSON.stringify(c144.changes));
      check(c144.changes.every((c, i) => Math.abs(c.t - (i + 1) * 1000 / 15) <= 7), '144Hz boundaries stay near 24px intervals: ' + c144.changes.map(c => c.t).join(','));
      check(c144.actor.step === '0' && !c144.actor.walking, '144Hz resets at rest');
      const c30 = await runWalk({ from: right.from, to: right.to, speed: 360, stepMs: 1000 / 30 });
      check(c30.changes.map(c => c.step).join('') === '1230', '30Hz walks the same 4-step cycle: ' + JSON.stringify(c30.changes));
      check(c30.changes.every((c, i) => Math.abs(c.t - (i + 1) * 1000 / 15) <= 34), '30Hz boundaries lag at most one frame: ' + c30.changes.map(c => c.t).join(','));
      check(c30.writes.every(w => w.old !== w.cur) && c30.actor.step === '0' && !c30.actor.walking, '30Hz writes no duplicates and resets at rest');
      const irrPattern = [50, 8, 28, 12, 40, 16];
      const cIrr = await runWalk({ from: right.from, to: right.to, speed: 360, pattern: irrPattern });
      check(cIrr.changes.map(c => c.step).join('') === '1230', 'irregular pacing walks the same 4-step cycle: ' + JSON.stringify(cIrr.changes));
      check(cIrr.changes.every((c, i) => c.t >= (i + 1) * 1000 / 15 - 1 && c.t <= (i + 1) * 1000 / 15 + Math.max(...irrPattern)), 'irregular cadence stays within one frame of distance boundaries: ' + cIrr.changes.map(c => c.t).join(','));
      check(cIrr.writes.length === 4 && cIrr.actor.step === '0', 'irregular pacing writes only the four changes');
      const slow = await runWalk({ from: right.from, to: right.to, speed: 90 });
      check(slow.duration > 1300 && slow.changes.map(c => c.step).join('') === '1230', 'slower walk takes proportionally longer for the same distance: ' + slow.duration.toFixed(1) + ' ' + JSON.stringify(slow.changes));
      check(slow.changes.every((c, i) => Math.abs(c.t - (i + 1) * 800 / 3) <= 20), 'slow cadence scales with speed: ' + slow.changes.map(c => c.t).join(','));
      const drLane = paths.dr;
      const diag = await runWalk({ from: drLane.from, to: drLane.to, speed: 240 });
      check(diag.changes.map(c => c.step).join('') === '123010', 'diagonal walk accumulates distance along the path and resets mid-stride at rest: ' + JSON.stringify(diag.changes));
      check(diag.changes.slice(0, 5).every((c, i) => Math.abs(c.t - (i + 1) * 100) <= 8), 'diagonal boundaries follow path distance: ' + diag.changes.map(c => c.t).join(','));
      check(diag.changes[5].t >= diag.duration - 1 && diag.changes[5].t <= diag.duration + 25, 'stopping mid-stride immediately resets data-step to 0: ' + diag.changes[5].t + ' vs ' + diag.duration.toFixed(1));
      check(diag.actor.facing === 'side' && !diag.actor.left && diag.actor.step === '0' && !diag.actor.walking, 'equal diagonal keeps the prior side facing without flicker');
      const zero = await runWalk({ from: right.from, to: right.from, speed: 360, duration: 600 });
      check(zero.changes.length === 0 && zero.writes.length === 0 && !zero.walkingSeen, 'zero displacement never starts a gait: ' + JSON.stringify(zero.writes));
      const slideFrom = { x: 180, y: 120 }, slideTo = { x: 164, y: 120 };
      check(RoomPaths.pointValid(s, slideFrom) && RoomPaths.pointValid(s, slideTo), 'nudge points valid');
      const nudge = await runWalk({ from: slideFrom, to: slideTo, duration: 45 });
      check(nudge.walkingSeen && nudge.changes.length === 0 && nudge.writes.length === 0, 'small sub-step nudge never bursts steps: ' + JSON.stringify(nudge.writes));
      check(nudge.actor.translate === '164px 120px' && nudge.actor.facing === 'side' && nudge.actor.left && nudge.actor.step === '0', 'nudge settles at destination with left-face retained: ' + JSON.stringify(nudge.actor));

      // ---- Resync: teleport and stalled frame never burst steps ----
      await stand('pilot', right.from);
      const tpStart = clock();
      members.pilot.interior = { room: 'Lab', path: [right.from, right.to], to: right.to, duration: 1000 / 3, startedAt: tpStart, sentAt: tpStart, receivedAt: tpStart, leadIn: 0, brake: 0 };
      RoomExplorer.render();
      await pump(1000 / 60, 9);
      check(actors.pilot.dataset.step === '2' && actors.pilot.classList.contains('is-walking'), 'pre-teleport walk is mid-stride: ' + actors.pilot.dataset.step);
      const tpT = v.t, tpWrites = [];
      const flushTp = records => { for (const r of records) tpWrites.push({ t: Math.round((v.t - tpT) * 100) / 100, old: r.oldValue, cur: actors.pilot.dataset.step }); };
      const tpObs = new MutationObserver(flushTp);
      tpObs.observe(actors.pilot, { attributes: true, attributeFilter: ['data-step'], attributeOldValue: true });
      const farFrom = { x: 440, y: 120 }, farTo = { x: 540, y: 120 };
      const tpNow = clock();
      members.pilot.interior = { room: 'Lab', path: [farFrom, farTo], to: farTo, duration: 300, startedAt: tpNow - 100, sentAt: tpNow - 20, receivedAt: tpNow, leadIn: 0, brake: 0 };
      RoomExplorer.render();
      flushTp(tpObs.takeRecords());
      check(actors.pilot.dataset.step === '0' && !actors.pilot.classList.contains('is-walking') && actors.pilot.stride === 0 && actors.pilot.stepIndex === 0, 'teleport resync settles gait without a burst: step=' + actors.pilot.dataset.step + ' cls=' + actors.pilot.className);
      let tpFrames = 0;
      while (tpFrames < 200 && v.queue.length) { await pump(1000 / 60, 1); tpFrames++; flushTp(tpObs.takeRecords()); }
      tpObs.disconnect();
      const tpChanges = tpWrites.filter(w => w.old !== w.cur);
      check(tpChanges.length === 5 && tpChanges[0].old === '2' && tpChanges[0].cur === '0', 'teleport immediately clears the old step: ' + JSON.stringify(tpChanges));
      check(tpChanges.slice(1).map(c => c.cur).join('') === '1230', 'teleport resumes a normal cadence from step 0: ' + JSON.stringify(tpChanges));
      check(tpChanges[1].t >= 60 && tpChanges[1].t <= 90, 'first post-teleport step 1 waits a full stride: ' + tpChanges[1].t);
      check(tpChanges[2].t - tpChanges[1].t >= 55 && tpChanges[3].t - tpChanges[2].t >= 55 && tpChanges[4].t - tpChanges[3].t >= 10 && tpChanges[4].t - tpChanges[3].t <= 45, 'post-teleport steps are spaced, never burst: ' + JSON.stringify(tpChanges.map(c => c.t)));
      check(actors.pilot.style.translate === '540px 120px' && actors.pilot.dataset.step === '0' && !actors.pilot.classList.contains('is-walking'), 'teleport walk ends at far destination: ' + actors.pilot.style.translate);

      await stand('pilot', right.from);
      const gapT = v.t, gapWrites = [];
      const flushGap = records => { for (const r of records) if (r.oldValue !== actors.pilot.dataset.step) gapWrites.push({ t: Math.round((v.t - gapT) * 100) / 100, step: actors.pilot.dataset.step }); };
      const gapObs = new MutationObserver(flushGap);
      gapObs.observe(actors.pilot, { attributes: true, attributeFilter: ['data-step'], attributeOldValue: true });
      const gapNow = clock();
      members.pilot.interior = { room: 'Lab', path: [right.from, right.to], to: right.to, duration: 1600, startedAt: gapNow, sentAt: gapNow, receivedAt: gapNow, leadIn: 0, brake: 0 };
      RoomExplorer.render();
      await pump(1000 / 60, 30);
      flushGap(gapObs.takeRecords());
      check(actors.pilot.dataset.step === '1' && actors.pilot.classList.contains('is-walking'), 'slow long walk reaches step 1 before the stall: ' + actors.pilot.dataset.step);
      await pump(500, 1);
      flushGap(gapObs.takeRecords());
      check(actors.pilot.dataset.step === '0' && !actors.pilot.classList.contains('is-walking'), 'a long stalled frame resyncs gait to rest: ' + actors.pilot.dataset.step);
      let gf = 0;
      while (gf < 160 && v.queue.length) { await pump(1000 / 60, 1); gf++; flushGap(gapObs.takeRecords()); }
      gapObs.disconnect();
      const afterGap = gapWrites.filter(w => w.t > 1000);
      check(afterGap.length === 2 && afterGap[0].step === '1' && afterGap[1].step === '0', 'after a stall the walk resumes at a normal pace: ' + JSON.stringify(afterGap));
      check(afterGap[0].t >= 1300 && afterGap[0].t <= 1360, 'resumed step 1 waits a full stride after the stall: ' + afterGap[0].t);

      // ---- Facing, rest retention and limb geometry on the 5545 pilot ----
      const dirPlan = [
        ['right', 'side', false, '0px', 'sideR'],
        ['left', 'side', true, '0px', 'sideL'],
        ['down', 'front', false, '0px', 'front'],
        ['up', 'back', false, '0px', 'front'],
        ['dr', 'front', false, '0px', 'front'],
        ['ur', 'back', false, '2px', 'front'],
        ['ul', 'back', false, '-2px', 'front'],
        ['dl', 'front', false, '0px', 'front']
      ];
      const dirs = {};
      for (const [key, facing, left, look, geom] of dirPlan) {
        const lane = paths[key];
        const run = await runWalk({ from: lane.from, to: lane.to, speed: 360 });
        check(run.facingLog.length >= 8, 'facing sample frames recorded for ' + key + ': ' + run.facingLog.length);
        check(run.facingLog.every(f => f.facing === facing && f.left === left && f.look === look), 'walking ' + key + ' faces ' + facing + (left ? ' left' : '') + ' look ' + look + ': ' + JSON.stringify(run.facingLog[0]) + ' .. ' + JSON.stringify(run.facingLog.at(-1)));
        const hb = facing === 'back' ? (look === '2px' ? '2px' : look === '-2px' ? '-2px' : '0px') : 'none';
        check(run.facingLog.every(f => f.helmetBack === hb), 'helmet look offset ' + hb + ' while walking ' + key + ': ' + JSON.stringify([...new Set(run.facingLog.map(f => f.helmetBack))]));
        const rest = run.actor;
        const restHb = facing === 'back' ? '0px' : 'none';
        check(!rest.walking && rest.step === '0' && rest.translate === `${lane.to.x}px ${lane.to.y}px`, 'walk ' + key + ' ends at rest with step 0: ' + JSON.stringify(rest));
        check(rest.facing === facing && rest.left === left && rest.helmetBack === restHb && rest.idle === 'crew-idle-torso' && rest.look === '0px', 'walk ' + key + ' retains facing and clears look offset at rest: ' + JSON.stringify(rest));
        assertGeometry(run, geom, 'pilot 5545 ' + key);
        dirs[key] = { facing: rest.facing, left: rest.left, restLook: rest.look, helmetBackWalking: hb, samples: Object.keys(run.samples) };
      }
      check(dirs.right.left === false && dirs.left.left === true && dirs.ur.restLook === '0px' && dirs.ul.restLook === '0px', 'side mirror and look offsets retained/cleared correctly');

      // ---- Geometry for the remaining recipes (0000, 5344) on all facings ----
      const geoms = { right: 'sideR', left: 'sideL', down: 'front', up: 'front' };
      for (const id of ['crew-b', 'crew-c']) {
        for (const [key, geom] of Object.entries(geoms)) {
          const lane = paths[key];
          const run = await runWalk({ id, from: lane.from, to: lane.to, speed: 360 });
          assertGeometry(run, geom, id + ' ' + actors[id].dataset.skin.split('|')[0] + ' ' + key);
          check(run.actor.step === '0' && !run.actor.walking && run.actor.translate === `${lane.to.x}px ${lane.to.y}px`, id + ' ' + key + ' resets cleanly');
          check(run.actor.keys === 'facing,fullName,playerId,skin,step', id + ' ' + key + ' exposes no action or private keys');
        }
      }

      // ---- Short taps and reversals never strobe facing ----
      const tap1 = await runWalk({ from: { x: 140, y: 120 }, to: { x: 170, y: 120 }, speed: 1000 / 3 });
      check(tap1.facingLog.length >= 3 && tap1.facingLog.every(f => f.facing === 'side' && !f.left), 'short tap right faces side once: ' + JSON.stringify(tap1.facingLog));
      check(tap1.attrLog.filter(a => a.kind === 'facing').length === 1 && tap1.attrLog.filter(a => a.kind === 'left').length === 0, 'short tap right writes facing once and never mirrors: ' + JSON.stringify(tap1.attrLog));
      check(tap1.actor.facing === 'side' && !tap1.actor.left && tap1.actor.step === '0' && tap1.actor.translate === '170px 120px', 'short tap right rests facing side');
      const tap2 = await runWalk({ from: { x: 170, y: 120 }, to: { x: 150, y: 120 }, speed: 1000 / 2.8 });
      check(tap2.facingLog.length >= 3 && tap2.facingLog.every(f => f.facing === 'side' && f.left), 'short tap left mirrors once: ' + JSON.stringify(tap2.facingLog));
      check(tap2.attrLog.filter(a => a.kind === 'facing').length === 0 && tap2.attrLog.filter(a => a.kind === 'left').length === 1, 'short tap left toggles mirror once without rewriting facing: ' + JSON.stringify(tap2.attrLog));
      check(tap2.actor.facing === 'side' && tap2.actor.left && tap2.actor.translate === '150px 120px', 'short tap left rests facing left');
      // Restore a front-facing rest, then reverse mid-stride.
      await runWalk({ from: paths.down.from, to: paths.down.to, speed: 360 });
      await stand('pilot', { x: 150, y: 120 });
      check(actors.pilot.dataset.facing === 'front' && !actors.pilot.classList.contains('faces-left'), 'front-facing rest prepared for reversal');
      const rvWrites = [], rvLog = [];
      const flushRv = records => {
        for (const r of records) {
          if (r.attributeName === 'data-facing' && r.oldValue !== actors.pilot.dataset.facing) rvWrites.push({ kind: 'facing', old: r.oldValue, cur: actors.pilot.dataset.facing });
          if (r.attributeName === 'class' && (r.oldValue || '').split(/\s+/).includes('faces-left') !== actors.pilot.classList.contains('faces-left')) rvWrites.push({ kind: 'left', cur: actors.pilot.classList.contains('faces-left') });
        }
      };
      const rvObs = new MutationObserver(flushRv);
      rvObs.observe(actors.pilot, { attributes: true, attributeFilter: ['data-facing', 'class'], attributeOldValue: true });
      const rvSample = () => { if (actors.pilot.classList.contains('is-walking')) rvLog.push(actors.pilot.dataset.facing + '|' + actors.pilot.classList.contains('faces-left')); };
      const leg1From = { x: 150, y: 120 }, leg1To = { x: 250, y: 120 };
      let rvNow = clock();
      members.pilot.interior = { room: 'Lab', path: [leg1From, leg1To], to: leg1To, duration: 1000 / 3.6, startedAt: rvNow, sentAt: rvNow, receivedAt: rvNow, leadIn: 0, brake: 0 };
      RoomExplorer.render();
      for (let i = 0; i < 4; i++) { await pump(1000 / 60, 1); rvSample(); }
      check(actors.pilot.dataset.facing === 'side' && !actors.pilot.classList.contains('faces-left'), 'reversal leg 1 faces right');
      const posStr = actors.pilot.style.translate.split(' ');
      const cur = { x: parseFloat(posStr[0]), y: parseFloat(posStr[1]) };
      const revTo = { x: cur.x - 90, y: cur.y };
      rvNow = clock();
      members.pilot.interior = { room: 'Lab', path: [cur, revTo], to: revTo, duration: 90 / 360 * 1000, startedAt: rvNow, sentAt: rvNow, receivedAt: rvNow, leadIn: 0, brake: 0 };
      RoomExplorer.render();
      let rvFrames = 0;
      while (rvFrames < 200 && v.queue.length) { await pump(1000 / 60, 1); rvFrames++; rvSample(); }
      flushRv(rvObs.takeRecords());
      rvObs.disconnect();
      const rvSplit = rvLog.indexOf('side|true');
      check(rvLog.length >= 12 && rvLog.slice(0, rvSplit).every(v => v === 'side|false') && rvSplit > 0 && rvLog.slice(rvSplit).every(v => v === 'side|true'), 'mid-walk reversal flips mirror once without facing flicker: ' + JSON.stringify(rvLog));
      check(rvWrites.filter(w => w.kind === 'facing').length === 1 && rvWrites.filter(w => w.kind === 'left').length === 1 && rvWrites.find(w => w.kind === 'left').cur === true, 'reversal writes facing once and mirrors once: ' + JSON.stringify(rvWrites));
      check(!actors.pilot.classList.contains('is-walking') && actors.pilot.dataset.step === '0' && actors.pilot.dataset.facing === 'side' && actors.pilot.classList.contains('faces-left'), 'reversal settles facing left at rest: ' + JSON.stringify(state(actors.pilot)));

      // ---- Offscreen culling pauses idle animation and step writes until the camera returns ----
      await stand('pilot', right.from);
      const view = Pilot.viewportRect(48);
      let off = null;
      for (let x = 900; x <= 1230 && !off; x += 20) for (let y = 120; y <= 580 && !off; y += 20) {
        const from = { x, y }, to = { x: x + 120, y };
        if (from.x - 56 > view.right && RoomPaths.pointValid(s, from) && RoomPaths.pointValid(s, to) && RoomPaths.segmentClear(s, from, to, 0)) off = { from, to };
      }
      check(!!off, 'found an offscreen lane for culling test: ' + JSON.stringify(view));
      await stand('crew-c', off.from);
      const cc = actors['crew-c'];
      check(cc.classList.contains('is-offscreen'), 'crew-c parked beyond the camera is culled: ' + JSON.stringify(Pilot.viewportRect(48)));
      const idleCs = getComputedStyle(cc.querySelector('.suit-upper'));
      check(idleCs.animationName === 'crew-idle-torso' && idleCs.animationPlayState === 'paused', 'offscreen idle animation is paused: ' + idleCs.animationName + '/' + idleCs.animationPlayState);
      const offRun = await runWalk({ id: 'crew-c', from: off.from, to: off.to, speed: 240 });
      check(offRun.changes.length === 0 && offRun.writes.length === 0, 'offscreen actor never writes step frames: ' + JSON.stringify(offRun.writes));
      check(offRun.walkingSeen && offRun.actor.step === '0' && offRun.actor.offscreen && !offRun.actor.walking && offRun.actor.translate === `${off.to.x}px ${off.to.y}px`, 'offscreen actor walked silently to rest: ' + JSON.stringify(offRun.actor));
      const target = off.from;
      let pilotSpot = null;
      for (let dx = 160; dx <= 240 && !pilotSpot; dx += 20) for (const dy of [0, 20, -20, 40, -40, 60, -60]) {
        const p = { x: target.x - dx, y: target.y + dy };
        if (RoomPaths.pointValid(s, p)) { pilotSpot = p; break; }
      }
      check(!!pilotSpot, 'found pilot vantage overlooking crew-c');
      const panWrites = [];
      const panFlush = records => { for (const r of records) if (r.oldValue !== cc.dataset.step) panWrites.push(cc.dataset.step); };
      const panObs = new MutationObserver(panFlush);
      panObs.observe(cc, { attributes: true, attributeFilter: ['data-step'], attributeOldValue: true });
      await stand('pilot', pilotSpot);
      panFlush(panObs.takeRecords());
      panObs.disconnect();
      check(!cc.classList.contains('is-offscreen'), 'camera pan brings crew-c back on screen: ' + JSON.stringify(Pilot.viewportRect(48)));
      check(panWrites.length === 0 && cc.dataset.step === '0' && !cc.classList.contains('is-walking'), 'returning on screen causes no step burst: ' + JSON.stringify(panWrites));
      const onCs = getComputedStyle(cc.querySelector('.suit-upper'));
      check(onCs.animationName === 'crew-idle-torso' && onCs.animationPlayState === 'running', 'onscreen idle resumes once panned in: ' + onCs.animationName + '/' + onCs.animationPlayState);
      const onRun = await runWalk({ id: 'crew-c', from: off.to, to: off.from, speed: 240 });
      check(!onRun.actor.offscreen && onRun.changes.map(c => c.step).join('') === '1230' && onRun.changes.every((c, i) => Math.abs(c.t - (i + 1) * 100) <= 6), 'onscreen peer walks with discrete steps at 24px intervals: ' + JSON.stringify(onRun.changes));
      check(onRun.actor.facing === 'side' && onRun.actor.left && onRun.actor.step === '0' && !onRun.actor.walking && onRun.actor.keys === 'facing,fullName,playerId,skin,step', 'onscreen peer settles facing left without extra keys: ' + JSON.stringify(onRun.actor));

      // ---- Stale peer packets are ignored; peer stop resolves to rest ----
      await stand('crew-b', right.from);
      await stand('pilot', right.to);
      const cb = actors['crew-b'];
      const cbWrites = [];
      const flushCb = records => { for (const r of records) if (r.oldValue !== cb.dataset.step) cbWrites.push({ old: r.oldValue, cur: cb.dataset.step }); };
      const cbObs = new MutationObserver(flushCb);
      cbObs.observe(cb, { attributes: true, attributeFilter: ['data-step'], attributeOldValue: true });
      const p1 = clock();
      fire('room_walk', { room: 'Lab', playerId: 'crew-b', path: [right.from, right.to], to: right.to, duration: 600, startedAt: p1, sentAt: p1, leadIn: 0, brake: 0, requestId: 'anim-1' });
      await pump(1000 / 60, 10);
      flushCb(cbObs.takeRecords());
      check(cb.classList.contains('is-walking') && cb.dataset.step !== '0', 'peer room_walk packet animates the remote actor: ' + cb.dataset.step);
      const stopAt = clock();
      fire('room_walk', { room: 'Lab', playerId: 'crew-b', path: [right.to], to: right.to, duration: 0, startedAt: stopAt, sentAt: stopAt, leadIn: 0, brake: 0, requestId: 'anim-2' });
      await settle();
      flushCb(cbObs.takeRecords());
      check(cb.style.translate === '260px 120px' && !cb.classList.contains('is-walking') && cb.dataset.step === '0', 'peer stop packet settles actor at rest: ' + cb.style.translate + ' ' + cb.className);
      const cbCountBeforeStale = cbWrites.length;
      const staleAt = clock() - 400;
      fire('room_walk', { room: 'Lab', playerId: 'crew-b', path: [right.from, right.to], to: right.to, duration: 600, startedAt: staleAt, sentAt: staleAt, leadIn: 0, brake: 0, requestId: 'anim-0' });
      await pump(1000 / 60, 8);
      flushCb(cbObs.takeRecords());
      cbObs.disconnect();
      check(cbWrites.length === cbCountBeforeStale && !cb.classList.contains('is-walking') && cb.style.translate === '260px 120px' && cb.dataset.step === '0', 'stale room_walk is ignored without rewinding the peer: ' + JSON.stringify(cbWrites.slice(cbCountBeforeStale)));
      check(cb.dataset.facing === 'side' && !cb.classList.contains('faces-left') && cb.dataset.skin.startsWith('0000|1|'), 'peer retains facing and recipe after stale packets');

      // ---- Rest cost, DOM stability and cached skins ----
      await stand('pilot', right.from);
      await pump(1000 / 60, 3);
      const queueAtRestEnd = v.queue.length;
      check(queueAtRestEnd === 0, 'no rAF loop remains once every actor rests: ' + queueAtRestEnd);
      check(document.querySelectorAll('#room-interior .interior-person').length === 3, 'actor DOM count stays at three after every walk');
      for (const [id, ref] of Object.entries(skinRefs)) {
        const a = actors[id];
        check(a === ref.node && a.isConnected && a.querySelector('.flight-suit') === ref.svg && a.querySelector('.interior-suit').innerHTML === ref.html && a.dataset.skin === ref.skin, id + ' skin and nodes were never rebuilt during motion');
        check(['facing', 'fullName', 'playerId', 'skin', 'step'].every(k => k in a.dataset) && !('action' in a.dataset), id + ' dataset holds only public motion keys');
      }
      const summary = {
        queueAtRest0, queueAtRestEnd,
        cadence: { c60: c60.changes, c144: c144.changes, c30: c30.changes, irr: cIrr.changes, slow: slow.changes, diag: diag.changes },
        dirs,
        culling: { off, pilotSpot, offscreenWrites: offRun.writes.length, onscreenSteps: onRun.changes.length },
        teleport: tpChanges, gap: afterGap
      };
      v.restore();
      RoomExplorer.reset();
      RoomExplorer.open();
      await wait(120);
      check(actors.pilot.classList.contains('is-walking') === false && idleState(actors.pilot) === 'crew-idle-torso', 'real-time idle resumes after restoring the clock');
      return summary;
    }, EXPECT);
    check(virtualReport.queueAtRest0 === 0 && virtualReport.queueAtRestEnd === 0, 'virtual clock left no scheduled frames');
    check(virtualReport.cadence.c60.length === 4 && virtualReport.cadence.c30.length === 4 && virtualReport.cadence.c144.length === 4 && virtualReport.cadence.irr.length === 4, 'every frame rate produced four discrete steps');
    check(virtualReport.culling.offscreenWrites === 0 && virtualReport.culling.onscreenSteps === 4, 'culling held writes at zero offscreen and resumed onscreen');
  } finally {
    await captureChecks(page);
    await page.close();
  }
}

async function lockerLandingSuite(browser, url, errors) {
  const page = await bootPage(browser, url, { viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' }, errors, 'locker');
  const sockets = [];
  try {
    await installPageCheck(page);
    await page.evaluate((delays) => {
      const d = (id, seat) => Suits.idleDelay(id, seat);
      check(d('pilot', 0) === delays.pilot0, 'idle delay matches deterministic FNV contract');
      check(d('pilot', 0) === d('pilot', 0) && d('pilot', 0) !== d('pilot', 1), 'delay is stable per seat');
      check(matchMedia('(prefers-reduced-motion: no-preference)').matches, 'no-preference media active');
      check(document.documentElement.dataset.moving === 'on', 'root moving flag starts on');
      const launcher = document.querySelector('.locker-launch .flight-suit');
      check(launcher && getComputedStyle(launcher.querySelector('.suit-upper')).animationName === 'none', 'launcher art stays static');
      check(document.querySelectorAll('#application .player-avatar').length === 0, 'landing has no avatar idle consumer');
      const oldRole = G.role;
      G.role = 'parasite';
      check(d('pilot', 0) === delays.pilot0, 'role mutation cannot change idle delay');
      G.role = oldRole;
    }, { pilot0: fnvDelay('pilot', 0) });
    await snap(page, 'landing-1440x900.png');
    await page.click('.locker-launch');
    await page.waitForSelector('#suit-locker[open]');
    const setRecipe = async r => { for (let i = 0; i < 4; i++) await page.selectOption('#suit-locker [data-slot="' + i + '"]', r[i]); };
    await setRecipe('5545');
    await page.evaluate(async (expected) => {
      const table = document.querySelector('.turntable');
      const up = table.querySelector(':scope > .flight-suit .suit-upper');
      const cs = getComputedStyle(up);
      check(cs.animationName === 'crew-idle-torso', 'locker idle torso animation active');
      check(cs.animationDuration === '4.2s' && cs.animationTimingFunction === 'steps(1)', 'locker idle uses stepped 4.2s timing');
      check(parseFloat(cs.animationDelay) === parseFloat(expected), 'locker idle delay follows recipe and seat');
      check(table.style.getPropertyValue('--idle-delay') === expected, 'locker sets public --idle-delay');
      const svg = table.querySelector(':scope > .flight-suit');
      for (const [sel, name] of [['.helmet-front', 'crew-idle-head'], ['.arm-left', 'crew-idle-shoulder-left'], ['.arm-right', 'crew-idle-shoulder-right']]) {
        check(getComputedStyle(svg.querySelector(sel)).animationName === name, 'locker idle ' + sel + ' follows contract');
      }
      check(getComputedStyle(svg.querySelector('.boot-left')).animationName === 'none' && getComputedStyle(svg.querySelector('.boot-right')).animationName === 'none', 'idle leaves boots untouched');
      check(getComputedStyle(table.querySelector('.deck-scale .suit-upper')).animationName === 'none', 'deck-scale preview never idles');
      check(getComputedStyle(table.querySelector('.deck-scale .helmet-front')).animationName === 'none', 'deck-scale head never idles');
      for (const el of document.querySelectorAll('#suit-locker .locker-part .suit-upper')) check(getComputedStyle(el).animationName === 'none', 'slot thumbnails stay static');
      const lobby = document.querySelector('#lobby-suit .suit-upper');
      check(!lobby || getComputedStyle(lobby).animationName === 'none', 'lobby launcher stays static while hidden');
      const bootsRest = ['.boot-left', '.boot-right'].map(s => svg.querySelector(s).getBoundingClientRect().bottom);
      // Freeze all four idle animations and sample stepped keyframes through the negative delay.
      const idleAnims = svg.getAnimations({ subtree: true }).filter(a => /^crew-idle-/.test(a.animationName));
      const anim = idleAnims.find(a => a.animationName === 'crew-idle-torso');
      check(idleAnims.length === 4 && anim && anim.effect.getTiming().duration === 4200 && anim.effect.getTiming().delay === Math.round(parseFloat(expected) * 1000), 'WAAPI delay/duration match CSS');
      check(idleAnims.every(a => a.effect.getTiming().delay === anim.effect.getTiming().delay), 'locker idle parts share the recipe/seat delay');
      idleAnims.forEach(a => a.pause());
      const delayMs = anim.effect.getTiming().delay;
      const sample = phase => {
        idleAnims.forEach(a => { a.currentTime = 4200 + delayMs + phase * 4200; });
        return {
          torso: getComputedStyle(up).translate,
          head: getComputedStyle(svg.querySelector('.helmet-front')).translate,
          al: getComputedStyle(svg.querySelector('.arm-left')).translate,
          ar: getComputedStyle(svg.querySelector('.arm-right')).translate
        };
      };
      const rest = sample(0.2), torso = sample(0.4), all = sample(0.5), late = sample(0.72);
      check(rest.torso === '0px' && rest.head === '0px', 'idle rest frame is grounded');
      check(torso.torso === '0px -1px' && torso.head === '0px', 'torso lifts 1px at 38-62% while head rests');
      check(all.torso === '0px -1px' && all.head === '0px -1px' && all.al === '-1px' && all.ar === '1px', 'head and shoulders step at 44-60%');
      check(late.torso === '0px' && late.head === '0px' && late.al === '0px' && late.ar === '0px', 'idle returns to rest after 63%');
      idleAnims.forEach(a => a.play());
      const bootsAfter = ['.boot-left', '.boot-right'].map(s => svg.querySelector(s).getBoundingClientRect().bottom);
      check(bootsRest.every((v, i) => Math.abs(v - bootsAfter[i]) < 0.6), 'idle breathing anchors both boots');
    }, fnvDelay('5545', 0));
    await snap(page, 'locker-idle-1440x900.png');

    // Virtual clock: the locker preview must reuse the shared stepped 4-step cycle.
    const walkReport = await page.evaluate(async () => {
      const table = document.querySelector('.turntable');
      const walkBtn = document.querySelector('#suit-walk');
      const facingInputs = [...document.querySelectorAll('[data-view]')];
      const before = {
        layer: document.querySelector('#suit-locker').getBoundingClientRect().top,
        anim: getComputedStyle(table.querySelector(':scope > .flight-suit .suit-upper')).animationName
      };
      const nativeNow = performance.now.bind(performance);
      const nativeRaf = window.requestAnimationFrame.bind(window);
      const nativeCancel = window.cancelAnimationFrame.bind(window);
      const v = {
        base: nativeNow(), t: 0, queue: [], id: 1,
        install() {
          performance.now = () => v.base + v.t;
          window.requestAnimationFrame = cb => { const id = v.id++; v.queue.push({ id, cb }); return id; };
          window.cancelAnimationFrame = id => { v.queue = v.queue.filter(q => q.id !== id); };
        },
        restore() {
          performance.now = nativeNow;
          window.requestAnimationFrame = nativeRaf;
          window.cancelAnimationFrame = nativeCancel;
          v.queue = [];
        }
      };
      const pump = async (step, n = 1) => {
        for (let i = 0; i < n; i++) {
          v.t += step;
          const q = v.queue.splice(0);
          for (const item of q) item.cb(v.base + v.t);
          await Promise.resolve();
        }
      };
      const read = () => {
        const svg = table.querySelector(':scope > .flight-suit');
        const q = s => svg.querySelector(s);
        return {
          walking: table.classList.contains('is-walking'),
          step: table.dataset.step,
          facing: table.dataset.facing,
          left: table.classList.contains('faces-left'),
          x: table.style.getPropertyValue('--preview-x'),
          torso: getComputedStyle(q('.suit-upper')).translate,
          bl: getComputedStyle(q('.boot-left')).translate,
          br: getComputedStyle(q('.boot-right')).translate,
          al: getComputedStyle(q('.arm-left')).translate,
          ar: getComputedStyle(q('.arm-right')).translate
        };
      };
      let emits = 0;
      const origEmit = socket.emit.bind(socket);
      socket.emit = (...args) => { if (String(args[0]).includes('suit') || String(args[0]).includes('walk')) emits++; return origEmit(...args); };
      v.install();
      await pump(1000 / 60, 3);
      const baseline = v.queue.length;
      const views = {};
      let maxQueue = baseline;
      for (const view of ['front', 'right', 'left', 'back']) {
        facingInputs.find(b => b.dataset.view === view).click();
        await pump(1000 / 60, 2);
        walkBtn.click();
        check(walkBtn.getAttribute('aria-pressed') === 'true', 'walk toggle pressed for ' + view);
        const first = read();
        check(first.walking && first.step === '0', 'walk starts on step 0 for ' + view);
        const seen = {}, offsets = new Set(), flSeen = new Set(), transitions = [];
        let lastStep = first.step, lastFl = first.left, minX = 999, maxX = -999, badX = null, badLimb = null;
        const startT = v.t;
        for (let i = 0; i < 162; i++) {
          await pump(1000 / 60);
          const r = read();
          if (!r.walking) badLimb = 'stopped early ' + view;
          maxQueue = Math.max(maxQueue, v.queue.length);
          const m = /^(-?\d+)px$/.exec(r.x);
          if (!m) badX = r.x; else { const n = +m[1]; minX = Math.min(minX, n); maxX = Math.max(maxX, n); offsets.add(n); }
          flSeen.add(r.left);
          if (r.step !== lastStep) { transitions.push({ t: Math.round(v.t - startT), from: lastStep, to: r.step }); lastStep = r.step; }
          if (r.left !== lastFl) lastFl = r.left;
          const key = r.facing === 'side' ? (r.left ? 'sideL' : 'sideR') : r.facing;
          if (!seen[r.step]) seen[r.step] = { ...r, key };
        }
        check(!badX, 'preview offset stays integer px for ' + view + ': ' + badX);
        check(!badLimb, 'locker walk stays active for ' + view + ': ' + badLimb);
        check(minX >= -48 && maxX <= 48, 'preview offset stays bounded ±48 for ' + view);
        check(Math.abs(minX + 48) <= 1 && Math.abs(maxX - 48) <= 1, 'preview touches both walk limits for ' + view + ': ' + minX + '..' + maxX);
        check(Object.keys(seen).sort().join('') === '0123', 'all four steps render in locker for ' + view + ': ' + Object.keys(seen));
        check(transitions.length >= 5 && transitions.every((x, i) => i === 0 || x.t > transitions[i - 1].t), 'step transitions are monotonic for ' + view);
        const firstStep = transitions.find(x => x.to === '1');
        check(firstStep && firstStep.t >= 490 && firstStep.t <= 535, 'locker stride advances at 48px/s cadence for ' + view + ': ' + (firstStep && firstStep.t));
        if (view === 'right' || view === 'left') {
          check(flSeen.has(true) && flSeen.has(false), 'side view mirrors when bouncing for ' + view);
          check(firstStep && firstStep.to === '1', 'side bounce resets stride before step 1');
        } else {
          check(flSeen.size === 1 && flSeen.has(false), 'front/back never mirror for ' + view);
        }
        views[view] = { seen, transitions, minX, maxX, flSeen: [...flSeen] };
        walkBtn.click();
        await pump(1000 / 60, 2);
        const stopped = read();
        check(!stopped.walking && stopped.step === '0', 'stop resets is-walking and step 0 for ' + view);
        check(stopped.x === '', 'stop clears --preview-x for ' + view);
        check(stopped.left === (view === 'left'), 'stop retains faces-left only for left view: ' + view);
        check(walkBtn.getAttribute('aria-pressed') === 'false', 'stop clears aria-pressed');
        check(getComputedStyle(table.querySelector(':scope > .flight-suit .suit-upper')).animationName === 'crew-idle-torso', 'idle resumes after stop for ' + view);
      }
      // Stop mid-stride, facing change resets phase, resize resets phase, close resets state.
      facingInputs.find(b => b.dataset.view === 'right').click();
      walkBtn.click();
      await pump(1000 / 60, 22);
      const mid = read();
      check(mid.walking && mid.x !== '' && mid.x !== '-48px' && mid.x !== '0px', 'mid-walk offset is populated');
      walkBtn.click();
      const stoppedMid = read();
      check(!stoppedMid.walking && stoppedMid.step === '0' && stoppedMid.x === '', 'mid-walk stop resets immediately');
      walkBtn.click();
      await pump(1000 / 60, 18);
      facingInputs.find(b => b.dataset.view === 'left').click();
      const changed = read();
      check(changed.walking && changed.left && changed.step === '0' && changed.x === '48px', 'changing view restarts the walk at its new origin');
      window.dispatchEvent(new Event('resize'));
      const resized = read();
      check(resized.walking && resized.left && resized.step === '0' && resized.x === '48px', 'resize restarts the preview phase');
      await pump(1000 / 60, 10);
      walkBtn.click();
      await pump(1000 / 60, 2);
      check(v.queue.length === baseline, 'stopped locker adds no permanent rAF: ' + v.queue.length + ' vs ' + baseline);
      check(maxQueue > baseline, 'walking locker owns a temporary rAF');
      // Closing while walking resets everything; reopening starts from idle/front.
      walkBtn.click();
      await pump(1000 / 60, 12);
      document.querySelector('#suit-locker button[value="cancel"]').click();
      await wait(20); // dialog close event runs in a follow-up task
      const closed = read();
      check(!closed.walking && closed.step === '0' && closed.x === '' && !closed.left && closed.facing === 'front', 'closing dialog stops and cleans walk state');
      check(walkBtn.getAttribute('aria-pressed') === 'false', 'closing clears walk toggle');
      document.querySelector('.locker-launch').click();
      await pump(1000 / 60, 2);
      const reopened = read();
      check(!reopened.walking && reopened.step === '0' && reopened.x === '' && reopened.facing === 'front' && !reopened.left, 'reopening dialog is clean');
      socket.emit = origEmit;
      const after = {
        layer: document.querySelector('#suit-locker').getBoundingClientRect().top,
        anim: getComputedStyle(table.querySelector(':scope > .flight-suit .suit-upper')).animationName
      };
      v.restore();
      window.dispatchEvent(new Event('resize'));
      return { baseline, maxQueue, emits, views, before, after };
    });
    check(walkReport.emits === 0, 'locker preview emits zero socket events: ' + walkReport.emits);
    check(walkReport.baseline === 0 && walkReport.maxQueue === 1, 'locker walk owns exactly one temporary rAF and none at rest: ' + walkReport.baseline + '/' + walkReport.maxQueue);
    check(walkReport.after.anim === 'crew-idle-torso', 'idle animation restored after virtual clock');
    for (const view of ['front', 'right', 'left', 'back']) {
      const seen = walkReport.views[view].seen;
      for (const step of ['0', '1', '2', '3']) {
        const key = seen[step].key === 'back' ? 'front' : seen[step].key;
        assert.deepEqual({ torso: seen[step].torso, bl: seen[step].bl, br: seen[step].br, al: seen[step].al, ar: seen[step].ar }, EXPECT[key][step], `locker ${view} step ${step} (${key}) limb geometry`);
      }
    }
    check(walkReport.views.front.seen['1'].facing === 'front' && walkReport.views.back.seen['1'].facing === 'back', 'locker front/back facings preserved');

    // Real-time walk screenshot for the sheet.
    await page.click('[data-view="front"]');
    await page.click('#suit-walk');
    await sleep(560);
    await snap(page, 'locker-walk-1440x900.png');
    await page.click('#suit-walk');

    // Responsive matrix and ±48px suit fit inside the turntable.
    for (const [width, height] of [[1440, 900], [1920, 1080], [1024, 768], [390, 844], [360, 800], [844, 390]]) {
      await page.setViewportSize({ width, height });
      await sleep(60);
      const fit = await page.evaluate(() => {
        const d = document.querySelector('#suit-locker');
        const dr = d.getBoundingClientRect();
        const t = d.querySelector('.turntable');
        const suit = t.querySelector(':scope > .flight-suit');
        t.classList.add('is-walking');
        const out = {};
        for (const x of [48, -48]) {
          t.style.setProperty('--preview-x', x + 'px');
          t.dataset.step = x > 0 ? '3' : '1';
          const sr = suit.getBoundingClientRect(), tr = t.getBoundingClientRect();
          out[x] = { fits: sr.left >= tr.left - 1 && sr.right <= tr.right + 1 && sr.top >= tr.top - 1 && sr.bottom <= tr.bottom + 1, suit: [Math.round(sr.left), Math.round(sr.right), Math.round(sr.top), Math.round(sr.bottom)], table: [Math.round(tr.left), Math.round(tr.right), Math.round(tr.top), Math.round(tr.bottom)] };
        }
        t.classList.remove('is-walking');
        t.style.removeProperty('--preview-x');
        t.dataset.step = '0';
        return {
          width: innerWidth, height: innerHeight,
          dialogFit: dr.left >= -1 && dr.right <= innerWidth + 1 && dr.top >= -1 && dr.bottom <= innerHeight + 1,
          scrollFit: d.scrollWidth <= d.clientWidth + 2,
          docFit: document.documentElement.scrollWidth <= innerWidth + 1,
          deckAnim: getComputedStyle(d.querySelector('.deck-scale .suit-upper')).animationName,
          bounds: out
        };
      });
      check(fit.dialogFit, `locker dialog fits ${width}x${height}`);
      check(fit.scrollFit, `locker dialog has no horizontal scroll ${width}x${height}`);
      check(fit.docFit, `page has no horizontal overflow with locker ${width}x${height}`);
      check(fit.deckAnim === 'none', `deck-scale static at ${width}x${height}`);
      check(fit.bounds[48].fits && fit.bounds[-48].fits, `preview suit stays in turntable at ±48px for ${width}x${height}: ${JSON.stringify(fit.bounds)}`);
      if (SHEET_DIR) {
        await snap(page, `locker-${width}x${height}.png`);
        if (width === 390) { await page.click('#suit-walk'); await sleep(560); await snap(page, 'locker-walk-390x844.png'); await page.click('#suit-walk'); }
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await sleep(60);

    // Equip, persist, reload, then create a real room for a real peer leak check.
    await setRecipe('5545');
    await page.click('#suit-locker button[value="save"]');
    await page.waitForSelector('#suit-locker', { state: 'hidden' });
    check(await page.evaluate(() => Suits.look) === '5545', 'equipped recipe saves locally');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof socket !== 'undefined' && socket.connected && !loading.visible && window.Suits && window.RoomExplorer);
    await installPageCheck(page);
    check(await page.evaluate(() => Suits.look) === '5545', 'recipe persists across reload');
    await page.click('#screen-landing .btn-primary');
    await page.fill('#create-name', 'Anim pilot');
    await page.click('#btn-create-room');
    await page.waitForSelector('#screen-lobby.active');
    const host = await page.evaluate(() => ({ roomId: G.roomId, playerId: G.playerId }));
    const peer = io(url, { transports: ['websocket'], reconnection: false });
    sockets.push(peer);
    if (!peer.connected) await once(peer, 'connect');
    const joined = once(peer, 'room_joined');
    peer.emit('join_room', { roomId: host.roomId, playerName: 'Second pilot', look: '5243' });
    const joinedData = await joined;
    check(joinedData.players.length === 2, 'real peer joined the lobby');
    for (const p of joinedData.players) {
      const extra = Object.keys(p).filter(k => !allowedPlayerKeys.includes(k));
      check(extra.length === 0, 'room_joined player leaks only public keys: ' + extra.join(','));
      check(!('role' in p) && !('variant' in p) && !('action' in p) && !('repairing' in p) && !('task' in p), 'room_joined has no private role/repair/task state');
      check(Number.isInteger(p.crewSeat), 'peer seat is public integer');
    }
    await page.waitForFunction(() => document.querySelectorAll('#lobby-players .player-avatar').length === 2);
    await page.waitForTimeout(80); // roster render settles custom properties before measuring computed styles
    await page.evaluate(async () => {
      const cards = [...document.querySelectorAll('#lobby-players .player-avatar')];
      const rows = cards.map(el => {
        const svg = el.querySelector('.flight-suit');
        const up = svg.querySelector('.suit-upper');
        const cs = getComputedStyle(up);
        return {
          delay: el.style.getPropertyValue('--idle-delay'),
          up: cs.animationName, dur: cs.animationDuration, timing: cs.animationTimingFunction, delayCs: cs.animationDelay,
          boots: [getComputedStyle(svg.querySelector('.boot-left')).animationName, getComputedStyle(svg.querySelector('.boot-right')).animationName],
          crisp: svg.getAttribute('shape-rendering'),
          head: getComputedStyle(svg.querySelector('.helmet-front')).animationName,
          al: getComputedStyle(svg.querySelector('.arm-left')).animationName,
          ar: getComputedStyle(svg.querySelector('.arm-right')).animationName
        };
      });
      check(rows.length === 2, 'two lobby avatars rendered');
      check(rows.every(r => r.up === 'crew-idle-torso' && r.head === 'crew-idle-head' && r.al === 'crew-idle-shoulder-left' && r.ar === 'crew-idle-shoulder-right'), 'lobby avatars breathe with stepped idle');
      check(rows.every(r => r.dur === '4.2s' && r.timing === 'steps(1)' && r.boots.every(x => x === 'none') && r.crisp === 'crispEdges'), 'lobby idle timing/boots/crisp edges valid');
      const expected = G.players.map(p => Suits.idleDelay(p.id, p.crewSeat));
      check(rows.map(r => r.delay).join('|') === expected.join('|'), 'lobby --idle-delay matches public player/seat data');
      check(rows.every(r => parseFloat(r.delayCs) === parseFloat(r.delay)), 'computed delay equals inline custom property: ' + JSON.stringify(rows.map(r => [r.delay, r.delayCs])));
      check(expected[0] !== expected[1], 'lobby crew do not breathe in lockstep');
      const lobbySuit = document.querySelector('#lobby-suit');
      check(!lobbySuit || (lobbySuit.getAnimations({ subtree: true }).length === 0 && !lobbySuit.querySelector('.suit-upper')), 'lobby suit launcher carries no idle avatar');
      // A meeting avatar inserted later uses the same artwork but gets no idle loop.
      const m = document.createElement('span');
      m.className = 'meeting-player-avatar';
      m.innerHTML = Suits.draw('#6cebd6', '5545', 0);
      document.body.append(m);
      check(getComputedStyle(m.querySelector('.suit-upper')).animationName === 'none', 'meeting avatar stays static');
      m.remove();
      await wait(60);
    });
    await snap(page, 'lobby-idle-1440x900.png');
  } finally {
    for (const s of sockets) s.disconnect();
    await captureChecks(page);
    await page.close();
  }
}

async function reducedMotionSuite(browser, url, errors) {
  // Page C1: OS-level prefers-reduced-motion: reduce. Static cues only, nothing animates.
  const page = await bootPage(browser, url, { viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' }, errors, 'reduced');
  try {
    await installPageCheck(page);
    await page.evaluate(() => {
      check(matchMedia('(prefers-reduced-motion: reduce)').matches, 'OS reduce media query is active');
      check(!matchMedia('(prefers-reduced-motion: no-preference)').matches, 'no-preference media query is inactive under reduce');
      check(document.documentElement.dataset.moving === 'off', 'reduced motion boots root data-moving=off: ' + document.documentElement.dataset.moving);
      check(Suits.reducedMotion() === true, 'Suits.reducedMotion() reports reduce');
      check(getComputedStyle(document.querySelector('.locker-launch .flight-suit .suit-upper')).animationName === 'none', 'landing launcher stays static under reduce');
      const all = [...document.querySelectorAll('#application *')];
      const animated = all.filter(el => getComputedStyle(el).animationName !== 'none');
      check(animated.length === 0, 'global reduce kill leaves no CSS animation inside the application: ' + animated.slice(0, 5).map(el => el.tagName + '.' + el.className).join(','));
      const transitions = all.filter(el => getComputedStyle(el).transitionDuration !== '0s');
      check(transitions.length === 0, 'global reduce kill removes transitions inside the application: ' + transitions.length);
    });
    await page.click('.locker-launch');
    await page.waitForSelector('#suit-locker[open]');
    await page.evaluate(async () => {
      const table = document.querySelector('#suit-locker .turntable');
      const svg = table.querySelector(':scope > .flight-suit');
      const cs = sel => getComputedStyle(svg.querySelector(sel));
      const read = () => ({
        upper: getComputedStyle(table.querySelector('.suit-upper')).animationName,
        torso: cs('.suit-upper').translate, bl: cs('.boot-left').translate, br: cs('.boot-right').translate,
        al: cs('.arm-left').translate, ar: cs('.arm-right').translate,
        head: cs('.helmet-front').animationName,
        step: table.dataset.step, facing: table.dataset.facing, left: table.classList.contains('faces-left'),
        walking: table.classList.contains('is-walking'), x: table.style.getPropertyValue('--preview-x'),
        anims: svg.getAnimations({ subtree: true }).length
      });
      const idle = read();
      check(idle.upper === 'none' && idle.head === 'none' && idle.anims === 0 && !idle.walking && idle.step === '0', 'locker idle is static under reduce: ' + JSON.stringify(idle));
      check(getComputedStyle(table.querySelector('.deck-scale .suit-upper')).animationName === 'none', 'deck-scale stays static under reduce');
      const idleAnims = table.getAnimations({ subtree: true }).length;
      check(idleAnims === 0, 'locker owns no Web Animations while idle under reduce: ' + idleAnims);
      // suits.cjs:87 contract: the first .turntable .suit-upper must report animationName none while walking.
      document.querySelector('#suit-walk').click();
      check(document.querySelector('#suit-walk').getAttribute('aria-pressed') === 'true', 'reduced locker walk toggles pressed state');
      await wait(280);
      const front = read();
      check(front.upper === 'none' && front.walking && front.step === '1' && front.x === '' && front.anims === 0 && front.head === 'none', 'reduced locker walk keeps .suit-upper none, static step 1 and no travel/rAF: ' + JSON.stringify(front));
      check(front.torso === '0px -1px' && front.bl === '0px -3px' && front.br === '0px' && front.al === '0px 1px' && front.ar === '0px -2px', 'reduced locker walk holds the static front passing pose: ' + JSON.stringify(front));
      check(front.facing === 'front' && !front.left, 'reduced locker walk keeps front facing');
      document.querySelector('#suit-locker [data-view="right"]').click();
      await wait(60);
      const right = read();
      check(right.facing === 'side' && !right.left && right.step === '1' && right.upper === 'none' && right.x === '' && right.walking, 'reduced locker right view stays walking in place at step 1: ' + JSON.stringify(right));
      check(right.torso === '0px -1px' && right.bl === '-1px -3px' && right.br === '1px' && right.al === '0px 1px' && right.ar === '0px -2px', 'reduced locker right view holds side-right passing pose');
      document.querySelector('#suit-locker [data-view="left"]').click();
      await wait(60);
      const left = read();
      check(left.facing === 'side' && left.left && left.step === '1' && left.upper === 'none' && left.x === '' && left.walking, 'reduced locker left view stays walking in place at step 1: ' + JSON.stringify(left));
      check(left.torso === '0px -1px' && left.bl === '-1px' && left.br === '1px -3px' && left.al === '0px -2px' && left.ar === '0px 1px', 'reduced locker left view holds mirrored passing pose: ' + JSON.stringify(left));
      window.dispatchEvent(new Event('resize'));
      const resized = read();
      check(resized.step === '1' && resized.x === '' && resized.upper === 'none' && resized.left && resized.walking, 'resize never animates or shifts the reduced locker preview');
      document.querySelector('#suit-locker [data-view="back"]').click();
      const back = read();
      check(back.facing === 'back' && !back.left && back.step === '1' && back.upper === 'none' && back.x === '', 'reduced locker back view stays static at step 1: ' + JSON.stringify(back));
      check(back.torso === '0px -1px' && back.bl === '0px -3px' && back.br === '0px' && back.al === '0px 1px' && back.ar === '0px -2px', 'reduced locker back view holds passing pose');
      document.querySelector('#suit-walk').click();
      await wait(60);
      const stopped = read();
      check(!stopped.walking && stopped.step === '0' && stopped.upper === 'none' && stopped.x === '' && stopped.facing === 'back' && stopped.anims === 0, 'stopping reduced locker walk resets step 0 and retains facing: ' + JSON.stringify(stopped));
      check(stopped.torso === 'none' && stopped.bl === 'none' && stopped.al === 'none', 'stopped reduced locker has no limb translation');
      const animated = [...document.querySelectorAll('#suit-locker *')].filter(el => getComputedStyle(el).animationName !== 'none').map(el => el.tagName + '.' + el.className);
      check(animated.length === 0, 'global reduce kill leaves the locker animation-free: ' + animated.slice(0, 5).join(','));
      check(document.querySelector('#suit-locker').getAnimations({ subtree: true }).length === 0, 'locker owns no Web Animations under reduce');
      document.querySelector('#suit-locker button[value="cancel"]').click();
    });
    await snap(page, 'locker-reduced-1440x900.png');

    // Room floor under reduce: static cues only.
    await openRoom(page, { peers: PEERS });
    await page.evaluate(async () => {
      const layout = RoomPaths.layout('Lab', 'station_core');
      const sp = RoomPaths.spawnPositions(layout, ['pilot', 'crew-b', 'crew-c']).pilot;
      const actors = [...document.querySelectorAll('#room-interior .interior-person')];
      const row = a => ({ upper: getComputedStyle(a.querySelector('.suit-upper')).animationName, head: getComputedStyle(a.querySelector('.helmet-front')).animationName, al: getComputedStyle(a.querySelector('.arm-left')).animationName, ar: getComputedStyle(a.querySelector('.arm-right')).animationName, anims: a.querySelector('.flight-suit').getAnimations({ subtree: true }).length });
      const idleRows = actors.map(row);
      check(idleRows.length === 3 && idleRows.every(r => r.upper === 'none' && r.head === 'none' && r.al === 'none' && r.ar === 'none' && r.anims === 0), 'room idle is static under reduce: ' + JSON.stringify(idleRows));
      const a = actorOf('pilot'), member = G.roomPlayers.Lab.find(p => p.id === 'pilot');
      const cs = sel => getComputedStyle(a.querySelector(sel));
      const from = { x: sp.x, y: sp.y }, to = { x: sp.x + 120, y: sp.y };
      check(RoomPaths.pointValid(layout, from) && RoomPaths.pointValid(layout, to) && RoomPaths.segmentClear(layout, from, to, 0), 'spawn lane for reduced walk is clear');
      let now = performance.timeOrigin + performance.now();
      member.interior = { room: 'Lab', path: [from], to: from, duration: 0, startedAt: now, sentAt: now, receivedAt: now, leadIn: 0, brake: 0 };
      RoomExplorer.render(); await wait(70);
      now = performance.timeOrigin + performance.now();
      member.interior = { room: 'Lab', path: [from, to], to, duration: 600, startedAt: now, sentAt: now, receivedAt: now, leadIn: 0, brake: 0 };
      RoomExplorer.render();
      const walk = [];
      for (let i = 0; i < 6; i++) {
        await wait(65);
        walk.push({ step: a.dataset.step, walking: a.classList.contains('is-walking'), facing: a.dataset.facing, left: a.classList.contains('faces-left'), upper: cs('.suit-upper').animationName, torso: cs('.suit-upper').translate, bl: cs('.boot-left').translate, br: cs('.boot-right').translate, al: cs('.arm-left').translate, ar: cs('.arm-right').translate });
      }
      check(walk.length === 6 && walk.every(s => s.walking && s.step === '1' && s.upper === 'none' && s.facing === 'side' && !s.left), 'reduced room walk keeps a static step 1 side pose: ' + JSON.stringify(walk.map(s => [s.step, s.facing, s.left])));
      check(walk.every(s => s.torso === '0px -1px' && s.bl === '-1px -3px' && s.br === '1px' && s.al === '0px 1px' && s.ar === '0px -2px'), 'reduced room walk holds the static side-right passing pose: ' + JSON.stringify(walk[0]));
      await wait(280);
      const rest = { walking: a.classList.contains('is-walking'), step: a.dataset.step, facing: a.dataset.facing, left: a.classList.contains('faces-left'), upper: cs('.suit-upper').animationName, torso: cs('.suit-upper').translate, headAnim: cs('.helmet-front').animationName, anims: a.querySelector('.flight-suit').getAnimations({ subtree: true }).length };
      check(!rest.walking && rest.step === '0' && rest.facing === 'side' && !rest.left && rest.upper === 'none' && rest.torso === 'none' && rest.headAnim === 'none' && rest.anims === 0, 'reduced room walk settles to static rest with facing retained: ' + JSON.stringify(rest));
      // Repair: static reaching pose, no spark, no arm animation.
      G.isRepairing = true; renderActionBar();
      const ps = getComputedStyle(a.querySelector('.interior-suit'), '::after');
      const rep = { action: a.dataset.action, cls: a.className, torso: cs('.suit-upper').translate, ar: cs('.arm-right').translate, al: cs('.arm-left').translate, armAnim: cs('.arm-right').animationName, spark: ps.animationName, sparkContent: ps.content, upper: cs('.suit-upper').animationName };
      check(rep.action === 'repair' && rep.cls.includes('is-repairing') && rep.upper === 'none' && rep.armAnim === 'none' && rep.spark === 'none' && rep.torso === '2px 1px' && rep.ar === '3px -4px' && rep.al === '0px 1px' && rep.sparkContent === '""', 'reduced repair shows the static reaching pose with no spark or arm motion: ' + JSON.stringify(rep));
      G.isRepairing = false; renderActionBar();
      // Interaction: static reaching pose, still auto-clears after ~320ms.
      check(RoomExplorer.interact() === true, 'interaction can start under reduce');
      const act = { action: a.dataset.action, torso: cs('.suit-upper').translate, ar: cs('.arm-right').translate, armAnim: cs('.arm-right').animationName, upper: cs('.suit-upper').animationName };
      check(act.action === 'interact' && act.torso === '1px' && act.ar === '3px -2px' && act.armAnim === 'none' && act.upper === 'none', 'reduced interaction shows the static reaching pose: ' + JSON.stringify(act));
      await wait(360);
      check((a.dataset.action || '') === '' && !a.classList.contains('is-acting') && cs('.arm-right').translate === 'none', 'reduced interaction still auto-clears after its 320ms window: ' + a.dataset.action + ' / ' + cs('.arm-right').translate);
      // Ghost observer: no hover or pulse under reduce.
      G.isAlive = false; initDeadOverlay(); await wait(120);
      const ghost = document.querySelector('#ghost-banner .in-ghost');
      const gs = ghost ? getComputedStyle(ghost) : null;
      check(!!gs && gs.animationName === 'none' && ghost.getAnimations().length === 0 && gs.translate === 'none', 'ghost hover and pulse are disabled under reduce: ' + (gs && gs.animationName));
      G.isAlive = true; initDeadOverlay();
    });
    await snap(page, 'room-reduced-1440x900.png');
  } finally {
    await captureChecks(page);
    await page.close();
  }

  // Page C2: no-preference page where data attributes and reduced audio are the reduced path.
  const attrPage = await bootPage(browser, url, { viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' }, errors, 'reduced-attrs');
  try {
    await installPageCheck(attrPage);
    await attrPage.evaluate(() => {
      check(document.documentElement.dataset.moving === 'on', 'no-preference page starts with moving on');
      check(Suits.reducedMotion() === false, 'Suits reports full motion on the no-preference page');
    });
    await attrPage.click('.locker-launch');
    await attrPage.waitForSelector('#suit-locker[open]');
    const attrReport = await attrPage.evaluate(async () => {
      const root = document.documentElement;
      const table = document.querySelector('#suit-locker .turntable');
      const svg = table.querySelector(':scope > .flight-suit');
      const cs = sel => getComputedStyle(svg.querySelector(sel));
      const read = () => ({
        upper: getComputedStyle(table.querySelector('.suit-upper')).animationName,
        torso: cs('.suit-upper').translate, bl: cs('.boot-left').translate, br: cs('.boot-right').translate, al: cs('.arm-left').translate, ar: cs('.arm-right').translate,
        step: table.dataset.step, facing: table.dataset.facing, left: table.classList.contains('faces-left'), walking: table.classList.contains('is-walking'), x: table.style.getPropertyValue('--preview-x')
      });
      const out = {};
      out.start = read();
      check(out.start.upper === 'crew-idle-torso', 'locker idles on the no-preference page');
      const walk = () => document.querySelector('#suit-walk');
      for (const attr of ['still', 'lowFx']) {
        root.dataset[attr] = 'on';
        const killed = read();
        check(killed.upper === 'none' && Suits.reducedMotion() === true, 'data-' + attr + ' kills locker idle and reports reduced motion');
        walk().click(); await wait(180);
        const w = read();
        check(w.walking && w.step === '1' && w.upper === 'none' && w.x === '' && w.torso === '0px -1px' && w.bl === '0px -3px' && w.al === '0px 1px' && w.ar === '0px -2px', 'data-' + attr + ' locker walk is a static step 1 pose: ' + JSON.stringify(w));
        walk().click();
        const s = read();
        check(!s.walking && s.step === '0' && s.upper === 'none', 'data-' + attr + ' stop resets the locker preview');
        root.dataset[attr] = 'off';
        check(read().upper === 'crew-idle-torso', 'clearing data-' + attr + ' restores locker idle');
      }
      // Reduced audio is a full reduced-motion path for the locker as well.
      ParasiteAudio.setReducedAudio(true); await wait(60);
      check(root.dataset.moving === 'off' && Suits.reducedMotion() === true, 'reduced audio turns root moving off');
      check(read().upper === 'none', 'reduced audio kills locker idle');
      walk().click(); await wait(160);
      const ra = read();
      check(ra.walking && ra.step === '1' && ra.upper === 'none' && ra.x === '' && ra.torso === '0px -1px' && ra.bl === '0px -3px' && ra.al === '0px 1px' && ra.ar === '0px -2px', 'reduced audio locker walk holds static front step 1: ' + JSON.stringify(ra));
      document.querySelector('#suit-locker [data-view="left"]').click();
      const ral = read();
      check(ral.facing === 'side' && ral.left && ral.step === '1' && ral.upper === 'none' && ral.x === '' && ral.bl === '-1px' && ral.br === '1px -3px' && ral.al === '0px -2px' && ral.ar === '0px 1px', 'reduced audio left view holds mirrored static pose: ' + JSON.stringify(ral));
      walk().click();
      const rs = read();
      check(!rs.walking && rs.step === '0' && rs.upper === 'none', 'reduced audio stop resets locker');
      ParasiteAudio.setReducedAudio(false); await wait(70);
      check(root.dataset.moving === 'on' && read().upper === 'crew-idle-torso', 'clearing reduced audio restores locker idle');
      // Quiet pauses/kills the locker preview animation too.
      root.dataset.quiet = 'on';
      check(read().upper === 'none', 'quiet removes locker preview animations');
      root.dataset.quiet = 'off';
      check(read().upper === 'crew-idle-torso', 'clearing quiet restores locker idle');
      document.querySelector('#suit-locker button[value="cancel"]').click();
      return out;
    });
    check(attrReport.start.upper === 'crew-idle-torso', 'attribute path started from live idle');
    await snap(attrPage, 'locker-reduced-attrs-1440x900.png');
  } finally {
    await captureChecks(attrPage);
    await attrPage.close();
  }
}

async function viewportSuite(browser, url, errors) {
  const page = await bootPage(browser, url, { viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' }, errors, 'viewport');
  const VIEWPORTS = [[1440, 900], [1920, 1080], [1024, 768], [390, 844], [360, 800], [844, 390]];
  try {
    await installPageCheck(page);
    for (const [width, height] of VIEWPORTS) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(80);
      await openRoom(page, { peers: PEERS });
      const report = await page.evaluate(async () => {
        const rect = el => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
        const overlap = (a, b) => a.l < b.r - 1 && a.r > b.l + 1 && a.t < b.b - 1 && a.b > b.t + 1;
        const view = document.getElementById('room-interior');
        const vr = rect(view);
        const self = actorOf('pilot');
        const suit = self.querySelector('.interior-suit');
        const bootL = self.querySelector('.boot-left'), bootR = self.querySelector('.boot-right');
        // Foot-anchor and box stability across a full breathing window.
        const samples = [];
        for (let i = 0; i < 9; i++) {
          await wait(45);
          const sr = rect(suit);
          samples.push({ l: sr.l, t: sr.t, r: sr.r, b: sr.b, bl: rect(bootL).b, br: rect(bootR).b, upper: getComputedStyle(self.querySelector('.suit-upper')).animationName });
        }
        const span = arr => Math.max(...arr) - Math.min(...arr);
        const anchor = { l: span(samples.map(s => s.l)), r: span(samples.map(s => s.r)), t: span(samples.map(s => s.t)), b: span(samples.map(s => s.b)), bootL: span(samples.map(s => s.bl)), bootR: span(samples.map(s => s.br)) };
        check(anchor.l < 0.6 && anchor.r < 0.6 && anchor.t < 0.6 && anchor.b < 0.6, 'suit box stays anchored during idle: ' + JSON.stringify(anchor));
        check(anchor.bootL < 0.6 && anchor.bootR < 0.6, 'boots stay anchored during idle: ' + JSON.stringify(anchor));
        check(samples.every(s => s.upper === 'crew-idle-torso'), 'idle animation runs at this viewport');
        const srect = rect(suit);
        check(srect.w >= 30 && srect.h >= 38, 'actor keeps a legible scale: ' + srect.w + 'x' + srect.h);
        check(srect.l >= vr.l - 1 && srect.r <= vr.r + 1 && srect.t >= vr.t - 1 && srect.b <= vr.b + 1, 'self actor sits fully inside the room viewport: ' + JSON.stringify(srect) + ' vs ' + JSON.stringify(vr));
        // No visible HUD or control may cover the self actor.
        const overlays = ['#screen-game .hud-top', '#action-bar', '#flight-controls', '#flight-guide', '#flight-passage', '#flight-shortcuts'].map(sel => ({ sel, el: document.querySelector(sel) })).filter(({ el }) => {
          if (!el) return false;
          const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
          return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden';
        });
        const clashes = overlays.filter(({ el }) => overlap(srect, rect(el))).map(o => o.sel);
        check(clashes.length === 0, 'self actor never overlaps HUD controls at ' + innerWidth + 'x' + innerHeight + ': ' + clashes.join(','));
        // Three actors; offscreen ones pause decorative animation while onscreen ones idle.
        const actors = [...document.querySelectorAll('#room-interior .interior-person')];
        check(actors.length === 3, 'three actors rendered at ' + innerWidth + 'x' + innerHeight);
        const pause = actors.map(a => { const cs = getComputedStyle(a.querySelector('.suit-upper')); return { id: a.dataset.playerId, off: a.classList.contains('is-offscreen'), state: cs.animationPlayState, name: cs.animationName }; });
        check(pause.every(p => p.off ? (p.state === 'paused' && p.name === 'crew-idle-torso') : (p.state === 'running' && p.name === 'crew-idle-torso')), 'offscreen actors pause idle and onscreen actors run it: ' + JSON.stringify(pause));
        check(pause.some(p => p.id === 'pilot' && !p.off), 'self actor stays onscreen');
        // Ghost banner hover never clips, shifts layout or overflows the viewport.
        G.isAlive = false; initDeadOverlay(); await wait(80);
        const banner = document.getElementById('ghost-banner'), ghost = banner.querySelector('.in-ghost'), chip = banner.querySelector('.ghost-chip');
        // Let unrelated HUD layout settle before measuring hover stability.
        let lastLayout = '', stable = 0;
        for (let i = 0; i < 30 && stable < 4; i++) {
          await wait(30);
          const b = rect(banner), c = rect(chip);
          const key = [b.l, b.t, b.w, b.h, c.w, c.h].map(v => Math.round(v * 10) / 10).join(',');
          stable = key === lastLayout ? stable + 1 : 0;
          lastLayout = key;
        }
        const br0 = rect(banner), cr0 = rect(chip);
        const tops = new Set(); const bad = [];
        // 32 × 50ms spans the 0.9s hover step and the 1.8s return.
        for (let i = 0; i < 32; i++) {
          await wait(50);
          const g = rect(ghost), c = rect(chip), b = rect(banner);
          tops.add(Math.round(g.t * 10) / 10);
          if (g.l < b.l - 1 || g.r > b.r + 1 || g.t < b.t - 1 || g.b > b.b + 1) bad.push(i + ':ghost outside banner ' + JSON.stringify({ g, b }));
          if (Math.abs(c.w - cr0.w) > 0.5 || Math.abs(c.h - cr0.h) > 0.5 || Math.abs(b.h - br0.h) > 0.5 || Math.abs(b.t - br0.t) > 0.5 || Math.abs(b.l - br0.l) > 0.5) bad.push(i + ':banner or chip shifted ' + JSON.stringify({ c, b, cr0, br0 }));
        }
        const b = rect(banner);
        check(bad.length === 0, 'ghost hover keeps chip and banner layout stable: ' + bad.slice(0, 2).join('; '));
        const topSpan = Math.max(...tops) - Math.min(...tops);
        check(tops.size >= 2 && Math.abs(topSpan - 2) <= 0.25, 'ghost hover steps between two vertical positions 2px apart: ' + [...tops].join(','));
        check(b.l >= -1 && b.r <= innerWidth + 1 && b.t >= -1 && b.b <= innerHeight + 1, 'ghost banner fits inside viewport: ' + JSON.stringify(b) + ' in ' + innerWidth + 'x' + innerHeight);
        check(banner.scrollWidth <= banner.clientWidth + 1 && banner.scrollHeight <= banner.clientHeight + 1, 'ghost banner has no clipped or overflowing content: ' + [banner.scrollWidth, banner.clientWidth, banner.scrollHeight, banner.clientHeight].join('/'));
        check(document.documentElement.scrollWidth <= innerWidth + 1, 'no horizontal page overflow at ' + innerWidth + 'x' + innerHeight + ': ' + document.documentElement.scrollWidth);
        G.isAlive = true; initDeadOverlay();
        return { width: innerWidth, height: innerHeight, suit: { w: Math.round(srect.w), h: Math.round(srect.h) }, pause: pause.map(p => p.id + ':' + (p.off ? 'off' : 'on')), overlaps: overlays.map(o => o.sel), ghostTops: [...tops].length };
      });
      console.log('  viewport ' + width + 'x' + height + ': suit ' + report.suit.w + 'x' + report.suit.h + ', actors ' + report.pause.join(' ') + ', visible overlays ' + report.overlaps.length + ', ghost positions ' + report.ghostTops);
      if (SHEET_DIR) await snap(page, `room-${width}x${height}.png`);
    }
  } finally {
    await captureChecks(page);
    await page.close();
  }
}

(async () => {
  const errors = [];
  const port = await freePort();
  const data = await fs.mkdtemp(path.join(os.tmpdir(), 'parasite-animation-'));
  let server, browser;
  try {
    const seen = () => pageChecks;
    const report = async (name, fn) => {
      const before = seen();
      await fn();
      console.log('PASS ' + name + ' (' + (seen() - before) + ' page checks)');
    };
    console.log('— static motion contract —');
    await sourceChecks();
    const started = await startServer(port, data, errors);
    server = started.server;
    browser = await chromium.launch();
    await report('room animation suite', () => roomSuite(browser, started.url, errors));
    await report('locker and landing suite', () => lockerLandingSuite(browser, started.url, errors));
    await report('reduced motion suite', () => reducedMotionSuite(browser, started.url, errors));
    await report('viewport matrix suite', () => viewportSuite(browser, started.url, errors));
    if (errors.length) throw new Error('Page errors: ' + errors.join(' | '));
    console.log('PASS animations: ' + (nodeChecks + pageChecks) + ' checks (' + nodeChecks + ' node, ' + pageChecks + ' page across ' + pageCounts.length + ' pages: ' + pageCounts.join(', ') + ')');
  } catch (e) {
    console.error(e && e.stack ? e.stack : String(e));
    if (errors.length) console.error('Page errors: ' + errors.join(' | '));
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (server) { server.kill(); await sleep(150); }
    await fs.rm(data, { recursive: true, force: true }).catch(() => {});
  }
})();
