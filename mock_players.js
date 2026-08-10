const { io } = require("socket.io-client");

const URL = process.env.TEST_SERVER_URL || "http://localhost:3000";
const bots = [];
const rooms = ["Lab", "Reactor", "Security", "Storage", "MedBay", "Communications"];
const routes = {
  Lab: ["Reactor", "Security", "MedBay", "Communications"],
  Reactor: ["Lab", "Security", "Storage"],
  Security: ["Lab", "Reactor", "Storage"],
  Storage: ["Reactor", "Security", "MedBay", "Communications"],
  MedBay: ["Lab", "Storage", "Communications"],
  Communications: ["Lab", "Storage", "MedBay"],
};

let roomId = null;
let started = false;
let playerCount = 0;

function log(message) {
  console.log(`[MOCK] ${message}`);
}

function connectBot(name, isHost = false) {
  return new Promise((resolve, reject) => {
    const socket = io(URL, { transports: ["websocket"], reconnection: true });
    const timeout = setTimeout(() => reject(new Error(`${name} connection timed out`)), 8000);
    const bot = { name, socket, playerId: null, role: null, room: "Lab", tasks: [] };
    bots.push(bot);

    socket.once("connect_error", reject);
    socket.on("connect", () => {
      if (isHost) {
        socket.emit("create_room", {
          playerName: name,
          settings: { mapId: "outpost_ring", taskCount: 6, enableRoleVariants: true },
        });
      } else if (roomId) {
        socket.emit("join_room", { roomId, playerName: name });
      }
    });
    socket.once("room_created", data => {
      clearTimeout(timeout);
      roomId = data.roomId;
      bot.playerId = data.playerId;
      playerCount = data.players.length;
      resolve(bot);
    });
    socket.once("room_joined", data => {
      clearTimeout(timeout);
      bot.playerId = data.playerId;
      playerCount = data.players.length;
      resolve(bot);
    });
    socket.on("player_joined", data => {
      playerCount = data.players?.length || playerCount;
      if (!started && playerCount >= 4) startGame();
    });
    socket.on("role_assigned", data => {
      bot.role = data.role;
      bot.variant = data.variant;
      bot.tasks = data.tasks || [];
      log(`${bot.name}: ${data.role}${data.variant ? ` (${data.variant})` : ""}`);
    });
    socket.on("phase_changed", data => {
      if (data.phase === "gameplay") beginBotLoop(bot);
    });
    socket.on("room_moved", data => { bot.room = data.currentRoom || bot.room; });
    socket.on("game_over", data => log(`Game over: ${data.winner} - ${data.reason}`));
  });
}

function startGame() {
  if (started || !roomId) return;
  started = true;
  log(`Four players present. Starting room ${roomId}...`);
  bots[0].socket.emit("start_game", { roomId });
}

function beginBotLoop(bot) {
  if (bot.loopStarted) return;
  bot.loopStarted = true;
  const move = () => {
    if (!roomId || !bot.playerId) return;
    const nextRooms = routes[bot.room] || rooms;
    const targetRoom = nextRooms[Math.floor(Math.random() * nextRooms.length)];
    bot.socket.emit("move_to_room", { roomId, playerId: bot.playerId, targetRoom });
    if (bot.role === "parasite" && Math.random() < 0.2) {
      bot.socket.emit("trigger_sabotage", {
        roomId,
        playerId: bot.playerId,
        sabotageType: ["lights", "doors", "comms"][Math.floor(Math.random() * 3)],
      });
    }
    setTimeout(move, 5000 + Math.floor(Math.random() * 4000));
  };
  setTimeout(move, 2500);
}

async function main() {
  log(`Connecting mock players to ${URL}`);
  await connectBot("Mock Commander", true);
  await connectBot("Mock Analyst");
  await connectBot("Mock Medic");
  log(`Room code: ${roomId}`);
  log("Open the game, choose Join Room, enter this code, and use any name.");
  log("The match starts automatically when you join. Press Ctrl+C to stop the mocks.");
}

main().catch(error => {
  console.error(`[MOCK] ${error.message}`);
  bots.forEach(bot => bot.socket.disconnect());
  process.exitCode = 1;
});

process.on("SIGINT", () => {
  bots.forEach(bot => bot.socket.disconnect());
  process.exit(0);
});
