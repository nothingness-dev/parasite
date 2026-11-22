const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");
const os = require("os");
const { Worker } = require("worker_threads");
const { serveGamePage } = require("./server/game-page");
const PersistenceManager = require("./server/PersistenceManager");

const PORT = process.env.PORT || 3000;
const WORKER_COUNT = Math.max(
  1,
  Math.min(
    parseInt(process.env.PARASITE_WORKERS || "", 10) ||
      Math.min(4, os.cpus().length || 1),
    16
  )
);

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] },
  pingTimeout: 60000,
  pingInterval: 25000,
});

app.use((req, res, next) => {
  res.on("header", () => {
    const ct = res.getHeader("Content-Type");
    if (
      typeof ct === "string" &&
      ct.indexOf("charset") === -1 &&
      /^(text\/|application\/javascript|application\/json)/.test(ct)
    ) {
      res.setHeader("Content-Type", ct + "; charset=utf-8");
    }
  });
  next();
});
app.get(["/", "/index.html"], serveGamePage);
app.use(express.static(path.join(__dirname, "public")));

const persistence = new PersistenceManager();
const workerSnapshots = persistence.loadForWorkers(WORKER_COUNT);
const workers = new Array(WORKER_COUNT);
const roomWorker = new Map();
const socketRoom = new Map();
const socketWorker = new Map();
let rrCounter = 0;

function spawnWorker(slot) {
  const snapshot = workerSnapshots[slot];
  const w = new Worker(path.join(__dirname, "server", "engine_shim.js"), { workerData: { snapshot } });
  workers[slot] = w;
  for (const roomId of Object.keys(snapshot?.rooms || {})) roomWorker.set(roomId, w);
  w.on("message", (msg) => {
    if (msg?.t && workers[slot] === w) handleWorkerMsg(w, slot, msg);
  });
  w.on("error", (err) => console.error(`[engine] worker error: ${err.message}`));
  w.on("exit", (code) => {
    if (code !== 0) console.error(`[engine] worker exited with code ${code}`);
    for (const [roomId, owner] of [...roomWorker]) if (owner === w) roomWorker.delete(roomId);
    for (const [sid, owner] of [...socketWorker]) if (owner === w) socketWorker.delete(sid);
    for (const [sid, roomId] of [...socketRoom]) {
      if (roomWorker.get(roomId) === undefined) socketRoom.delete(sid);
    }
    spawnWorker(slot);
  });
}

for (let i = 0; i < WORKER_COUNT; i++) spawnWorker(i);

function handleWorkerMsg(w, slot, msg) {
  switch (msg.t) {
    case "save_state":
      workerSnapshots[slot] = msg.snapshot;
      persistence.saveWorkers(workerSnapshots);
      break;
    case "ready":
      break;
    case "emit": {
      const s = io.sockets.sockets.get(msg.socketId);
      if (s) s.emit(msg.event, msg.data);
      break;
    }
    case "broadcast":
      io.to(msg.roomId).emit(msg.event, msg.data);
      break;
    case "broadcastAll":
      io.emit(msg.event, msg.data);
      break;
    case "join": {
      socketRoom.set(msg.socketId, msg.roomId);
      roomWorker.set(msg.roomId, w);
      const s = io.sockets.sockets.get(msg.socketId);
      if (s) s.join(msg.roomId);
      break;
    }
    case "leave": {
      if (socketRoom.get(msg.socketId) === msg.roomId) socketRoom.delete(msg.socketId);
      const s = io.sockets.sockets.get(msg.socketId);
      if (s) s.leave(msg.roomId);
      break;
    }
    default:
      break;
  }
}

function ensureConnect(w, socketId) {
  if (socketWorker.get(socketId) === w) return;
  socketWorker.set(socketId, w);
  try {
    w.postMessage({ t: "connect", socketId });
  } catch (e) {}
}

function route(socketId, event, payload) {
  let w = null;
  const roomId = payload && payload.roomId;
  if (roomId && roomWorker.has(roomId)) {
    w = roomWorker.get(roomId);
  } else if (event === "create_room") {
    w = workers[rrCounter++ % workers.length];
  } else {
    w = workers[0];
  }
  if (!w) return;
  ensureConnect(w, socketId);
  try {
    w.postMessage({ t: "event", socketId, event, payload });
  } catch (e) {}
}

io.on("connection", (socket) => {
  socket.onAny((event, payload) => {
    if (event === "disconnect") return;
    route(socket.id, event, payload);
  });
  socket.on("disconnect", () => {
    const roomId = socketRoom.get(socket.id);
    const roomOwner = roomId !== undefined ? roomWorker.get(roomId) : undefined;
    const owner = roomOwner || socketWorker.get(socket.id);
    socketRoom.delete(socket.id);
    socketWorker.delete(socket.id);
    if (owner) {
      try {
        owner.postMessage({ t: "disconnect", socketId: socket.id });
      } catch (e) {}
    }
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(
    `[${new Date().toLocaleTimeString()}] Parasite edge on :${PORT} with ${WORKER_COUNT} engine worker thread(s)`
  );
});
