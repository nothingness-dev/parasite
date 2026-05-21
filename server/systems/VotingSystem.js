class VotingSystem {
  castVote(roomId, playerId, votedPlayerId, gameState) {
    gameState.castVote(roomId, playerId, votedPlayerId);
  }

  checkAllVoted(roomId, gameState, roomManager) {
    const state = gameState.getState(roomId);
    const alivePlayers = roomManager.getPlayers(roomId)
      .filter(p => state.aliveStatus[p.id]);
    
    if (alivePlayers.length === 0) return false;
    
    const votes = state.votes;
    const votedPlayers = Object.keys(votes);
    
    if (votedPlayers.length === 0) return false;
    
    return alivePlayers.every(p => votedPlayers.includes(p.id));
  }

  tallyVotes(roomId, state) {
    const votes = state.votes;
    const voteCount = {};
    
    Object.values(votes).forEach(targetId => {
      if (targetId && targetId !== 'skip') {
        voteCount[targetId] = (voteCount[targetId] || 0) + 1;
      }
    });
    
    let maxVotes = 0;
    let ejected = null;
    let tie = false;
    
    Object.entries(voteCount).forEach(([playerId, count]) => {
      if (count > maxVotes) {
        maxVotes = count;
        ejected = playerId;
        tie = false;
      } else if (count === maxVotes && maxVotes > 0) {
        tie = true;
        ejected = null;
      }
    });
    
    return { voteCount, ejected, tie };
  }
}

module.exports = VotingSystem;