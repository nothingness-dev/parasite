const { io } = require("socket.io-client");
const URL = "http://localhost:3000";
let failures = 0;

function check(label, cond, extra) {
  console.log((cond ? "  PASS" : "  FAIL") + " - " + label + (extra ? " " + JSON.stringify(extra) : ""));
  if (!cond) failures++;
}

function createRoomWithSettings(settings) {
  return new Promise((resolve, reject) => {
    const s = io(URL, { transports: ["websocket"] });
    const to = setTimeout(() => reject(new Error("timeout creating room")), 8000);
    s.on("connect", () => s.emit("create_room", { playerName: "QA", settings }));
    s.on("room_created", (d) => { clearTimeout(to); resolve({ s, d }); });
    s.on("error", (e) => { clearTimeout(to); reject(new Error(e.message)); });
    s.on("connect_error", (e) => { clearTimeout(to); reject(e); });
  });
}

(async () => {
  try {
    console.log("=== Test 1: settings sent are honored ===");
    const { s, d } = await createRoomWithSettings({
      parasiteCount: 1,
      taskCount: 4,
      anonymousVoting: false,
      enableRoleVariants: false,
      mapId: "outpost_ring",
    });
    check("parasiteCount honored", d.settings.parasiteCount === 1, d.settings);
    check("taskCount honored", d.settings.taskCount === 4, d.settings.taskCount);
    check("anonymousVoting honored", d.settings.anonymousVoting === false, d.settings.anonymousVoting);
    check("enableRoleVariants honored", d.settings.enableRoleVariants === false, d.settings.enableRoleVariants);
    check("mapId honored", d.settings.mapId === "outpost_ring", d.settings.mapId);
    s.disconnect();

    console.log("=== Test 2: invalid mapId falls back safely ===");
    const { s: s2, d: d2 } = await createRoomWithSettings({ mapId: "does_not_exist" });
    check("invalid mapId dropped, stays station_core", d2.settings.mapId === "station_core", d2.settings.mapId);
    s2.disconnect();

    console.log("=== Test 3: no settings -> server defaults ===");
    const { s: s3, d: d3 } = await createRoomWithSettings(undefined);
    check("defaults applied", d3.settings.mapId === "station_core" && d3.settings.taskCount === 3, d3.settings);
    s3.disconnect();

    console.log("=== Test 4: clamps applied ===");
    const { s: s4, d: d4 } = await createRoomWithSettings({ taskCount: 999, parasiteCount: 99 });
    check("taskCount clamped to 8", d4.settings.taskCount === 8, d4.settings.taskCount);
    check("parasiteCount clamped to 4", d4.settings.parasiteCount === 4, d4.settings.parasiteCount);
    s4.disconnect();

    console.log(failures === 0 ? "ALL SETTINGS TESTS PASSED" : failures + " FAILURES");
    process.exit(failures === 0 ? 0 : 1);
  } catch (e) {
    console.error("TEST ERROR:", e.message);
    process.exit(1);
  }
})();
