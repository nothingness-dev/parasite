// Records match timeline events, scoped clues, body suit captures,
// body discovery notifications, and lifecycle-owned body decay timers.
function createEvidenceLog({
  io,
  roomManager,
  playerManager,
  gameState,
  roomEventLogs,
  Constants,
  RoomPaths,
  Visibility,
  elapsedSeconds,
  spatialScene,
  sendPersonalizedRoomData,
  triggerSave,
}) {
  const bodyDecayTimers = new Map();

  function captureSuit(roomId, player, body) {
    const seat = player.crewSeat ?? roomManager.getPlayers(roomId).findIndex((p) => p.id === player.id);
    const kit = { look: player.look || '0000', seat };
    if (!body) return kit;
    const seed = [...body.bodyId].reduce((n, c) => (31 * n + c.charCodeAt(0)) >>> 0, 0);
    const scene = RoomPaths.layout(body.room, roomManager.getSettings(roomId).mapId);
    const free = (dx) => RoomPaths.pointValid(scene, { x: body.position.x + dx, y: body.position.y });
    const left = free(-42), right = free(42);
    kit.pose = left && right ? seed % 6 : left || right ? 3 : 2;
    kit.flip = left === right ? Boolean(seed & 8) : left;
    return kit;
  }

  function eventActor(player, role) {
    if (!player) return null;
    if (typeof player === 'string') return { id: player, role };
    return { id: player.id || player.playerId || '', name: player.name || player.playerName || '', role };
  }

  function normalizeParticipants(list) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const item of list) {
      if (!item) continue;
      const raw = typeof item === 'string' ? { id: item } : item;
      const id = typeof raw.id === 'string' && raw.id ? raw.id : '';
      const name = typeof raw.name === 'string' && raw.name ? raw.name : '';
      const role = typeof raw.role === 'string' && raw.role ? raw.role : '';
      if (!id && !name) continue;
      const key = `${id}:${role}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const entry = {};
      if (id) entry.id = id;
      if (name) entry.name = name;
      if (role) entry.role = role;
      out.push(entry);
    }
    return out;
  }

  function logEvent(roomId, type, text, room, actorId, meta) {
    if (!roomEventLogs.has(roomId)) roomEventLogs.set(roomId, []);
    const info = meta && typeof meta === 'object' ? meta : null;
    const event = { t: elapsedSeconds(roomId), type, text };
    // Only the final review consumes location metadata. Live clues use their own fields.
    const hasRoom = Constants.ROOMS.includes(room);
    const hasFrom = Boolean(info && Constants.ROOMS.includes(info.fromRoom));
    if (hasRoom) event.room = room;
    if (hasFrom) event.fromRoom = info.fromRoom;
    if (hasRoom || hasFrom) event.mapId = roomManager.getSettings(roomId).mapId;
    const events = roomEventLogs.get(roomId);
    event.seq = (events.at(-1)?.seq ?? events.length) + 1;
    const resolvedActor = (info && info.actorId) || actorId;
    if (resolvedActor) event.actorId = resolvedActor;
    const participants = info ? normalizeParticipants(info.participants) : [];
    if (participants.length) event.participants = participants;
    events.push(event);
    if (events.length > 250) events.shift();
    return event;
  }

  function emitClue(roomId, type, text) {
    const clue = { t: elapsedSeconds(roomId), type, text };
    io.to(roomId).emit('clue_event', clue);
    return clue;
  }

  function logPublicEvent(roomId, type, truthText, clueText = truthText, room, meta) {
    const event = logEvent(roomId, type, truthText, room, meta?.actorId, meta);
    io.to(roomId).emit('clue_event', { t: event.t, type, text: clueText });
    return event;
  }

  function clearBodyDecayTimer(roomId, bodyId) {
    const roomBodyTimers = bodyDecayTimers.get(roomId);
    const timer = roomBodyTimers?.get(bodyId);
    if (timer) clearTimeout(timer);
    roomBodyTimers?.delete(bodyId);
    if (roomBodyTimers?.size === 0) bodyDecayTimers.delete(roomId);
  }

  function clearRoomBodyDecayTimers(roomId) {
    const roomBodyTimers = bodyDecayTimers.get(roomId);
    if (!roomBodyTimers) return;
    roomBodyTimers.forEach(clearTimeout);
    bodyDecayTimers.delete(roomId);
  }

  function scheduleBodyDecay(roomId, body) {
    if (!body?.bodyId || body.reported) return;
    clearBodyDecayTimer(roomId, body.bodyId);
    const remaining = Math.max(0, Constants.BODY_DECAY_MS - (Date.now() - body.timestamp));
    if (!bodyDecayTimers.has(roomId)) bodyDecayTimers.set(roomId, new Map());
    const timer = setTimeout(() => {
      clearBodyDecayTimer(roomId, body.bodyId);
      if (!roomManager.roomExists(roomId) || !gameState.hasRoom(roomId)) return;
      const state = gameState.getState(roomId);
      const currentBody = state.deadBodies.find((item) => item.bodyId === body.bodyId);
      if (!currentBody || currentBody.reported) return;
      currentBody.decayedAt = Date.now();
      const decayEvent = logEvent(roomId, 'evidence', `${currentBody.playerName}'s evidence decayed in ${currentBody.room}`, currentBody.room, null, {
        participants: [eventActor(currentBody, 'victim')],
      });
      (currentBody.discoveredBy || []).forEach((playerId) => {
        const player = playerManager.getPlayer(playerId);
        const playerSocket = player && io.sockets.sockets.get(player.socketId);
        playerSocket?.emit('evidence_decayed', {
          bodyId: currentBody.bodyId,
          bodyName: currentBody.playerName,
          room: currentBody.room,
          t: decayEvent.t,
        });
      });
      sendPersonalizedRoomData(roomId);
      triggerSave();
    }, remaining);
    bodyDecayTimers.get(roomId).set(body.bodyId, timer);
  }

  function notifyBodyDiscovery(roomId, player, body) {
    if (!player || !body || body.reported || gameState.isBodyDecayed(body)) return false;
    if (!Visibility.canObserve(gameState.getState(roomId), player, body.room, body.position, spatialScene(roomId, player), Date.now())) return false;
    if ((body.discoveredBy || []).includes(player.id)) return false;
    const playerSocket = io.sockets.sockets.get(player.socketId);
    if (!playerSocket) return false;
    gameState.discoverBody(roomId, player.id, body.bodyId);
    const secondsLeft = Math.max(0, Math.ceil((Constants.BODY_DECAY_MS - (Date.now() - body.timestamp)) / 1000));
    const discovery = logEvent(roomId, 'evidence', `${player.name} discovered ${body.playerName}'s body in ${body.room}`, body.room, player.id, {
      participants: [eventActor(player, 'witness'), eventActor(body, 'victim')],
    });
    playerSocket.emit('body_discovered_in_room', {
      room: body.room,
      bodyId: body.bodyId,
      playerId: body.playerId,
      playerName: body.playerName,
      bodyName: body.playerName,
      kit: body.kit,
      position: body.position || null,
      secondsUntilDecay: secondsLeft,
      t: discovery.t,
    });
    return true;
  }

  return {
    captureSuit,
    eventActor,
    normalizeParticipants,
    logEvent,
    emitClue,
    logPublicEvent,
    clearBodyDecayTimer,
    clearRoomBodyDecayTimers,
    scheduleBodyDecay,
    notifyBodyDiscovery,
    _timers: bodyDecayTimers,
  };
}

module.exports = { createEvidenceLog };
