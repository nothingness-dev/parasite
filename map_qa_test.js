const { io } = require("socket.io-client");
const URL = "http://localhost:3000";
let failures = 0;
let roomId = null;
const sockets = [];

function check(label, cond, extra) {
  console.log((cond ? "  PASS" : "  FAIL") + " - " + label + (extra ? " " + JSON.stringify(extra) : ""));
  if (!cond) failures++;
}
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

function connect(name, isHost, settings) {
  return new Promise((resolve, reject) => {
    const s = io(URL, { transports: ["websocket"] });
    s.on("connect", () => {
      if (isHost) s.emit("create_room", { playerName: name, settings });
    });
    s.on("room_created", (d) => { roomId = d.roomId; resolve({ s, playerId: d.playerId }); });
    s.on("room_joined", (d) => resolve({ s, playerId: d.playerId }));
    s.on("error", (e) => reject(new Error(e.message)));
    s.on("connect_error", reject);
    if (!isHost) {
      s.on("connect", () => {
        const t = setInterval(() => {
          if (roomId) { clearInterval(t); s.emit("join_room", { roomId, playerName: name }); }
        }, 200);
      });
    }
  });
}

async function fullGame(mapId) {
  roomId = null;
  sockets.length = 0;
  const hostP = await connect("Host", true, { mapId });
  sockets.push(hostP);
  for (let i = 1; i < 4; i++) sockets.push(await connect("P" + i, false, { mapId }));
  await delay(400);
  const roles = []; // {playerId, role} matched via role_assigned->playerId unknown, so use per-socket wait
  let n = 0;
  sockets.forEach((p) => p.s.on("role_assigned", (d) => { p.role = d.role; n++; }));
  sockets[0].s.emit("start_game", { roomId });
  const t0 = Date.now();
  while (n < sockets.length && Date.now() - t0 < 8000) await delay(200);
  await new Promise((resolve) => {
    const to = setTimeout(resolve, 20000);
    sockets[0].s.on("phase_changed", (d) => { if (d.phase === "gameplay") { clearTimeout(to); resolve(); } });
  });
  return sockets;
}

function emitOnce(s, evt, payload, successEvent) {
  return new Promise((resolve) => {
    const to = setTimeout(() => resolve({ timeout: true }), 10000);
    s.once(successEvent, (d) => { clearTimeout(to); resolve(d); });
    s.once("error", (e) => { clearTimeout(to); resolve({ err: e.message }); });
    s.emit(evt, payload);
  });
}

(async () => {
  try {
    console.log("=== QA: map interactions ===");

    let players = await fullGame("outpost_ring");
    const parasite = players.find((p) => p.role === "parasite");
    check("outpost_ring: found parasite", !!parasite);
    const vent = await emitOnce(parasite.s, "vent_move", { roomId, playerId: parasite.playerId, targetRoom: "Storage" }, "vent_completed");
    check("outpost_ring: vent Lab->Storage allowed", !!vent && !vent.err && !vent.timeout && vent.room === "Storage", vent);

    players.forEach((p) => p.s.disconnect());
    await delay(300);

    players = await fullGame("station_core");
    const parasite2 = players.find((p) => p.role === "parasite");
    check("station_core: found parasite", !!parasite2);
    const vent2 = await emitOnce(parasite2.s, "vent_move", { roomId, playerId: parasite2.playerId, targetRoom: "Storage" }, "vent_completed");
    check("station_core: vent attempt blocked (no vents)", !!vent2 && vent2.err && vent2.err.toLowerCase().indexOf("vent") !== -1, vent2);

    players.forEach((p) => p.s.disconnect());
    await delay(300);

    players = await fullGame("outpost_ring");
    const hostP = players[0];
    const targetP = players.find((p) => p.role === "parasite") || players[1];
    const roomIdBak = roomId;
    hostP.s.disconnect();
    await delay(1500);
    const reconnected = io(URL, { transports: ["websocket"] });
    const rc = await new Promise((resolve) => {
      reconnected.on("connect", () => reconnected.emit("attempt_reconnect", { roomId: roomIdBak, playerId: hostP.playerId }));
      reconnected.on("reconnect_success", (d) => resolve({ ok: true, d }));
      reconnected.on("reconnect_failed", (d) => resolve({ ok: false, d }));
    });
    check("outpost_ring: reconnect succeeds", !!rc.ok, rc);
    check("outpost_ring: reconnect payload has outpost_ring map", rc.ok && rc.d && rc.d.map && rc.d.map.id === "outpost_ring", rc.d && rc.d.map);
    reconnected.disconnect();

    console.log(failures === 0 ? "ALL MAP QA TESTS PASSED" : failures + " FAILURES");
    players.forEach((p) => p.s.disconnect());
    setTimeout(() => process.exit(failures === 0 ? 0 : 1), 300);
  } catch (e) {
    console.error("TEST ERROR:", e);
    sockets.forEach((s) => s.disconnect());
    process.exit(1);
  }
})();
