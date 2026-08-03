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
    s.on("room_created", (d) => { roomId = d.roomId; resolve({ s, playerId: d.playerId, settings: d.settings }); });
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

async function fullGame(settings, namePrefix) {
  roomId = null;
  sockets.length = 0;
  const hostP = await connect(namePrefix + "Host", true, settings);
  sockets.push(hostP);
  for (let i = 1; i < 4; i++) sockets.push(await connect(namePrefix + "P" + i, false, settings));
  await delay(400);
  let n = 0;
  sockets.forEach((p) => p.s.on("role_assigned", (d) => { p.role = d.role; n++; }));
  sockets[0].s.emit("start_game", { roomId });
  const t0 = Date.now();
  while (n < sockets.length && Date.now() - t0 < 8000) await delay(200);
  await new Promise((resolve) => {
    const to = setTimeout(resolve, 20000);
    sockets[0].s.on("phase_changed", (d) => { if (d.phase === "gameplay") { clearTimeout(to); resolve(); } });
  });
  return hostP;
}

function waitEvent(s, evt, timeoutMs) {
  return new Promise((resolve) => {
    const to = setTimeout(() => resolve({ timeout: true }), timeoutMs || 60000);
    s.once(evt, (d) => { clearTimeout(to); resolve(d); });
  });
}

(async () => {
  try {
    console.log("=== E2E: custom room settings in gameplay ===");
    const CUSTOM = {
      meetingDuration: 10000,
      votingDuration: 6000,
      killCooldown: 20000,
      anonymousVoting: true,
      enableRoleVariants: false,
      mapId: "station_core",
    };

    const host = await fullGame(CUSTOM, "A");
    check("room_created.settings match custom values",
      host.settings.meetingDuration === 10000 &&
      host.settings.votingDuration === 6000 &&
      host.settings.killCooldown === 20000 &&
      host.settings.anonymousVoting === true,
      host.settings);

    const parasite = sockets.find((p) => p.role === "parasite");
    const humans = sockets.filter((p) => p.role === "human");
    const caller = humans.find((p) => p.playerId !== host.playerId) || sockets[0];
    check("parasite + 3 humans present", !!parasite && humans.length === 3);

    // --- meeting duration (custom 10s vs default 30s) ---
    const meetingP = waitEvent(caller.s, "meeting_started");
    caller.s.emit("call_emergency", { roomId, playerId: caller.playerId });
    const ms = await meetingP;
    const meetingStartTime = Date.now();
    check("meeting_started.duration = 10000 (custom)", ms && ms.duration === 10000, ms && ms.duration);

    const votingP = waitEvent(caller.s, "voting_started");
    const vs = await votingP;
    const elapsedMeeting = Date.now() - meetingStartTime;
    check("meeting actually lasted ~10s (not default 30s)", elapsedMeeting >= 9000 && elapsedMeeting <= 15000, { elapsedMeeting });
    check("voting_started.duration = 6000 (custom)", vs && vs.duration === 6000, vs && vs.duration);

    // --- vote + anonymous results ---
    const voteP = waitEvent(caller.s, "voting_results");
    caller.s.emit("submit_vote", { roomId, playerId: caller.playerId, votedPlayerId: humans[0].playerId });
    const vr = await voteP;
    check("voting_results.votes === null (anonymous)", vr && vr.votes === null, vr && vr.votes);

    // --- back to gameplay, then kill cooldown ---
    await new Promise((resolve) => {
      const to = setTimeout(resolve, 30000);
      caller.s.on("phase_changed", (d) => { if (d.phase === "gameplay") { clearTimeout(to); resolve(); } });
    });
    const killTarget = humans.find((h) => h.playerId !== caller.playerId && h.playerId !== humans[0].playerId) || humans.find((h) => h.playerId !== caller.playerId);
    const killP = waitEvent(parasite.s, "kill_confirmed");
    parasite.s.emit("kill_player", { roomId, playerId: parasite.playerId, targetPlayerId: killTarget.playerId });
    const kc = await killP;
    check("kill_confirmed.cooldownSeconds = 20 (custom 20000ms)", kc && kc.cooldownSeconds === 20, kc);

    sockets.forEach((p) => p.s.disconnect());
    await delay(500);

    // --- named voting (anonymousVoting: false) ---
    console.log("=== E2E: anonymousVoting=false shows votes ===");
    const host2 = await fullGame({ ...CUSTOM, anonymousVoting: false }, "B");
    const humans2 = sockets.filter((p) => p.role === "human");
    const caller2 = humans2.find((p) => p.playerId !== host2.playerId) || sockets[0];
    const meeting2P = waitEvent(caller2.s, "meeting_started");
    caller2.s.emit("call_emergency", { roomId, playerId: caller2.playerId });
    await meeting2P;
    const voting2P = waitEvent(caller2.s, "voting_started");
    await voting2P;
    const vote2P = waitEvent(caller2.s, "voting_results");
    caller2.s.emit("submit_vote", { roomId, playerId: caller2.playerId, votedPlayerId: humans2[0].playerId });
    const vr2 = await vote2P;
    check("voting_results.votes is an object (named voting)", !!vr2 && typeof vr2.votes === "object" && vr2.votes !== null, vr2 && vr2.votes);

    sockets.forEach((p) => p.s.disconnect());
    console.log(failures === 0 ? "ALL E2E SETTINGS VERIFICATION PASSED" : failures + " FAILURES");
    setTimeout(() => process.exit(failures === 0 ? 0 : 1), 300);
  } catch (e) {
    console.error("TEST ERROR:", e);
    sockets.forEach((p) => p.s.disconnect());
    process.exit(1);
  }
})();
