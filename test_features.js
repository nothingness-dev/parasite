const assert = require("node:assert/strict");
const { io } = require("socket.io-client");
const { P, event, walk, travel } = require("./scripts/spatial-test-helpers");

const url = process.env.TEST_SERVER_URL || "http://localhost:3000";
const sockets = [];

async function connect() {
  const socket = io(url, { transports: ["websocket"], reconnection: false });
  sockets.push(socket);
  await event(socket, "connect", () => true, 5000);
  return socket;
}

function request(socket, action, payload, response) {
  const received = event(socket, response);
  socket.emit(action, payload);
  return received;
}

async function run() {
  const hostSocket = await connect();
  const settings = {
    maxPlayers: 8, mapId: "station_core", parasiteCount: 2, taskCount: 1,
    meetingDuration: 10000, votingDuration: 5000, killCooldown: 10000, anonymousVoting: false,
  };
  const created = await request(hostSocket, "create_room", { playerName: "Feature Host", settings }, "room_created");
  const { roomId } = created;
  assert.deepEqual(created.settings, { ...created.settings, ...settings });
  assert.match(roomId, /^[A-Z0-9]{6}$/);
  const host = { socket: hostSocket, ...created };
  const players = [host];
  const joinCrew = async index => {
    const socket = await connect();
    const player = await request(socket, "join_room", { roomId: roomId.toLowerCase(), playerName: "Feature Crew " + index }, "room_joined");
    assert.equal(player.hostId, host.playerId);
    players.push({ socket, ...player });
  };
  for (let i = 1; i <= 3; i++) await joinCrew(i);
  const insufficient = await request(hostSocket, "start_game", { roomId }, "error");
  assert.equal(insufficient.message, "Need 5+ players");

  for (let i = 4; i <= 7; i++) await joinCrew(i);
  const extra = await connect();
  assert.equal((await request(extra, "join_room", { roomId, playerName: "Overflow Crew" }, "error")).message, "Room is full");
  assert.equal((await request(players[1].socket, "start_game", { roomId }, "error")).message, "Only host can start");
  console.log("PASS - lobby settings, lowercase joins, full capacity, and the minimum crew for two parasites");

  const assignments = players.map(player =>
    event(player.socket, "role_assigned").then(assignment => Object.assign(player, assignment)));
  const gameplay = event(hostSocket, "phase_changed", data => data.phase === "gameplay");
  hostSocket.emit("start_game", { roomId });
  await Promise.all([gameplay, ...assignments]);
  assert.equal(players.filter(player => player.role === "parasite").length, 2);
  const alpha = players.find(player => player.variant === "alpha");
  const janitor = players.find(player => player.variant === "janitor");
  const engineer = players.find(player => player.variant === "engineer");
  const detective = players.find(player => player.variant === "detective");
  const medic = players.find(player => player.variant === "medic");
  const [victim, secondVictim, protectedCrew] = players.filter(player => player.role === "human" && !player.variant);
  assert(alpha && janitor && engineer && detective && medic && victim && secondVictim && protectedCrew);

  const lab = P.layout("Lab");
  const positions = P.spawnPositions(lab, players.map(player => player.playerId));
  for (const player of players) {
    player.room = "Lab";
    player.position = positions[player.playerId];
    player.alive = true;
  }

  const action = (player, name, response, fields = {}) =>
    request(player.socket, name, { roomId, playerId: player.playerId, ...fields }, response);
  const walkTo = async (player, point) => {
    player.position = await walk(player.socket, roomId, player.playerId, player.room, point);
  };
  const near = (player, point) => walkTo(player, P.approach(P.layout(player.room), player.position, point, 44));
  await travel(engineer, roomId, "Reactor");
  const task = engineer.tasks[0];
  await travel(engineer, roomId, task.room);
  await walkTo(engineer, P.taskPoint(P.layout(task.room), task));
  const taskFields = { taskId: task.id };
  const started=await action(engineer, "start_task", "task_started", taskFields);
  assert.equal(started.taskId, task.id);
  Object.assign(taskFields,await require('./tests/orders.cjs').solution(started));
  assert.equal((await action(engineer, "submit_task_early", "task_completed", taskFields)).taskId, task.id);
  console.log("PASS - roles, movement through exits, and station task completion");

  async function kill(target) {
    await near(alpha, target.position);
    const bodies = event(alpha.socket, "bodies_update", data => data.visibleBodies.some(body => body.playerId === target.playerId));
    assert.equal((await action(alpha, "kill_player", "kill_confirmed", { targetPlayerId: target.playerId })).targetId, target.playerId);
    target.alive = false;
    return (await bodies).visibleBodies.find(body => body.playerId === target.playerId);
  }
  await near(medic, victim.position);
  const death = event(victim.socket, "you_were_killed");
  const body = await kill(victim);
  await death;
  const voting = event(hostSocket, "voting_started", () => true, 13000);
  assert.equal((await action(medic, "report_body", "meeting_started", { bodyId: body.bodyId })).reason, "body_reported");
  await voting;
  const results = event(hostSocket, "voting_results");
  const voters = players.filter(player => player.alive);
  await Promise.all(voters.map(player => action(player, "submit_vote", "vote_confirmed", { votedPlayerId: "skip" })));
  const verdict = await results;
  assert(verdict.skipped);
  assert.equal(verdict.ejected, null);
  assert.deepEqual(verdict.votes, { skip: voters.length });
  await event(hostSocket, "phase_changed", data => data.phase === "gameplay");
  console.log("PASS - nearby elimination, death notification, reporting, skip votes, and return to gameplay");

  const notices = [];
  const listener = clue => { if (clue.type === "sabotage") notices.push(clue.text); };
  medic.socket.on("clue_event", listener);
  await walkTo(alpha, P.actionPoint(lab, "sabotage"));
  assert.equal((await action(alpha, "trigger_sabotage", "error", { sabotageType: "invalid" })).message, "Invalid sabotage type");
  const sabotage = await action(alpha, "trigger_sabotage", "sabotage_triggered", { sabotageType: "comms" });
  assert.equal(sabotage.type, "comms");
  assert.equal((await action(alpha, "trigger_sabotage", "error", { sabotageType: "doors" })).message, "Sabotage on cooldown");
  assert.equal((await action(medic, "chat_message", "error", { message: "Blocked transmission" })).message, "Comms down!");
  assert.deepEqual(notices, ["comms sabotage triggered"]);
  medic.socket.off("clue_event", listener);

  let ghostLeaked = false;
  const watchGhost = () => { ghostLeaked = true; };
  medic.socket.on("dead_chat_message", watchGhost);
  assert.equal((await action(victim, "dead_chat_message", "dead_chat_message", { message: "Ghost channel" })).message, "Ghost channel");
  await travel(engineer, roomId, "Communications");
  await walkTo(engineer, P.actionPoint(P.layout("Communications"), "fix"));
  assert.equal((await action(engineer, "fix_sabotage", "fix_completed", { sabotageType: "comms" })).sabotageType, "comms");
  assert.equal((await action(medic, "chat_message", "chat_message", { message: "Comms restored" })).message, "Comms restored");
  assert.equal(ghostLeaked, false);
  medic.socket.off("dead_chat_message", watchGhost);
  console.log("PASS - sabotage validation, disabled live chat, private ghost chat, and working communications after repair");

  await near(medic, protectedCrew.position);
  assert.equal((await action(medic, "medic_protect", "medic_protect_confirmed", {
    targetPlayerId: protectedCrew.playerId,
  })).targetId, protectedCrew.playerId);
  await walkTo(detective, P.actionPoint(lab, "inspect"));
  assert.equal((await action(detective, "inspect_room", "inspect_room_result", { targetRoom: "Lab" })).room, "Lab");
  await travel(detective, roomId, "Security");
  await walkTo(detective, P.actionPoint(P.layout("Security"), "camera"));
  assert.equal((await action(detective, "use_camera", "camera_result", { targetRoom: "Lab" })).room, "Lab");
  const secondBody = await kill(secondVictim);
  await near(janitor, secondBody.position);
  assert.equal((await action(janitor, "clean_body", "body_cleaned", { bodyId: secondBody.bodyId })).bodyId, secondBody.bodyId);
  console.log("PASS - Medic, Detective, remote camera, and Janitor actions at their actual targets");

  await walkTo(medic, P.actionPoint(lab, "meeting"));
  assert.equal((await action(medic, "call_emergency", "meeting_started")).reason, "emergency_called");
  const disconnected = event(medic.socket, "player_disconnected", data => data.playerId === engineer.playerId);
  engineer.socket.disconnect();
  assert.equal((await disconnected).reconnecting, true);
  const reconnected = await request(await connect(), "attempt_reconnect", { roomId, playerId: engineer.playerId }, "reconnect_success");
  assert.equal(reconnected.phase, "meeting");
  assert.equal(reconnected.playerId, engineer.playerId);
  console.log("PASS - emergency meeting and reconnect during discussion");
}

run().catch(error => {
  console.error("Feature check failed:", error);
  process.exitCode = 1;
}).finally(() => sockets.forEach(socket => socket.disconnect()));
