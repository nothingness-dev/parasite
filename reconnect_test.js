const assert = require("assert");
const { io } = require("socket.io-client");

const URL = process.env.TEST_SERVER_URL || "http://localhost:3000";
const sockets = [];

function waitFor(socket, event, predicate = () => true, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${event}`)), timeoutMs);
    const handler = (data) => {
      if (!predicate(data)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(data);
    };
    socket.on(event, handler);
  });
}

function reconnect(roomId, playerId) {
  const socket = io(URL, { transports: ["websocket"] });
  sockets.push(socket);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Reconnect timed out")), 10000);
    socket.once("connect", () => socket.emit("attempt_reconnect", { roomId, playerId }));
    socket.once("reconnect_success", (data) => { clearTimeout(timer); resolve({ socket, data }); });
    socket.once("reconnect_failed", (data) => { clearTimeout(timer); reject(new Error(data.reason || "Reconnect failed")); });
  });
}

(async () => {
  try {
    const host = io(URL, { transports: ["websocket"] });
    sockets.push(host);
    const roomCreated = waitFor(host, "room_created");
    host.once("connect", () => host.emit("create_room", {
      playerName: "Host",
      settings: { meetingDuration: 10000, votingDuration: 5000 },
    }));
    const created = await roomCreated;
    const roomId = created.roomId;
    const hostId = created.playerId;

    for (let i = 1; i < 4; i++) {
      const player = io(URL, { transports: ["websocket"] });
      sockets.push(player);
      const joined = waitFor(player, "room_joined");
      player.once("connect", () => player.emit("join_room", { roomId, playerName: `P${i}` }));
      await joined;
    }

    const gameplay = waitFor(host, "phase_changed", (data) => data.phase === "gameplay", 12000);
    host.emit("start_game", { roomId });
    await gameplay;

    const meetingStarted = waitFor(host, "meeting_started");
    host.emit("call_emergency", { roomId, playerId: hostId });
    await meetingStarted;
    host.disconnect();

    const meetingReconnect = await reconnect(roomId, hostId);
    assert.equal(meetingReconnect.data.phase, "meeting");
    assert.equal(meetingReconnect.data.meeting?.callerName, "Host");
    assert.ok(meetingReconnect.data.meeting?.remainingMs > 0);
    console.log("PASS - reconnect restores meeting context");

    await waitFor(meetingReconnect.socket, "voting_started", () => true, 12000);
    meetingReconnect.socket.disconnect();
    const votingReconnect = await reconnect(roomId, hostId);
    const voting = votingReconnect.data.voting;
    assert.equal(votingReconnect.data.phase, "voting");
    assert.equal(voting?.players?.length, 4);
    assert.equal(voting?.totalAlive, 4);
    assert.equal(voting?.votedCount, 0);
    assert.equal(voting?.hasVoted, false);
    assert.ok(voting?.remainingMs > 0);
    console.log("PASS - reconnect restores vote roster, progress, and timer");
  } catch (error) {
    console.error("RECONNECT TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    sockets.forEach((socket) => socket.disconnect());
    setTimeout(() => process.exit(process.exitCode || 0), 200);
  }
})();
