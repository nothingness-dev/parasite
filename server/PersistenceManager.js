const fs = require('fs');
const path = require('path');
const RoomPaths = require('../public/js/room-paths');

const SAVE_DIR = process.env.PARASITE_DATA_DIR ? path.resolve(process.env.PARASITE_DATA_DIR) : path.join(__dirname, '..', 'data');
const SAVE_FILE = path.join(SAVE_DIR, 'game_state.json');
const TEMP_FILE = SAVE_FILE + '.tmp';
const MAX_SAVE_AGE_MS = 24 * 60 * 60 * 1000;
const ROOM_FIELDS = [
  'rooms', 'roleAbilityState', 'roomEventLogs', 'roomStartTimes', 'sabotageCooldowns',
  'disconnectedPlayers', 'pendingDisconnects',
];
const SNAPSHOT_FIELDS = [...ROOM_FIELDS, 'players'];

function emptySnapshot(savedAt) {
  return {
    version: 1,
    savedAt,
    ...Object.fromEntries(SNAPSHOT_FIELDS.map(field => [field, {}])),
  };
}

function serializePlayer(player, now) {
  const { id, name, roomId, role, variant, currentRoom, isAlive, interiorWalk } = player;
  return {
    id, name, roomId, role, variant: variant || null, currentRoom, isAlive,
    interiorPosition: interiorWalk && interiorWalk.room === currentRoom ? RoomPaths.sample(interiorWalk, now) : null,
  };
}

function restorePlayer(id, roomId, saved) {
  const { name, role, variant, currentRoom, isAlive, interiorPosition } = saved;
  const player = { id, socketId: null, name, roomId, role, variant: variant || null, currentRoom, isAlive };
  if (Number.isFinite(interiorPosition?.x) && Number.isFinite(interiorPosition?.y)) {
    player.interiorWalk = {
      room: currentRoom, to: interiorPosition, path: [interiorPosition], startedAt: 0, duration: 0,
    };
  }
  return player;
}

class PersistenceManager {
  constructor(publishSnapshot = null) {
    this.publishSnapshot = publishSnapshot || ((data, onSaved) => this.write(data, onSaved));
    this.saveTimer = null;
    this.writeRetryTimer = null;
    this.pendingWrite = null;
    this.writeCallbacks = [];
    this.SAVE_INTERVAL_MS = 1000;
  }

  _ensureDir() {
    if (!fs.existsSync(SAVE_DIR)) fs.mkdirSync(SAVE_DIR, { recursive: true });
  }

  _mapToObj(map) {
    if (!map || typeof map.entries !== 'function') return {};
    const obj = {};
    for (const [k, v] of map.entries()) {
      obj[k] = v instanceof Map ? this._mapToObj(v) : v;
    }
    return obj;
  }

  _objToMap(obj) {
    if (!obj || typeof obj !== 'object') return new Map();
    const map = new Map();
    for (const [k, v] of Object.entries(obj)) {
      if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length > 0 && v.__proto__ === undefined) {
        map.set(k, this._objToMap(v));
      } else {
        map.set(k, v);
      }
    }
    return map;
  }

  serialize(gameState, roomManager, playerManager, roleAbilityState, roomEventLogs, roomStartTimes, sabotageSystem, disconnectedPlayers, pendingDisconnects) {
    const savedAt = Date.now();
    const rooms = {};
    for (const [roomId, state] of gameState.rooms.entries()) {
      const killCooldowns = {};
      if (state.killCooldowns && typeof state.killCooldowns.entries === 'function') {
        for (const [pid, ts] of state.killCooldowns.entries()) {
          killCooldowns[pid] = ts;
        }
      }

      const roomPlayers = {};
      const rmRoom = roomManager.rooms.get(roomId);
      if (rmRoom) {
        for (const [pid, player] of rmRoom.players.entries()) {
          roomPlayers[pid] = serializePlayer(player, savedAt);
        }
      }

      rooms[roomId] = {
        phase: state.phase,
        players: state.players,
        aliveStatus: state.aliveStatus,
        votes: state.votes,
        sabotages: state.sabotages,
        activeSabotage: state.activeSabotage,
        doors: state.doors,
        emergencyMeetings: state.emergencyMeetings,
        tasks: state.tasks,
        completedTasks: state.completedTasks,
        hostId: state.hostId,
        parasiteIds: state.parasiteIds,
        deadBodies: state.deadBodies,
        killCooldowns,
        roomMoves: state.roomMoves,
        moveCooldowns: state.moveCooldowns,
        taskCooldowns: state.taskCooldowns,
        deadChat: state.deadChat,
        meeting: state.meeting || null,
        phaseTiming: state.phaseTiming || null,
        votingResults: state.votingResults || null,
        gameOver: state.gameOver || null,
        roomPlayers,
        settings: rmRoom ? rmRoom.settings : null,
        createdAt: rmRoom ? rmRoom.createdAt : null,
      };
    }

    const players = {};
    for (const [pid, player] of playerManager.players.entries()) {
      players[pid] = serializePlayer(player, savedAt);
    }

    const abilityState = {};
    for (const [roomId, state] of roleAbilityState.entries()) {
      abilityState[roomId] = { ...state };
    }

    const eventLogs = {};
    for (const [roomId, logs] of roomEventLogs.entries()) {
      eventLogs[roomId] = [...logs];
    }

    const startTimes = {};
    for (const [roomId, ts] of roomStartTimes.entries()) {
      startTimes[roomId] = ts;
    }

    const sabCooldowns = {};
    for (const [roomId, ts] of sabotageSystem.cooldowns.entries()) {
      sabCooldowns[roomId] = ts;
    }

    const dced = {};
    for (const [roomId, list] of disconnectedPlayers.entries()) {
      dced[roomId] = [...list];
    }

    const pending = {};
    for (const [roomId, playerMap] of pendingDisconnects.entries()) {
      pending[roomId] = {};
      for (const [playerId, handle] of playerMap.entries()) {
        pending[roomId][playerId] = handle.disconnectedAt || Date.now();
      }
    }

    return {
      version: 1,
      savedAt,
      rooms,
      players,
      roleAbilityState: abilityState,
      roomEventLogs: eventLogs,
      roomStartTimes: startTimes,
      sabotageCooldowns: sabCooldowns,
      disconnectedPlayers: dced,
      pendingDisconnects: pending,
    };
  }

  restore(data, gameState, roomManager, playerManager, roleAbilityState, roomEventLogs, roomStartTimes, sabotageSystem, disconnectedPlayers, pendingDisconnects) {
    if (!data || !data.rooms) return false;

    for (const [roomId, saved] of Object.entries(data.rooms)) {
      if (saved.phase === 'game_over' && !saved.gameOver) continue;

      gameState.rooms.set(roomId, {
        phase: saved.phase || 'lobby',
        players: saved.players || {},
        aliveStatus: saved.aliveStatus || {},
        votes: saved.votes || {},
        sabotages: saved.sabotages || [],
        activeSabotage: saved.activeSabotage || null,
        criticalSabotageTimer: null,
        doors: saved.doors || {},
        emergencyMeetings: saved.emergencyMeetings ?? 1,
        tasks: saved.tasks || {},
        completedTasks: saved.completedTasks || {},
        hostId: saved.hostId || null,
        parasiteIds: saved.parasiteIds || [],
        deadBodies: saved.deadBodies || [],
        killCooldowns: new Map(),
        roomMoves: { ...saved.roomMoves },
        moveCooldowns: saved.moveCooldowns || {},
        taskCooldowns: saved.taskCooldowns || {},
        deadChat: saved.deadChat || [],
        meeting: saved.meeting || null,
        phaseTiming: saved.phaseTiming || null,
        votingResults: saved.votingResults || null,
        gameOver: saved.gameOver || null,
      });

      if (saved.killCooldowns) {
        const state = gameState.rooms.get(roomId);
        for (const [pid, ts] of Object.entries(saved.killCooldowns)) {
          state.killCooldowns.set(pid, ts);
        }
      }

      if (saved.roomPlayers && saved.settings) {
        const roomData = {
          id: roomId,
          hostId: saved.hostId,
          players: new Map(),
          settings: saved.settings,
          createdAt: saved.createdAt || Date.now(),
        };
        for (const [pid, pdata] of Object.entries(saved.roomPlayers)) {
          const savedPlayer = data.players?.[pid];
          const details = savedPlayer?.roomId === roomId ? { ...pdata, ...savedPlayer } : pdata;
          const player = restorePlayer(pid, roomId, details);
          roomData.players.set(pid, player);
          playerManager.players.set(pid, player);
        }
        roomManager.rooms.set(roomId, roomData);
      }
    }

    if (data.players) {
      for (const [pid, pdata] of Object.entries(data.players)) {
        if (!playerManager.players.has(pid)) {
          const player = restorePlayer(pdata.id, pdata.roomId, pdata);
          playerManager.players.set(pid, player);
        }
      }
      for (const [pid, player] of playerManager.players.entries()) {
        if (player.socketId) {
          playerManager.socketToPlayer.set(player.socketId, pid);
        }
      }
    }

    if (data.roleAbilityState) {
      for (const [roomId, state] of Object.entries(data.roleAbilityState)) {
        roleAbilityState.set(roomId, { ...state });
      }
    }

    if (data.roomEventLogs) {
      for (const [roomId, logs] of Object.entries(data.roomEventLogs)) {
        roomEventLogs.set(roomId, [...logs]);
      }
    }

    if (data.roomStartTimes) {
      for (const [roomId, ts] of Object.entries(data.roomStartTimes)) {
        roomStartTimes.set(roomId, ts);
      }
    }

    if (data.sabotageCooldowns) {
      for (const [roomId, ts] of Object.entries(data.sabotageCooldowns)) {
        sabotageSystem.cooldowns.set(roomId, ts);
      }
    }

    if (data.disconnectedPlayers) {
      for (const [roomId, list] of Object.entries(data.disconnectedPlayers)) {
        disconnectedPlayers.set(roomId, [...list]);
      }
    }

    if (data.pendingDisconnects && pendingDisconnects) {
      for (const [roomId, playerTimestamps] of Object.entries(data.pendingDisconnects)) {
        const playerMap = new Map();
        for (const [playerId, disconnectedAt] of Object.entries(playerTimestamps)) {
          if (Number.isFinite(disconnectedAt) && roomManager.getPlayer(roomId, playerId)) {
            playerMap.set(playerId, { disconnectedAt, timeout: null });
          }
        }
        if (playerMap.size > 0) {
          pendingDisconnects.set(roomId, playerMap);
        }
      }
    }

    const restoredRooms = [...roomManager.rooms.keys()];
    console.log(`[Persistence] Restored ${restoredRooms.length} rooms: ${restoredRooms.join(', ') || '(none)'}`);
    return true;
  }

  save(gameState, roomManager, playerManager, roleAbilityState, roomEventLogs, roomStartTimes, sabotageSystem, disconnectedPlayers, pendingDisconnects, { immediate = false, onSaved } = {}) {
    if (this.saveTimer && !immediate) return;

    const publish = () => {
      this.saveTimer = null;
      try {
        const data = this.serialize(
          gameState, roomManager, playerManager,
          roleAbilityState, roomEventLogs, roomStartTimes,
          sabotageSystem, disconnectedPlayers, pendingDisconnects
        );
        this.publishSnapshot(data, onSaved);
      } catch (e) {
        console.error('[Persistence] Save failed:', e.message);
        onSaved?.(false);
      }
    };
    if (immediate) {
      clearTimeout(this.saveTimer);
      publish();
    } else {
      this.saveTimer = setTimeout(publish, this.SAVE_INTERVAL_MS);
    }
  }

  write(data, onSaved) {
    try {
      this.pendingWrite = JSON.stringify(data);
    } catch (e) {
      console.error('[Persistence] Save failed:', e.message);
      onSaved?.(false);
      return;
    }
    if (onSaved) this.writeCallbacks.push(onSaved);
    if (!this.writeRetryTimer) this.writePending();
  }

  writePending(retry = 0) {
    this.writeRetryTimer = null;
    let saved = false;
    try {
      this._ensureDir();
      fs.writeFileSync(TEMP_FILE, this.pendingWrite, 'utf8');
      fs.renameSync(TEMP_FILE, SAVE_FILE);
      saved = true;
    } catch (e) {
      if (retry < 4 && ["EPERM", "EACCES", "EBUSY"].includes(e.code)) {
        this.writeRetryTimer = setTimeout(() => this.writePending(retry + 1), 100 * (retry + 1));
        return;
      }
      console.error('[Persistence] Save failed:', e.message);
    }
    this.pendingWrite = null;
    for (const onSaved of this.writeCallbacks.splice(0)) onSaved(saved);
  }

  load() {
    try {
      if (!fs.existsSync(SAVE_FILE)) return null;
      const raw = fs.readFileSync(SAVE_FILE, 'utf8');
      const data = JSON.parse(raw);
      if (data?.savedAt && Date.now() - data.savedAt > MAX_SAVE_AGE_MS) {
        console.log('[Persistence] Save too old, ignoring');
        return null;
      }
      return data;
    } catch (e) {
      console.error('[Persistence] Load failed:', e.message);
      return null;
    }
  }

  loadForWorkers(workerCount) {
    const snapshots = Array(workerCount).fill(null);
    const data = this.load();
    if (!data?.rooms) return snapshots;

    const snapshotsByRoom = new Map();
    for (const [roomId, room] of Object.entries(data.rooms)) {
      if (!room?.roomPlayers || !room.settings || (room.phase === 'game_over' && !room.gameOver)) continue;
      const slot = snapshotsByRoom.size % workerCount;
      const snapshot = snapshots[slot] ??= emptySnapshot(data.savedAt);
      snapshotsByRoom.set(roomId, snapshot);
      for (const field of ROOM_FIELDS) {
        if (Object.hasOwn(data[field] || {}, roomId)) snapshot[field][roomId] = data[field][roomId];
      }
    }
    for (const [playerId, player] of Object.entries(data.players || {})) {
      const snapshot = snapshotsByRoom.get(player?.roomId);
      if (snapshot) snapshot.players[playerId] = player;
    }
    return snapshots;
  }

  saveWorkers(snapshots, onSaved) {
    const combined = emptySnapshot(Date.now());
    for (const snapshot of snapshots) {
      if (!snapshot) continue;
      for (const field of SNAPSHOT_FIELDS) Object.assign(combined[field], snapshot[field]);
    }
    this.write(combined, onSaved);
  }

}

module.exports = PersistenceManager;
