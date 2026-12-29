const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const GameState = require('./server/core/GameState');
const SabotageSystem = require('./server/systems/SabotageSystem');
const Constants = require('./server/utils/Constants');

test('all reactor notifications and saved state use the same duration', () => {
  const game = new GameState();
  game.initializeRoom('ORBIT1');
  const events = new Map();
  const io = { to: () => ({ emit: (type, data) => events.set(type, data) }) };
  const system = new SabotageSystem();
  system.triggerSabotage('ORBIT1', 'reactor', game, io);
  const active = game.getState('ORBIT1').activeSabotage;
  for (const value of [active, events.get('sabotage_triggered'), events.get('reactor_meltdown')]) {
    assert.equal(value.duration, Constants.REACTOR_TIMER);
    assert.equal(value.duration, active.endsAt - active.startedAt);
  }
  system.clearSabotage('ORBIT1', 'reactor', game, io);
  assert.equal(game.getState('ORBIT1').activeSabotage, null);
  assert.throws(() => system.triggerSabotage('ORBIT1', 'lights', game, io), /cooldown/);
});

test('discussion clock formats minutes and catches up after background suspension', () => {
  const source = fs.readFileSync(require.resolve('./public/js/client'), 'utf8');
  const clock = source.slice(source.indexOf('function startCountdown('), source.indexOf('function moveToRoom('));
  const el = { classList: { remove() {}, toggle() {} } };
  const G = {};
  let now = 0, tick;
  const context = { G, Date: { now: () => now }, performance: { now: () => now },
    document: { getElementById: id => id === 'meeting-timer' ? el : null },
    setInterval: fn => { tick = fn; return 1; }, clearInterval() {} };
  vm.runInNewContext(clock + "\nstartCountdown('meeting-timer', 120000)", context);
  assert.equal(el.textContent, '02:00');
  now = 95000;
  tick();
  assert.equal(el.textContent, '00:25');
  now = 121000;
  tick();
  assert.equal(el.textContent, '00:00');
  assert.equal(G.meetingTimer, null);
});
