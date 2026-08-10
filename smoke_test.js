const { io } = require("socket.io-client");
const http = require("http");

const URL = process.env.TEST_SERVER_URL || "http://localhost:3000";
const NUM_PLAYERS = 4;
let roomId = null;
let hostSocket = null;
const sockets = [];
const playerIds = [];

function verifyFrontend() {
  return new Promise((resolve, reject) => {
    const request = http.get(URL + "/", (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        body += chunk;
      });
      response.on("end", () => {
        if (response.statusCode !== 200 || !body.includes('id="clue-feed"')) {
          reject(new Error(`Frontend unavailable: HTTP ${response.statusCode}`));
          return;
        }
        resolve();
      });
    });
    request.setTimeout(5000, () => request.destroy(new Error("Frontend request timed out")));
    request.on("error", reject);
  });
}

function connectPlayer(name, isHost) {
  return new Promise((resolve, reject) => {
    const s = io(URL, { transports: ["websocket"] });
    s.on("connect", () => {
      if (isHost) {
        s.emit("create_room", { playerName: name });
      }
    });
    s.on("room_created", (data) => {
      roomId = data.roomId;
      playerIds.push(data.playerId);
      resolve({ socket: s, playerId: data.playerId });
    });
    s.on("room_joined", (data) => {
      playerIds.push(data.playerId);
      resolve({ socket: s, playerId: data.playerId });
    });
    s.on("error", (e) => console.log("SERVER ERROR:", e));
    s.on("connect_error", reject);
    if (!isHost) {
      // wait a moment then join once roomId known
      const tryJoin = () => {
        if (roomId) {
          s.emit("join_room", { playerName: name, roomId });
        } else {
          setTimeout(tryJoin, 200);
        }
      };
      s.on("connect", tryJoin);
    }
  });
}

(async () => {
  try {
    await verifyFrontend();
    console.log("Frontend shell available");

    console.log("--- Connecting host ---");
    const host = await connectPlayer("HostPlayer", true);
    sockets.push(host.socket);
    hostSocket = host.socket;

    console.log("--- Connecting 3 more players ---");
    for (let i = 1; i < NUM_PLAYERS; i++) {
      const p = await connectPlayer("Player" + i, false);
      sockets.push(p.socket);
      await new Promise((r) => setTimeout(r, 150));
    }

    console.log("Room:", roomId, "Players:", playerIds.length);

    // Update room settings as host
    await new Promise((resolve) => {
      hostSocket.once("room_settings_updated", (data) => {
        console.log("Settings updated:", data.settings);
        resolve();
      });
      hostSocket.emit("update_room_settings", {
        roomId,
        settings: { taskCount: 2, killCooldown: 5000, meetingDuration: 8000, votingDuration: 6000, anonymousVoting: false },
      });
    });

    let roleAssignedCount = 0;
    sockets.forEach((s) =>
      s.on("role_assigned", (data) => {
        roleAssignedCount++;
        console.log("Role assigned:", data.role, "tasks:", data.tasks.length);
      })
    );

    console.log("--- Starting game ---");
    hostSocket.emit("start_game", { roomId });

    await new Promise((r) => setTimeout(r, 4000));
    console.log("Roles assigned so far:", roleAssignedCount, "/", NUM_PLAYERS);

    console.log("--- Test complete, disconnecting ---");
    sockets.forEach((s) => s.disconnect());
    setTimeout(() => process.exit(0), 500);
  } catch (e) {
    console.error("TEST FAILED:", e);
    process.exit(1);
  }
})();
