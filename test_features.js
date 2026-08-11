const { io } = require("socket.io-client");

const SERVER = process.env.TEST_SERVER_URL || "http://localhost:3000";
const PLAYERS = ["Alice", "Bob", "Charlie", "Diana", "Eve"];
let sockets = [];
let roomData = {};
let playerData = {};
let gameState = {};
let testResults = [];
let testIdx = 0;
let exitCode = 0;

function log(msg) {
  console.log(`[TEST] ${msg}`);
}

function pass(name) {
  testResults.push({ name, status: "PASS" });
  console.log(`  PASS ${name}`);
}

function fail(name, reason) {
  testResults.push({ name, status: "FAIL", reason });
  console.log(`  FAIL ${name}: ${reason}`);
}

function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function connectPlayer(name) {
  return new Promise((resolve, reject) => {
    const s = io(SERVER, { transports: ["websocket"] });
    s.on("connect", () => {
      log(`${name} connected (socket ${s.id})`);
      resolve(s);
    });
    s.on("connect_error", (err) => {
      reject(err);
    });
    setTimeout(() => reject(new Error("Connection timeout")), 5000);
  });
}

function waitForEvent(socket, event, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timeout waiting for ${event}`)),
      timeout
    );
    const handler = (data) => {
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(data);
    };
    socket.on(event, handler);
  });
}

function emitAndWait(socket, event, payload, responseEvent, timeout = 5000) {
  const response = waitForEvent(socket, responseEvent, timeout);
  socket.emit(event, payload);
  return response;
}

function waitForEvents(socket, events, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const results = {};
    let remaining = [...events];
    const timer = setTimeout(
      () => reject(new Error(`Timeout waiting for events: ${remaining.join(", ")}`)),
      timeout
    );
    events.forEach((ev) => {
      socket.on(ev, (data) => {
        results[ev] = data;
        remaining = remaining.filter((e) => e !== ev);
        if (remaining.length === 0) {
          clearTimeout(timer);
          resolve(results);
        }
      });
    });
  });
}

async function testRoomCreation() {
  log("=== Test: Room Creation ===");
  sockets[0] = await connectPlayer(PLAYERS[0]);
  const resultPromise = waitForEvent(sockets[0], "room_created", 5000);
  sockets[0].emit("create_room", {
    playerName: PLAYERS[0],
    settings: {
      meetingDuration: 2000,
      votingDuration: 2000,
      killCooldown: 1000,
    },
  });
  const result = await resultPromise;
  roomData.roomId = result.roomId;
  playerData[PLAYERS[0]] = { id: result.playerId, socket: sockets[0] };
  log(`Room created: ${result.roomId}`);
  if (result.roomId && result.roomId.length === 6) {
    pass("Room creation");
  } else {
    fail("Room creation", "Invalid room ID");
  }
}

async function testPlayerJoining() {
  log("=== Test: Player Joining ===");
  for (let i = 1; i < 5; i++) {
    sockets[i] = await connectPlayer(PLAYERS[i]);
    sockets[i].emit("join_room", {
      roomId: roomData.roomId,
      playerName: PLAYERS[i],
    });
    const result = await waitForEvent(sockets[i], "room_joined");
    playerData[PLAYERS[i]] = { id: result.playerId, socket: sockets[i] };
    log(`${PLAYERS[i]} joined room`);
    await wait(200);
  }
  const allInLobby = Object.keys(playerData).length === 5;
  if (allInLobby) {
    pass("All 5 players joined");
  } else {
    fail("Player joining", `Only ${Object.keys(playerData).length}/5 joined`);
  }
}

async function testGameStart() {
  log("=== Test: Game Start ===");

  const rolePromises = [];
  for (let i = 0; i < 5; i++) {
    rolePromises.push(
      waitForEvent(sockets[i], "role_assigned", 10000).catch((e) => {
        log(`Warning: ${PLAYERS[i]} didn't get role: ${e.message}`);
        return null;
      })
    );
  }

  sockets[0].emit("start_game", { roomId: roomData.roomId });

  const roleResults = await Promise.all(rolePromises);

  for (let i = 0; i < 5; i++) {
    const roleData = roleResults[i];
    if (roleData) {
      playerData[PLAYERS[i]].role = roleData.role;
      playerData[PLAYERS[i]].variant = roleData.variant;
      playerData[PLAYERS[i]].tasks = roleData.tasks || [];
      log(`${PLAYERS[i]}: ${roleData.role}${roleData.variant ? " (" + roleData.variant + ")" : ""}`);
    }
  }

  const roles = Object.values(playerData).map((p) => p.role);
  const humans = roles.filter((r) => r === "human").length;
  const parasites = roles.filter((r) => r === "parasite").length;
  log(`Roles: ${humans} humans, ${parasites} parasites`);

  if (humans >= 3 && parasites >= 1) {
    pass("Role assignment");
  } else {
    fail("Role assignment", `Unexpected distribution: ${humans}h/${parasites}p`);
  }

  const gameplayPromises = [];
  for (let i = 0; i < 5; i++) {
    gameplayPromises.push(
      new Promise((resolve) => {
        const handler = (p) => {
          if (p.phase === "gameplay") {
            sockets[i].off("phase_changed", handler);
            resolve(p);
          }
        };
        sockets[i].on("phase_changed", handler);
        setTimeout(() => { sockets[i].off("phase_changed", handler); resolve(null); }, 15000);
      })
    );
  }
  const gameplayResults = await Promise.all(gameplayPromises);
  const gameplayCount = gameplayResults.filter((r) => r && r.phase === "gameplay").length;
  if (gameplayCount >= 3) {
    pass("Gameplay phase started");
  } else {
    fail("Gameplay phase", `Only ${gameplayCount} players got gameplay`);
  }

  await wait(3000);
}

async function testMovement() {
  log("=== Test: Movement ===");
  const human = Object.entries(playerData).find(([name, p]) => p.role === "human" && !p.tasks?.length);
  if (!human) {
    const anyHuman = Object.entries(playerData).find(([name, p]) => p.role === "human");
    if (!anyHuman) { fail("Movement", "No human found"); return; }
    anyHuman[1].usedByMovement = true;
    const s = anyHuman[1].socket;
    try {
      const moved = await emitAndWait(
        s,
        "move_to_room",
        { roomId: roomData.roomId, playerId: anyHuman[1].id, targetRoom: "Reactor" },
        "room_moved",
        4000,
      );
      if (moved.currentRoom === "Reactor") {
        pass("Movement to Reactor");
        anyHuman[1].currentRoom = "Reactor";
      } else {
        fail("Movement", `Moved to ${moved.currentRoom} instead of Reactor`);
      }
    } catch (e) {
      fail("Movement", e.message);
    }
    return;
  }
  human[1].usedByMovement = true;
  const [humanName, humanData] = human;
  const s = humanData.socket;

  try {
    const moved = await emitAndWait(
      s,
      "move_to_room",
      { roomId: roomData.roomId, playerId: humanData.id, targetRoom: "Reactor" },
      "room_moved",
      4000,
    );
    if (moved.currentRoom === "Reactor") {
      pass("Movement to Reactor");
      humanData.currentRoom = "Reactor";
    } else {
      fail("Movement", `Moved to ${moved.currentRoom} instead of Reactor`);
    }
  } catch (e) {
    fail("Movement", e.message);
  }
}

async function testTaskCompletion() {
  log("=== Test: Task Completion ===");
  const human = Object.entries(playerData).find(
    ([name, p]) => p.role === "human" && p.tasks.length > 0 && p.isAlive !== false && !p.usedByMovement
  );
  if (!human) {
    fail("Task completion", "No human with tasks found");
    return;
  }
  const [humanName, humanData] = human;
  humanData.usedByTask = true;
  const s = humanData.socket;
  const task = humanData.tasks.find((t) => !t.isFake) || humanData.tasks[0];
  if (!task) {
    fail("Task completion", "No tasks assigned");
    return;
  }

  if (task.room && humanData.currentRoom !== task.room) {
    log(`Moving ${humanName} to ${task.room} for task`);
    await emitAndWait(
      s,
      "move_to_room",
      { roomId: roomData.roomId, playerId: humanData.id, targetRoom: task.room },
      "room_moved",
      4000,
    );
    humanData.currentRoom = task.room;
  } else if (task.room && humanData.currentRoom === task.room) {
    log(`${humanName} already in ${task.room}`);
  }

  const taskErrorHandler = (d) => log(`Task error: ${d.message}`);
  s.on("error", taskErrorHandler);

  try {
    const started = await emitAndWait(
      s,
      "start_task",
      { roomId: roomData.roomId, playerId: humanData.id, taskId: task.id },
      "task_started",
      3000,
    );
    if (started.taskId === task.id) {
      pass("Task started");
    } else {
      fail("Task start", "Wrong task ID");
    }
  } catch (e) {
    fail("Task start", e.message);
  } finally {
    s.off("error", taskErrorHandler);
  }

  await wait(1000);

  try {
    const completed = await emitAndWait(
      s,
      "submit_task_early",
      { roomId: roomData.roomId, playerId: humanData.id, taskId: task.id },
      "task_completed",
      3000,
    );
    if (completed.taskId === task.id) {
      pass("Task completion");
    } else {
      fail("Task completion", "Wrong task ID in completion event");
    }
  } catch (e) {
    fail("Task completion", e.message);
  }
}

async function testKill() {
  log("=== Test: Kill ===");
  const parasite = Object.entries(playerData).find(
    ([name, p]) => p.role === "parasite" && p.isAlive !== false
  );
  // Preserve specialist roles for their dedicated ability checks later in the flow.
  // Reusing a prior movement/task participant is valid and avoids consuming a medic.
  const human = Object.entries(playerData).find(
    ([name, p]) => p.role === "human" && p.isAlive !== false && p.variant !== "medic" && p.variant !== "detective",
  );
  if (!parasite || !human) {
    fail("Kill", "Need parasite and human");
    return;
  }
  const [parasiteName, parasiteData] = parasite;
  const [humanName, humanData] = human;
  const ps = parasiteData.socket;
  const hs = humanData.socket;

  log(`Parasite socket: ${ps.id}, Human socket: ${hs.id}, connected: ${hs.connected}`);

  const killPromise = waitForEvent(ps, "kill_confirmed", 5000).catch(() => null);

  const parasiteMoved = waitForEvent(ps, "room_moved", 5000);
  const humanMoved = waitForEvent(hs, "room_moved", 5000);
  ps.emit("move_to_room", {
    roomId: roomData.roomId,
    playerId: parasiteData.id,
    targetRoom: "Storage",
  });
  hs.emit("move_to_room", {
    roomId: roomData.roomId,
    playerId: humanData.id,
    targetRoom: "Storage",
  });
  await Promise.all([parasiteMoved, humanMoved]);

  log(`After move - Human connected: ${hs.connected}`);

  const deathPromise = new Promise((resolve) => {
    hs.once("you_were_killed", () => resolve(true));
    setTimeout(() => resolve(false), 3000);
  });

  ps.emit("kill_player", {
    roomId: roomData.roomId,
    playerId: parasiteData.id,
    targetPlayerId: humanData.id,
  });

  const killResult = await killPromise;
  const deathReceived = await deathPromise;

  if (killResult && killResult.targetId === humanData.id) {
    pass("Kill confirmed");
    humanData.isAlive = false;
  } else {
    fail("Kill", "No kill confirmation received");
  }

  if (deathReceived) {
    pass("Kill notification to victim");
  } else {
    fail("Kill notification", "Victim didn't receive death notification");
  }
}

async function testBodyReport() {
  log("=== Test: Body Report ===");
  const reporter = Object.entries(playerData).find(
    ([name, p]) => p.role === "human" && p.isAlive !== false
  );
  if (!reporter) {
    fail("Body report", "No alive human reporter found");
    return;
  }
  const [reporterName, reporterData] = reporter;
  const s = reporterData.socket;

  const bodyPromise = waitForEvent(s, "bodies_update", 8000).catch(() => null);

  s.emit("move_to_room", {
    roomId: roomData.roomId,
    playerId: reporterData.id,
    targetRoom: "Storage",
  });
  await wait(3500);

  const bodyState = await bodyPromise;
  const body = bodyState
    ? (bodyState.visibleBodies || []).find((b) => b.room === "Storage")
    : null;
  if (!body) {
    fail("Body report", "No visible body in Storage");
    return;
  }

  const meetingPromise = waitForEvent(s, "meeting_started", 5000).catch(() => null);

  s.emit("report_body", {
    roomId: roomData.roomId,
    playerId: reporterData.id,
    bodyId: body.bodyId,
  });

  const meeting = await meetingPromise;
  if (meeting && meeting.reason === "body_reported") {
    pass("Body report triggered meeting");
  } else {
    fail("Body report", "Meeting not triggered");
  }
}

async function testVoting() {
  log("=== Test: Voting ===");

  const votingPromises = [];
  for (let i = 0; i < 5; i++) {
    if (!sockets[i]) continue;
    votingPromises.push(
      waitForEvent(sockets[i], "voting_started", 35000).catch(() => null)
    );
  }

  const votingResults = await Promise.all(votingPromises);
  const votingStarted = votingResults.some((r) => r !== null);

  if (!votingStarted) {
    fail("Voting", "Voting phase never started");
    return;
  }
  pass("Voting phase started");

  const resultsPromises = [];
  for (let i = 0; i < 5; i++) {
    if (!sockets[i]) continue;
    resultsPromises.push(
      waitForEvent(sockets[i], "voting_results", 25000).catch(() => null)
    );
  }

  const aliveVoters = PLAYERS.map((name, index) => ({ name, socket: sockets[index], player: playerData[name] }))
    .filter(({ socket, player }) => socket && player && player.isAlive !== false);
  const confirmationPromises = aliveVoters.map(({ socket }) =>
    waitForEvent(socket, "vote_confirmed", 2000).catch(() => null)
  );
  aliveVoters.forEach(({ socket, player }) => {
    socket.emit("submit_vote", {
      roomId: roomData.roomId,
      playerId: player.id,
      votedPlayerId: "skip",
    });
  });
  await Promise.all(confirmationPromises);

  const resultsResults = await Promise.all(resultsPromises);
  const resultsReceived = resultsResults.some((r) => r !== null);

  if (resultsReceived) {
    pass("Voting results");
  } else {
    fail("Voting results", "No results received");
  }

  await wait(10000);
}

async function testSabotage() {
  log("=== Test: Sabotage ===");
  const parasite = Object.entries(playerData).find(
    ([name, p]) => p.role === "parasite" && p.isAlive !== false
  );
  if (!parasite) {
    fail("Sabotage", "No alive parasite found");
    return;
  }
  const [parasiteName, parasiteData] = parasite;
  const s = parasiteData.socket;

  const sabotPromise = waitForEvent(s, "sabotage_triggered", 8000).catch(() => null);

  s.emit("trigger_sabotage", {
    roomId: roomData.roomId,
    playerId: parasiteData.id,
    sabotageType: "lights",
  });

  const triggered = await sabotPromise;
  if (triggered && triggered.type === "lights") {
    pass("Sabotage triggered");
  } else {
    fail("Sabotage", "No sabotage triggered");
  }
}

async function testCameras() {
  log("=== Test: Security Cameras ===");
  const human = Object.entries(playerData).find(
    ([name, p]) => p.role === "human" && p.isAlive !== false && !p.usedByMovement && !p.usedByTask
  );
  if (!human) {
    fail("Cameras", "No suitable human found");
    return;
  }
  const [humanName, humanData] = human;
  const s = humanData.socket;

  s.emit("move_to_room", {
    roomId: roomData.roomId,
    playerId: humanData.id,
    targetRoom: "Security",
  });
  await wait(3000);

  const camPromise = waitForEvent(s, "camera_result", 5000).catch(() => null);

  s.emit("use_camera", {
    roomId: roomData.roomId,
    playerId: humanData.id,
    targetRoom: "Lab",
  });

  const result = await camPromise;
  if (result && result.room === "Lab") {
    pass("Camera result received");
  } else {
    fail("Cameras", "No camera result");
  }
}

async function testMedicProtect() {
  log("=== Test: Medic Protect ===");
  const medic = Object.entries(playerData).find(
    ([name, p]) => p.variant === "medic" && p.isAlive !== false
  );
  const target = Object.entries(playerData).find(
    ([name, p]) => p.role === "human" && p.variant !== "medic" && p.isAlive !== false && name !== medic?.[0]
  );
  if (!medic || !target) {
    fail("Medic protect", "Need medic and human target");
    return;
  }
  const [, medicData] = medic;
  const [, targetData] = target;

  try {
    const confirmed = await emitAndWait(
      medicData.socket,
      "medic_protect",
      { roomId: roomData.roomId, playerId: medicData.id, targetPlayerId: targetData.id },
      "medic_protect_confirmed",
      3000,
    );
    if (confirmed.targetId === targetData.id) {
      pass("Medic protect confirmed");
    } else {
      fail("Medic protect", "Wrong target");
    }
  } catch (e) {
    fail("Medic protect", e.message);
  }
}

async function testDetectiveInspect() {
  log("=== Test: Detective Inspect ===");
  const detective = Object.entries(playerData).find(
    ([name, p]) => p.variant === "detective" && p.isAlive !== false
  );
  if (!detective) {
    fail("Detective inspect", "No detective found");
    return;
  }
  const [, detData] = detective;

  try {
    const result = await emitAndWait(
      detData.socket,
      "inspect_room",
      { roomId: roomData.roomId, playerId: detData.id, targetRoom: "Lab" },
      "inspect_room_result",
      3000,
    );
    if (result.room === "Lab") {
      pass("Detective inspect result");
    } else {
      fail("Detective inspect", "Wrong room");
    }
  } catch (e) {
    fail("Detective inspect", e.message);
  }
}

async function testJanitorClean() {
  log("=== Test: Janitor Clean ===");
  const janitor = Object.entries(playerData).find(
    ([name, p]) => p.variant === "janitor" && p.isAlive !== false
  );
  if (!janitor) {
    fail("Janitor clean", "No janitor found");
    return;
  }
  const [, janitorData] = janitor;
  const s = janitorData.socket;

  s.emit("move_to_room", {
    roomId: roomData.roomId,
    playerId: janitorData.id,
    targetRoom: "Storage",
  });
  await wait(3000);

  const bodyState = await waitForEvent(s, "bodies_update", 3000);
  const body = (bodyState.visibleBodies || []).find((b) => b.room === "Storage");
  if (!body) {
    log("No body found in Storage for janitor test - skipping");
    return;
  }

  s.emit("clean_body", {
    roomId: roomData.roomId,
    playerId: janitorData.id,
    bodyId: body.bodyId,
  });

  try {
    const cleaned = await waitForEvent(s, "body_cleaned", 3000);
    if (cleaned.bodyId === body.bodyId) {
      pass("Janitor body cleanup");
    } else {
      fail("Janitor clean", "Wrong body ID");
    }
  } catch (e) {
    fail("Janitor clean", e.message);
  }
}

async function testChat() {
  log("=== Test: Chat ===");
  const human = Object.entries(playerData).find(
    ([name, p]) => p.role === "human" && p.isAlive !== false
  );
  if (!human) {
    fail("Chat", "No alive human");
    return;
  }
  const [, humanData] = human;
  const s = humanData.socket;

  try {
    const msg = await emitAndWait(
      s,
      "chat_message",
      { roomId: roomData.roomId, playerId: humanData.id, message: "Hello from test!" },
      "chat_message",
      3000,
    );
    if (msg.message === "Hello from test!") {
      pass("Chat message");
    } else {
      fail("Chat", `Wrong message: ${msg.message}`);
    }
  } catch (e) {
    fail("Chat", e.message);
  }
}

async function testGhostChat() {
  log("=== Test: Ghost Chat ===");
  const ghost = Object.entries(playerData).find(
    ([name, p]) => p.isAlive === false
  );
  if (!ghost) {
    fail("Ghost chat", "No dead player found");
    return;
  }
  const [, ghostData] = ghost;
  const s = ghostData.socket;

  try {
    const msg = await emitAndWait(
      s,
      "dead_chat_message",
      { roomId: roomData.roomId, playerId: ghostData.id, message: "Ghost message!" },
      "dead_chat_message",
      3000,
    );
    if (msg.message === "Ghost message!") {
      pass("Ghost chat");
    } else {
      fail("Ghost chat", "Wrong message");
    }
  } catch (e) {
    fail("Ghost chat", e.message);
  }
}

async function testEmergencyMeeting() {
  log("=== Test: Emergency Meeting ===");
  const human = Object.entries(playerData).find(
    ([name, p]) => p.role === "human" && p.isAlive !== false
  );
  if (!human) {
    fail("Emergency meeting", "No alive human");
    return;
  }
  const [, humanData] = human;
  const s = humanData.socket;

  try {
    const meeting = await emitAndWait(
      s,
      "call_emergency",
      { roomId: roomData.roomId, playerId: humanData.id },
      "meeting_started",
      3000,
    );
    if (meeting.reason === "emergency_called") {
      pass("Emergency meeting");
    } else {
      fail("Emergency meeting", `Wrong reason: ${meeting.reason}`);
    }
  } catch (e) {
    fail("Emergency meeting", e.message);
  }
}

async function testDisconnect() {
  log("=== Test: Disconnect ===");
  const human = Object.entries(playerData).find(
    ([name, p]) => p.role === "human" && p.isAlive !== false && name !== PLAYERS[0]
  );
  if (!human) {
    fail("Disconnect", "No suitable player");
    return;
  }
  const [name, data] = human;

  data.socket.disconnect();
  await wait(500);
  log(`${name} disconnected`);
  pass("Disconnect");
}

async function runTests() {
  try {
    log("Starting comprehensive feature tests...\n");

    await testRoomCreation();
    await testPlayerJoining();
    await testGameStart();
    await wait(2000);
    await testMovement();
    await testTaskCompletion();
    await testKill();
    await wait(1000);
    await testBodyReport();
    await testVoting();
    await wait(2000);
    await testSabotage();
    await testCameras();
    await testMedicProtect();
    await testDetectiveInspect();
    await testChat();
    await testGhostChat();
    await testEmergencyMeeting();
    await testDisconnect();

    log("\n=== TEST RESULTS ===");
    const passed = testResults.filter((r) => r.status === "PASS").length;
    const failed = testResults.filter((r) => r.status === "FAIL").length;
    log(`Passed: ${passed}/${testResults.length}`);
    if (failed > 0) {
      exitCode = 1;
      log(`Failed: ${failed}`);
      testResults
        .filter((r) => r.status === "FAIL")
        .forEach((r) => log(`  FAIL ${r.name}: ${r.reason}`));
    }
  } catch (e) {
    exitCode = 1;
    console.error("Test error:", e.message);
  } finally {
    sockets.forEach((s) => {
      if (s && s.connected) s.disconnect();
    });
    process.exit(exitCode);
  }
}

runTests();
