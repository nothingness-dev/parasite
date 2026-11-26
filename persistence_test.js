const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { mkdtemp, readFile, rm, rmdir, writeFile } = require("node:fs/promises");
const { createServer } = require("node:net");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { io } = require("socket.io-client");
const { P, event, walk } = require("./scripts/spatial-test-helpers");
const { SABOTAGES } = require("./server/utils/Constants");

async function availablePort() {
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address();
  probe.close();
  await once(probe, "close");
  return port;
}

async function waitUntil(check, message) {
  const deadline = Date.now() + 6000;
  while (Date.now() < deadline) {
    if (await check()) return;
    await delay(100);
  }
  throw new Error(message);
}

(async () => {
  const directory = await mkdtemp(join(tmpdir(), "parasite-persistence-test-"));
  const saveFile = join(directory, "game_state.json");
  let server;
  let url;
  let errors = "";
  const sockets = [];

  async function stop() {
    if (server && server.exitCode === null && server.signalCode === null) {
      const exited = once(server, "exit");
      server.kill();
      await exited;
    }
    for (const socket of sockets.splice(0)) socket.disconnect();
  }

  async function start(workers) {
    await stop();
    const port = await availablePort();
    url = `http://127.0.0.1:${port}`;
    server = spawn(process.execPath, ["server.js"], {
      cwd: __dirname,
      env: { ...process.env, PORT: String(port), PARASITE_WORKERS: String(workers), PARASITE_DATA_DIR: directory },
      stdio: ["ignore", "ignore", "pipe"],
      windowsHide: true,
    });
    server.stderr.on("data", (chunk) => { errors += chunk.toString(); });
    await waitUntil(async () => {
      try { return (await fetch(url, { signal: AbortSignal.timeout(500) })).ok; }
      catch { return false; }
    }, "Test server did not start");
  }

  async function send(socket, outgoing, data, incoming) {
    const result = event(socket, incoming, () => true, 5000);
    socket.emit(outgoing, data);
    return result;
  }

  async function connect() {
    const socket = io(url, { transports: ["websocket"], reconnection: false });
    sockets.push(socket);
    await event(socket, "connect", () => true, 5000);
    return socket;
  }

  async function create(playerName, mapId) {
    const socket = await connect();
    const lobby = await send(socket, "create_room", { playerName, settings: { mapId } }, "room_created");
    return { ...lobby, socket };
  }

  async function reconnect({ roomId, playerId, settings }, phase, currentRoom = "Lab") {
    const socket = await connect();
    const restored = await send(socket, "attempt_reconnect", { roomId, playerId }, "reconnect_success");
    assert.equal(restored.roomId, roomId);
    assert.equal(restored.playerId, playerId);
    assert.equal(restored.hostId, playerId);
    assert.equal(restored.settings.mapId, settings.mapId);
    assert.equal(restored.phase, phase);
    assert.equal(restored.currentRoom, currentRoom);
    return { socket, restored };
  }

  async function waitForRooms(expected, stateMatches = () => true) {
    await delay(1100);
    await waitUntil(async () => {
      try {
        const snapshot = JSON.parse(await readFile(saveFile, "utf8"));
        return Object.keys(snapshot.rooms).length === expected.length &&
          expected.every((roomId) => Object.hasOwn(snapshot.rooms, roomId)) && stateMatches(snapshot);
      } catch { return false; }
    }, `Expected the save to contain ${expected.length} room(s)`);
  }

  async function restartWith(snapshot, update, workers = 2) {
    await stop();
    const data = JSON.parse(snapshot);
    update(data);
    await writeFile(saveFile, JSON.stringify(data));
    await start(workers);
  }

  try {
    await start(2);
    const alphaHost = await connect();
    const createdRooms = [];
    alphaHost.on("room_created", (data) => createdRooms.push(data.roomId));
    const creation = { playerName: "Core Host", settings: { mapId: "station_core" } };
    const creatingAlpha = send(alphaHost, "create_room", creation, "room_created");
    alphaHost.emit("create_room", creation);
    const alpha = { socket: alphaHost, ...(await creatingAlpha) };
    await waitForRooms([alpha.roomId]);
    assert.deepEqual(createdRooms, [alpha.roomId]);
    const beta = await create("Ring Host", "station_core");
    await waitForRooms([alpha.roomId, beta.roomId]);

    const settings = {
      mapId: "outpost_ring", meetingDuration: 10000, votingDuration: 5000,
      killCooldown: 25000, taskCount: 4, anonymousVoting: false,
    };
    const { settings: confirmedSettings } = await send(beta.socket, "update_room_settings", {
      roomId: beta.roomId, settings,
    }, "room_settings_updated");
    assert.deepEqual(confirmedSettings, { ...beta.settings, ...settings });
    beta.settings = confirmedSettings;
    await waitForRooms([alpha.roomId, beta.roomId], (snapshot) => snapshot.rooms[beta.roomId].settings.mapId === settings.mapId);

    await start(2);
    const { socket: lobbyHost, restored: lobby } = await reconnect(beta, "lobby");
    assert.deepEqual(lobby.settings, confirmedSettings);
    beta.socket = lobbyHost;
    console.log("PASS - lobby edits survive a restart without another room action");

    for (let i = 1; i <= 3; i++) {
      await send(await connect(), "join_room", { roomId: beta.roomId.toLowerCase(), playerName: `Ring Crew ${i}` }, "room_joined");
    }
    const role = event(beta.socket, "role_assigned");
    const playing = event(beta.socket, "phase_changed", (data) => data.phase === "gameplay");
    const revealing = event(beta.socket, "phase_changed", (data) => data.phase === "role_reveal");
    beta.socket.emit("start_game", { roomId: beta.roomId });
    await revealing;
    assert.equal((await send(beta.socket, "start_game", { roomId: beta.roomId }, "error")).message, "Round already started");
    await waitForRooms([alpha.roomId, beta.roomId], (snapshot) => snapshot.rooms[beta.roomId].phase === "role_reveal");
    const savedReveal = await readFile(saveFile, "utf8");
    const [assignment] = await Promise.all([role, playing]);
    await waitForRooms([alpha.roomId, beta.roomId], (snapshot) => snapshot.rooms[beta.roomId].phase === "gameplay");

    await start(2);
    const guest = await connect();
    const joined = await send(guest, "join_room", { roomId: alpha.roomId, playerName: "Returning Crew" }, "room_joined");
    assert.equal(joined.hostId, alpha.playerId);
    await send(guest, "leave_room", { roomId: alpha.roomId }, "left_room");
    const [, { socket: betaSocket, restored }] = await Promise.all([reconnect(alpha, "lobby"), reconnect(beta, "gameplay")]);
    assert.equal(restored.role, assignment.role);
    assert.deepEqual(restored.tasks, assignment.tasks);

    const exit = P.actionPoint(P.layout("Lab", "outpost_ring"), "exit", "Reactor");
    await walk(betaSocket, beta.roomId, beta.playerId, "Lab", exit);
    const destination = event(betaSocket, "bodies_update", (data) => data.playerRoom === "Reactor", 5000);
    const move = send(betaSocket, "move_to_room", { roomId: beta.roomId, playerId: beta.playerId, targetRoom: "Reactor" }, "room_moved");
    await Promise.all([destination, move]);
    await waitForRooms([alpha.roomId, beta.roomId], (snapshot) => snapshot.players[beta.playerId].currentRoom === "Reactor");

    await start(1);
    const [{ socket: alphaSocket }] = await Promise.all([reconnect(alpha, "lobby"), reconnect(beta, "gameplay", "Reactor")]);
    await send(alphaSocket, "leave_room", { roomId: alpha.roomId }, "left_room");
    await waitForRooms([beta.roomId]);

    await start(2);
    const { socket: returnedHost } = await reconnect(beta, "gameplay", "Reactor");
    const removed = await send(await connect(), "attempt_reconnect", { roomId: alpha.roomId, playerId: alpha.playerId }, "reconnect_failed");
    assert.equal(removed.reason, "Room no longer exists");
    console.log("PASS - both workers' rooms survive restart and resizing; gameplay continues and deleted rooms stay deleted");

    const panel = P.actionPoint(P.layout("Reactor", "outpost_ring"), "meeting");
    await walk(returnedHost, beta.roomId, beta.playerId, "Reactor", panel);
    await send(returnedHost, "call_emergency", { roomId: beta.roomId, playerId: beta.playerId }, "meeting_started");
    const meetingMessage = await send(returnedHost, "chat_message", {
      roomId: beta.roomId, playerId: beta.playerId, message: "Check the details from Reactor.",
    }, "chat_message");
    await waitForRooms([beta.roomId], (snapshot) => snapshot.rooms[beta.roomId].meeting?.chat?.crew?.length === 1);
    const savedMeeting = await readFile(saveFile, "utf8");
    const { endsAt } = JSON.parse(savedMeeting).rooms[beta.roomId].phaseTiming;

    await start(2);
    const { socket: meetingHost, restored: meeting } = await reconnect(beta, "meeting", "Reactor");
    assert.equal(meeting.meeting.callerName, "Ring Host");
    assert.deepEqual(meeting.meeting.messages, [meetingMessage]);
    assert(meeting.meeting.remainingMs > 0 && meeting.meeting.remainingMs < meeting.meeting.duration);
    assert(Math.abs(endsAt - Date.now() - meeting.meeting.remainingMs) < 1000);
    const voting = await event(meetingHost, "voting_started", () => true, meeting.meeting.remainingMs + 2500);
    assert.equal(voting.duration, 5000);
    assert(Math.abs(Date.now() - endsAt) < 1500, "Voting starts at the original deadline");

    await restartWith(savedMeeting, (data) => { data.rooms[beta.roomId].phaseTiming.endsAt = Date.now() - 1; });
    const { socket: votingHost, restored: resumedVote } = await reconnect(beta, "voting", "Reactor");
    assert.equal(resumedVote.meeting, null);
    assert(resumedVote.voting.remainingMs > 0, "A meeting that expired offline opens a fresh vote");
    await send(votingHost, "submit_vote", { roomId: beta.roomId, playerId: beta.playerId, votedPlayerId: "skip" }, "vote_confirmed");
    console.log("PASS - an in-progress meeting keeps its deadline and chat; an expired meeting resumes in voting");

    await waitForRooms([beta.roomId], (data) => data.rooms[beta.roomId].votes[beta.playerId] === "skip");
    const expiredPhase = (data) => { data.rooms[beta.roomId].phaseTiming.endsAt = Date.now() - 1; };
    await restartWith(await readFile(saveFile, "utf8"), expiredPhase);
    const { restored: verdict } = await reconnect(beta, "results", "Reactor");
    assert.deepEqual(verdict.results.votes, { skip: 1 });
    assert.equal(verdict.results.ejected, null);
    await waitForRooms([beta.roomId], (data) => data.rooms[beta.roomId].phase === "results");
    await restartWith(await readFile(saveFile, "utf8"), expiredPhase);
    const { restored: afterVerdict } = await reconnect(beta, "gameplay", "Reactor");
    assert.equal(afterVerdict.results, null);
    await waitForRooms([beta.roomId], (data) => data.rooms[beta.roomId].phase === "gameplay");
    const savedGameplay = await readFile(saveFile, "utf8");
    await restartWith(savedReveal, expiredPhase);
    const { restored: afterReveal } = await reconnect(beta, "gameplay");
    assert.equal(afterReveal.role, assignment.role);
    console.log("PASS - a duplicate start is rejected and expired reveal, voting, and verdict stages advance after restart");

    for (const type of ["lights", "doors", "comms", "reactor"]) {
      await restartWith(savedGameplay, (data) => {
        const room = data.rooms[beta.roomId];
        room.activeSabotage = { ...SABOTAGES.find(item => item.type === type), endsAt: Date.now() - 1 };
        if (type === "doors") room.doors.Reactor = true;
      });
      const { restored: restoredSabotage } = await reconnect(beta, type === "reactor" ? "game_over" : "gameplay", "Reactor");
      assert.equal(restoredSabotage.activeSabotage, null);
      assert.equal(restoredSabotage.doors.Reactor, false);
      if (type === "reactor") assert.equal(restoredSabotage.gameOver?.reason, "Reactor exploded!");
    }
    await waitForRooms([beta.roomId], (data) => data.rooms[beta.roomId].phase === "game_over");
    const finished = await readFile(saveFile, "utf8");
    await restartWith(finished, () => {}, 1);
    const { restored: completed } = await reconnect(beta, "game_over", "Reactor");
    assert.equal(completed.gameOver.winner, "parasites");
    await restartWith(finished, expiredPhase);
    const expiredRoom = await send(await connect(), "attempt_reconnect", { roomId: beta.roomId, playerId: beta.playerId }, "reconnect_failed");
    assert.equal(expiredRoom.reason, "Room no longer exists");
    console.log("PASS - all four sabotage deadlines recover and the final verdict survives until room expiry");

    const graceLobby = await create("Grace Host", "station_core");
    const leaving = await connect();
    const joinedBeforeDrop = await send(leaving, "join_room", { roomId: graceLobby.roomId, playerName: "Grace Guest" }, "room_joined");
    await waitForRooms([graceLobby.roomId]);
    const dropped = event(graceLobby.socket, "player_disconnected", (data) => data.playerId === joinedBeforeDrop.playerId);
    leaving.disconnect();
    assert.equal((await dropped).reconnecting, true);
    await waitForRooms([graceLobby.roomId], (data) => data.pendingDisconnects[graceLobby.roomId]?.[joinedBeforeDrop.playerId]);
    await restartWith(await readFile(saveFile, "utf8"), (data) => {
      data.pendingDisconnects[graceLobby.roomId][joinedBeforeDrop.playerId] = Date.now() - 300000 + 3500;
    });
    const { socket: returningHost, restored: grace } = await reconnect(graceLobby, "lobby");
    assert.equal(grace.players.length, 2);
    const removal = await event(returningHost, "player_disconnected", (data) => !data.reconnecting && data.playerId === joinedBeforeDrop.playerId, 6000);
    assert.equal(removal.players.length, 1);
    assert.equal(errors, "");
    console.log("PASS - a saved disconnection reserves its seat only for the remaining grace period");
  } finally {
    await stop();
    await rm(saveFile, { force: true });
    await rm(`${saveFile}.tmp`, { force: true });
    await rmdir(directory);
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
