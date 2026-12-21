const { io } = require("socket.io-client");
const { spawn } = require("child_process");
const http = require("http");

const PLAYERS = ["Host", "Crew One", "Crew Two", "Crew Three"];
const sockets = [];
let serverProcess = null;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function onceEvent(socket, event, predicate = () => true, timeout = 8000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for ${event}`));
    }, timeout);
    const handler = (data) => {
      if (!predicate(data)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(data);
    };
    socket.on(event, handler);
  });
}

function findFreePort() {
  return new Promise((resolve, reject) => {
    const probe = http.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

async function waitForServer(url) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const reachable = await new Promise((resolve) => {
      const request = http.get(url, (response) => {
        response.resume();
        resolve(response.statusCode === 200);
      });
      request.once("error", () => resolve(false));
      request.setTimeout(500, () => request.destroy());
    });
    if (reachable) return;
    await delay(100);
  }
  throw new Error("Test server did not become available");
}

async function connectPlayer(url, name, roomId) {
  const socket = io(url, { transports: ["websocket"], forceNew: true });
  sockets.push(socket);
  await onceEvent(socket, "connect");

  const joined = onceEvent(socket, roomId ? "room_joined" : "room_created");
  socket.emit(roomId ? "join_room" : "create_room", roomId
    ? { playerName: name, roomId }
    : { playerName: name });
  return { socket, ...(await joined) };
}

async function cleanup() {
  sockets.splice(0).forEach((socket) => socket.disconnect());
  if (!serverProcess || serverProcess.exitCode !== null) return;
  const exited = new Promise((resolve) => serverProcess.once("exit", resolve));
  serverProcess.kill();
  await Promise.race([exited, delay(3000)]);
}

(async () => {
  try {
    const port = await findFreePort();
    const url = `http://127.0.0.1:${port}`;
    serverProcess = spawn(process.execPath, ["server.js"], {
      cwd: __dirname,
      env: { ...process.env, PORT: String(port), PARASITE_WORKERS: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });

    let startupError = "";
    serverProcess.stderr.on("data", (chunk) => { startupError += chunk.toString(); });
    await waitForServer(url);

    const host = await connectPlayer(url, PLAYERS[0]);
    const players = [host];
    for (const name of PLAYERS.slice(1)) players.push(await connectPlayer(url, name, host.roomId));

    const gameplayReady = players.map(({ socket }) => onceEvent(socket, "phase_changed", (data) => data.phase === "gameplay"));
    host.socket.emit("start_game", { roomId: host.roomId });
    await Promise.all(gameplayReady);

    const message = "Crew channel delivery check";
    const clientMessageId = "chat-realtime-test";
    let copies = 0;
    players[1].socket.on("chat_message", data => {
      if (data.clientMessageId === clientMessageId) copies++;
    });
    const deliveries = players.map(({ socket }) => onceEvent(
      socket,
      "chat_message",
      (data) => data.clientMessageId === clientMessageId,
    ));
    const acknowledgement = onceEvent(
      host.socket,
      "chat_delivered",
      (data) => data.clientMessageId === clientMessageId,
    );
    host.socket.emit("chat_message", {
      roomId: host.roomId,
      playerId: host.playerId,
      message,
      clientMessageId,
    });

    const [received, delivery] = await Promise.all([Promise.all(deliveries), acknowledgement]);
    if (!received.every((data) => (
      data.playerId === host.playerId &&
      data.playerName === PLAYERS[0] &&
      data.message === message &&
      data.clientMessageId === clientMessageId &&
      !Object.hasOwn(data, "proximity")
    ))) {
      throw new Error("Crew message payload was not delivered consistently to every player");
    }
    if (delivery.recipientCount !== PLAYERS.length) {
      throw new Error("Crew message acknowledgement did not include every living recipient");
    }
    const retry = onceEvent(host.socket, "chat_delivered", data => data.clientMessageId === clientMessageId);
    host.socket.emit("chat_message", {roomId: host.roomId, playerId: host.playerId, message, clientMessageId});
    await retry;
    await delay(150);
    if (copies !== 1) throw new Error("Expected one delivery, received " + copies);
    if (startupError) throw new Error(`Server reported an error: ${startupError.trim()}`);

    console.log("PASS - live crew chat reaches every living player with a delivery echo");
  } catch (error) {
    console.error("CHAT REALTIME TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    await cleanup();
  }
})();
