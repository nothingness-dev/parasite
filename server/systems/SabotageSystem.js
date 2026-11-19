const Constants = require('../utils/Constants');

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

class SabotageSystem {
  constructor() {
    this.cooldowns = new Map();
  }

  initializeSabotages(roomId, gameState, io) {
    if (!this.cooldowns.has(roomId)) this.cooldowns.set(roomId, 0);
  }

  cleanupRoom(roomId) {
    this.cooldowns.delete(roomId);
  }

  triggerSabotage(roomId, sabotageType, gameState, io, reactorTimers, onReactorExplode) {
    const now = Date.now();
    const cooldown = this.cooldowns.get(roomId) || 0;
    
    if (now - cooldown < Constants.SABOTAGE_COOLDOWN) throw new Error('Sabotage on cooldown');
    
    const sabotage = Constants.SABOTAGES.find(s => s.type === sabotageType);
    if (!sabotage) throw new Error('Invalid sabotage type');
    const state = gameState.getState(roomId);
    if (state.activeSabotage) throw new Error('Another sabotage is already active');
    
    gameState.setActiveSabotage(roomId, { ...sabotage, startedAt: now, endsAt: now + (sabotageType === 'reactor' ? Constants.REACTOR_TIMER : sabotage.duration) });
    this.cooldowns.set(roomId, now);
    
    io.to(roomId).emit('sabotage_triggered', { type: sabotageType, name: sabotage.name, duration: sabotage.duration, readyAt: now + Constants.SABOTAGE_COOLDOWN });
    
    switch (sabotageType) {
      case 'lights':
        io.to(roomId).emit('lights_out');
        io.to(roomId).emit('sabotage_effect', {
          type: 'lights',
          message: 'LIGHTS OUT! Tasks have 50% fail rate. Go to Lab to fix.',
          fixLocation: 'Lab'
        });
        setTimeout(() => this.clearSabotage(roomId, sabotageType, gameState, io, reactorTimers), sabotage.duration);
        break;
        
      case 'reactor':
        io.to(roomId).emit('reactor_meltdown', { duration: Constants.REACTOR_TIMER });
        io.to(roomId).emit('sabotage_effect', {
          type: 'reactor',
          message: 'REACTOR MELTDOWN! Fix in Reactor or everyone dies!',
          fixLocation: 'Reactor'
        });
        const reactorTimer = setTimeout(() => {
          if (!gameState.rooms.has(roomId)) return;
          const state = gameState.getState(roomId);
          if (state.activeSabotage?.type === 'reactor') {
            io.to(roomId).emit('reactor_exploded');
            onReactorExplode();
          }
        }, Constants.REACTOR_TIMER);
        reactorTimers.set(roomId, reactorTimer);
        break;
        
      case 'doors':
        const rooms = [...Constants.ROOMS];
        const parasiteLocations = new Set();
        state.parasiteIds.forEach(pid => {
          if (state.players[pid]) {
            parasiteLocations.add(state.players[pid].currentRoom);
          }
        });
        
        const availableRooms = rooms.filter(r => !parasiteLocations.has(r));
        const shuffled = shuffle(availableRooms);
        const lockedRooms = shuffled.slice(0, Math.min(3, shuffled.length));
        
        lockedRooms.forEach(room => gameState.setDoorLocked(roomId, room, true));
        
        io.to(roomId).emit('doors_locked', { 
          rooms: lockedRooms,
          message: `Doors locked: ${lockedRooms.join(', ')}`
        });
        io.to(roomId).emit('sabotage_effect', {
          type: 'doors',
          message: `Doors locked: ${lockedRooms.join(', ')}. Go to Security to unlock.`,
          fixLocation: 'Security'
        });
        
        setTimeout(() => this.clearSabotage(roomId, sabotageType, gameState, io, reactorTimers), sabotage.duration);
        break;
        
      case 'comms':
        io.to(roomId).emit('comms_down');
        io.to(roomId).emit('sabotage_effect', {
          type: 'comms',
          message: 'COMMS DOWN! Humans cannot chat. Go to Communications to fix.',
          fixLocation: 'Communications'
        });
        setTimeout(() => this.clearSabotage(roomId, sabotageType, gameState, io, reactorTimers), sabotage.duration);
        break;
    }
  }

  clearSabotage(roomId, sabotageType, gameState, io, reactorTimers) {
    if (!gameState.rooms.has(roomId)) return;
    const state = gameState.getState(roomId);
    if (state.activeSabotage?.type === sabotageType) {
      gameState.clearActiveSabotage(roomId);
      
      switch (sabotageType) {
        case 'lights': io.to(roomId).emit('lights_restored'); break;
        case 'reactor': 
          if (reactorTimers.has(roomId)) {
            clearTimeout(reactorTimers.get(roomId));
            reactorTimers.delete(roomId);
          }
          io.to(roomId).emit('reactor_stabilized'); 
          break;
        case 'doors':
          Object.keys(state.doors).forEach(room => gameState.setDoorLocked(roomId, room, false));
          io.to(roomId).emit('doors_unlocked');
          break;
        case 'comms': io.to(roomId).emit('comms_restored'); break;
      }
      
      io.to(roomId).emit('sabotage_cleared', { type: sabotageType });
      io.to(roomId).emit('sabotage_effect_cleared', { type: sabotageType });
    }
  }
}

module.exports = SabotageSystem;
