import { element } from '../game'

type Identity = { roomId: string; playerId: string }
type Member = { id: string; name: string; ready?: boolean; look?: string; crewSeat?: number }
type Contact = { name: string; x: number; lane: number }
type Crossing = { passageId: string; contacts: Contact[] }
interface Events {
  move_progress_update: Crossing
  crew_readiness: { players: Member[] }
  phase_changed: { phase: string }
  reconnect_success: unknown
  lights_out: unknown
  clue_event: { type: string; text: string }
  vent_disturbance: { room?: string; direction?: string }
  contamination_updated: { room?: string; level?: number; stage?: string }
  station_event_warning: { id?: string; label?: string }
  station_event_started: { id?: string; label?: string }
  disconnect: unknown
  game_over: unknown
}
declare global {
  const socket: {
    connected: boolean
    emit(name: 'signal_station', body: Identity & { alarm: string }): void
    emit(name: 'set_ready', body: Identity & { ready: boolean }): void
    on<T extends keyof Events>(name: T, handler: (payload: Events[T]) => void): void
  }
  function renderLobby(): void
}

function isMember(m: Member) {
  return m && typeof m.id === 'string' && typeof m.name === 'string' && typeof m.ready === 'boolean'
}
function isContact(c: Contact) {
  return (
    c &&
    typeof c.name === 'string' &&
    Number.isFinite(c.x) &&
    c.x >= 0 &&
    c.x <= 1 &&
    [-1, 0, 1].includes(c.lane)
  )
}

export function installSession() {
  const ready = element<HTMLButtonElement>('crew-ready')
  ready.hidden = false
  ready.onclick = () => {
    if (!socket.connected || G.phase !== 'lobby') return
    const self = G.players.find((m) => m.id === G.playerId)
    if (self) socket.emit('set_ready', { roomId: G.roomId, playerId: G.playerId, ready: !self.ready })
  }
  socket.on('crew_readiness', (data) => {
    if (
      G.phase !== 'lobby' ||
      !Array.isArray(data?.players) ||
      data.players.length > 15 ||
      !data.players.every(isMember) ||
      !data.players.some((m) => m.id === G.playerId)
    )
      return
    G.players = data.players
    renderLobby()
  })
  const passage = element('flight-passage')
  const seats = document.createElement('div')
  seats.className = 'transit-crew'
  seats.setAttribute('aria-live', 'off')
  passage.append(seats)
  const clear = () => seats.replaceChildren()
  new MutationObserver(clear).observe(passage, { attributes: true, attributeFilter: ['hidden'] })
  socket.on('disconnect', clear)
  socket.on('lights_out', clear)
  socket.on('phase_changed', clear)
  socket.on('move_progress_update', (data) => {
    if (
      passage.hidden ||
      !G.isAlive ||
      G.phase !== 'gameplay' ||
      !data?.passageId ||
      data.passageId !== G.movementRoute?.passageId ||
      !Array.isArray(data.contacts) ||
      data.contacts.length > 14 ||
      !data.contacts.every(isContact)
    )
      return
    clear()
    for (const c of data.contacts) {
      const label = document.createElement('span')
      label.style.left = 5 + 90 * c.x + '%'
      label.style.top = `calc(50% + ${c.lane} * var(--lane))`
      label.textContent = c.name
      seats.append(label)
    }
  })
}
