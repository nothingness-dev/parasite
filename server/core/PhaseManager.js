const VALID_TRANSITIONS = {
  'lobby': ['role_reveal'],
  'role_reveal': ['gameplay', 'game_over'],
  'gameplay': ['meeting', 'game_over'],
  'meeting': ['voting', 'game_over'],
  'voting': ['results', 'game_over'],
  'results': ['gameplay', 'game_over'],
  'game_over': ['game_over']
};

class PhaseManager {
  transitionPhase(roomId, newPhase, gameState) {
    const currentPhase = gameState.getPhase(roomId);
    
    if (currentPhase === newPhase) return newPhase;
    
    if (!VALID_TRANSITIONS[currentPhase]) {
      throw new Error(`Invalid current phase: ${currentPhase}`);
    }
    
    if (!VALID_TRANSITIONS[currentPhase].includes(newPhase)) {
      throw new Error(`Invalid transition: ${currentPhase} -> ${newPhase}`);
    }
    
    gameState.setPhase(roomId, newPhase);
    console.log(`Phase: ${currentPhase} -> ${newPhase} in room ${roomId}`);
    return newPhase;
  }
}

module.exports = PhaseManager;
