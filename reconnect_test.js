const assert = require("assert");
const { io } = require("socket.io-client");
const spatial=require('./scripts/spatial-test-helpers');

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
    const players = [{ socket: host, id: hostId }];
    host.on('role_assigned', data => Object.assign(players[0], data));

    for (let i = 1; i < 4; i++) {
      const player = io(URL, { transports: ["websocket"] });
      sockets.push(player);
      const joined = waitFor(player, "room_joined");
      player.once("connect", () => player.emit("join_room", { roomId, playerName: `P${i}` }));
      const data = await joined;
      const record = { socket: player, id: data.playerId };
      player.on('role_assigned', role => Object.assign(record, role));
      players.push(record);
    }

    const reveal = waitFor(host, "phase_changed", data => data.phase === 'role_reveal');
    host.emit("start_game", { roomId });
    await reveal;
    host.disconnect();
    const roleReconnect = await reconnect(roomId, hostId);
    assert.equal(roleReconnect.data.phase, 'role_reveal');
    assert.ok(roleReconnect.data.revealRemainingMs > 0);
    assert.equal(roleReconnect.data.settings.meetingDuration, 10000);
    Object.assign(players[0], { socket: roleReconnect.socket, role: roleReconnect.data.role, variant: roleReconnect.data.variant });
    await waitFor(roleReconnect.socket, 'phase_changed', data => data.phase === 'gameplay', 12000);
    console.log('PASS - reconnect restores private role reveal, timing, and room settings');
    let activeHost = roleReconnect.socket;
    const parasite = players.find(player => player.role === 'parasite');
    const victim = players.find(player => player.role === 'human' && player.id !== hostId);
    const scene=spatial.P.layout('Lab'),positions=spatial.P.spawnPositions(scene,players.map(p=>p.id));
    await spatial.walk(parasite.socket,roomId,parasite.id,'Lab',spatial.P.approach(scene,positions[parasite.id],positions[victim.id],44));
    const killed = waitFor(parasite.socket, 'kill_confirmed');
    parasite.socket.emit('kill_player', { roomId, playerId: parasite.id, targetPlayerId: victim.id });
    await killed;
    parasite.socket.disconnect();
    const cooldownReconnect = await reconnect(roomId, parasite.id);
    assert(cooldownReconnect.data.players.every(p=>!('role' in p)&&!('variant' in p)&&!('interiorWalk' in p)&&!('currentRoom' in p)), 'Reconnect roster must not expose other roles or private positions');
    assert.ok(cooldownReconnect.data.killCooldownRemaining > 0);
    assert.ok(cooldownReconnect.data.killCooldownRemaining <= cooldownReconnect.data.killCooldownMax);
    assert.equal(cooldownReconnect.data.killCooldownMax, parasite.variant === 'alpha' ? 23 : 45);
    parasite.socket = cooldownReconnect.socket;
    if (parasite.id === hostId) activeHost = parasite.socket;
    console.log('PASS - reconnect preserves server-authoritative kill cooldown in seconds');

    await spatial.walk(activeHost,roomId,hostId,'Lab',spatial.P.actionPoint(scene,'meeting'));
    const meetingStarted = waitFor(activeHost, "meeting_started");
    activeHost.emit("call_emergency", { roomId, playerId: hostId });
    await meetingStarted;
    activeHost.disconnect();

    const crew = players.find(player => player.id !== hostId && player.id !== victim.id);
    const crewEcho = waitFor(crew.socket, "chat_message");
    const ghostEcho = waitFor(victim.socket, "dead_chat_message");
    crew.socket.emit("chat_message", { roomId, playerId: crew.id, message: "I saw movement in the lab." });
    victim.socket.emit("dead_chat_message", { roomId, playerId: victim.id, message: "The ghost channel is active." });
    const [crewMessage, ghostMessage] = await Promise.all([crewEcho, ghostEcho]);
    victim.socket.disconnect();
    const [meetingReconnect, ghostReconnect] = await Promise.all([
      reconnect(roomId, hostId),
      reconnect(roomId, victim.id),
    ]);
    assert.equal(meetingReconnect.data.phase, "meeting");
    assert.equal(meetingReconnect.data.meeting?.callerName, "Host");
    assert.ok(meetingReconnect.data.meeting?.remainingMs > 0);
    assert.deepStrictEqual(meetingReconnect.data.meeting?.messages, [crewMessage]);
    assert.equal(ghostReconnect.data.phase, "meeting");
    assert.deepStrictEqual(ghostReconnect.data.meeting?.messages, [ghostMessage]);
    assert(!JSON.stringify(meetingReconnect.data).includes(ghostMessage.message));
    assert(!JSON.stringify(ghostReconnect.data).includes(crewMessage.message));
    console.log("PASS - reconnect restores meeting context and only the recipient's chat channel");

    await waitFor(meetingReconnect.socket, "voting_started", () => true, 12000);
    meetingReconnect.socket.disconnect();
    const votingReconnect = await reconnect(roomId, hostId);
    const voting = votingReconnect.data.voting;
    assert.equal(votingReconnect.data.phase, "voting");
    assert.equal(votingReconnect.data.meeting, null);
    assert.equal(voting?.players?.length, 3);
    assert.equal(voting?.totalAlive, 3);
    assert.equal(voting?.votedCount, 0);
    assert.equal(voting?.hasVoted, false);
    assert.ok(voting?.remainingMs > 0);
    console.log("PASS - reconnect restores vote roster, progress, and timer");
    players[0].socket = votingReconnect.socket;
    const result = waitFor(votingReconnect.socket, 'voting_results');
    for (const player of players.filter(player => player.id !== victim.id)) {
      player.socket.emit('submit_vote', { roomId, playerId: player.id, votedPlayerId: 'skip' });
    }
    await result;
    votingReconnect.socket.disconnect();
    const resultsReconnect = await reconnect(roomId, hostId);
    assert.equal(resultsReconnect.data.phase, 'results');
    assert.equal(resultsReconnect.data.results.skipped, true);
    assert.ok(resultsReconnect.data.results.duration > 0);
    console.log('PASS - reconnect restores the voting outcome and remaining return countdown');

    const beforeTransfer = resultsReconnect.socket;
    await waitFor(beforeTransfer, 'phase_changed', data => data.phase === 'gameplay', 12000);
    await spatial.walk(beforeTransfer, roomId, hostId, 'Lab', spatial.P.actionPoint(scene, 'exit', 'Reactor'));
    const startTransfer = (socket, targetRoom) => {
      const started = waitFor(socket, 'move_started', data => data.to === targetRoom);
      socket.emit('move_to_room', { roomId, playerId: hostId, targetRoom });
      return started;
    };

    const transfer = await startTransfer(beforeTransfer, 'Reactor');
    beforeTransfer.disconnect();
    await spatial.pause(400);
    const inTransit = await reconnect(roomId, hostId);
    assert.equal(inTransit.data.currentRoom, 'Lab');
    assert.equal(inTransit.data.movement?.to, 'Reactor');
    assert.equal(inTransit.data.movement.duration, transfer.duration);
    assert.ok(inTransit.data.movement.remainingMs > 0 && inTransit.data.movement.remainingMs < transfer.duration);

    const [moved, completed] = await Promise.all([
      waitFor(inTransit.socket, 'room_moved', data => data.currentRoom === 'Reactor', 4000),
      waitFor(inTransit.socket, 'move_completed', data => data.room === 'Reactor', 4000),
      waitFor(inTransit.socket, 'bodies_update', data => data.playerRoom === 'Reactor', 4000),
    ]);
    assert.equal(moved.playerId, hostId);
    assert.deepEqual(moved.interior.to, spatial.P.exitLanding(spatial.P.layout('Reactor'), 'Lab'));
    assert.equal(completed.room, 'Reactor');
    console.log('PASS - reconnect during a corridor transfer keeps its remaining time and receives the arrival on the new socket');

    await spatial.pause(2100);
    const returning = await startTransfer(inTransit.socket, 'Lab');
    inTransit.socket.disconnect();
    await spatial.pause(returning.duration + 150);
    const afterTransfer = await reconnect(roomId, hostId);
    assert.equal(afterTransfer.data.currentRoom, 'Lab');
    assert.equal(afterTransfer.data.movement, null);
    console.log('PASS - reconnect after an offline transfer restores the destination directly');
  } catch (error) {
    console.error("RECONNECT TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    sockets.forEach((socket) => socket.disconnect());
    setTimeout(() => process.exit(process.exitCode || 0), 200);
  }
})();
