const { io } = require("socket.io-client");
const spatial=require('./scripts/spatial-test-helpers');

const URL = process.env.TEST_SERVER_URL || "http://localhost:3000";
const players = [];
let roomId = null;
let failures = 0;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function check(label, condition, extra) {
  console.log(`${condition ? "  PASS" : "  FAIL"} - ${label}${extra ? ` ${JSON.stringify(extra)}` : ""}`);
  if (!condition) failures++;
}

function waitEvent(socket, event, timeoutMs = 15000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ timeout: true }), timeoutMs);
    socket.once(event, (data) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

function connectPlayer(name, host = false) {
  return new Promise((resolve, reject) => {
    const socket = io(URL, { transports: ["websocket"], reconnection: false });
    const timeout = setTimeout(() => reject(new Error(`Connection timed out for ${name}`)), 5000);
    socket.once("connect_error", reject);
    socket.once("connect", () => {
      if (host) {
        socket.emit("create_room", {
          playerName: name,
          settings: {
            mapId: "outpost_ring",
            enableRoleVariants: false,
            meetingDuration: 10000,
            votingDuration: 6000,
            killCooldown: 10000,
          },
        });
      } else {
        socket.emit("join_room", { roomId, playerName: name });
      }
    });
    const joined = (data) => {
      clearTimeout(timeout);
      resolve({ name, socket, playerId: data.playerId, role: null, alive: true });
    };
    socket.once("room_created", (data) => { roomId = data.roomId; joined(data); });
    socket.once("room_joined", joined);
  });
}

async function run() {
  try {
    console.log("=== Phase Five evidence privacy and truth timeline ===");
    players.push(await connectPlayer("EvidenceHost", true));
    for (const name of ["Nova", "Sage", "Vale", "Wren"]) {
      players.push(await connectPlayer(name));
    }

    const rolePromises = players.map((player) => waitEvent(player.socket, "role_assigned", 10000));
    const gameplayPromise = waitEvent(players[0].socket, "phase_changed", 15000);
    players[0].socket.emit("start_game", { roomId });
    const roles = await Promise.all(rolePromises);
    roles.forEach((role, index) => { players[index].role = role.role; });
    let phase = await gameplayPromise;
    while (phase.phase !== "gameplay") phase = await waitEvent(players[0].socket, "phase_changed", 15000);

    const parasite = players.find((player) => player.role === "parasite");
    const humans = players.filter((player) => player.role === "human");
    check("one parasite and four humans assigned", !!parasite && humans.length === 4);

    const observer = humans[0];
    const victim = humans[1];
    const witness = humans[2];
    const scene=spatial.P.layout('Lab','outpost_ring'),positions=spatial.P.spawnPositions(scene,players.map(p=>p.playerId));
    await spatial.walk(observer.socket,roomId,observer.playerId,'Lab',spatial.P.actionPoint(scene,'exit','Reactor'));
    const movedPromise = waitEvent(observer.socket, "room_moved", 5000);
    observer.socket.emit("move_to_room", { roomId, playerId: observer.playerId, targetRoom: "Reactor" });
    const moved = await movedPromise;
    check("observer moved away from the kill room", moved.currentRoom === "Reactor", moved);

    const observerClues = [];
    const witnessBodyUpdates = [];
    observer.socket.on("clue_event", (clue) => observerClues.push(clue));
    witness.socket.on("bodies_update", (payload) => witnessBodyUpdates.push(payload));
    await spatial.walk(parasite.socket,roomId,parasite.playerId,'Lab',spatial.P.approach(scene,positions[parasite.playerId],positions[victim.playerId],44));
    const discoveryPromise = waitEvent(witness.socket, "body_discovered_in_room", 5000);
    const hiddenBodyPromise = waitEvent(observer.socket, "bodies_update", 5000);
    const killPromise = waitEvent(parasite.socket, "kill_confirmed", 5000);
    parasite.socket.emit("kill_player", {
      roomId,
      playerId: parasite.playerId,
      targetPlayerId: victim.playerId,
    });
    const [bodyPayload, kill, discovery] = await Promise.all([hiddenBodyPromise, killPromise, discoveryPromise]);
    victim.alive = false;
    check("kill completed for the test setup", kill.targetId === victim.playerId, kill);
    const exposedBodies = [...(bodyPayload.bodies || []), ...(bodyPayload.visibleBodies || [])];
    check("remote observer receives no hidden body data", !exposedBodies.some((body) => body.playerId === victim.playerId), exposedBodies);
    check("witness in the kill room receives an evidence countdown", discovery.bodyId && discovery.secondsUntilDecay > 0, discovery);
    await delay(100);
    const witnessBody = witnessBodyUpdates
      .flatMap((payload) => payload.visibleBodies || [])
      .find((body) => body.playerId === victim.playerId);
    const safeBodyFields = new Set(["bodyId", "playerId", "playerName", "room", "position", "reported", "evidenceExpiresAt"]);
    check(
      "visible evidence omits hidden killer metadata",
      !!witnessBody && Object.keys(witnessBody).every((field) => safeBodyFields.has(field)) && Number.isFinite(witnessBody.evidenceExpiresAt),
      witnessBody,
    );
    const decayWaitMs = Math.max(7000, (Number(discovery.secondsUntilDecay) || 0) * 1000 + 3000);
    const decayPromise = waitEvent(witness.socket, "evidence_decayed", decayWaitMs);
    await delay(300);
    check("secret kill is not published as a clue", !observerClues.some((clue) => /killed|victim|EvidenceHost|Nova|Sage|Vale|Wren/i.test(clue.text || "")), observerClues);

    await spatial.walk(parasite.socket,roomId,parasite.playerId,'Lab',spatial.P.actionPoint(scene,'vent'));
    const firstVent = waitEvent(parasite.socket, "vent_completed", 5000);
    parasite.socket.emit("vent_move", { roomId, playerId: parasite.playerId, targetRoom: "Storage" });
    check("first vent reaches Storage", (await firstVent).room === "Storage");
    await delay(3100);
    const disturbancePromise = waitEvent(witness.socket, "vent_disturbance", 5000);
    const returnVent = waitEvent(parasite.socket, "vent_completed", 5000);
    parasite.socket.emit("vent_move", { roomId, playerId: parasite.playerId, targetRoom: "Lab" });
    const [disturbance, returned] = await Promise.all([disturbancePromise, returnVent]);
    check("nearby witness receives vent disturbance", disturbance.room === "Lab" && returned.room === "Lab", disturbance);
    check("vent clue reveals no parasite identity or route", !disturbance.playerId && !disturbance.playerName && !disturbance.fromRoom, disturbance);
    const decayed = await decayPromise;
    check("discovered evidence emits automatic decay removal", decayed.bodyId === discovery.bodyId && decayed.room === "Lab", decayed);
    await delay(200);
    const latestWitnessBodies = witnessBodyUpdates.at(-1)?.visibleBodies || [];
    check("decayed evidence is absent from authoritative body updates", !latestWitnessBodies.some((body) => body.bodyId === discovery.bodyId), latestWitnessBodies);

    await spatial.walk(observer.socket,roomId,observer.playerId,'Reactor',spatial.P.actionPoint(spatial.P.layout('Reactor','outpost_ring'),'meeting'));
    const votingPromise = waitEvent(observer.socket, "voting_started", 20000);
    const gameOverPromise = waitEvent(observer.socket, "game_over", 30000);
    observer.socket.emit("call_emergency", { roomId, playerId: observer.playerId });
    const voting = await votingPromise;
    check("meeting advances to voting", !voting.timeout);
    players.filter((player) => player.alive).forEach((player) => {
      const targetId = player === parasite ? observer.playerId : parasite.playerId;
      player.socket.emit("submit_vote", { roomId, playerId: player.playerId, votedPlayerId: targetId });
    });
    const gameOver = await gameOverPromise;
    const timeline = Array.isArray(gameOver.timeline) ? gameOver.timeline : [];
    check("humans win after ejecting the parasite", gameOver.winner === "humans", gameOver);
    check("truth timeline reveals the exact kill after game over", timeline.some((event) => event.type === "kill" && event.text.includes(parasite.name) && event.text.includes(victim.name)), timeline);
    check("truth timeline reveals the exact vent route after game over", timeline.some((event) => event.type === "vent" && event.text.includes("Lab") && event.text.includes("Storage")), timeline);
    const killIndex = timeline.findIndex((event) => event.type === "kill");
    const discoveryIndex = timeline.findIndex((event) => event.type === "evidence" && event.text.includes("discovered"));
    check("truth timeline preserves kill before discovery order", killIndex >= 0 && discoveryIndex > killIndex, { killIndex, discoveryIndex });

    console.log(failures === 0 ? "ALL EVIDENCE TESTS PASSED" : `${failures} EVIDENCE TESTS FAILED`);
  } catch (error) {
    failures++;
    console.error("TEST ERROR:", error);
  } finally {
    players.forEach((player) => player.socket.disconnect());
    setTimeout(() => process.exit(failures === 0 ? 0 : 1), 200);
  }
}

run();
