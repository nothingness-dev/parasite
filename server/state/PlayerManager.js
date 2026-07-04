const { v4: uuidv4 } = require('uuid');

class PlayerManager {
  constructor() {
    this.players = new Map();
    this.socketToPlayer = new Map();
  }

  createPlayer(socketId, name, roomId) {
    const id = uuidv4().substring(0, 8);
    const player = {
      id, socketId, name, roomId,
      role: null,
      currentRoom: 'Lab',
      isAlive: true
    };
    
    this.players.set(id, player);
    this.socketToPlayer.set(socketId, id);
    return player;
  }

  getPlayer(playerId) {
    return this.players.get(playerId) || null;
  }

  getPlayerBySocket(socketId) {
    const playerId = this.socketToPlayer.get(socketId);
    if (!playerId) return null;
    return this.players.get(playerId);
  }

  setPlayerAlive(playerId, alive) {
    const player = this.players.get(playerId);
    if (player) player.isAlive = alive;
  }

  rebindSocket(playerId, newSocketId) {
    const player = this.players.get(playerId);
    if (!player) return null;
    this.socketToPlayer.delete(player.socketId);
    player.socketId = newSocketId;
    this.socketToPlayer.set(newSocketId, playerId);
    return player;
  }

  removePlayer(playerId) {
    const player = this.players.get(playerId);
    if (player) {
      this.socketToPlayer.delete(player.socketId);
      this.players.delete(playerId);
    }
  }
}

module.exports = PlayerManager;
