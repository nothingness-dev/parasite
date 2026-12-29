// Shared sabotage coupling matrix, random station event rules, and BFS lock safety helper.
// Consumed identically by Node server modules and browser UI scripts (no phase labels).
;(function (root) {
  function readEnvMs(name, fallback, min = 100) {
    if (typeof process === 'undefined' || !process.env || !process.env[name]) return fallback
    const parsed = parseInt(process.env[name], 10)
    return Number.isFinite(parsed) && parsed >= min ? parsed : fallback
  }

  const SYSTEM_COUPLING = {
    lights: {
      type: 'lights',
      name: 'Lights Out',
      repairRoom: 'Lab',
      durationMs: 15000,
      affects: ['outpost_bridge', 'cameras', 'inspect', 'visit_log', 'corridor_contacts', 'door_indicators'],
      blocksRepairOf: [],
      forbiddenWith: ['lights', 'reactor', 'doors', 'comms', 'voltage_dip', 'bulkhead_drill'],
    },
    reactor: {
      type: 'reactor',
      name: 'Reactor Meltdown',
      repairRoom: 'Reactor',
      durationMs: 45000,
      critical: true,
      affects: ['meltdown_countdown'],
      blocksRepairOf: [],
      forbiddenWith: ['lights', 'reactor', 'doors', 'comms', 'solar_surge', 'voltage_dip', 'bulkhead_drill'],
    },
    doors: {
      type: 'doors',
      name: 'Lock Doors',
      repairRoom: 'Security',
      durationMs: 10000,
      affects: ['room_locks'],
      blocksRepairOf: [],
      forbiddenWith: ['lights', 'reactor', 'doors', 'comms', 'bulkhead_drill', 'voltage_dip'],
    },
    comms: {
      type: 'comms',
      name: 'Communications Failure',
      repairRoom: 'Communications',
      durationMs: 20000,
      affects: ['crew_chat', 'emergency_beacon', 'camera_alerts'],
      blocksRepairOf: [],
      forbiddenWith: ['lights', 'reactor', 'doors', 'comms', 'solar_surge'],
    },
  }

  const EVENT_DEFAULTS = {
    warningMs: readEnvMs('PARASITE_EVENT_WARNING_MS', 5000, 150),
    durationMs: readEnvMs('PARASITE_EVENT_DURATION_MS', 12000, 200),
    cooldownMs: readEnvMs('PARASITE_EVENT_COOLDOWN_MS', 30000, 200),
    intervalMs: readEnvMs('PARASITE_EVENT_INTERVAL_MS', 42000, 250),
  }

  const RANDOM_EVENTS = {
    solar_surge: {
      id: 'solar_surge',
      label: 'Solar Surge',
      tag: 'COMMS STATIC',
      warningTag: 'SURGE WARNING',
      icon: 'comms',
      description: 'Solar interference disables crew radio and emergency beacons.',
      warningMs: EVENT_DEFAULTS.warningMs,
      durationMs: EVENT_DEFAULTS.durationMs,
      cooldownMs: EVENT_DEFAULTS.cooldownMs,
      effects: ['crew_chat', 'emergency_beacon'],
      forbiddenWith: ['comms', 'reactor', 'solar_surge', 'voltage_dip', 'bulkhead_drill'],
    },
    voltage_dip: {
      id: 'voltage_dip',
      label: 'Voltage Dip',
      tag: 'POWER DIP',
      warningTag: 'POWER WARNING',
      icon: 'reactor',
      description: 'Power routing drops the Outpost Ring bridge until circuits stabilize.',
      warningMs: EVENT_DEFAULTS.warningMs,
      durationMs: EVENT_DEFAULTS.durationMs,
      cooldownMs: EVENT_DEFAULTS.cooldownMs,
      effects: ['outpost_bridge'],
      forbiddenWith: ['lights', 'doors', 'reactor', 'solar_surge', 'voltage_dip', 'bulkhead_drill'],
    },
    bulkhead_drill: {
      id: 'bulkhead_drill',
      label: 'Bulkhead Drill',
      tag: 'AIRLOCK CHECK',
      warningTag: 'LOCK WARNING',
      icon: 'lock',
      description: 'Automated check seals one unoccupied, non-blocking sector.',
      warningMs: EVENT_DEFAULTS.warningMs,
      durationMs: EVENT_DEFAULTS.durationMs,
      cooldownMs: EVENT_DEFAULTS.cooldownMs,
      effects: ['room_locks'],
      maxLocks: 1,
      forbiddenWith: ['doors', 'lights', 'reactor', 'solar_surge', 'voltage_dip', 'bulkhead_drill'],
    },
  }

  const EVENT_ORDER = ['solar_surge', 'voltage_dip', 'bulkhead_drill']

  function repairRoom(type) {
    return SYSTEM_COUPLING[type]?.repairRoom || null
  }

  function repairMap() {
    return Object.fromEntries(Object.entries(SYSTEM_COUPLING).map(([k, v]) => [k, v.repairRoom]))
  }

  function ruleFor(id) {
    return SYSTEM_COUPLING[id] || RANDOM_EVENTS[id] || null
  }

  function pairAllowed(a, b) {
    if (!a || !b) return true
    const ruleA = ruleFor(a)
    const ruleB = ruleFor(b)
    if (ruleA?.forbiddenWith?.includes(b)) return false
    if (ruleB?.forbiddenWith?.includes(a)) return false
    return true
  }

  function canCombine(activeSabotageType, activeOrPendingEventId, candidateType) {
    if (!candidateType) return false
    if (activeSabotageType && !pairAllowed(activeSabotageType, candidateType)) return false
    if (activeOrPendingEventId && !pairAllowed(activeOrPendingEventId, candidateType)) return false
    return true
  }

  function isSystemAffected(activeSabotageType, activeEventId, capability) {
    if (!capability) return false
    if (activeSabotageType && SYSTEM_COUPLING[activeSabotageType]?.affects?.includes(capability)) return true
    if (activeEventId && RANDOM_EVENTS[activeEventId]?.effects?.includes(capability)) return true
    return false
  }

  function edgeBlocked(a, b, excludedEdges) {
    if (!excludedEdges?.length) return false
    for (const pair of excludedEdges) {
      if ((pair[0] === a && pair[1] === b) || (pair[0] === b && pair[1] === a)) return true
    }
    return false
  }

  function shuffleArray(items) {
    const out = [...items]
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      const tmp = out[i]
      out[i] = out[j]
      out[j] = tmp
    }
    return out
  }

  function reachableFrom(map, repairTarget, blockedSet, excludedEdges = []) {
    const reachable = new Set()
    if (!repairTarget || blockedSet.has(repairTarget)) return reachable
    reachable.add(repairTarget)
    const queue = [repairTarget]
    while (queue.length) {
      const node = queue.shift()
      const neighbors = map?.adjacency?.[node] || []
      for (const next of neighbors) {
        if (blockedSet.has(next) || reachable.has(next) || edgeBlocked(node, next, excludedEdges)) continue
        reachable.add(next)
        queue.push(next)
      }
    }
    return reachable
  }

  function selectLockableRooms({
    map,
    crewRooms = [],
    repairTarget = 'Security',
    maxLocks = 3,
    blockedRooms = [],
    excludedEdges = [],
    requireAllCrew = false,
    avoidOccupied = false,
    shuffle = true,
  } = {}) {
    if (!map || !Array.isArray(map.rooms) || maxLocks <= 0) return []
    const baseBlocked = new Set(blockedRooms || [])
    const occupied = new Set(crewRooms || [])
    const candidates = map.rooms.filter((room) => {
      if (room === repairTarget || baseBlocked.has(room)) return false
      if (avoidOccupied && occupied.has(room)) return false
      return true
    })
    const ordered = shuffle ? shuffleArray(candidates) : candidates
    const locked = []
    for (const candidate of ordered) {
      const blocked = new Set([...baseBlocked, ...locked, candidate])
      const reachable = reachableFrom(map, repairTarget, blocked, excludedEdges)
      const ok = !crewRooms.length
        ? reachable.size > 0
        : requireAllCrew
          ? crewRooms.every((room) => reachable.has(room))
          : crewRooms.some((room) => reachable.has(room))
      if (ok) locked.push(candidate)
      if (locked.length >= maxLocks) break
    }
    return locked
  }

  function getEventSpec(eventId) {
    return RANDOM_EVENTS[eventId] || null
  }

  function listRandomEvents() {
    return EVENT_ORDER.map((id) => RANDOM_EVENTS[id])
  }

  const api = {
    SYSTEM_COUPLING,
    EVENT_DEFAULTS,
    RANDOM_EVENTS,
    EVENT_ORDER,
    repairRoom,
    repairMap,
    canCombine,
    isSystemAffected,
    reachableFrom,
    selectLockableRooms,
    getEventSpec,
    listRandomEvents,
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.StationRules = api
})(typeof window === 'undefined' ? globalThis : window)
