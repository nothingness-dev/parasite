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

  initializeSabotages(roomId) {
    if (!this.cooldowns.has(roomId)) this.cooldowns.set(roomId, 0);
  }

  cleanupRoom(roomId) {
    this.cooldowns.delete(roomId);
  }

  triggerSabotage(roomId, sabotageType, gameState, io, map = Constants.MAPS.station_core) {
    const now = Date.now();
    const cooldown = this.cooldowns.get(roomId) || 0;
    
    if (now - cooldown < Constants.SABOTAGE_COOLDOWN) throw new Error('Sabotage on cooldown');
    
    const sabotage = Constants.SABOTAGES.find(s => s.type === sabotageType);
    if (!sabotage) throw new Error('Invalid sabotage type');
    const state = gameState.getState(roomId);
    if (state.activeSabotage) throw new Error('Another sabotage is already active');
    
    const duration = sabotageType === 'reactor' ? Constants.REACTOR_TIMER : sabotage.duration;
    const endsAt = now + duration;
    const readyAt = now + Constants.SABOTAGE_COOLDOWN;
    const remainingMs = Math.max(0, endsAt - now);
    gameState.setActiveSabotage(roomId, { ...sabotage, duration, startedAt: now, endsAt });
    this.cooldowns.set(roomId, now);
    
    io.to(roomId).emit('sabotage_triggered', {
      type: sabotageType,
      name: sabotage.name,
      duration,
      startedAt: now,
      endsAt,
      readyAt,
      serverNow: now,
      remainingMs,
    });
    
    switch (sabotageType) {
      case 'lights':
        io.to(roomId).emit('lights_out');
        io.to(roomId).emit('sabotage_effect', {
          type: 'lights',
          message: 'LIGHTS OUT! Emergency lamps only. Restore power in Lab.',
          fixLocation: 'Lab'
        });
        break;
        
      case 'reactor':
        io.to(roomId).emit('reactor_meltdown', {
          duration,
          startedAt: now,
          endsAt,
          serverNow: now,
          remainingMs,
        });
        io.to(roomId).emit('sabotage_effect', {
          type: 'reactor',
          message: 'REACTOR MELTDOWN! Fix in Reactor or everyone dies!',
          fixLocation: 'Reactor'
        });
        break;
        
      case 'doors':
        // Pick a nonempty cut without treating parasite locations as safe rooms.
        // Include pending arrivals so the only repair route never leads into a lock.
        const crew=Object.entries(state.players)
          .filter(([id,p])=>state.aliveStatus[id] && p.role==='human')
          .map(([id,p])=>state.roomMoves[id]?.targetRoom || p.currentRoom);
        const lockedRooms=[];
        for(const candidate of shuffle(map.rooms.filter(r=>r!=='Security'))){
          const blocked=new Set([...lockedRooms,candidate]);
          const reachable=new Set(['Security']);
          for(const node of reachable)for(const next of map.adjacency[node]){
            if(!blocked.has(next))reachable.add(next);
          }
          if(!crew.length||crew.some(room=>reachable.has(room)))lockedRooms.push(candidate);
          if(lockedRooms.length===3)break;
        }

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
        
        break;
        
      case 'comms':
        io.to(roomId).emit('comms_down');
        io.to(roomId).emit('sabotage_effect', {
          type: 'comms',
          message: 'COMMS DOWN! Humans cannot chat. Go to Communications to fix.',
          fixLocation: 'Communications'
        });
        break;
    }
  }

  clearSabotage(roomId, sabotageType, gameState, io, options = {}) {
    if (!gameState.rooms.has(roomId)) return;
    const state = gameState.getState(roomId);
    if (state.activeSabotage?.type === sabotageType) {
      const reason = ['fixed', 'expired', 'reset'].includes(options.reason) ? options.reason : 'fixed';
      const payload = { type: sabotageType, reason };
      if (reason === 'fixed') {
        if (options.fixedBy) payload.fixedBy = options.fixedBy;
        payload.assisted = Boolean(options.assisted);
      }
      gameState.clearActiveSabotage(roomId);
      
      switch (sabotageType) {
        case 'lights': io.to(roomId).emit('lights_restored', { reason }); break;
        case 'reactor': io.to(roomId).emit('reactor_stabilized', { reason }); break;
        case 'doors':
          Object.keys(state.doors).forEach(room => gameState.setDoorLocked(roomId, room, false));
          io.to(roomId).emit('doors_unlocked', { reason });
          break;
        case 'comms': io.to(roomId).emit('comms_restored', { reason }); break;
      }
      
      io.to(roomId).emit('sabotage_cleared', payload);
      io.to(roomId).emit('sabotage_effect_cleared', { type: sabotageType, reason });
    }
  }
}

module.exports = SabotageSystem;
