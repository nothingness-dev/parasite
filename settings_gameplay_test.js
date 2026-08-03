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

function connect(name, isHost) {
  return new Promise((resolve, reject) => {
    const s = io(URL, { transports: ["websocket"] });
    s.on("connect", () => {
      if (isHost) s.emit("create_room", {
        playerName: name,
        settings: { parasiteCount: 1, taskCount: 4, enableRoleVariants: false, mapId: "outpost_ring" },
      });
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

(async () => {
  try {
    console.log("=== Gameplay settings propagation test (v2) ===");
    const hostP = await connect("Host", true);
    sockets.push(hostP.s);
    for (let i = 1; i < 4; i++) sockets.push((await connect("P" + i, false)).s);
    await delay(500);

    const roles = {}; // playerId -> role
    const tasks = {}; // playerId -> tasks
    const variants = {};
    let n = 0;
    sockets.forEach((s, idx) => s.on("role_assigned", (d) => {
      roles[idx] = d.role;
      tasks[idx] = d.tasks;
      variants[idx] = d.variant;
      n++;
    }));
    hostP.s.emit("start_game", { roomId });
    const startT = Date.now();
    while (n < 4 && Date.now() - startT < 8000) await delay(200);
    check("all 4 players got role_assigned", n === 4, { n });
    check("exactly 1 parasite (parasiteCount=1)", Object.values(roles).filter((r) => r === "parasite").length === 1, roles);
    check("no role variants (enableRoleVariants=false)", Object.values(variants).every((v) => v === null || v === undefined), variants);
    const humanTaskCounts = Object.keys(tasks).filter((k) => roles[k] === "human").map((k) => tasks[k].length);
    const parasiteTaskCounts = Object.keys(tasks).filter((k) => roles[k] === "parasite").map((k) => tasks[k].length);
    check("humans get 4 tasks (taskCount=4)", humanTaskCounts.length === 3 && humanTaskCounts.every((c) => c === 4), { humanTaskCounts, parasiteTaskCounts });

    const gameplay = await new Promise((resolve) => {
      const to = setTimeout(() => resolve(null), 20000);
      sockets[0].on("phase_changed", (d) => {
        if (d.phase === "gameplay") { clearTimeout(to); resolve(d); }
      });
    });
    check("phase reached gameplay", !!gameplay, gameplay && { phase: gameplay.phase });
    check("gameplay map is outpost_ring", gameplay && gameplay.map && gameplay.map.id === "outpost_ring", gameplay && gameplay.map);

    const move = (targetRoom) => new Promise((resolve) => {
      const to = setTimeout(() => resolve({ timeout: true }), 10000);
      sockets[0].once("room_moved", (d) => { clearTimeout(to); resolve(d); });
      sockets[0].once("error", (e) => { clearTimeout(to); resolve({ err: e.message }); });
      sockets[0].emit("move_to_room", { roomId, playerId: hostP.playerId, targetRoom });
    });

    const m1 = await move("Reactor");
    check("Lab->Reactor allowed (adjacent on outpost_ring)", !m1.err && !m1.timeout && m1.currentRoom === "Reactor", m1);
    await delay(1200);
    const m2 = await move("Storage");
    check("Lab->Storage blocked (not adjacent on outpost_ring)", m2.err !== undefined && m2.err.indexOf("Invalid room") === -1, m2);

    console.log(failures === 0 ? "ALL GAMEPLAY SETTINGS TESTS PASSED" : failures + " FAILURES");
    sockets.forEach((s) => s.disconnect());
    setTimeout(() => process.exit(failures === 0 ? 0 : 1), 300);
  } catch (e) {
    console.error("TEST ERROR:", e);
    sockets.forEach((s) => s.disconnect());
    process.exit(1);
  }
})();
