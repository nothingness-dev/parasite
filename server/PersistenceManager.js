const fs = require('fs');
const path = require('path');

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

class PersistenceManager {
  constructor(publishSnapshot = null) {
    this.publishSnapshot = publishSnapshot || (data => this.write(data));
    this.saveTimer = null;
    this.writeRetryTimer = null;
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
          roomPlayers[pid] = {
            id: player.id,
            name: player.name,
            roomId: player.roomId,
            role: player.role,
            variant: player.variant || null,
            currentRoom: player.currentRoom,
            isAlive: player.isAlive,
          };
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
      players[pid] = {
        id: player.id,
        name: player.name,
        roomId: player.roomId,
        role: player.role,
        variant: player.variant || null,
        currentRoom: player.currentRoom,
        isAlive: player.isAlive,
      };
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
      savedAt: Date.now(),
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
          const player = {
            id: pid,
            socketId: null,
            name: details.name,
            roomId,
            role: details.role,
            variant: details.variant || null,
            currentRoom: details.currentRoom,
            isAlive: details.isAlive,
          };
          roomData.players.set(pid, player);
          playerManager.players.set(pid, player);
        }
        roomManager.rooms.set(roomId, roomData);
      }
    }

    if (data.players) {
      for (const [pid, pdata] of Object.entries(data.players)) {
        if (!playerManager.players.has(pid)) {
          const player = {
            id: pdata.id,
            socketId: null,
            name: pdata.name,
            roomId: pdata.roomId,
            role: pdata.role,
            variant: pdata.variant || null,
            currentRoom: pdata.currentRoom,
            isAlive: pdata.isAlive,
          };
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

  save(gameState, roomManager, playerManager, roleAbilityState, roomEventLogs, roomStartTimes, sabotageSystem, disconnectedPlayers, pendingDisconnects) {
    if (this.saveTimer) return;

    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      try {
        const data = this.serialize(
          gameState, roomManager, playerManager,
          roleAbilityState, roomEventLogs, roomStartTimes,
          sabotageSystem, disconnectedPlayers, pendingDisconnects
        );
        this.publishSnapshot(data);
      } catch (e) {
        console.error('[Persistence] Save failed:', e.message);
      }
    }, this.SAVE_INTERVAL_MS);
  }

  write(data, retry = 0) {
    clearTimeout(this.writeRetryTimer);
    this.writeRetryTimer = null;
    try {
      this._ensureDir();
      fs.writeFileSync(TEMP_FILE, JSON.stringify(data), 'utf8');
      fs.renameSync(TEMP_FILE, SAVE_FILE);
    } catch (e) {
      if (retry < 4 && ["EPERM", "EACCES", "EBUSY"].includes(e.code)) {
        this.writeRetryTimer = setTimeout(() => this.write(data, retry + 1), 100 * (retry + 1));
        return;
      }
      console.error('[Persistence] Save failed:', e.message);
    }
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

  saveWorkers(snapshots) {
    const combined = emptySnapshot(Date.now());
    for (const snapshot of snapshots) {
      if (!snapshot) continue;
      for (const field of SNAPSHOT_FIELDS) Object.assign(combined[field], snapshot[field]);
    }
    this.write(combined);
  }

}

module.exports = PersistenceManager;
