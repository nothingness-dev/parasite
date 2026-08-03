const { io } = require("socket.io-client");
const URL = "http://localhost:3000";
let failures = 0;

function check(label, cond, extra) {
  console.log((cond ? "  PASS" : "  FAIL") + " - " + label + (extra ? " " + JSON.stringify(extra) : ""));
  if (!cond) failures++;
}

function create(settings) {
  return new Promise((resolve) => {
    const s = io(URL, { transports: ["websocket"] });
    const to = setTimeout(() => resolve({ timeout: true, s }), 8000);
    s.on("connect", () => s.emit("create_room", { playerName: "Edge", settings }));
    s.on("room_created", (d) => { clearTimeout(to); resolve({ s, d }); });
    s.on("error", (e) => { clearTimeout(to); resolve({ s, err: e.message }); });
    s.on("connect_error", () => { clearTimeout(to); resolve({ timeout: true, s }); });
  });
}

(async () => {
  try {
    console.log("=== Edge: malformed/invalid settings inputs ===");
    let r = await create("garbage string");
    check("settings=string does not crash, defaults applied", r.d && r.d.settings && r.d.settings.mapId === "station_core", r.d && r.d.settings);
    r.s.disconnect();

    r = await create({ taskCount: -5, parasiteCount: "abc", killCooldown: 0, meetingDuration: "x", votingDuration: 500000, anonymousVoting: "yes", mapId: "", enableRoleVariants: 0 });
    const st = r.d && r.d.settings;
    check("negative taskCount clamped", st && st.taskCount === 1, st && st.taskCount);
    check("parasiteCount string coerced/safe", st && (st.parasiteCount === null || st.parasiteCount === 1 || typeof st.parasiteCount === "number"), st && st.parasiteCount);
    check("killCooldown 0 clamped to min 10000", st && st.killCooldown === 10000, st && st.killCooldown);
    check("meetingDuration 'x' falls back to default 30000", st && st.meetingDuration === 30000, st && st.meetingDuration);
    check("votingDuration 500000 clamped to 60000", st && st.votingDuration === 60000, st && st.votingDuration);
    check("anonymousVoting 'yes' truthy-coerced", st && st.anonymousVoting === true, st && st.anonymousVoting);
    check("empty mapId falls back", st && st.mapId === "station_core", st && st.mapId);
    check("enableRoleVariants 0 -> false", st && st.enableRoleVariants === false, st && st.enableRoleVariants);
    r.s.disconnect();

    r = await create(null);
    check("settings=null defaults applied", r.d && r.d.settings && r.d.settings.taskCount === 3, r.d && r.d.settings);
    r.s.disconnect();

    r = await create({});
    check("settings={} defaults applied", r.d && r.d.settings && r.d.settings.parasiteCount === null, r.d && r.d.settings);
    r.s.disconnect();

    console.log(failures === 0 ? "ALL EDGE TESTS PASSED" : failures + " FAILURES");
    process.exit(failures === 0 ? 0 : 1);
  } catch (e) {
    console.error("TEST ERROR:", e.message);
    process.exit(1);
  }
})();
