import { button } from '../game'
import { renderSector, orbit } from './panels'
type Player = {
  id: string
  name: string
  stats?: Record<string, number>
  alive?: boolean
  disconnected?: boolean
  role?: string
  crewSeat?: number
}
interface EventRow {
  t: number
  seq?: number
  type: string
  text: string
  actorId?: string
  room?: string
  mapId?: string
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
  [Math.floor(t / 60), Math.floor(t % 60)].map((n) => String(n).padStart(2, '0')).join(':')
export function ending(data: { players: Player[]; winner: string; reason: string }) {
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
  const review = document.createElement('details')
  review.className = 'event-review'
  review.innerHTML = `<summary>Review events</summary>
 <div class="replay-map"><div class="in-sector"></div><div class="map-source"></div></div>
 <div class="record-head"><strong></strong><time></time></div>
 <output></output><div class="transport"></div>
 <input type="range" aria-label="Recorded event" min="0" value="0" step="1">`
  const location = review.querySelector<HTMLElement>('.in-sector')!,
    scrub = review.querySelector('input')!,
    caption = review.querySelector('output')!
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
  for (const player of players || [])
    if (events.some((e) => e.actorId === player.id)) actor.add(new Option(player.name, player.id))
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
  }
  function run() {
    if (index >= visible.length - 1 || document.hidden) return pause()
    const dt = visible[index + 1].t - visible[index].t
    play.textContent = 'Pause'
    timer = window.setTimeout(
      () => {
        seek(index + 1)
        run()
      },
      Math.max(650, Math.min(dt * 1000, 3000)) / Number(speed.value),
    )
  }
  const entries = Array.from(list.children) as HTMLElement[]
  function seek(at: number) {
    index = Math.max(0, Math.min(at, visible.length - 1))
    scrub.max = String(Math.max(0, visible.length - 1))
    scrub.value = String(index)
    scrub.disabled = play.disabled = visible.length < 2
    prev.disabled = !index
    next.disabled = index >= visible.length - 1
    const row = visible[index],
      prior = visible[index - 1]
    const map = renderSector(location, row?.mapId, row?.room)
    review.querySelector('.map-source')!.textContent = map ? map + ' / ' + row.room : ''
    const gap =
      prior && row.t - prior.t > 3
        ? ' · ' + (row.t - prior.t) + 's since previous'
        : !index && (events[0].seq ?? 1) > 1
          ? ' · earlier records expired'
          : ''
    caption.textContent = row ? row.text : 'No matching records'
    review.querySelector('strong')!.textContent = row
      ? (row.type || 'event').replaceAll('_', ' ')
      : 'No event'
    review.querySelector('time')!.textContent = row ? time(row.t) : '--:--'
    review.querySelector('summary')!.textContent = review.open ? 'Close replay' : 'Review events'
    count.textContent = 'Events (' + visible.length + ')'
    const status = row
      ? time(row.t) + ' · ' + row.text + (map ? ' · ' + row.room : '') + gap
      : caption.textContent
    scrub.setAttribute('aria-valuetext', status)
    scrub.style.setProperty('--elapsed', (100 * index) / Math.max(1, visible.length - 1) + '%')
    scrub.title = status
    review.querySelector('time')!.setAttribute('title', gap.slice(3))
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
  type.onchange = actor.onchange = () => {
    pause()
    visible = events.filter((row, i) => {
      const keep =
        (!type.value || type.value === (row.type || 'evidence')) &&
        (!actor.value || actor.value === row.actorId)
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
    if (!review.open) pause()
    else panel.scrollIntoView({ block: 'start' })
    seek(index)
  }
  list.onclick = (e) => {
    const target = (e.target as Element).closest('li')
    if (!target) return
    const at = visible.indexOf(events[entries.indexOf(target)])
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
    list.onclick = null
    review.ontoggle = null
    panel.classList.remove('is-reviewing')
    review.remove()
    filters.remove()
    list.replaceChildren()
  }
}
