const { io } = require("socket.io-client");
const URL = process.env.TEST_SERVER_URL || "http://localhost:3000";

(async () => {
  const host = io(URL, { transports: ["websocket"] });
  let roomId, playerId;
  const players = [host];

  await new Promise((resolve) => {
    host.on("connect", () => host.emit("create_room", { playerName: "Host" }));
    host.on("room_created", (d) => { roomId = d.roomId; playerId = d.playerId; resolve(); });
  });

  // add 3 more so we can start (min 4)
  for (let i = 1; i < 4; i++) {
    const s = io(URL, { transports: ["websocket"] });
    await new Promise((resolve) => {
      s.on("connect", () => s.emit("join_room", { playerName: "P" + i, roomId }));
      s.on("room_joined", resolve);
    });
    players.push(s);
  }

  await new Promise((resolve) => {
    host.on("phase_changed", (d) => { if (d.phase === "role_reveal") resolve(); });
    host.emit("start_game", { roomId });
  });

  console.log("Game started. Disconnecting host...");
  host.disconnect();

  await new Promise((r) => setTimeout(r, 1500));

  console.log("Attempting reconnect as host...");
  const reconnected = io(URL, { transports: ["websocket"] });
  const result = await new Promise((resolve) => {
    reconnected.on("connect", () => {
      reconnected.emit("attempt_reconnect", { roomId, playerId });
    });
    reconnected.on("reconnect_success", (d) => resolve({ ok: true, d }));
    reconnected.on("reconnect_failed", (d) => resolve({ ok: false, d }));
  });

  console.log("Reconnect result:", result.ok, result.d?.phase || result.d);

  players.forEach((s) => s.disconnect());
  reconnected.disconnect();
  setTimeout(() => process.exit(result.ok ? 0 : 1), 300);
})();
