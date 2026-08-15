const assert = require("assert");
const { io } = require("socket.io-client");
const { spawn } = require("child_process");
const http = require("http");

const NAMES = ["TaskHost", "TaskTwo", "TaskThree", "TaskFour"];
const sockets = [];
let serverProcess = null;
let serverUrl = process.env.TEST_SERVER_URL || null;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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
    await wait(100);
  }
  throw new Error("Test server did not become available");
}

async function startTestServer() {
  if (serverUrl) return;
  const port = await findFreePort();
  serverUrl = `http://127.0.0.1:${port}`;
  serverProcess = spawn(process.execPath, ["server.js"], {
    cwd: __dirname,
    env: { ...process.env, PORT: String(port), PARASITE_WORKERS: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await waitForServer(serverUrl);
}

async function cleanup() {
  sockets.splice(0).forEach((socket) => socket.disconnect());
  if (!serverProcess || serverProcess.exitCode !== null) return;
  const exited = new Promise((resolve) => serverProcess.once("exit", resolve));
  serverProcess.kill();
  await Promise.race([exited, wait(3000)]);
}

function waitFor(socket, event, predicate = () => true, timeout = 10000) {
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

function connect(name) {
  return new Promise((resolve, reject) => {
    const socket = io(serverUrl, { transports: ["websocket"], forceNew: true });
    const timer = setTimeout(() => reject(new Error(`Timed out connecting ${name}`)), 5000);
    socket.once("connect", () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once("connect_error", reject);
  });
}

async function createRoom() {
  const host = await connect(NAMES[0]);
  sockets.push(host);
  const created = waitFor(host, "room_created");
  host.emit("create_room", {
    playerName: NAMES[0],
    settings: { taskCount: 1, meetingDuration: 2000, votingDuration: 2000 },
  });
  return { host, ...(await created) };
}

async function joinRoom(roomId) {
  const players = [];
  for (const name of NAMES.slice(1)) {
    const socket = await connect(name);
    sockets.push(socket);
    const joined = waitFor(socket, "room_joined");
    socket.emit("join_room", { roomId, playerName: name });
    players.push({ socket, ...(await joined) });
  }
  return players;
}

async function moveToTaskRoom(player, roomId, task) {
  if (task.room === "Lab") return;
  const moved = waitFor(player.socket, "room_moved", (data) => data.currentRoom === task.room, 6000);
  player.socket.emit("move_to_room", { roomId, playerId: player.playerId, targetRoom: task.room });
  await moved;
}

async function run() {
  await startTestServer();
  const { host, roomId, playerId } = await createRoom();
  const players = [{ socket: host, playerId, name: NAMES[0] }, ...(await joinRoom(roomId))];

  const roleAssignments = players.map((player) => {
    const assignment = waitFor(player.socket, "role_assigned", () => true, 10000);
    return assignment.then((data) => ({ ...player, role: data.role, tasks: data.tasks || [] }));
  });

  const gameplay = Promise.all(players.map((player) =>
    waitFor(player.socket, "phase_changed", (data) => data.phase === "gameplay", 12000),
  ));
  host.emit("start_game", { roomId });
  const assigned = await Promise.all(roleAssignments);
  await gameplay;

  const human = assigned.find((player) => player.role === "human" && player.tasks.length > 0);
  assert(human, "Expected a human with a task");
  const task = human.tasks[0];
  await moveToTaskRoom(human, roomId, task);

  let startCount = 0;
  const countStart = (data) => {
    if (data.taskId === task.id) startCount++;
  };
  human.socket.on("task_started", countStart);
  const taskStarted = waitFor(human.socket, "task_started", (data) => data.taskId === task.id);
  const duplicateRejected = waitFor(human.socket, "task_start_failed", (data) =>
    data.taskId === task.id && data.message === "Task already in progress",
  );
  human.socket.emit("start_task", { roomId, playerId: human.playerId, taskId: task.id });
  human.socket.emit("start_task", { roomId, playerId: human.playerId, taskId: task.id });
  await taskStarted;
  await duplicateRejected;
  await wait(250);
  assert.strictEqual(startCount, 1, "Duplicate requests must not start a second task");
  human.socket.off("task_started", countStart);

  let completedBeforeMinigameSuccess = false;
  const onCompleted = (data) => {
    if (data.taskId === task.id) completedBeforeMinigameSuccess = true;
  };
  human.socket.on("task_completed", onCompleted);

  // The task must remain active until the minigame signals success. The old
  // implementation auto-completed after a randomized 3-6 second timer.
  await wait(6500);
  assert.strictEqual(completedBeforeMinigameSuccess, false, "Tasks must not auto-complete while a minigame is open");

  const cancelled = waitFor(human.socket, "task_interrupted", (data) =>
    data.taskId === task.id && data.reason === "Task cancelled",
  );
  human.socket.emit("cancel_task", { roomId, playerId: human.playerId, taskId: task.id });
  await cancelled;
  assert.strictEqual(completedBeforeMinigameSuccess, false, "Cancelled tasks must not complete");

  const restarted = waitFor(human.socket, "task_started", (data) => data.taskId === task.id);
  human.socket.emit("start_task", { roomId, playerId: human.playerId, taskId: task.id });
  await restarted;
  const completed = waitFor(human.socket, "task_completed", (data) => data.taskId === task.id);
  human.socket.emit("submit_task_early", { roomId, playerId: human.playerId, taskId: task.id });
  await completed;
  human.socket.off("task_completed", onCompleted);

  console.log("PASS - duplicate task starts are rejected");
  console.log("PASS - tasks wait for minigame success and can be cancelled safely");
  console.log("PASS - minigame success completes the active task");
}

run()
  .then(cleanup)
  .catch(async (error) => {
    console.error("TASK LIFECYCLE TEST FAILED:", error.message);
    await cleanup();
    process.exitCode = 1;
  });
