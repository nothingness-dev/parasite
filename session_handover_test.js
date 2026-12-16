const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { mkdtemp, rm, rmdir } = require("node:fs/promises");
const { createServer } = require("node:net");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const test = require("node:test");
const { setTimeout: delay } = require("node:timers/promises");
const { chromium } = require("playwright");
const { io } = require("socket.io-client");
const { event } = require("./scripts/spatial-test-helpers");

const game = "#screen-game.active:not([inert])";
const notice = "This session is active in another tab";

async function startServer(t) {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address();
  const url = `http://127.0.0.1:${port}`;
  await new Promise(resolve => probe.close(resolve));

  const dataDir = await mkdtemp(join(tmpdir(), "parasite-handover-"));
  const server = spawn(process.execPath, ["server.js"], {
    cwd: __dirname,
    env: { ...process.env, PORT: String(port), PARASITE_WORKERS: "2", PARASITE_DATA_DIR: dataDir },
    stdio: ["ignore", "ignore", "inherit"],
    windowsHide: true,
  });
  t.after(async () => {
    if (server.exitCode === null && server.signalCode === null) {
      const exited = once(server, "exit");
      server.kill();
      await exited;
    }
    for (const file of ["game_state.json", "game_state.json.tmp", "game_state.json.next.tmp"]) {
      await rm(join(dataDir, file), { force: true });
    }
    await rmdir(dataDir);
  });

  const deadline = Date.now() + 8000;
  while (Date.now() < deadline && server.exitCode === null) {
    const ready = await fetch(url, { signal: AbortSignal.timeout(500) }).catch(() => null);
    if (ready?.ok) return url;
    await delay(100);
  }
  assert.fail("Test server did not start");
}

function playerState(tab) {
  return tab.evaluate(() => ({
    roomId: G.roomId, playerId: G.playerId, role: G.role, variant: G.variant,
    isHost: G.isHost, phase: G.phase, currentRoom: G.currentRoom,
    rosterEntries: G.players.filter(player => player.id === G.playerId).length,
  }));
}

async function sendChat(tab, peer, playerId, message) {
  await tab.locator('.hud-tab[data-panel="chat"]').click();
  const input = tab.locator("#chat-input");
  await input.fill(message);
  const delivered = event(peer, "chat_message", data => data.message === message, 5000);
  await input.press("Enter");
  assert.equal((await delivered).playerId, playerId);
  await tab.getByRole("button", { name: "Close communications" }).click();
}

test("A live session hands over across tabs and survives an active-tab reconnect", { timeout: 60000 }, async t => {
  const url = await startServer(t);
  const peers = [];
  t.after(() => peers.forEach(peer => peer.disconnect()));
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  context.setDefaultTimeout(8000);
  const clientErrors = [];
  context.on("page", page => page.on("pageerror", error => clientErrors.push(error.message)));
  const tabA = await context.newPage();
  await tabA.goto(url);
  await tabA.getByRole("button", { name: "Create a new game room" }).click();
  await tabA.locator("#create-name").fill("Handover Host");
  await tabA.locator("#btn-create-room").click();
  await tabA.locator("#screen-lobby.active").waitFor();
  const { roomId, playerId } = await playerState(tabA);

  await Promise.all(Array.from({ length: 3 }, async (_, index) => {
    const peer = io(url, { transports: ["websocket"], reconnection: false });
    peers.push(peer);
    await event(peer, "connect", () => true, 5000);
    const joined = event(peer, "room_joined", () => true, 5000);
    peer.emit("join_room", { roomId, playerName: `Handover Crew ${index + 1}` });
    await joined;
  }));
  await tabA.locator("#btn-start-round").click();
  await tabA.locator(game).waitFor({ timeout: 15000 });
  const initial = await playerState(tabA);
  assert.equal(initial.isHost, true);
  assert.equal(initial.rosterEntries, 1);
  assert.equal(initial.currentRoom, "Lab");

  const firstSocket = await tabA.evaluate(() => {
    window.resumes = 0;
    socket.on("reconnect_success", () => window.resumes++);
    socket.emit("attempt_reconnect", { roomId: G.roomId, playerId: G.playerId });
    return socket.id;
  });
  await tabA.waitForFunction(() => window.resumes === 1);
  assert.equal(await tabA.evaluate(() => socket.id), firstSocket);
  await tabA.evaluate(() => socket.io.engine.close());
  await tabA.waitForFunction(() => window.resumes === 2);
  assert.notEqual(await tabA.evaluate(() => socket.id), firstSocket);
  assert.deepEqual(await playerState(tabA), initial);
  await sendChat(tabA, peers[0], playerId, "Chat after a single-tab reconnect");

  const departureEvents = [];
  for (const name of ["player_disconnected", "player_left"]) {
    peers[0].on(name, data => { if (data.playerId === playerId) departureEvents.push(name); });
  }
  await tabA.evaluate(() => {
    window.roomMessages = 0;
    socket.on("chat_message", () => window.roomMessages++);
  });
  const tabB = await context.newPage();
  let connectTabB;
  const resumeConnection = new Promise(resolve => { connectTabB = resolve; });
  await tabB.route(/\/socket\.io\/\?/, async route => {
    await resumeConnection;
    await route.continue();
  });
  await tabB.goto(url);
  await tabA.locator('.room-cell[data-room="Reactor"]').click();
  await tabA.waitForFunction(() => G.movementRoute?.to === "Reactor");
  await tabA.locator('.hud-tab[data-panel="chat"]').click();
  await tabA.locator("#chat-input").fill("Draft in the original tab");
  connectTabB();
  await tabB.waitForFunction(() => G.isMoving && G.movementRoute?.to === "Reactor");
  await tabA.getByRole("heading", { name: notice, exact: true }).waitFor();
  assert.equal(await tabA.locator("#chat-panel").evaluate(dialog => dialog.open), false);
  assert.equal(await tabA.locator("#chat-input").inputValue(), "");
  assert.equal(await tabA.locator("#screen-game").evaluate(screen => screen.inert), true);
  await tabB.waitForFunction(() => G.currentRoom === "Reactor" && !G.isMoving);
  const arrived = { ...initial, currentRoom: "Reactor" };
  assert.deepEqual(await playerState(tabB), arrived);
  assert.deepEqual(departureEvents, []);
  await sendChat(tabB, peers[0], playerId, "Chat from the active tab");
  assert.equal(await tabA.evaluate(() => window.roomMessages), 0);

  const activeSocket = await tabB.evaluate(() => socket.id);
  await tabA.reload();
  await tabA.getByRole("heading", { name: notice, exact: true }).waitFor();
  await tabA.waitForFunction(() => socket.connected);
  const replacedSocket = await tabA.evaluate(() => socket.id);
  await tabA.evaluate(() => socket.io.engine.close());
  await tabA.waitForFunction(id => socket.connected && socket.id !== id, replacedSocket);
  await sendChat(tabB, peers[0], playerId, "Chat after the replaced tab reloads and reconnects");
  assert.equal(await tabB.evaluate(() => socket.id), activeSocket);
  assert.deepEqual(await playerState(tabB), arrived);

  await tabA.getByRole("button", { name: "Back to Main Menu" }).click();
  await tabA.locator("#screen-landing.active:not([inert])").waitFor();
  const saved = await tabB.evaluate(() => ({
    session: JSON.parse(localStorage.getItem("parasite_session_v4")),
    game: JSON.parse(localStorage.getItem("parasite_game_state_v1")),
  }));
  assert.equal(saved.session.playerId, playerId);
  assert.equal(saved.game.playerId, playerId);
  assert.equal(saved.game.currentRoom, "Reactor");

  await tabB.reload();
  await tabB.waitForFunction(() => G.roomPlayers.Reactor?.some(player => player.id === G.playerId));
  assert.deepEqual(await playerState(tabB), arrived);
  await sendChat(tabB, peers[0], playerId, "Chat after reloading the active tab");
  assert.equal(await tabA.getByRole("heading", { name: notice, exact: true }).isVisible(), false);

  const stationMap = tabB.locator(".interior-heading button");
  if (await stationMap.isVisible()) await stationMap.click();
  await tabB.locator('.room-cell[data-room="Security"]').click();
  await tabB.waitForFunction(() => G.currentRoom === "Security" && !G.isMoving);
  assert.deepEqual(await playerState(tabB), { ...arrived, currentRoom: "Security" });
  assert.deepEqual(clientErrors, []);
});
