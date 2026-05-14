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

  createRoom(roomId, host) {
    this.rooms.set(roomId, {
      id: roomId,
      hostId: host.id,
      players: new Map(),
      settings: { maxPlayers: 10 },
      createdAt: Date.now()
    });
    this.addPlayer(roomId, host);
  }

  addPlayer(roomId, player) {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Room not found');
    room.players.set(player.id, player);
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