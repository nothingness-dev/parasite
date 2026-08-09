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
      if (targetId) {
        voteCount[targetId] = (voteCount[targetId] || 0) + 1;
      }
    });

    const entries = Object.entries(voteCount);
    if (!entries.length) return { voteCount, ejected: null, tie: false, skipped: true };

    const maxVotes = Math.max(...entries.map(([, count]) => count));
    const leaders = entries.filter(([, count]) => count === maxVotes).map(([targetId]) => targetId);
    const tie = leaders.length > 1;
    const skipped = !tie && leaders[0] === 'skip';
    const ejected = !tie && !skipped ? leaders[0] : null;

    return { voteCount, ejected, tie, skipped };
  }
}

module.exports = VotingSystem;
