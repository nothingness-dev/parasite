const Constants = require('../utils/Constants');

class InfectionSystem {
  constructor() {
    this.infectionIntervals = new Map();
    this.cooldowns = new Map();
    this.stageTimers = new Map();
  }

  initialize(roomId, gameState, io, playerManager, checkGameEnd) {
    this.stopInfections(roomId);
    
    this.infectionIntervals.set(roomId, setInterval(() => {
      this.processInfections(roomId, gameState, io, playerManager, checkGameEnd);
    }, 1000));
    
    this.cooldowns.set(roomId, new Map());
    this.stageTimers.set(roomId, new Map());
  }

  processInfections(roomId, gameState, io, playerManager, checkGameEnd) {
    const state = gameState.getState(roomId);
    if (state.phase !== 'gameplay') return;
    

    Object.entries(state.players).forEach(([playerId, data]) => {
      if (!state.aliveStatus[playerId]) return;
      
      const stage = state.infectionStage[playerId] || 'clean';
      
      if (stage === 'exposed') {
        const timer = this.stageTimers.get(roomId)?.get(playerId) || 0;
        this.stageTimers.get(roomId)?.set(playerId, timer + 1);
        
        if (timer >= 10) {
          gameState.setInfectionStage(roomId, playerId, 'infected');
          this.stageTimers.get(roomId)?.delete(playerId);
          
          const player = playerManager.getPlayer(playerId);
          io.to(roomId).emit('infection_progress', {
            playerId, playerName: player?.name || 'Unknown',
            stage: 'infected',
            message: `${player?.name} is now visibly infected!`
          });
        }
      } else if (stage === 'infected') {
        const timer = this.stageTimers.get(roomId)?.get(playerId) || 0;
        this.stageTimers.get(roomId)?.set(playerId, timer + 1);
        
        if (timer >= 15) {
          gameState.setInfectionStage(roomId, playerId, 'converted');
          
          const player = playerManager.getPlayer(playerId);
          if (player) {
            player.role = 'parasite';
            
            const playerSocket = io.sockets.sockets.get(player.socketId);
            if (playerSocket) {
              playerSocket.emit('you_converted', {
                message: '🦠 You have been fully converted! You are now a Parasite!',
                newRole: 'parasite'
              });
            }
          }
          
          this.stageTimers.get(roomId)?.delete(playerId);
          
          io.to(roomId).emit('player_converted', {
            playerId,
            playerName: player?.name || 'Unknown',
            message: `${player?.name} has been fully converted!`
          });
          
          checkGameEnd(roomId);
        }
      }
    });
  }

  checkInfection(roomId, playerId, targetRoom, gameState, io, playerManager) {
    const state = gameState.getState(roomId);
    const player = state.players[playerId];
    
    if (!player || player.role !== 'parasite') return;
    if (!player.isAlive) return;
    
    const cooldowns = this.cooldowns.get(roomId) || new Map();
    if (cooldowns.has(playerId) && Date.now() - cooldowns.get(playerId) < Constants.INFECTION_COOLDOWN) {
      return;
    }
    
    const playersInRoom = gameState.getPlayersInRoom(roomId, targetRoom)
      .filter(id => 
        id !== playerId && 
        state.players[id]?.isAlive && 
        state.players[id]?.role === 'human' &&
        (state.infectionStage[id] || 'clean') === 'clean'
      );
    
    if (playersInRoom.length > 0) {
      const targetId = playersInRoom[Math.floor(Math.random() * playersInRoom.length)];
      this.infectPlayer(roomId, playerId, targetId, gameState, io, playerManager);
    }
  }

  infectPlayer(roomId, parasiteId, targetId, gameState, io, playerManager) {
    const state = gameState.getState(roomId);
    
    if ((state.infectionStage[targetId] || 'clean') !== 'clean') return;
    
    const cooldowns = this.cooldowns.get(roomId) || new Map();
    cooldowns.set(parasiteId, Date.now());
    this.cooldowns.set(roomId, cooldowns);
    
    gameState.setInfectionStage(roomId, targetId, 'exposed');
    
    if (!this.stageTimers.has(roomId)) {
      this.stageTimers.set(roomId, new Map());
    }
    this.stageTimers.get(roomId).set(targetId, 0);
    
    const targetPlayer = playerManager.getPlayer(targetId);
    const targetSocket = io.sockets.sockets.get(targetPlayer?.socketId);
    if (targetSocket) {
      targetSocket.emit('you_exposed', {
        message: '⚠️ You have been exposed to the parasite! You feel strange...',
        stage: 'exposed'
      });
    }
    
    const parasitePlayer = playerManager.getPlayer(parasiteId);
    const parasiteSocket = io.sockets.sockets.get(parasitePlayer?.socketId);
    if (parasiteSocket) {
      parasiteSocket.emit('infection_success', {
        targetId,
        targetName: targetPlayer?.name || 'Unknown',
        message: `You exposed ${targetPlayer?.name} to the parasite!`
      });
    }
  }

  stopInfections(roomId) {
    if (this.infectionIntervals.has(roomId)) {
      clearInterval(this.infectionIntervals.get(roomId));
      this.infectionIntervals.delete(roomId);
    }
    if (this.cooldowns.has(roomId)) this.cooldowns.delete(roomId);
    if (this.stageTimers.has(roomId)) this.stageTimers.delete(roomId);
  }
}

module.exports = InfectionSystem;