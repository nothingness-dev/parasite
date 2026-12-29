const Constants = require('../utils/Constants');
const { ensureSeats } = require('../core/SuitIdentity');
const BalanceRules = require('../../public/js/balance-rules');

function clampInt(val, min, max, fallback) {
  const n = parseInt(val, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeSettings(input) {
  if (!input || typeof input !== 'object') return {};
  const out = {};
  if (input.maxPlayers !== undefined) out.maxPlayers = clampInt(input.maxPlayers, 4, 15, 10);
  if (input.killCooldown !== undefined) out.killCooldown = clampInt(input.killCooldown, 10000, 120000, 45000);
  if (input.meetingDuration !== undefined) out.meetingDuration = clampInt(input.meetingDuration, 10000, 120000, 30000);
  if (input.votingDuration !== undefined) out.votingDuration = clampInt(input.votingDuration, 5000, 60000, 20000);
  if (input.taskCount !== undefined) out.taskCount = clampInt(input.taskCount, 1, 8, 3);
  if (input.parasiteCount !== undefined) {
    out.parasiteCount = input.parasiteCount === null || input.parasiteCount === '' || input.parasiteCount === 'auto'
      ? null
      : clampInt(input.parasiteCount, 1, 4, null);
  }
  if (input.anonymousVoting !== undefined) out.anonymousVoting = !!input.anonymousVoting;
  if (input.revealEjected !== undefined) out.revealEjected = !!input.revealEjected;
  if (input.mapId !== undefined && Constants.MAPS[input.mapId]) out.mapId = input.mapId;
  if (input.enableRoleVariants !== undefined) out.enableRoleVariants = !!input.enableRoleVariants;
  if (input.experimentalParasiteMechanics !== undefined) out.experimentalParasiteMechanics = !!input.experimentalParasiteMechanics;
  if (input.randomEventsEnabled !== undefined) out.randomEventsEnabled = !!input.randomEventsEnabled;
  return out;
}

class RoomManager {
  constructor() {
    this.rooms = new Map();
  }

  generateRoomId() {
    let id;
    do {
      id = Math.random().toString(36).substring(2, 8).toUpperCase();
    } while (this.rooms.has(id));
    return id;
  }

  defaultSettings() {
    return {
      maxPlayers: 10,
      killCooldown: 45000,
      meetingDuration: 30000,
      votingDuration: 20000,
      taskCount: 3,
      parasiteCount: null,
      anonymousVoting: true,
      revealEjected: true,
      mapId: 'station_core',
      enableRoleVariants: true,
      experimentalParasiteMechanics: false,
      randomEventsEnabled: false,
    };
  }

  createRoom(roomId, host, settingsOverride = {}) {
    const settings = Object.assign(this.defaultSettings(), sanitizeSettings(settingsOverride));
    if (!BalanceRules.isValidParasiteRatio(settings.maxPlayers, settings.parasiteCount)) {
      throw new Error('Choose fewer parasites for this crew limit.');
    }
    this.rooms.set(roomId, {
      id: roomId,
      hostId: host.id,
      players: new Map(),
      settings,
      createdAt: Date.now()
    });
    this.addPlayer(roomId, host);
  }

  getSettings(roomId) {
    const room = this.rooms.get(roomId);
    return room ? room.settings : this.defaultSettings();
  }

  updateSettings(roomId, partial) {
    const room = this.rooms.get(roomId);
    if (!room) return null;
    const next = sanitizeSettings(partial);
    const mergedMax = next.maxPlayers !== undefined ? next.maxPlayers : room.settings.maxPlayers;
    const mergedParasites = next.parasiteCount !== undefined ? next.parasiteCount : room.settings.parasiteCount;
    if (next.maxPlayers !== undefined && next.maxPlayers < room.players.size) {
      throw new Error('Capacity cannot be lower than the current crew size');
    }
    if (!BalanceRules.isValidParasiteRatio(mergedMax, mergedParasites)) {
      throw new Error('Choose fewer parasites for this crew limit.');
    }
    Object.assign(room.settings, next);
    return room.settings;
  }

  addPlayer(roomId, player) {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Room not found');
    room.players.set(player.id, player);
    ensureSeats(room.players.values());
  }

  removePlayer(roomId, playerId) {
    const room = this.rooms.get(roomId);
    if (room) {
      room.players.delete(playerId);
      if (room.hostId === playerId && room.players.size > 0) {
        room.hostId = room.players.values().next().value.id;
      }
    }
  }

  getPlayer(roomId, playerId) {
    const room = this.rooms.get(roomId);
    return room ? room.players.get(playerId) : null;
  }

  getPlayers(roomId) {
    const room = this.rooms.get(roomId);
    return room ? Array.from(room.players.values()) : [];
  }

  getPlayerCount(roomId) {
    const room = this.rooms.get(roomId);
    return room ? room.players.size : 0;
  }

  getHostId(roomId) {
    const room = this.rooms.get(roomId);
    return room ? room.hostId : null;
  }

  isRoomFull(roomId) {
    const room = this.rooms.get(roomId);
    return room ? room.players.size >= room.settings.maxPlayers : true;
  }

  roomExists(roomId) {
    return this.rooms.has(roomId);
  }

  deleteRoom(roomId) {
    this.rooms.delete(roomId);
  }
}

module.exports = RoomManager;