class EventValidator {
  validatePlayerName(name) {
    if (!name || typeof name !== 'string') throw new Error('Invalid player name');
    const trimmed = name.trim();
    if (trimmed.length < 2 || trimmed.length > 20) throw new Error('Player name must be 2-20 characters');
  }

  validateRoomId(roomId) {
    if (!roomId || typeof roomId !== 'string' || roomId.length !== 6) throw new Error('Invalid room ID');
  }

  validateMove(roomId, playerId, targetRoom, gameState, roomManager) {
    const state = gameState.getState(roomId);
    
    if (state.phase !== 'gameplay') throw new Error('Cannot move during this phase');
    if (!state.aliveStatus[playerId]) throw new Error('Dead players cannot move');
    if (state.doors[targetRoom]) throw new Error('This room is locked');
    
    const validRooms = ['Lab', 'Reactor', 'Security', 'Storage', 'MedBay', 'Communications'];
    if (!validRooms.includes(targetRoom)) throw new Error('Invalid room');
  }

  validateTaskCompletion(roomId, playerId, taskId, gameState) {
    const state = gameState.getState(roomId);
    
    if (state.phase !== 'gameplay') throw new Error('Cannot complete tasks now');
    if (!state.aliveStatus[playerId]) throw new Error('Dead players cannot do tasks');
    if (state.players[playerId]?.role !== 'human') throw new Error('Only humans can complete tasks');
    
    const playerTasks = state.tasks[playerId] || [];
    const task = playerTasks.find(t => t.id === taskId);
    if (!task) throw new Error('Invalid task');
    if ((state.completedTasks[playerId] || []).includes(taskId)) throw new Error('Task already completed');
    
    const playerRoom = state.players[playerId]?.currentRoom;
    if (task.room && playerRoom !== task.room) {
      throw new Error(`Must be in ${task.room}. You are in ${playerRoom}`);
    }
  }

  validateVote(roomId, playerId, votedId, gameState) {
    const state = gameState.getState(roomId);
    if (state.phase !== 'voting') throw new Error('Cannot vote now');
    if (state.votes[playerId]) throw new Error('Already voted');
    if (!state.aliveStatus[playerId]) throw new Error('Dead players cannot vote');
  }
}

module.exports = EventValidator;