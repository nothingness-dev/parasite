const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { mkdtemp, rm, rmdir } = require("node:fs/promises");
const { createServer } = require("node:net");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const test = require("node:test");
const { setTimeout: delay } = require("node:timers/promises");
const { io } = require("socket.io-client");
const { event } = require("./scripts/spatial-test-helpers");

const capacity = 15;
const autoCounts = [
  [4, 1], [5, 1], [6, 1],
  [7, 2], [8, 2], [9, 2],
  [10, 3], [11, 3], [12, 3],
  [13, 4], [14, 4], [15, 4],
];
const maps = [
  ["station_core", "Station Core"],
  ["outpost_ring", "Outpost Ring"],
];

async function availablePort() {
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address();
  const closed = once(probe, "close");
  probe.close();
  await closed;
  return port;
}

function send(socket, action, payload, reply) {
  const response = event(socket, reply, () => true, 5000);
  socket.emit(action, payload);
  return response;
}

async function waitForServer(server, url) {
  const deadline = Date.now() + 6000;
  while (Date.now() < deadline && server.exitCode === null) {
    const ready = await fetch(url, { signal: AbortSignal.timeout(500) }).catch(() => null);
    if (ready?.ok) return;
    await delay(100);
  }
  assert.fail("Test server did not start");
}

async function checkRound(url, mapId, playerCount, expected, parasiteCount = null) {
  const sockets = [];
  async function connect() {
    const socket = io(url, { transports: ["websocket"], reconnection: false });
    sockets.push(socket);
    await event(socket, "connect", () => true, 5000);
    return socket;
  }

  try {
    const host = await connect();
    const { roomId, settings } = await send(host, "create_room", {
      playerName: "Role Test Host",
      settings: { mapId, maxPlayers: capacity, parasiteCount },
    }, "room_created");
    assert.equal(settings.mapId, mapId);
    assert.equal(settings.maxPlayers, capacity);
    assert.equal(settings.parasiteCount, parasiteCount);

    async function fillLobby(target) {
      const firstGuest = sockets.length;
      await Promise.all(Array.from({ length: target - firstGuest }, async (_, index) => {
        const guest = await connect();
        await send(guest, "join_room", { roomId, playerName: `Crew ${firstGuest + index}` }, "room_joined");
      }));
    }

    if (parasiteCount === 2) {
      await fillLobby(4);
      const error = await send(host, "start_game", { roomId }, "error");
      assert.equal(error.message, "Need 5+ players");
    }
    await fillLobby(playerCount);

    const assignments = sockets.map(socket => event(socket, "role_assigned", () => true, 5000));
    host.emit("start_game", { roomId });
    const roles = await Promise.all(assignments);
    assert.equal(roles.filter(({ role }) => role === "parasite").length, expected, "Parasite count");
    assert.equal(roles.filter(({ role }) => role === "human").length, playerCount - expected, "Human count");
  } finally {
    sockets.forEach(socket => socket.disconnect());
  }
}

test("Parasite assignment at round start", { concurrency: 4 }, async suite => {
  const port = await availablePort();
  const url = `http://127.0.0.1:${port}`;
  const dataDirectory = await mkdtemp(join(tmpdir(), "parasite-role-test-"));
  const server = spawn(process.execPath, ["server.js"], {
    cwd: __dirname,
    env: { ...process.env, PORT: String(port), PARASITE_WORKERS: "2", PARASITE_DATA_DIR: dataDirectory },
    stdio: ["ignore", "ignore", "inherit"],
    windowsHide: true,
  });

  try {
    await waitForServer(server, url);
    const checks = [];
    for (const [mapId, mapName] of maps) {
      for (const [playerCount, expected] of autoCounts) {
        checks.push(suite.test(`Auto assigns ${expected} parasite(s) with ${playerCount} of ${capacity} players on ${mapName}`,
          () => checkRound(url, mapId, playerCount, expected)));
      }
      checks.push(suite.test(`Manual assignment requires five players and assigns two parasites at capacity on ${mapName}`,
        () => checkRound(url, mapId, capacity, 2, 2)));
    }
    await Promise.all(checks);
  } finally {
    if (server.exitCode === null && server.signalCode === null) {
      const exited = once(server, "exit");
      server.kill();
      await exited;
    }
    await rm(join(dataDirectory, "game_state.json"), { force: true });
    await rm(join(dataDirectory, "game_state.json.tmp"), { force: true });
    await rmdir(dataDirectory);
  }
});
