const paths = require('../public/js/room-paths')
const { ROOMS } = require('./utils/Constants')

// All live positional messages use this policy, including after a reconnect.
// A passenger keeps only their own origin for recovery.
function canObserve(state, viewer, sector, point, scene, now) {
  if (state.phase !== 'gameplay' || state.roomMoves[viewer.id]) return false
  if (!state.aliveStatus[viewer.id]) return true
  if (viewer.currentRoom !== sector) return false
  if (state.activeSabotage?.type !== 'lights') return true
  if (!point || viewer.interiorWalk?.room !== sector) return false
  const eye = paths.sample(viewer.interiorWalk, now)
  return paths.distance(eye, point) <= 165 && paths.segmentClear(scene, eye, point, 0)
}

function snapshot(state, viewer, members, bodies, mapId, now) {
  const roomPlayers = Object.fromEntries(ROOMS.map((room) => [room, []]))
  const playerRoom = viewer.currentRoom
  const scene = paths.layout(playerRoom, mapId)
  const dark = state.activeSabotage?.type === 'lights'
  const isDead = !state.aliveStatus[viewer.id]
  const visibleBodies = bodies.filter((body) =>
    canObserve(state, viewer, body.room, body.position, scene, now),
  )
  for (const member of members) {
    const { id, name, currentRoom: room, interiorWalk: walk } = member
    if (!roomPlayers[room]) continue
    if (!state.aliveStatus[id]) {
      const body = visibleBodies.find((item) => item.playerId === id)
      if (body)
        roomPlayers[body.room].push({ id, name, isAlive: false, isDead: true, reported: body.reported })
      continue
    }
    const inTransit = Boolean(state.roomMoves[id])
    const self = id === viewer.id
    if (!self && (inTransit || state.phase !== 'gameplay')) continue
    const point = walk?.room === room && dark && !self ? paths.sample(walk, now) : null
    if (!self && !canObserve(state, viewer, room, point, scene, now)) continue
    // Never reveal a future destination beyond the emergency light cone.
    const interior = point ? { room, path: [point], to: point, duration: 0, startedAt: now } : walk
    roomPlayers[room].push({
      id,
      name,
      isAlive: true,
      inTransit,
      interior: interior?.room === room ? { ...interior, sentAt: now } : null,
    })
  }
  return {
    roomPlayers,
    playerRoom,
    isDead,
    canSeeAll: isDead,
    isParasite: state.parasiteIds.includes(viewer.id),
    bodies: visibleBodies,
    visibleBodies,
    unreportedInRoom: visibleBodies.filter((b) => !b.reported && b.room === playerRoom),
  }
}

function walkRecipients(state, members, actor) {
  return members.filter(
    (p) =>
      state.phase === 'gameplay' &&
      state.aliveStatus[p.id] &&
      p.currentRoom === actor.currentRoom &&
      !state.roomMoves[p.id] &&
      (p.id === actor.id || state.activeSabotage?.type !== 'lights'),
  )
}

module.exports = { snapshot, walkRecipients, canObserve }
