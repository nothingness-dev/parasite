const fs = require('fs');
const path = require('path');

const SAVE_DIR = path.join(__dirname, '..', 'data');
const SAVE_FILE = path.join(SAVE_DIR, 'game_state.json');
const TEMP_FILE = SAVE_FILE + '.tmp';
const MAX_SAVE_AGE_MS = 24 * 60 * 60 * 1000;

class PersistenceManager {
  constructor() {
    this.saveTimer = null;
    this.SAVE_DEBOUNCE_MS = 1000;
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
        deadChat: state.deadChat,
        meeting: state.meeting || null,
        phaseTiming: state.phaseTiming || null,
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

  restore(data, gameState, roomManager, playerManager, roleAbilityState, roomEventLogs, roomStartTimes, sabotageSystem, disconnectedPlayers, pendingDisconnects, reconnectGraceMs) {
    if (!data || !data.rooms) return false;

    if (data.savedAt && Date.now() - data.savedAt > MAX_SAVE_AGE_MS) {
      console.log('[Persistence] Save too old, ignoring');
      return false;
    }

    for (const [roomId, saved] of Object.entries(data.rooms)) {
      if (saved.phase === 'game_over') continue;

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
        deadChat: saved.deadChat || [],
        meeting: saved.meeting || null,
        phaseTiming: saved.phaseTiming || null,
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
          roomData.players.set(pid, {
            id: pdata.id,
            socketId: null,
            name: pdata.name,
            roomId: pdata.roomId,
            role: pdata.role,
            variant: pdata.variant || null,
            currentRoom: pdata.currentRoom,
            isAlive: pdata.isAlive,
          });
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

    if (data.pendingDisconnects && pendingDisconnects && reconnectGraceMs) {
      const now = Date.now();
      for (const [roomId, playerTimestamps] of Object.entries(data.pendingDisconnects)) {
        const playerMap = new Map();
        for (const [playerId, disconnectedAt] of Object.entries(playerTimestamps)) {
          const elapsed = now - disconnectedAt;
          if (elapsed < reconnectGraceMs) {
            playerMap.set(playerId, { disconnectedAt, timeout: null });
          }
        }
        if (playerMap.size > 0) {
          pendingDisconnects.set(roomId, playerMap);
        }
      }
    }

    const restoredRooms = Object.keys(data.rooms).filter(r => data.rooms[r].phase !== 'game_over');
    console.log(`[Persistence] Restored ${restoredRooms.length} rooms: ${restoredRooms.join(', ') || '(none)'}`);
    return true;
  }

  save(gameState, roomManager, playerManager, roleAbilityState, roomEventLogs, roomStartTimes, sabotageSystem, disconnectedPlayers, pendingDisconnects) {
    if (this.saveTimer) clearTimeout(this.saveTimer);

    this.saveTimer = setTimeout(() => {
      try {
        this._ensureDir();
        const data = this.serialize(
          gameState, roomManager, playerManager,
          roleAbilityState, roomEventLogs, roomStartTimes,
          sabotageSystem, disconnectedPlayers, pendingDisconnects
        );

        const json = JSON.stringify(data);
        fs.writeFileSync(TEMP_FILE, json, 'utf8');
        fs.renameSync(TEMP_FILE, SAVE_FILE);
      } catch (e) {
        console.error('[Persistence] Save failed:', e.message);
      }
    }, this.SAVE_DEBOUNCE_MS);
  }

  saveSync(gameState, roomManager, playerManager, roleAbilityState, roomEventLogs, roomStartTimes, sabotageSystem, disconnectedPlayers, pendingDisconnects) {
    try {
      this._ensureDir();
      const data = this.serialize(
        gameState, roomManager, playerManager,
        roleAbilityState, roomEventLogs, roomStartTimes,
        sabotageSystem, disconnectedPlayers, pendingDisconnects
      );
      const json = JSON.stringify(data);
      fs.writeFileSync(SAVE_FILE, json, 'utf8');
    } catch (e) {
      console.error('[Persistence] Sync save failed:', e.message);
    }
  }

  load() {
    try {
      if (!fs.existsSync(SAVE_FILE)) return null;
      const raw = fs.readFileSync(SAVE_FILE, 'utf8');
      return JSON.parse(raw);
    } catch (e) {
      console.error('[Persistence] Load failed:', e.message);
      return null;
    }
  }

  deleteSave() {
    try {
      if (fs.existsSync(SAVE_FILE)) fs.unlinkSync(SAVE_FILE);
      if (fs.existsSync(TEMP_FILE)) fs.unlinkSync(TEMP_FILE);
    } catch (e) {}
  }

  cleanupGameOverRooms(gameState) {
    for (const [roomId, state] of gameState.rooms.entries()) {
      if (state.phase === 'game_over') {
        gameState.rooms.delete(roomId);
      }
    }
  }
}

module.exports = PersistenceManager;
