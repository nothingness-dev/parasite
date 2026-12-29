const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");
const { parentPort, workerData } = require("worker_threads");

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
const Visibility = require("./Visibility");
const { validLook, appearance } = require("./core/SuitIdentity");
const Bench = require('./Bench');
const Operations = require('./Operations');
const RoomPaths = require('../public/js/room-paths');
const RoleSpec = require('../public/js/roles-spec');
const StationRules = require('../public/js/station-rules');
const BalanceRules = require('../public/js/balance-rules');
const { serveGamePage } = require('./game-page');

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
app.get(["/", "/index.html"], serveGamePage);
app.use(express.static(path.join(__dirname, "..", "public")));

const gameState = new GameState();
const roomManager = new RoomManager();
const playerManager = new PlayerManager();
const phaseManager = new PhaseManager();
const eventValidator = new EventValidator();
const taskSystem = new TaskSystem();
const sabotageSystem = new SabotageSystem();
const votingSystem = new VotingSystem();
const saveRequests = new Map();
let nextSaveRequest = 0;
const persistence = new PersistenceManager(parentPort
  ? (snapshot, onSaved) => {
      const requestId = onSaved ? ++nextSaveRequest : undefined;
      parentPort.postMessage({ t: "save_state", snapshot, requestId });
      if (onSaved) saveRequests.set(requestId, onSaved);
    }
  : null);
parentPort?.on("message", (message) => {
  if (message?.t !== "state_saved") return;
  const onSaved = saveRequests.get(message.requestId);
  saveRequests.delete(message.requestId);
  onSaved?.(message.saved);
});

const roomTimers = new Map();
const sabotageTimers = new Map();
const roomMoveTimers = new Map();
const disconnectedPlayers = new Map();
const pendingDisconnects = new Map();
const RECONNECT_GRACE_MS = 300000;
const chatRateLimits = new Map();
const roomEventLogs = new Map();
const roomStartTimes = new Map();
const roleAbilityState = new Map();
const activeTaskHandles = new Map();
const bodyDecayTimers = new Map();
const activeTaskAssists = new Map();
const activeRepairs = new Map();
const contaminationTimers = new Map();
const stationEventTimers = new Map();
const stationEventState = new Map();
const stationEventLastEnded = new Map();

function activeStationEventId(roomId) {
  const ev = stationEventState.get(roomId);
  return ev && ev.phase === 'active' ? ev.id : null;
}

function serializeStationEvent(roomId, serverNow = Date.now()) {
  const ev = stationEventState.get(roomId);
  if (!ev) return null;
  return {
    id: ev.id,
    phase: ev.phase,
    label: ev.label,
    tag: ev.tag,
    warningTag: ev.warningTag,
    icon: ev.icon,
    description: ev.description,
    startedAt: ev.startedAt,
    endsAt: ev.endsAt,
    durationMs: ev.durationMs,
    warningMs: ev.warningMs,
    lockedRooms: ev.lockedRooms ? [...ev.lockedRooms] : [],
    serverNow,
    remainingMs: Math.max(0, ev.endsAt - serverNow),
  };
}

function clearStationEventTimers(roomId) {
  const handles = stationEventTimers.get(roomId);
  if (!handles) return;
  if (handles.next) clearTimeout(handles.next);
  if (handles.warn) clearTimeout(handles.warn);
  if (handles.expire) clearTimeout(handles.expire);
  stationEventTimers.delete(roomId);
}

function setStationEventHandle(roomId, key, timer) {
  const handles = stationEventTimers.get(roomId) || {};
  if (handles[key]) clearTimeout(handles[key]);
  handles[key] = timer;
  stationEventTimers.set(roomId, handles);
}

function clearStationEvent(roomId, reason = 'reset', { keepCooldown = true } = {}) {
  clearStationEventTimers(roomId);
  const ev = stationEventState.get(roomId);
  if (!ev) {
    if (!keepCooldown) stationEventLastEnded.delete(roomId);
    return false;
  }
  stationEventState.delete(roomId);
  const state = gameState.hasRoom(roomId) ? gameState.getState(roomId) : null;
  if (state && Array.isArray(ev.lockedRooms) && ev.lockedRooms.length && state.activeSabotage?.type !== 'doors') {
    for (const room of ev.lockedRooms) {
      if (Object.hasOwn(state.doors, room)) gameState.setDoorLocked(roomId, room, false);
    }
  }
  if (keepCooldown && ev.phase === 'active') stationEventLastEnded.set(roomId, Date.now());
  else if (!keepCooldown) stationEventLastEnded.delete(roomId);
  if (state && roomManager.roomExists(roomId)) {
    io.to(roomId).emit('station_event_cleared', {
      id: ev.id,
      reason,
      lockedRooms: ev.lockedRooms ? [...ev.lockedRooms] : [],
      doors: { ...state.doors },
    });
  }
  return true;
}

function scheduleNextStationEvent(roomId, delayOverride = null) {
  if (!roomManager.roomExists(roomId) || !gameState.hasRoom(roomId)) return;
  const settings = roomManager.getSettings(roomId);
  if (!settings?.randomEventsEnabled) return;
  const state = gameState.getState(roomId);
  if (state.phase !== 'gameplay' || stationEventState.has(roomId)) return;
  const lastEnded = stationEventLastEnded.get(roomId) || 0;
  const waitCooldown = Math.max(0, lastEnded + StationRules.EVENT_DEFAULTS.cooldownMs - Date.now());
  const baseDelay = Number.isFinite(delayOverride) ? Math.max(0, delayOverride) : StationRules.EVENT_DEFAULTS.intervalMs;
  const delay = Math.max(baseDelay, waitCooldown);
  const timer = setTimeout(() => {
    const handles = stationEventTimers.get(roomId);
    if (handles?.next === timer) handles.next = null;
    if (!roomManager.roomExists(roomId) || !gameState.hasRoom(roomId)) return;
    if (!roomManager.getSettings(roomId)?.randomEventsEnabled) return;
    const cur = gameState.getState(roomId);
    if (cur.phase !== 'gameplay' || stationEventState.has(roomId)) return;
    const mapId = roomManager.getSettings(roomId)?.mapId || 'station_core';
    const eligible = StationRules.listRandomEvents().filter((spec) => {
      if (spec.id === 'voltage_dip' && mapId !== 'outpost_ring') return false;
      return StationRules.canCombine(cur.activeSabotage?.type, null, spec.id);
    });
    if (!eligible.length) {
      scheduleNextStationEvent(roomId, Math.max(500, StationRules.EVENT_DEFAULTS.intervalMs));
      return;
    }
    const chosen = eligible[Math.floor(Math.random() * eligible.length)];
    triggerStationEventWarning(roomId, chosen.id);
  }, delay);
  setStationEventHandle(roomId, 'next', timer);
}

function triggerStationEventWarning(roomId, eventId) {
  if (!roomManager.roomExists(roomId) || !gameState.hasRoom(roomId)) return false;
  if (!roomManager.getSettings(roomId)?.randomEventsEnabled) return false;
  const state = gameState.getState(roomId);
  if (state.phase !== 'gameplay' || stationEventState.has(roomId)) return false;
  const spec = StationRules.getEventSpec(eventId);
  if (!spec || !StationRules.canCombine(state.activeSabotage?.type, null, spec.id)) return false;
  const now = Date.now();
  const endsAt = now + spec.warningMs;
  const ev = {
    id: spec.id,
    phase: 'warning',
    label: spec.label,
    tag: spec.tag,
    warningTag: spec.warningTag,
    icon: spec.icon,
    description: spec.description,
    warningMs: spec.warningMs,
    durationMs: spec.durationMs,
    startedAt: now,
    endsAt,
    lockedRooms: [],
  };
  stationEventState.set(roomId, ev);
  io.to(roomId).emit('station_event_warning', serializeStationEvent(roomId, now));
  const timer = setTimeout(() => {
    const handles = stationEventTimers.get(roomId);
    if (handles?.warn === timer) handles.warn = null;
    if (stationEventState.get(roomId) !== ev) return;
    activateStationEvent(roomId, ev.id);
  }, spec.warningMs);
  setStationEventHandle(roomId, 'warn', timer);
  return true;
}

function activateStationEvent(roomId, eventId) {
  if (!roomManager.roomExists(roomId) || !gameState.hasRoom(roomId)) {
    clearStationEventTimers(roomId);
    stationEventState.delete(roomId);
    return false;
  }
  const state = gameState.getState(roomId);
  const spec = StationRules.getEventSpec(eventId);
  if (
    !roomManager.getSettings(roomId)?.randomEventsEnabled ||
    state.phase !== 'gameplay' ||
    !spec ||
    !StationRules.canCombine(state.activeSabotage?.type, null, spec.id)
  ) {
    clearStationEvent(roomId, 'preempted', { keepCooldown: false });
    return false;
  }
  let lockedRooms = [];
  if (spec.id === 'bulkhead_drill') {
    const mapId = roomManager.getSettings(roomId)?.mapId || 'station_core';
    const mapDef = Constants.MAPS[mapId] || Constants.MAPS.station_core;
    const crewRooms = Object.entries(state.players)
      .filter(([id, p]) => state.aliveStatus[id] && p.role === 'human')
      .map(([id, p]) => state.roomMoves[id]?.targetRoom || p.currentRoom);
    const alreadyLocked = Object.keys(state.doors).filter((r) => state.doors[r]);
    const excludedEdges = StationRules.isSystemAffected(state.activeSabotage?.type, null, 'outpost_bridge')
      ? [['Security', 'Communications']]
      : [];
    lockedRooms = StationRules.selectLockableRooms({
      map: mapDef,
      crewRooms,
      repairTarget: 'Security',
      maxLocks: spec.maxLocks || 1,
      blockedRooms: alreadyLocked,
      excludedEdges,
      requireAllCrew: true,
      avoidOccupied: true,
    });
    if (!lockedRooms.length) {
      clearStationEvent(roomId, 'skipped', { keepCooldown: true });
      scheduleNextStationEvent(roomId);
      return false;
    }
    for (const room of lockedRooms) gameState.setDoorLocked(roomId, room, true);
  }
  const now = Date.now();
  const endsAt = now + spec.durationMs;
  const ev = {
    id: spec.id,
    phase: 'active',
    label: spec.label,
    tag: spec.tag,
    warningTag: spec.warningTag,
    icon: spec.icon,
    description: spec.description,
    warningMs: spec.warningMs,
    durationMs: spec.durationMs,
    startedAt: now,
    endsAt,
    lockedRooms,
  };
  stationEventState.set(roomId, ev);
  io.to(roomId).emit('station_event_started', {
    ...serializeStationEvent(roomId, now),
    doors: { ...state.doors },
  });
  const timer = setTimeout(() => {
    const handles = stationEventTimers.get(roomId);
    if (handles?.expire === timer) handles.expire = null;
    if (stationEventState.get(roomId) !== ev) return;
    clearStationEvent(roomId, 'expired', { keepCooldown: true });
    scheduleNextStationEvent(roomId);
  }, spec.durationMs);
  setStationEventHandle(roomId, 'expire', timer);
  return true;
}

function clearContaminationTimers(roomId, room = null) {
  for (const [key, timer] of contaminationTimers) {
    if (!key.startsWith(`${roomId}:`)) continue;
    if (room && key !== `${roomId}:${room}`) continue;
    clearTimeout(timer);
    contaminationTimers.delete(key);
  }
}

function sanitizeContamination(abilityState) {
  const out = {};
  const map = abilityState?.contamination || {};
  for (const [room, entry] of Object.entries(map)) {
    if (!Constants.ROOMS.includes(room) || !entry || !(entry.level >= 1)) continue;
    const level = Math.min(RoleSpec.EXPERIMENTAL.contaminationMaxLevel, Math.floor(entry.level));
    out[room] = {
      level,
      stage: RoleSpec.EXPERIMENTAL.stages[level] || 'TRACE',
    };
  }
  return out;
}

function pushVisitLog(ability, state, room, entry) {
  if (!ability || !Constants.ROOMS.includes(room) || state.activeSabotage?.type === 'lights') return;
  const roomVisitLog = (ability.roomVisitLog ??= {});
  const visits = (roomVisitLog[room] ??= []);
  visits.push(entry);
  if (visits.length > 8) visits.shift();
}

function formatVisitLog(ability, room, limit, now = Date.now()) {
  return (ability?.roomVisitLog?.[room] || []).slice(-limit).map((v) => ({
    playerName: v.playerName,
    secondsAgo: Math.max(0, Math.round((now - v.time) / 1000)),
    signal: v.spoofed ? 'unstable' : v.signal === 'hatch' ? 'hatch' : 'verified',
  }));
}

function scheduleContaminationStep(roomId, room) {
  const key = `${roomId}:${room}`;
  clearContaminationTimers(roomId, room);
  if (!roomManager.roomExists(roomId) || !gameState.hasRoom(roomId)) return;
  const state = gameState.getState(roomId);
  if (state.phase !== 'gameplay') return;
  const ability = roleAbilityState.get(roomId);
  const entry = ability?.contamination?.[room];
  if (!entry || entry.level < 1 || entry.level >= RoleSpec.EXPERIMENTAL.contaminationMaxLevel) return;
  const timer = setTimeout(() => {
    contaminationTimers.delete(key);
    if (!roomManager.roomExists(roomId) || !gameState.hasRoom(roomId)) return;
    const curState = gameState.getState(roomId);
    if (curState.phase !== 'gameplay') return;
    const curAbility = roleAbilityState.get(roomId);
    const curEntry = curAbility?.contamination?.[room];
    if (!curEntry || curEntry.level >= RoleSpec.EXPERIMENTAL.contaminationMaxLevel) return;
    curEntry.level += 1;
    curEntry.lastEscalatedAt = Date.now();
    const stage = RoleSpec.EXPERIMENTAL.stages[curEntry.level] || 'HAZARD';
    io.to(roomId).emit('contamination_updated', {
      room,
      level: curEntry.level,
      stage,
      contamination: sanitizeContamination(curAbility),
    });
    emitClue(roomId, 'contaminate', `Bio-residue escalating in ${room} (${stage})`);
    triggerSave();
    scheduleContaminationStep(roomId, room);
  }, RoleSpec.EXPERIMENTAL.contaminationStepMs);
  contaminationTimers.set(key, timer);
}
// Helmet, glass, life support, insignia. Never accept arbitrary styles or markup.
function assignSuit(player, look) {
  if (validLook(look)) player.look = look;
}

function publicRoster(roomId) {
  const state=gameState.getState(roomId);
  return roomManager.getPlayers(roomId).map(p=>({id:p.id,name:p.name,...(pendingDisconnects.get(roomId)?.has(p.id)?{disconnected:true}:{}),...appearance(p),isAlive:state.aliveStatus[p.id]??p.isAlive!==false,isHost:p.id===roomManager.getHostId(roomId),...(state.phase==='lobby'?{currentRoom:'Lab',ready:p.ready===true}:{})}));
}

function spatialScene(roomId,player) {return RoomPaths.layout(player.currentRoom,roomManager.getSettings(roomId).mapId);}
function spatialPosition(roomId,player,now=Date.now()) {
  const scene=spatialScene(roomId,player);
  if(player.interiorWalk?.room===player.currentRoom&&RoomPaths.pointValid(scene,player.interiorWalk.to))return RoomPaths.sample(player.interiorWalk,now);
  const ids=Visibility.walkRecipients(gameState.getState(roomId),roomManager.getPlayers(roomId),player).map(p=>p.id);
  return RoomPaths.spawnPositions(scene,ids)[player.id]||RoomPaths.project(scene,{x:600,y:300});
}

function isInTransit(roomId, playerId) {
  return Boolean(gameState.rooms.get(roomId)?.roomMoves[playerId]);
}

function clearPlayerMove(roomId, playerId) {
  const moves = gameState.rooms.get(roomId)?.roomMoves;
  const hadMove = Boolean(moves && Object.hasOwn(moves, playerId));
  if (hadMove) delete moves[playerId];
  const timers = roomMoveTimers.get(roomId);
  const handles = timers?.get(playerId);
  if (handles) {
    clearInterval(handles.intervalId);
    clearTimeout(handles.timeoutId);
    timers.delete(playerId);
    if (timers.size === 0) roomMoveTimers.delete(roomId);
  }
  return hadMove;
}

function clearRoomMoves(roomId) {
  const players = Object.keys(gameState.rooms.get(roomId)?.roomMoves || {});
  for (const playerId of players) clearPlayerMove(roomId, playerId);
  return players.length > 0;
}

function requireSpatialActor(roomId,player,allowBusy=false,actionLabel='interact') {
  const state=gameState.getState(roomId);
  if(!state.aliveStatus[player.id])throw new Error(`Dead cannot ${actionLabel}`);
  if(state.phase!=='gameplay')throw new Error(`Cannot ${actionLabel} during ${String(state.phase||'menu').replaceAll('_',' ')}`);
  if(isInTransit(roomId,player.id))throw new Error('Finish travelling first');
  if(!allowBusy&&(activeRepairs.has(roomId+':'+player.id)||getActiveTaskId(roomId,player.id)||Date.now()<(player.interiorActionUntil||0)))throw new Error('Finish your current interaction first');
}
function requireSpatialPoint(roomId,player,point,action,allowBusy=false) {
  const labels={kill:'the player',protect:'the player',report:'the body',clean:'the body',task:'the task station',fix:'the repair station',exit:'the exit',vent:'the vent',camera:'the camera console',inspect:'the inspection console',meeting:'the emergency panel',sabotage:'the sabotage console'};
  const verb={kill:'kill',protect:'protect',report:'report',clean:'clean',task:'use tasks',fix:'repair',exit:'move',vent:'vent',camera:'use cameras',inspect:'inspect',meeting:'call',sabotage:'sabotage'}[action]||'interact';
  requireSpatialActor(roomId,player,allowBusy,verb);
  const scene=spatialScene(roomId,player),from=spatialPosition(roomId,player);
  const reach=RoomPaths.REACH[action]||90;
  const label=labels[action]||'the console';
  if(!point)throw new Error(`Target unavailable for ${label}.`);
  const dist=RoomPaths.distance(from,point);
  if(dist>reach)throw new Error(`Out of range for ${label} (${Math.ceil(dist)} / ${reach} units). Move closer.`);
  if(!RoomPaths.segmentClear(scene,from,point,0))throw new Error(`Blocked by equipment or wall. Move into clear view of ${label}.`);
}
function setInteriorPosition(player, position, at) {
  player.interiorWalk = { room: player.currentRoom, to: position, path: [position], startedAt: at, duration: 0 };
}
function freezeSpatialPlayer(roomId,player) {
  const point=spatialPosition(roomId,player),now=Date.now();
  setInteriorPosition(player, point, now);
  Visibility.walkRecipients(gameState.getState(roomId),roomManager.getPlayers(roomId),player).forEach(p=>io.sockets.sockets.get(p.socketId)?.emit('room_walk',{playerId:player.id,...player.interiorWalk,sentAt:now}));
  return point;
}
function bodyPosition(roomId,body) {return body.position||RoomPaths.project(RoomPaths.layout(body.room,roomManager.getSettings(roomId).mapId),{x:RoomPaths.WORLD.width/2,y:RoomPaths.WORLD.height/2});}
function stopRepair(roomId,playerId,message) {
  const key=roomId+':'+playerId,repair=activeRepairs.get(key);if(!repair)return;
  clearInterval(repair.timer);activeRepairs.delete(key);
  const player=roomManager.getPlayer(roomId,playerId);if(player)player.interiorActionUntil=0;
  if(message&&player)io.sockets.sockets.get(player.socketId)?.emit('fix_progress_cancelled',{message});
}

function triggerSave(options) {
  persistence.save(gameState, roomManager, playerManager, roleAbilityState, roomEventLogs, roomStartTimes, sabotageSystem, disconnectedPlayers, pendingDisconnects, options);
}

function roomMovePayload(move) {
  return { to: move.targetRoom, from: move.fromRoom,
    ...(move.passageId?{passageId:move.passageId,lane:move.lane,pad:move.pad,turnAt:move.turnAt,charged:!!move.charged}:{}),
    duration: move.duration, remainingMs: Math.max(0, move.endsAt - Date.now()) };
}

function completeRoomMove(roomId, playerId, move) {
  const state = gameState.rooms.get(roomId);
  if (state?.roomMoves[playerId] !== move) return;

  clearPlayerMove(roomId, playerId);
  const player = roomManager.getPlayer(roomId, playerId);
  if (!player || state.phase !== "gameplay" || !state.aliveStatus[playerId] || player.currentRoom !== move.fromRoom) {
    triggerSave({ immediate: true });
    return;
  }

  const { fromRoom, targetRoom, endsAt } = move;
  if(move.turnAt!=null){
    setInteriorPosition(player,RoomPaths.exitLanding(spatialScene(roomId,player),targetRoom),endsAt);
    state.moveCooldowns[playerId]=endsAt;
    const channel=io.sockets.sockets.get(player.socketId);
    channel?.emit('room_moved',{playerId,currentRoom:fromRoom,interior:{...player.interiorWalk,sentAt:Date.now()}});
    channel?.emit('move_completed',{room:fromRoom,returned:true});
    sendPersonalizedRoomData(roomId);
    triggerSave({immediate:true});
    return;
  }
  gameState.updatePlayerRoom(roomId, playerId, targetRoom);
  player.currentRoom = targetRoom;
  state.moveCooldowns[playerId] = endsAt - (move.charged ? 1000 : 0);
  setInteriorPosition(player, RoomPaths.exitLanding(spatialScene(roomId, player), fromRoom), endsAt);

  const ability = roleAbilityState.get(roomId);
  pushVisitLog(ability, state, targetRoom, { playerName: player.name, time: endsAt });
  LOG.move(roomId, player.name, fromRoom, targetRoom);
  logEvent(roomId, 'move', player.name + ' arrived in ' + targetRoom, targetRoom, player.id, {
    fromRoom,
    participants: [eventActor(player, 'mover')],
  });
  triggerSave({ immediate: true });

  const socket = io.sockets.sockets.get(player.socketId);
  socket?.emit("room_moved", { playerId, currentRoom: targetRoom, interior: { ...player.interiorWalk, sentAt: Date.now() } });
  socket?.emit("move_completed", { room: targetRoom });
  sendPersonalizedRoomData(roomId);
  if (player.role === "human") {
    const body = state.deadBodies.find((item) =>
      item.room === targetRoom && !item.reported && !gameState.isBodyDecayed(item));
    if (body && notifyBodyDiscovery(roomId, player, body)) triggerSave();
  }
}

function scheduleRoomMove(roomId, playerId, move) {
  const remaining = move.endsAt - Date.now();
  if (remaining <= 0) {
    completeRoomMove(roomId, playerId, move);
    return false;
  }

  const intervalId = setInterval(() => {
    const progress = 100 * (1 - Math.max(0, move.endsAt - Date.now()) / move.duration);
    const player = roomManager.getPlayer(roomId, playerId);
    const state=gameState.rooms.get(roomId);
    if(state?.roomMoves[playerId]!==move)return;
    const contacts=Operations.contacts(state,playerId,Date.now(),id=>roomManager.getPlayer(roomId,id)?.name);
    io.sockets.sockets.get(player?.socketId)?.emit("move_progress_update", {
      progress: Math.max(0, Math.round(progress)), passageId:move.passageId, contacts
    });
  }, move.duration / 10);
  const timeoutId = setTimeout(() => completeRoomMove(roomId, playerId, move), remaining);
  const timers = roomMoveTimers.get(roomId) || new Map();
  timers.set(playerId, { intervalId, timeoutId });
  roomMoveTimers.set(roomId, timers);
  return true;
}

function restoreRoomMoves(roomId, state) {
  const mapId = roomManager.getSettings(roomId).mapId;
  const map = Constants.MAPS[mapId] || Constants.MAPS.station_core;
  for (const [playerId, move] of Object.entries(state.roomMoves)) {
    const player = roomManager.getPlayer(roomId, playerId);
    if(player && move?.departure && Number.isFinite(move.departure.x) && Number.isFinite(move.departure.y)){
      move.departure=RoomPaths.project(spatialScene(roomId,player),move.departure);
    }
    if (!player || !state.aliveStatus[playerId] || move?.fromRoom !== player.currentRoom ||
        move?.fromRoom !== state.players[playerId]?.currentRoom ||
        !map.adjacency[player.currentRoom]?.includes(move?.targetRoom) ||
        !Number.isSafeInteger(move.duration) || move.duration <= 0 || !Number.isSafeInteger(move.endsAt) ||
        !RoomPaths.pointValid(spatialScene(roomId, player), move.departure)) {
      if(player && map.rooms.includes(player.currentRoom)){
        const landing=RoomPaths.project(spatialScene(roomId,player),{x:600,y:300});
        setInteriorPosition(player,landing,0);
      }
      clearPlayerMove(roomId, playerId);
      continue;
    }
    setInteriorPosition(player, move.departure, move.endsAt - move.duration);
    scheduleRoomMove(roomId, playerId, move);
  }
}

function emitTaskStationState(roomId, owner, taskId, active) {
  if (!roomManager.roomExists(roomId) || !gameState.hasRoom(roomId) || !owner) return;
  const state = gameState.getState(roomId);
  const now = Date.now();
  const pos = spatialPosition(roomId, owner);
  roomManager.getPlayers(roomId).forEach((other) => {
    if (other.id === owner.id || other.role !== "human" || !state.aliveStatus[other.id]) return;
    if (active && !Visibility.canObserve(state, other, owner.currentRoom, pos, spatialScene(roomId, other), now)) return;
    const os = io.sockets.sockets.get(other.socketId);
    os?.emit("task_station_active", {
      ownerId: owner.id,
      ownerName: owner.name,
      taskId,
      room: owner.currentRoom,
      active: Boolean(active),
    });
  });
}

function clearTaskAssistsFor(roomId, { ownerId = null, taskId = null, helperId = null } = {}) {
  let cleared = 0;
  for (const [key, assist] of activeTaskAssists) {
    if (assist.roomId !== roomId) continue;
    if (helperId && assist.helperId !== helperId) continue;
    if (ownerId && assist.ownerId !== ownerId) continue;
    if (taskId && assist.taskId !== taskId) continue;
    activeTaskAssists.delete(key);
    cleared++;
    const owner = playerManager.getPlayer(assist.ownerId);
    const helper = playerManager.getPlayer(assist.helperId);
    const remaining = [...activeTaskAssists.values()].filter(
      (item) => item.roomId === roomId && item.ownerId === assist.ownerId && item.taskId === assist.taskId,
    );
    const ownerSock = owner ? io.sockets.sockets.get(owner.socketId) : null;
    const helperSock = helper ? io.sockets.sockets.get(helper.socketId) : null;
    helperSock?.emit("task_assist_updated", {
      active: false,
      role: "helper",
      ownerId: assist.ownerId,
      taskId: assist.taskId,
      helpers: remaining.map((item) => item.helperName),
    });
    ownerSock?.emit("task_assist_updated", {
      active: remaining.length > 0,
      role: "owner",
      ownerId: assist.ownerId,
      taskId: assist.taskId,
      helpers: remaining.map((item) => item.helperName),
    });
  }
  return cleared;
}

function clearActiveTask(roomId, playerId, taskId) {
  const key = `${roomId}:${playerId}:${taskId}`;
  const handle = activeTaskHandles.get(key);
  if (!handle) return false;
  if (handle.timeoutId) clearTimeout(handle.timeoutId);
  if (handle.intervalId) clearInterval(handle.intervalId);
  activeTaskHandles.delete(key);
  const owner = playerManager.getPlayer(playerId);
  clearTaskAssistsFor(roomId, { ownerId: playerId, taskId });
  emitTaskStationState(roomId, owner, taskId, false);
  return true;
}

function getActiveTaskId(roomId, playerId) {
  for (const handle of activeTaskHandles.values()) {
    if (handle.roomId === roomId && handle.playerId === playerId) return handle.taskId;
  }
  return null;
}

function interruptPlayerActiveTasks(roomId, playerId, socket, reason) {
  clearTaskAssistsFor(roomId, { helperId: playerId });
  const taskIds = [...activeTaskHandles.values()]
    .filter((handle) => handle.roomId === roomId && handle.playerId === playerId)
    .map((handle) => handle.taskId);
  taskIds.forEach((taskId) => interruptActiveTask(roomId, playerId, taskId, socket, reason));
  return taskIds.length;
}

function interruptRoomActiveTasks(roomId, reason) {
  [...activeRepairs.keys()].filter(key=>key.startsWith(roomId+':')).forEach(key=>stopRepair(roomId,key.slice(roomId.length+1),reason));
  clearTaskAssistsFor(roomId);
  const activeTasks = [...activeTaskHandles.values()]
    .filter((handle) => handle.roomId === roomId)
    .map((handle) => [handle.playerId, handle.taskId]);

  activeTasks.forEach(([playerId, taskId]) => {
    const player = playerManager.getPlayer(playerId);
    const playerSocket = player ? io.sockets.sockets.get(player.socketId) : null;
    if (playerSocket) interruptActiveTask(roomId, playerId, taskId, playerSocket, reason);
    else clearActiveTask(roomId, playerId, taskId);
  });
}

function interruptActiveTask(roomId, playerId, taskId, socket, reason) {
  if (!clearActiveTask(roomId, playerId, taskId)) return false;
  socket?.emit("task_interrupted", { taskId, reason });
  return true;
}

function endGameIfTasksComplete(roomId, state) {
  return resolveMatchOutcome(roomId, { includeTasks: true });
}

function finishTaskCompletion(roomId, playerId, taskId, socket, player, task, state) {
  const hadAssist = [...activeTaskAssists.values()].some(
    (item) => item.roomId === roomId && item.ownerId === playerId && item.taskId === taskId,
  );
  if (!clearActiveTask(roomId, playerId, taskId)) return false;
  delete task.checkpoint;
  if(Operations.collectSample(task,state.tasks[playerId])){
    socket.emit('sample_ready',{taskId,nextId:task.id});
    socket.emit('tasks_updated',{tasks:state.tasks[playerId],completedTasks:state.completedTasks[playerId]||[],role:'human'});
    logEvent(roomId,'task',player.name+' collected a sealed sample', player.currentRoom, player.id, {
      participants: [eventActor(player, 'worker')],
    });
    triggerSave({immediate:true});
    return true;
  }
  taskSystem.completeTask(roomId, playerId, taskId, gameState);
  const hazLevel = roleAbilityState.get(roomId)?.contamination?.[player.currentRoom]?.level || 0;
  const penaltyMs = !hadAssist && hazLevel >= RoleSpec.EXPERIMENTAL.contaminationMaxLevel ? RoleSpec.EXPERIMENTAL.hazardTaskCooldownPenaltyMs : 0;
  state.taskCooldowns[playerId] = hadAssist ? 0 : Date.now() + penaltyMs;
  LOG.task(roomId, player.name, task.name);
  if (state.review?.[player.id]) state.review[player.id].tasks++;
  logEvent(roomId, "task", `${player.name} completed "${task.name}"`, player.currentRoom, player.id, {
    participants: [eventActor(player, 'worker')],
  });
  socket.emit("task_completed", { taskId, taskName: task.name, assisted: hadAssist });
  socket.emit("tasks_updated", {
    tasks: gameState.getPlayerTasks(roomId, playerId),
    completedTasks: state.completedTasks[playerId] || [],
    role: "human",
  });

  triggerSave();
  endGameIfTasksComplete(roomId, state);
  return true;
}

function elapsedSeconds(roomId) {
  const startedAt = roomStartTimes.get(roomId) || Date.now();
  return Math.max(0, Math.round((Date.now() - startedAt) / 1000));
}

function finishSurvival(roomId, state, id) {
  const entry = state.review?.[id];
  if (entry) entry.survival ??= elapsedSeconds(roomId);
}

function captureSuit(roomId, player, body) {
  const seat = player.crewSeat ?? roomManager.getPlayers(roomId).findIndex(p => p.id === player.id);
  const kit = { look: player.look || '0000', seat };
  if (!body) return kit;
  const seed = [...body.bodyId].reduce((n, c) => (31 * n + c.charCodeAt(0)) >>> 0, 0);
  const scene = RoomPaths.layout(body.room, roomManager.getSettings(roomId).mapId);
  const free = dx => RoomPaths.pointValid(scene, { x: body.position.x + dx, y: body.position.y });
  const left = free(-42), right = free(42);
  kit.pose = left && right ? seed % 6 : left || right ? 3 : 2;
  kit.flip = left === right ? Boolean(seed & 8) : left;
  return kit;
}

function eventActor(player, role) {
  if (!player) return null;
  if (typeof player === "string") return { id: player, role };
  return { id: player.id || player.playerId || "", name: player.name || player.playerName || "", role };
}

function normalizeParticipants(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (!item) continue;
    const raw = typeof item === "string" ? { id: item } : item;
    const id = typeof raw.id === "string" && raw.id ? raw.id : "";
    const name = typeof raw.name === "string" && raw.name ? raw.name : "";
    const role = typeof raw.role === "string" && raw.role ? raw.role : "";
    if (!id && !name) continue;
    const key = `${id}:${role}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const entry = {};
    if (id) entry.id = id;
    if (name) entry.name = name;
    if (role) entry.role = role;
    out.push(entry);
  }
  return out;
}

function logEvent(roomId, type, text, room, actorId, meta) {
  if (!roomEventLogs.has(roomId)) roomEventLogs.set(roomId, []);
  const info = meta && typeof meta === "object" ? meta : null;
  const event = { t: elapsedSeconds(roomId), type, text };
  // Only the final review consumes location metadata. Live clues use their own fields.
  const hasRoom = Constants.ROOMS.includes(room);
  const hasFrom = Boolean(info && Constants.ROOMS.includes(info.fromRoom));
  if (hasRoom) event.room = room;
  if (hasFrom) event.fromRoom = info.fromRoom;
  if (hasRoom || hasFrom) event.mapId = roomManager.getSettings(roomId).mapId;
  const events = roomEventLogs.get(roomId);
  event.seq = (events.at(-1)?.seq ?? events.length) + 1;
  const resolvedActor = (info && info.actorId) || actorId;
  if (resolvedActor) event.actorId = resolvedActor;
  const participants = info ? normalizeParticipants(info.participants) : [];
  if (participants.length) event.participants = participants;
  events.push(event);
  if (events.length > 250) events.shift();
  return event;
}

function emitClue(roomId, type, text) {
  const clue = { t: elapsedSeconds(roomId), type, text };
  io.to(roomId).emit("clue_event", clue);
  return clue;
}

function logPublicEvent(roomId, type, truthText, clueText = truthText, room, meta) {
  const event = logEvent(roomId, type, truthText, room, meta?.actorId, meta);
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
    const decayEvent = logEvent(roomId, "evidence", `${currentBody.playerName}'s evidence decayed in ${currentBody.room}`, currentBody.room, null, {
      participants: [eventActor(currentBody, 'victim')],
    });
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
  if (!Visibility.canObserve(gameState.getState(roomId),player,body.room,body.position,spatialScene(roomId,player),Date.now())) return false;
  if ((body.discoveredBy || []).includes(player.id)) return false;
  const playerSocket = io.sockets.sockets.get(player.socketId);
  if (!playerSocket) return false;
  gameState.discoverBody(roomId, player.id, body.bodyId);
  const secondsLeft = Math.max(0, Math.ceil(
    (Constants.BODY_DECAY_MS - (Date.now() - body.timestamp)) / 1000,
  ));
  const discovery = logEvent(roomId, "evidence", `${player.name} discovered ${body.playerName}'s body in ${body.room}`, body.room, player.id, {
    participants: [eventActor(player, 'witness'), eventActor(body, 'victim')],
  });
  playerSocket.emit("body_discovered_in_room", {
    room: body.room,
    bodyId: body.bodyId,
    playerId: body.playerId,
    playerName: body.playerName,
    bodyName: body.playerName,
    kit: body.kit,
    position:body.position||null,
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

const Assembly = require("./core/Assembly");
const { receipts, remember } = require("./core/ChatReceipts");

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

function recordMeetingChat(state, channel, message) {
  if (state.phase !== "meeting") return;
  const meeting = state.meeting ??= {};
  const chat = meeting.chat ??= { crew: [], ghost: [] };
  chat[channel].push(message);
  triggerSave();
}

function serializeVisibleBody(body) {
  return {
    bodyId: body.bodyId,
    playerId: body.playerId,
    playerName: body.playerName,
    room: body.room,
    position: body.position || null,
    reported: !!body.reported,
    evidenceExpiresAt: body.reported ? null : body.timestamp + Constants.BODY_DECAY_MS,
  };
}

function sendPersonalizedRoomData(roomId) {
  const state = gameState.getState(roomId);
  const allPlayers = roomManager.getPlayers(roomId);
  if (allPlayers.length === 0 || !["gameplay","meeting","voting","results"].includes(state.phase)) return;

  Constants.ROOMS.forEach(room=>{
    const occupants=allPlayers.filter(p=>p.currentRoom===room&&state.aliveStatus[p.id]);
    const scene=RoomPaths.layout(room,roomManager.getSettings(roomId).mapId);
    const positions=RoomPaths.spawnPositions(scene,occupants.map(p=>p.id));
    occupants.forEach(p=>{if(p.interiorWalk?.room!==room||!RoomPaths.pointValid(scene,p.interiorWalk.to))p.interiorWalk={room,to:positions[p.id],path:[positions[p.id]],startedAt:0,duration:0};});
  });

  const now=Date.now();
  const mapId=roomManager.getSettings(roomId).mapId;
  const bodySuits = new Map(state.deadBodies.map(body => [body.bodyId, body.kit]));
  const bodies=state.deadBodies.filter(body=>!gameState.isBodyDecayed(body)).map(serializeVisibleBody);
  for (const viewer of allPlayers) {
    const channel=io.sockets.sockets.get(viewer.socketId);
    if(!channel) continue;
    const payload=Visibility.snapshot(state,viewer,allPlayers,bodies,mapId,now);
    payload.bodySuits = Object.fromEntries(payload.visibleBodies.map(b =>
      [b.bodyId, bodySuits.get(b.bodyId)]));
    channel.emit("bodies_update",payload);
    if(state.activeSabotage?.type==="lights" && !payload.isDead && !payload.isParasite){
      for(const body of state.deadBodies){
        if(payload.unreportedInRoom.some(b=>b.bodyId===body.bodyId)) notifyBodyDiscovery(roomId,viewer,body);
      }
    }
  }
}

function sendPersonalizedDataToPlayer(roomId, playerId) {
  const player=playerManager.getPlayer(playerId);
  const playerSocket=io.sockets.sockets.get(player?.socketId);
  if (!playerSocket || gameState.getState(roomId).aliveStatus[playerId]) return;
  sendPersonalizedRoomData(roomId);
  playerSocket.emit("tasks_updated", {
    tasks: [],
    completedTasks: [],
    role: "ghost",
  });
}

function clearPlayerActiveTasks(roomId, playerId) {
  stopRepair(roomId,playerId);
  clearTaskAssistsFor(roomId, { helperId: playerId });
  clearTaskAssistsFor(roomId, { ownerId: playerId });
  for (const [key, handle] of activeTaskHandles) {
    if (handle.roomId !== roomId || handle.playerId !== playerId) continue;
    clearTimeout(handle.timeoutId);
    clearInterval(handle.intervalId);
    activeTaskHandles.delete(key);
  }
}

function clearRoomActiveTasks(roomId) {
  [...activeRepairs.keys()].filter(key=>key.startsWith(roomId+':')).forEach(key=>stopRepair(roomId,key.slice(roomId.length+1),'Interaction ended'));
  clearTaskAssistsFor(roomId);
  for (const [key, handle] of activeTaskHandles) {
    if (handle.roomId !== roomId) continue;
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

function finalizeDisconnect(roomId, player) {
  permanentlyRemovePlayer(roomId, player, {
    reason: "disconnected",
    eventName: "player_disconnected",
  });
}

function scheduleDisconnect(roomId, player, disconnectedAt = Date.now()) {
  const delay = disconnectedAt + RECONNECT_GRACE_MS - Date.now();
  if (delay <= 0) {
    finalizeDisconnect(roomId, player);
    return;
  }
  if (!disconnectedPlayers.has(roomId)) disconnectedPlayers.set(roomId, []);
  const disconnected = disconnectedPlayers.get(roomId);
  if (!disconnected.some(item => item.playerId === player.id)) {
    disconnected.push({ playerId: player.id, playerName: player.name, ...appearance(player) });
  }
  if (!pendingDisconnects.has(roomId)) pendingDisconnects.set(roomId, new Map());
  const pending = pendingDisconnects.get(roomId);
  clearTimeout(pending.get(player.id)?.timeout);
  const timeout = setTimeout(() => {
    if (pending.get(player.id)?.timeout === timeout) finalizeDisconnect(roomId, player);
  }, delay);
  pending.set(player.id, { timeout, disconnectedAt });
}

const lightUpdates=new Map();
function stopSabotageTimer(roomId) {
  clearInterval(lightUpdates.get(roomId));
  lightUpdates.delete(roomId);
  clearTimeout(sabotageTimers.get(roomId));
  sabotageTimers.delete(roomId);
}

function scheduleSabotageEnd(roomId, state) {
  stopSabotageTimer(roomId);
  const sabotage = state.activeSabotage;
  if (!sabotage || state.phase === "game_over") return;
  const reactor = sabotage.type === "reactor";
  if (reactor && state.phase !== "gameplay") return;

  if (!Number.isFinite(sabotage.endsAt)) {
    const duration = reactor ? Constants.REACTOR_TIMER : Constants.SABOTAGES.find(item => item.type === sabotage.type)?.duration || 0;
    sabotage.endsAt = (Number.isFinite(sabotage.startedAt) ? sabotage.startedAt : Date.now()) + duration;
    triggerSave();
  }

  if(sabotage.type==="lights"){
    sendPersonalizedRoomData(roomId);
    lightUpdates.set(roomId,setInterval(()=>{
      if(state.phase==="gameplay" && state.activeSabotage===sabotage) sendPersonalizedRoomData(roomId);
    },250));
  }
  const expire = () => {
    if (!gameState.hasRoom(roomId) || gameState.getState(roomId) !== state || state.activeSabotage !== sabotage) return;
    if (state.phase === "game_over") return;
    if (reactor) {
      io.to(roomId).emit("reactor_exploded");
      endGame(roomId, "parasites", "Reactor exploded!");
    } else {
      stopSabotageTimer(roomId);
      sabotageSystem.clearSabotage(roomId, sabotage.type, gameState, io, { reason: "expired" });
      logEvent(roomId, "sabotage", `${sabotage.type} sabotage expired automatically`);
      if(sabotage.type==="lights")sendPersonalizedRoomData(roomId);
      triggerSave();
    }
  };

  const delay = sabotage.endsAt - Date.now();
  if (delay <= 0) {
    expire();
    return;
  }
  const timer = setTimeout(() => {
    if (sabotageTimers.get(roomId) !== timer) return;
    sabotageTimers.delete(roomId);
    expire();
  }, delay);
  sabotageTimers.set(roomId, timer);
}

function cleanupEmptyRoom(roomId) {
  if (roomTimers.has(roomId)) clearTimeout(roomTimers.get(roomId));
  stopSabotageTimer(roomId);
  roomTimers.delete(roomId);
  clearRoomMoves(roomId);
  clearRoomBodyDecayTimers(roomId);
  clearContaminationTimers(roomId);
  clearStationEventTimers(roomId);
  stationEventState.delete(roomId);
  stationEventLastEnded.delete(roomId);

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

function getVotingPlayers(roomId, state) {
  return roomManager.getPlayers(roomId)
    .filter((player) => state.aliveStatus[player.id])
    .map(({ id, name }) => ({ id, name }));
}

function notifyRosterDeparture(roomId, state, player, reason, eventName) {
  const players = publicRoster(roomId);
  io.to(roomId).emit(eventName, {
    playerId: player.id,
    playerName: player.name,
    hostId: roomManager.getHostId(roomId),
    players,
    reason,
    reconnecting: false,
  });

  if (state.phase !== "meeting" && state.phase !== "voting") return;

  const eligiblePlayers = getVotingPlayers(roomId, state);
  if (state.phase === "voting") {
    const reopenedVoters = votingSystem.discardInvalidVotes(state, eligiblePlayers);
    const votedCount = eligiblePlayers.filter(p => state.votes[p.id]).length;
    io.to(roomId).emit("voting_players_updated", {
      players: eligiblePlayers,
      votedCount,
      totalAlive: eligiblePlayers.length,
    });
    for (const voterId of reopenedVoters) {
      const voter = playerManager.getPlayer(voterId);
      io.sockets.sockets.get(voter?.socketId)?.emit("vote_invalidated");
    }
    schedulePhaseEnd(roomId, state, { allVoted: votingSystem.checkAllVoted(roomId, gameState, roomManager) });
  }

  io.to(roomId).emit("vote_update", {
    votedCount: eligiblePlayers.filter(({ id }) => state.votes[id]).length,
    totalAlive: eligiblePlayers.length,
  });
}

function permanentlyRemovePlayer(roomId, player, { reason, eventName }) {
  if (!roomManager.roomExists(roomId) || !roomManager.getPlayer(roomId, player.id)) return;

  clearPendingDisconnect(roomId, player.id);
  removeDisconnectedPlayer(roomId, player.id);
  clearPlayerActiveTasks(roomId, player.id);
  const canceledMove = clearPlayerMove(roomId, player.id);

  let state;
  try {
    state = gameState.getState(roomId);
  } catch (error) {
    roomManager.removePlayer(roomId, player.id);
    playerManager.removePlayer(player.id);
    if (roomManager.getPlayerCount(roomId) === 0) cleanupEmptyRoom(roomId);
    triggerSave({ immediate: canceledMove });
    return;
  }

  const wasAliveHuman = state.aliveStatus[player.id] && player.role === "human";
  if (wasAliveHuman && state.phase !== "lobby" && state.phase !== "game_over") {
    taskSystem.redistributeTasks(roomId, player.id, gameState, io, playerManager);
  }

  if (state.players[player.id] && reason === "disconnected") {
    Object.assign(state.players[player.id], appearance(player), { disconnected: true });
  }
  gameState.setPlayerAlive(roomId, player.id, false);
  finishSurvival(roomId, state, player.id);
  state.tasks[player.id] = [];
  state.completedTasks[player.id] = [];
  delete state.taskCooldowns[player.id];
  delete state.moveCooldowns[player.id];
  roomManager.removePlayer(roomId, player.id);
  playerManager.removePlayer(player.id);
  state.hostId = roomManager.getHostId(roomId);

  if (roomManager.getPlayerCount(roomId) === 0) {
    cleanupEmptyRoom(roomId);
    triggerSave({ immediate: canceledMove });
    return;
  }

  logPublicEvent(roomId, "exit", `${player.name} ${reason === "exit" ? "exited the mission" : "left the session"}`, undefined, undefined, {
    actorId: player.id,
    participants: [eventActor(player, 'departed')],
  });
  notifyRosterDeparture(roomId, state, player, reason, eventName);
  sendPersonalizedRoomData(roomId);

  if (state.phase !== "lobby" && state.phase !== "game_over") {
    resolveMatchOutcome(roomId, { includeTasks: true });
  }
  triggerSave({ immediate: canceledMove });
}

function resolveMatchOutcome(roomId, { includeTasks = false, now = Date.now() } = {}) {
  if (!gameState.hasRoom(roomId)) return false;
  const state = gameState.getState(roomId);
  if (state.phase === "game_over") return true;

  // 2. Expired reactor meltdown takes precedence over task completion on the same tick.
  const activeSab = state.activeSabotage;
  if (
    state.phase === "gameplay" &&
    activeSab?.type === "reactor" &&
    Number.isFinite(Number(activeSab.endsAt)) &&
    now >= Number(activeSab.endsAt)
  ) {
    io.to(roomId).emit("reactor_exploded");
    return endGame(roomId, "parasites", "Reactor exploded!");
  }

  const allPlayers = roomManager.getPlayers(roomId);
  const alivePlayers = allPlayers.filter((p) => state.aliveStatus[p.id]);
  const aliveParasites = alivePlayers.filter((p) => p.role === "parasite");
  const aliveHumans = alivePlayers.filter((p) => p.role === "human");

  // 3. No living survivors.
  if (aliveParasites.length === 0 && aliveHumans.length === 0) {
    return endGame(roomId, "parasites", "No living crew left");
  }
  // 4. All parasites eliminated.
  if (aliveParasites.length === 0) {
    return endGame(roomId, "humans", "All parasites eliminated");
  }
  // 5. Parasites reach parity or outnumber humans.
  if (aliveParasites.length >= aliveHumans.length) {
    return endGame(roomId, "parasites", "Parasites outnumber humans");
  }
  // 6. All human tasks complete.
  if (includeTasks && taskSystem.checkAllTasksComplete(roomId, state)) {
    return endGame(roomId, "humans", "All tasks done");
  }
  return false;
}

function checkGameEnd(roomId) {
  return resolveMatchOutcome(roomId, { includeTasks: false });
}

// Consent belongs to a connection and a finished state. It is never persisted.
const rematchVotes = new WeakMap();

function updateRematch(roomId, state, requester, accept) {
  if (state.phase !== "game_over" || Date.now() >= state.phaseTiming.endsAt) return;
  const votes = rematchVotes.get(state) || new Set();
  rematchVotes.set(state, votes);
  if (requester) {
    if (accept) votes.add(requester.socketId);
    else votes.delete(requester.socketId);
  }
  const members = roomManager.getPlayers(roomId);
  const online = members.filter(p => io.sockets.sockets.get(p.socketId) &&
    !pendingDisconnects.get(roomId)?.has(p.id));
  const count = online.filter(p => votes.has(p.socketId)).length;
  if (online.length < Constants.MIN_PLAYERS || count !== online.length) {
    for (const p of online) {
      io.sockets.sockets.get(p.socketId).emit("rematch_status", {
        roomId, count, online: online.length, accepted: votes.has(p.socketId),
      });
    }
    return;
  }

  // Preserve transport membership and room affinity, rotate every player ID.
  const settings = roomManager.getSettings(roomId);
  const previousHost = roomManager.getHostId(roomId);
  for (const p of members) playerManager.removePlayer(p.id);
  cleanupEmptyRoom(roomId);
  const crew = online.map(p => {
    const next = playerManager.createPlayer(p.socketId, p.name, roomId);
    assignSuit(next, p.look);
    next.crewSeat = p.crewSeat;
    return next;
  });
  const host = crew[online.findIndex(p => p.id === previousHost)] || crew[0];
  roomManager.createRoom(roomId, host, settings);
  for (const p of crew) if (p !== host) roomManager.addPlayer(roomId, p);
  gameState.initializeRoom(roomId);
  gameState.setHost(roomId, host.id);
  triggerSave({ immediate: true });
  for (const p of crew) {
    io.sockets.sockets.get(p.socketId).emit("rematch_started", {
      roomId, playerId: p.id, playerName: p.name, hostId: host.id,
    });
  }
}

function expireFinishedRoom(roomId) {
  io.to(roomId).emit("rematch_expired");
  for (const player of roomManager.getPlayers(roomId)) {
    io.sockets.sockets.get(player.socketId)?.leave(roomId);
    playerManager.removePlayer(player.id);
  }
  cleanupEmptyRoom(roomId);
  triggerSave();
}

function endGame(roomId, winner, reason) {
  const state = gameState.getState(roomId);
  if (state.phase === "game_over") return false;

  if (roomTimers.has(roomId)) {
    clearTimeout(roomTimers.get(roomId));
    roomTimers.delete(roomId);
  }
  stopSabotageTimer(roomId);
  clearContaminationTimers(roomId);
  clearStationEvent(roomId, "game_over", { keepCooldown: false });
  stationEventLastEnded.delete(roomId);
  const canceledMoves = clearRoomMoves(roomId);
  for(const id of Object.keys(state.players))stopRepair(roomId,id);
  clearRoomBodyDecayTimers(roomId);

  clearTaskAssistsFor(roomId);
  for (const [key, handle] of activeTaskHandles) {
    if (handle.roomId === roomId) {
      clearTimeout(handle.timeoutId);
      clearInterval(handle.intervalId);
      activeTaskHandles.delete(key);
    }
  }

  phaseManager.transitionPhase(roomId, "game_over", gameState);
  state.meeting = null;
  state.activeSabotage = null;
  state.phaseTiming = { duration: RECONNECT_GRACE_MS, endsAt: Date.now() + RECONNECT_GRACE_MS };

  const currentPlayers = roomManager.getPlayers(roomId).map((p) => ({
    id: p.id,
    name: p.name,
    ...appearance(p),
    role: p.role,
    alive: state.aliveStatus[p.id],
    disconnected: Boolean(pendingDisconnects.get(roomId)?.has(p.id))
  }));

  const roomDisconnected = disconnectedPlayers.get(roomId) || [];
  const disconnectedIds = roomDisconnected.map((d) => d.playerId);
  
  roomDisconnected.forEach((d) => {
    if (!currentPlayers.find(p => p.id === d.playerId)) {
      const playerData = state.players[d.playerId] || {};
      currentPlayers.push({
        id: d.playerId,
        name: d.playerName,
        ...appearance(d.crewSeat !== undefined ? d : playerData),
        role: playerData.role || 'human',
        alive: false,
        disconnected: true
      });
    }
  });

  // The round roster preserves cosmetic identity even after a timed-out member leaves.
  for (const [id, record] of Object.entries(state.players)) {
    if (!record.disconnected || currentPlayers.some(p => p.id === id)) continue;
    currentPlayers.push({id, name:record.name, ...appearance(record), role:record.role, alive:false, disconnected:true});
    disconnectedIds.push(id);
  }

  console.log(`[ENDGAME] Final players: ${currentPlayers.map(p => p.name + (p.disconnected ? '(DC)' : '')).join(', ')}`);

  LOG.gameover(roomId, winner, reason);

  for (const player of currentPlayers) {
    finishSurvival(roomId, state, player.id);
    if (state.review?.[player.id]) player.stats = state.review[player.id];
  }
  state.gameOver = {
    winner,
    reason,
    players: currentPlayers,
    disconnectedPlayers: disconnectedIds,
    timeline: (roomEventLogs.get(roomId) || []).slice(),
    phase: "game_over",
  };
  schedulePhaseEnd(roomId, state);

  disconnectedPlayers.delete(roomId);
  roomEventLogs.delete(roomId);
  roomStartTimes.delete(roomId);
  roleAbilityState.delete(roomId);
  triggerSave({ immediate: canceledMoves });
  io.to(roomId).emit("game_over", state.gameOver);
  return true;
}

function startGameplayPhase(roomId) {
  if (gameState.getPhase(roomId) === "role_reveal" && checkGameEnd(roomId)) return;
  if (roomTimers.has(roomId)) {
    clearTimeout(roomTimers.get(roomId));
    roomTimers.delete(roomId);
  }
  stopSabotageTimer(roomId);
  clearStationEvent(roomId, "reset", { keepCooldown: true });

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

  const roster=Object.fromEntries(publicRoster(roomId).map(p=>[p.id,p]));
  for(const member of roomManager.getPlayers(roomId)){
    member.ready=false;
    io.sockets.sockets.get(member.socketId)?.emit("phase_changed", {
      phase: "gameplay",
      roomState: {
        players: roster,
        sabotages: state.sabotages,
        doors: state.doors,
        emergencyMeetings: state.emergencyMeetings,
      },
      contamination: sanitizeContamination(roleAbilityState.get(roomId)),
      stationEvent: null,
      map: {
        id: roomMapSettings.mapId || "station_core",
        name: mapDef.name,
        adjacency: mapDef.adjacency,
        vents: state.parasiteIds.includes(member.id) && state.aliveStatus[member.id] ? mapDef.vents : [],
      },
    });
  }

  sabotageSystem.initializeSabotages(roomId);
  for (const [room, entry] of Object.entries(roleAbilityState.get(roomId)?.contamination || {})) {
    if (entry && entry.level >= 1 && entry.level < RoleSpec.EXPERIMENTAL.contaminationMaxLevel) {
      scheduleContaminationStep(roomId, room);
    }
  }
  scheduleNextStationEvent(roomId);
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

function finishVotingResults(roomId, state) {
  if (!resolveMatchOutcome(roomId, { includeTasks: true })) startGameplayPhase(roomId);
}

function schedulePhaseEnd(roomId, state, { allVoted = false, restoring = false } = {}) {
  const phase = state.phase;
  const complete = {
    role_reveal: startGameplayPhase,
    meeting: startVoting,
    voting: endVoting,
    results: finishVotingResults,
    game_over: expireFinishedRoom,
  }[phase];
  if (!complete) return;

  clearTimeout(roomTimers.get(roomId));
  roomTimers.delete(roomId);
  if (!Number.isFinite(state.phaseTiming?.endsAt)) {
    const settings = roomManager.getSettings(roomId);
    const duration = {
      role_reveal: Constants.ROLE_REVEAL_TIME + 2000,
      meeting: settings.meetingDuration || Constants.MEETING_DURATION,
      voting: settings.votingDuration || Constants.VOTING_DURATION,
      results: Constants.RESULTS_DURATION,
      game_over: RECONNECT_GRACE_MS,
    }[phase];
    state.phaseTiming = { duration, endsAt: Date.now() + duration };
    triggerSave();
  }

  const remaining = state.phaseTiming.endsAt - Date.now();
  if (restoring && remaining <= 0) {
    complete(roomId, state);
    return;
  }
  const delay = Math.max(0, allVoted ? Math.min(1000, remaining) : remaining);
  const timer = setTimeout(() => {
    if (roomTimers.get(roomId) !== timer) return;
    roomTimers.delete(roomId);
    if (!roomManager.roomExists(roomId) || !gameState.hasRoom(roomId)) return;
    if (gameState.getState(roomId) === state && state.phase === phase) complete(roomId, state);
  }, delay);
  roomTimers.set(roomId, timer);
}

function startMeeting(roomId, callerId, reason, scan = null) {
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
  interruptRoomActiveTasks(roomId, "Meeting called");

  phaseManager.transitionPhase(roomId, "meeting", gameState);
  const state = gameState.getState(roomId);
  const canceledMoves = clearRoomMoves(roomId);
  for (const id of Object.keys(state.players)) stopRepair(roomId, id, "Meeting called");
  stopSabotageTimer(roomId);
  clearStationEvent(roomId, "meeting", { keepCooldown: true });
  clearContaminationTimers(roomId);
  gameState.clearVotes(roomId);

  const callerName =
    callerId === "system"
      ? "System"
      : playerManager.getPlayer(callerId)?.name || "Unknown";

  LOG.room(roomId, `Meeting: ${reason}`);

  const roomMeetingSettings = roomManager.getSettings(roomId);
  const meetingDuration = roomMeetingSettings.meetingDuration || Constants.MEETING_DURATION;
  const meetingNow = Date.now();
  state.meeting = { callerId, callerName, reason, scan };
  state.phaseTiming = { duration: meetingDuration, endsAt: meetingNow + meetingDuration };

  schedulePhaseEnd(roomId, state);
  triggerSave({ immediate: canceledMoves });
  io.to(roomId).emit("meeting_started", {
    callerId,
    callerName,
    reason, scan,
    duration: meetingDuration,
    serverNow: meetingNow,
    remainingMs: Math.max(0, state.phaseTiming.endsAt - meetingNow),
    phase: "meeting",
  });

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
  const alivePlayers = getVotingPlayers(roomId, state);

  console.log(
    `Alive voters: ${alivePlayers.length} - ${alivePlayers.map((p) => p.name).join(", ")}`,
  );

  LOG.room(roomId, `Voting - ${alivePlayers.length} voters`);

  const roomVotingSettings = roomManager.getSettings(roomId);
  const votingDuration = roomVotingSettings.votingDuration || Constants.VOTING_DURATION;
  const votingNow = Date.now();
  state.meeting = null;
  state.phaseTiming = { duration: votingDuration, endsAt: votingNow + votingDuration };

  state.ballotId = state.phaseTiming.endsAt;
  io.to(roomId).emit("voting_started", {
    ballotId: state.ballotId,
    duration: votingDuration,
    serverNow: votingNow,
    remainingMs: Math.max(0, state.phaseTiming.endsAt - votingNow),
    players: alivePlayers,
    phase: "voting",
  });

  schedulePhaseEnd(roomId, state);
  triggerSave();
  console.log(`=== END START VOTING ===\n`);
}

function endVoting(roomId, state) {
  votingSystem.discardInvalidVotes(state, getVotingPlayers(roomId, state));
  phaseManager.transitionPhase(roomId, 'results', gameState);
  const resultsNow = Date.now();
  state.meeting = null;
  state.phaseTiming = { duration: Constants.RESULTS_DURATION, endsAt: resultsNow + Constants.RESULTS_DURATION };
  
  const result = votingSystem.tallyVotes(roomId, state);
  
  let ejectedPlayer = null;
  if (result.ejected) {
    ejectedPlayer = playerManager.getPlayer(result.ejected);
    if (ejectedPlayer) {
      finishSurvival(roomId, state, ejectedPlayer.id);
      playerManager.setPlayerAlive(ejectedPlayer.id, false);
      gameState.setPlayerAlive(roomId, ejectedPlayer.id, false);
      const es = io.sockets.sockets.get(ejectedPlayer.socketId);
      if (es) { es.emit('you_were_ejected'); es.emit('dead_chat_enabled'); sendPersonalizedDataToPlayer(roomId, ejectedPlayer.id); }
    }
  }
  
  const roomResultSettings = roomManager.getSettings(roomId);
  const reveal = roomResultSettings.revealEjected !== false && !!ejectedPlayer;
  if (result.ejected) {
    logPublicEvent(
      roomId,
      "vote",
      `${ejectedPlayer?.name || "A player"} was ejected${reveal ? (ejectedPlayer.role === "parasite" ? " (Parasite)" : " (Human)") : ""}`,
      undefined,
      undefined,
      ejectedPlayer ? { participants: [eventActor(ejectedPlayer, 'ejected')] } : undefined,
    );
  } else if (!Object.keys(result.voteCount).length) {
    logPublicEvent(roomId, "vote", "No votes received");
  } else if (result.tie) {
    logPublicEvent(roomId, "vote", "Vote ended in a tie. No one ejected.");
  } else {
    logPublicEvent(roomId, "vote", "No one was ejected");
  }
  if (!roomResultSettings.anonymousVoting && Object.keys(result.voteCount).length) {
    const totals = Object.entries(result.voteCount).map(([id,n]) =>
      (id === 'skip' ? 'Skip' : playerManager.getPlayer(id)?.name || 'Unknown') + ' × ' + n);
    logEvent(roomId, 'vote', totals.join(' · '));
  }
  state.votingResults = {
    votes: roomResultSettings.anonymousVoting ? null : result.voteCount,
    ejected: result.ejected,
    ejectedName: ejectedPlayer?.name || null,
    wasParasite: reveal ? ejectedPlayer.role === 'parasite' : null,
    kit: ejectedPlayer ? captureSuit(roomId, ejectedPlayer) : null,
    noVotes: !Object.keys(result.voteCount).length,
    tie: result.tie,
    skipped: result.skipped,
    duration: Constants.RESULTS_DURATION,
    serverNow: resultsNow,
    remainingMs: Math.max(0, state.phaseTiming.endsAt - resultsNow),
    phase: 'results'
  };
  io.to(roomId).emit('voting_results', state.votingResults);
  schedulePhaseEnd(roomId, state);
  triggerSave();
}

io.on("connection", (socket) => {
  LOG.server(`Connected: ${socket.id}`);

  socket.on("create_room", (data) => {
    try {
      if (playerManager.getPlayerBySocket(socket.id)) throw new Error("Leave your current room first");
      const { playerName } = data && typeof data === "object" ? data : {};
      eventValidator.validatePlayerName(playerName);
      const cleanPlayerName = playerName.trim();
      const roomId = roomManager.generateRoomId();
      const player = playerManager.createPlayer(socket.id, cleanPlayerName, roomId);
      assignSuit(player, data.look);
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
        players: publicRoster(roomId),
        settings: roomManager.getSettings(roomId),
      });
      io.to(roomId).emit("assembly_positions",{roomId,players:Assembly.layout(roomManager.getPlayers(roomId))});
      io.to(roomId).emit("player_joined", {
        players: publicRoster(roomId),
        hostId: roomManager.getHostId(roomId),
      });
      triggerSave();
    } catch (error) {
      LOG.error(error.message);
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("rematch_vote", data => {
    try {
      const {roomId, playerId, accept} = data || {};
      if (typeof accept !== "boolean") return;
      const player = requireSocketPlayer(socket, roomId, playerId);
      updateRematch(roomId, gameState.getState(roomId), player, accept);
    } catch (error) {
      socket.emit("error", {message: error.message});
    }
  });

  socket.on("assembly_view", data => {
    const {roomId,playerId} = data || {};
    try {
      requireSocketPlayer(socket,roomId,playerId);
      if (gameState.getPhase(roomId) !== "lobby" || isRateLimited(socket.id)) return;
      socket.emit("assembly_positions",{roomId,players:Assembly.layout(roomManager.getPlayers(roomId))});
    } catch (error) {
      socket.emit("error",{message:error.message});
    }
  });

  socket.on("assembly_step", data => {
    const {roomId, playerId, direction} = data || {};
    try {
      requireSocketPlayer(socket,roomId,playerId);
      if (gameState.getPhase(roomId) !== "lobby") return;
      const players = Assembly.step(roomManager.getPlayers(roomId),playerId,direction);
      if (!players) return;
      io.to(roomId).emit("assembly_positions",{roomId,players});
    } catch (error) {
      socket.emit("error",{message:error.message});
    }
  });

  socket.on("assembly_suit", data => {
    const {roomId, playerId, look, expectedLook, requestId} = data || {};
    const correlated = typeof requestId === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(requestId);
    const reply = result => { if (correlated) socket.emit("suit_equipped", {...result, requestId}); };
    try {
      const player = requireSocketPlayer(socket, roomId, playerId);
      const member = roomManager.getPlayer(roomId, playerId);
      if (gameState.getPhase(roomId) !== "lobby") throw new Error("Suits can only be equipped in the lobby");
      if (!validLook(look)) throw new Error("Invalid suit recipe");
      if (expectedLook !== undefined && expectedLook !== appearance(member).look) throw new Error("Suit changed; reopen the locker");
      if (isRateLimited(socket.id)) throw new Error("Try again shortly");
      const changed = appearance(member).look !== look;
      assignSuit(player, look);
      assignSuit(member, look);
      // Acknowledge only after the snapshot is written. Legacy clients still receive the roster.
      triggerSave({immediate:true, onSaved:saved => {
        if (roomManager.getPlayer(roomId, playerId) !== member || gameState.getPhase(roomId) !== "lobby") {
          return reply({ok:false, message:"Lobby changed"});
        }
        if (changed) io.to(roomId).emit("crew_readiness", {players:publicRoster(roomId)});
        reply({ok:saved && member.look === look, look:member.look,
          message:saved ? "Suit changed" : "Suit applied in this room but persistence failed"});
      }});
    } catch (error) {
      reply({ok:false, message:error.message});
      if (!correlated) socket.emit("error", {message:error.message});
    }
  });

  socket.on("set_ready", data => {
    try {
      const {roomId, playerId, ready}=data||{};
      requireSocketPlayer(socket,roomId,playerId);
      if(gameState.getPhase(roomId)!=='lobby' || typeof ready!=='boolean')return;
      const member=roomManager.getPlayer(roomId,playerId);
      if(member.ready===ready)return;
      member.ready=ready;
      io.to(roomId).emit("crew_readiness",{players:publicRoster(roomId)});
      triggerSave();
    } catch (error) {
      socket.emit("error",{message:error.message});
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
      triggerSave();
      io.to(roomId).emit("room_settings_updated", { settings: updated });
    } catch (error) {
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("join_room", (data) => {
    try {
      if (playerManager.getPlayerBySocket(socket.id)) throw new Error("Leave your current room first");
      const payload = data && typeof data === "object" ? data : {};
      const { playerName } = payload;
      const roomId = typeof payload.roomId === "string" ? payload.roomId.toUpperCase() : payload.roomId;
      eventValidator.validatePlayerName(playerName);
      eventValidator.validateRoomId(roomId);
      const cleanPlayerName = playerName.trim();
      if (!roomManager.roomExists(roomId)) throw new Error("Room not found");
      if (roomManager.isRoomFull(roomId)) throw new Error("Room is full");
      if (gameState.getPhase(roomId) !== "lobby")
        throw new Error("Game already started");
      const nameKey = cleanPlayerName.toLowerCase();
      if (roomManager.getPlayers(roomId).some(member => member.name.toLowerCase() === nameKey))
        throw new Error("That name is already in use. Choose another crew name.");
      const player = playerManager.createPlayer(socket.id, cleanPlayerName, roomId);
      assignSuit(player, data.look);
      roomManager.addPlayer(roomId, player);
      socket.join(roomId);
      LOG.join(roomId, cleanPlayerName);
      socket.emit("room_joined", {
        roomId,
        playerId: player.id,
        playerName: player.name,
        hostId: roomManager.getHostId(roomId),
        players: publicRoster(roomId),
        settings: roomManager.getSettings(roomId),
      });
      io.to(roomId).emit("assembly_positions",{roomId,players:Assembly.layout(roomManager.getPlayers(roomId))});
      io.to(roomId).emit("player_joined", {
        players: publicRoster(roomId),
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

      let phase = null;
      try { phase = gameState.getPhase(roomId); } catch (e) {  }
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
        const hostId = roomManager.getHostId(roomId);
        try { gameState.getState(roomId).hostId = hostId; } catch (_) {}
        io.to(roomId).emit("assembly_positions", {
          roomId,
          players: Assembly.layout(roomManager.getPlayers(roomId)),
        });
        io.to(roomId).emit("player_left", {
          playerId: player.id,
          playerName: player.name,
          hostId,
          players: publicRoster(roomId),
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
      const { roomId } = data && typeof data === "object" ? data : {};
      eventValidator.validateRoomId(roomId);
      const hostId = roomManager.getHostId(roomId);
      if (socket.id !== playerManager.getPlayer(hostId)?.socketId)
        throw new Error("Only host can start");
      if (gameState.getPhase(roomId) !== "lobby") throw new Error("Round already started");
      const players = roomManager.getPlayers(roomId);
      const roomSettings = roomManager.getSettings(roomId);
      const minimum = Math.max(Constants.MIN_PLAYERS, 2 * (roomSettings.parasiteCount || 0) + 1);
      if (players.length < minimum) throw new Error(`Need ${minimum}+ players`);
      const assignments = taskSystem.assignRoles(players, roomSettings.parasiteCount, roomSettings.enableRoleVariants);
      assignments.forEach((a) => {
        const p = playerManager.getPlayer(a.playerId);
        if (p) { p.role = a.role; p.variant = a.variant || null; }
      });
      gameState.setPlayerRoles(roomId, assignments);
      for (const p of players) Object.assign(gameState.getState(roomId).players[p.id], appearance(p));
      clearContaminationTimers(roomId);
      clearStationEvent(roomId, "reset", { keepCooldown: false });
      stationEventLastEnded.delete(roomId);
      roleAbilityState.set(roomId, {
        medicProtectTarget: null,
        medicUsed: false,
        detectiveUsed: false,
        janitorUsed: false,
        spoofUsed: false,
        lastContaminationAt: 0,
        contamination: {},
        cameraCooldowns: {},
        roomVisitLog: {},
      });
      const tasks = taskSystem.generateTasks(assignments, roomSettings.taskCount);
      // Standard 3+ task shifts include the two-department sample handoff when scan is assigned.
      const effectiveTasks = roomSettings.taskCount || Constants.TASKS_PER_PLAYER;
      if(effectiveTasks>=3)for(const list of Object.values(tasks)){
        const sample=list.find(t=>!t.isFake&&t.minigame==='scan');
        if(sample)Object.assign(sample,{transfer:true,stage:1,name:'Scan sample · then deliver to Lab'});
      }
      gameState.setTasks(roomId, tasks);
      phaseManager.transitionPhase(roomId, "role_reveal", gameState);
      const revealState = gameState.getState(roomId);
      revealState.review = Object.fromEntries(roomManager.getPlayers(roomId).map(p =>
        [p.id, { tasks: 0, reports: 0, saves: 0, sabotages: 0 }]));
      revealState.phaseTiming = { duration: Constants.ROLE_REVEAL_TIME + 2000, endsAt: Date.now() + Constants.ROLE_REVEAL_TIME + 2000 };
      const parasiteIds = gameState.getParasiteIds(roomId);
      const parasiteNames = parasiteIds.map(
        (id) => playerManager.getPlayer(id)?.name || "Unknown",
      );
      LOG.room(roomId, "Game started");
      roomStartTimes.set(roomId, Date.now());
      roomEventLogs.set(roomId, []);
      logPublicEvent(roomId, "start", "Game started");
      shuffle(roomManager.getPlayers(roomId))
        .forEach((player) => {
          const ps = io.sockets.sockets.get(player.socketId);
          if (ps)
            setTimeout(
              () => {
                if (revealState.phase !== "role_reveal" || !gameState.hasRoom(roomId) ||
                    gameState.getState(roomId) !== revealState || player.socketId !== ps.id ||
                    !roomManager.getPlayer(roomId, player.id)) return;
                const now = Date.now();
                ps.emit("role_assigned", {
                  revealId: revealState.phaseTiming.endsAt,
                  serverNow: now,
                  revealRemainingMs: Math.max(0, revealState.phaseTiming.endsAt - now),
                  killCooldown: roomSettings.killCooldown || RoleSpec.DEFAULTS.baseKillCooldownMs,
                  role: player.role,
                  variant: player.variant || null,
                  tasks: tasks[player.id] || [],
                  parasiteTeam: player.role === "parasite" ? parasiteNames : [],
                  parasiteIds: player.role === "parasite" ? parasiteIds : [],
                });
              },
              Math.random() * 2000,
            );
        });
      const revealNow = Date.now();
      io.to(roomId).emit("phase_changed", {
        phase: "role_reveal",
        revealId: revealState.phaseTiming.endsAt,
        duration: revealState.phaseTiming.duration,
        serverNow: revealNow,
        remainingMs: Math.max(0, revealState.phaseTiming.endsAt - revealNow),
      });
      schedulePhaseEnd(roomId, revealState);
      triggerSave();
    } catch (error) {
      LOG.error(error.message);
      socket.emit("error", { message: error.message });
    }
  });

  socket.on('walk_in_room', (data) => {
    try {
      const payload=data&&typeof data==='object'?data:{};
      const {roomId,playerId,point,room,targetPlayerId,requestId,direction}=payload;
      const player=requireSocketPlayer(socket,roomId,playerId);
      const now=Date.now();
      const isStop=Boolean(direction&&Number.isFinite(direction.x)&&Number.isFinite(direction.y)&&direction.x===0&&direction.y===0);
      const canUrgentStop=isStop&&player.interiorWalk?.room===room&&player.interiorWalk.duration>0;
      if(!canUrgentStop&&now-(player.lastInteriorCommandAt||0)<80)throw new Error('Walking commands are too frequent');
      player.lastInteriorCommandAt=now;
      const state=gameState.getState(roomId);
      if(state.phase!=='gameplay'||!state.aliveStatus[playerId]||room!==player.currentRoom
        ||isInTransit(roomId,playerId)||activeRepairs.has(roomId+':'+playerId)||now<(player.interiorActionUntil||0)||getActiveTaskId(roomId,playerId)) throw new Error('Cannot walk now');
      const scene=RoomPaths.layout(room,roomManager.getSettings(roomId).mapId);
      const previous=player.interiorWalk?.room===room?player.interiorWalk:null;
      let positions;
      const spawn=id=>(positions??=RoomPaths.spawnPositions(scene,roomManager.getPlayers(roomId).filter(p=>p.currentRoom===room&&state.aliveStatus[p.id]).map(p=>p.id)))[id];
      const from=previous&&RoomPaths.pointValid(scene,previous.to)?RoomPaths.sample(previous,now):spawn(playerId);
      let destination=point;
      if(targetPlayerId){
        const target=roomManager.getPlayers(roomId).find(p=>p.id===targetPlayerId&&p.currentRoom===room&&state.aliveStatus[p.id]);
        if(!target||target.id===playerId)throw new Error('Player is not available in this room');
        const targetPoint=target.interiorWalk?.room===room&&RoomPaths.pointValid(scene,target.interiorWalk.to)?RoomPaths.sample(target.interiorWalk,now):spawn(target.id);
        const gap=Number.isFinite(payload.gap)?Math.max(40,Math.min(80,payload.gap)):48;
        destination=RoomPaths.approach(scene,from,targetPoint,gap);
      }
      if(!direction&&!RoomPaths.destination(scene,destination))throw new Error('Choose the open floor');
      const continuing=previous&&now<previous.startedAt+previous.duration;
      const interior={room,...(direction
        ? RoomPaths.steer(scene,from,direction,now)
        : RoomPaths.plan(scene,from,destination,now,continuing))};
      player.interiorWalk=interior;
      Visibility.walkRecipients(state,roomManager.getPlayers(roomId),player).forEach(recipient=>{
          io.sockets.sockets.get(recipient.socketId)?.emit('room_walk',{playerId,...interior,sentAt:interior.startedAt,requestId:typeof requestId==='string'?requestId.slice(0,80):undefined});
      });
    }catch(error){socket.emit('room_walk_rejected',{message:error.message,requestId:typeof data?.requestId==='string'?data.requestId.slice(0,80):undefined});}
  });

  socket.on("move_to_room", async (data) => {
    try {
      if (isActionRateLimited(socket.id)) {
        socket.emit("error", { message: "Slow down!" });
        return;
      }
      const { roomId, playerId, targetRoom } = data && typeof data === "object" ? data : {};
      const player = requireSocketPlayer(socket, roomId, playerId);
      const state = gameState.getState(roomId);
      if (state.phase !== "gameplay")
        throw new Error("Cannot move now");
      if (!state.aliveStatus[playerId])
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
      const scene=spatialScene(roomId,player);
      const activeEventId = activeStationEventId(roomId);
      const bridgeOffline = StationRules.isSystemAffected(state.activeSabotage?.type, activeEventId, "outpost_bridge");
      const {duration,blocked}=RoomPaths.passage(scene.mapId,player.currentRoom,targetRoom,state.activeSabotage?.type,bridgeOffline);
      if(blocked)throw new Error(activeEventId === "voltage_dip" ? "Bridge offline during power dip. Take the rim." : "Bridge offline. Take the rim or restore lights in Lab.");
      requireSpatialPoint(roomId,player,RoomPaths.actionPoint(scene,'exit',targetRoom),'exit');
      if (Date.now() - (state.moveCooldowns[playerId] || 0) < 2000)
        throw new Error("Too fast!");
      interruptPlayerActiveTasks(roomId, playerId, socket, "Movement interrupted the task");
      // The active map fixes the crossing time. Saved routes keep their accepted deadline.
      const move = {
        passageId:require('node:crypto').randomUUID(),lane:0,pad:Math.random()<.5?-1:1,
        fromRoom: player.currentRoom,
        departure: freezeSpatialPlayer(roomId, player),
        targetRoom,
        duration,
        endsAt: Date.now() + duration,
      };
      state.roomMoves[playerId] = move;
      const saved = await new Promise(onSaved => triggerSave({ immediate: true, onSaved }));
      if (gameState.rooms.get(roomId)?.roomMoves[playerId] !== move) return;

      const travelerSocket = io.sockets.sockets.get(player.socketId);
      if (!saved) {
        clearPlayerMove(roomId, playerId);
        triggerSave({ immediate: true });
        sendPersonalizedRoomData(roomId);
        travelerSocket?.emit("error", { message: "Could not save room transfer. Try again." });
        return;
      }

      travelerSocket?.emit("move_started", roomMovePayload(move));
      if (scheduleRoomMove(roomId, playerId, move)) sendPersonalizedRoomData(roomId);
    } catch (error) {
      LOG.error(error.message);
      socket.emit("error", { message: error.message });
    }
  });

  socket.on('passage_input', data=>{
    try{
      const {roomId,playerId}=data;
      requireSocketPlayer(socket,roomId,playerId);
      const state=gameState.getState(roomId),move=state.roomMoves[playerId];
      if(state.phase!=='gameplay'||!state.aliveStatus[playerId]||!Operations.steer(move,data,Date.now()))return;
      triggerSave({immediate:true});
      socket.emit('passage_changed',roomMovePayload(move));
    }catch(error){socket.emit('error',{message:error.message})}
  });

  socket.on("vent_move", (data) => {
    try {
      const { roomId, playerId, targetRoom } = data && typeof data === "object" ? data : {};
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
      requireSpatialPoint(roomId,player,RoomPaths.actionPoint(spatialScene(roomId,player),'vent'),'vent');

      const ventCooldownMs = RoleSpec.DEFAULTS.ventCooldownMs;
      const ventElapsed = Date.now() - (state.moveCooldowns[playerId] || 0);
      if (ventElapsed < ventCooldownMs) {
        const secs = Math.max(1, Math.ceil((ventCooldownMs - ventElapsed) / 1000));
        throw new Error(`Vent on cooldown (${secs}s remaining).`);
      }

      const fromRoom = player.currentRoom;
      gameState.updatePlayerRoom(roomId, playerId, targetRoom);
      player.currentRoom = targetRoom;
      const ventEntry=RoomPaths.actionPoint(spatialScene(roomId,player),'vent');
      player.interiorWalk={room:targetRoom,to:ventEntry,path:[ventEntry],startedAt:Date.now(),duration:0};
      state.moveCooldowns[playerId] = Date.now();

      LOG.move(roomId, player.name + " (vent)", fromRoom, targetRoom);
      logEvent(roomId, "vent", `${player.name} vented from ${fromRoom} to ${targetRoom}`, targetRoom, player.id, {
        fromRoom,
        participants: [eventActor(player, 'actor')],
      });
      socket.emit("vent_completed", { room: targetRoom,interior:{...player.interiorWalk,sentAt:Date.now()} });
      socket.emit("room_moved", { playerId, currentRoom: targetRoom,interior:{...player.interiorWalk,sentAt:Date.now()} });

      const nowVent = Date.now();
      const ventAbility = roleAbilityState.get(roomId);
      pushVisitLog(ventAbility, state, fromRoom, { playerName: 'Hatch vibration', time: nowVent, signal: 'hatch' });
      pushVisitLog(ventAbility, state, targetRoom, { playerName: 'Hatch vibration', time: nowVent, signal: 'hatch' });

      const fromVentPoint = RoomPaths.actionPoint(RoomPaths.layout(fromRoom, mapSettings.mapId), 'vent');
      roomManager.getPlayers(roomId).forEach((p) => {
        if (p.id === playerId || !state.aliveStatus[p.id]) return;
        const ps = io.sockets.sockets.get(p.socketId);
        if (!ps) return;
        if (Visibility.canObserve(state, p, fromRoom, fromVentPoint, spatialScene(roomId, p), nowVent)) {
          ps.emit("vent_disturbance", { room: fromRoom, direction: "exit", t: elapsedSeconds(roomId) });
        }
        if (Visibility.canObserve(state, p, targetRoom, ventEntry, spatialScene(roomId, player), nowVent)) {
          ps.emit("vent_disturbance", { room: targetRoom, direction: "entry", t: elapsedSeconds(roomId) });
        }
      });

      sendPersonalizedRoomData(roomId);
      triggerSave();
    } catch (error) {
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("medic_protect", (data, acknowledge) => {
    try {
      const { roomId, playerId, targetPlayerId } = data && typeof data === "object" ? data : {};
      const player = requireSocketPlayer(socket, roomId, playerId);
      if (!player || player.variant !== "medic") throw new Error("Only the Medic can do this");
      const state = gameState.getState(roomId);
      if (state.phase !== "gameplay") throw new Error("Cannot protect now");
      if (!state.aliveStatus[playerId]) throw new Error("Dead cannot protect");
      const abilityState = roleAbilityState.get(roomId);
      if (!abilityState) throw new Error("No active game");
      if (abilityState.medicUsed) throw new Error(`Protection quota exhausted (${RoleSpec.roles.medic.usesPerRound} per round).`);
      const target = roomManager.getPlayer(roomId, targetPlayerId);
      if (!target || !state.aliveStatus[targetPlayerId]) throw new Error("Target is unavailable or already eliminated.");
      if (target.id === player.id) throw new Error("Cannot protect yourself. Choose a nearby living crewmate.");
      if (target.currentRoom !== player.currentRoom) throw new Error("Target is not in the same room.");
      requireSpatialActor(roomId,target,true);
      requireSpatialPoint(roomId,player,spatialPosition(roomId,target),'protect');
      freezeSpatialPlayer(roomId,player);
      abilityState.medicUsed = true;
      abilityState.medicId = playerId;
      abilityState.medicProtectTarget = targetPlayerId;
      logEvent(roomId, "protect", `${player.name} protected ${target.name}`, player.currentRoom, player.id, {
        participants: [eventActor(player, 'medic'), eventActor(target, 'protected')],
      });
      socket.emit("medic_protect_confirmed", { targetId: targetPlayerId, targetName: target.name });
      triggerSave();
    } catch (error) {
      socket.emit("error", { message: error.message });
    } finally {
      if (typeof acknowledge === 'function') acknowledge();
    }
  });

  socket.on("inspect_room", (data, acknowledge) => {
    try {
      const { roomId, playerId, targetRoom } = data && typeof data === "object" ? data : {};
      const player = requireSocketPlayer(socket, roomId, playerId);
      if (!player || player.variant !== "detective") throw new Error("Only the Detective can do this");
      const state = gameState.getState(roomId);
      if (state.phase !== "gameplay") throw new Error("Cannot inspect now");
      if (!state.aliveStatus[playerId]) throw new Error("Dead cannot inspect");
      const abilityState = roleAbilityState.get(roomId);
      if (!abilityState) throw new Error("No active game");
      if (abilityState.detectiveUsed) throw new Error(`Inspection quota exhausted (${RoleSpec.roles.detective.usesPerRound} per round).`);
      const mapId = roomManager.getSettings(roomId).mapId || "station_core";
      const map = Constants.MAPS[mapId] || Constants.MAPS.station_core;
      if(StationRules.isSystemAffected(state.activeSabotage?.type, activeStationEventId(roomId), "inspect"))throw new Error("Inspection console offline until lights are restored in Lab.");
      if (!map.rooms.includes(targetRoom)) throw new Error("Invalid room");
      if(targetRoom!==player.currentRoom)throw new Error('Inspect the room you are in');
      requireSpatialPoint(roomId,player,RoomPaths.actionPoint(spatialScene(roomId,player),'inspect'),'inspect');
      freezeSpatialPlayer(roomId,player);
      abilityState.detectiveUsed = true;
      const inspection = logEvent(roomId, "inspect", `${player.name} inspected ${targetRoom}`, targetRoom, player.id, {
        participants: [eventActor(player, 'detective')],
      });
      socket.emit("inspect_room_result", {
        room: targetRoom,
        t: inspection.t,
        visits: formatVisitLog(abilityState, targetRoom, 6),
      });
      triggerSave();
    } catch (error) {
      socket.emit("error", { message: error.message });
    } finally {
      if (typeof acknowledge === 'function') acknowledge();
    }
  });

  socket.on("use_camera", (data, acknowledge) => {
    try {
      const { roomId, playerId, targetRoom } = data && typeof data === "object" ? data : {};
      const player = requireSocketPlayer(socket, roomId, playerId);
      if (!player || player.role !== "human") throw new Error("Only humans can use cameras");
      const state = gameState.getState(roomId);
      if (state.phase !== "gameplay") throw new Error("Cannot use cameras now");
      if (!state.aliveStatus[playerId]) throw new Error("Dead cannot use cameras");
      if (player.currentRoom !== "Security") throw new Error("Must be in Security to use cameras");
      requireSpatialPoint(roomId,player,RoomPaths.actionPoint(spatialScene(roomId,player),'camera'),'camera');
      freezeSpatialPlayer(roomId,player);
      const abilityState = roleAbilityState.get(roomId);
      if (!abilityState) throw new Error("No active game");
      const now = Date.now();
      if (!abilityState.cameraCooldowns) abilityState.cameraCooldowns = {};
      const lastCameraUse = abilityState.cameraCooldowns[playerId] || 0;
      const cameraCooldownMs = RoleSpec.roles.human.cameraCooldownMs || Constants.CAMERA_COOLDOWN;
      if (now - lastCameraUse < cameraCooldownMs) {
        const secs = Math.max(1, Math.ceil((cameraCooldownMs - (now - lastCameraUse)) / 1000));
        throw new Error(`Camera on cooldown (${secs}s remaining).`);
      }
      const mapId = roomManager.getSettings(roomId).mapId || "station_core";
      const map = Constants.MAPS[mapId] || Constants.MAPS.station_core;
      if(StationRules.isSystemAffected(state.activeSabotage?.type, activeStationEventId(roomId), "cameras"))throw new Error("Camera offline until power returns");
      if (!map.rooms.includes(targetRoom)) throw new Error("Invalid room");
      abilityState.cameraCooldowns[playerId] = now;
      const cameraUse = logEvent(roomId, "camera", `${player.name} checked cameras for ${targetRoom}`, targetRoom, player.id, {
        participants: [eventActor(player, 'observer')],
      });
      socket.emit("camera_result", {
        room: targetRoom,
        t: cameraUse.t,
        cooldownSeconds: Math.ceil(cameraCooldownMs / 1000),
        visits: formatVisitLog(abilityState, targetRoom, 5, now),
      });
      triggerSave();
    } catch (error) {
      socket.emit("error", { message: error.message });
    } finally {
      if (typeof acknowledge === 'function') acknowledge();
    }
  });

  socket.on("clean_body", (data, acknowledge) => {
    try {
      const { roomId, playerId, bodyId } = data && typeof data === "object" ? data : {};
      const player = requireSocketPlayer(socket, roomId, playerId);
      if (!player || player.role !== "parasite") throw new Error("Only parasites can clean bodies");
      if (player.variant !== "janitor") throw new Error("Only the Janitor can clean bodies");
      const state = gameState.getState(roomId);
      if (state.phase !== "gameplay") throw new Error("Cannot clean now");
      if (!state.aliveStatus[playerId]) throw new Error("Dead cannot clean");
      const abilityState = roleAbilityState.get(roomId);
      if (!abilityState) throw new Error("No active game");
      if (abilityState.janitorUsed) throw new Error(`Body cleanup quota exhausted (${RoleSpec.roles.janitor.usesPerRound} per round).`);
      const body = state.deadBodies.find((b) => b.bodyId === bodyId);
      if (!body) throw new Error("Body not found");
      if (body.reported) throw new Error("Cannot clean reported bodies");
      if (body.room !== player.currentRoom) throw new Error("Must be in the same room as the body");
      if(gameState.isBodyDecayed(body))throw new Error('Evidence has decayed');
      requireSpatialPoint(roomId,player,bodyPosition(roomId,body),'clean');
      freezeSpatialPlayer(roomId,player);
      abilityState.janitorUsed = true;
      const bodyIdx = state.deadBodies.indexOf(body);
      if (bodyIdx !== -1) state.deadBodies.splice(bodyIdx, 1);
      clearBodyDecayTimer(roomId, bodyId);
      const cleanup = logEvent(roomId, "cleanup", `${player.name} cleaned ${body.playerName}'s body in ${body.room}`, body.room, player.id, {
        participants: [eventActor(player, 'cleaner'), eventActor(body, 'victim')],
      });
      socket.emit("body_cleaned", { kit: body.kit, bodyId, room: body.room, cleanedBy: player.name, cleanedById: playerId, t: cleanup.t });
      sendPersonalizedRoomData(roomId);
      triggerSave();
    } catch (error) {
      socket.emit("error", { message: error.message });
    } finally {
      if (typeof acknowledge === 'function') acknowledge();
    }
  });

  socket.on("kill_player", (data, acknowledge) => {
    try {
      if (isActionRateLimited(socket.id)) {
        socket.emit("error", { message: "Slow down!" });
        return;
      }
      const { roomId, playerId, targetPlayerId } = data && typeof data === "object" ? data : {};
      const player = requireSocketPlayer(socket, roomId, playerId);
      if (!player || player.role !== "parasite")
        throw new Error("Only parasites");
      const state = gameState.getState(roomId);
      if (state.phase !== "gameplay") throw new Error("Cannot kill now");
      if (!state.aliveStatus[playerId]) throw new Error("Dead cannot kill");
      const tp = roomManager.getPlayer(roomId, targetPlayerId);
      if (!tp) throw new Error("Target not found");
      if (
        player.currentRoom !==
        tp.currentRoom
      )
        throw new Error("Target is not in the same room.");
      if (!state.aliveStatus[targetPlayerId]) throw new Error("Target is already eliminated.");
      if (state.parasiteIds.includes(targetPlayerId))
        throw new Error("Cannot eliminate a fellow parasite.");
      requireSpatialActor(roomId,tp,true,'be targeted');
      requireSpatialPoint(roomId,player,spatialPosition(roomId,tp),'kill');
      const now = Date.now();
      const baseCooldownMs = roomManager.getSettings(roomId).killCooldown || RoleSpec.DEFAULTS.baseKillCooldownMs;
      const killCooldownMs = RoleSpec.getKillCooldownMs(baseCooldownMs, player.variant);
      const killElapsed = now - gameState.getKillCooldown(roomId, playerId);
      if (killElapsed < killCooldownMs) {
        const secs = Math.max(1, Math.ceil((killCooldownMs - killElapsed) / 1000));
        throw new Error(`Attack on cooldown (${secs}s remaining).`);
      }
      freezeSpatialPlayer(roomId,player);

      const abilityState = roleAbilityState.get(roomId);
      if (abilityState && abilityState.medicProtectTarget === targetPlayerId) {
        gameState.setKillCooldown(roomId, playerId, now);
        abilityState.medicProtectTarget = null;
        if (state.review?.[abilityState.medicId]) state.review[abilityState.medicId].saves++;
        LOG.kill(roomId, player.name, tp.name, "BLOCKED by Medic");
        const medicPlayer = abilityState.medicId ? playerManager.getPlayer(abilityState.medicId) : null;
        const savedEvent = logEvent(roomId, "save", `${player.name} attacked ${tp.name}, but the Medic shield held`, player.currentRoom, player.id, {
          participants: [
            eventActor(player, 'attacker'),
            eventActor(tp, 'saved'),
            ...(medicPlayer ? [eventActor(medicPlayer, 'medic')] : []),
          ],
        });
        socket.emit("kill_confirmed", {
          targetId: targetPlayerId,
          targetName: tp.name,
          blocked: true,
          kit: captureSuit(roomId, tp),
          cooldownSeconds: Math.round(killCooldownMs / 1000),
        });
        const savedSocket = io.sockets.sockets.get(tp.socketId);
        if (savedSocket) savedSocket.emit("medic_save", { kit: captureSuit(roomId, tp), attackerRoom: player.currentRoom, t: savedEvent.t });
        triggerSave();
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
      const deathPosition=freezeSpatialPlayer(roomId,tp);
      stopRepair(roomId,targetPlayerId,'You were eliminated');
      const body = gameState.killPlayer(roomId, targetPlayerId, playerId, tr);
      body.position=deathPosition;
      body.kit = captureSuit(roomId, tp, body);
      finishSurvival(roomId, state, tp.id);
      scheduleBodyDecay(roomId, body);
      gameState.setKillCooldown(roomId, playerId, now);
      LOG.kill(roomId, player.name, tp.name, tr);
      logEvent(roomId, "kill", `${player.name} killed ${tp.name} in ${tr}`, tr, player.id, {
        participants: [eventActor(player, 'killer'), eventActor(tp, 'victim')],
      });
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
        ts.emit("you_were_killed", { kit: body.kit });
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
    } finally {
      if (typeof acknowledge === 'function') acknowledge();
    }
  });

  socket.on("report_body", (data) => {
    try {
      const { roomId, playerId, bodyId } = data && typeof data === "object" ? data : {};
      const state = gameState.getState(roomId);
      const player = requireSocketPlayer(socket, roomId, playerId);
      if (!state.aliveStatus[playerId]) throw new Error("Dead cannot report");
      const body = state.deadBodies.find((b) => b.bodyId === bodyId);
      if (!body) throw new Error("Body not found");
      if (gameState.isBodyDecayed(body)) throw new Error("Evidence has decayed \u2014 too late to report");
      if (body.reported) throw new Error("Already reported");
      if (state.phase !== "gameplay") throw new Error("Not gameplay");
      if (body.room !== player.currentRoom) throw new Error("Same room");
      requireSpatialPoint(roomId,player,bodyPosition(roomId,body),'report');
      if (!gameState.reportBody(roomId, playerId, bodyId)) throw new Error("Already reported");
      freezeSpatialPlayer(roomId,player);
      body.reportedBy = playerId;
      LOG.report(roomId, player.name, body.playerName);
      clearBodyDecayTimer(roomId, bodyId);
      if (state.review?.[player.id]) state.review[player.id].reports++;
      logPublicEvent(roomId, "report", `${player.name} reported ${body.playerName}'s body`, undefined, body.room, {
        actorId: player.id,
        participants: [eventActor(player, 'reporter'), eventActor(body, 'victim')],
      });
      sendPersonalizedRoomData(roomId);
      triggerSave();
      startMeeting(roomId, playerId, "body_reported", {
        bodyId, playerName: body.playerName, room: body.room, kit: body.kit,
      });
    } catch (error) {
      LOG.error(error.message);
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("call_emergency", (data) => {
    try {
      const { roomId, playerId } = data && typeof data === "object" ? data : {};
      const state = gameState.getState(roomId);
      requireSocketPlayer(socket, roomId, playerId);
      if (!state.aliveStatus[playerId]) throw new Error("Dead cannot call");
      if (state.phase !== "gameplay") throw new Error("Not gameplay");
      if (state.emergencyMeetings <= 0) throw new Error("No meetings");
      const caller=roomManager.getPlayer(roomId,playerId);
      requireSpatialPoint(roomId,caller,RoomPaths.actionPoint(spatialScene(roomId,caller),'meeting'),'meeting');
      freezeSpatialPlayer(roomId,caller);
      gameState.useEmergencyMeeting(roomId);
      const callerPlayer = roomManager.getPlayer(roomId, playerId);
      const callerRoom = Constants.ROOMS.includes(callerPlayer?.currentRoom) ? callerPlayer.currentRoom : undefined;
      logPublicEvent(
        roomId,
        "meeting",
        `${callerPlayer ? callerPlayer.name : "A player"} called an emergency meeting`,
        undefined,
        callerRoom,
        {
          actorId: callerPlayer?.id || playerId,
          participants: callerPlayer ? [eventActor(callerPlayer, 'caller')] : [],
        },
      );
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
      const { roomId, playerId, taskId } = data && typeof data === "object" ? data : {};
      const player = requireSocketPlayer(socket, roomId, playerId);
      if (!player || player.role !== "human") throw new Error("Only humans");
      const state = gameState.getState(roomId);
      if (state.phase !== "gameplay") throw new Error("Cannot do tasks now");
      if (!state.aliveStatus[playerId]) throw new Error("Dead");
      const taskElapsed = Date.now() - (state.taskCooldowns[playerId] || 0);
      if (taskElapsed < RoleSpec.DEFAULTS.taskCooldownMs) {
        const secs = Math.max(1, Math.ceil((RoleSpec.DEFAULTS.taskCooldownMs - taskElapsed) / 1000));
        throw new Error(`Task station cooling down (${secs}s remaining).`);
      }
      const pt = state.tasks[playerId] || [];
      const task = pt.find((t) => t.id === taskId);
      if (!task) throw new Error("Task not found");
      if ((state.completedTasks[playerId] || []).includes(taskId))
        throw new Error("Task already completed");
      if (task.room && player.currentRoom !== task.room)
        throw new Error("Wrong room");
      const taskKey = `${roomId}:${playerId}:${taskId}`;
      if (activeTaskHandles.has(taskKey)) throw new Error("Task already in progress");
      if (getActiveTaskId(roomId, playerId)) throw new Error("Finish your current task first");
      requireSpatialPoint(roomId,player,RoomPaths.taskPoint(spatialScene(roomId,player),task),'task');
      freezeSpatialPlayer(roomId,player);
      const savedCheckpoint =
        !task.isFake && task.checkpoint && task.checkpoint.kind === task.minigame && Number.isSafeInteger(task.checkpoint.seed)
          ? task.checkpoint
          : null;
      const attempt = savedCheckpoint
        ? { id: require("node:crypto").randomUUID(), seed: savedCheckpoint.seed, kind: task.minigame }
        : Bench.issue(task.minigame);
      activeTaskHandles.set(taskKey, {
        roomId,
        playerId,
        taskId,
        startedAt: Date.now(),
        attempt,
        checkpoint: savedCheckpoint,
      });
      if (!task.isFake) emitTaskStationState(roomId, player, taskId, true);
      socket.emit("task_started", {
        attempt,
        taskId,
        taskName: task.name,
        checkpoint: savedCheckpoint,
      });

    } catch (error) {
      LOG.error(error.message);
      socket.emit("task_start_failed", { taskId: requestedTaskId, message: error.message });
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("task_checkpoint", (data, acknowledge) => {
    try {
      const { roomId, playerId, taskId } = data && typeof data === "object" ? data : {};
      const player = requireSocketPlayer(socket, roomId, playerId);
      if (!player || player.role !== "human") throw new Error("Only humans");
      const state = gameState.getState(roomId);
      if (state.phase !== "gameplay") throw new Error("Cannot update task now");
      if (!state.aliveStatus[playerId]) throw new Error("Dead");
      const task = (state.tasks[playerId] || []).find((t) => t.id === taskId);
      if (!task || task.isFake) throw new Error("Task not found");
      if ((state.completedTasks[playerId] || []).includes(taskId)) throw new Error("Task already completed");
      if (task.room && player.currentRoom !== task.room) throw new Error("Wrong room");
      const key = `${roomId}:${playerId}:${taskId}`;
      const handle = activeTaskHandles.get(key);
      if (!handle || handle.attempt.id !== data.attempt) throw new Error("Station order changed");
      requireSpatialPoint(roomId, player, RoomPaths.taskPoint(spatialScene(roomId, player), task), "task", true);
      const verified = Bench.verifyCheckpoint(handle.attempt, data);
      if (!verified) throw new Error("Invalid task checkpoint");
      task.checkpoint = {
        kind: task.minigame,
        seed: handle.attempt.seed,
        stage: verified.stage,
        state: verified.state,
        savedAt: Date.now(),
      };
      handle.checkpoint = task.checkpoint;
      triggerSave();
      socket.emit("task_checkpoint_saved", { taskId, checkpoint: task.checkpoint });
    } catch (error) {
      socket.emit("error", { message: error.message });
    } finally {
      if (typeof acknowledge === "function") acknowledge();
    }
  });

  socket.on("task_assist", (data, acknowledge) => {
    try {
      const { roomId, playerId, ownerId, taskId } = data && typeof data === "object" ? data : {};
      const helper = requireSocketPlayer(socket, roomId, playerId);
      if (!helper || helper.role !== "human") throw new Error("Only humans can assist tasks");
      const state = gameState.getState(roomId);
      if (state.phase !== "gameplay") throw new Error("Cannot assist tasks now");
      if (!state.aliveStatus[playerId]) throw new Error("Dead");
      if (!ownerId || ownerId === playerId) throw new Error("Choose another crewmate to assist");
      const owner = roomManager.getPlayer(roomId, ownerId);
      if (!owner || owner.role !== "human" || !state.aliveStatus[ownerId]) throw new Error("Teammate unavailable");
      if (owner.currentRoom !== helper.currentRoom) throw new Error("Move to the same room to assist");
      const task = (state.tasks[ownerId] || []).find((t) => t.id === taskId);
      if (!task || task.isFake) throw new Error("Task not found");
      if ((state.completedTasks[ownerId] || []).includes(taskId)) throw new Error("Task already completed");
      const handle = activeTaskHandles.get(`${roomId}:${ownerId}:${taskId}`);
      if (!handle) throw new Error("No active station work to assist");
      requireSpatialPoint(roomId, helper, RoomPaths.taskPoint(spatialScene(roomId, helper), task), "task");
      clearTaskAssistsFor(roomId, { helperId: playerId });
      const assistKey = `${roomId}:${playerId}`;
      activeTaskAssists.set(assistKey, { roomId, helperId: playerId, helperName: helper.name, ownerId, taskId });
      const helpers = [...activeTaskAssists.values()]
        .filter((item) => item.roomId === roomId && item.ownerId === ownerId && item.taskId === taskId)
        .map((item) => item.helperName);
      socket.emit("task_assist_updated", { active: true, role: "helper", ownerId, ownerName: owner.name, taskId, helpers });
      io.sockets.sockets.get(owner.socketId)?.emit("task_assist_updated", { active: true, role: "owner", ownerId, ownerName: owner.name, taskId, helpers });
    } catch (error) {
      socket.emit("error", { message: error.message });
    } finally {
      if (typeof acknowledge === "function") acknowledge();
    }
  });

  socket.on("submit_task_early", (data) => {
    try {
      const { roomId, playerId, taskId } = data && typeof data === "object" ? data : {};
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
      requireSpatialPoint(roomId,player,RoomPaths.taskPoint(spatialScene(roomId,player),task),'task',true);
      const handle = activeTaskHandles.get(key);
      if (handle.attempt.id !== data.attempt) throw new Error('Station order changed');
      if (!Bench.verify(handle.attempt, data, Date.now() - handle.startedAt, handle.checkpoint || task.checkpoint)) {
        interruptActiveTask(roomId,playerId,taskId,socket,'Check failed. Reopen the station to retry.');
        return;
      }
      if (!finishTaskCompletion(roomId, playerId, taskId, socket, player, task, state))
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
      if (state.phase !== "gameplay") throw new Error("Cannot do tasks now");
      if (!state.aliveStatus[playerId]) throw new Error("Dead");
      const task = (state.tasks[playerId] || []).find((item) => item.id === taskId);
      if (!task) throw new Error("Task not found");
      if (!interruptActiveTask(roomId, playerId, taskId, socket, "Task cancelled"))
        throw new Error("Task not in progress");
    } catch (error) {
      socket.emit("error", { message: error.message });
    }
  });

  // Anyone can signal from the service station. It is not proof of alignment.
  socket.on("signal_station", data => {
    try {
      const {roomId,playerId,alarm}=data || {};
      const actor=requireSocketPlayer(socket,roomId,playerId);
      const state=gameState.getState(roomId);
      if (state.phase !== "gameplay") throw new Error("Cannot signal now");
      if (!state.aliveStatus[playerId]) throw new Error("Dead cannot signal");
      const event=state.activeSabotage;
      if(!event || event.type!==alarm || event.endsAt<=Date.now() || StationRules.isSystemAffected(event.type, activeStationEventId(roomId), "emergency_beacon"))
        throw new Error("No open emergency channel");
      const station=Operations.repairRoom(alarm);
      if(!station || actor.currentRoom!==station)throw new Error("Signal from "+station);
      requireSpatialPoint(roomId,actor,RoomPaths.actionPoint(spatialScene(roomId,actor),"fix"),"fix");
      if(event.signalled) throw new Error("Station already signalled");
      event.signalled=true;
      logPublicEvent(roomId,"beacon",actor.name+" requested help at "+station, undefined, station, {
        actorId: actor.id,
        participants: [eventActor(actor, 'caller')],
      });
      triggerSave();
    } catch(error) {
      socket.emit("error",{message:error.message});
    }
  });

  socket.on("fix_sabotage", (data, acknowledge) => {
    try {
      const { roomId, playerId, sabotageType } = data && typeof data === "object" ? data : {};
      const player = requireSocketPlayer(socket, roomId, playerId);
      if (!player || player.role !== "human") throw new Error("Only humans");
      const state = gameState.getState(roomId);
      if (!state.aliveStatus[playerId]) throw new Error("Dead");
      if (state.phase !== "gameplay") throw new Error("Cannot fix sabotage now");
      if (!state.activeSabotage || state.activeSabotage.type !== sabotageType)
        throw new Error("No sabotage");
      const req = Operations.repairRoom(sabotageType);
      if (player.currentRoom !== req) throw new Error(`Go to ${req}`);
      const key=roomId+':'+playerId;
      if(activeRepairs.has(key))throw new Error('Repair already in progress');
      const point=RoomPaths.actionPoint(spatialScene(roomId,player),'fix');
      requireSpatialPoint(roomId,player,point,'fix');
      freezeSpatialPlayer(roomId,player);
      const fixDuration = RoleSpec.getRepairDurationMs(player.variant);
      const startedAt=Date.now(),sabotage=state.activeSabotage;
      const repair={last:startedAt,rate:1,work:0,required:fixDuration,sabotage};
      socket.emit('fix_progress_start', { sabotageType, required:fixDuration, rate:repair.rate });
      player.interiorActionUntil=startedAt+fixDuration;
      const timer=setInterval(()=>{
        if(activeRepairs.get(key)!==repair){clearInterval(timer);return;}
        if(!roomManager.roomExists(roomId)){clearInterval(timer);activeRepairs.delete(key);return;}
        if(state.phase!=="gameplay"||!io.sockets.sockets.get(socket.id)||player.socketId!==socket.id||state.activeSabotage!==sabotage){stopRepair(roomId,playerId,'Repair interrupted');return;}
        try {requireSpatialPoint(roomId,player,point,'fix',true);}catch{stopRepair(roomId,playerId,'Repair interrupted');return;}
        const helpers=roomManager.getPlayers(roomId).filter(other=>other.id!==playerId&&
          state.aliveStatus[other.id]&&activeRepairs.get(roomId+':'+other.id)?.sabotage===sabotage&&
          io.sockets.sockets.get(other.socketId));
        const result=Operations.advanceRepair(repair,Date.now(),helpers.length,sabotage.endsAt);
        if(result.expired){stopRepair(roomId,playerId,'Repair deadline passed');return}
        socket.emit('fix_progress_update',{progress:result.percent,rate:repair.rate,required:repair.required,assisted:helpers.length>0});
        if(!result.complete)return;
        stopRepair(roomId,playerId);
        for(const other of helpers){
          stopRepair(roomId,other.id);
          io.sockets.sockets.get(other.socketId)?.emit('fix_completed',{sabotageType,assisted:true});
        }
        const assisted = helpers.length > 0;
        stopSabotageTimer(roomId);
        sabotageSystem.clearSabotage(roomId, sabotageType, gameState, io, {
          reason: "fixed",
          fixedBy: player.name,
          assisted,
        });
        if(sabotageType==="lights")sendPersonalizedRoomData(roomId);
        socket.emit("fix_completed", { sabotageType });
        logPublicEvent(
          roomId,
          "sabotage",
          `${sabotageType} sabotage fixed by ${player.name}${assisted ? " (team repair)" : ""}`,
          undefined,
          player.currentRoom,
          {
            actorId: player.id,
            participants: [
              eventActor(player, 'repairer'),
              ...helpers.map(other => eventActor(other, 'helper')),
            ],
          },
        );
        triggerSave();
      },150);
      repair.timer=timer;activeRepairs.set(key,repair);
    } catch (error) {
      LOG.error(error.message);
      socket.emit("error", { message: error.message });
    } finally {
      if (typeof acknowledge === 'function') acknowledge();
    }
  });

  socket.on("contaminate_room", (data, acknowledge) => {
    try {
      const { roomId, playerId } = data && typeof data === "object" ? data : {};
      const player = requireSocketPlayer(socket, roomId, playerId);
      const roomSettings = roomManager.getSettings(roomId);
      if (!roomSettings.experimentalParasiteMechanics) throw new Error("Experimental mechanics disabled in this room.");
      if (!player || player.role !== "parasite") throw new Error("Only parasites can contaminate rooms.");
      const state = gameState.getState(roomId);
      if (state.phase !== "gameplay") throw new Error("Cannot contaminate now.");
      if (!state.aliveStatus[playerId]) throw new Error("Dead cannot contaminate.");
      const abilityState = roleAbilityState.get(roomId);
      if (!abilityState) throw new Error("No active game.");
      const room = player.currentRoom;
      if (!Constants.ROOMS.includes(room)) throw new Error("Invalid room.");
      requireSpatialPoint(roomId, player, RoomPaths.actionPoint(spatialScene(roomId, player), "sabotage"), "sabotage");
      const now = Date.now();
      const cd = RoleSpec.EXPERIMENTAL.contaminationCooldownMs;
      const elapsed = now - (abilityState.lastContaminationAt || 0);
      if (elapsed < cd) {
        const secs = Math.max(1, Math.ceil((cd - elapsed) / 1000));
        throw new Error(`Bio-leak on cooldown (${secs}s remaining).`);
      }
      abilityState.contamination ??= {};
      const existing = abilityState.contamination[room];
      if (existing && existing.level >= RoleSpec.EXPERIMENTAL.contaminationMaxLevel) {
        throw new Error("Room is already at maximum hazard level.");
      }
      const nextLevel = existing ? Math.min(RoleSpec.EXPERIMENTAL.contaminationMaxLevel, existing.level + 1) : 1;
      abilityState.contamination[room] = {
        level: nextLevel,
        startedAt: existing?.startedAt || now,
        lastEscalatedAt: now,
      };
      abilityState.lastContaminationAt = now;
      const stage = RoleSpec.EXPERIMENTAL.stages[nextLevel] || "TRACE";
      logEvent(roomId, "contaminate", `${player.name} contaminated ${room} (${stage})`, room, player.id, {
        participants: [eventActor(player, "parasite")],
      });
      emitClue(roomId, "contaminate", `Bio-residue detected in ${room} (${stage})`);
      io.to(roomId).emit("contamination_updated", {
        room,
        level: nextLevel,
        stage,
        contamination: sanitizeContamination(abilityState),
      });
      scheduleContaminationStep(roomId, room);
      triggerSave();
    } catch (error) {
      socket.emit("error", { message: error.message });
    } finally {
      if (typeof acknowledge === "function") acknowledge();
    }
  });

  socket.on("purge_contamination", (data, acknowledge) => {
    try {
      const { roomId, playerId } = data && typeof data === "object" ? data : {};
      const player = requireSocketPlayer(socket, roomId, playerId);
      const roomSettings = roomManager.getSettings(roomId);
      if (!roomSettings.experimentalParasiteMechanics) throw new Error("Experimental mechanics disabled in this room.");
      if (!player || player.role !== "human") throw new Error("Only living humans can purge contamination.");
      const state = gameState.getState(roomId);
      if (state.phase !== "gameplay") throw new Error("Cannot purge now.");
      if (!state.aliveStatus[playerId]) throw new Error("Dead cannot purge.");
      const abilityState = roleAbilityState.get(roomId);
      const room = player.currentRoom;
      const entry = abilityState?.contamination?.[room];
      if (!entry || entry.level < 1) throw new Error("No bio-residue detected in this room.");
      const scene = spatialScene(roomId, player);
      const fixPt = RoomPaths.actionPoint(scene, "fix");
      const cleansePt = room === "MedBay" ? RoomPaths.taskPoint(scene, { minigame: "cleanse" }) : null;
      const inFix = RoomPaths.inReach(scene, spatialPosition(roomId, player), fixPt, "fix");
      const inCleanse = cleansePt && RoomPaths.inReach(scene, spatialPosition(roomId, player), cleansePt, "task");
      if (!inFix && !inCleanse) requireSpatialPoint(roomId, player, fixPt, "fix");
      else requireSpatialActor(roomId, player, false, "purge");
      freezeSpatialPlayer(roomId, player);
      clearContaminationTimers(roomId, room);
      delete abilityState.contamination[room];
      logEvent(roomId, "purge", `${player.name} purged contamination in ${room}`, room, player.id, {
        participants: [eventActor(player, "crew")],
      });
      emitClue(roomId, "purge", `Bio-residue purged in ${room}`);
      io.to(roomId).emit("contamination_updated", {
        room,
        level: 0,
        stage: "",
        contamination: sanitizeContamination(abilityState),
      });
      triggerSave();
    } catch (error) {
      socket.emit("error", { message: error.message });
    } finally {
      if (typeof acknowledge === "function") acknowledge();
    }
  });

  socket.on("plant_fake_clue", (data, acknowledge) => {
    try {
      const { roomId, playerId, mode, targetRoom } = data && typeof data === "object" ? data : {};
      const player = requireSocketPlayer(socket, roomId, playerId);
      const roomSettings = roomManager.getSettings(roomId);
      if (!roomSettings.experimentalParasiteMechanics) throw new Error("Experimental mechanics disabled in this room.");
      if (!player || player.role !== "parasite") throw new Error("Only parasites can plant fake clues.");
      const state = gameState.getState(roomId);
      if (state.phase !== "gameplay") throw new Error("Cannot plant fake clues now.");
      if (!state.aliveStatus[playerId]) throw new Error("Dead cannot plant fake clues.");
      const abilityState = roleAbilityState.get(roomId);
      if (!abilityState) throw new Error("No active game.");
      if (abilityState.spoofUsed) throw new Error(`Fake clue quota exhausted (${RoleSpec.EXPERIMENTAL.spoofQuotaPerRound} per round).`);
      if (mode !== "visit" && mode !== "vent") throw new Error("Choose a valid clue mode (visit or vent).");
      const chosenRoom = Constants.ROOMS.includes(targetRoom) ? targetRoom : player.currentRoom;
      if (!Constants.ROOMS.includes(chosenRoom)) throw new Error("Invalid target room.");
      requireSpatialPoint(roomId, player, RoomPaths.actionPoint(spatialScene(roomId, player), "sabotage"), "sabotage");
      const now = Date.now();
      if (mode === "vent") {
        const mapDef = Constants.MAPS[roomSettings.mapId] || Constants.MAPS.station_core;
        if (!(mapDef.vents || []).length) throw new Error("This station has no vent network for echo decoys.");
        const targetVent = RoomPaths.actionPoint(RoomPaths.layout(chosenRoom, roomSettings.mapId), "vent");
        roomManager.getPlayers(roomId).forEach((p) => {
          if (p.id === playerId || !state.aliveStatus[p.id]) return;
          if (Visibility.canObserve(state, p, chosenRoom, targetVent, spatialScene(roomId, p), now)) {
            io.sockets.sockets.get(p.socketId)?.emit("vent_disturbance", {
              room: chosenRoom,
              direction: "echo",
              kind: "echo",
              t: elapsedSeconds(roomId),
            });
          }
        });
      } else {
        const candidates = roomManager.getPlayers(roomId).filter((p) => p.id !== playerId && state.aliveStatus[p.id]);
        const decoy = candidates.find((p) => p.role === "human") || candidates[0];
        const decoyName = decoy ? decoy.name : "Crew Member";
        pushVisitLog(abilityState, { activeSabotage: null }, chosenRoom, {
          playerName: decoyName,
          time: now - 4000,
          spoofed: true,
          signal: "unstable",
        });
      }
      abilityState.spoofUsed = true;
      logEvent(roomId, "spoof", `${player.name} planted a decoy ${mode} clue targeting ${chosenRoom}`, chosenRoom, player.id, {
        participants: [eventActor(player, "parasite")],
      });
      socket.emit("fake_clue_planted", { mode, targetRoom: chosenRoom });
      triggerSave();
    } catch (error) {
      socket.emit("error", { message: error.message });
    } finally {
      if (typeof acknowledge === "function") acknowledge();
    }
  });

  socket.on("trigger_sabotage", (data, acknowledge) => {
    try {
      const { roomId, playerId, sabotageType } = data && typeof data === "object" ? data : {};
      const player = requireSocketPlayer(socket, roomId, playerId);
      if (!player || player.role !== "parasite")
        throw new Error("Only parasites");
      const state = gameState.getState(roomId);
      if (!state.aliveStatus[playerId]) throw new Error("Dead");
      if (state.phase !== "gameplay") throw new Error("Cannot sabotage now");
      requireSpatialPoint(roomId,player,RoomPaths.actionPoint(spatialScene(roomId,player),'sabotage'),'sabotage');
      const existingEvent = stationEventState.get(roomId);
      if (existingEvent && !StationRules.canCombine(sabotageType, null, existingEvent.id)) {
        clearStationEvent(roomId, "preempted", { keepCooldown: true });
      }
      const bridgeOffline = StationRules.isSystemAffected(sabotageType, activeStationEventId(roomId), "outpost_bridge");
      sabotageSystem.triggerSabotage(roomId, sabotageType, gameState, io, Constants.MAPS[roomManager.getSettings(roomId).mapId], { bridgeOffline });
      freezeSpatialPlayer(roomId,player);
      LOG.sabotage(roomId, sabotageType, player.name);
      if (state.review?.[player.id]) state.review[player.id].sabotages++;
      logEvent(roomId, "sabotage", `${player.name} triggered ${sabotageType} sabotage`, player.currentRoom, player.id, {
        participants: [eventActor(player, 'saboteur')],
      });
      emitClue(roomId, "sabotage", `${sabotageType} sabotage triggered`);
      scheduleSabotageEnd(roomId, state);
      triggerSave();
    } catch (error) {
      LOG.error(error.message);
      socket.emit("error", { message: error.message });
    } finally {
      if (typeof acknowledge === 'function') acknowledge();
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

      const activeEventId = activeStationEventId(roomId);
      if (StationRules.isSystemAffected(state.activeSabotage?.type, activeEventId, "crew_chat")) {
        emitChatError(
          socket,
          activeEventId === "solar_surge" ? "Solar surge interference — crew radio offline!" : "Comms down!",
          safeClientMessageId,
        );
        return;
      }

      const phase = gameState.getPhase(roomId);
      if (phase !== "gameplay" && phase !== "meeting" && phase !== "voting") {
        emitChatError(socket, "Crew communications are unavailable until the round begins.", safeClientMessageId);
        return;
      }

      const history = receipts(state, playerId, "crew");
      if (history.has(safeClientMessageId)) {
        socket.emit("chat_delivered", {
          clientMessageId: safeClientMessageId,
          recipientCount: history.get(safeClientMessageId),
        });
        return;
      }
      const payload = {
        playerId,
        playerName: player.name,
        message: cleanMessage,
        clientMessageId: safeClientMessageId,
        timestamp: Date.now(),
      };
      const deliveryCount = emitCrewChat(roomId, state, payload);
      if (!deliveryCount) {
        emitChatError(socket, "No crew channel recipients are available.", safeClientMessageId);
        return;
      }
      remember(history, safeClientMessageId, deliveryCount);
      recordMeetingChat(state, "crew", payload);
      if (phase === "meeting") logEvent(roomId, "claim", player.name + " said “" + cleanMessage + "”", null, playerId, {
        participants: [eventActor(player, 'speaker')],
      });
      triggerSave();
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
      const phase = gameState.getPhase(roomId);
      if (phase !== "gameplay" && phase !== "meeting" && phase !== "voting") {
        emitChatError(socket, "Ghost communications are unavailable until the round begins.", safeClientMessageId);
        return;
      }
      if (state.aliveStatus[playerId]) {
        emitChatError(socket, "Only dead players can use ghost chat.", safeClientMessageId);
        return;
      }
      const history = receipts(state, playerId, "ghost");
      if (history.has(safeClientMessageId)) {
        socket.emit("chat_delivered", {
          clientMessageId: safeClientMessageId,
          recipientCount: history.get(safeClientMessageId),
        });
        return;
      }
      const cm = {
        playerId,
        playerName: player.name,
        message: cleanMessage,
        clientMessageId: safeClientMessageId,
        timestamp: Date.now(),
      };
      let deliveryCount = 0;
      roomManager.getPlayers(roomId).forEach((p) => {
        if (!state.aliveStatus[p.id]) {
          const ps = io.sockets.sockets.get(p.socketId);
          if (ps) {
            ps.emit("dead_chat_message", cm);
            deliveryCount++;
          }
        }
      });
      remember(history, safeClientMessageId, deliveryCount);
      gameState.addDeadChat(roomId, cm);
      recordMeetingChat(state, "ghost", cm);
      triggerSave();
      socket.emit("chat_delivered", {
        clientMessageId: safeClientMessageId,
        recipientCount: deliveryCount,
      });
    } catch (error) {
      emitChatError(socket, error.message, data?.clientMessageId);
    }
  });

  socket.on("submit_vote", (data) => {
    try {
      const payload = data && typeof data === "object" ? data : {};
      const { roomId, playerId, votedPlayerId } = payload;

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

      if (state.phase !== "voting" || Date.now() >= state.phaseTiming?.endsAt ||
          (payload.ballotId !== undefined && payload.ballotId !== state.ballotId)) {
        socket.emit("error", { message: "Voting ended" });
        return;
      }

      if (state.votes[playerId]) {
        socket.emit("error", { message: "Already voted" });
        return;
      }

      votingSystem.castVote(roomId, playerId, votedPlayerId, gameState);
      socket.emit("vote_confirmed");

      const eligible = getVotingPlayers(roomId, state);
      const totalAlive = eligible.length;
      const votedCount = eligible.filter(p => state.votes[p.id]).length;

      io.to(roomId).emit("vote_update", { votedCount, totalAlive });
      triggerSave();

      if (votingSystem.checkAllVoted(roomId, gameState, roomManager)) {
        console.log(`All voted - ending voting early`);
        schedulePhaseEnd(roomId, state, { allVoted: true });
      }
    } catch (error) {
      socket.emit("error", { message: error.message });
    }
  });

socket.on("attempt_reconnect", (data) => {
  try {
    const { roomId, playerId } = data || {};
    const current = playerManager.getPlayerBySocket(socket.id);
    if (current && (current.roomId !== roomId || current.id !== playerId)) {
      socket.emit("reconnect_failed", { reason: "Leave your current room first" });
      return;
    }
    console.log(`[RECONNECT] attempt: room=${roomId} player=${playerId} socket=${socket.id}`);
    if (!roomId || !playerId || !roomManager.roomExists(roomId) || !gameState.hasRoom(roomId)) {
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

    const disconnectedAt = pendingDisconnects.get(roomId)?.get(playerId)?.disconnectedAt;
    if (disconnectedAt !== undefined && Date.now() >= disconnectedAt + RECONNECT_GRACE_MS) {
      finalizeDisconnect(roomId, player);
      socket.emit("reconnect_failed", { reason: "Session expired" });
      return;
    }
    clearPendingDisconnect(roomId, playerId);
    removeDisconnectedPlayer(roomId, playerId);

    const state = gameState.getState(roomId);
    const move = state.roomMoves[playerId];
    if (move?.endsAt <= Date.now() && roomMoveTimers.get(roomId)?.has(playerId)) {
      completeRoomMove(roomId, playerId, move);
    }

    const previousSocket = player.socketId === socket.id ? null : io.sockets.sockets.get(player.socketId);
    playerManager.rebindSocket(playerId, socket.id);
    if (previousSocket) {
      previousSocket.leave(roomId);
      interruptPlayerActiveTasks(roomId, playerId);
      previousSocket.emit("session_replaced", { roomId, playerId });
    }
    stopRepair(roomId, playerId);
    socket.join(roomId);

    const role = state.players[playerId]?.role || null;
    const baseKillCooldown = roomManager.getSettings(roomId).killCooldown || RoleSpec.DEFAULTS.baseKillCooldownMs;
    const killCooldownMs = RoleSpec.getKillCooldownMs(baseKillCooldown, player.variant);
    const killCooldownRemaining = role === "parasite" ? Math.max(0, Math.ceil((killCooldownMs - (Date.now() - gameState.getKillCooldown(roomId, playerId))) / 1000)) : 0;
    const roomMapSettings = roomManager.getSettings(roomId);
    const mapDef = Constants.MAPS[roomMapSettings.mapId] || Constants.MAPS.station_core;
    const abilityState = roleAbilityState.get(roomId) || {};
    const lastCameraUse = abilityState.cameraCooldowns?.[playerId] || 0;
    const cameraCooldownRemaining = Math.max(0, Math.ceil(
      (Constants.CAMERA_COOLDOWN - (Date.now() - lastCameraUse)) / 1000,
    ));
    const activePlayers = getVotingPlayers(roomId, state);
    const timing = state.phaseTiming || null;
    const remainingMs = timing && Number.isFinite(Number(timing.endsAt))
      ? Math.max(0, Number(timing.endsAt) - Date.now())
      : null;
    const activeMove = roomMoveTimers.get(roomId)?.has(playerId) ? state.roomMoves[playerId] : null;
    const isAlive = state.phase === "lobby" || !!state.aliveStatus[playerId];
    const meeting = state.phase === "meeting"
      ? {
          callerId: state.meeting?.callerId,
          callerName: state.meeting?.callerName,
          reason: state.meeting?.reason,
          scan: state.meeting?.scan,
          messages: state.meeting?.chat?.[isAlive ? "crew" : "ghost"] || [],
          duration: timing?.duration || roomMapSettings.meetingDuration || Constants.MEETING_DURATION,
          remainingMs,
        }
      : null;
    const voting = state.phase === "voting"
      ? {
          ballotId: state.ballotId,
          players: activePlayers,
          votedCount: activePlayers.filter(p => state.votes?.[p.id]).length,
          totalAlive: activePlayers.length,
          hasVoted: !!state.votes?.[playerId],
          votedFor: state.votes?.[playerId] || null,
          duration: timing?.duration || roomMapSettings.votingDuration || Constants.VOTING_DURATION,
          remainingMs,
        }
      : null;

    const serverNow = Date.now();
    const sabotageReadyAt = (sabotageSystem.cooldowns.get(roomId) || 0) + Constants.SABOTAGE_COOLDOWN;
    const sabotageCooldownRemainingMs = Math.max(0, sabotageReadyAt - serverNow);
    const activeSabotage = state.activeSabotage
      ? {
          ...state.activeSabotage,
          ...(Number.isFinite(Number(state.activeSabotage.endsAt))
            ? { remainingMs: Math.max(0, Number(state.activeSabotage.endsAt) - serverNow) }
            : {}),
        }
      : null;

    socket.emit("reconnect_success", {
      roomId,
      playerId,
      phase: state.phase,
      hostId: roomManager.getHostId(roomId),
      players: publicRoster(roomId),
      role,
      variant: player.variant || null,
      currentRoom: gameState.getPlayerRoom(roomId, playerId),
      movement: activeMove ? roomMovePayload(activeMove) : null,
      tasks: isAlive ? gameState.getPlayerTasks(roomId, playerId) : [],
      completedTasks: isAlive ? (state.completedTasks[playerId] || []) : [],
      isAlive,
      serverNow,
      activeSabotage,
      parasiteIds: role === "parasite" ? state.parasiteIds : [],
      parasiteTeam: role === "parasite" ? state.parasiteIds.map(id => playerManager.getPlayer(id)?.name || "Unknown") : [],
      settings: roomMapSettings,
      doors: state.doors || {},
      map: { id: roomMapSettings.mapId || "station_core", name: mapDef.name, adjacency: mapDef.adjacency, vents: role==="parasite" && state.aliveStatus[playerId] ? mapDef.vents : [] },
      killCooldownMax: Math.ceil(killCooldownMs / 1000),
      killCooldownRemaining,
      sabotageReadyAt,
      sabotageCooldownRemainingMs,
      revealId: state.phase === "role_reveal" ? timing?.endsAt : undefined,
      revealDuration: state.phase === "role_reveal" ? timing?.duration : undefined,
      revealRemainingMs: state.phase === "role_reveal" ? remainingMs : null,
      results: state.phase === "results" && state.votingResults ? { ...state.votingResults, duration: remainingMs ?? Constants.RESULTS_DURATION } : null,
      gameOver: state.phase === "game_over" ? state.gameOver : null,
      abilityUsed: {
        medic: player.variant === "medic" && !!abilityState.medicUsed,
        detective: player.variant === "detective" && !!abilityState.detectiveUsed,
        janitor: player.variant === "janitor" && !!abilityState.janitorUsed,
        ...(role === "parasite" ? { spoof: !!abilityState.spoofUsed } : {}),
      },
      contamination: sanitizeContamination(abilityState),
      stationEvent: serializeStationEvent(roomId, serverNow),
      cameraCooldownRemaining,
      meeting,
      voting,
    });

    io.to(roomId).emit("player_reconnected", {
      playerId,
      playerName: player.name,
      hostId: roomManager.getHostId(roomId),
      players: publicRoster(roomId),
    });
    if (state.phase !== "lobby" && state.phase !== "game_over") sendPersonalizedRoomData(roomId);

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
      if (player.socketId !== socket.id) return;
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
      stopRepair(roomId, player.id);
      LOG.leave(roomId, player.name);

      scheduleDisconnect(roomId, player);
      if (state.phase === "game_over") {
        updateRematch(roomId, state, player, false);
        triggerSave();
        return;
      }
      io.to(roomId).emit('player_disconnected', {
        playerId: player.id, playerName: player.name,
        hostId: roomManager.getHostId(roomId),
        players: publicRoster(roomId),
        reconnecting: true,
      });

      triggerSave();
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

const savedData = parentPort ? workerData?.snapshot : persistence.load();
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
  );
  if (restored) {
    for (const [roomId, state] of gameState.rooms.entries()) {
      if (!roomManager.roomExists(roomId)) continue;
      if (state.phase !== "gameplay") clearRoomMoves(roomId);
      const pending = pendingDisconnects.get(roomId);
      for (const player of roomManager.getPlayers(roomId)) {
        scheduleDisconnect(roomId, player, pending?.get(player.id)?.disconnectedAt);
      }
      if (!gameState.hasRoom(roomId)) continue;
      let allVoted = false;
      if (state.phase === "voting") {
        votingSystem.discardInvalidVotes(state, getVotingPlayers(roomId, state));
        allVoted = votingSystem.checkAllVoted(roomId, gameState, roomManager);
      }
      schedulePhaseEnd(roomId, state, { allVoted, restoring: true });
      if (gameState.hasRoom(roomId)) scheduleSabotageEnd(roomId, state);
      if (state.phase === "gameplay") restoreRoomMoves(roomId, state);
      if (state.phase !== "game_over") (state.deadBodies || []).forEach((body) => scheduleBodyDecay(roomId, body));
    }
    triggerSave();
  }
}

server.listen(PORT, "0.0.0.0", () => LOG.server(`Running on port ${PORT}`));
