const { io } = require("socket.io-client");
const spatial=require('./scripts/spatial-test-helpers');
const URL = process.env.TEST_SERVER_URL || "http://localhost:3000";

setTimeout(() => { console.error("HARD TIMEOUT - killing test"); process.exit(2); }, 60000);

(async () => {
  const host = io(URL, { transports: ["websocket"] });
  let roomId, hostId;
  const players = [{ socket: host, name: "Host" }];
  const ids = {};

  await new Promise((resolve) => {
    host.on("connect", () => host.emit("create_room", { playerName: "Host" }));
    host.on("room_created", (d) => { roomId = d.roomId; hostId = d.playerId; ids.Host = d.playerId; resolve(); });
  });

  for (let i = 1; i < 4; i++) {
    const s = io(URL, { transports: ["websocket"] });
    const name = "P" + i;
    await new Promise((resolve) => {
      s.on("connect", () => s.emit("join_room", { playerName: name, roomId }));
      s.on("room_joined", (d) => { ids[name] = d.playerId; resolve(); });
    });
    players.push({ socket: s, name });
  }

  players.forEach((p) => p.socket.on("error", (e) => console.log("ERR[" + p.name + "]:", e)));

  let parasiteSocket, parasiteName;
  players.forEach((p) => {
    p.socket.on("role_assigned", (d) => {
      console.log("role_assigned for", p.name, "->", d.role);
      if (d.role === "parasite") { parasiteSocket = p.socket; parasiteName = p.name; }
    });
  });

  await new Promise((resolve) => {
    host.once("room_settings_updated", resolve);
    host.emit("update_room_settings", { roomId, settings: { meetingDuration: 2000, votingDuration: 2000, killCooldown: 10000 } });
  });

  await new Promise((resolve) => {
    const handler = (d) => { if (d.phase === "gameplay") { host.off("phase_changed", handler); resolve(); } };
    host.on("phase_changed", handler);
    host.emit("start_game", { roomId });
  });

  await new Promise((r) => setTimeout(r, 500));
  console.log("Parasite is:", parasiteName);
  console.log("ids map:", ids);

  console.log("Emitting trigger_sabotage...");
  await spatial.walk(parasiteSocket,roomId,ids[parasiteName],'Lab',spatial.P.actionPoint(spatial.P.layout('Lab'),'sabotage'));
  await new Promise((resolve) => {
    host.once("sabotage_triggered", (d) => { console.log("Sabotage triggered:", d.type || d); resolve(); });
    parasiteSocket.emit("trigger_sabotage", { roomId, playerId: ids[parasiteName], sabotageType: "lights" });
  });

  await new Promise((r) => setTimeout(r, 500));

  await spatial.walk(host,roomId,hostId,'Lab',spatial.P.actionPoint(spatial.P.layout('Lab'),'meeting'));
  await new Promise((resolve) => {
    host.once("meeting_started", (d) => { console.log("Meeting started:", d.reason); resolve(); });
    host.emit("call_emergency", { roomId, playerId: hostId });
  });

  await new Promise((resolve) => {
    host.once("voting_started", () => {
      players.forEach((p) => p.socket.emit("submit_vote", { roomId, playerId: ids[p.name], votedPlayerId: "skip" }));
      resolve();
    });
  });

  const results = await new Promise((resolve) => {
    host.once("voting_results", resolve);
  });
  console.log("Voting results:", results);
  if (!results.skipped) throw new Error("Expected first round skip vote");

  await new Promise((resolve) => {
    const handler = (d) => { if (d.phase === "gameplay") { host.off("phase_changed", handler); resolve(); } };
    host.on("phase_changed", handler);
  });

  // Second meeting: eject the parasite to complete a real round end.
  const human = players.find((p) => p.name !== parasiteName);
  const humanId = ids[human.name];
  await spatial.walk(human.socket, roomId, humanId, 'Lab', spatial.P.actionPoint(spatial.P.layout('Lab'), 'meeting'));
  await new Promise((resolve) => {
    host.once("meeting_started", resolve);
    human.socket.emit("call_emergency", { roomId, playerId: humanId });
  });

  const gameOverPromise = new Promise((resolve) => host.once("game_over", resolve));
  await new Promise((resolve) => {
    host.once("voting_started", (d) => {
      players.forEach((p) => {
        const target = p.name === parasiteName ? "skip" : ids[parasiteName];
        p.socket.emit("submit_vote", { roomId, playerId: ids[p.name], votedPlayerId: target, ballotId: d.ballotId });
      });
      resolve();
    });
  });

  const finalResults = await new Promise((resolve) => host.once("voting_results", resolve));
  if (finalResults.ejected !== ids[parasiteName]) {
    throw new Error(`Expected parasite ${parasiteName} to be ejected, got ${finalResults.ejected}`);
  }
  const gameOver = await gameOverPromise;
  if (gameOver.winner !== "humans") throw new Error(`Expected humans victory, got ${gameOver.winner}`);
  if (!Array.isArray(gameOver.timeline) || gameOver.timeline.length === 0) {
    throw new Error("Expected non-empty gameOver timeline");
  }
  console.log("PASS - completed full round to game_over:", gameOver.winner, gameOver.reason);
  players.forEach((p) => p.socket.disconnect());
  setTimeout(() => process.exit(0), 200);
})().catch((e) => { console.error("TEST FAILED:", e); process.exit(1); });
