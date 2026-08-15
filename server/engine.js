const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const GameState = require("./core/GameState");
const PhaseManager = require("./core/PhaseManager");
const EventValidator = require("./core/EventValidator");
const RoomManager = require("./rooms/RoomManager");
const PlayerManager = require("./state/PlayerManager");
const TaskSystem = require("./systems/TaskSystem");
const SabotageSystem = require("./systems/SabotageSystem");
const VotingSystem = require("./systems/VotingSystem");
const Constants = require("./utils/Constants");
const PersistenceManager = require("./PersistenceManager");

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
    if (typeof ct === "string" && ct.indexOf("charset") === -1 && /^(text\/|application\/javascript|application\/json)/.test(ct)) {
      res.setHeader("Content-Type", ct + "; charset=utf-8");
    }
  });
  next();
});
app.use(express.static(path.join(__dirname, "..", "public")));

const gameState = new GameState();
const roomManager = new RoomManager();
const playerManager = new PlayerManager();
const phaseManager = new PhaseManager();
const eventValidator = new EventValidator();
const taskSystem = new TaskSystem();
const sabotageSystem = new SabotageSystem();
const votingSystem = new VotingSystem();
const persistence = new PersistenceManager();

const roomTimers = new Map();
const taskCooldowns = new Map();
const reactorTimers = new Map();
const moveTimers = new Map();
const disconnectedPlayers = new Map();
const pendingDisconnects = new Map();
const RECONNECT_GRACE_MS = 300000;
const chatRateLimits = new Map();
const roomEventLogs = new Map();
const roomStartTimes = new Map();
const roleAbilityState = new Map();
const activeTaskHandles = new Map();
const bodyDecayTimers = new Map();

function triggerSave() {
  persistence.save(gameState, roomManager, playerManager, roleAbilityState, roomEventLogs, roomStartTimes, sabotageSystem, disconnectedPlayers, pendingDisconnects);
}

function clearActiveTask(roomId, playerId, taskId) {
  const key = `${roomId}:${playerId}:${taskId}`;
  const handle = activeTaskHandles.get(key);
  if (!handle) return false;
  if (handle.timeoutId) clearTimeout(handle.timeoutId);
  if (handle.intervalId) clearInterval(handle.intervalId);
  activeTaskHandles.delete(key);
  return true;
}

function getActiveTaskId(roomId, playerId) {
  const prefix = `${roomId}:${playerId}:`;
  for (const key of activeTaskHandles.keys()) {
    if (key.startsWith(prefix)) return key.slice(prefix.length);
  }
  return null;
}

function interruptPlayerActiveTasks(roomId, playerId, socket, reason) {
  const prefix = `${roomId}:${playerId}:`;
  const taskIds = [...activeTaskHandles.keys()]
    .filter((key) => key.startsWith(prefix))
    .map((key) => key.slice(prefix.length));
  taskIds.forEach((taskId) => interruptActiveTask(roomId, playerId, taskId, socket, reason));
  return taskIds.length;
}

function interruptRoomActiveTasks(roomId, reason) {
  const prefix = `${roomId}:`;
  const activeTasks = [...activeTaskHandles.keys()]
    .filter((key) => key.startsWith(prefix))
    .map((key) => key.slice(prefix.length).split(":"));

  activeTasks.forEach(([playerId, taskId]) => {
    const player = playerManager.getPlayer(playerId);
    const playerSocket = player ? io.sockets.sockets.get(player.socketId) : null;
    if (playerSocket) interruptActiveTask(roomId, playerId, taskId, playerSocket, reason);
    else clearActiveTask(roomId, playerId, taskId);
  });
}

function interruptActiveTask(roomId, playerId, taskId, socket, reason) {
  if (!clearActiveTask(roomId, playerId, taskId)) return false;
  socket.emit("task_interrupted", { taskId, reason });
  return true;
}

function finishTaskCompletion(roomId, playerId, taskId, socket, player, task, cd, state) {
  if (!clearActiveTask(roomId, playerId, taskId)) return false;
  taskSystem.completeTask(roomId, playerId, taskId, gameState);
  if (cd) cd.set(playerId, Date.now());
  LOG.task(roomId, player.name, task.name);
  logEvent(roomId, "task", `${player.name} completed "${task.name}"`);
  socket.emit("task_completed", { taskId, taskName: task.name });
  socket.emit("tasks_updated", {
    tasks: gameState.getPlayerTasks(roomId, playerId),
    completedTasks: state.completedTasks[playerId] || [],
    role: "human",
  });
  io.to(roomId).emit("player_task_done", { playerId, playerName: player.name });
  triggerSave();
  if (taskSystem.checkAllTasksComplete(roomId, state))
    endGame(roomId, "humans", "All tasks done");
  return true;
}

function elapsedSeconds(roomId) {
  const startedAt = roomStartTimes.get(roomId) || Date.now();
  return Math.max(0, Math.round((Date.now() - startedAt) / 1000));
}

function logEvent(roomId, type, text) {
  if (!roomEventLogs.has(roomId)) roomEventLogs.set(roomId, []);
  const event = { t: elapsedSeconds(roomId), type, text };
  const events = roomEventLogs.get(roomId);
  events.push(event);
  if (events.length > 250) events.shift();
  return event;
}

function emitClue(roomId, type, text) {
  const clue = { t: elapsedSeconds(roomId), type, text };
  io.to(roomId).emit("clue_event", clue);
  return clue;
}

function logPublicEvent(roomId, type, truthText, clueText = truthText) {
  const event = logEvent(roomId, type, truthText);
  io.to(roomId).emit("clue_event", { t: event.t, type, text: clueText });
  return event;
}

function clearBodyDecayTimer(roomId, bodyId) {
  const roomBodyTimers = bodyDecayTimers.get(roomId);
  const timer = roomBodyTimers?.get(bodyId);
  if (timer) clearTimeout(timer);
  roomBodyTimers?.delete(bodyId);
  if (roomBodyTimers?.size === 0) bodyDecayTimers.delete(roomId);
}

function clearRoomBodyDecayTimers(roomId) {
  const roomBodyTimers = bodyDecayTimers.get(roomId);
  if (!roomBodyTimers) return;
  roomBodyTimers.forEach(clearTimeout);
  bodyDecayTimers.delete(roomId);
}

function scheduleBodyDecay(roomId, body) {
  if (!body?.bodyId || body.reported) return;
  clearBodyDecayTimer(roomId, body.bodyId);
  const remaining = Math.max(0, Constants.BODY_DECAY_MS - (Date.now() - body.timestamp));
  if (!bodyDecayTimers.has(roomId)) bodyDecayTimers.set(roomId, new Map());
  const timer = setTimeout(() => {
    clearBodyDecayTimer(roomId, body.bodyId);
    if (!roomManager.roomExists(roomId) || !gameState.hasRoom(roomId)) return;
    const state = gameState.getState(roomId);
    const currentBody = state.deadBodies.find((item) => item.bodyId === body.bodyId);
    if (!currentBody || currentBody.reported) return;
    currentBody.decayedAt = Date.now();
    const decayEvent = logEvent(roomId, "evidence", `${currentBody.playerName}'s evidence decayed in ${currentBody.room}`);
    (currentBody.discoveredBy || []).forEach((playerId) => {
      const player = playerManager.getPlayer(playerId);
      const playerSocket = player && io.sockets.sockets.get(player.socketId);
      playerSocket?.emit("evidence_decayed", {
        bodyId: currentBody.bodyId,
        bodyName: currentBody.playerName,
        room: currentBody.room,
        t: decayEvent.t,
      });
    });
    sendPersonalizedRoomData(roomId);
    triggerSave();
  }, remaining);
  bodyDecayTimers.get(roomId).set(body.bodyId, timer);
}

function notifyBodyDiscovery(roomId, player, body) {
  if (!player || !body || body.reported || gameState.isBodyDecayed(body)) return false;
  if ((body.discoveredBy || []).includes(player.id)) return false;
  const playerSocket = io.sockets.sockets.get(player.socketId);
  if (!playerSocket) return false;
  gameState.discoverBody(roomId, player.id, body.bodyId);
  const secondsLeft = Math.max(0, Math.ceil(
    (Constants.BODY_DECAY_MS - (Date.now() - body.timestamp)) / 1000,
  ));
  const discovery = logEvent(roomId, "evidence", `${player.name} discovered ${body.playerName}'s body in ${body.room}`);
  playerSocket.emit("body_discovered_in_room", {
    room: body.room,
    bodyId: body.bodyId,
    bodyName: body.playerName,
    secondsUntilDecay: secondsLeft,
    t: discovery.t,
  });
  return true;
}

const CHAT_RATE_LIMIT_COUNT = 5;
const CHAT_RATE_LIMIT_WINDOW_MS = 8000;
const ACTION_RATE_LIMIT_COUNT = 3;
const ACTION_RATE_LIMIT_WINDOW_MS = 3000;

function isRateLimited(socketId) {
  const now = Date.now();
  const timestamps = (chatRateLimits.get(socketId) || []).filter(
    (t) => now - t < CHAT_RATE_LIMIT_WINDOW_MS
  );
  timestamps.push(now);
  chatRateLimits.set(socketId, timestamps);
  return timestamps.length > CHAT_RATE_LIMIT_COUNT;
}

const actionRateLimits = new Map();
function isActionRateLimited(socketId) {
  const now = Date.now();
  const timestamps = (actionRateLimits.get(socketId) || []).filter(
    (t) => now - t < ACTION_RATE_LIMIT_WINDOW_MS
  );
  timestamps.push(now);
  actionRateLimits.set(socketId, timestamps);
  return timestamps.length > ACTION_RATE_LIMIT_COUNT;
}

const LOG = {
  time: () => new Date().toLocaleTimeString(),
  server: (msg) => console.log(`[${LOG.time()}] ${msg}`),
  room: (roomId, msg) => console.log(`[${LOG.time()}] [${roomId}] ${msg}`),
  kill: (roomId, k, v, r) =>
    console.log(`[${LOG.time()}] [${roomId}] KILL: ${k} -> ${v} (${r})`),
  report: (roomId, w, b) =>
    console.log(`[${LOG.time()}] [${roomId}] REPORT: ${w} found ${b}`),
  eject: (roomId, w, r) =>
    console.log(`[${LOG.time()}] [${roomId}] EJECT: ${w} (${r})`),
  gameover: (roomId, w, r) =>
    console.log(`[${LOG.time()}] [${roomId}] GAMEOVER: ${w} - ${r}`),
  join: (roomId, w) => console.log(`[${LOG.time()}] [${roomId}] JOIN: ${w}`),
  leave: (roomId, w) => console.log(`[${LOG.time()}] [${roomId}] LEAVE: ${w}`),
  task: (roomId, w, t) =>
    console.log(`[${LOG.time()}] [${roomId}] TASK: ${w} - ${t}`),
  move: (roomId, w, f, t) =>
    console.log(`[${LOG.time()}] [${roomId}] MOVE: ${w} ${f}->${t}`),
  sabotage: (roomId, t, w) =>
    console.log(`[${LOG.time()}] [${roomId}] SABOTAGE: ${t} by ${w}`),
  vote: (roomId, w, t) =>
    console.log(`[${LOG.time()}] [${roomId}] VOTE: ${w}->${t}`),
  error: (m) => console.log(`[${LOG.time()}] ERROR: ${m}`),
};

function requireSocketPlayer(socket, roomId, playerId) {
  if (!roomId || !playerId || !roomManager.roomExists(roomId)) {
    throw new Error("Invalid room or player");
  }
  const player = playerManager.getPlayer(playerId);
  if (!player || player.socketId !== socket.id || player.roomId !== roomId) {
    throw new Error("Unauthorized player action");
  }
  if (!roomManager.getPlayer(roomId, playerId)) {
    throw new Error("Player is not in this room");
  }
  return player;
}

function normalizeMessage(message) {
  if (typeof message !== "string") throw new Error("Invalid message");
  return message.trim().substring(0, 200);
}

function normalizeClientMessageId(clientMessageId) {
  return typeof clientMessageId === "string"
    ? clientMessageId.substring(0, 80)
    : undefined;
}

function emitChatError(socket, message, clientMessageId) {
  socket.emit("error", {
    message,
    context: "chat",
    clientMessageId: normalizeClientMessageId(clientMessageId),
  });
}

function emitCrewChat(roomId, state, payload) {
  // Gameplay chat is a live crew channel. Ghosts stay on the separate dead-chat
  // frequency so living players cannot accidentally share information with them.
  let deliveryCount = 0;
  roomManager.getPlayers(roomId).forEach((recipient) => {
    if (!state.aliveStatus[recipient.id]) return;
    const recipientSocket = io.sockets.sockets.get(recipient.socketId);
    if (recipientSocket) {
      recipientSocket.emit("chat_message", payload);
      deliveryCount++;
    }
  });
  return deliveryCount;
}

function serializeVisibleBody(body) {
  return {
    bodyId: body.bodyId,
    playerId: body.playerId,
    playerName: body.playerName,
    room: body.room,
    reported: !!body.reported,
  };
}

function sendPersonalizedRoomData(roomId) {
  const state = gameState.getState(roomId);
  const allPlayers = roomManager.getPlayers(roomId);
  if (allPlayers.length === 0) return;

  allPlayers.forEach((player) => {
    const playerSocket = io.sockets.sockets.get(player.socketId);
    if (!playerSocket) return;

    const isParasite = state.parasiteIds.includes(player.id);
    const isDead = !state.aliveStatus[player.id];
    const playerRoom = player.currentRoom || "Lab";

    const roomPlayers = {};
    Constants.ROOMS.forEach((room) => {
      roomPlayers[room] = [];
    });

    allPlayers.forEach((p) => {
      const room = p.currentRoom || "Lab";
      if (!roomPlayers[room]) roomPlayers[room] = [];

      const pid = p.id;
      const playerIsAlive = state.aliveStatus[pid];
      const body = state.deadBodies.find((b) => b.playerId === pid);
      const bodyVisible = body && !gameState.isBodyDecayed(body);
      const showDetails = room === playerRoom || isDead;

      if (showDetails) {
        if (playerIsAlive) {
          roomPlayers[room].push({ id: pid, name: p.name, isAlive: true });
        } else if (bodyVisible) {
          if (body.reported) {
            roomPlayers[room].push({
              id: pid,
              name: p.name,
              isAlive: false,
              isDead: true,
              reported: true,
            });
          } else if (isDead || room === playerRoom) {
            roomPlayers[room].push({
              id: pid,
              name: p.name,
              isAlive: false,
              isDead: true,
              reported: false,
            });
          } else {
            roomPlayers[room].push({ id: pid, name: p.name, isAlive: true });
          }
        }
      }
    });

    const visibleBodies = gameState
      .getVisibleBodies(roomId, player.id)
      .map(serializeVisibleBody);

    const unreportedInRoom = state.deadBodies
      .filter((body) => body.room === playerRoom && !body.reported && !gameState.isBodyDecayed(body))
      .map(serializeVisibleBody);

    playerSocket.emit("bodies_update", {
      bodies: visibleBodies,
      visibleBodies,
      roomPlayers,
      playerRoom,
      canSeeAll: isDead,
      isParasite,
      isDead,
      unreportedInRoom,
    });
  });
}

function sendPersonalizedDataToPlayer(roomId, playerId) {
  const state = gameState.getState(roomId);
  const player = playerManager.getPlayer(playerId);
  if (!player) return;

  const playerSocket = io.sockets.sockets.get(player.socketId);
  if (!playerSocket) return;

  const playerRoom = player.currentRoom || "Lab";
  const roomPlayers = {};
  Constants.ROOMS.forEach((room) => {
    roomPlayers[room] = [];
  });

  roomManager.getPlayers(roomId).forEach((p) => {
    const room = p.currentRoom || "Lab";
    if (!roomPlayers[room]) roomPlayers[room] = [];

    const pid = p.id;
    const playerIsAlive = state.aliveStatus[pid];
    const body = state.deadBodies.find((b) => b.playerId === pid);

    if (playerIsAlive) {
      roomPlayers[room].push({ id: pid, name: p.name, isAlive: true });
    } else if (body && !gameState.isBodyDecayed(body)) {
      roomPlayers[room].push({
        id: pid,
        name: p.name,
        isAlive: false,
        isDead: true,
        reported: body.reported,
      });
    }
  });

  const visibleBodies = state.deadBodies
    .filter((body) => !gameState.isBodyDecayed(body))
    .map(serializeVisibleBody);
  playerSocket.emit("bodies_update", {
    bodies: visibleBodies,
    visibleBodies,
    roomPlayers,
    playerRoom,
    canSeeAll: true,
    isParasite: false,
    isDead: true,
    unreportedInRoom: [],
  });
  playerSocket.emit("tasks_updated", {
    tasks: [],
    completedTasks: [],
    role: "ghost",
  });
}

function clearPlayerActiveTasks(roomId, playerId) {
  for (const [key, handle] of activeTaskHandles) {
    if (!key.startsWith(`${roomId}:${playerId}:`)) continue;
    clearTimeout(handle.timeoutId);
    clearInterval(handle.intervalId);
    activeTaskHandles.delete(key);
  }
}

function clearRoomActiveTasks(roomId) {
  for (const [key, handle] of activeTaskHandles) {
    if (!key.startsWith(`${roomId}:`)) continue;
    clearTimeout(handle.timeoutId);
    clearInterval(handle.intervalId);
    activeTaskHandles.delete(key);
  }
}

function clearPendingDisconnect(roomId, playerId) {
  const pending = pendingDisconnects.get(roomId);
  if (!pending || !pending.has(playerId)) return;

  const entry = pending.get(playerId);
  if (entry?.timeout) clearTimeout(entry.timeout);
  pending.delete(playerId);
  if (pending.size === 0) pendingDisconnects.delete(roomId);
}

function removeDisconnectedPlayer(roomId, playerId) {
  const disconnected = disconnectedPlayers.get(roomId);
  if (!disconnected) return;

  const index = disconnected.findIndex((entry) => entry.playerId === playerId);
  if (index !== -1) disconnected.splice(index, 1);
  if (disconnected.length === 0) disconnectedPlayers.delete(roomId);
}

function cleanupEmptyRoom(roomId) {
  if (roomTimers.has(roomId)) clearTimeout(roomTimers.get(roomId));
  if (reactorTimers.has(roomId)) clearTimeout(reactorTimers.get(roomId));
  roomTimers.delete(roomId);
  reactorTimers.delete(roomId);
  taskCooldowns.delete(roomId);
  moveTimers.delete(roomId);
  clearRoomBodyDecayTimers(roomId);

  const pending = pendingDisconnects.get(roomId);
  if (pending) {
    for (const entry of pending.values()) {
      if (entry?.timeout) clearTimeout(entry.timeout);
    }
  }
  pendingDisconnects.delete(roomId);
  clearRoomActiveTasks(roomId);

  roomManager.deleteRoom(roomId);
  gameState.deleteRoom(roomId);
  sabotageSystem.cleanupRoom(roomId);
  disconnectedPlayers.delete(roomId);
  roomEventLogs.delete(roomId);
  roomStartTimes.delete(roomId);
  roleAbilityState.delete(roomId);
}

function notifyRosterDeparture(roomId, state, player, reason, eventName) {
  const players = roomManager.getPlayers(roomId);
  io.to(roomId).emit(eventName, {
    playerId: player.id,
    playerName: player.name,
    hostId: roomManager.getHostId(roomId),
    players,
    reason,
    reconnecting: false,
  });

  if (state.phase !== "meeting" && state.phase !== "voting") return;

  const eligiblePlayers = players
    .filter((candidate) => state.aliveStatus[candidate.id])
    .map((candidate) => ({ id: candidate.id, name: candidate.name }));
  const votedCount = Object.keys(state.votes || {}).filter((voterId) =>
    eligiblePlayers.some((candidate) => candidate.id === voterId),
  ).length;

  io.to(roomId).emit("vote_update", {
    votedCount,
    totalAlive: eligiblePlayers.length,
  });
  if (state.phase === "voting") {
    io.to(roomId).emit("voting_players_updated", { players: eligiblePlayers });
  }
}

function permanentlyRemovePlayer(roomId, player, { reason, eventName }) {
  if (!roomManager.roomExists(roomId) || !roomManager.getPlayer(roomId, player.id)) return;

  clearPendingDisconnect(roomId, player.id);
  removeDisconnectedPlayer(roomId, player.id);
  clearPlayerActiveTasks(roomId, player.id);

  let state;
  try {
    state = gameState.getState(roomId);
  } catch (error) {
    roomManager.removePlayer(roomId, player.id);
    playerManager.removePlayer(player.id);
    if (roomManager.getPlayerCount(roomId) === 0) cleanupEmptyRoom(roomId);
    triggerSave();
    return;
  }

  const wasAliveHuman = state.aliveStatus[player.id] && player.role === "human";
  if (wasAliveHuman && state.phase !== "lobby" && state.phase !== "game_over") {
    taskSystem.redistributeTasks(roomId, player.id, gameState, io, playerManager);
  }

  gameState.setPlayerAlive(roomId, player.id, false);
  state.tasks[player.id] = [];
  state.completedTasks[player.id] = [];
  roomManager.removePlayer(roomId, player.id);
  playerManager.removePlayer(player.id);
  state.hostId = roomManager.getHostId(roomId);

  if (roomManager.getPlayerCount(roomId) === 0) {
    cleanupEmptyRoom(roomId);
    triggerSave();
    return;
  }

  logPublicEvent(roomId, "exit", `${player.name} ${reason === "exit" ? "exited the mission" : "left the session"}`);
  notifyRosterDeparture(roomId, state, player, reason, eventName);
  sendPersonalizedRoomData(roomId);
  triggerSave();

  if (state.phase !== "lobby" && state.phase !== "game_over") checkGameEnd(roomId);
}

function checkGameEnd(roomId) {
  const state = gameState.getState(roomId);
  if (state.phase === "game_over") return true;

  const allPlayers = roomManager.getPlayers(roomId);
  const alivePlayers = allPlayers.filter((p) => state.aliveStatus[p.id]);
  const aliveParasites = alivePlayers.filter((p) => p.role === "parasite");
  const aliveHumans = alivePlayers.filter((p) => p.role === "human");

  if (aliveParasites.length === 0) {
    endGame(roomId, "humans", "All parasites eliminated");
    return true;
  }
  if (aliveParasites.length >= aliveHumans.length) {
    endGame(roomId, "parasites", "Parasites outnumber humans");
    return true;
  }
  return false;
}

function endGame(roomId, winner, reason) {
  const state = gameState.getState(roomId);
  if (state.phase === "game_over") return;

  if (roomTimers.has(roomId)) {
    clearTimeout(roomTimers.get(roomId));
    roomTimers.delete(roomId);
  }
  if (reactorTimers.has(roomId)) {
    clearTimeout(reactorTimers.get(roomId));
    reactorTimers.delete(roomId);
  }
  taskCooldowns.delete(roomId);
  moveTimers.delete(roomId);
  clearRoomBodyDecayTimers(roomId);

  const pending = pendingDisconnects.get(roomId);
  if (pending) {
    for (const entry of pending.values()) {
      if (entry && entry.timeout) clearTimeout(entry.timeout);
    }
    pendingDisconnects.delete(roomId);
  }

  for (const [key, handle] of activeTaskHandles) {
    if (key.startsWith(`${roomId}:`)) {
      clearTimeout(handle.timeoutId);
      clearInterval(handle.intervalId);
      activeTaskHandles.delete(key);
    }
  }

  phaseManager.transitionPhase(roomId, "game_over", gameState);
  state.meeting = null;
  state.phaseTiming = null;

  const currentPlayers = roomManager.getPlayers(roomId).map((p) => ({
    id: p.id,
    name: p.name,
    role: p.role,
    alive: state.aliveStatus[p.id],
    disconnected: false
  }));

  const roomDisconnected = disconnectedPlayers.get(roomId) || [];
  const disconnectedIds = roomDisconnected.map((d) => d.playerId);
  
  roomDisconnected.forEach((d) => {
    if (!currentPlayers.find(p => p.id === d.playerId)) {
      const playerData = state.players[d.playerId] || {};
      currentPlayers.push({
        id: d.playerId,
        name: d.playerName,
        role: playerData.role || 'human',
        alive: false,
        disconnected: true
      });
    }
  });

  console.log(`[ENDGAME] Final players: ${currentPlayers.map(p => p.name + (p.disconnected ? '(DC)' : '')).join(', ')}`);

  LOG.gameover(roomId, winner, reason);

  io.to(roomId).emit("game_over", {
    winner,
    reason,
    players: currentPlayers,
    disconnectedPlayers: disconnectedIds,
    timeline: roomEventLogs.get(roomId) || [],
    phase: "game_over",
  });

  triggerSave();
  persistence.cleanupGameOverRooms(gameState);

  disconnectedPlayers.delete(roomId);
  roomEventLogs.delete(roomId);
  roomStartTimes.delete(roomId);
  roleAbilityState.delete(roomId);
}

function startGameplayPhase(roomId) {
  if (roomTimers.has(roomId)) {
    clearTimeout(roomTimers.get(roomId));
    roomTimers.delete(roomId);
  }
  if (reactorTimers.has(roomId)) {
    clearTimeout(reactorTimers.get(roomId));
    reactorTimers.delete(roomId);
  }

  phaseManager.transitionPhase(roomId, "gameplay", gameState);

  const state = gameState.getState(roomId);
  state.meeting = null;
  state.phaseTiming = null;
  state.doors = {
    Lab: false,
    Reactor: false,
    Security: false,
    Storage: false,
    MedBay: false,
    Communications: false,
  };
  state.activeSabotage = null;
  state.emergencyMeetings = 1;

  const roomMapSettings = roomManager.getSettings(roomId);
  const mapDef = Constants.MAPS[roomMapSettings.mapId] || Constants.MAPS.station_core;

  io.to(roomId).emit("phase_changed", {
    phase: "gameplay",
    roomState: {
      players: state.players,
      sabotages: state.sabotages,
      doors: state.doors,
      emergencyMeetings: state.emergencyMeetings,
    },
    map: {
      id: roomMapSettings.mapId || "station_core",
      name: mapDef.name,
      adjacency: mapDef.adjacency,
      vents: mapDef.vents,
    },
  });

  sabotageSystem.initializeSabotages(roomId, gameState, io);
  sendPersonalizedRoomData(roomId);
  triggerSave();

  roomManager.getPlayers(roomId).forEach((player) => {
    const ps = io.sockets.sockets.get(player.socketId);
    if (ps)
      ps.emit("tasks_updated", {
        tasks: gameState.getPlayerTasks(roomId, player.id),
        completedTasks: state.completedTasks[player.id] || [],
        role: player.role,
      });
  });
}

function startMeeting(roomId, callerId, reason) {
  console.log(`\n=== START MEETING [${roomId}] ===`);
  console.log(`Reason: ${reason}`);
  console.log(
    `Active timers before cleanup: ${roomTimers.has(roomId) ? "YES" : "NO"}`,
  );

  if (roomTimers.has(roomId)) {
    console.log(`Clearing old timer`);
    clearTimeout(roomTimers.get(roomId));
    roomTimers.delete(roomId);
  }
  if (reactorTimers.has(roomId)) {
    clearTimeout(reactorTimers.get(roomId));
    reactorTimers.delete(roomId);
  }

  interruptRoomActiveTasks(roomId, "Meeting called");

  phaseManager.transitionPhase(roomId, "meeting", gameState);
  const state = gameState.getState(roomId);
  gameState.clearVotes(roomId);

  const callerName =
    callerId === "system"
      ? "System"
      : playerManager.getPlayer(callerId)?.name || "Unknown";

  LOG.room(roomId, `Meeting: ${reason}`);

  const roomMeetingSettings = roomManager.getSettings(roomId);
  const meetingDuration = roomMeetingSettings.meetingDuration || Constants.MEETING_DURATION;
  state.meeting = { callerId, callerName, reason };
  state.phaseTiming = { duration: meetingDuration, endsAt: Date.now() + meetingDuration };

  io.to(roomId).emit("meeting_started", {
    callerId,
    callerName,
    reason,
    duration: meetingDuration,
    phase: "meeting",
  });

  const timerId = setTimeout(() => {
    console.log(`>>> Meeting timer FIRED for room ${roomId}`);
    startVoting(roomId);
  }, meetingDuration);

  console.log(
    `Meeting timer set: ${meetingDuration}ms (ID: ${timerId})`,
  );
  roomTimers.set(roomId, timerId);
  triggerSave();
  console.log(`=== END START MEETING ===\n`);
}

function startVoting(roomId) {
  console.log(`\n=== START VOTING [${roomId}] ===`);
  console.log(`Current phase: ${gameState.getPhase(roomId)}`);
  console.log(
    `Active timers before cleanup: ${roomTimers.has(roomId) ? "YES" : "NO"}`,
  );

  if (roomTimers.has(roomId)) {
    console.log(`Clearing old timer`);
    clearTimeout(roomTimers.get(roomId));
    roomTimers.delete(roomId);
  }

  phaseManager.transitionPhase(roomId, "voting", gameState);

  const state = gameState.getState(roomId);
  const alivePlayers = roomManager
    .getPlayers(roomId)
    .filter((p) => state.aliveStatus[p.id])
    .map((p) => ({ id: p.id, name: p.name }));

  console.log(
    `Alive voters: ${alivePlayers.length} - ${alivePlayers.map((p) => p.name).join(", ")}`,
  );

  LOG.room(roomId, `Voting - ${alivePlayers.length} voters`);

  const roomVotingSettings = roomManager.getSettings(roomId);
  const votingDuration = roomVotingSettings.votingDuration || Constants.VOTING_DURATION;
  state.meeting = null;
  state.phaseTiming = { duration: votingDuration, endsAt: Date.now() + votingDuration };

  io.to(roomId).emit("voting_started", {
    duration: votingDuration,
    players: alivePlayers,
    phase: "voting",
  });

  const timerId = setTimeout(() => {
    console.log(`>>> Voting timer FIRED for room ${roomId}`);
    endVoting(roomId);
  }, votingDuration);

  console.log(
    `Voting timer set: ${votingDuration}ms (ID: ${timerId})`,
  );
  roomTimers.set(roomId, timerId);
  triggerSave();
  console.log(`=== END START VOTING ===\n`);
}

function endVoting(roomId) {
  if (roomTimers.has(roomId)) {
    clearTimeout(roomTimers.get(roomId));
    roomTimers.delete(roomId);
  }
  
  const state = gameState.getState(roomId);
  
  if (state.phase === 'results' || state.phase === 'gameplay') {
    console.log(`Already in ${state.phase}, skipping endVoting`);
    return;
  }
  
  if (state.phase !== 'voting') return;
  
  phaseManager.transitionPhase(roomId, 'results', gameState);
  state.meeting = null;
  state.phaseTiming = { duration: Constants.RESULTS_DURATION, endsAt: Date.now() + Constants.RESULTS_DURATION };
  
  const result = votingSystem.tallyVotes(roomId, state);
  
  let ejectedPlayer = null;
  if (result.ejected) {
    ejectedPlayer = playerManager.getPlayer(result.ejected);
    if (ejectedPlayer) {
      playerManager.setPlayerAlive(ejectedPlayer.id, false);
      gameState.setPlayerAlive(roomId, ejectedPlayer.id, false);
      const es = io.sockets.sockets.get(ejectedPlayer.socketId);
      if (es) { es.emit('you_were_ejected'); es.emit('dead_chat_enabled'); sendPersonalizedDataToPlayer(roomId, ejectedPlayer.id); }
    }
  }
  
  const roomResultSettings = roomManager.getSettings(roomId);
  if (result.ejected) {
    logPublicEvent(roomId, "vote", `${ejectedPlayer?.name || "A player"} was ejected (${ejectedPlayer?.role === "parasite" ? "Parasite" : "Human"})`);
  } else if (result.tie) {
    logPublicEvent(roomId, "vote", "Vote ended in a tie \u2014 no one ejected");
  } else {
    logPublicEvent(roomId, "vote", "No one was ejected");
  }
  io.to(roomId).emit('voting_results', {
    votes: roomResultSettings.anonymousVoting ? null : result.voteCount,
    ejected: result.ejected,
    ejectedName: ejectedPlayer?.name || null,
    wasParasite: ejectedPlayer ? ejectedPlayer.role === 'parasite' : false,
    tie: result.tie,
    skipped: result.skipped,
    duration: Constants.RESULTS_DURATION,
    phase: 'results'
  });
  
  triggerSave();
  
  if (roomTimers.has(roomId)) { clearTimeout(roomTimers.get(roomId)); roomTimers.delete(roomId); }
  
  roomTimers.set(roomId, setTimeout(() => {
    roomTimers.delete(roomId);
    if (!checkGameEnd(roomId)) startGameplayPhase(roomId);
  }, Constants.RESULTS_DURATION));
}

io.on("connection", (socket) => {
  LOG.server(`Connected: ${socket.id}`);

  socket.on("create_room", (data) => {
    try {
      const { playerName } = data;
      eventValidator.validatePlayerName(playerName);
      const cleanPlayerName = playerName.trim();
      const roomId = roomManager.generateRoomId();
      const player = playerManager.createPlayer(socket.id, cleanPlayerName, roomId);
      roomManager.createRoom(roomId, player, data.settings || {});
      gameState.initializeRoom(roomId);
      gameState.setHost(roomId, player.id);
      socket.join(roomId);
      LOG.room(roomId, `Created by ${cleanPlayerName}`);
      socket.emit("room_created", {
        roomId,
        playerId: player.id,
        playerName: player.name,
        hostId: player.id,
        players: roomManager.getPlayers(roomId),
        settings: roomManager.getSettings(roomId),
      });
      io.to(roomId).emit("player_joined", {
        players: roomManager.getPlayers(roomId),
        hostId: roomManager.getHostId(roomId),
      });
      triggerSave();
    } catch (error) {
      LOG.error(error.message);
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("update_room_settings", (data) => {
    try {
      const { roomId, settings } = data || {};
      eventValidator.validateRoomId(roomId);
      if (!roomManager.roomExists(roomId)) throw new Error("Room not found");
      const hostId = roomManager.getHostId(roomId);
      const requester = playerManager.getPlayerBySocket(socket.id);
      if (!requester || requester.id !== hostId)
        throw new Error("Only host can change settings");
      if (gameState.getPhase(roomId) !== "lobby")
        throw new Error("Cannot change settings after game starts");
      const updated = roomManager.updateSettings(roomId, settings || {});
      io.to(roomId).emit("room_settings_updated", { settings: updated });
    } catch (error) {
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("join_room", (data) => {
    try {
      const { playerName } = data;
      const roomId = typeof data.roomId === "string" ? data.roomId.toUpperCase() : data.roomId;
      eventValidator.validatePlayerName(playerName);
      eventValidator.validateRoomId(roomId);
      const cleanPlayerName = playerName.trim();
      if (!roomManager.roomExists(roomId)) throw new Error("Room not found");
      if (roomManager.isRoomFull(roomId)) throw new Error("Room is full");
      if (gameState.getPhase(roomId) !== "lobby")
        throw new Error("Game already started");
      const player = playerManager.createPlayer(socket.id, cleanPlayerName, roomId);
      roomManager.addPlayer(roomId, player);
      socket.join(roomId);
      LOG.join(roomId, cleanPlayerName);
      socket.emit("room_joined", {
        roomId,
        playerId: player.id,
        playerName: player.name,
        hostId: roomManager.getHostId(roomId),
        players: roomManager.getPlayers(roomId),
        settings: roomManager.getSettings(roomId),
      });
      io.to(roomId).emit("player_joined", {
        players: roomManager.getPlayers(roomId),
        hostId: roomManager.getHostId(roomId),
      });
      triggerSave();
    } catch (error) {
      LOG.error(error.message);
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("leave_room", (data) => {
    try {
      const player = playerManager.getPlayerBySocket(socket.id);
      if (!player || !player.roomId) return;
      const roomId = player.roomId;
      if (!roomManager.roomExists(roomId)) return;

      // Deliberate exit is only offered in the lobby UI; guard server-side
      // too so an exit call mid-game can't bypass disconnect/reconnect flow.
      let phase = null;
      try { phase = gameState.getPhase(roomId); } catch (e) { /* room state may already be gone */ }
      if (phase && phase !== "lobby") {
        socket.emit("error", { message: "Cannot leave once the game has started" });
        return;
      }

      socket.leave(roomId);
      roomManager.removePlayer(roomId, player.id);
      playerManager.removePlayer(player.id);
      LOG.leave(roomId, player.name);

      const remaining = roomManager.getPlayerCount(roomId);
      if (remaining === 0) {
        cleanupEmptyRoom(roomId);
      } else {
        io.to(roomId).emit("player_left", {
          playerId: player.id,
          playerName: player.name,
          hostId: roomManager.getHostId(roomId),
          players: roomManager.getPlayers(roomId),
        });
      }

      socket.emit("left_room", { roomId });
      triggerSave();
    } catch (error) {
      LOG.error(error.message);
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("exit_game", (data) => {
    try {
      const { roomId, playerId } = data || {};
      const player = requireSocketPlayer(socket, roomId, playerId);
      const phase = gameState.getPhase(roomId);
      if (phase === "lobby") throw new Error("Use the lobby exit control before the game starts");
      if (phase === "game_over") throw new Error("This mission has already ended");

      socket.leave(roomId);
      permanentlyRemovePlayer(roomId, player, {
        reason: "exit",
        eventName: "player_left",
      });
      chatRateLimits.delete(socket.id);
      actionRateLimits.delete(socket.id);
      socket.emit("left_game", { roomId, permanent: true });
    } catch (error) {
      LOG.error(error.message);
      socket.emit("error", { message: error.message, context: "exit_game" });
    }
  });

  socket.on("start_game", (data) => {
    try {
      const { roomId } = data;
      eventValidator.validateRoomId(roomId);
      const hostId = roomManager.getHostId(roomId);
      if (socket.id !== playerManager.getPlayer(hostId)?.socketId)
        throw new Error("Only host can start");
      const players = roomManager.getPlayers(roomId);
      if (players.length < Constants.MIN_PLAYERS)
        throw new Error(`Need ${Constants.MIN_PLAYERS}+ players`);
      taskCooldowns.set(roomId, new Map());
      moveTimers.set(roomId, new Map());
      const roomSettings = roomManager.getSettings(roomId);
      const assignments = taskSystem.assignRoles(players, roomSettings.parasiteCount, roomSettings.enableRoleVariants);
      assignments.forEach((a) => {
        const p = playerManager.getPlayer(a.playerId);
        if (p) { p.role = a.role; p.variant = a.variant || null; }
      });
      gameState.setPlayerRoles(roomId, assignments);
      roleAbilityState.set(roomId, {
        medicProtectTarget: null,
        medicUsed: false,
        detectiveUsed: false,
        janitorUsed: false,
        cameraCooldowns: {},
        roomVisitLog: {},
      });
      const tasks = taskSystem.generateTasks(assignments, roomSettings.taskCount);
      gameState.setTasks(roomId, tasks);
      phaseManager.transitionPhase(roomId, "role_reveal", gameState);
      const parasiteIds = gameState.getParasiteIds(roomId);
      const parasiteNames = parasiteIds.map(
        (id) => playerManager.getPlayer(id)?.name || "Unknown",
      );
      LOG.room(roomId, `Game started! Parasites: ${parasiteNames.join(", ")}`);
      roomStartTimes.set(roomId, Date.now());
      roomEventLogs.set(roomId, []);
      logPublicEvent(roomId, "start", "Game started");
      shuffle(roomManager.getPlayers(roomId))
        .forEach((player) => {
          const ps = io.sockets.sockets.get(player.socketId);
          if (ps)
            setTimeout(
              () =>
                ps.emit("role_assigned", {
                  role: player.role,
                  variant: player.variant || null,
                  tasks: tasks[player.id] || [],
                  parasiteTeam: player.role === "parasite" ? parasiteNames : [],
                  parasiteIds: player.role === "parasite" ? parasiteIds : [],
                }),
              Math.random() * 2000,
            );
        });
      io.to(roomId).emit("phase_changed", {
        phase: "role_reveal",
        duration: Constants.ROLE_REVEAL_TIME + 2000,
      });
      triggerSave();
      const roleRevealTimer = setTimeout(
        () => {
          roomTimers.delete(roomId);
          if (roomManager.roomExists(roomId) && gameState.getPhase(roomId) === "role_reveal") {
            startGameplayPhase(roomId);
          }
        },
        Constants.ROLE_REVEAL_TIME + 2000,
      );
      roomTimers.set(roomId, roleRevealTimer);
    } catch (error) {
      LOG.error(error.message);
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("move_to_room", (data) => {
    try {
      if (isActionRateLimited(socket.id)) {
        socket.emit("error", { message: "Slow down!" });
        return;
      }
      const { roomId, playerId, targetRoom } = data;
      const player = requireSocketPlayer(socket, roomId, playerId);
      if (!gameState.getState(roomId).aliveStatus[playerId])
        throw new Error("Dead cannot move");
      if (player.currentRoom === targetRoom) {
        socket.emit("error", { message: "Already here!" });
        return;
      }
      eventValidator.validateMove(
        roomId,
        playerId,
        targetRoom,
        gameState,
        roomManager,
        player.currentRoom,
      );
      const mt = moveTimers.get(roomId);
      if (mt && Date.now() - (mt.get(playerId) || 0) < 2000)
        throw new Error("Too fast!");
      interruptPlayerActiveTasks(roomId, playerId, socket, "Movement interrupted the task");
      const fromRoom = player.currentRoom;
      socket.emit("move_started", { to: targetRoom });
      let progress = 0;
      const pi = setInterval(() => {
        progress += 10;
        socket.emit("move_progress_update", {
          progress: Math.min(progress, 100),
        });
        if (progress >= 100) clearInterval(pi);
      }, 200);
      setTimeout(() => {
        clearInterval(pi);
        if (!roomManager.roomExists(roomId)) return;
        const latestState = gameState.getState(roomId);
        if (latestState.phase !== "gameplay" || !latestState.aliveStatus[playerId]) {
          socket.emit("move_completed", { room: player.currentRoom });
          return;
        }
        gameState.updatePlayerRoom(roomId, playerId, targetRoom);
        player.currentRoom = targetRoom;
        const abilityLog = roleAbilityState.get(roomId);
        if (abilityLog) {
          if (!abilityLog.roomVisitLog[targetRoom]) abilityLog.roomVisitLog[targetRoom] = [];
          abilityLog.roomVisitLog[targetRoom].push({ playerName: player.name, time: Date.now() });
          if (abilityLog.roomVisitLog[targetRoom].length > 8) abilityLog.roomVisitLog[targetRoom].shift();
        }
        LOG.move(roomId, player.name, fromRoom, targetRoom);
        socket.emit("room_moved", { playerId, currentRoom: targetRoom });
        socket.emit("move_completed", { room: targetRoom });
        sendPersonalizedRoomData(roomId);
        triggerSave();
        const state = gameState.getState(roomId);
        if (player.role === "human" && state.aliveStatus[playerId]) {
          const ur = state.deadBodies.filter(
            (b) => b.room === targetRoom && !b.reported && !gameState.isBodyDecayed(b),
          );
          if (ur.length > 0) {
            notifyBodyDiscovery(roomId, player, ur[0]);
          }
        }
        if (mt) mt.set(playerId, Date.now());
      }, 2000);
    } catch (error) {
      LOG.error(error.message);
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("vent_move", (data) => {
    try {
      const { roomId, playerId, targetRoom } = data;
      const player = requireSocketPlayer(socket, roomId, playerId);
      if (!player || player.role !== "parasite")
        throw new Error("Only parasites can use vents");
      const state = gameState.getState(roomId);
      if (!state.aliveStatus[playerId]) throw new Error("Dead cannot vent");
      if (state.phase !== "gameplay") throw new Error("Cannot vent now");

      const mapSettings = roomManager.getSettings(roomId);
      const mapDef = Constants.MAPS[mapSettings.mapId] || Constants.MAPS.station_core;
      const vents = mapDef.vents || [];
      const isConnected = vents.some(
        (v) =>
          (v.a === player.currentRoom && v.b === targetRoom) ||
          (v.b === player.currentRoom && v.a === targetRoom),
      );
      if (!isConnected) throw new Error("No vent connection there");

      const mt = moveTimers.get(roomId);
      if (mt && Date.now() - (mt.get(playerId) || 0) < 3000)
        throw new Error("Vent cooling down");

      const fromRoom = player.currentRoom;
      gameState.updatePlayerRoom(roomId, playerId, targetRoom);
      player.currentRoom = targetRoom;
      if (mt) mt.set(playerId, Date.now());

      LOG.move(roomId, player.name + " (vent)", fromRoom, targetRoom);
      logEvent(roomId, "vent", `${player.name} vented from ${fromRoom} to ${targetRoom}`);
      socket.emit("vent_completed", { room: targetRoom });
      socket.emit("room_moved", { playerId, currentRoom: targetRoom });

      roomManager.getPlayers(roomId).forEach((p) => {
        if (
          p.id !== playerId &&
          p.currentRoom === targetRoom &&
          state.aliveStatus[p.id]
        ) {
          const ps = io.sockets.sockets.get(p.socketId);
          if (ps) ps.emit("vent_disturbance", { room: targetRoom, t: elapsedSeconds(roomId) });
        }
      });

      sendPersonalizedRoomData(roomId);
      triggerSave();
    } catch (error) {
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("medic_protect", (data) => {
    try {
      const { roomId, playerId, targetPlayerId } = data;
      const player = requireSocketPlayer(socket, roomId, playerId);
      if (!player || player.variant !== "medic") throw new Error("Only the Medic can do this");
      const state = gameState.getState(roomId);
      if (state.phase !== "gameplay") throw new Error("Cannot protect now");
      if (!state.aliveStatus[playerId]) throw new Error("Dead cannot protect");
      const abilityState = roleAbilityState.get(roomId);
      if (!abilityState) throw new Error("No active game");
      if (abilityState.medicUsed) throw new Error("Protection already used");
      const target = roomManager.getPlayer(roomId, targetPlayerId);
      if (!target || !state.aliveStatus[targetPlayerId]) throw new Error("Invalid target");
      abilityState.medicUsed = true;
      abilityState.medicProtectTarget = targetPlayerId;
      logEvent(roomId, "protect", `${player.name} protected ${target.name}`);
      socket.emit("medic_protect_confirmed", { targetId: targetPlayerId, targetName: target.name });
      triggerSave();
    } catch (error) {
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("inspect_room", (data) => {
    try {
      const { roomId, playerId, targetRoom } = data;
      const player = requireSocketPlayer(socket, roomId, playerId);
      if (!player || player.variant !== "detective") throw new Error("Only the Detective can do this");
      const state = gameState.getState(roomId);
      if (state.phase !== "gameplay") throw new Error("Cannot inspect now");
      if (!state.aliveStatus[playerId]) throw new Error("Dead cannot inspect");
      const abilityState = roleAbilityState.get(roomId);
      if (!abilityState) throw new Error("No active game");
      if (abilityState.detectiveUsed) throw new Error("Inspection already used");
      const mapId = roomManager.getSettings(roomId).mapId || "station_core";
      const map = Constants.MAPS[mapId] || Constants.MAPS.station_core;
      if (!map.rooms.includes(targetRoom)) throw new Error("Invalid room");
      abilityState.detectiveUsed = true;
      const log = (abilityState.roomVisitLog[targetRoom] || []).slice(-6);
      const inspection = logEvent(roomId, "inspect", `${player.name} inspected ${targetRoom}`);
      socket.emit("inspect_room_result", {
        room: targetRoom,
        t: inspection.t,
        visits: log.map((v) => ({ playerName: v.playerName, secondsAgo: Math.round((Date.now() - v.time) / 1000) })),
      });
      triggerSave();
    } catch (error) {
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("use_camera", (data) => {
    try {
      const { roomId, playerId, targetRoom } = data;
      const player = requireSocketPlayer(socket, roomId, playerId);
      if (!player || player.role !== "human") throw new Error("Only humans can use cameras");
      const state = gameState.getState(roomId);
      if (state.phase !== "gameplay") throw new Error("Cannot use cameras now");
      if (!state.aliveStatus[playerId]) throw new Error("Dead cannot use cameras");
      if (player.currentRoom !== "Security") throw new Error("Must be in Security to use cameras");
      const abilityState = roleAbilityState.get(roomId);
      if (!abilityState) throw new Error("No active game");
      const now = Date.now();
      if (!abilityState.cameraCooldowns) abilityState.cameraCooldowns = {};
      const lastCameraUse = abilityState.cameraCooldowns[playerId] || 0;
      if (now - lastCameraUse < Constants.CAMERA_COOLDOWN) {
        const secs = Math.ceil((Constants.CAMERA_COOLDOWN - (now - lastCameraUse)) / 1000);
        throw new Error(`Camera on cooldown (${secs}s)`);
      }
      const mapId = roomManager.getSettings(roomId).mapId || "station_core";
      const map = Constants.MAPS[mapId] || Constants.MAPS.station_core;
      if (!map.rooms.includes(targetRoom)) throw new Error("Invalid room");
      abilityState.cameraCooldowns[playerId] = now;
      const log = (abilityState.roomVisitLog[targetRoom] || []).slice(-5);
      const cameraUse = logEvent(roomId, "camera", `${player.name} checked cameras for ${targetRoom}`);
      socket.emit("camera_result", {
        room: targetRoom,
        t: cameraUse.t,
        cooldownSeconds: Math.ceil(Constants.CAMERA_COOLDOWN / 1000),
        visits: log.map((v) => ({ playerName: v.playerName, secondsAgo: Math.round((now - v.time) / 1000) })),
      });
      triggerSave();
    } catch (error) {
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("clean_body", (data) => {
    try {
      const { roomId, playerId, bodyId } = data;
      const player = requireSocketPlayer(socket, roomId, playerId);
      if (!player || player.role !== "parasite") throw new Error("Only parasites can clean bodies");
      if (player.variant !== "janitor") throw new Error("Only the Janitor can clean bodies");
      const state = gameState.getState(roomId);
      if (state.phase !== "gameplay") throw new Error("Cannot clean now");
      if (!state.aliveStatus[playerId]) throw new Error("Dead cannot clean");
      const abilityState = roleAbilityState.get(roomId);
      if (!abilityState) throw new Error("No active game");
      if (abilityState.janitorUsed) throw new Error("Already used body cleanup");
      const body = state.deadBodies.find((b) => b.bodyId === bodyId);
      if (!body) throw new Error("Body not found");
      if (body.reported) throw new Error("Cannot clean reported bodies");
      if (body.room !== player.currentRoom) throw new Error("Must be in the same room as the body");
      abilityState.janitorUsed = true;
      const bodyIdx = state.deadBodies.indexOf(body);
      if (bodyIdx !== -1) state.deadBodies.splice(bodyIdx, 1);
      clearBodyDecayTimer(roomId, bodyId);
      const cleanup = logEvent(roomId, "cleanup", `${player.name} cleaned ${body.playerName}'s body in ${body.room}`);
      socket.emit("body_cleaned", { bodyId, room: body.room, cleanedBy: player.name, cleanedById: playerId, t: cleanup.t });
      sendPersonalizedRoomData(roomId);
      triggerSave();
    } catch (error) {
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("kill_player", (data) => {
    try {
      if (isActionRateLimited(socket.id)) {
        socket.emit("error", { message: "Slow down!" });
        return;
      }
      const { roomId, playerId, targetPlayerId } = data;
      const player = requireSocketPlayer(socket, roomId, playerId);
      if (!player || player.role !== "parasite")
        throw new Error("Only parasites");
      const state = gameState.getState(roomId);
      if (state.phase !== "gameplay") throw new Error("Cannot kill now");
      const tp = roomManager.getPlayer(roomId, targetPlayerId);
      if (!tp) throw new Error("Target not found");
      if (
        player.currentRoom !==
        tp.currentRoom
      )
        throw new Error("Same room");
      if (!state.aliveStatus[targetPlayerId]) throw new Error("Already dead");
      if (state.parasiteIds.includes(targetPlayerId))
        throw new Error("Cannot kill parasite");
      const now = Date.now();
      const baseCooldownMs = roomManager.getSettings(roomId).killCooldown || Constants.KILL_COOLDOWN;
      const killCooldownMs = player.variant === "alpha" ? Math.round(baseCooldownMs * 0.5) : baseCooldownMs;
      if (
        now - gameState.getKillCooldown(roomId, playerId) <
        killCooldownMs
      )
        throw new Error("Cooldown!");

      const abilityState = roleAbilityState.get(roomId);
      if (abilityState && abilityState.medicProtectTarget === targetPlayerId) {
        gameState.setKillCooldown(roomId, playerId, now);
        abilityState.medicProtectTarget = null;
        LOG.kill(roomId, player.name, tp.name, "BLOCKED by Medic");
        const savedEvent = logEvent(roomId, "save", `${player.name} attacked ${tp.name}, but the Medic shield held`);
        socket.emit("kill_confirmed", {
          targetId: targetPlayerId,
          targetName: tp.name,
          blocked: true,
          cooldownSeconds: Math.round(killCooldownMs / 1000),
        });
        const savedSocket = io.sockets.sockets.get(tp.socketId);
        if (savedSocket) savedSocket.emit("medic_save", { attackerRoom: player.currentRoom, t: savedEvent.t });
        return;
      }

      const tr = tp.currentRoom;
      const targetSocket = io.sockets.sockets.get(tp.socketId);
      if (targetSocket) {
        interruptPlayerActiveTasks(roomId, targetPlayerId, targetSocket, "You were eliminated");
      } else {
        clearPlayerActiveTasks(roomId, targetPlayerId);
      }
      if (tp.role === "human")
        taskSystem.redistributeTasks(
          roomId,
          targetPlayerId,
          gameState,
          io,
          playerManager,
        );
      const body = gameState.killPlayer(roomId, targetPlayerId, playerId, tr);
      scheduleBodyDecay(roomId, body);
      gameState.setKillCooldown(roomId, playerId, now);
      LOG.kill(roomId, player.name, tp.name, tr);
      logEvent(roomId, "kill", `${player.name} killed ${tp.name} in ${tr}`);
      roomManager.getPlayers(roomId).forEach((witness) => {
        if (witness.role === "human" && witness.id !== targetPlayerId && witness.currentRoom === tr && state.aliveStatus[witness.id]) {
          notifyBodyDiscovery(roomId, witness, body);
        }
      });
      socket.emit("kill_confirmed", {
        targetId: targetPlayerId,
        targetName: tp.name,
        cooldownSeconds: Math.round(killCooldownMs / 1000),
      });
      const ts = targetSocket;
      if (ts) {
        ts.emit("you_were_killed");
        ts.emit("dead_chat_enabled");
      }
      state.parasiteIds.forEach((pid) => {
        if (pid !== playerId) {
          const ps = io.sockets.sockets.get(
            playerManager.getPlayer(pid)?.socketId,
          );
          if (ps)
            ps.emit("parasite_kill_update", { victimName: tp.name, room: tr });
        }
      });
      sendPersonalizedRoomData(roomId);
      triggerSave();
      checkGameEnd(roomId);
    } catch (error) {
      LOG.error(error.message);
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("report_body", (data) => {
    try {
      const { roomId, playerId, bodyId } = data;
      const state = gameState.getState(roomId);
      const player = requireSocketPlayer(socket, roomId, playerId);
      if (!state.aliveStatus[playerId]) throw new Error("Dead cannot report");
      const body = state.deadBodies.find((b) => b.bodyId === bodyId);
      if (!body) throw new Error("Body not found");
      if (gameState.isBodyDecayed(body)) throw new Error("Evidence has decayed \u2014 too late to report");
      if (body.reported) throw new Error("Already reported");
      if (body.room !== player.currentRoom) throw new Error("Same room");
      gameState.reportBody(roomId, playerId, bodyId);
      body.reportedBy = playerId;
      LOG.report(roomId, player.name, body.playerName);
      clearBodyDecayTimer(roomId, bodyId);
      logPublicEvent(roomId, "report", `${player.name} reported ${body.playerName}'s body`);
      sendPersonalizedRoomData(roomId);
      triggerSave();
      startMeeting(roomId, playerId, "body_reported");
    } catch (error) {
      LOG.error(error.message);
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("call_emergency", (data) => {
    try {
      const { roomId, playerId } = data;
      const state = gameState.getState(roomId);
      requireSocketPlayer(socket, roomId, playerId);
      if (!state.aliveStatus[playerId]) throw new Error("Dead cannot call");
      if (state.phase !== "gameplay") throw new Error("Not gameplay");
      if (state.emergencyMeetings <= 0) throw new Error("No meetings");
      gameState.useEmergencyMeeting(roomId);
      const callerPlayer = roomManager.getPlayer(roomId, playerId);
      logPublicEvent(roomId, "meeting", `${callerPlayer ? callerPlayer.name : "A player"} called an emergency meeting`);
      triggerSave();
      startMeeting(roomId, playerId, "emergency_called");
    } catch (error) {
      LOG.error(error.message);
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("start_task", (data) => {
    const requestedTaskId = typeof data?.taskId === "string" ? data.taskId : null;
    try {
      if (isActionRateLimited(socket.id)) {
        const message = "Slow down!";
        socket.emit("task_start_failed", { taskId: requestedTaskId, message });
        socket.emit("error", { message });
        return;
      }
      const { roomId, playerId, taskId } = data;
      const player = requireSocketPlayer(socket, roomId, playerId);
      if (!player || player.role !== "human") throw new Error("Only humans");
      const state = gameState.getState(roomId);
      if (state.phase !== "gameplay") throw new Error("Cannot do tasks now");
      if (!state.aliveStatus[playerId]) throw new Error("Dead");
      const cd = taskCooldowns.get(roomId);
      if (cd && Date.now() - (cd.get(playerId) || 0) < Constants.TASK_COOLDOWN)
        throw new Error("Cooldown");
      const pt = state.tasks[playerId] || [];
      const task = pt.find((t) => t.id === taskId);
      if (!task) throw new Error("Task not found");
      if ((state.completedTasks[playerId] || []).includes(taskId))
        throw new Error("Task already completed");
      if (task.room && player.currentRoom !== task.room)
        throw new Error("Wrong room");
      if (state.activeSabotage?.type === "lights" && Math.random() < 0.5)
        throw new Error("Too dark!");
      const taskKey = `${roomId}:${playerId}:${taskId}`;
      if (activeTaskHandles.has(taskKey)) throw new Error("Task already in progress");
      if (getActiveTaskId(roomId, playerId)) throw new Error("Finish your current task first");
      socket.emit("task_started", {
        taskId,
        taskName: task.name,
      });
      io.to(roomId).emit("player_doing_task", {
        playerId,
        playerName: player.name,
        room: player.currentRoom,
      });
      // Completion is deliberately driven by the minigame success event. A
      // task must never finish merely because it has been open for a while.
      activeTaskHandles.set(taskKey, { startedAt: Date.now() });
    } catch (error) {
      LOG.error(error.message);
      socket.emit("task_start_failed", { taskId: requestedTaskId, message: error.message });
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("submit_task_early", (data) => {
    try {
      const { roomId, playerId, taskId } = data;
      const player = requireSocketPlayer(socket, roomId, playerId);
      if (!player || player.role !== "human") throw new Error("Only humans");
      const state = gameState.getState(roomId);
      if (state.phase !== "gameplay") throw new Error("Cannot do tasks now");
      if (!state.aliveStatus[playerId]) throw new Error("Dead");
      const pt = state.tasks[playerId] || [];
      const task = pt.find((t) => t.id === taskId);
      if (!task) throw new Error("Task not found");
      if ((state.completedTasks[playerId] || []).includes(taskId))
        throw new Error("Task already completed");
      if (task.room && player.currentRoom !== task.room) throw new Error("Wrong room");
      const key = `${roomId}:${playerId}:${taskId}`;
      if (!activeTaskHandles.has(key)) throw new Error("Task not in progress");
      const cd = taskCooldowns.get(roomId);
      if (!finishTaskCompletion(roomId, playerId, taskId, socket, player, task, cd, state))
        throw new Error("Task not in progress");
    } catch (error) {
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("cancel_task", (data) => {
    try {
      const { roomId, playerId, taskId } = data || {};
      const player = requireSocketPlayer(socket, roomId, playerId);
      if (!player || player.role !== "human") throw new Error("Only humans");
      const state = gameState.getState(roomId);
      const task = (state.tasks[playerId] || []).find((item) => item.id === taskId);
      if (!task) throw new Error("Task not found");
      if (!interruptActiveTask(roomId, playerId, taskId, socket, "Task cancelled"))
        throw new Error("Task not in progress");
    } catch (error) {
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("fix_sabotage", (data) => {
    try {
      const { roomId, playerId, sabotageType } = data;
      const player = requireSocketPlayer(socket, roomId, playerId);
      if (!player || player.role !== "human") throw new Error("Only humans");
      const state = gameState.getState(roomId);
      if (!state.aliveStatus[playerId]) throw new Error("Dead");
      if (state.phase !== "gameplay") throw new Error("Cannot fix sabotage now");
      if (!state.activeSabotage || state.activeSabotage.type !== sabotageType)
        throw new Error("No sabotage");
      const req = {
        lights: "Lab",
        reactor: "Reactor",
        doors: "Security",
        comms: "Communications",
      }[sabotageType];
      if (player.currentRoom !== req) throw new Error(`Go to ${req}`);
      socket.emit("fix_progress_start", { sabotageType });
      const fixDuration = player.variant === "engineer" ? 2000 : 4000;
      let p = 0;
      const stepMs = fixDuration / 4;
      const pi = setInterval(() => {
        p += 25;
        socket.emit("fix_progress_update", { progress: Math.min(p, 100) });
        if (p >= 100) clearInterval(pi);
      }, stepMs);
      setTimeout(() => {
        clearInterval(pi);
        if (!roomManager.roomExists(roomId)) return;
        if (state.phase !== "gameplay" || !state.aliveStatus[playerId]) {
          socket.emit("error", { message: "Fix interrupted" });
          return;
        }
        sabotageSystem.clearSabotage(
          roomId,
          sabotageType,
          gameState,
          io,
          reactorTimers,
        );
        socket.emit("fix_completed", { sabotageType });
        logPublicEvent(roomId, "sabotage", `${sabotageType} sabotage fixed by ${player.name}`);
        io.to(roomId).emit("sabotage_fixed", {
          sabotageType,
          fixedBy: player.name,
        });
        triggerSave();
      }, fixDuration);
    } catch (error) {
      LOG.error(error.message);
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("trigger_sabotage", (data) => {
    try {
      const { roomId, playerId, sabotageType } = data;
      const player = requireSocketPlayer(socket, roomId, playerId);
      if (!player || player.role !== "parasite")
        throw new Error("Only parasites");
      const state = gameState.getState(roomId);
      if (!state.aliveStatus[playerId]) throw new Error("Dead");
      if (state.phase !== "gameplay") throw new Error("Cannot sabotage now");
      LOG.sabotage(roomId, sabotageType, player.name);
      logEvent(roomId, "sabotage", `${player.name} triggered ${sabotageType} sabotage`);
      emitClue(roomId, "sabotage", `${sabotageType} sabotage triggered`);
      sabotageSystem.triggerSabotage(
        roomId,
        sabotageType,
        gameState,
        io,
        reactorTimers,
        () => endGame(roomId, "parasites", "Reactor exploded!"),
      );
      triggerSave();
    } catch (error) {
      LOG.error(error.message);
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("chat_message", (data) => {
    try {
      const { roomId, playerId, message, clientMessageId } = data || {};
      const cleanMessage = normalizeMessage(message);
      const safeClientMessageId = normalizeClientMessageId(clientMessageId);
      if (!cleanMessage) return;
      if (isRateLimited(socket.id)) {
        emitChatError(socket, "You're sending messages too fast.", safeClientMessageId);
        return;
      }
      const player = requireSocketPlayer(socket, roomId, playerId);
      const state = gameState.getState(roomId);

      if (!state.aliveStatus[playerId]) {
        emitChatError(socket, "Dead players cannot chat. Use Ghost Chat.", safeClientMessageId);
        return;
      }

      if (state.activeSabotage?.type === "comms") {
        emitChatError(socket, "Comms down!", safeClientMessageId);
        return;
      }

      const phase = gameState.getPhase(roomId);
      if (phase !== "gameplay" && phase !== "meeting" && phase !== "voting") {
        emitChatError(socket, "Crew communications are unavailable until the round begins.", safeClientMessageId);
        return;
      }

      const deliveryCount = emitCrewChat(roomId, state, {
        playerId,
        playerName: player.name,
        message: cleanMessage,
        clientMessageId: safeClientMessageId,
        timestamp: Date.now(),
      });
      if (!deliveryCount) {
        emitChatError(socket, "No crew channel recipients are available.", safeClientMessageId);
        return;
      }
      socket.emit("chat_delivered", {
        clientMessageId: safeClientMessageId,
        recipientCount: deliveryCount,
      });
    } catch (error) {
      emitChatError(socket, error.message, data?.clientMessageId);
    }
  });

  socket.on("dead_chat_message", (data) => {
    try {
      const { roomId, playerId, message, clientMessageId } = data || {};
      const cleanMessage = normalizeMessage(message);
      const safeClientMessageId = normalizeClientMessageId(clientMessageId);
      if (!cleanMessage) return;
      if (isRateLimited(socket.id)) {
        emitChatError(socket, "You're sending messages too fast.", safeClientMessageId);
        return;
      }
      const player = requireSocketPlayer(socket, roomId, playerId);
      const state = gameState.getState(roomId);
      if (state.aliveStatus[playerId]) {
        emitChatError(socket, "Only dead players can use ghost chat.", safeClientMessageId);
        return;
      }
      const cm = {
        playerId,
        playerName: player.name,
        message: cleanMessage,
        clientMessageId: safeClientMessageId,
        timestamp: Date.now(),
      };
      gameState.addDeadChat(roomId, cm);
      roomManager.getPlayers(roomId).forEach((p) => {
        if (!state.aliveStatus[p.id]) {
          const ps = io.sockets.sockets.get(p.socketId);
          if (ps) ps.emit("dead_chat_message", cm);
        }
      });
    } catch (error) {
      emitChatError(socket, error.message, data?.clientMessageId);
    }
  });

  socket.on("submit_vote", (data) => {
    try {
      const { roomId, playerId, votedPlayerId } = data;

      const state = gameState.getState(roomId);
      requireSocketPlayer(socket, roomId, playerId);

      if (!state.aliveStatus[playerId]) {
        socket.emit("error", { message: "Dead players cannot vote!" });
        return;
      }

      if (playerId === votedPlayerId) {
        socket.emit("error", { message: "Cannot vote self" });
        return;
      }

      if (
        votedPlayerId !== "skip" &&
        (!roomManager.getPlayer(roomId, votedPlayerId) ||
          !state.aliveStatus[votedPlayerId])
      ) {
        socket.emit("error", { message: "Invalid vote target" });
        return;
      }

      if (state.phase !== "voting") {
        socket.emit("error", { message: "Voting ended" });
        return;
      }

      if (state.votes[playerId]) {
        socket.emit("error", { message: "Already voted" });
        return;
      }

      votingSystem.castVote(roomId, playerId, votedPlayerId, gameState);
      socket.emit("vote_confirmed");

      const totalAlive = roomManager
        .getPlayers(roomId)
        .filter((p) => state.aliveStatus[p.id]).length;
      const votedCount = Object.keys(state.votes).length;

      io.to(roomId).emit("vote_update", { votedCount, totalAlive });
      triggerSave();

      if (votingSystem.checkAllVoted(roomId, gameState, roomManager)) {
        console.log(`All voted - ending voting early`);
        if (roomTimers.has(roomId)) {
          clearTimeout(roomTimers.get(roomId));
          roomTimers.delete(roomId);
        }
        setTimeout(() => endVoting(roomId), 1000);
      }
    } catch (error) {
      socket.emit("error", { message: error.message });
    }
  });

function finalizeDisconnect(roomId, player) {
  if (!roomManager.roomExists(roomId)) return;
  if (!roomManager.getPlayer(roomId, player.id)) return;

  permanentlyRemovePlayer(roomId, player, {
    reason: "disconnected",
    eventName: "player_disconnected",
  });
}

socket.on("attempt_reconnect", (data) => {
  try {
    const { roomId, playerId } = data || {};
    console.log(`[RECONNECT] attempt: room=${roomId} player=${playerId} socket=${socket.id}`);
    if (!roomId || !playerId || !roomManager.roomExists(roomId)) {
      console.log(`[RECONNECT] failed: room missing or doesn't exist`);
      socket.emit("reconnect_failed", { reason: "Room no longer exists" });
      return;
    }
    const player = roomManager.getPlayer(roomId, playerId);
    if (!player) {
      console.log(`[RECONNECT] failed: player ${playerId} not found in room ${roomId}`);
      socket.emit("reconnect_failed", { reason: "Session expired" });
      return;
    }

    const pending = pendingDisconnects.get(roomId);
    if (pending && pending.has(playerId)) {
      const entry = pending.get(playerId);
      if (entry && entry.timeout) clearTimeout(entry.timeout);
      pending.delete(playerId);
    }

    const dcList = disconnectedPlayers.get(roomId);
    if (dcList) {
      const idx = dcList.findIndex((p) => p.playerId === playerId);
      if (idx !== -1) dcList.splice(idx, 1);
    }

    playerManager.rebindSocket(playerId, socket.id);
    player.socketId = socket.id;
    socket.join(roomId);

    let state;
    try {
      state = gameState.getState(roomId);
    } catch (e) {
      console.error(`[RECONNECT] gameState missing for room ${roomId}, reconstructing`);
      gameState.initializeRoom(roomId);
      state = gameState.getState(roomId);
      state.hostId = roomManager.getHostId(roomId);
    }
    const role = state.players[playerId]?.role || null;
    const roomMapSettings = roomManager.getSettings(roomId);
    const mapDef = Constants.MAPS[roomMapSettings.mapId] || Constants.MAPS.station_core;
    const abilityState = roleAbilityState.get(roomId) || {};
    const lastCameraUse = abilityState.cameraCooldowns?.[playerId] || 0;
    const cameraCooldownRemaining = Math.max(0, Math.ceil(
      (Constants.CAMERA_COOLDOWN - (Date.now() - lastCameraUse)) / 1000,
    ));
    const activePlayers = roomManager
      .getPlayers(roomId)
      .filter((candidate) => state.aliveStatus[candidate.id])
      .map((candidate) => ({ id: candidate.id, name: candidate.name }));
    const timing = state.phaseTiming || null;
    const remainingMs = timing && Number.isFinite(Number(timing.endsAt))
      ? Math.max(0, Number(timing.endsAt) - Date.now())
      : null;
    const meeting = state.phase === "meeting"
      ? {
          ...(state.meeting || {}),
          duration: timing?.duration || roomMapSettings.meetingDuration || Constants.MEETING_DURATION,
          remainingMs,
        }
      : null;
    const voting = state.phase === "voting"
      ? {
          players: activePlayers,
          votedCount: Object.keys(state.votes || {}).length,
          totalAlive: activePlayers.length,
          hasVoted: !!state.votes?.[playerId],
          duration: timing?.duration || roomMapSettings.votingDuration || Constants.VOTING_DURATION,
          remainingMs,
        }
      : null;

    socket.emit("reconnect_success", {
      roomId,
      playerId,
      phase: state.phase,
      hostId: roomManager.getHostId(roomId),
      players: roomManager.getPlayers(roomId),
      role,
      variant: player.variant || null,
      currentRoom: gameState.getPlayerRoom(roomId, playerId),
      tasks: gameState.getPlayerTasks(roomId, playerId),
      completedTasks: state.completedTasks[playerId] || [],
      isAlive: !!state.aliveStatus[playerId],
      activeSabotage: state.activeSabotage,
      parasiteIds: state.parasiteIds,
      doors: state.doors || {},
      map: { id: roomMapSettings.mapId || "station_core", name: mapDef.name, adjacency: mapDef.adjacency, vents: mapDef.vents },
      killCooldownMax: roomManager.getSettings(roomId).killCooldown || Constants.KILL_COOLDOWN,
      abilityUsed: {
        medic: !!abilityState.medicUsed,
        detective: !!abilityState.detectiveUsed,
        janitor: !!abilityState.janitorUsed,
      },
      cameraCooldownRemaining,
      meeting,
      voting,
    });

    io.to(roomId).emit("player_reconnected", {
      playerId,
      playerName: player.name,
      players: roomManager.getPlayers(roomId),
    });

    console.log(`[RECONNECT] success: ${player.name} in ${roomId} (phase=${state.phase})`);
    LOG.join(roomId, player.name + " (reconnected)");
    triggerSave();
  } catch (e) {
    console.error('[RECONNECT] error:', e);
    socket.emit("reconnect_failed", { reason: "Reconnect error" });
  }
});

socket.on('disconnect', () => {
    chatRateLimits.delete(socket.id);
    actionRateLimits.delete(socket.id);
    try {
      const player = playerManager.getPlayerBySocket(socket.id);
      if (!player || !player.roomId || !roomManager.roomExists(player.roomId)) return;
      const roomId = player.roomId;

      let state;
      try {
        state = gameState.getState(roomId);
      } catch (e) {
        console.error(`[DC] gameState missing for room ${roomId}, forcing finalize`);
        finalizeDisconnect(roomId, player);
        return;
      }

      interruptPlayerActiveTasks(roomId, player.id, socket, "Connection interrupted");
      LOG.leave(roomId, player.name);

      if (state.phase === 'game_over') {
        finalizeDisconnect(roomId, player);
        return;
      }

      if (!disconnectedPlayers.has(roomId)) disconnectedPlayers.set(roomId, []);
      const dcList = disconnectedPlayers.get(roomId);
      if (!dcList.some(p => p.playerId === player.id)) {
        dcList.push({ playerId: player.id, playerName: player.name });
      }

      io.to(roomId).emit('player_disconnected', {
        playerId: player.id, playerName: player.name,
        hostId: roomManager.getHostId(roomId),
        players: roomManager.getPlayers(roomId),
        reconnecting: true,
      });

      if (!pendingDisconnects.has(roomId)) pendingDisconnects.set(roomId, new Map());
      const pendingMap = pendingDisconnects.get(roomId);
      const existing = pendingMap.get(player.id);
      if (existing && existing.timeout) clearTimeout(existing.timeout);
      const timeout = setTimeout(() => {
        finalizeDisconnect(roomId, player);
      }, RECONNECT_GRACE_MS);
      pendingMap.set(player.id, { timeout, disconnectedAt: Date.now() });
      console.log(`[DC] ${player.name} disconnected from ${roomId}, grace timer started`);
    } catch (e) {
      console.error('[DC] disconnect handler error:', e);
    }
  });
});

const PORT = process.env.PORT || 3000;

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const savedData = persistence.load();
if (savedData) {
  const restored = persistence.restore(
    savedData,
    gameState,
    roomManager,
    playerManager,
    roleAbilityState,
    roomEventLogs,
    roomStartTimes,
    sabotageSystem,
    disconnectedPlayers,
    pendingDisconnects,
    RECONNECT_GRACE_MS,
  );
  if (restored) {
    for (const [roomId, state] of gameState.rooms.entries()) {
      (state.deadBodies || []).forEach((body) => scheduleBodyDecay(roomId, body));
    }
  }
}

server.listen(PORT, "0.0.0.0", () => LOG.server(`Running on port ${PORT}`));
