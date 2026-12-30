// Owns authoritative room positions, reach/LOS validation, corridor transit
// timers, and reconnect restoration of in-flight moves.
function createSpatialRuntime({
  io,
  gameState,
  roomManager,
  roleAbilityState,
  activeRepairs,
  Constants,
  RoomPaths,
  Visibility,
  Operations,
  getActiveTaskId,
  pushVisitLog,
  logEvent,
  eventActor,
  notifyBodyDiscovery,
  sendPersonalizedRoomData,
  triggerSave,
  logMove,
}) {
  const roomMoveTimers = new Map();

  function spatialScene(roomId, player) {
    return RoomPaths.layout(player.currentRoom, roomManager.getSettings(roomId).mapId);
  }

  function spatialPosition(roomId, player, now = Date.now()) {
    const scene = spatialScene(roomId, player);
    if (player.interiorWalk?.room === player.currentRoom && RoomPaths.pointValid(scene, player.interiorWalk.to)) {
      return RoomPaths.sample(player.interiorWalk, now);
    }
    const ids = Visibility.walkRecipients(gameState.getState(roomId), roomManager.getPlayers(roomId), player).map((p) => p.id);
    return RoomPaths.spawnPositions(scene, ids)[player.id] || RoomPaths.project(scene, { x: 600, y: 300 });
  }

  function isInTransit(roomId, playerId) {
    return Boolean(gameState.rooms.get(roomId)?.roomMoves[playerId]);
  }

  function hasMoveTimer(roomId, playerId) {
    return Boolean(roomMoveTimers.get(roomId)?.has(playerId));
  }

  function clearPlayerMove(roomId, playerId) {
    const moves = gameState.rooms.get(roomId)?.roomMoves;
    const hadMove = Boolean(moves && Object.hasOwn(moves, playerId));
    if (hadMove) delete moves[playerId];
    const timers = roomMoveTimers.get(roomId);
    const handles = timers?.get(playerId);
    if (handles) {
      clearInterval(handles.intervalId);
      clearTimeout(handles.timeoutId);
      timers.delete(playerId);
      if (timers.size === 0) roomMoveTimers.delete(roomId);
    }
    return hadMove;
  }

  function clearRoomMoves(roomId) {
    const players = Object.keys(gameState.rooms.get(roomId)?.roomMoves || {});
    for (const playerId of players) clearPlayerMove(roomId, playerId);
    return players.length > 0;
  }

  function requireSpatialActor(roomId, player, allowBusy = false, actionLabel = 'interact') {
    const state = gameState.getState(roomId);
    if (!state.aliveStatus[player.id]) throw new Error(`Dead cannot ${actionLabel}`);
    if (state.phase !== 'gameplay') throw new Error(`Cannot ${actionLabel} during ${String(state.phase || 'menu').replaceAll('_', ' ')}`);
    if (isInTransit(roomId, player.id)) throw new Error('Finish travelling first');
    if (!allowBusy && (activeRepairs.has(roomId + ':' + player.id) || getActiveTaskId(roomId, player.id) || Date.now() < (player.interiorActionUntil || 0))) {
      throw new Error('Finish your current interaction first');
    }
  }

  function requireSpatialPoint(roomId, player, point, action, allowBusy = false) {
    const labels = {
      kill: 'the player',
      protect: 'the player',
      report: 'the body',
      clean: 'the body',
      task: 'the task station',
      fix: 'the repair station',
      exit: 'the exit',
      vent: 'the vent',
      camera: 'the camera console',
      inspect: 'the inspection console',
      meeting: 'the emergency panel',
      sabotage: 'the sabotage console',
    };
    const verb = {
      kill: 'kill',
      protect: 'protect',
      report: 'report',
      clean: 'clean',
      task: 'use tasks',
      fix: 'repair',
      exit: 'move',
      vent: 'vent',
      camera: 'use cameras',
      inspect: 'inspect',
      meeting: 'call',
      sabotage: 'sabotage',
    }[action] || 'interact';
    requireSpatialActor(roomId, player, allowBusy, verb);
    const scene = spatialScene(roomId, player);
    const from = spatialPosition(roomId, player);
    const reach = RoomPaths.REACH[action] || 90;
    const label = labels[action] || 'the console';
    if (!point) throw new Error(`Target unavailable for ${label}.`);
    const dist = RoomPaths.distance(from, point);
    if (dist > reach) throw new Error(`Out of range for ${label} (${Math.ceil(dist)} / ${reach} units). Move closer.`);
    if (!RoomPaths.segmentClear(scene, from, point, 0)) throw new Error(`Blocked by equipment or wall. Move into clear view of ${label}.`);
  }

  function setInteriorPosition(player, position, at) {
    player.interiorWalk = { room: player.currentRoom, to: position, path: [position], startedAt: at, duration: 0 };
  }

  function freezeSpatialPlayer(roomId, player) {
    const point = spatialPosition(roomId, player);
    const now = Date.now();
    setInteriorPosition(player, point, now);
    Visibility.walkRecipients(gameState.getState(roomId), roomManager.getPlayers(roomId), player).forEach((p) => {
      io.sockets.sockets.get(p.socketId)?.emit('room_walk', { playerId: player.id, ...player.interiorWalk, sentAt: now });
    });
    return point;
  }

  function bodyPosition(roomId, body) {
    return body.position || RoomPaths.project(RoomPaths.layout(body.room, roomManager.getSettings(roomId).mapId), {
      x: RoomPaths.WORLD.width / 2,
      y: RoomPaths.WORLD.height / 2,
    });
  }

  function roomMovePayload(move) {
    return {
      to: move.targetRoom,
      from: move.fromRoom,
      ...(move.passageId ? { passageId: move.passageId, lane: move.lane, pad: move.pad, turnAt: move.turnAt, charged: !!move.charged } : {}),
      duration: move.duration,
      remainingMs: Math.max(0, move.endsAt - Date.now()),
    };
  }

  function completeRoomMove(roomId, playerId, move) {
    const state = gameState.rooms.get(roomId);
    if (state?.roomMoves[playerId] !== move) return;

    clearPlayerMove(roomId, playerId);
    const player = roomManager.getPlayer(roomId, playerId);
    if (!player || state.phase !== 'gameplay' || !state.aliveStatus[playerId] || player.currentRoom !== move.fromRoom) {
      triggerSave({ immediate: true });
      return;
    }

    const { fromRoom, targetRoom, endsAt } = move;
    if (move.turnAt != null) {
      setInteriorPosition(player, RoomPaths.exitLanding(spatialScene(roomId, player), targetRoom), endsAt);
      state.moveCooldowns[playerId] = endsAt;
      const channel = io.sockets.sockets.get(player.socketId);
      channel?.emit('room_moved', { playerId, currentRoom: fromRoom, interior: { ...player.interiorWalk, sentAt: Date.now() } });
      channel?.emit('move_completed', { room: fromRoom, returned: true });
      sendPersonalizedRoomData(roomId);
      triggerSave({ immediate: true });
      return;
    }
    gameState.updatePlayerRoom(roomId, playerId, targetRoom);
    player.currentRoom = targetRoom;
    state.moveCooldowns[playerId] = endsAt - (move.charged ? 1000 : 0);
    setInteriorPosition(player, RoomPaths.exitLanding(spatialScene(roomId, player), fromRoom), endsAt);

    const ability = roleAbilityState.get(roomId);
    pushVisitLog(ability, state, targetRoom, { playerName: player.name, time: endsAt });
    logMove(roomId, player.name, fromRoom, targetRoom);
    logEvent(roomId, 'move', player.name + ' arrived in ' + targetRoom, targetRoom, player.id, {
      fromRoom,
      participants: [eventActor(player, 'mover')],
    });
    triggerSave({ immediate: true });

    const socket = io.sockets.sockets.get(player.socketId);
    socket?.emit('room_moved', { playerId, currentRoom: targetRoom, interior: { ...player.interiorWalk, sentAt: Date.now() } });
    socket?.emit('move_completed', { room: targetRoom });
    sendPersonalizedRoomData(roomId);
    if (player.role === 'human') {
      const body = state.deadBodies.find((item) => item.room === targetRoom && !item.reported && !gameState.isBodyDecayed(item));
      if (body && notifyBodyDiscovery(roomId, player, body)) triggerSave();
    }
  }

  function scheduleRoomMove(roomId, playerId, move) {
    const remaining = move.endsAt - Date.now();
    if (remaining <= 0) {
      completeRoomMove(roomId, playerId, move);
      return false;
    }

    const intervalId = setInterval(() => {
      const progress = 100 * (1 - Math.max(0, move.endsAt - Date.now()) / move.duration);
      const player = roomManager.getPlayer(roomId, playerId);
      const state = gameState.rooms.get(roomId);
      if (state?.roomMoves[playerId] !== move) return;
      const contacts = Operations.contacts(state, playerId, Date.now(), (id) => roomManager.getPlayer(roomId, id)?.name);
      io.sockets.sockets.get(player?.socketId)?.emit('move_progress_update', {
        progress: Math.max(0, Math.round(progress)),
        passageId: move.passageId,
        contacts,
      });
    }, move.duration / 10);
    const timeoutId = setTimeout(() => completeRoomMove(roomId, playerId, move), remaining);
    const timers = roomMoveTimers.get(roomId) || new Map();
    timers.set(playerId, { intervalId, timeoutId });
    roomMoveTimers.set(roomId, timers);
    return true;
  }

  function restoreRoomMoves(roomId, state) {
    const mapId = roomManager.getSettings(roomId).mapId;
    const map = Constants.MAPS[mapId] || Constants.MAPS.station_core;
    for (const [playerId, move] of Object.entries(state.roomMoves)) {
      const player = roomManager.getPlayer(roomId, playerId);
      if (player && move?.departure && Number.isFinite(move.departure.x) && Number.isFinite(move.departure.y)) {
        move.departure = RoomPaths.project(spatialScene(roomId, player), move.departure);
      }
      if (
        !player ||
        !state.aliveStatus[playerId] ||
        move?.fromRoom !== player.currentRoom ||
        move?.fromRoom !== state.players[playerId]?.currentRoom ||
        !map.adjacency[player.currentRoom]?.includes(move?.targetRoom) ||
        !Number.isSafeInteger(move.duration) ||
        move.duration <= 0 ||
        !Number.isSafeInteger(move.endsAt) ||
        !RoomPaths.pointValid(spatialScene(roomId, player), move.departure)
      ) {
        if (player && map.rooms.includes(player.currentRoom)) {
          const landing = RoomPaths.project(spatialScene(roomId, player), { x: 600, y: 300 });
          setInteriorPosition(player, landing, 0);
        }
        clearPlayerMove(roomId, playerId);
        continue;
      }
      setInteriorPosition(player, move.departure, move.endsAt - move.duration);
      scheduleRoomMove(roomId, playerId, move);
    }
  }

  return {
    spatialScene,
    spatialPosition,
    isInTransit,
    hasMoveTimer,
    clearPlayerMove,
    clearRoomMoves,
    requireSpatialActor,
    requireSpatialPoint,
    setInteriorPosition,
    freezeSpatialPlayer,
    bodyPosition,
    roomMovePayload,
    completeRoomMove,
    scheduleRoomMove,
    restoreRoomMoves,
    _timers: roomMoveTimers,
  };
}

module.exports = { createSpatialRuntime };
