const assert = require("assert");
const { io } = require("socket.io-client");

const SERVER = process.env.TEST_SERVER_URL || "http://localhost:3000";
const NAMES = ["TaskHost", "TaskTwo", "TaskThree", "TaskFour"];
const sockets = [];

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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
    const socket = io(SERVER, { transports: ["websocket"] });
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

  let completedAfterCancel = false;
  const onCompleted = (data) => {
    if (data.taskId === task.id) completedAfterCancel = true;
  };
  human.socket.on("task_completed", onCompleted);
  const cancelled = waitFor(human.socket, "task_interrupted", (data) =>
    data.taskId === task.id && data.reason === "Task cancelled",
  );
  human.socket.emit("cancel_task", { roomId, playerId: human.playerId, taskId: task.id });
  await cancelled;
  await wait(6500);
  human.socket.off("task_completed", onCompleted);
  assert.strictEqual(completedAfterCancel, false, "Cancelled tasks must not complete from a stale timeout");

  console.log("PASS - duplicate task starts are rejected");
  console.log("PASS - cancelled tasks cannot complete from stale timers");
}

run()
  .then(() => { sockets.forEach((socket) => socket.disconnect()); })
  .catch((error) => {
    console.error("TASK LIFECYCLE TEST FAILED:", error.message);
    sockets.forEach((socket) => socket.disconnect());
    process.exitCode = 1;
  });
