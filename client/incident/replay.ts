import { button } from '../game'
import { renderSector, orbit, endingMode, type SectorMarker } from './panels'
type Player = {
  id: string
  name: string
  stats?: Record<string, number>
  alive?: boolean
  disconnected?: boolean
  role?: string
  crewSeat?: number
}
type EventParticipant = {
  id?: string
  name?: string
  role?: string
}
interface EventRow {
  t: number
  seq?: number
  type: string
  text: string
  actorId?: string
  room?: string
  fromRoom?: string
  mapId?: string
  participants?: Array<EventParticipant | string>
}
let dispose = () => {}
let pause = () => {}
export function stopReplay() {
  pause()
}
export function releaseReplay() {
  dispose()
  dispose = pause = () => {}
}
const time = (t: number) =>
  [Math.floor(Math.max(0, t) / 60), Math.floor(Math.max(0, t) % 60)]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')

function eventParticipants(row: EventRow | undefined, byId: Map<string, Player>) {
  if (!row) return []
  const list: Array<{ id: string; name: string; role: string }> = []
  const seen = new Set<string>()
  const push = (id: string, name: string, role: string) => {
    const resolvedName = name || (id ? byId.get(id)?.name || '' : '')
    if (!id && !resolvedName) return
    const key = `${id || resolvedName}:${role}`
    if (seen.has(key)) return
    seen.add(key)
    list.push({ id, name: resolvedName || 'Unknown', role })
  }
  if (Array.isArray(row.participants)) {
    for (const item of row.participants) {
      if (!item) continue
      if (typeof item === 'string') push(item, '', '')
      else push(item.id || '', item.name || '', item.role || '')
    }
  }
  if (row.actorId && !list.some((p) => p.id === row.actorId)) {
    push(row.actorId, '', '')
  }
  return list
}

function rowInvolvesPlayer(row: EventRow, playerId: string) {
  if (row.actorId === playerId) return true
  if (!Array.isArray(row.participants)) return false
  return row.participants.some((item) =>
    typeof item === 'string' ? item === playerId : item?.id === playerId,
  )
}

export function ending(data: { players: Player[]; winner: string; reason: string }) {
  const screen = document.getElementById('screen-gameover')
  if (screen) screen.dataset.ending = endingMode(data.winner, data.reason)
  document.querySelector('.in-ending')?.remove()
  const scene = document.createElement('div')
  scene.className = 'in-ending'
  scene.ariaHidden = 'true'
  scene.innerHTML = orbit(data.winner, data.reason)
  document.querySelector('.round-hero')?.prepend(scene)
  document.querySelector('#manifest-total')!.textContent = String(data.players?.length || 0).padStart(
    2,
    '0',
  )
  document.querySelectorAll<HTMLElement>('#gameover-results .result-card').forEach((card, i) => {
    const player = data.players?.[i]
    if (!player) return
    const { stats } = player
    card.style.setProperty('--suit-hue', playerColor(player.crewSeat ?? i))
    const details = document.createElement('dl')
    details.className = 'crew-stats'
    const add = (key: string, value: string) => {
      const label = document.createElement('dt'),
        stat = document.createElement('dd')
      label.textContent = key
      stat.textContent = value
      details.append(label, stat)
    }
    add('Status', player.disconnected ? 'Offline' : player.alive ? 'Alive' : 'Eliminated')
    const counters =
      player.role === 'parasite'
        ? { sabotages: 'Sabotages', reports: 'Reports' }
        : { tasks: 'Tasks', reports: 'Reports' }
    if (stats) {
      for (const [key, label] of Object.entries(counters))
        if (Number.isFinite(stats[key])) add(label, String(stats[key]))
      if (stats.saves > 0) add('Saves', String(stats.saves))
      if (Number.isFinite(stats.survival)) add('Time alive', time(stats.survival))
    }
    card.append(details)
  })
}
export function timeline(list: HTMLElement, events: EventRow[], players: Player[]) {
  releaseReplay()
  if (!events.length) return
  const panel = list.closest('.truth-timeline')!
  const playerById = new Map<string, Player>()
  for (const p of players || []) playerById.set(p.id, p)
  const review = document.createElement('details')
  review.className = 'event-review'
  // Keep .transport buttons first in DOM so playback controls lead keyboard flow; CSS positions .replay-map visually.
  review.innerHTML = `<summary>Review events</summary>
 <div class="replay-shell">
   <div class="replay-readout">
     <div class="record-head"><strong></strong><time></time></div>
     <output></output>
     <div class="record-participants" aria-label="Recorded participants"></div>
   </div>
   <div class="transport"></div>
   <div class="scrubber-wrap">
     <div class="scrub-markers" aria-hidden="true"></div>
     <input type="range" aria-label="Recorded event" min="0" value="0" step="1">
   </div>
   <div class="replay-map">
     <div class="replay-map-toolbar">
       <span class="replay-map-label">Sector log</span>
     </div>
     <div class="in-sector"></div>
     <div class="map-source"></div>
   </div>
 </div>`
  const location = review.querySelector<HTMLElement>('.in-sector')!,
    scrub = review.querySelector('input')!,
    markersTrack = review.querySelector<HTMLElement>('.scrub-markers')!,
    caption = review.querySelector('output')!,
    participantsLine = review.querySelector<HTMLElement>('.record-participants')!,
    mapToolbar = review.querySelector<HTMLElement>('.replay-map-toolbar')!,
    mapLabel = review.querySelector<HTMLElement>('.replay-map-label')!
  const expandBtn = button('Expand map', () => {
    const next = !panel.classList.contains('is-map-expanded')
    panel.classList.toggle('is-map-expanded', next)
    expandBtn.setAttribute('aria-pressed', String(next))
    expandBtn.textContent = next ? 'Split view' : 'Expand map'
  })
  expandBtn.className = 'map-expand-btn'
  expandBtn.setAttribute('aria-pressed', 'false')
  mapToolbar.append(expandBtn)
  const filters = document.createElement('div')
  filters.className = 'replay-filters'
  const type = document.createElement('select'),
    actor = document.createElement('select')
  const count = document.createElement('strong')
  type.ariaLabel = 'Event type'
  actor.ariaLabel = 'Participant'
  type.add(new Option('All events', ''))
  actor.add(new Option('Everyone', ''))
  for (const key of new Set(events.map((e) => e.type || 'evidence')))
    type.add(new Option(key[0].toUpperCase() + key.slice(1).replaceAll('_', ' '), key))
  const seenActorIds = new Set<string>()
  for (const player of players || []) {
    if (events.some((e) => rowInvolvesPlayer(e, player.id))) {
      seenActorIds.add(player.id)
      actor.add(new Option(player.name, player.id))
    }
  }
  for (const row of events) {
    for (const p of eventParticipants(row, playerById)) {
      if (p.id && !seenActorIds.has(p.id)) {
        seenActorIds.add(p.id)
        actor.add(new Option(p.name, p.id))
      }
    }
  }
  const group = document.createElement('label')
  group.className = 'log-filter'
  group.append(type)
  actor.className = 'in-actor'
  filters.append(count, group, actor)
  let visible = events,
    index = 0,
    timer = 0
  const speed = document.createElement('select')
  speed.ariaLabel = 'Playback speed'
  for (const n of [0.5, 1, 2]) speed.add(new Option(n + '×', String(n)))
  speed.value = '1'
  const play = button('Play', () => {
    if (timer) return pause()
    if (index === visible.length - 1) seek(0)
    run()
  })
  play.setAttribute('aria-pressed', 'false')
  const prev = button('Previous', () => {
    pause()
    seek(index - 1)
  })
  const next = button('Next', () => {
    pause()
    seek(index + 1)
  })
  pause = () => {
    clearTimeout(timer)
    timer = 0
    play.textContent = 'Play'
    play.setAttribute('aria-pressed', 'false')
  }
  function run() {
    if (index >= visible.length - 1 || document.hidden) return pause()
    const dt = visible[index + 1].t - visible[index].t
    play.textContent = 'Pause'
    play.setAttribute('aria-pressed', 'true')
    timer = window.setTimeout(
      () => {
        seek(index + 1)
        run()
      },
      Math.max(650, Math.min(dt * 1000, 3000)) / Number(speed.value),
    )
  }
  function roomMarkers(mapId?: string) {
    const out: Record<string, SectorMarker> = {}
    if (!mapId) return out
    for (const row of visible) {
      if (row.mapId !== mapId || !row.room) continue
      const entry = (out[row.room] ??= { count: 0, types: [] })
      entry.count++
      if (!entry.types.includes(row.type || 'evidence')) entry.types.push(row.type || 'evidence')
    }
    return out
  }
  function renderScrubMarkers() {
    markersTrack.replaceChildren()
    if (visible.length < 2) return
    const last = Math.max(1, visible.length - 1)
    visible.forEach((row, i) => {
      const tick = document.createElement('span')
      const kind = row.type || 'evidence'
      tick.className = 'scrub-tick' + (i === index ? ' active' : '')
      tick.dataset.type = kind
      tick.style.left = (i / last) * 100 + '%'
      markersTrack.append(tick)
    })
  }
  const entries = Array.from(list.children) as HTMLElement[]
  function seek(at: number) {
    index = Math.max(0, Math.min(at, visible.length - 1))
    scrub.max = String(Math.max(0, visible.length - 1))
    scrub.value = String(index)
    const inactive = visible.length < 2
    scrub.disabled = play.disabled = speed.disabled = inactive
    prev.disabled = !index
    next.disabled = index >= visible.length - 1
    const row = visible[index],
      prior = visible[index - 1]
    const markers = roomMarkers(row?.mapId)
    const map = renderSector(location, row?.mapId, row?.room, {
      fromRoom: row?.fromRoom,
      eventType: row?.type,
      markers,
    })
    const validOrigin =
      Boolean(map) &&
      Boolean(row?.fromRoom) &&
      row?.fromRoom !== row?.room &&
      Boolean(location.querySelector('.sector-origin'))
    const routeText = map
      ? map + ' / ' + (validOrigin ? row.fromRoom + ' → ' : '') + row.room
      : ''
    review.querySelector('.map-source')!.textContent = routeText
    mapLabel.textContent = map
      ? validOrigin
        ? row.type === 'vent'
          ? 'Recorded vent route'
          : 'Recorded move route'
        : 'Recorded sector'
      : 'Unrecorded sector'
    const gap =
      prior && row.t - prior.t > 3
        ? ' · ' + (row.t - prior.t) + 's since previous'
        : !index && (events[0].seq ?? 1) > 1
          ? ' · earlier records expired'
          : ''
    caption.textContent = row ? row.text : 'No matching records'
    const people = eventParticipants(row, playerById)
    participantsLine.replaceChildren()
    const prefix = document.createElement('span')
    prefix.className = 'participants-label'
    prefix.textContent = 'Participants: '
    const value = document.createElement('span')
    if (!row) {
      value.textContent = 'None'
    } else if (!people.length) {
      value.className = 'participants-missing'
      value.textContent = 'Participants not recorded'
    } else {
      value.textContent = people
        .map((p) => (p.role ? `${p.name} (${p.role})` : p.name))
        .join(' · ')
    }
    participantsLine.append(prefix, value)
    review.querySelector('strong')!.textContent = row
      ? (row.type || 'event').replaceAll('_', ' ')
      : 'No event'
    review.querySelector('time')!.textContent = row ? time(row.t) : '--:--'
    review.querySelector('summary')!.textContent = review.open ? 'Close replay' : 'Review events'
    count.textContent = 'Events (' + visible.length + ')'
    const status = row
      ? time(row.t) +
        ' · ' +
        row.text +
        (map ? ' · ' + (validOrigin ? row.fromRoom + ' to ' : '') + row.room : ' · No sector recorded') +
        gap
      : caption.textContent
    scrub.setAttribute('aria-valuetext', status)
    scrub.style.setProperty('--elapsed', (100 * index) / Math.max(1, visible.length - 1) + '%')
    scrub.title = status
    review.querySelector('time')!.setAttribute('title', gap.slice(3))
    renderScrubMarkers()
    entries.forEach((node, i) => {
      const current = events[i] === row
      node.classList.toggle('in-current', current)
      const trigger = node.querySelector('button')
      if (trigger) trigger.setAttribute('aria-current', String(current))
      if (current && review.open) {
        const top = node.getBoundingClientRect().top - list.getBoundingClientRect().top
        if (top < 0 || top + node.offsetHeight > list.clientHeight)
          list.scrollTop += top - (list.clientHeight - node.offsetHeight) / 2
      }
    })
  }
  const onMarkerClick = (e: Event) => {
    const marker = (e.target as Element).closest<HTMLButtonElement>('.sector-marker')
    if (!marker) return
    const targetRoom = marker.dataset.room
    const currentMap = visible[index]?.mapId
    if (!targetRoom || !currentMap) return
    const matches = visible
      .map((row, idx) => ({ row, idx }))
      .filter(({ row }) => row.mapId === currentMap && row.room === targetRoom)
    if (!matches.length) return
    const nextMatch = matches.find(({ idx }) => idx > index) ?? matches[0]
    pause()
    seek(nextMatch.idx)
  }
  location.addEventListener('click', onMarkerClick)
  const onVisibility = () => {
    if (document.hidden && timer) pause()
  }
  document.addEventListener('visibilitychange', onVisibility)
  const onKeyDown = (e: KeyboardEvent) => {
    if (!review.open) return
    const target = e.target as HTMLElement | null
    if (!target) return
    const tag = target.tagName
    if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SUMMARY' || tag === 'BUTTON' || tag === 'A')
      return
    if (e.code === 'Space') {
      if (play.disabled) return
      e.preventDefault()
      play.click()
    } else if (e.code === 'ArrowLeft') {
      if (prev.disabled) return
      e.preventDefault()
      pause()
      seek(index - 1)
    } else if (e.code === 'ArrowRight') {
      if (next.disabled) return
      e.preventDefault()
      pause()
      seek(index + 1)
    }
  }
  review.addEventListener('keydown', onKeyDown)
  type.onchange = actor.onchange = () => {
    pause()
    visible = events.filter((row, i) => {
      const keep =
        (!type.value || type.value === (row.type || 'evidence')) &&
        (!actor.value || rowInvolvesPlayer(row, actor.value))
      if (entries[i]) entries[i].hidden = !keep
      return keep
    })
    list.scrollTop = 0
    seek(0)
  }
  speed.onchange = () => {
    if (timer) {
      pause()
      run()
    }
  }
  scrub.oninput = () => {
    pause()
    seek(scrub.valueAsNumber)
  }
  review.ontoggle = () => {
    if (!review.isConnected) return
    panel.classList.toggle('is-reviewing', review.open)
    if (!review.open) {
      pause()
      panel.classList.remove('is-map-expanded')
      expandBtn.setAttribute('aria-pressed', 'false')
      expandBtn.textContent = 'Expand map'
    } else panel.scrollIntoView({ block: 'start' })
    seek(index)
  }
  list.onclick = (e) => {
    const target = (e.target as Element).closest('li')
    if (!target) return
    const entryIndex = entries.indexOf(target)
    if (entryIndex < 0) return
    const at = visible.indexOf(events[entryIndex])
    if (at < 0) return
    pause()
    review.open = true
    seek(at)
    review.querySelector('summary')!.focus({ preventScroll: true })
    panel.scrollIntoView({ block: 'start' })
  }
  review.querySelector('.transport')!.append(prev, play, next, speed)
  list.before(review, filters)
  seek(0)
  dispose = () => {
    pause()
    document.removeEventListener('visibilitychange', onVisibility)
    review.removeEventListener('keydown', onKeyDown)
    location.removeEventListener('click', onMarkerClick)
    list.onclick = null
    review.ontoggle = null
    panel.classList.remove('is-reviewing', 'is-map-expanded')
    review.remove()
    filters.remove()
    list.replaceChildren()
  }
}
