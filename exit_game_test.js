const assert = require("node:assert/strict");
const { io } = require("socket.io-client");
const { spawn } = require("child_process");
const http = require("http");
const { P, walk } = require("./scripts/spatial-test-helpers");

const PLAYERS = ["Host", "Crew One", "Crew Two", "Crew Three"];
const sockets = [];
let serverProcess = null;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function onceEvent(socket, event, predicate = () => true, timeout = 10000) {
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

async function connectPlayer(url, name, roomId, settings) {
  const socket = io(url, { transports: ["websocket"], forceNew: true });
  sockets.push(socket);
  await onceEvent(socket, "connect");

  const joined = onceEvent(socket, roomId ? "room_joined" : "room_created");
  socket.emit(roomId ? "join_room" : "create_room", roomId
    ? { playerName: name, roomId }
    : { playerName: name, settings });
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

    const host = await connectPlayer(url, PLAYERS[0], null, {
      meetingDuration: 10000,
      votingDuration: 10000,
      anonymousVoting: false,
    });
    const players = [host];
    for (const name of PLAYERS.slice(1)) {
      players.push(await connectPlayer(url, name, host.roomId));
    }

    const assignments = players.map(({ socket, playerId }) => onceEvent(
      socket,
      "role_assigned",
      () => true,
    ).then((role) => ({ playerId, role })));
    const gameplayReady = players.map(({ socket }) => onceEvent(
      socket,
      "phase_changed",
      (data) => data.phase === "gameplay",
    ));
    host.socket.emit("start_game", { roomId: host.roomId });

    const roles = await Promise.all(assignments);
    await Promise.all(gameplayReady);
    const departingRole = roles.find(({ role }) => role.role === "human");
    const departing = players.find((player) => player.playerId === departingRole?.playerId);
    if (!departing) throw new Error("Expected a human player to be assigned");

    const remaining = players.filter((player) => player !== departing);
    const redistributionRecipients = remaining.filter((player) => {
      const assignment = roles.find((role) => role.playerId === player.playerId);
      return assignment?.role.role === "human";
    });

    const panel = P.actionPoint(P.layout("Lab"), "meeting");
    await walk(departing.socket, host.roomId, departing.playerId, "Lab", panel);
    const [firstVoter, secondVoter, skipVoter] = remaining;
    const voting = onceEvent(firstVoter.socket, "voting_started", () => true, 15000);
    departing.socket.emit("call_emergency", { roomId: host.roomId, playerId: departing.playerId });
    await voting;

    const vote = (player, votedPlayerId) => {
      const confirmed = onceEvent(player.socket, "vote_confirmed");
      player.socket.emit("submit_vote", { roomId: host.roomId, playerId: player.playerId, votedPlayerId });
      return confirmed;
    };
    await Promise.all([
      vote(firstVoter, departing.playerId),
      vote(secondVoter, departing.playerId),
      vote(skipVoter, "skip"),
      vote(departing, firstVoter.playerId),
    ]);
    const earlyVerdicts = [];
    const recordVerdict = (data) => earlyVerdicts.push(data);
    firstVoter.socket.on("voting_results", recordVerdict);
    let unaffectedVoteInvalidated = false;
    skipVoter.socket.on("vote_invalidated", () => { unaffectedVoteInvalidated = true; });
    const reopenedVotes = [firstVoter, secondVoter].map(({ socket }) => onceEvent(socket, "vote_invalidated"));
    const revisedProgress = onceEvent(firstVoter.socket, "vote_update", (data) => data.totalAlive === remaining.length);
    const revisedRoster = onceEvent(firstVoter.socket, "voting_players_updated");

    const departureEvents = remaining.map(({ socket }) => onceEvent(
      socket,
      "player_left",
      (data) => data.playerId === departing.playerId && data.reason === "exit",
    ));
    const redistributions = redistributionRecipients.map(({ socket }) => onceEvent(
      socket,
      "task_redistributed",
      (data) => data.count > 0,
    ));
    const acknowledgement = onceEvent(departing.socket, "left_game", (data) => data.permanent === true);

    departing.socket.emit("exit_game", {
      roomId: host.roomId,
      playerId: departing.playerId,
    });

    const [departures, progress, roster] = await Promise.all([
      Promise.all(departureEvents),
      revisedProgress,
      revisedRoster,
      Promise.all(redistributions),
      acknowledgement,
      Promise.all(reopenedVotes),
    ]);
    if (!departures.every((data) => (
      data.players.length === PLAYERS.length - 1 &&
      !data.players.some((player) => player.id === departing.playerId)
    ))) {
      throw new Error("Remaining players did not receive the permanent roster update");
    }
    assert.equal(progress.votedCount, 1, "Only the surviving skip vote remains counted");
    assert(!roster.players.some((player) => player.id === departing.playerId));

    const reconnectFailure = onceEvent(
      departing.socket,
      "reconnect_failed",
      (data) => data.reason === "Session expired",
    );
    departing.socket.emit("attempt_reconnect", {
      roomId: host.roomId,
      playerId: departing.playerId,
    });
    await reconnectFailure;

    const message = "Crew channel remains live after a departure";
    const clientMessageId = "exit-game-chat-check";
    const sender = remaining[0];
    const deliveries = remaining.map(({ socket }) => onceEvent(
      socket,
      "chat_message",
      (data) => data.clientMessageId === clientMessageId,
    ));
    const delivered = onceEvent(sender.socket, "chat_delivered", (data) => (
      data.clientMessageId === clientMessageId && data.recipientCount === remaining.length
    ));
    sender.socket.emit("chat_message", {
      roomId: host.roomId,
      playerId: sender.playerId,
      message,
      clientMessageId,
    });
    await Promise.all([Promise.all(deliveries), delivered]);
    console.log("PASS - permanent exit updates the crew, redistributes tasks, blocks reconnects, and preserves live chat");

    await delay(1200);
    assert.deepEqual(earlyVerdicts, [], "The old unanimous timer cannot close the reopened vote");
    firstVoter.socket.off("voting_results", recordVerdict);
    assert.equal(unaffectedVoteInvalidated, false, "The valid skip vote stays locked");

    const verdict = onceEvent(firstVoter.socket, "voting_results");
    await Promise.all([vote(firstVoter, "skip"), vote(secondVoter, "skip")]);
    const result = await verdict;
    assert.equal(result.ejected, null);
    assert.equal(result.skipped, true);
    assert.deepEqual(result.votes, { skip: 3 }, "The departed player's ballot and candidacy are excluded");
    console.log("PASS - leaving mid-vote reopens only affected ballots and cancels premature tallying");
    await onceEvent(firstVoter.socket, "phase_changed", (data) => data.phase === "gameplay");

    const otherLobby = await connectPlayer(url, "Other Lobby Host");
    const parasite = remaining.find((player) => roles.some(
      ({ playerId, role }) => playerId === player.playerId && role.role === "parasite",
    ));
    const traveler = redistributionRecipients[0];
    const targetRoom = "Reactor";
    const exit = P.actionPoint(P.layout("Lab", "station_core"), "exit", targetRoom);
    await walk(traveler.socket, host.roomId, traveler.playerId, "Lab", exit);

    const receivedEvents = [];
    traveler.socket.onAny((name) => receivedEvents.push(name));
    const moveStarted = onceEvent(traveler.socket, "move_started", (data) => data.to === targetRoom);
    traveler.socket.emit("move_to_room", { roomId: host.roomId, playerId: traveler.playerId, targetRoom });
    await moveStarted;

    const gameOver = onceEvent(traveler.socket, "game_over");
    parasite.socket.emit("exit_game", { roomId: host.roomId, playerId: parasite.playerId });
    assert.equal((await gameOver).winner, "humans");
    await delay(2200);

    if (startupError) throw new Error(`Server reported an error: ${startupError.trim()}`);
    assert(!receivedEvents.includes("room_moved"), "Ending the round cancels the transfer before arrival");
    const afterGameOver = receivedEvents.slice(receivedEvents.indexOf("game_over") + 1);
    assert(!afterGameOver.some((name) => name === "move_progress_update" || name === "move_completed"),
      "No transfer events should arrive after game over");

    const settingsUpdated = onceEvent(otherLobby.socket, "room_settings_updated", (data) => data.settings.taskCount === 6);
    otherLobby.socket.emit("update_room_settings", { roomId: otherLobby.roomId, settings: { taskCount: 6 } });
    await settingsUpdated;
    console.log("PASS - game over cancels a pending transfer and another lobby on the same worker stays active");
  } catch (error) {
    console.error("EXIT GAME TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    await cleanup();
  }
})();
