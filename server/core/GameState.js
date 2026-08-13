const Constants = require('../utils/Constants');

class GameState {
  constructor() {
    this.rooms = new Map();
  }

  initializeRoom(roomId) {
    this.rooms.set(roomId, {
      phase: 'lobby',
      players: {},
      aliveStatus: {},
      votes: {},
      sabotages: [],
      activeSabotage: null,
      criticalSabotageTimer: null,
      doors: {},
      emergencyMeetings: 1,
      tasks: {},
      completedTasks: {},
      hostId: null,
      parasiteIds: [],
      deadBodies: [],
      killCooldowns: new Map(),
      deadChat: [],
      meeting: null,
      phaseTiming: null,
    });
  }

  initializeRoomState(roomId) {
    const state = this.getState(roomId);
    state.doors = {
      Lab: false, Reactor: false, Security: false, 
      Storage: false, MedBay: false, Communications: false
    };
    state.activeSabotage = null;
    state.criticalSabotageTimer = null;
    state.emergencyMeetings = 1;
    state.deadChat = [];
  }

  hasRoom(roomId) { return this.rooms.has(roomId); }

  getState(roomId) {
    if (!this.rooms.has(roomId)) throw new Error('Room not found');
    return this.rooms.get(roomId);
  }

  getPhase(roomId) { return this.getState(roomId).phase; }
  setPhase(roomId, phase) { this.getState(roomId).phase = phase; }
  setHost(roomId, hostId) { this.getState(roomId).hostId = hostId; }
  getHost(roomId) { return this.getState(roomId).hostId; }

  setParasiteIds(roomId, ids) { this.getState(roomId).parasiteIds = ids; }
  getParasiteIds(roomId) { return this.getState(roomId).parasiteIds; }
  isParasite(roomId, playerId) { return this.getState(roomId).parasiteIds.includes(playerId); }

  setPlayerRoles(roomId, assignments) {
    const state = this.getState(roomId);
    const parasiteIds = [];
    assignments.forEach(a => {
      state.players[a.playerId] = { name: a.name || 'Unknown', role: a.role, currentRoom: 'Lab', isAlive: true };
      state.aliveStatus[a.playerId] = true;
      if (a.role === 'parasite') parasiteIds.push(a.playerId);
    });
    state.parasiteIds = parasiteIds;
  }

  setTasks(roomId, tasks) {
    this.getState(roomId).tasks = tasks;
    this.getState(roomId).completedTasks = {};
  }

  getPlayerTasks(roomId, playerId) { return this.getState(roomId).tasks[playerId] || []; }
  getPlayerRoom(roomId, playerId) { return this.getState(roomId).players[playerId]?.currentRoom || 'Lab'; }
  
  updatePlayerRoom(roomId, playerId, room) {
    const state = this.getState(roomId);
    if (state.players[playerId]) state.players[playerId].currentRoom = room;
  }

  completeTask(roomId, playerId, taskId) {
    const state = this.getState(roomId);
    if (!state.completedTasks[playerId]) state.completedTasks[playerId] = [];
    if (!state.completedTasks[playerId].includes(taskId)) state.completedTasks[playerId].push(taskId);
  }

  setPlayerAlive(roomId, playerId, alive) {
    const state = this.getState(roomId);
    state.aliveStatus[playerId] = alive;
    if (state.players[playerId]) state.players[playerId].isAlive = alive;
  }

  killPlayer(roomId, playerId, killerId, room) {
    const state = this.getState(roomId);
    this.setPlayerAlive(roomId, playerId, false);
    
    const body = {
      bodyId: 'body_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
      playerId,
      playerName: state.players[playerId]?.name || 'Unknown',
      room,
      killedBy: killerId,
      discoveredBy: [],
      reported: false,
      timestamp: Date.now()
    };
    
    state.deadBodies.push(body);
    return body;
  }


  isBodyDecayed(body) {
    if (!body || body.reported) return false;
    const timestamp = Number(body.timestamp);
    return !Number.isFinite(timestamp) || Date.now() - timestamp >= Constants.BODY_DECAY_MS;
  }

  getVisibleBodies(roomId, playerId) {
    const state = this.getState(roomId);
    const playerRoom = this.getPlayerRoom(roomId, playerId);
    const isParasite = state.parasiteIds.includes(playerId);
    const isDead = !state.aliveStatus[playerId];
    
    return state.deadBodies.filter(body => {
      if (this.isBodyDecayed(body)) return false;
      if (isParasite || isDead) return true;
      if (body.room === playerRoom) return true;
      if (body.reported) return true;
      
      return false;
    });
  }
  discoverBody(roomId, playerId, bodyId) {
    const state = this.getState(roomId);
    const body = state.deadBodies.find(b => b.bodyId === bodyId);
    if (body && !Array.isArray(body.discoveredBy)) body.discoveredBy = [];
    if (body && !body.discoveredBy.includes(playerId)) {
      body.discoveredBy.push(playerId);
    }
    return body || null;
  }
  reportBody(roomId, playerId, bodyId) {
    const state = this.getState(roomId);
    const body = state.deadBodies.find(b => b.bodyId === bodyId);
    if (body) {
      if (!body.discoveredBy.includes(playerId)) {
        body.discoveredBy.push(playerId);
      }
      body.reported = true;
    }
    return body || null;
  }

  getKillCooldown(roomId, parasiteId) {
    return this.getState(roomId).killCooldowns.get(parasiteId) || 0;
  }

  setKillCooldown(roomId, parasiteId, time) {
    this.getState(roomId).killCooldowns.set(parasiteId, time);
  }

  addDeadChat(roomId, message) {
    const state = this.getState(roomId);
    state.deadChat.push({ ...message, timestamp: Date.now() });
    if (state.deadChat.length > 100) state.deadChat.splice(0, state.deadChat.length - 100);
  }

  getDeadChat(roomId) { return this.getState(roomId).deadChat || []; }
  clearVotes(roomId) { this.getState(roomId).votes = {}; }
  castVote(roomId, voterId, targetId) { this.getState(roomId).votes[voterId] = targetId; }
  setActiveSabotage(roomId, sabotage) { this.getState(roomId).activeSabotage = sabotage; }
  clearActiveSabotage(roomId) { this.getState(roomId).activeSabotage = null; }
  useEmergencyMeeting(roomId) { this.getState(roomId).emergencyMeetings--; }
  setDoorLocked(roomId, room, locked) { this.getState(roomId).doors[room] = locked; }

  deleteRoom(roomId) { this.rooms.delete(roomId); }

  getPlayersInRoom(roomId, targetRoom) {
    const state = this.getState(roomId);
    return Object.entries(state.players)
      .filter(([id, data]) => data.currentRoom === targetRoom && state.aliveStatus[id])
      .map(([id]) => id);
  }
}

module.exports = GameState;
