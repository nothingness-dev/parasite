// Manages opt-in gradual room contamination escalation, visit log
// formatting for Detective/Camera anomalies, and timer cleanup.
function createContaminationSystem({ io, roomManager, gameState, roleAbilityState, Constants, RoleSpec, emitClue, triggerSave }) {
  const contaminationTimers = new Map();

  function clearContaminationTimers(roomId, room = null) {
    for (const [key, timer] of contaminationTimers) {
      if (!key.startsWith(`${roomId}:`)) continue;
      if (room && key !== `${roomId}:${room}`) continue;
      clearTimeout(timer);
      contaminationTimers.delete(key);
    }
  }

  function sanitizeContamination(abilityState) {
    const out = {};
    const map = abilityState?.contamination || {};
    for (const [room, entry] of Object.entries(map)) {
      if (!Constants.ROOMS.includes(room) || !entry || !(entry.level >= 1)) continue;
      const level = Math.min(RoleSpec.EXPERIMENTAL.contaminationMaxLevel, Math.floor(entry.level));
      out[room] = {
        level,
        stage: RoleSpec.EXPERIMENTAL.stages[level] || 'TRACE',
      };
    }
    return out;
  }

  function pushVisitLog(ability, state, room, entry) {
    if (!ability || !Constants.ROOMS.includes(room) || state.activeSabotage?.type === 'lights') return;
    const roomVisitLog = (ability.roomVisitLog ??= {});
    const visits = (roomVisitLog[room] ??= []);
    visits.push(entry);
    if (visits.length > 8) visits.shift();
  }

  function formatVisitLog(ability, room, limit, now = Date.now()) {
    return (ability?.roomVisitLog?.[room] || []).slice(-limit).map((v) => ({
      playerName: v.playerName,
      secondsAgo: Math.max(0, Math.round((now - v.time) / 1000)),
      signal: v.spoofed ? 'unstable' : v.signal === 'hatch' ? 'hatch' : 'verified',
    }));
  }

  function scheduleContaminationStep(roomId, room) {
    const key = `${roomId}:${room}`;
    clearContaminationTimers(roomId, room);
    if (!roomManager.roomExists(roomId) || !gameState.hasRoom(roomId)) return;
    const state = gameState.getState(roomId);
    if (state.phase !== 'gameplay') return;
    const ability = roleAbilityState.get(roomId);
    const entry = ability?.contamination?.[room];
    if (!entry || entry.level < 1 || entry.level >= RoleSpec.EXPERIMENTAL.contaminationMaxLevel) return;
    const timer = setTimeout(() => {
      contaminationTimers.delete(key);
      if (!roomManager.roomExists(roomId) || !gameState.hasRoom(roomId)) return;
      const curState = gameState.getState(roomId);
      if (curState.phase !== 'gameplay') return;
      const curAbility = roleAbilityState.get(roomId);
      const curEntry = curAbility?.contamination?.[room];
      if (!curEntry || curEntry.level >= RoleSpec.EXPERIMENTAL.contaminationMaxLevel) return;
      curEntry.level += 1;
      curEntry.lastEscalatedAt = Date.now();
      const stage = RoleSpec.EXPERIMENTAL.stages[curEntry.level] || 'HAZARD';
      io.to(roomId).emit('contamination_updated', {
        room,
        level: curEntry.level,
        stage,
        contamination: sanitizeContamination(curAbility),
      });
      emitClue(roomId, 'contaminate', `Bio-residue escalating in ${room} (${stage})`);
      triggerSave();
      scheduleContaminationStep(roomId, room);
    }, RoleSpec.EXPERIMENTAL.contaminationStepMs);
    contaminationTimers.set(key, timer);
  }

  return {
    clearContaminationTimers,
    sanitizeContamination,
    pushVisitLog,
    formatVisitLog,
    scheduleContaminationStep,
    _timers: contaminationTimers,
  };
}

module.exports = { createContaminationSystem };
