const { io } = require("socket.io-client");
const URL = "http://localhost:3000";
let failures = 0;
let roomId = null;
let sockets = [];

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
        settings: { killCooldown: 20000, enableRoleVariants: true, parasiteCount: 1 },
      });
    });
    s.on("room_created", (d) => { roomId = d.roomId; resolve({ s, playerId: d.playerId }); });
    s.on("room_joined", (d) => resolve({ s, playerId: d.playerId }));
    s.on("error", () => {});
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

function waitEvent(s, evt, timeoutMs) {
  return new Promise((resolve) => {
    const to = setTimeout(() => resolve({ timeout: true }), timeoutMs || 15000);
    s.once(evt, (d) => { clearTimeout(to); resolve(d); });
  });
}

async function playUntilAlpha(maxGames) {
  for (let g = 1; g <= maxGames; g++) {
    roomId = null;
    sockets.forEach((p) => p.s && p.s.disconnect());
    sockets = [];
    const hostP = await connect("VHost", true);
    sockets.push(hostP);
    for (let i = 1; i < 4; i++) sockets.push(await connect("VP" + i, false));
    await delay(400);

    const parasiteInfo = await new Promise((resolve) => {
      let n = 0;
      sockets.forEach((p) => p.s.on("role_assigned", (d) => { p.role = d.role; p.variant = d.variant; n++; }));
      sockets[0].s.emit("start_game", { roomId });
      const t0 = Date.now();
      const iv = setInterval(() => {
        if (n >= sockets.length || Date.now() - t0 > 8000) {
          clearInterval(iv);
          resolve(sockets.find((p) => p.role === "parasite") || null);
        }
      }, 200);
    });

    await new Promise((resolve) => {
      const to = setTimeout(resolve, 20000);
      sockets[0].s.on("phase_changed", (d) => { if (d.phase === "gameplay") { clearTimeout(to); resolve(); } });
    });

    if (parasiteInfo && parasiteInfo.variant === "alpha") {
      console.log(`Game ${g}: alpha parasite found`);
      return { g, parasite: parasiteInfo, variant: "alpha", hostP };
    }
    if (parasiteInfo) console.log(`Game ${g}: parasite variant was "${parasiteInfo.variant}" - retrying`);
  }
  return null;
}

(async () => {
  try {
    console.log("=== Alpha variant kill cooldown halving ===");
    const game = await playUntilAlpha(8);
    check("alpha parasite found within 8 games", !!game);
    if (!game) { console.log(failures + " FAILURES"); process.exit(1); }

    const human = sockets.find((p) => p.playerId !== game.parasite.playerId && p.role === "human");
    const killP = waitEvent(game.parasite.s, "kill_confirmed");
    game.parasite.s.emit("kill_player", { roomId, playerId: game.parasite.playerId, targetPlayerId: human.playerId });
    const kc = await killP;
    check("alpha parasite cooldownSeconds = 10 (half of 20s base)", kc && kc.cooldownSeconds === 10, kc);

    sockets.forEach((p) => p.s.disconnect());
    console.log(failures === 0 ? "ALL ALPHA VARIANT TESTS PASSED" : failures + " FAILURES");
    setTimeout(() => process.exit(failures === 0 ? 0 : 1), 300);
  } catch (e) {
    console.error("TEST ERROR:", e);
    sockets.forEach((p) => p.s && p.s.disconnect());
    process.exit(1);
  }
})();
