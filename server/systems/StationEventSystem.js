// Manages opt-in random station events, warning/active/cooldown timers,
// coupling checks against active sabotages, and safe bulkhead locking.
function createStationEventSystem({ io, roomManager, gameState, Constants, StationRules }) {
  const stationEventTimers = new Map();
  const stationEventState = new Map();
  const stationEventLastEnded = new Map();

  function activeStationEventId(roomId) {
    const ev = stationEventState.get(roomId);
    return ev && ev.phase === 'active' ? ev.id : null;
  }

  function getEventState(roomId) {
    return stationEventState.get(roomId) || null;
  }

  function serializeStationEvent(roomId, serverNow = Date.now()) {
    const ev = stationEventState.get(roomId);
    if (!ev) return null;
    return {
      id: ev.id,
      phase: ev.phase,
      label: ev.label,
      tag: ev.tag,
      warningTag: ev.warningTag,
      icon: ev.icon,
      description: ev.description,
      startedAt: ev.startedAt,
      endsAt: ev.endsAt,
      durationMs: ev.durationMs,
      warningMs: ev.warningMs,
      lockedRooms: ev.lockedRooms ? [...ev.lockedRooms] : [],
      serverNow,
      remainingMs: Math.max(0, ev.endsAt - serverNow),
    };
  }

  function clearStationEventTimers(roomId) {
    const handles = stationEventTimers.get(roomId);
    if (!handles) return;
    if (handles.next) clearTimeout(handles.next);
    if (handles.warn) clearTimeout(handles.warn);
    if (handles.expire) clearTimeout(handles.expire);
    stationEventTimers.delete(roomId);
  }

  function setStationEventHandle(roomId, key, timer) {
    const handles = stationEventTimers.get(roomId) || {};
    if (handles[key]) clearTimeout(handles[key]);
    handles[key] = timer;
    stationEventTimers.set(roomId, handles);
  }

  function clearStationEvent(roomId, reason = 'reset', { keepCooldown = true } = {}) {
    clearStationEventTimers(roomId);
    const ev = stationEventState.get(roomId);
    if (!ev) {
      if (!keepCooldown) stationEventLastEnded.delete(roomId);
      return false;
    }
    stationEventState.delete(roomId);
    const state = gameState.hasRoom(roomId) ? gameState.getState(roomId) : null;
    if (state && Array.isArray(ev.lockedRooms) && ev.lockedRooms.length && state.activeSabotage?.type !== 'doors') {
      for (const room of ev.lockedRooms) {
        if (Object.hasOwn(state.doors, room)) gameState.setDoorLocked(roomId, room, false);
      }
    }
    if (keepCooldown && ev.phase === 'active') stationEventLastEnded.set(roomId, Date.now());
    else if (!keepCooldown) stationEventLastEnded.delete(roomId);
    if (state && roomManager.roomExists(roomId)) {
      io.to(roomId).emit('station_event_cleared', {
        id: ev.id,
        reason,
        lockedRooms: ev.lockedRooms ? [...ev.lockedRooms] : [],
        doors: { ...state.doors },
      });
    }
    return true;
  }

  function scheduleNextStationEvent(roomId, delayOverride = null) {
    if (!roomManager.roomExists(roomId) || !gameState.hasRoom(roomId)) return;
    const settings = roomManager.getSettings(roomId);
    if (!settings?.randomEventsEnabled) return;
    const state = gameState.getState(roomId);
    if (state.phase !== 'gameplay' || stationEventState.has(roomId)) return;
    const lastEnded = stationEventLastEnded.get(roomId) || 0;
    const waitCooldown = Math.max(0, lastEnded + StationRules.EVENT_DEFAULTS.cooldownMs - Date.now());
    const baseDelay = Number.isFinite(delayOverride) ? Math.max(0, delayOverride) : StationRules.EVENT_DEFAULTS.intervalMs;
    const delay = Math.max(baseDelay, waitCooldown);
    const timer = setTimeout(() => {
      const handles = stationEventTimers.get(roomId);
      if (handles?.next === timer) handles.next = null;
      if (!roomManager.roomExists(roomId) || !gameState.hasRoom(roomId)) return;
      if (!roomManager.getSettings(roomId)?.randomEventsEnabled) return;
      const cur = gameState.getState(roomId);
      if (cur.phase !== 'gameplay' || stationEventState.has(roomId)) return;
      const mapId = roomManager.getSettings(roomId)?.mapId || 'station_core';
      const eligible = StationRules.listRandomEvents().filter((spec) => {
        if (spec.id === 'voltage_dip' && mapId !== 'outpost_ring') return false;
        return StationRules.canCombine(cur.activeSabotage?.type, null, spec.id);
      });
      if (!eligible.length) {
        scheduleNextStationEvent(roomId, Math.max(500, StationRules.EVENT_DEFAULTS.intervalMs));
        return;
      }
      const chosen = eligible[Math.floor(Math.random() * eligible.length)];
      triggerStationEventWarning(roomId, chosen.id);
    }, delay);
    setStationEventHandle(roomId, 'next', timer);
  }

  function triggerStationEventWarning(roomId, eventId) {
    if (!roomManager.roomExists(roomId) || !gameState.hasRoom(roomId)) return false;
    if (!roomManager.getSettings(roomId)?.randomEventsEnabled) return false;
    const state = gameState.getState(roomId);
    if (state.phase !== 'gameplay' || stationEventState.has(roomId)) return false;
    const spec = StationRules.getEventSpec(eventId);
    if (!spec || !StationRules.canCombine(state.activeSabotage?.type, null, spec.id)) return false;
    const now = Date.now();
    const endsAt = now + spec.warningMs;
    const ev = {
      id: spec.id,
      phase: 'warning',
      label: spec.label,
      tag: spec.tag,
      warningTag: spec.warningTag,
      icon: spec.icon,
      description: spec.description,
      warningMs: spec.warningMs,
      durationMs: spec.durationMs,
      startedAt: now,
      endsAt,
      lockedRooms: [],
    };
    stationEventState.set(roomId, ev);
    io.to(roomId).emit('station_event_warning', serializeStationEvent(roomId, now));
    const timer = setTimeout(() => {
      const handles = stationEventTimers.get(roomId);
      if (handles?.warn === timer) handles.warn = null;
      if (stationEventState.get(roomId) !== ev) return;
      activateStationEvent(roomId, ev.id);
    }, spec.warningMs);
    setStationEventHandle(roomId, 'warn', timer);
    return true;
  }

  function activateStationEvent(roomId, eventId) {
    if (!roomManager.roomExists(roomId) || !gameState.hasRoom(roomId)) {
      clearStationEventTimers(roomId);
      stationEventState.delete(roomId);
      return false;
    }
    const state = gameState.getState(roomId);
    const spec = StationRules.getEventSpec(eventId);
    if (
      !roomManager.getSettings(roomId)?.randomEventsEnabled ||
      state.phase !== 'gameplay' ||
      !spec ||
      !StationRules.canCombine(state.activeSabotage?.type, null, spec.id)
    ) {
      clearStationEvent(roomId, 'preempted', { keepCooldown: false });
      return false;
    }
    let lockedRooms = [];
    if (spec.id === 'bulkhead_drill') {
      const mapId = roomManager.getSettings(roomId)?.mapId || 'station_core';
      const mapDef = Constants.MAPS[mapId] || Constants.MAPS.station_core;
      const crewRooms = Object.entries(state.players)
        .filter(([id, p]) => state.aliveStatus[id] && p.role === 'human')
        .map(([id, p]) => state.roomMoves[id]?.targetRoom || p.currentRoom);
      const alreadyLocked = Object.keys(state.doors).filter((r) => state.doors[r]);
      const excludedEdges = StationRules.isSystemAffected(state.activeSabotage?.type, null, 'outpost_bridge')
        ? [['Security', 'Communications']]
        : [];
      lockedRooms = StationRules.selectLockableRooms({
        map: mapDef,
        crewRooms,
        repairTarget: 'Security',
        maxLocks: spec.maxLocks || 1,
        blockedRooms: alreadyLocked,
        excludedEdges,
        requireAllCrew: true,
        avoidOccupied: true,
      });
      if (!lockedRooms.length) {
        clearStationEvent(roomId, 'skipped', { keepCooldown: true });
        scheduleNextStationEvent(roomId);
        return false;
      }
      for (const room of lockedRooms) gameState.setDoorLocked(roomId, room, true);
    }
    const now = Date.now();
    const endsAt = now + spec.durationMs;
    const ev = {
      id: spec.id,
      phase: 'active',
      label: spec.label,
      tag: spec.tag,
      warningTag: spec.warningTag,
      icon: spec.icon,
      description: spec.description,
      warningMs: spec.warningMs,
      durationMs: spec.durationMs,
      startedAt: now,
      endsAt,
      lockedRooms,
    };
    stationEventState.set(roomId, ev);
    io.to(roomId).emit('station_event_started', {
      ...serializeStationEvent(roomId, now),
      doors: { ...state.doors },
    });
    const timer = setTimeout(() => {
      const handles = stationEventTimers.get(roomId);
      if (handles?.expire === timer) handles.expire = null;
      if (stationEventState.get(roomId) !== ev) return;
      clearStationEvent(roomId, 'expired', { keepCooldown: true });
      scheduleNextStationEvent(roomId);
    }, spec.durationMs);
    setStationEventHandle(roomId, 'expire', timer);
    return true;
  }

  function cleanupRoom(roomId) {
    clearStationEventTimers(roomId);
    stationEventState.delete(roomId);
    stationEventLastEnded.delete(roomId);
  }

  function resetCooldown(roomId) {
    stationEventLastEnded.delete(roomId);
  }

  return {
    activeStationEventId,
    getEventState,
    serializeStationEvent,
    clearStationEventTimers,
    clearStationEvent,
    scheduleNextStationEvent,
    triggerStationEventWarning,
    activateStationEvent,
    cleanupRoom,
    resetCooldown,
    _timers: stationEventTimers,
    _state: stationEventState,
    _lastEnded: stationEventLastEnded,
  };
}

module.exports = { createStationEventSystem };
