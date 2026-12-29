// Time and spatial decisions shared by the engine and deterministic tests.
const StationRules = require('../public/js/station-rules')
function progress(move, now) {
  return Math.max(0, Math.min(1, 1 - (move.endsAt - now) / move.duration))
}

function cabin(move, now) {
  const t = progress(move, now)
  const x = move.turnAt == null ? t : (move.turnAt * (1 - t)) / (1 - move.turnAt)
  return { x, lane: move.lane || 0, returning: move.turnAt != null }
}

// Normalize the observer's entrance to x=0. Only seats on this stretch can be seen.
function contacts(state, id, now, nameOf) {
  const own = state.roomMoves[id]
  if (
    !own ||
    state.phase !== 'gameplay' ||
    !state.aliveStatus[id] ||
    StationRules.isSystemAffected(state.activeSabotage?.type, null, 'corridor_contacts') ||
    own.endsAt <= now
  )
    return []
  const center = cabin(own, now).x
  const visible = []
  for (const [other, route] of Object.entries(state.roomMoves)) {
    if (other === id || !state.aliveStatus[other] || route.endsAt <= now) continue
    const opposite = own.fromRoom === route.targetRoom && own.targetRoom === route.fromRoom
    if (!opposite && (own.fromRoom !== route.fromRoom || own.targetRoom !== route.targetRoom)) continue
    const seat = cabin(route, now)
    const x = opposite ? 1 - seat.x : seat.x
    if (Math.abs(x - center) > 0.24) continue
    const name = nameOf(other)
    if (name) visible.push({ name, x, lane: seat.lane })
  }
  return visible
}

function steer(move, command, now) {
  if (
    !move?.passageId ||
    move.passageId !== command.passageId ||
    now >= move.endsAt ||
    move.turnAt != null ||
    now - (move.inputAt || 0) < 75
  )
    return false
  const t = progress(move, now)
  if (command.action === 'return' && t < 0.7) move.turnAt = t
  else if (command.action === 'north' || command.action === 'south') {
    move.lane = Math.max(-1, Math.min(1, (move.lane || 0) + (command.action === 'north' ? -1 : 1)))
    // A pressure pad rewards taking the marked lane before the midpoint.
    if (t >= 0.12 && t <= 0.62 && move.lane === move.pad) move.charged = true
  } else return false
  move.inputAt = now
  return true
}

function advanceRepair(repair, now, helpers, deadline) {
  // Work is integrated only over intervals already spent at this console.
  const dt = Math.max(0, now - repair.last)
  repair.work += dt * repair.rate
  repair.last = now
  repair.rate = helpers > 0 ? 1.5 : 1
  return {
    percent: Math.min(100, (repair.work * 100) / repair.required),
    expired: now >= deadline,
    complete: now < deadline && repair.work >= repair.required,
  }
}

function collectSample(task, tasks) {
  if (
    !tasks.includes(task) ||
    task.minigame !== 'scan' ||
    task.isFake ||
    !task.transfer ||
    task.stage === 2
  )
    return false
  const id = task.id
  delete task.checkpoint
  Object.assign(task, {
    id: id + '_delivery',
    stage: 2,
    room: 'Lab',
    minigame: 'delivery',
    name: 'Seal sample · Lab',
  })
  return true
}

function repairRoom(type) {
  return StationRules.repairRoom(type)
}

module.exports = { repairRoom, contacts, progress, cabin, steer, advanceRepair, collectSample }
